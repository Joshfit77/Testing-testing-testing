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

/** Where a page of photos ends, for the next page beyond the quota (keyset: taken_on, created_at, id, newest first). */
export type PhotoCursor = { takenOn: string; createdAt: string; id: string };

const CURSOR_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const CURSOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodePhotoCursor(c: PhotoCursor): string {
  return `${c.takenOn}~${c.createdAt}~${c.id}`;
}

/** The cursor from the page address (`?photosBefore=`), or null. Strictly validated: it is put into a query filter. */
export function parsePhotoCursor(param: string | undefined): PhotoCursor | null {
  if (!param || param.length > 120) return null;
  const parts = param.split("~");
  if (parts.length !== 3) return null;
  const [takenOn, createdAt, id] = parts as [string, string, string];
  if (!CURSOR_DATE.test(takenOn) || !CURSOR_TIME.test(createdAt) || !CURSOR_ID.test(id)) return null;
  if (Number.isNaN(Date.parse(`${takenOn}T00:00:00Z`)) || Number.isNaN(Date.parse(createdAt))) return null;
  return { takenOn, createdAt, id };
}

/**
 * The user's newest `limit` photos, with short-lived signed URLs (RLS + storage policies apply), and whether there are
 * older ones. With `before`, the `limit` photos that come after that cursor instead (members who kept more photos than
 * the quota from before it existed reach them a page at a time). `hasMore` means a bigger cumulative page exists;
 * `olderCursor` (beyond the quota, or in cursor mode) is where the next page starts.
 */
export async function listProgressPhotos(
  supabase: SupabaseClient,
  userId: string,
  limit = PHOTO_PAGE_SIZE,
  before: PhotoCursor | null = null,
): Promise<{ photos: ProgressPhotoView[]; hasMore: boolean; olderCursor: string | null }> {
  let query = supabase.from("progress_photos").select("id, storage_path, taken_on, pose, weight_kg, note, created_at").eq("user_id", userId);
  if (before) {
    // Only validated values reach the filter (parsePhotoCursor); timestamps are quoted for PostgREST.
    const t = `"${before.createdAt}"`;
    query = query.or(
      `taken_on.lt.${before.takenOn},and(taken_on.eq.${before.takenOn},created_at.lt.${t}),and(taken_on.eq.${before.takenOn},created_at.eq.${t},id.lt.${before.id})`,
    );
  }
  const { data, error } = await query
    .order("taken_on", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (error) throw error;
  const more = (data?.length ?? 0) > limit;
  // "Show older" grows the cumulative page no further than the quota (photoShowCount clamps to it); past the quota, or
  // once paging by cursor, the next page starts after the last photo shown.
  const hasMore = !before && more && limit < PHOTO_LIMITS.total;
  const rows = (data ?? []).slice(0, limit);
  const lastRow = rows.at(-1);
  const olderCursor =
    more && !hasMore && lastRow
      ? encodePhotoCursor({ takenOn: lastRow.taken_on as string, createdAt: lastRow.created_at as string, id: lastRow.id as string })
      : null;
  if (!rows.length) return { photos: [], hasMore, olderCursor };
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
  return { photos, hasMore, olderCursor };
}
