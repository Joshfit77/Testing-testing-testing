import Link from "next/link";
import { Trash2 } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { ExerciseMediaUpload } from "@/components/admin/exercise-media-upload";
import { MediaMetaFields } from "@/components/admin/media-meta-fields";
import { AdminNav } from "@/components/admin/admin-nav";
import { PageHeader } from "@/components/common/page-header";
import { ActionButton } from "@/components/common/action-button";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MOVEMENT_PATTERNS } from "@/lib/domain/types";
import type { ExerciseRow } from "@/lib/types/db";
import { getServerSupabase } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { hiddenReason, mediaFromRow, mediaKindLabel, mediaReviewLabel, MEDIA_ANGLE_LABELS, type ExerciseMediaItem, type HiddenReason } from "@/lib/exercise-media-model";
import { isoDateInTz } from "@/lib/domain/dates";
import { requireAdmin } from "@/server/auth";
import {
  addExerciseMediaAction,
  deleteExerciseMediaAction,
  recordExerciseMediaReviewAction,
  saveExerciseAction,
  setExerciseMediaPublishedAction,
  withdrawExerciseMediaReviewAction,
} from "@/server/actions/admin";

const HIDDEN_LABELS: Record<HiddenReason, string> = {
  unpublished: "Hidden from members (not published)",
  retired: "Hidden from members (retired)",
  licence_expired: "Hidden from members (the licence has ended)",
  superseded: "Hidden from members (a newer version is live)",
};

export const metadata = { title: "Admin · Exercises" };

export default async function AdminExercisesPage({ searchParams }: { searchParams: Promise<{ id?: string; q?: string }> }) {
  const sp = await searchParams;
  await requireAdmin();
  const supabase = await getServerSupabase();
  let q = supabase.from("exercises").select("id, slug, name, category, is_published").order("name");
  if (sp.q) q = q.ilike("name", `%${sp.q.replace(/[%_]/g, "").slice(0, 60)}%`);
  const { data: list } = await q;
  const { data: selectedData } = sp.id ? await supabase.from("exercises").select("*").eq("id", sp.id).maybeSingle() : { data: null };
  const ex = selectedData as ExerciseRow | null;
  const { data: mediaRows } = ex ? await supabase.from("exercise_media").select("*").eq("exercise_id", ex.id) : { data: [] };
  const media = ((mediaRows ?? []) as Record<string, unknown>[]).map((r) => mediaFromRow(r, publicEnv.supabaseUrl)).filter((m): m is ExerciseMediaItem => m !== null);
  const today = isoDateInTz(new Date());

  return (
    <div>
      <PageHeader eyebrow="Admin" title="Exercises" />
      <AdminNav current="/admin/exercises" />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <section className="rounded-2xl border border-border bg-card p-4">
          <form className="mb-3 flex gap-2">
            <Input name="q" defaultValue={sp.q ?? ""} placeholder="Search" aria-label="Search exercises" className="h-9" />
            <Button size="sm" variant="secondary" type="submit">
              Go
            </Button>
          </form>
          <Button asChild size="sm" className="mb-3 w-full">
            <Link href="/admin/exercises">+ New exercise</Link>
          </Button>
          <ul className="max-h-[70dvh] space-y-1 overflow-y-auto text-sm">
            {(list ?? []).map((e) => (
              <li key={e.id as string}>
                <Link href={`/admin/exercises?id=${e.id}`} className={`block rounded-lg px-2 py-1.5 hover:bg-elevated ${e.id === sp.id ? "bg-gold/10 text-gold-highlight" : ""}`}>
                  {e.name as string} {!e.is_published && <span className="text-xs text-muted-foreground">(draft)</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-4">
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="mb-4 font-display text-lg font-semibold uppercase">{ex ? `Edit ${ex.name}` : "New exercise"}</h2>
            <ActionForm action={saveExerciseAction} key={ex?.id ?? "new"}>
              {ex && <input type="hidden" name="id" value={ex.id} />}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" name="name" defaultValue={ex?.name} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="slug">Slug</Label>
                  <Input id="slug" name="slug" defaultValue={ex?.slug} required pattern="[a-z0-9-]+" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="category">Category</Label>
                  <NativeSelect id="category" name="category" defaultValue={ex?.category ?? "strength"}>
                    {["strength", "conditioning", "mobility", "plyometric", "cardio", "core"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="movementPattern">Movement pattern</Label>
                  <NativeSelect id="movementPattern" name="movementPattern" defaultValue={ex?.movement_pattern ?? "other"}>
                    {MOVEMENT_PATTERNS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="difficulty">Difficulty</Label>
                  <NativeSelect id="difficulty" name="difficulty" defaultValue={ex?.difficulty ?? "beginner"}>
                    {["beginner", "intermediate", "advanced"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="equipment">Equipment (comma separated)</Label>
                  <Input id="equipment" name="equipment" defaultValue={ex?.equipment.join(", ")} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="primaryMuscles">Primary muscles (comma separated)</Label>
                <Input id="primaryMuscles" name="primaryMuscles" defaultValue={ex?.primary_muscles.join(", ")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" name="description" defaultValue={ex?.description} />
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="instructions">Instructions (one per line)</Label>
                  <Textarea id="instructions" name="instructions" defaultValue={ex?.instructions.join("\n")} className="min-h-40" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="formCues">Form cues (one per line)</Label>
                  <Textarea id="formCues" name="formCues" defaultValue={ex?.form_cues.join("\n")} className="min-h-40" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="commonMistakes">Common mistakes (one per line)</Label>
                  <Textarea id="commonMistakes" name="commonMistakes" defaultValue={ex?.common_mistakes.join("\n")} className="min-h-40" />
                </div>
              </div>
              <div className="flex gap-6 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="isPublished" defaultChecked={ex?.is_published ?? false} className="size-5 accent-gold" /> Published
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="isTimed" defaultChecked={ex?.is_timed ?? false} className="size-5 accent-gold" /> Timed exercise
                </label>
              </div>
            </ActionForm>
          </section>
          {ex && (
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-1 font-display text-lg font-semibold uppercase">Demonstration media</h2>
              <p className="mb-4 text-xs text-muted-foreground">Only add media you own or are licensed to use. The license is shown to users.</p>
              <ul className="mb-4 space-y-3 text-sm" data-testid="admin-media-list">
                {media.map((m) => {
                  const hidden = hiddenReason(m, media, today);
                  const review = mediaReviewLabel(m.review);
                  return (
                    <li key={m.id} className="space-y-2 rounded-lg bg-elevated/60 px-3 py-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {mediaKindLabel(m)}
                            {m.angle ? ` · ${MEDIA_ANGLE_LABELS[m.angle]} view` : ""} · version {m.version} · {m.placement === "primary" ? "main demonstration" : "beside the animation"}
                          </p>
                          <a href={m.url} target="_blank" rel="noopener noreferrer" className="block truncate text-gold-highlight hover:underline">
                            {m.hosted ? `${decodeURIComponent(m.url.split("/exercise-media/")[1] ?? m.url)} (uploaded)` : m.url}
                          </a>
                          <p className="text-xs text-muted-foreground">
                            Licence: {m.license}
                            {m.rightsHolder ? ` · ${m.rightsHolder}` : ""}
                            {m.licenseExpiresOn ? ` · ends ${m.licenseExpiresOn}` : ""}
                          </p>
                          <p className={review.reviewed ? "text-xs text-success-foreground" : "text-xs text-muted-foreground"}>{review.text}</p>
                          {hidden && <p className="text-xs font-semibold text-gold-highlight">{HIDDEN_LABELS[hidden]}</p>}
                        </div>
                        <ActionButton action={deleteExerciseMediaAction} fields={{ id: m.id }} size="icon-sm" variant="ghost" aria-label="Delete media" confirmMessage={m.hosted ? "Delete this media and its uploaded file?" : "Delete this media link?"}>
                          <Trash2 aria-hidden />
                        </ActionButton>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <ActionButton action={setExerciseMediaPublishedAction} fields={{ id: m.id, published: String(!m.published) }} size="sm" variant="secondary">
                          {m.published ? "Hide from members" : "Show to members"}
                        </ActionButton>
                        {review.reviewed && (
                          <ActionButton action={withdrawExerciseMediaReviewAction} fields={{ id: m.id }} size="sm" variant="ghost" confirmMessage="Withdraw this review? The media will be labelled as not yet reviewed.">
                            Withdraw review
                          </ActionButton>
                        )}
                      </div>
                      {!review.reviewed && (
                        <details className="rounded-lg border border-border px-3 py-2">
                          <summary className="cursor-pointer text-sm font-semibold">Record a qualified review</summary>
                          <p className="mt-2 text-xs text-muted-foreground">
                            Only record a review that took place. The reviewer&apos;s name and qualification are shown to members beside this media.
                          </p>
                          <ActionForm action={recordExerciseMediaReviewAction} submitLabel="Record review" resetOnSuccess>
                            <input type="hidden" name="id" value={m.id} />
                            <div className="grid gap-3 md:grid-cols-3">
                              <div className="space-y-1">
                                <Label htmlFor={`rev-by-${m.id}`}>Reviewer&apos;s name</Label>
                                <Input id={`rev-by-${m.id}`} name="reviewedBy" required maxLength={120} />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor={`rev-cred-${m.id}`}>Qualification</Label>
                                <Input id={`rev-cred-${m.id}`} name="reviewerCredential" required maxLength={200} placeholder="e.g. CSCS, physiotherapist" />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor={`rev-on-${m.id}`}>Date of review</Label>
                                <Input id={`rev-on-${m.id}`} name="reviewedOn" type="date" required max={today} />
                              </div>
                            </div>
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="confirm" className="size-5 accent-gold" /> I confirm this person reviewed this media and holds this qualification.
                            </label>
                          </ActionForm>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
              <h3 className="mb-2 text-sm font-semibold">Upload a file</h3>
              <ExerciseMediaUpload exerciseId={ex.id} slug={ex.slug} exerciseName={ex.name} />
              <h3 className="mb-2 mt-6 border-t border-border pt-4 text-sm font-semibold">Or add an HTTPS link</h3>
              <ActionForm action={addExerciseMediaAction} submitLabel="Add media" resetOnSuccess>
                <input type="hidden" name="exerciseId" value={ex.id} />
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="mediaType">Type</Label>
                    <NativeSelect id="mediaType" name="mediaType">
                      <option value="image">Image</option>
                      <option value="video">Video</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="externalUrl">HTTPS URL</Label>
                    <Input id="externalUrl" name="externalUrl" type="url" required placeholder="https:// — a YouTube or Vimeo video, or an image file" />
                    <p className="text-xs text-muted-foreground">Video files are uploaded above; only YouTube and Vimeo videos can be linked.</p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="license">License</Label>
                    <Input id="license" name="license" required placeholder="e.g. Owned / CC BY 4.0" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="attribution">Attribution</Label>
                    <Input id="attribution" name="attribution" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="altText">Alt text</Label>
                  <Input id="altText" name="altText" required />
                </div>
                <MediaMetaFields idPrefix="link" />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="confirm" className="size-5 accent-gold" /> I confirm we have the right to use this media.
                </label>
              </ActionForm>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
