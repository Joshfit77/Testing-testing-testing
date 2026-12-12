"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Columns2, ImageOff, ImagePlus, Loader2, Lock, Trash2, X } from "lucide-react";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { useDraft } from "@/lib/use-draft";
import { Label } from "@/components/ui/label";
import { compressImage } from "@/lib/image-compress";
import {
  comparePhotos,
  PHOTO_MAX_BYTES,
  photoUploadErrorMessage,
  PHOTO_NOTE_MAX,
  PHOTO_POSES,
  photoPathFor,
  PHOTO_LIMIT_MESSAGE,
  PROGRESS_PHOTO_BUCKET,
  type PhotoPose,
  type ProgressPhotoView,
} from "@/lib/domain/progress-photos";
import type { UnitSystem } from "@/lib/domain/types";
import { displayWeight, formatWeight, weightUnit } from "@/lib/domain/units";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { alreadyUploaded, reserveUpload, UPLOAD_RETRY_MESSAGE } from "@/lib/storage-reservation";
import { cn, titleCase } from "@/lib/utils";
import { deleteProgressPhotoAction, saveProgressPhotoAction } from "@/server/actions/progress-photos";

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

function PhotoImage({ photo, className, alt, style }: { photo: ProgressPhotoView; className?: string; alt: string; style?: React.CSSProperties }) {
  if (!photo.url) {
    return (
      <span className={cn("flex items-center justify-center bg-elevated text-muted-foreground", className)}>
        <ImageOff className="size-6" aria-hidden />
        <span className="sr-only">Image unavailable</span>
      </span>
    );
  }
  // Signed, short-lived URLs to a private bucket — next/image optimisation doesn't apply.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={photo.url} alt={alt} className={className} style={style} loading="lazy" decoding="async" />;
}

type Stage = "idle" | "compressing" | "uploading" | "saving";
const STAGE_LABEL: Record<Stage, string> = { idle: "Save photo", compressing: "Preparing…", uploading: "Uploading…", saving: "Saving…" };

function UploadDialog({ open, onOpenChange, userId, units, today }: { open: boolean; onOpenChange: (o: boolean) => void; userId: string; units: UnitSystem; today: string }) {
  const router = useRouter();
  const ids = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [takenOn, setTakenOn] = useState(today);
  const [pose, setPose] = useState<PhotoPose>("front");
  // The note and weight are kept as a draft on this device until the photo is saved (the image isn't).
  const draft = useDraft("progress.photo", { weight: "", note: "" });
  const { weight, note } = draft.value;
  const setWeight = (w: string) => draft.setValue((d) => ({ ...d, weight: w }));
  const setNote = (n: string) => draft.setValue((d) => ({ ...d, note: n }));
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const busy = stage !== "idle";

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  /** Closing keeps the typed note/weight as a draft; `saved` also forgets it. */
  const reset = (saved = false) => {
    setFile(null);
    setTakenOn(today);
    setPose("front");
    if (saved) draft.clear();
    setError(null);
  };

  // An upload whose save we couldn't confirm (connection lost): retries reuse the same file, and the server treats a
  // second save of the same file as already done, so a retry never makes a second entry or loses the image.
  // `unconfirmed` marks a file whose earlier save may have succeeded on the server: it is never deleted from here, since
  // a saved photo may already point at it (the server only removes a file that no saved photo uses).
  const pending = useRef<{ file: File; path: string; unconfirmed: boolean } | null>(null);
  const reserved = useRef<{ file: File; path: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError("Choose a photo first.");
    if (pending.current?.file !== file) pending.current = null;
    setError(null);
    setStage("compressing");
    let blob: Blob;
    try {
      blob = await compressImage(file);
    } catch {
      setStage("idle");
      return setError("Couldn't read that image. Try a JPEG or PNG photo.");
    }
    if (blob.size > PHOTO_MAX_BYTES) {
      setStage("idle");
      return setError("That photo is too large even after compressing. Try a smaller one.");
    }
    setStage("uploading");
    const supabase = getBrowserSupabase();
    // A retry of the same photo keeps its file name, so it reuses its reservation instead of holding a second one.
    if (reserved.current?.file !== file) reserved.current = { file, path: photoPathFor(userId, crypto.randomUUID()) };
    const path = pending.current?.path ?? reserved.current.path;
    if (!pending.current) {
      const reservation = await reserveUpload(supabase, PROGRESS_PHOTO_BUCKET, path, blob.size);
      if (reservation === "limit" || reservation === "error") {
        setStage("idle");
        return setError(reservation === "limit" ? PHOTO_LIMIT_MESSAGE : photoUploadErrorMessage(null));
      }
      const { error: upErr } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
      // Already there: an earlier attempt uploaded it and only the reply was lost.
      if (upErr && !alreadyUploaded(upErr)) {
        setStage("idle");
        // The reservation said there was room, so a refusal now isn't the limit (the upload took too long, or was cut).
        const message = photoUploadErrorMessage(upErr);
        return setError(message === PHOTO_LIMIT_MESSAGE && reservation === "ok" ? UPLOAD_RETRY_MESSAGE : message);
      }
      pending.current = { file, path, unconfirmed: false };
    }
    setStage("saving");
    const res = await saveProgressPhotoAction({ path, takenOn, pose, note, weight }).catch(() => null);
    if (!res || (!res.ok && res.uncertain)) {
      // The server may have saved it: keep the file and let a retry confirm (no second entry).
      if (pending.current) pending.current.unconfirmed = true;
      setStage("idle");
      return setError("We couldn't confirm the save. Check your connection and tap Save again.");
    }
    if (!res.ok) {
      if (pending.current?.unconfirmed) {
        // An earlier attempt may have saved this photo; keep the file and the upload so a corrected retry confirms it.
        setStage("idle");
        return setError(res.error);
      }
      await supabase.storage.from(PROGRESS_PHOTO_BUCKET).remove([path]).catch(() => null);
      pending.current = null;
      setStage("idle");
      return setError(res.error);
    }
    pending.current = null;
    reserved.current = null;
    setStage("idle");
    reset(true);
    onOpenChange(false);
    router.refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent side="bottom">
        <DialogHeader>
          <DialogTitle>Add progress photo</DialogTitle>
          <DialogDescription>Stored privately with our hosting provider; only your account can open them. Never sent to the AI Coach or to anyone else. They&apos;re resized on this device before upload and location data is removed.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <input
              id={`${ids}-file`}
              type="file"
              accept="image/*"
              className="peer sr-only"
              disabled={busy}
              onChange={(e) => {
                setError(null);
                setFile(e.target.files?.[0] ?? null);
              }}
            />
            <label
              htmlFor={`${ids}-file`}
              className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-tone/40 bg-elevated/60 p-3 text-center text-sm text-muted-foreground transition-colors hover:border-tone-text/80 peer-focus-visible:ring-2 peer-focus-visible:ring-gold-highlight"
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Selected photo preview" className="max-h-56 rounded-xl object-contain" />
              ) : (
                <>
                  <ImagePlus className="size-7 text-tone-text" aria-hidden />
                  <span className="font-semibold text-foreground">Take or choose a photo</span>
                  <span className="text-xs">JPEG, PNG or WebP</span>
                </>
              )}
              {preview && <span className="text-xs text-tone-text">Tap to change</span>}
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor={`${ids}-date`}>Date</Label>
              <Input id={`${ids}-date`} type="date" value={takenOn} max={today} required disabled={busy} onChange={(e) => setTakenOn(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${ids}-weight`}>Weight ({weightUnit(units)})</Label>
              <Input
                id={`${ids}-weight`}
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                placeholder="Optional"
                value={weight}
                disabled={busy}
                onChange={(e) => setWeight(e.target.value)}
              />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground/90">Pose</legend>
            <div className="grid grid-cols-4 gap-2">
              {PHOTO_POSES.map((p) => (
                <label
                  key={p}
                  className={cn(
                    "flex h-11 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-highlight",
                    pose === p ? "border-tone-text/80 bg-tone/10 text-tone-text" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <input type="radio" name="pose" value={p} checked={pose === p} onChange={() => setPose(p)} disabled={busy} className="sr-only" />
                  {titleCase(p)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor={`${ids}-note`}>Note</Label>
            <Textarea
              id={`${ids}-note`}
              value={note}
              maxLength={PHOTO_NOTE_MAX}
              placeholder="Optional — how you feel, what changed"
              className="min-h-20"
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
            <p className="text-right text-xs text-muted-foreground">
              {note.length}/{PHOTO_NOTE_MAX}
            </p>
          </div>
          {!weight && <p className="text-xs text-muted-foreground">Leave weight blank to use your logged bodyweight for that day, if any.</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy || !file} aria-busy={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {STAGE_LABEL[stage]}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ViewerDialog({ photo, units, onClose }: { photo: ProgressPhotoView | null; units: UnitSystem; onClose: () => void }) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const remove = () => {
    if (!photo) return;
    setError(null);
    start(async () => {
      const res = await deleteProgressPhotoAction(photo.id).catch(() => ({ ok: false as const, error: "You appear to be offline. Please try again." }));
      if (!res.ok) return setError(res.error);
      setConfirmOpen(false);
      onClose();
      router.refresh();
    });
  };

  return (
    <>
      <Dialog
        open={Boolean(photo)}
        onOpenChange={(o) => {
          if (!o) {
            setError(null);
            onClose();
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          {photo && (
            <>
              <DialogHeader>
                <DialogTitle>{formatDate(photo.takenOn)}</DialogTitle>
                <DialogDescription>
                  {titleCase(photo.pose)} pose{photo.weightKg != null ? ` · ${formatWeight(photo.weightKg, units)}` : ""}
                </DialogDescription>
              </DialogHeader>
              <PhotoImage photo={photo} alt={`Progress photo, ${photo.pose} pose, ${formatDate(photo.takenOn)}`} className="max-h-[65dvh] min-h-48 w-full rounded-xl bg-black object-contain" />
              {photo.note && <p className="mt-3 whitespace-pre-wrap text-sm">{photo.note}</p>}
              {error && (
                <p role="alert" className="mt-3 text-sm text-destructive-foreground">
                  {error}
                </p>
              )}
              <div className="mt-4 flex justify-end">
                <Button variant="ghost" className="text-destructive-foreground" onClick={() => setConfirmOpen(true)}>
                  <Trash2 aria-hidden /> Delete photo
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={confirmOpen} onOpenChange={(o) => !pending && setConfirmOpen(o)}>
        <DialogContent role="alertdialog" className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this photo?</DialogTitle>
            <DialogDescription>It will be permanently removed. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="mb-3 text-sm text-destructive-foreground">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="destructive" onClick={remove} disabled={pending} aria-busy={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Alignment guides over a comparison photo: thirds and a centre line, to check both photos were framed the same way. */
function AlignmentGuides() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0" data-testid="photo-guides">
      {[33.333, 66.666].map((y) => (
        <span key={`h${y}`} className="absolute inset-x-0 border-t border-dashed border-tone/60" style={{ top: `${y}%` }} />
      ))}
      {[33.333, 50, 66.666].map((x) => (
        <span key={`v${x}`} className={cn("absolute inset-y-0 border-l border-dashed", x === 50 ? "border-tone-text/80" : "border-tone/60")} style={{ left: `${x}%` }} />
      ))}
    </span>
  );
}

function CompareDialog({ pair, units, onClose }: { pair: [ProgressPhotoView, ProgressPhotoView] | null; units: UnitSystem; onClose: () => void }) {
  const cmp = pair ? comparePhotos(pair[0], pair[1]) : null;
  const delta = cmp?.weightDeltaKg;
  const [mode, setMode] = useState<"side" | "overlay">("side");
  const [afterOpacity, setAfterOpacity] = useState(50);
  const [guides, setGuides] = useState(false);
  const differentPose = Boolean(cmp && cmp.before.pose !== cmp.after.pose);
  return (
    <Dialog open={Boolean(cmp)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        {cmp && (
          <>
            <DialogHeader>
              <DialogTitle>Before &amp; after</DialogTitle>
              <DialogDescription>
                {cmp.days === 0 ? "Same day" : `${cmp.days} day${cmp.days === 1 ? "" : "s"} apart`}
                {delta != null &&
                  ` · ${delta === 0 ? "no weight change" : `${delta > 0 ? "+" : "−"}${displayWeight(Math.abs(delta), units)} ${weightUnit(units)}`}`}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Comparison view">
              {(
                [
                  ["side", "Side by side"],
                  ["overlay", "Overlay"],
                ] as const
              ).map(([m, label]) => (
                <Button key={m} size="sm" variant={mode === m ? "default" : "secondary"} aria-pressed={mode === m} onClick={() => setMode(m)}>
                  {label}
                </Button>
              ))}
              <label className="ml-auto inline-flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} className="size-5 accent-[var(--gold)]" />
                Alignment guides
              </label>
            </div>
            {differentPose && (
              <p className="text-xs text-tone-text">
                These photos are different poses ({cmp.before.pose} and {cmp.after.pose}), so they won&apos;t line up.
              </p>
            )}
            {mode === "overlay" ? (
              <div className="space-y-2" data-testid="photo-overlay">
                <div className="relative mx-auto aspect-[3/4] w-full max-w-md overflow-hidden rounded-xl bg-black">
                  <PhotoImage photo={cmp.before} alt={`Before: ${cmp.before.pose} pose, ${formatDate(cmp.before.takenOn)}`} className="absolute inset-0 size-full object-contain" />
                  <PhotoImage
                    photo={cmp.after}
                    alt={`After: ${cmp.after.pose} pose, ${formatDate(cmp.after.takenOn)}`}
                    className="absolute inset-0 size-full object-contain"
                    style={{ opacity: afterOpacity / 100 }}
                  />
                  {guides && <AlignmentGuides />}
                </div>
                <label className="mx-auto block max-w-md text-sm">
                  <span className="flex justify-between text-xs text-muted-foreground">
                    <span>Before {formatDate(cmp.before.takenOn)}</span>
                    <span>After {formatDate(cmp.after.takenOn)}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={afterOpacity}
                    onChange={(e) => setAfterOpacity(Number(e.target.value))}
                    aria-label="Blend between before and after"
                    className="mt-1 h-11 w-full accent-[var(--gold)]"
                  />
                </label>
                <p className="mx-auto max-w-md text-center text-xs text-muted-foreground">
                  The photos only line up as well as they were taken: same distance, height, pose and lighting. Nothing is measured from them.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:gap-4">
                {(
                  [
                    ["Before", cmp.before],
                    ["After", cmp.after],
                  ] as const
                ).map(([label, p]) => (
                  <figure key={label} className="space-y-2">
                    <span className="relative block">
                      <PhotoImage photo={p} alt={`${label}: ${p.pose} pose, ${formatDate(p.takenOn)}`} className="aspect-[3/4] w-full rounded-xl bg-black object-contain" />
                      {guides && <AlignmentGuides />}
                    </span>
                    <figcaption className="text-center text-xs sm:text-sm">
                      <span className="block font-semibold uppercase tracking-wider text-tone-text">{label}</span>
                      <span className="block text-muted-foreground">{formatDate(p.takenOn)}</span>
                      <span className="block text-muted-foreground">{p.weightKg != null ? formatWeight(p.weightKg, units) : "No weight"}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {delta == null && <p className="mt-3 text-center text-xs text-muted-foreground">Add a weight to both photos (or log bodyweight on those days) to see the change.</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ProgressPhotos({
  photos,
  olderHref = null,
  newerHref = null,
  userId,
  units,
  today,
  canCompare,
}: {
  photos: ProgressPhotoView[];
  /** Where "Show older" loads the next page of photos; null when every photo is shown. */
  olderHref?: string | null;
  /** Back to the newest photos, when an older page (beyond the quota) is shown. */
  newerHref?: string | null;
  userId: string;
  units: UnitSystem;
  today: string;
  /** Side-by-side comparisons are a Pro feature; adding and viewing photos is free. */
  canCompare: boolean;
}) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const viewing = viewingId ? (byId.get(viewingId) ?? null) : null;
  const pairPhotos = selected.map((id) => byId.get(id)).filter((p): p is ProgressPhotoView => Boolean(p));
  const pair = compareOpen && pairPhotos.length === 2 ? ([pairPhotos[0]!, pairPhotos[1]!] as [ProgressPhotoView, ProgressPhotoView]) : null;

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 2 ? [s[1]!, id] : [...s, id]));

  const exitCompare = () => {
    setComparing(false);
    setSelected([]);
  };

  return (
    <section id="photos" className="scroll-mt-24" aria-labelledby="photos-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="photos-title" className="flex items-center gap-2 font-display text-2xl font-bold uppercase">
            <Camera className="size-5 text-tone-text" aria-hidden /> Progress photos
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 text-gold" aria-hidden /> Stored privately; only your account can open them.
          </p>
        </div>
        <div className="flex gap-2">
          {photos.length >= 2 && !comparing && canCompare && (
            <Button variant="secondary" onClick={() => setComparing(true)}>
              <Columns2 aria-hidden /> Compare
            </Button>
          )}
          {photos.length >= 2 && !canCompare && (
            <Button asChild variant="secondary">
              <Link href="/profile/billing">
                <Columns2 aria-hidden /> Compare with Pro
              </Link>
            </Button>
          )}
          {!comparing && (
            <Button onClick={() => setUploadOpen(true)}>
              <ImagePlus aria-hidden /> Add photo
            </Button>
          )}
        </div>
      </div>

      {comparing && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-tone/40 bg-tone/5 p-3" role="status">
          <p className="text-sm">
            Select two photos to compare <span className="text-muted-foreground">({selected.length}/2)</span>
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={exitCompare}>
              <X aria-hidden /> Cancel
            </Button>
            <Button onClick={() => setCompareOpen(true)} disabled={pairPhotos.length !== 2}>
              <Columns2 aria-hidden /> Compare
            </Button>
          </div>
        </div>
      )}

      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((p) => {
            const order = selected.indexOf(p.id);
            const isSelected = order >= 0;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => (comparing ? toggle(p.id) : setViewingId(p.id))}
                  aria-pressed={comparing ? isSelected : undefined}
                  aria-label={`${comparing ? (isSelected ? "Deselect" : "Select") : "View"} ${p.pose} photo from ${formatDate(p.takenOn)}`}
                  className={cn(
                    "group relative block aspect-[3/4] w-full overflow-hidden rounded-xl border bg-elevated transition-[border-color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight active:scale-[0.98]",
                    isSelected ? "border-tone-text/80 ring-2 ring-gold" : "border-border hover:border-tone/60",
                  )}
                >
                  <PhotoImage photo={p} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2 pb-1.5 pt-5 text-left text-xs leading-tight text-white">
                    <span className="block font-semibold">{formatDate(p.takenOn)}</span>
                    <span className="block text-white/70">{titleCase(p.pose)}</span>
                  </span>
                  {comparing && (
                    <span
                      aria-hidden
                      className={cn(
                        "absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full border text-xs font-bold",
                        isSelected ? "border-tone-text/80 bg-tone-text text-black" : "border-white/70 bg-black/50 text-transparent",
                      )}
                    >
                      {isSelected ? order + 1 : <Check className="size-3" />}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={Camera}
          title="No photos yet"
          description="Photos show change the scale can't. Take one today in good light, same spot, same pose — and again in a few weeks."
          action={
            <Button onClick={() => setUploadOpen(true)}>
              <ImagePlus aria-hidden /> Add your first photo
            </Button>
          }
        />
      )}
      {((olderHref && photos.length > 0) || newerHref) && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {newerHref && (
            <Button asChild variant="ghost">
              <Link href={newerHref} data-testid="photos-show-newest">
                Back to newest photos
              </Link>
            </Button>
          )}
          {olderHref && photos.length > 0 && (
            <Button asChild variant="secondary">
              <Link href={olderHref} scroll={false} data-testid="photos-show-older">
                Show older photos
              </Link>
            </Button>
          )}
        </div>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} userId={userId} units={units} today={today} />
      <ViewerDialog photo={viewing} units={units} onClose={() => setViewingId(null)} />
      <CompareDialog pair={pair} units={units} onClose={() => setCompareOpen(false)} />
    </section>
  );
}
