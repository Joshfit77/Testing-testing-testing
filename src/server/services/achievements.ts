import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localHour, type AchievementStats } from "@/lib/domain/achievements";
import type { AwardEvidence } from "@/lib/domain/awards";
import { isoDateInTz } from "@/lib/domain/dates";

const PAGE = 1000;

/** Page through a query (PostgREST caps responses at 1000 rows). */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/**
 * Daily-practice check-ins. Their `created_at` arrives with migration 105 (permanent awards). This code may run for a
 * short while against a database that does not have it yet (the app is released first, then the database is
 * migrated): the days are then read without it. Progress is unaffected; those days simply carry no evidence, and
 * nothing can be recorded as permanent until the migration has run anyway.
 */
async function practiceCheckins(supabase: SupabaseClient, userId: string): Promise<{ goal_id: string; checked_on: string; created_at?: string | null }[]> {
  try {
    return await fetchAll<{ goal_id: string; checked_on: string; created_at: string }>((a, b) =>
      supabase.from("discipline_checkins").select("goal_id, checked_on, created_at").eq("user_id", userId).order("checked_on").order("goal_id").range(a, b),
    );
  } catch (err) {
    // 42703: the column does not exist. Anything else is a real failure.
    if ((err as { code?: string } | null)?.code !== "42703") throw err;
    return fetchAll<{ goal_id: string; checked_on: string }>((a, b) =>
      supabase.from("discipline_checkins").select("goal_id, checked_on").eq("user_id", userId).order("checked_on").order("goal_id").range(a, b),
    );
  }
}

/** The UTC day a record was created on the server: what the evidence rule counts by (src/lib/domain/awards.ts). */
const recordedDay = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
/** For each key, the earliest recorded day among its rows. */
function earliest(rows: { key: string; created: string | null | undefined }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const day = recordedDay(r.created);
    if (day && (!out[r.key] || day < out[r.key]!)) out[r.key] = day;
  }
  return out;
}

/**
 * Gather the narrow, per-event facts the achievements engine needs. Each query selects
 * only a few small columns (dates, totals) — never sets, items or text bodies. For the Faith ranks
 * only the dates of faith participation are read (never journal text): they count days of taking part,
 * not spiritual maturity. Each row's creation time is read too: it is the evidence for permanent awards.
 */
export async function getAchievementData(supabase: SupabaseClient, userId: string, tz: string): Promise<{ stats: AchievementStats; evidence: AwardEvidence }> {
  const [workouts, prs, meals, weights, programs, photos, devotionals, practices, journals] = await Promise.all([
    fetchAll<{ id: string; started_at: string; total_volume_kg: number | string; created_at: string }>((a, b) =>
      supabase.from("workout_sessions").select("id, started_at, total_volume_kg, created_at").eq("user_id", userId).eq("status", "completed").order("started_at").order("id").range(a, b),
    ),
    fetchAll<{ id: string; exercise_id: string; record_type: string; session_id: string | null; achieved_at: string; created_at: string }>((a, b) =>
      supabase.from("personal_records").select("id, exercise_id, record_type, session_id, achieved_at, created_at").eq("user_id", userId).order("achieved_at").order("id").range(a, b),
    ),
    // Only days that actually have a logged food item count.
    fetchAll<{ id: string; eaten_on: string; created_at: string }>((a, b) =>
      supabase
        .from("meals")
        .select("id, eaten_on, created_at, meal_items!inner(id)")
        .eq("user_id", userId)
        .eq("is_template", false)
        .eq("status", "logged")
        .not("eaten_on", "is", null)
        .order("eaten_on")
        .order("id")
        .limit(1, { referencedTable: "meal_items" })
        .range(a, b),
    ),
    fetchAll<{ id: string; recorded_on: string; created_at: string }>((a, b) => supabase.from("weight_entries").select("id, recorded_on, created_at").eq("user_id", userId).order("recorded_on").order("id").range(a, b)),
    fetchAll<{ id: string; completed_at: string | null; updated_at: string }>((a, b) =>
      supabase.from("user_programs").select("id, completed_at, updated_at").eq("user_id", userId).eq("status", "completed").order("id").range(a, b),
    ),
    fetchAll<{ id: string; created_at: string }>((a, b) => supabase.from("progress_photos").select("id, created_at").eq("user_id", userId).order("created_at").order("id").range(a, b)),
    fetchAll<{ id: string; checked_on: string; created_at: string }>((a, b) =>
      supabase.from("challenge_checkins").select("id, checked_on, created_at").eq("user_id", userId).eq("devotional_done", true).order("checked_on").order("id").range(a, b),
    ),
    practiceCheckins(supabase, userId),
    fetchAll<{ id: string; entry_date: string; created_at: string }>((a, b) =>
      supabase.from("faith_journal_entries").select("id, entry_date, created_at").eq("user_id", userId).order("entry_date").order("id").range(a, b),
    ),
  ]);

  const day = (iso: string) => isoDateInTz(new Date(iso), tz);
  const stats: AchievementStats = {
    workouts: workouts.map((w) => ({
      sessionId: w.id,
      startedAt: w.started_at,
      date: day(w.started_at),
      startHour: localHour(w.started_at, tz),
      volumeKg: Number(w.total_volume_kg) || 0,
    })),
    prs: prs.map((p) => ({ sessionId: p.session_id, exerciseId: p.exercise_id, recordType: p.record_type, achievedAt: p.achieved_at, date: day(p.achieved_at) })),
    foodDays: meals.map((m) => m.eaten_on),
    weightDates: weights.map((w) => w.recorded_on),
    programsCompleted: programs.map((p) => day(p.completed_at ?? p.updated_at)),
    photoDates: photos.map((p) => day(p.created_at)),
    faithDays: [...devotionals.map((d) => d.checked_on), ...practices.map((p) => p.checked_on), ...journals.map((j) => j.entry_date)],
  };
  const evidence: AwardEvidence = {
    workouts: Object.fromEntries(workouts.map((w) => [w.id, recordedDay(w.created_at)])),
    prs: prs.map((p) => recordedDay(p.created_at)),
    foodDays: earliest(meals.map((m) => ({ key: m.eaten_on, created: m.created_at }))),
    weightDates: earliest(weights.map((w) => ({ key: w.recorded_on, created: w.created_at }))),
    // A program is finished when the server marks it so; that moment is its evidence.
    programsCompleted: programs.map((p) => recordedDay(p.completed_at ?? p.updated_at)),
    photoDates: photos.map((p) => recordedDay(p.created_at)),
    faithDays: earliest([
      ...devotionals.map((d) => ({ key: d.checked_on, created: d.created_at })),
      ...practices.map((p) => ({ key: p.checked_on, created: p.created_at })),
      ...journals.map((j) => ({ key: j.entry_date, created: j.created_at })),
    ]),
  };
  return { stats, evidence };
}

/** The stats alone, for callers that only show progress. */
export async function getAchievementStats(supabase: SupabaseClient, userId: string, tz: string): Promise<AchievementStats> {
  return (await getAchievementData(supabase, userId, tz)).stats;
}
