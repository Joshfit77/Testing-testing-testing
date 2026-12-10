"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import { actionError, actionInvalid, actionOk, type ActionState } from "@/lib/action-state";
import { adminCategorySchema, adminContentSchema, adminExerciseSchema, adminProgramSchema } from "@/lib/validation/schemas";
import { MOVEMENT_PATTERNS } from "@/lib/domain/types";
import { EXERCISE_MEDIA_BUCKET, parseExerciseMediaPath } from "@/lib/exercise-media";
import { MEDIA_ANGLES, MEDIA_PLACEMENTS, MEDIA_SOURCES } from "@/lib/exercise-media-model";
import { videoEmbedUrl } from "@/lib/media";
import { requireAdmin } from "@/server/auth";
import { isServiceRoleConfigured } from "@/server/env";
import { logError } from "@/server/log";

const uuid = z.string().uuid();
const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
const csv = (s: string) =>
  s
    .split(",")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);

async function audit(actorId: string, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}) {
  if (!isServiceRoleConfigured()) {
    logError("admin.audit", new Error("Service role not configured; audit entry not written"), { action });
    return;
  }
  const { error } = await getServiceSupabase().from("admin_audit_logs").insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, details });
  if (error) logError("admin.audit", error);
}

export async function saveExerciseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = adminExerciseSchema.safeParse({
    ...Object.fromEntries(formData),
    isPublished: formData.get("isPublished") === "on",
    isTimed: formData.get("isTimed") === "on",
  });
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  if (!(MOVEMENT_PATTERNS as readonly string[]).includes(v.movementPattern)) return actionError("Unknown movement pattern.", { movementPattern: "Invalid" });
  const row = {
    slug: v.slug,
    name: v.name,
    category: v.category,
    movement_pattern: v.movementPattern,
    difficulty: v.difficulty,
    description: v.description,
    primary_muscles: csv(v.primaryMuscles),
    equipment: csv(v.equipment),
    instructions: lines(v.instructions),
    form_cues: lines(v.formCues),
    common_mistakes: lines(v.commonMistakes),
    is_published: v.isPublished,
    is_timed: v.isTimed,
  };
  const supabase = await getServerSupabase();
  const id = uuid.safeParse(formData.get("id"));
  const { data, error } = id.success
    ? await supabase.from("exercises").update(row).eq("id", id.data).select("id").single()
    : await supabase.from("exercises").insert(row).select("id").single();
  if (error) return actionError(error.code === "23505" ? "That slug is already used." : "Couldn't save the exercise.");
  await audit(user.id, id.success ? "exercise.update" : "exercise.create", "exercise", data.id as string, { slug: v.slug });
  revalidatePath("/admin/exercises");
  return actionOk("Exercise saved.");
}

/** A blank form field counts as "not given". */
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/**
 * The optional details of a piece of media (migration 106). All optional: media added without them is stored exactly
 * as before, which also keeps adding media working on a database the migration has not reached yet.
 */
const mediaMetaShape = {
  source: z.preprocess(blank, z.enum(MEDIA_SOURCES).optional()),
  angle: z.preprocess(blank, z.enum(MEDIA_ANGLES).optional()),
  placement: z.preprocess(blank, z.enum(MEDIA_PLACEMENTS).optional()),
  version: z.preprocess(blank, z.coerce.number().int().min(1).max(999).optional()),
  rightsHolder: z.preprocess(blank, z.string().trim().max(200).optional()),
  licenseUrl: z.preprocess(blank, z.string().trim().url().startsWith("https://").max(500).optional()),
  licenseExpiresOn: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
};
type MediaMeta = { source?: string; angle?: string; placement?: string; version?: number; rightsHolder?: string; licenseUrl?: string; licenseExpiresOn?: string };

/** Only the columns the admin filled in. */
function mediaMetaColumns(v: MediaMeta): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (v.source) out.source = v.source;
  if (v.angle) out.angle = v.angle;
  if (v.placement) out.placement = v.placement;
  if (v.version && v.version > 1) out.version = v.version;
  if (v.rightsHolder) out.rights_holder = v.rightsHolder;
  if (v.licenseUrl) out.license_url = v.licenseUrl;
  if (v.licenseExpiresOn) out.license_expires_on = v.licenseExpiresOn;
  return out;
}

export async function addExerciseMediaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = z
    .object({
      exerciseId: uuid,
      mediaType: z.enum(["image", "video"]),
      externalUrl: z.string().trim().url().startsWith("https://"),
      license: z.string().trim().min(2).max(200),
      attribution: z.string().trim().max(200).optional().default(""),
      altText: z.string().trim().min(3).max(200),
      confirm: z.literal("on", { message: "Confirm you have the right to use this media" }),
      ...mediaMetaShape,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  // The app plays video only from its own storage, YouTube or Vimeo (its content security rules block any other
  // site), so a link to a video file elsewhere would be saved and never play.
  if (v.mediaType === "video" && !videoEmbedUrl(v.externalUrl)) {
    return actionError("Only YouTube and Vimeo video links can be shown. Upload the video file instead.", { externalUrl: "Use a YouTube or Vimeo link, or upload the file" });
  }
  const supabase = await getServerSupabase();
  const { data, error } = await supabase
    .from("exercise_media")
    .insert({ exercise_id: v.exerciseId, media_type: v.mediaType, external_url: v.externalUrl, license: v.license, attribution: v.attribution || null, alt_text: v.altText, ...mediaMetaColumns(v) })
    .select("id")
    .single();
  if (error) return actionError("Couldn't add media.");
  await audit(user.id, "exercise_media.create", "exercise_media", data.id as string, { exerciseId: v.exerciseId, license: v.license });
  revalidatePath("/admin/exercises");
  return actionOk("Media added.");
}

/**
 * Records a file the admin already uploaded from the browser to the exercise-media bucket
 * (the bucket's storage policy only lets admins write). Verifies the path is inside this
 * exercise's folder and that the object exists.
 */
export async function addUploadedExerciseMediaAction(input: unknown): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = z
    .object({
      exerciseId: uuid,
      storagePath: z.string().max(200),
      license: z.string().trim().min(2).max(200),
      attribution: z.string().trim().max(200).optional().default(""),
      altText: z.string().trim().min(3).max(200),
      confirm: z.literal(true, { message: "Confirm you have the right to use this media" }),
      ...mediaMetaShape,
    })
    .safeParse(input);
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const supabase = await getServerSupabase();
  const { data: ex } = await supabase.from("exercises").select("slug").eq("id", v.exerciseId).maybeSingle();
  if (!ex) return actionError("Exercise not found.");
  const slug = ex.slug as string;
  const info = parseExerciseMediaPath(slug, v.storagePath);
  if (!info) return actionError("That file isn't in this exercise's media folder.");
  const fileName = v.storagePath.slice(slug.length + 1);
  const { data: listed, error: listErr } = await supabase.storage.from(EXERCISE_MEDIA_BUCKET).list(slug, { search: fileName, limit: 10 });
  if (listErr) {
    logError("admin.media_verify", listErr);
    return actionError("Couldn't verify the upload. Try again.");
  }
  if (!listed?.some((o) => o.name === fileName)) return actionError("The uploaded file wasn't found in storage. Upload it again.");
  const { data, error } = await supabase
    .from("exercise_media")
    .insert({ exercise_id: v.exerciseId, media_type: info.mediaType, storage_path: v.storagePath, license: v.license, attribution: v.attribution || null, alt_text: v.altText, ...mediaMetaColumns(v) })
    .select("id")
    .single();
  if (error) {
    logError("admin.media_insert", error);
    // Don't leave an orphaned file behind.
    await supabase.storage.from(EXERCISE_MEDIA_BUCKET).remove([v.storagePath]);
    return actionError("Couldn't save the media record. The upload was removed — try again.");
  }
  await audit(user.id, "exercise_media.create", "exercise_media", data.id as string, { exerciseId: v.exerciseId, storagePath: v.storagePath, license: v.license });
  revalidatePath("/admin/exercises");
  revalidatePath(`/train/exercises/${slug}`);
  return actionOk("Media uploaded and added.");
}

/** Removes an uploaded file that never got a media record (e.g. saving the record failed in the browser). */
export async function discardExerciseMediaUploadAction(input: unknown): Promise<ActionState> {
  await requireAdmin();
  const parsed = z.object({ exerciseId: uuid, storagePath: z.string().max(200) }).safeParse(input);
  if (!parsed.success) return actionInvalid(parsed.error);
  const supabase = await getServerSupabase();
  const { data: ex } = await supabase.from("exercises").select("slug").eq("id", parsed.data.exerciseId).maybeSingle();
  if (!ex || !parseExerciseMediaPath(ex.slug as string, parsed.data.storagePath)) return actionError("Invalid path.");
  const { count } = await supabase.from("exercise_media").select("id", { count: "exact", head: true }).eq("storage_path", parsed.data.storagePath);
  if (count) return actionError("That file is in use.");
  const { error } = await supabase.storage.from(EXERCISE_MEDIA_BUCKET).remove([parsed.data.storagePath]);
  if (error) return actionError("Couldn't remove the file.");
  return actionOk();
}

export async function deleteExerciseMediaAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return;
  const supabase = await getServerSupabase();
  const { data: row } = await supabase.from("exercise_media").select("storage_path, exercise:exercises(slug)").eq("id", id.data).maybeSingle();
  const { error } = await supabase.from("exercise_media").delete().eq("id", id.data);
  if (error) {
    logError("admin.media_delete", error);
    return;
  }
  const storagePath = (row?.storage_path as string | null | undefined) ?? null;
  if (storagePath) {
    // Only delete the file if no other media row still points at it.
    const { count } = await supabase.from("exercise_media").select("id", { count: "exact", head: true }).eq("storage_path", storagePath);
    if (!count) {
      const { error: rmErr } = await supabase.storage.from(EXERCISE_MEDIA_BUCKET).remove([storagePath]);
      if (rmErr) logError("admin.media_delete_object", rmErr, { storagePath });
    }
  }
  await audit(user.id, "exercise_media.delete", "exercise_media", id.data, storagePath ? { storagePath } : {});
  revalidatePath("/admin/exercises");
  const slug = (row?.exercise as unknown as { slug?: string } | null)?.slug;
  if (slug) revalidatePath(`/train/exercises/${slug}`);
}

/** Revalidate the admin screen and the member page of the exercise a media row belongs to. */
async function revalidateMedia(supabase: Awaited<ReturnType<typeof getServerSupabase>>, id: string) {
  revalidatePath("/admin/exercises");
  const { data } = await supabase.from("exercise_media").select("exercise:exercises(slug)").eq("id", id).maybeSingle();
  const slug = (data?.exercise as unknown as { slug?: string } | null)?.slug;
  if (slug) revalidatePath(`/train/exercises/${slug}`);
}

/**
 * Records that a qualified person reviewed a piece of media. This is the only way media becomes "reviewed": an admin
 * enters the reviewer's name, their credential and the date, and confirms it. Nothing in the app sets it by itself.
 */
export async function recordExerciseMediaReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = z
    .object({
      id: uuid,
      reviewedBy: z.string().trim().min(2, "Enter the reviewer's name").max(120),
      reviewerCredential: z.string().trim().min(2, "Enter the reviewer's qualification").max(200),
      reviewedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date of the review"),
      confirm: z.literal("on", { message: "Confirm the review took place" }),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const reviewedAt = new Date(`${v.reviewedOn}T12:00:00Z`);
  if (Number.isNaN(reviewedAt.getTime()) || reviewedAt.getTime() > Date.now() + 36 * 3600 * 1000) return actionError("The review date can't be in the future.");
  const supabase = await getServerSupabase();
  const { data: updated, error } = await supabase
    .from("exercise_media")
    .update({ review_status: "reviewed", reviewed_by: v.reviewedBy, reviewer_credential: v.reviewerCredential, reviewed_at: reviewedAt.toISOString() })
    .eq("id", v.id)
    .select("id")
    .maybeSingle();
  if (error) {
    logError("admin.media_review", error);
    return actionError("Couldn't record the review. If the database has not been updated for media reviews yet, apply migration 106 first.");
  }
  if (!updated) return actionError("That media no longer exists.");
  await audit(user.id, "exercise_media.review", "exercise_media", v.id, { reviewedBy: v.reviewedBy, reviewerCredential: v.reviewerCredential, reviewedOn: v.reviewedOn });
  await revalidateMedia(supabase, v.id);
  return actionOk("Review recorded.");
}

/** Withdraws a recorded review (the media goes back to "not yet reviewed"). */
export async function withdrawExerciseMediaReviewAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return;
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("exercise_media").update({ review_status: "unreviewed", reviewed_by: null, reviewer_credential: null, reviewed_at: null }).eq("id", id.data);
  if (error) {
    logError("admin.media_review_withdraw", error);
    return;
  }
  await audit(user.id, "exercise_media.review_withdrawn", "exercise_media", id.data);
  await revalidateMedia(supabase, id.data);
}

/** Shows or hides a piece of media for members without deleting it (a draft awaiting review, or a clip taken down). */
export async function setExerciseMediaPublishedAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const parsed = z.object({ id: uuid, published: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("exercise_media").update({ is_published: parsed.data.published === "true" }).eq("id", parsed.data.id);
  if (error) {
    logError("admin.media_publish", error);
    return;
  }
  await audit(user.id, parsed.data.published === "true" ? "exercise_media.publish" : "exercise_media.unpublish", "exercise_media", parsed.data.id);
  await revalidateMedia(supabase, parsed.data.id);
}

export async function saveProgramAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return actionError("Invalid program.");
  const parsed = adminProgramSchema.safeParse({
    ...Object.fromEntries(formData),
    isPublished: formData.get("isPublished") === "on",
    categoryId: formData.get("categoryId") || null,
  });
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const supabase = await getServerSupabase();
  const { error } = await supabase
    .from("training_programs")
    .update({ name: v.name, summary: v.summary, description: v.description, tier: v.tier, is_published: v.isPublished, category_id: v.categoryId })
    .eq("id", id.data)
    .is("owner_id", null);
  if (error) return actionError("Couldn't save the program.");
  await audit(user.id, "program.update", "training_program", id.data, { tier: v.tier, published: v.isPublished });
  revalidatePath("/admin/programs");
  revalidatePath("/train");
  return actionOk("Program saved.");
}

export async function saveProgramExerciseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = z
    .object({
      id: uuid,
      sets: z.coerce.number().int().min(1).max(20),
      reps: z.string().trim().max(20),
      durationSeconds: z.preprocess((x) => (x === "" ? null : x), z.coerce.number().int().min(5).max(7200).nullable()),
      restSeconds: z.coerce.number().int().min(0).max(900),
      rpe: z.preprocess((x) => (x === "" ? null : x), z.coerce.number().min(1).max(10).nullable()),
      notes: z.string().trim().max(500),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  if (!v.reps && !v.durationSeconds) return actionError("Enter reps or a duration.");
  const supabase = await getServerSupabase();
  const { error } = await supabase
    .from("program_exercises")
    .update({ sets: v.sets, reps: v.reps || null, duration_seconds: v.durationSeconds, rest_seconds: v.restSeconds, rpe: v.rpe, notes: v.notes || null })
    .eq("id", v.id);
  if (error) return actionError("Couldn't save. Only curated programs can be edited here.");
  await audit(user.id, "program_exercise.update", "program_exercise", v.id);
  return actionOk("Saved.");
}

export async function saveCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = adminCategorySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const supabase = await getServerSupabase();
  const id = uuid.safeParse(formData.get("id"));
  const row = { slug: v.slug, name: v.name, description: v.description, sort_order: v.sortOrder };
  const { data, error } = id.success
    ? await supabase.from("program_categories").update(row).eq("id", id.data).select("id").single()
    : await supabase.from("program_categories").insert(row).select("id").single();
  if (error) return actionError(error.code === "23505" ? "That slug is already used." : "Couldn't save the category.");
  await audit(user.id, id.success ? "category.update" : "category.create", "program_category", data.id as string, { slug: v.slug });
  revalidatePath("/admin/categories");
  return actionOk("Category saved.");
}

export async function deleteCategoryAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return;
  const supabase = await getServerSupabase();
  await supabase.from("program_categories").delete().eq("id", id.data);
  await audit(user.id, "category.delete", "program_category", id.data);
  revalidatePath("/admin/categories");
}

export async function saveContentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = adminContentSchema.safeParse({ ...Object.fromEntries(formData), isPublished: formData.get("isPublished") === "on" });
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const supabase = await getServerSupabase();
  const id = uuid.safeParse(formData.get("id"));
  const row = { kind: v.kind, title: v.title, body: v.body, scripture_ref: v.scriptureRef || null, is_published: v.isPublished, published_at: v.isPublished ? new Date().toISOString() : null };
  const { data, error } = id.success
    ? await supabase.from("content_items").update(row).eq("id", id.data).select("id").single()
    : await supabase.from("content_items").insert(row).select("id").single();
  if (error) return actionError("Couldn't save the content.");
  await audit(user.id, id.success ? "content.update" : "content.create", "content_item", data.id as string, { kind: v.kind, published: v.isPublished });
  revalidatePath("/admin/content");
  return actionOk("Content saved.");
}

export async function deleteContentAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return;
  const supabase = await getServerSupabase();
  await supabase.from("content_items").delete().eq("id", id.data);
  await audit(user.id, "content.delete", "content_item", id.data);
  revalidatePath("/admin/content");
}

export async function toggleFlagAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const key = z.string().regex(/^[a-z0-9_]+$/).safeParse(formData.get("key"));
  if (!key.success) return;
  const enabled = formData.get("enabled") === "true";
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("feature_flags").update({ enabled }).eq("key", key.data);
  if (!error) await audit(user.id, "flag.update", "feature_flag", key.data, { enabled });
  revalidatePath("/admin/flags");
}

/** Close a member report (migration 091): record that it was acted on, or dismissed. */
export async function resolveUserReportAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const id = z.string().uuid().safeParse(formData.get("id"));
  const status = z.enum(["actioned", "dismissed"]).safeParse(formData.get("status"));
  if (!id.success || !status.success) return;
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("user_reports").update({ status: status.data, reviewed_at: new Date().toISOString() }).eq("id", id.data).eq("status", "open");
  if (!error) await audit(user.id, "report.resolve", "user_report", id.data, { status: status.data });
  revalidatePath("/admin/reports");
}
