import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import { DEFAULT_SLEEP_GOAL_MINUTES, summarizeNights } from "@/lib/domain/sleep";
import type { UnitSystem } from "@/lib/domain/types";
import { analyzeLiftProgress, windowStart, type AnalysisSet, type CheckinInput, type SleepNightInput } from "@/lib/coach/lift-analysis";
import { summarizeRunning, type RunRecord } from "@/lib/coach/running-summary";
import { summarizeRecovery } from "@/lib/coach/recovery-summary";
import { analyzeNutrition, WEIGHT_WINDOW_DAYS, type FoodLogItem, type MealType, type NutritionAnalysisInput } from "@/lib/coach/nutrition-analysis";
import type { ActivitySource } from "@/lib/domain/activities";
import { healthAiSharingAllowed, healthPlatformNightsLeftOut, WELLNESS_SHARING_OFF_NOTE, wellnessAiAllowed, withHealthPlatformNote, withoutHealthPlatformData } from "@/lib/domain/health-ai-sharing";
import { listSleepSessions } from "@/server/services/sleep";
import { isAddedLoadLift, loadLiftHistory } from "./lift-checks";
import { getActiveProgramRef } from "./snapshot";
import { inertText } from "@/lib/ai/untrusted";
import { fetchAll } from "@/server/fetch-all";

/** All rows of a paged read as `{ data, error }`, the shape a single query returns. */
const allRows = <T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) =>
  fetchAll(page).then(
    (data) => ({ data, error: null }),
    (error: unknown) => ({ data: null, error }),
  );

/**
 * Loaders for the coach's analysis tools. Every query runs on the member's own session (RLS) with an explicit
 * user_id filter, and only reads; the numbers are worked out by the pure functions in src/lib/coach.
 */

export interface AnalysisContext {
  supabase: SupabaseClient;
  userId: string;
  timeZone: string;
  today: string;
  units: UnitSystem;
}

interface RawSet {
  reps: number | null;
  weight_kg: number | string | null;
  duration_seconds: number | null;
  rpe: number | string | null;
  completed: boolean;
  is_warmup: boolean;
}

const workingSets = (sets: RawSet[] | null | undefined): AnalysisSet[] =>
  (sets ?? [])
    .filter((s) => s.completed && !s.is_warmup)
    .map((s) => ({ reps: s.reps, weightKg: s.weight_kg == null ? null : Number(s.weight_kg), rpe: s.rpe == null ? null : Number(s.rpe), seconds: s.duration_seconds }));

/**
 * Sleep nights and recovery check-ins from `from` to today, for the AI provider. Both are optional wellness data: without
 * wellness consent (on top of the AI consent) neither is read, and `withheld` says so for the coach.
 */
async function loadRecoveryInputs(ctx: AnalysisContext, from: string): Promise<{ sleep: SleepNightInput[] | null; goalMinutes: number; checkins: CheckinInput[]; withheld: boolean; sleepNightsNotShared: number }> {
  const { data: profile } = await ctx.supabase.from("profiles").select("wellness_consent_at, sleep_goal_minutes, ai_data_consent_at, health_ai_share_consent_at").eq("id", ctx.userId).maybeSingle();
  const goalMinutes = (profile?.sleep_goal_minutes as number | null) ?? DEFAULT_SLEEP_GOAL_MINUTES;
  if (!wellnessAiAllowed(profile)) return { sleep: null, goalMinutes, checkins: [], withheld: true, sleepNightsNotShared: 0 };
  const { data: rows } = await ctx.supabase.from("recovery_checkins").select("checked_on, sleep_quality, energy, soreness, stress, readiness_score").eq("user_id", ctx.userId).gte("checked_on", from).lte("checked_on", ctx.today).order("checked_on");
  const checkins = (rows ?? []).map((r) => ({
    date: r.checked_on as string,
    readiness: Number(r.readiness_score),
    energy: Number(r.energy),
    soreness: Number(r.soreness),
    stress: Number(r.stress),
    sleepQuality: Number(r.sleep_quality),
  }));
  // Everything here goes to the AI provider (coach tools): nights a health platform or wearable supplied are left out
  // unless the member has allowed sharing them (migration 079). They are counted, so the coach is told they were logged
  // and never that no sleep was (Phase 5, QC-3).
  const allSessions = await listSleepSessions(ctx.supabase, ctx.userId, { fromNight: from, toNight: ctx.today });
  const shareHealth = healthAiSharingAllowed(profile);
  const sleep = summarizeNights(withoutHealthPlatformData(allSessions, shareHealth)).map((n) => ({ date: n.nightOf, asleepMinutes: n.asleepMinutes, recorded: n.recorded, estimated: n.asleepEstimated }));
  return { sleep, goalMinutes, checkins, withheld: false, sleepNightsNotShared: healthPlatformNightsLeftOut(allSessions, shareHealth, from, ctx.today) };
}

export async function loadLiftAnalysis(ctx: AnalysisContext, exercise: { id: string; slug: string; name: string }, weeks: number) {
  const start = windowStart(ctx.today, weeks);
  // The lift's history is the one every check on a logged set is made against (lift-checks.ts), read the same way.
  const [sessions, ref, recovery] = await Promise.all([loadLiftHistory(ctx.supabase, ctx.userId, exercise.id, ctx.timeZone), getActiveProgramRef(ctx.supabase, ctx.userId), loadRecoveryInputs(ctx, start)]);

  let program = null;
  if (ref) {
    const [{ data: up }, { data: done }] = await Promise.all([
      ctx.supabase.from("user_programs").select("started_at").eq("id", ref.userProgramId).eq("user_id", ctx.userId).maybeSingle(),
      ctx.supabase.from("workout_sessions").select("started_at").eq("user_id", ctx.userId).eq("user_program_id", ref.userProgramId).eq("status", "completed").gte("started_at", `${addDays(start, -1)}T00:00:00Z`).limit(400),
    ]);
    program = {
      // A member's own program has a name they wrote; the analysis quotes it.
      name: inertText(ref.name, 80),
      daysPerWeek: ref.daysPerWeek,
      startedOn: up?.started_at ? isoDateInTz(new Date(up.started_at as string), ctx.timeZone) : null,
      completedDates: (done ?? []).map((d) => isoDateInTz(new Date(d.started_at as string), ctx.timeZone)),
    };
  }
  const analysis = analyzeLiftProgress({
    exercise,
    today: ctx.today,
    weeks,
    units: ctx.units,
    sessions,
    addedLoad: isAddedLoadLift(exercise.slug),
    program,
    sleep: recovery.sleep,
    sleepNightsNotShared: recovery.sleepNightsNotShared,
    checkins: recovery.checkins,
  });
  return recovery.withheld ? { ...analysis, wellness_data: WELLNESS_SHARING_OFF_NOTE } : withHealthPlatformNote(analysis, recovery.sleepNightsNotShared);
}

export async function loadRunningSummary(ctx: AnalysisContext, weeks: number) {
  // At least four weeks, so the weekly distance change can compare two weeks with the two before.
  const from = windowStart(ctx.today, Math.max(weeks, 4));
  const [{ data, error }, { data: last }] = await Promise.all([
    ctx.supabase
      .from("activities")
      .select("started_at, source, distance_m, moving_s, perceived_effort, external_id")
      .eq("user_id", ctx.userId)
      .eq("kind", "run")
      .is("deleted_at", null)
      .gte("started_at", `${addDays(from, -1)}T00:00:00Z`)
      .order("started_at")
      .limit(1000),
    ctx.supabase.from("activities").select("started_at").eq("user_id", ctx.userId).eq("kind", "run").is("deleted_at", null).order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error) throw error;
  const runs: RunRecord[] = (data ?? []).map((r) => ({
    date: isoDateInTz(new Date(r.started_at as string), ctx.timeZone),
    source: r.source as ActivitySource,
    imported: Boolean(r.external_id),
    distanceM: r.distance_m == null ? null : Number(r.distance_m),
    movingS: Number(r.moving_s),
    perceivedEffort: r.perceived_effort == null ? null : Number(r.perceived_effort),
  }));
  const lastRunDate = last?.started_at ? isoDateInTz(new Date(last.started_at as string), ctx.timeZone) : null;
  return summarizeRunning({ today: ctx.today, weeks, units: ctx.units, runs, lastRunDate });
}

export async function loadRecoverySummary(ctx: AnalysisContext, days: number) {
  const start = addDays(ctx.today, -(days - 1));
  // Load always covers 28 days for the acute vs chronic comparison.
  const loadFrom = addDays(ctx.today, -Math.max(days - 1, 27));
  const [recovery, { data, error }] = await Promise.all([
    loadRecoveryInputs(ctx, start),
    ctx.supabase
      .from("workout_sessions")
      .select("started_at, workout_exercises(skipped, sets:workout_sets(reps, weight_kg, duration_seconds, rpe, completed, is_warmup))")
      .eq("user_id", ctx.userId)
      .eq("status", "completed")
      .gte("started_at", `${addDays(loadFrom, -1)}T00:00:00Z`)
      .order("started_at")
      .limit(300),
  ]);
  if (error) throw error;
  const sessions = ((data ?? []) as unknown as { started_at: string; workout_exercises: { skipped: boolean; sets: RawSet[] }[] }[]).map((s) => ({
    date: isoDateInTz(new Date(s.started_at), ctx.timeZone),
    sets: (s.workout_exercises ?? []).filter((e) => !e.skipped).flatMap((e) => workingSets(e.sets)),
  }));
  const summary = summarizeRecovery({ today: ctx.today, days, checkins: recovery.checkins, sleep: recovery.sleep, sleepNightsNotShared: recovery.sleepNightsNotShared, sleepGoalMinutes: recovery.goalMinutes, sessions });
  return recovery.withheld ? { ...summary, wellness_data: WELLNESS_SHARING_OFF_NOTE } : withHealthPlatformNote(summary, recovery.sleepNightsNotShared);
}

/** How far back the coach's context loads weigh-ins (src/server/coach/snapshot.ts); analyze_nutrition checks the same span. */
const WEIGH_IN_CHECK_DAYS = 90;

/** Food log, water and weigh-ins for analyze_nutrition; the numbers are worked out by analyzeNutrition. */
export async function loadNutritionAnalysis(ctx: AnalysisContext, days: number, targets: NutritionAnalysisInput["targets"]) {
  const start = addDays(ctx.today, -(days - 1));
  // The weigh-ins are checked over the same 90 days the coach's context checks, so both leave out the same entry;
  // the trend then uses its own window of the weigh-ins that are kept.
  const weightFrom = addDays(ctx.today, -Math.max(days - 1, WEIGHT_WINDOW_DAYS - 1, WEIGH_IN_CHECK_DAYS));
  const [{ data: items, error }, { data: water, error: wErr }, { data: weights, error: kgErr }, { data: latest }] = await Promise.all([
    // Every row in the window, in pages: the database returns at most 1,000 rows a request, so a larger .limit()
    // silently cut a heavy logger's month short (N-3).
    allRows((a, b) =>
      ctx.supabase
        .from("meal_items")
        .select("name, calories, protein_g, carbs_g, fat_g, meal:meals!inner(eaten_on, meal_type, status, is_template)")
        .eq("user_id", ctx.userId)
        .eq("meal.is_template", false)
        .eq("meal.status", "logged")
        .gte("meal.eaten_on", start)
        .lte("meal.eaten_on", ctx.today)
        .order("id")
        .range(a, b),
    ),
    allRows((a, b) => ctx.supabase.from("water_entries").select("recorded_on, amount_ml").eq("user_id", ctx.userId).gte("recorded_on", start).lte("recorded_on", ctx.today).order("id").range(a, b)),
    ctx.supabase.from("weight_entries").select("recorded_on, weight_kg").eq("user_id", ctx.userId).gte("recorded_on", weightFrom).lte("recorded_on", ctx.today).order("recorded_on").limit(400),
    // The latest weigh-in even if it is older than the window (for protein per kg).
    ctx.supabase.from("weight_entries").select("recorded_on, weight_kg").eq("user_id", ctx.userId).lte("recorded_on", ctx.today).order("recorded_on", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error || wErr || kgErr) throw error ?? wErr ?? kgErr;
  const food: FoodLogItem[] = ((items ?? []) as unknown as { name: string; calories: number; protein_g: number; carbs_g: number; fat_g: number; meal: { eaten_on: string; meal_type: string } }[]).map((i) => ({
    date: i.meal.eaten_on,
    mealType: i.meal.meal_type as MealType,
    name: i.name,
    calories: Number(i.calories),
    protein: Number(i.protein_g),
    carbs: Number(i.carbs_g),
    fat: Number(i.fat_g),
  }));
  const kg = (weights ?? []).map((w) => ({ date: w.recorded_on as string, kg: Number(w.weight_kg) }));
  if (latest && !kg.some((w) => w.date === latest.recorded_on)) kg.unshift({ date: latest.recorded_on as string, kg: Number(latest.weight_kg) });
  return analyzeNutrition({
    today: ctx.today,
    days,
    units: ctx.units,
    items: food,
    targets,
    water: (water ?? []).map((w) => ({ date: w.recorded_on as string, ml: Number(w.amount_ml) })),
    weights: kg,
  });
}
