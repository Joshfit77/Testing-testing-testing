import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_LIMITS, PHOTO_POSES, PROGRESS_PHOTO_BUCKET, type PhotoPose, type ProgressPhotoView } from "@/lib/domain/progress-photos";

/** Signed URLs are short-lived; the page re-signs on every render. */
export const PHOTO_URL_TTL_SECONDS = 600;

/** Photos shown at first; "Show older" adds a page at a time, up to the quota, so every photo can be reached. */
export const PHOTO_PAGE_SIZE = 120;

/** How many photos to show, from the page address (`?photos=`): whole pages, at least one, at most the quota. */
export function photoShowCount(param: string | undefined): number {
  const n = Number(param);
  if (!Number.isFinite(n) || n <= PHOTO_PAGE_SIZE) return PHOTO_PAGE_SIZE;
  return Math.min(PHOTO_LIMITS.total, Math.ceil(n / PHOTO_PAGE_SIZE) * PHOTO_PAGE_SIZE);
}

/** The user's newest `limit` photos, with short-lived signed URLs (RLS + storage policies apply), and whether there are older ones. */
export async function listProgressPhotos(supabase: SupabaseClient, userId: string, limit = PHOTO_PAGE_SIZE): Promise<{ photos: ProgressPhotoView[]; hasMore: boolean }> {
  const { data, error } = await supabase
    .from("progress_photos")
    .select("id, storage_path, taken_on, pose, weight_kg, note")
    .eq("user_id", userId)
    .order("taken_on", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (error) throw error;
  // "Show older" goes no further than the quota (photoShowCount clamps to it), so at the quota there is nothing more to
  // offer: a member who kept more photos from before the quota would otherwise reload the same page forever.
  const hasMore = (data?.length ?? 0) > limit && limit < PHOTO_LIMITS.total;
  const rows = (data ?? []).slice(0, limit);
  if (!rows.length) return { photos: [], hasMore };
  const paths = rows.map((r) => r.storage_path as string);
  const { data: signed, error: signErr } = await supabase.storage.from(PROGRESS_PHOTO_BUCKET).createSignedUrls(paths, PHOTO_URL_TTL_SECONDS);
  if (signErr) throw signErr;
  const urlByPath = new Map((signed ?? []).filter((s) => s.signedUrl && !s.error).map((s) => [s.path, s.signedUrl]));
  const photos: ProgressPhotoView[] = rows.map((r) => ({
    id: r.id as string,
    takenOn: r.taken_on as string,
    pose: (PHOTO_POSES as readonly string[]).includes(r.pose as string) ? (r.pose as PhotoPose) : "other",
    weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
    note: (r.note as string | null) ?? null,
    url: urlByPath.get(r.storage_path as string) ?? null,
  }));
  return { photos, hasMore };
}
