import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withAllMealFoods } from "@/server/services/meal-foods";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import { sumMacros } from "@/lib/domain/nutrition";
import { readinessBand, readinessNote } from "@/lib/domain/readiness";
import { dailyStreak, lastSevenDays, streakNeedsOlderHistory, weeklyStreak } from "@/lib/domain/streak";
import { startOfWeek } from "@/lib/domain/dates";
import { assertRead } from "@/lib/supabase/read-error";

export interface DashboardData {
  today: string;
  sessionDates: string[];
  last7: { date: string; count: number }[];
  workoutsThisWeek: number;
  workoutsTotal: number;
  dayStreak: number;
  weekStreak: number;
  weights: { date: string; weightKg: number }[];
  nutrition: { calories: number; protein_g: number; goalCalories: number | null; goalProtein: number | null; goalIsEstimate: boolean };
  records: { exercise: string; recordType: string; value: number; weightKg: number | null; reps: number | null; achievedAt: string }[];
  readiness: { score: number; band: "high" | "moderate" | "low"; note: string; checkedOn: string } | null;
}

const STREAK_PAGE = 1000;

/**
 * The trained dates the streaks are counted from. The dashboard loads the last 120 days; on their own they capped the
 * week streak at about 18 and the day streak at 120, while badges count the full history. Older session times are
 * read (newest first, a page at a time) only while the streak still runs back to the oldest date loaded, so a member
 * whose streak ends inside the window costs no extra request.
 */
export async function streakDates(supabase: SupabaseClient, userId: string, timezone: string, today: string, since: string, recent: string[]): Promise<string[]> {
  const dates = [...recent];
  // Sessions before `since` (UTC midnight) may fall on `since` in the member's time zone: complete from the day after.
  let loadedFrom = addDays(since, 1);
  for (let from = 0; streakNeedsOlderHistory(dates, today, loadedFrom); from += STREAK_PAGE) {
    const { data, error } = await supabase
      .from("workout_sessions")
      .select("started_at")
      .eq("user_id", userId)
      .eq("status", "completed")
      .lt("started_at", `${since}T00:00:00Z`)
      .order("started_at", { ascending: false })
      .order("id")
      .range(from, from + STREAK_PAGE - 1);
    if (error || !data?.length) break;
    const page = data.map((s) => isoDateInTz(new Date(s.started_at as string), timezone));
    dates.push(...page);
    if (data.length < STREAK_PAGE) break;
    loadedFrom = page[page.length - 1]!;
  }
  return dates;
}

export async function getDashboardData(supabase: SupabaseClient, userId: string, timezone: string): Promise<DashboardData> {
  const today = isoDateInTz(new Date(), timezone);
  const since = addDays(today, -120);

  const [sessionsRes, totalRes, weightsRes, todayMealsRes, goalsRes, prsRes, checkinRes] = await Promise.all([
    supabase.from("workout_sessions").select("started_at").eq("user_id", userId).eq("status", "completed").gte("started_at", `${since}T00:00:00Z`).order("started_at"),
    supabase.from("workout_sessions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "completed"),
    supabase.from("weight_entries").select("recorded_on, weight_kg").eq("user_id", userId).gte("recorded_on", addDays(today, -90)).order("recorded_on"),
    // Today's logged meals with their foods embedded: the day narrows the read to a few meals, where filtering foods by
    // a column of their meal read the member's whole food history on every render.
    supabase.from("meals").select("id, meal_items(calories, protein_g)").eq("user_id", userId).eq("eaten_on", today).eq("status", "logged").eq("is_template", false),
    supabase.from("nutrition_goals").select("calories, protein_g, is_estimate").eq("user_id", userId).maybeSingle(),
    supabase.from("personal_records").select("record_type, value, weight_kg, reps, achieved_at, exercise:exercises(name)").eq("user_id", userId).in("record_type", ["estimated_1rm", "max_weight", "max_duration", "max_reps"]).order("achieved_at", { ascending: false }).limit(6),
    supabase.from("recovery_checkins").select("checked_on, readiness_score").eq("user_id", userId).order("checked_on", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // The workouts, today's food and the goals are the page's main numbers: a failed read is not "none" (it throws
  // DatabaseReadError, and the page shows "try again"). The rest are side details and stay best-effort.
  assertRead("dashboard", sessionsRes, totalRes, todayMealsRes, goalsRes);

  const sessionDates = (sessionsRes.data ?? []).map((s) => isoDateInTz(new Date(s.started_at as string), timezone));
  const allDates = await streakDates(supabase, userId, timezone, today, since, sessionDates);
  const weekStart = startOfWeek(today);
  type TodayMeal = { id: string; meal_items: { calories: number; protein_g: number }[] | null };
  // A meal of more than 1,000 foods comes back with only the first 1,000 embedded; those are read in full.
  const todayMeals = await withAllMealFoods(supabase, (todayMealsRes.data ?? []) as unknown as TodayMeal[], "calories, protein_g");
  const totals = sumMacros(todayMeals.flatMap((m) => m.meal_items ?? []));
  const checkin = checkinRes.data;
  const band = checkin ? readinessBand(checkin.readiness_score as number) : null;

  return {
    today,
    sessionDates,
    last7: lastSevenDays(sessionDates, today),
    workoutsThisWeek: sessionDates.filter((d) => d >= weekStart).length,
    workoutsTotal: totalRes.count ?? 0,
    dayStreak: dailyStreak(allDates, today),
    weekStreak: weeklyStreak(allDates, today, 1),
    weights: (weightsRes.data ?? []).map((w) => ({ date: w.recorded_on as string, weightKg: Number(w.weight_kg) })),
    nutrition: {
      calories: totals.calories,
      protein_g: totals.protein_g,
      goalCalories: (goalsRes.data?.calories as number) ?? null,
      goalProtein: (goalsRes.data?.protein_g as number) ?? null,
      goalIsEstimate: Boolean(goalsRes.data?.is_estimate),
    },
    records: (prsRes.data ?? []).map((r) => ({
      exercise: (r.exercise as unknown as { name: string } | null)?.name ?? "Exercise",
      recordType: r.record_type as string,
      value: Number(r.value),
      weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
      reps: (r.reps as number | null) ?? null,
      achievedAt: r.achieved_at as string,
    })),
    readiness:
      checkin && band
        ? { score: checkin.readiness_score as number, band, note: readinessNote(band), checkedOn: checkin.checked_on as string }
        : null,
  };
}
