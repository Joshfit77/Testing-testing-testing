import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActivityKind, ActivityLike, ActivitySource } from "@/lib/domain/activities";

export interface ActivityRow extends ActivityLike {
  timezone: string;
  notes: string | null;
  perceived_effort: number | null;
  is_private: boolean;
  created_at: string;
  updated_at: string;
}

/** Columns the app reads. Routes and splits are left out of lists (they can be large). */
const COLUMNS = "id, kind, source, started_at, timezone, distance_m, elapsed_s, moving_s, notes, perceived_effort, is_private, created_at, updated_at";

type Raw = Omit<ActivityRow, "distance_m"> & { distance_m: number | string | null };

/** PostgREST returns numeric columns as strings; normalise them. */
function normalise(r: Raw): ActivityRow {
  return { ...r, kind: r.kind as ActivityKind, source: r.source as ActivitySource, distance_m: r.distance_m == null ? null : Number(r.distance_m) };
}

/** Live (not deleted) activities, newest first. `before` pages by start time. */
export async function listActivities(
  supabase: SupabaseClient,
  userId: string,
  opts: { limit?: number; before?: string; since?: string } = {},
): Promise<ActivityRow[]> {
  let q = supabase.from("activities").select(COLUMNS).eq("user_id", userId).is("deleted_at", null);
  if (opts.before) q = q.lt("started_at", opts.before);
  if (opts.since) q = q.gte("started_at", opts.since);
  const { data, error } = await q.order("started_at", { ascending: false }).limit(opts.limit ?? 200);
  if (error) throw error;
  return ((data ?? []) as Raw[]).map(normalise);
}

/** One live activity owned by the user, or null. */
export async function getActivity(supabase: SupabaseClient, userId: string, id: string): Promise<ActivityRow | null> {
  const { data, error } = await supabase.from("activities").select(COLUMNS).eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return data ? normalise(data as Raw) : null;
}

/**
 * Every live run, for personal bests (summary columns only). Paged: the API returns at most 1,000 rows per request,
 * so a single capped request silently dropped every run after the first 1,000 and with them any record they held.
 */
export async function listRunsForRecords(supabase: SupabaseClient, userId: string): Promise<ActivityRow[]> {
  const PAGE = 1000;
  const out: ActivityRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("activities")
      .select(COLUMNS)
      .eq("user_id", userId)
      .eq("kind", "run")
      .is("deleted_at", null)
      .order("started_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as Raw[]).map(normalise));
    if (!data || data.length < PAGE) return out;
  }
}

export interface ActivityGpsDetail {
  route: { type: "MultiLineString"; coordinates: [number, number][][] } | null;
  splits: { index: number; unit: "mi" | "km"; distance_m: number; moving_s: number; elapsed_s: number; split_s?: number }[] | null;
  gps_quality: {
    gaps: number;
    rejected: number;
    lastAccuracy: number | null;
    uncountedGapM?: number;
    /** Present only when the recording had enough altitude readings the device rated as accurate (gps-track.ts). */
    elevation?: { gainM: number; lossM: number; samples: number; coverage: number; accuracyM: number };
  } | null;
  workout_session_id: string | null;
}

/**
 * The member's most recent logged body weight in kg, or null when there is none on record (or it couldn't be read:
 * the calorie estimate it feeds is then left out, never guessed).
 */
export async function latestWeightKg(supabase: SupabaseClient, userId: string): Promise<number | null> {
  const { data, error } = await supabase.from("weight_entries").select("weight_kg").eq("user_id", userId).order("recorded_on", { ascending: false }).limit(1).maybeSingle();
  if (error || data?.weight_kg == null) return null;
  const kg = Number(data.weight_kg);
  return Number.isFinite(kg) && kg > 0 ? kg : null;
}

/** Route, splits and signal notes of one GPS activity (only for its detail page: routes can be large). */
export async function getActivityGpsDetail(supabase: SupabaseClient, userId: string, id: string): Promise<ActivityGpsDetail | null> {
  const { data, error } = await supabase.from("activities").select("route, splits, gps_quality, workout_session_id").eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  return (data as ActivityGpsDetail | null) ?? null;
}
