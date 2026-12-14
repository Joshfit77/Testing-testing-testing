import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withAllMealFoods } from "@/server/services/meal-foods";
import { assertRead } from "@/lib/supabase/read-error";
import { addDays, eachDay, isoDateInTz, startOfWeek } from "@/lib/domain/dates";
import { estimateOneRepMax } from "@/lib/domain/strength";
import { fetchAll } from "@/server/fetch-all";

export const BIG_THREE = [
  { slug: "back-squat", label: "Squat" },
  { slug: "bench-press", label: "Bench" },
  { slug: "conventional-deadlift", label: "Deadlift" },
] as const;

export interface WeeklyPoint {
  week: string;
  workouts: number;
  volumeKg: number;
}

/** Sessions in range bucketed by Monday-week (or by month for long ranges). */
export async function getTrainingBuckets(supabase: SupabaseClient, userId: string, start: string, end: string, tz: string, byMonth: boolean) {
  // Bounded on both sides (a day of slack each way for time zones) and paged: one request returns at most
  // 1,000 rows, and a cut-off list would undercount a long range without any error.
  const data = await fetchAll<{ started_at: string; total_volume_kg: number | string }>((from, to) =>
    supabase
      .from("workout_sessions")
      .select("started_at, total_volume_kg")
      .eq("user_id", userId)
      .eq("status", "completed")
      .gte("started_at", `${addDays(start, -1)}T00:00:00Z`)
      .lt("started_at", `${addDays(end, 2)}T00:00:00Z`)
      .order("started_at")
      .order("id")
      .range(from, to),
  );
  const rows = data
    .map((s) => ({ date: isoDateInTz(new Date(s.started_at as string), tz), volume: Number(s.total_volume_kg) }))
    .filter((r) => r.date >= start && r.date <= end);
  const keyOf = (d: string) => (byMonth ? `${d.slice(0, 7)}-01` : startOfWeek(d));
  const keys: string[] = [];
  if (byMonth) {
    for (let d = `${start.slice(0, 7)}-01`; d <= end; ) {
      keys.push(d);
      const [y, m] = d.split("-").map(Number) as [number, number];
      d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    }
  } else {
    for (let w = startOfWeek(start); w <= end; w = addDays(w, 7)) keys.push(w);
  }
  const map = new Map(keys.map((k) => [k, { week: k, workouts: 0, volumeKg: 0 }]));
  for (const r of rows) {
    const b = map.get(keyOf(r.date));
    if (b) {
      b.workouts += 1;
      b.volumeKg += r.volume;
    }
  }
  return { buckets: [...map.values()].map((b) => ({ ...b, volumeKg: Math.round(b.volumeKg) })), sessionDays: new Set(rows.map((r) => r.date)).size, total: rows.length };
}

/** Best estimated 1RM per session date for the given exercises. */
export async function getStrengthSeries(supabase: SupabaseClient, userId: string, exerciseIds: string[], start: string, tz: string) {
  if (!exerciseIds.length) return new Map<string, Map<string, number>>();
  // Paged for the same reason as the training buckets: a year of the big three can pass one request's 1,000 rows.
  const data = await fetchAll<Record<string, unknown>>((from, to) =>
    supabase
      .from("workout_exercises")
      .select("id, exercise_id, skipped, session:workout_sessions!inner(started_at, status), sets:workout_sets(reps, weight_kg, completed, is_warmup)")
      .eq("user_id", userId)
      .in("exercise_id", exerciseIds)
      .eq("session.status", "completed")
      .gte("session.started_at", `${addDays(start, -1)}T00:00:00Z`)
      .order("id")
      .range(from, to),
  );
  const out = new Map<string, Map<string, number>>();
  for (const row of (data ?? []) as unknown as {
    exercise_id: string;
    skipped: boolean;
    session: { started_at: string };
    sets: { reps: number | null; weight_kg: number | null; completed: boolean; is_warmup: boolean }[];
  }[]) {
    if (row.skipped) continue;
    const date = isoDateInTz(new Date(row.session.started_at), tz);
    if (date < start) continue;
    let best = 0;
    for (const s of row.sets) {
      if (!s.completed || s.is_warmup || !s.reps || !s.weight_kg) continue;
      best = Math.max(best, estimateOneRepMax(Number(s.weight_kg), s.reps) ?? 0);
    }
    if (best <= 0) continue;
    const m = out.get(row.exercise_id) ?? new Map<string, number>();
    m.set(date, Math.max(m.get(date) ?? 0, best));
    out.set(row.exercise_id, m);
  }
  return out;
}

/**
 * Calories and macros per diary day from `start` to `end` (inclusive). Paged: the API returns at most 1,000 rows per
 * request, and a member who logs a dozen foods a day passes that inside three months, so one request silently dropped
 * the newest days of the 90-day and 1-year charts (they read as nothing logged).
 */
export async function getNutritionDaily(supabase: SupabaseClient, userId: string, start: string, end: string) {
  type Item = { calories: number; protein_g: number; carbs_g: number; fat_g: number };
  type Meal = { id: string; eaten_on: string; meal_items: Item[] | null };
  // The member's logged meals in the range, each with its foods embedded, paged by meal. Starting from the meals lets the
  // database narrow to the range first; filtering foods by a column of their meal read the member's whole food history.
  const PAGE = 1000;
  const meals: Meal[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await supabase
      .from("meals")
      .select("id, eaten_on, meal_items(calories, protein_g, carbs_g, fat_g)")
      .eq("user_id", userId)
      .eq("is_template", false)
      .eq("status", "logged")
      .gte("eaten_on", start)
      .lte("eaten_on", end)
      .order("eaten_on")
      .order("id")
      .range(from, from + PAGE - 1);
    // No answer or a 5xx: DatabaseReadError, which a page turns into "try again" (outageOnReadError).
    assertRead("nutrition_daily", res);
    const { data: page, error } = res;
    if (error) throw error;
    meals.push(...((page ?? []) as unknown as Meal[]));
    if (!page || page.length < PAGE) break;
  }
  // A meal of more than 1,000 foods comes back with only the first 1,000 embedded; those are read in full.
  await withAllMealFoods(supabase, meals, "calories, protein_g, carbs_g, fat_g");
  // Added up in whole tenths: the food columns hold one decimal place, so each day's sum is exact and doesn't depend on
  // the order the foods arrive in (adding the decimals themselves could land just under a half and round the wrong way).
  const tenths = (v: unknown) => Math.round(Number(v) * 10);
  const days = new Map(eachDay(start, end).map((d) => [d, { date: d, calories: 0, protein: 0, carbs: 0, fat: 0, items: 0 }]));
  for (const m of meals) {
    const d = days.get(m.eaten_on);
    if (!d) continue;
    for (const i of m.meal_items ?? []) {
      d.items += 1;
      d.calories += tenths(i.calories);
      d.protein += tenths(i.protein_g);
      d.carbs += tenths(i.carbs_g);
      d.fat += tenths(i.fat_g);
    }
  }
  return [...days.values()].map((d) => ({
    date: d.date,
    calories: Math.round(d.calories / 10),
    protein: Math.round(d.protein / 10),
    carbs: Math.round(d.carbs / 10),
    fat: Math.round(d.fat / 10),
    /** Entries logged that day: a day of 0 kcal entries (water, black coffee) is logged, not empty. */
    items: d.items,
  }));
}

export interface BestRow {
  exerciseId: string;
  exercise: string;
  slug: string;
  e1rm: number | null;
  maxWeight: number | null;
  maxReps: number | null;
  maxDuration: number | null;
  lastAchieved: string;
}

export async function getPersonalBests(supabase: SupabaseClient, userId: string): Promise<BestRow[]> {
  // Paged (the API returns at most 1,000 rows per request): reading only the newest 1,000 dropped the exercises a
  // member with a long history hadn't set a record on lately.
  const data: { exercise_id: unknown; record_type: unknown; value: unknown; achieved_at: unknown; exercise: unknown }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error } = await supabase
      .from("personal_records")
      .select("exercise_id, record_type, value, achieved_at, exercise:exercises(name, slug)")
      .eq("user_id", userId)
      .order("achieved_at", { ascending: false })
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    data.push(...(page ?? []));
    if (!page || page.length < 1000) break;
  }
  const map = new Map<string, BestRow>();
  for (const r of data) {
    const ex = r.exercise as unknown as { name: string; slug: string } | null;
    const row =
      map.get(r.exercise_id as string) ??
      ({ exerciseId: r.exercise_id as string, exercise: ex?.name ?? "", slug: ex?.slug ?? "", e1rm: null, maxWeight: null, maxReps: null, maxDuration: null, lastAchieved: r.achieved_at as string } as BestRow);
    const v = Number(r.value);
    if (r.record_type === "estimated_1rm") row.e1rm = Math.max(row.e1rm ?? 0, v);
    if (r.record_type === "max_weight") row.maxWeight = Math.max(row.maxWeight ?? 0, v);
    if (r.record_type === "max_reps") row.maxReps = Math.max(row.maxReps ?? 0, v);
    if (r.record_type === "max_duration") row.maxDuration = Math.max(row.maxDuration ?? 0, v);
    if ((r.achieved_at as string) > row.lastAchieved) row.lastAchieved = r.achieved_at as string;
    map.set(r.exercise_id as string, row);
  }
  return [...map.values()].sort((a, b) => b.lastAchieved.localeCompare(a.lastAchieved));
}
