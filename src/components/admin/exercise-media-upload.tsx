"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { publicEnv } from "@/lib/env";
import {
  AI_MEDIA_LICENSE,
  EXERCISE_MEDIA_ACCEPT,
  EXERCISE_MEDIA_BUCKET,
  EXERCISE_MEDIA_IMAGE_MAX_BYTES,
  EXERCISE_MEDIA_MAX_BYTES,
  EXERCISE_MEDIA_TYPES,
  extensionForMime,
} from "@/lib/exercise-media";
import { addUploadedExerciseMediaAction, discardExerciseMediaUploadAction } from "@/server/actions/admin";
import { MediaMetaFields } from "./media-meta-fields";

const META_FIELDS: ReadonlySet<string> = new Set(["source", "angle", "placement", "version", "rightsHolder", "licenseUrl", "licenseExpiresOn"]);

type Status = { kind: "idle" } | { kind: "uploading"; pct: number } | { kind: "saving" } | { kind: "done"; message: string } | { kind: "error"; message: string };

/** Sends a file with progress and turns a failed upload into a message an admin can act on. */
function sendWithProgress(xhr: XMLHttpRequest, file: File, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.responseText);
      let message = `Upload failed (HTTP ${xhr.status}).`;
      let code: string | undefined;
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        code = typeof body.error === "string" ? body.error : undefined;
        if (body.message || body.error) message = `Upload failed: ${body.message ?? body.error}`;
      } catch {
        /* non-JSON body */
      }
      if (code === "second_factor_required") message = "Upload refused — enter a code from your authenticator app at /admin/mfa (admin two-step sign-in), then try again.";
      else if (code === "forbidden_origin") message = "Upload refused — open the admin page from this site's own address, then try again.";
      else if (xhr.status === 403 || /row-level security/i.test(message)) message = "Upload refused — only admins can upload exercise media.";
      if (xhr.status === 413 || /maximum allowed size/i.test(message)) message = "That file is larger than the upload limit.";
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Upload failed — check your connection."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.send(file);
  });
}

/** Videos upload straight from the browser to Supabase Storage with progress (the storage policy only allows admins). */
async function uploadVideo(path: string, file: File, accessToken: string, onProgress: (pct: number) => void): Promise<string> {
  const xhr = new XMLHttpRequest();
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  xhr.open("POST", `${publicEnv.supabaseUrl}/storage/v1/object/${EXERCISE_MEDIA_BUCKET}/${encoded}`);
  xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
  xhr.setRequestHeader("apikey", publicEnv.supabaseAnonKey);
  xhr.setRequestHeader("x-upsert", "false");
  xhr.setRequestHeader("cache-control", "max-age=3600");
  xhr.setRequestHeader("Content-Type", file.type);
  await sendWithProgress(xhr, file, onProgress);
  return path;
}

/**
 * Images go through the server, which re-encodes them without their metadata (location, camera, owner) before they
 * reach the public bucket. Returns the path the server stored the image at.
 */
async function uploadImage(exerciseId: string, file: File, onProgress: (pct: number) => void): Promise<string> {
  const xhr = new XMLHttpRequest();
  xhr.open("POST", `/api/admin/exercise-media?exerciseId=${encodeURIComponent(exerciseId)}`);
  xhr.setRequestHeader("Content-Type", file.type);
  const text = await sendWithProgress(xhr, file, onProgress);
  const path = (JSON.parse(text) as { path?: unknown }).path;
  if (typeof path !== "string") throw new Error("Upload failed: the server didn't say where it stored the image.");
  return path;
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ExerciseMediaUpload({ exerciseId, slug, exerciseName }: { exerciseId: string; slug: string; exerciseName: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [license, setLicense] = useState("");
  const [attribution, setAttribution] = useState("");
  const [altText, setAltText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "uploading" || status.kind === "saving";

  const pick = (f: File | null) => {
    setStatus({ kind: "idle" });
    if (!f) return setFile(null);
    const ext = extensionForMime(f.type, f.name);
    if (!ext) {
      setFile(null);
      return setStatus({ kind: "error", message: "Choose an MP4 or WebM video, or a JPEG, PNG or WebP image." });
    }
    if (f.size > EXERCISE_MEDIA_MAX_BYTES) {
      setFile(null);
      return setStatus({ kind: "error", message: `That file is ${formatSize(f.size)} — the limit is 50 MB. Compress or shorten it first.` });
    }
    if (EXERCISE_MEDIA_TYPES[ext].mediaType === "image" && f.size > EXERCISE_MEDIA_IMAGE_MAX_BYTES) {
      setFile(null);
      return setStatus({ kind: "error", message: `That image is ${formatSize(f.size)} — the limit for images is ${formatSize(EXERCISE_MEDIA_IMAGE_MAX_BYTES)}. Resize it first.` });
    }
    setFile(f);
    if (!altText) setAltText(`${exerciseName} demonstration`);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The optional details (source, version, licence terms) are plain named inputs in the form.
    const details = Object.fromEntries([...new FormData(e.currentTarget)].filter(([k, v]) => typeof v === "string" && META_FIELDS.has(k))) as Record<string, string>;
    if (!file) return setStatus({ kind: "error", message: "Choose a file to upload." });
    if (!confirm) return setStatus({ kind: "error", message: "Confirm you have the right to use this media." });
    if (license.trim().length < 2) return setStatus({ kind: "error", message: "Enter the license." });
    if (altText.trim().length < 3) return setStatus({ kind: "error", message: "Enter alt text describing the media." });
    const ext = extensionForMime(file.type, file.name);
    if (!ext) return setStatus({ kind: "error", message: "Unsupported file type." });
    const typed = new File([file], file.name, { type: EXERCISE_MEDIA_TYPES[ext].mime });
    const progress = (pct: number) => setStatus({ kind: "uploading", pct });
    let path: string;
    if (EXERCISE_MEDIA_TYPES[ext].mediaType === "image") {
      setStatus({ kind: "uploading", pct: 0 });
      try {
        path = await uploadImage(exerciseId, typed, progress);
      } catch (err) {
        return setStatus({ kind: "error", message: (err as Error).message });
      }
    } else {
      // Loaded on demand so the Supabase browser client isn't in the admin page's initial bundle.
      const { getBrowserSupabase } = await import("@/lib/supabase/client");
      const { data } = await getBrowserSupabase().auth.getSession();
      const token = data.session?.access_token;
      if (!token) return setStatus({ kind: "error", message: "Your session expired — sign in again." });
      setStatus({ kind: "uploading", pct: 0 });
      try {
        path = await uploadVideo(`${slug}/${crypto.randomUUID()}.${ext}`, typed, token, progress);
      } catch (err) {
        return setStatus({ kind: "error", message: (err as Error).message });
      }
    }
    setStatus({ kind: "saving" });
    try {
      const res = await addUploadedExerciseMediaAction({ exerciseId, storagePath: path, license, attribution, altText, confirm, ...details });
      if (!res.ok) {
        const details = res.fieldErrors ? ` ${Object.values(res.fieldErrors).join(" ")}` : "";
        // The action removes the file itself when the insert fails; this also covers validation failures.
        await discardExerciseMediaUploadAction({ exerciseId, storagePath: path }).catch(() => undefined);
        return setStatus({ kind: "error", message: `${res.message ?? "Couldn't save the media."}${details}` });
      }
      setStatus({ kind: "done", message: res.message ?? "Media added." });
      setFile(null);
      setConfirm(false);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch {
      setStatus({ kind: "error", message: "The file uploaded but saving the record failed. Refresh and check the list; delete any duplicate." });
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="space-y-1">
        <Label htmlFor="upload-file">Video or image file</Label>
        <Input
          ref={fileRef}
          id="upload-file"
          type="file"
          accept={EXERCISE_MEDIA_ACCEPT}
          disabled={busy}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
          className="h-auto py-2"
        />
        <p className="text-xs text-muted-foreground">
          MP4/WebM video up to 50 MB (export it without location or camera details) or JPEG/PNG/WebP image up to 10 MB (its location and
          camera details are removed). Short 5–8 s loops work best. Saved to {EXERCISE_MEDIA_BUCKET}/{slug}/.
          {file ? ` Selected: ${file.name} (${formatSize(file.size)}).` : ""}
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="upload-license">License</Label>
            <button type="button" className="text-xs text-gold-highlight hover:underline" onClick={() => setLicense(AI_MEDIA_LICENSE)}>
              Use AI-generated license
            </button>
          </div>
          <Input id="upload-license" value={license} onChange={(e) => setLicense(e.target.value)} maxLength={200} placeholder="e.g. Owned / AI-generated, owned by Narrow Gate Fitness" disabled={busy} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="upload-attribution">Attribution (optional)</Label>
          <Input id="upload-attribution" value={attribution} onChange={(e) => setAttribution(e.target.value)} maxLength={200} disabled={busy} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="upload-alt">Alt text</Label>
        <Input id="upload-alt" value={altText} onChange={(e) => setAltText(e.target.value)} maxLength={200} disabled={busy} />
      </div>
      <MediaMetaFields idPrefix="upload" disabled={busy} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} disabled={busy} className="size-5 accent-gold" /> I confirm we have the right to use this media
        and I&apos;ve checked it shows correct form.
      </label>
      {status.kind === "uploading" && (
        <div className="space-y-1" role="status">
          <div className="h-2 overflow-hidden rounded-full bg-elevated" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status.pct}>
            <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${status.pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">Uploading… {status.pct}%</p>
        </div>
      )}
      {status.kind === "saving" && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving…
        </p>
      )}
      {status.kind === "error" && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {status.message}
        </p>
      )}
      {status.kind === "done" && (
        <p role="status" className="text-sm text-success-foreground">
          {status.message}
        </p>
      )}
      <Button type="submit" size="sm" disabled={busy || !file}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Upload
      </Button>
    </form>
  );
}
