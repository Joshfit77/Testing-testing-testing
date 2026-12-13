import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import { isActivityLevel } from "@/lib/domain/calorie-budget";
import { isDietType } from "@/lib/domain/diets";
import type { Sex } from "@/lib/domain/nutrition";
import { PRIMARY_GOALS, type Equipment, type PrimaryGoal } from "@/lib/domain/types";
import { displayWeight, KG_PER_LB, weightUnit } from "@/lib/domain/units";
import { describeSet, liftTrends, soundSets, topSet, type AthleteSnapshot } from "@/lib/coach/context";
import { doubtedSetIds, loggingErrorEntry, type DoubtedSession } from "@/lib/domain/lift-checks";
import { bodyweightToUse, setLevel } from "@/lib/domain/record-checks";
import { WELLNESS_SHARING_OFF_NOTE, withHealthPlatformNote } from "@/lib/domain/health-ai-sharing";
import {
  ANALYSIS_DEFAULTS,
  checkNutritionTargets,
  isToolName,
  runCalculation,
  validateToolInput,
  type CoachProposal,
  type ToolInput,
  type ToolName,
} from "@/lib/coach/tools";
import { checkProposedMemory, MEMORY_MAX_CHARS, memoryInputSchema, memoryRef } from "@/lib/coach/memory";
import { analyzeTraining, describeReviewForCoach, type TrainingChange } from "@/lib/domain/adaptive-training";
import { loadReviewInput, upcomingWeek } from "@/server/services/adaptive-training";
import { buildProgramProposal, programRecommendationsForCoach } from "@/lib/coach/program-recommendations";
import { planFromEntitlement } from "@/lib/domain/plans";
import type { GeneratorAnswers } from "@/lib/domain/program-generator";
import { equipmentGap, equipmentGapText, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import { buildSleepSummary } from "./sleep-summary";
import { loadLiftAnalysis, loadNutritionAnalysis, loadRecoverySummary, loadRunningSummary, type AnalysisContext } from "./analysis";
import { describeExercise, type ExerciseRecord } from "@/lib/coach/exercise-details";
import { FULL_DAY_MEALS, MEAL_TYPES } from "@/lib/coach/nutrition-analysis";
import { planMemberFromSnapshot } from "@/lib/coach/plan-review";
import { loadLiftChecks, loadLiftVerdict, type LiftCheckContext } from "./lift-checks";
import { getActiveProgramRef, loadProgramWeek, mapWorkouts, seenLiftSessions, WORKOUT_SELECT } from "./snapshot";
import { inertText } from "@/lib/ai/untrusted";

/**
 * Server-side handlers for the AI coach tools. All reads use the signed-in user's Supabase session
 * (RLS) plus an explicit user_id filter. No handler writes data: proposal tools only validate and
 * return a suggested change, which the user applies (or not) with an explicit confirm in the UI.
 *
 * Text a member wrote (names, notes, earlier messages) goes into a result only through `inertText`, with the caps
 * in `CAP`, before the result is serialized: it stays readable but can't start a line, open or close a tag, or run on.
 * A whole result is kept under TOOL_RESULT_MAX_CHARS by `fitToolResult`.
 */

/** Longest member-written value in a tool result, by kind, in characters. */
const CAP = { name: 80, amountLabel: 40, focus: 160, reps: 20, intensity: 60, skipReason: 160, answer: 40, title: 120, asked: 240, answered: 360 } as const;

/** `inertText` for a value that may be missing: null stays null. */
const inertOrNull = (v: string | null | undefined, max: number): string | null => (v == null ? null : inertText(v, max));

export interface ToolContext {
  supabase: SupabaseClient;
  userId: string;
  timeZone: string;
  snapshot: AthleteSnapshot;
  /** Set once a proposal has been made this turn (one proposal per reply). */
  proposal: CoachProposal | null;
  /** The athlete asked not to remember anything from this conversation. */
  chatMemoryOff?: boolean;
  /** The conversation this turn belongs to (left out of recall_conversations). */
  conversationId?: string;
  /** The member said they may be under 18, or their profile's birth year says so: no calorie targets. */
  minor?: boolean;
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
  proposal?: CoachProposal;
}

const ok = (data: unknown): ToolOutcome => ({ content: JSON.stringify(data), isError: false });
const fail = (message: string): ToolOutcome => ({ content: JSON.stringify({ error: message }), isError: true });

function units(ctx: ToolContext) {
  const u = ctx.snapshot.units;
  return { u, unit: weightUnit(u), w: (kg: number) => displayWeight(kg, u) };
}

const liftCheckCtx = (ctx: ToolContext): LiftCheckContext => ({ supabase: ctx.supabase, userId: ctx.userId, timeZone: ctx.timeZone, today: ctx.snapshot.today });

/**
 * What a tool result says beside figures that leave a doubted set out. The same entry, in the same shape, is reported
 * by every tool that meets the set (`possible_logging_error`), so the coach never has two readings of one session.
 */
const LOGGING_ERROR_NOTE =
  "possible_logging_error marks sets far above the member's other sessions with that lift, more likely mistyped than lifted. They are shown as logged and left out of the top set, the estimates, the trend and the bests here. Say which entry it is and ask them to check or correct it in that workout; don't call it a record or measure from it, and don't say it is certainly wrong: it may be real.";

/** The doubted entry that holds one of these sets, if any. */
const doubtIn = (doubted: readonly DoubtedSession[], sets: readonly { id?: string }[]): DoubtedSession | undefined =>
  doubted.find((d) => d.setIds.some((id) => sets.some((x) => x.id === id)));

/** Escape LIKE wildcards in user/model-provided search text. */
const likeSafe = (s: string) => s.replace(/[%_\\,()]/g, " ").trim();

async function getRecentWorkouts(ctx: ToolContext, input: ToolInput<"get_recent_workouts">): Promise<ToolOutcome> {
  const since = addDays(ctx.snapshot.today, -input.days);
  const { data, error } = await ctx.supabase
    .from("workout_sessions")
    .select(WORKOUT_SELECT)
    .eq("user_id", ctx.userId)
    .eq("status", "completed")
    .gte("started_at", `${since}T00:00:00Z`)
    .order("started_at", { ascending: false })
    .limit(input.limit);
  if (error) return fail("Couldn't load workouts.");
  const { u, unit, w } = units(ctx);
  const workouts = mapWorkouts(data ?? [], ctx.timeZone);
  // Whether a set here is a typing mistake is judged from its lift's own history, not from these workouts alone; what
  // the context already found out this turn is reused.
  const checks = await loadLiftChecks(liftCheckCtx(ctx), seenLiftSessions(workouts), ctx.snapshot.liftChecks);
  const doubted = doubtedSetIds(checks);
  let marked = false;
  const out = workouts.map((wo) => ({
    date: wo.date,
    name: inertText(wo.name, CAP.name),
    volume: w(wo.volumeKg),
    exercises: wo.exercises.map((e) => {
      const exercise = inertText(e.name, CAP.name);
      if (e.skipped) return { exercise, slug: e.slug, skipped: e.skipReason == null ? true : inertText(e.skipReason, CAP.skipReason) };
      const sound = soundSets(e.sets, doubted);
      const top = topSet(sound);
      const doubt = sound.length < e.sets.length ? doubtIn(checks.doubted, e.sets) : undefined;
      if (doubt) marked = true;
      return { exercise, slug: e.slug, sets: e.sets.map((s) => describeSet(s, u)), e1rm: top?.e1rmKg ? w(top.e1rmKg) : null, ...(doubt ? { possible_logging_error: loggingErrorEntry(doubt, u) } : {}) };
    }),
  }));
  return ok({ unit, days: input.days, count: workouts.length, workouts: out, ...(marked ? { note: LOGGING_ERROR_NOTE } : {}) });
}

async function resolveExercise(ctx: ToolContext, query: string): Promise<{ id: string; slug: string; name: string } | null> {
  const q = query.trim().toLowerCase();
  if (/^[a-z0-9-]+$/.test(q)) {
    const { data } = await ctx.supabase.from("exercises").select("id, slug, name").eq("slug", q).maybeSingle();
    if (data) return data as { id: string; slug: string; name: string };
  }
  const words = likeSafe(q.replace(/-/g, " "));
  if (!words) return null;
  const { data } = await ctx.supabase.from("exercises").select("id, slug, name").ilike("name", `%${words}%`).eq("is_published", true).limit(10);
  const list = (data ?? []) as { id: string; slug: string; name: string }[];
  if (!list.length) return null;
  // Prefer an exercise the athlete has actually trained recently.
  const trained = new Set(ctx.snapshot.workouts.flatMap((wo) => wo.exercises.map((e) => e.slug)));
  return list.find((e) => trained.has(e.slug)) ?? list.sort((a, b) => a.name.length - b.name.length)[0]!;
}

async function getExerciseHistory(ctx: ToolContext, input: ToolInput<"get_exercise_history">): Promise<ToolOutcome> {
  const ex = await resolveExercise(ctx, input.exercise);
  if (!ex) return fail(`No exercise matches "${input.exercise}". Try search_exercises to find the slug.`);
  const [{ data, error }, { data: prs }, verdict] = await Promise.all([
    ctx.supabase
      .from("workout_exercises")
      .select("skipped, skip_reason, session:workout_sessions!inner(started_at, status, name), sets:workout_sets(id, set_number, reps, weight_kg, duration_seconds, rpe, completed, is_warmup)")
      .eq("user_id", ctx.userId)
      .eq("exercise_id", ex.id)
      .eq("session.status", "completed")
      .limit(300),
    ctx.supabase.from("personal_records").select("record_type, value, weight_kg, reps, achieved_at").eq("user_id", ctx.userId).eq("exercise_id", ex.id),
    // Which of the lift's sets are probably typing mistakes, judged from its whole history (the one
    // analyze_lift_progress reads), not from the sessions listed here.
    loadLiftVerdict(liftCheckCtx(ctx), ex, ctx.snapshot.liftChecks).catch(() => null),
  ]);
  if (error || !verdict) return fail("Couldn't load the exercise history.");
  const doubted = new Set(verdict.doubted.flatMap((d) => d.setIds));
  // Every set above the best of the lift's sound sessions is a doubted one, so a record above it was made by one.
  const usualBestKg = verdict.doubted[0]?.usualBestKg ?? null;
  const recordDoubted = (p: { weight_kg: unknown; reps: unknown }) => {
    const level = usualBestKg == null || p.weight_kg == null || p.reps == null ? null : setLevel({ weightKg: Number(p.weight_kg), reps: Number(p.reps) });
    return level != null && level > usualBestKg! + 0.005;
  };
  const rows = ((data ?? []) as unknown as { skipped: boolean; skip_reason: string | null; session: { started_at: string; name: string }; sets: RawSet[] }[])
    .sort((a, b) => b.session.started_at.localeCompare(a.session.started_at))
    .slice(0, input.sessions);
  const { u, unit, w } = units(ctx);
  const sessions = rows.map((r) => {
    const sets = r.sets
      .filter((s) => s.completed && !s.is_warmup)
      .sort((a, b) => a.set_number - b.set_number)
      .map((s) => ({ id: s.id, reps: s.reps, weightKg: s.weight_kg == null ? null : Number(s.weight_kg), seconds: s.duration_seconds, rpe: s.rpe == null ? null : Number(s.rpe) }));
    return {
      date: isoDateInTz(new Date(r.session.started_at), ctx.timeZone),
      workout: inertText(r.session.name, CAP.name),
      skipped: r.skipped ? (r.skip_reason == null ? "yes" : inertText(r.skip_reason, CAP.skipReason)) : false,
      sets,
    };
  });
  const trend = liftTrends(
    sessions.filter((s) => !s.skipped).map((s) => ({ date: s.date, name: "", volumeKg: 0, exercises: [{ slug: ex.slug, name: ex.name, skipped: false, skipReason: null, sets: s.sets }] })),
    doubted,
  )[0];
  return ok({
    exercise: inertText(ex.name, CAP.name),
    slug: ex.slug,
    unit,
    sessions_found: sessions.length,
    sessions: sessions.map((s) => {
      // What was logged is listed as logged; a doubted set is not the session's top set or its estimate.
      const sound = soundSets(s.sets, doubted);
      const top = topSet(sound);
      const doubt = sound.length < s.sets.length ? doubtIn(verdict.doubted, s.sets) : undefined;
      return {
        date: s.date,
        workout: s.workout,
        ...(s.skipped ? { skipped: s.skipped } : {}),
        sets: s.sets.map((x) => describeSet(x, u)),
        top_set: top ? describeSet(top, u) : null,
        e1rm: top?.e1rmKg ? w(top.e1rmKg) : null,
        working_sets: s.sets.length,
        ...(doubt ? { possible_logging_error: loggingErrorEntry(doubt, u) } : {}),
      };
    }),
    trend: trend
      ? { first_e1rm: w(trend.firstE1rmKg), last_e1rm: w(trend.lastE1rmKg), best_e1rm: w(trend.bestE1rmKg), change_pct: trend.changePct, sessions_since_best: trend.sessionsSinceBest }
      : null,
    records: (prs ?? []).map((p) => ({
      type: p.record_type,
      value: p.record_type === "max_reps" || p.record_type === "max_duration" ? Number(p.value) : w(Number(p.value)),
      ...(p.weight_kg ? { weight: w(Number(p.weight_kg)) } : {}),
      ...(p.reps ? { reps: p.reps } : {}),
      date: (p.achieved_at as string).slice(0, 10),
      ...(recordDoubted(p) ? { possible_logging_error: true } : {}),
    })),
    // Named whenever the lift has a doubted entry, whether or not it is among the sessions listed: the stored records
    // above still hold it, and the trend leaves it out.
    ...(verdict.doubted.length
      ? {
          possible_logging_errors: verdict.doubted.map((d) => loggingErrorEntry(d, u)),
          best_e1rm: verdict.bestE1rmKg != null && verdict.bestDate ? { value: w(verdict.bestE1rmKg), date: verdict.bestDate } : null,
          note: `${LOGGING_ERROR_NOTE} best_e1rm is the lift's best without them; a record marked possible_logging_error was made by one.`,
        }
      : {}),
  });
}

interface RawSet {
  id?: string;
  set_number: number;
  reps: number | null;
  weight_kg: number | string | null;
  duration_seconds: number | null;
  rpe: number | string | null;
  completed: boolean;
  is_warmup: boolean;
}

async function getNutritionSummary(ctx: ToolContext, input: ToolInput<"get_nutrition_summary">): Promise<ToolOutcome> {
  const start = addDays(ctx.snapshot.today, -(input.days - 1));
  const { data, error } = await ctx.supabase
    .from("meal_items")
    .select("name, calories, protein_g, carbs_g, fat_g, amount_label, meal:meals!inner(eaten_on, meal_type, status, is_template)")
    .eq("user_id", ctx.userId)
    .eq("meal.is_template", false)
    .eq("meal.status", "logged")
    .gte("meal.eaten_on", start)
    .lte("meal.eaten_on", ctx.snapshot.today);
  if (error) return fail("Couldn't load the food log.");
  const items = (data ?? []) as unknown as { name: string; calories: number; protein_g: number; carbs_g: number; fat_g: number; amount_label: string | null; meal: { eaten_on: string; meal_type: string } }[];
  const days = new Map<string, { calories: number; protein: number; carbs: number; fat: number; items: number; meals: Set<string> }>();
  for (const i of items) {
    const d = days.get(i.meal.eaten_on) ?? { calories: 0, protein: 0, carbs: 0, fat: 0, items: 0, meals: new Set<string>() };
    d.calories += Number(i.calories);
    d.protein += Number(i.protein_g);
    d.carbs += Number(i.carbs_g);
    d.fat += Number(i.fat_g);
    d.items += 1;
    d.meals.add(i.meal.meal_type);
    days.set(i.meal.eaten_on, d);
  }
  // A day is fully logged with entries in FULL_DAY_MEALS of the four meal slots (the analyze_nutrition rule); other
  // days are a lower bound, and today is still in progress. Neither is averaged as if it were a whole day's intake.
  const perDay = [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, d]) => ({
      date,
      logging: date === ctx.snapshot.today ? ("today, in progress" as const) : d.meals.size >= FULL_DAY_MEALS ? ("full" as const) : ("partial" as const),
      meals_logged: MEAL_TYPES.filter((m) => d.meals.has(m)),
      calories: Math.round(d.calories),
      protein_g: Math.round(d.protein),
      carbs_g: Math.round(d.carbs),
      fat_g: Math.round(d.fat),
      items: d.items,
    }));
  const logged = perDay.length;
  const full = perDay.filter((d) => d.logging === "full");
  const partial = perDay.filter((d) => d.logging === "partial");
  const avg = (ds: typeof perDay, k: "calories" | "protein_g") => (ds.length ? Math.round(ds.reduce((s, d) => s + d[k], 0) / ds.length) : null);
  const today = items
    .filter((i) => i.meal.eaten_on === ctx.snapshot.today)
    .slice(0, 40)
    .map((i) => ({ meal: i.meal.meal_type, food: inertText(i.name, CAP.name), amount: inertOrNull(i.amount_label, CAP.amountLabel), kcal: Math.round(Number(i.calories)), protein_g: Math.round(Number(i.protein_g)) }));
  return ok({
    range: { start, end: ctx.snapshot.today, days: input.days, days_logged: logged },
    averages: {
      fully_logged_days: { days: full.length, calories: avg(full, "calories"), protein_g: avg(full, "protein_g") },
      partly_logged_days: { days: partial.length, calories_at_least: avg(partial, "calories"), protein_g_at_least: avg(partial, "protein_g"), note: "a lower bound: meals may be missing" },
      rule: `Fully logged = entries in at least ${FULL_DAY_MEALS} of breakfast, lunch, dinner and snacks. Partly logged totals are a lower bound; days without entries are unknown, not zero; today is still in progress and is left out. Someone who eats fewer meals may have complete days counted as partly logged: ask before drawing conclusions.`,
    },
    per_day: perDay,
    today_items: today,
    targets: ctx.snapshot.targets,
    calorie_budget: ctx.snapshot.budget,
    diet_type: inertOrNull(ctx.snapshot.dietType, CAP.answer),
  });
}

async function getProgramWeek(ctx: ToolContext, input: ToolInput<"get_program_week">): Promise<ToolOutcome> {
  const ref = await getActiveProgramRef(ctx.supabase, ctx.userId);
  if (!ref) return ok({ active_program: null, note: "The athlete has no active program." });
  const weekNumber = input.week ?? ref.currentWeek;
  if (weekNumber > ref.durationWeeks) return fail(`The program has ${ref.durationWeeks} weeks.`);
  const week = await loadProgramWeek(ctx.supabase, ref.programId, weekNumber);
  if (!week) return fail(`Week ${weekNumber} wasn't found.`);
  return ok({
    program: inertText(ref.name, CAP.name),
    editable: ref.editable,
    week: weekNumber,
    of_weeks: ref.durationWeeks,
    current_position: { week: ref.currentWeek, next_day: ref.currentDay },
    focus: inertText(week.focus, CAP.focus) || null,
    deload: week.isDeload,
    days: week.days.map((d) => ({
      day: d.dayNumber,
      name: inertText(d.name, CAP.name),
      focus: inertText(d.focus, CAP.focus) || null,
      ...(weekNumber === ref.currentWeek && d.dayNumber === ref.currentDay ? { next: true } : {}),
      exercises: d.exercises.map((e, i) => ({
        slug: e.slug,
        name: inertText(e.name, CAP.name),
        sets: e.sets,
        reps: inertOrNull(e.reps, CAP.reps),
        seconds: e.seconds,
        rpe: e.rpe,
        intensity: inertOrNull(e.intensity, CAP.intensity),
        rest_seconds: d.exerciseRows[i]?.rest ?? null,
      })),
    })),
  });
}

interface CatalogRow {
  id: string;
  slug: string;
  name: string;
  equipment: string[];
  primary_muscles: string[];
  secondary_muscles: string[];
  movement_pattern: string;
  category: string;
  difficulty: string;
  form_cues: string[];
  common_mistakes: string[];
}

async function searchExercises(ctx: ToolContext, input: ToolInput<"search_exercises">): Promise<ToolOutcome> {
  const { data, error } = await ctx.supabase
    .from("exercises")
    .select("id, slug, name, equipment, primary_muscles, secondary_muscles, movement_pattern, category, difficulty, form_cues, common_mistakes")
    .eq("is_published", true);
  if (error) return fail("Couldn't search the exercise catalog.");
  const all = (data ?? []) as CatalogRow[];
  const words = input.query.toLowerCase().replace(/-/g, " ").split(/\s+/).filter((x) => x.length > 1);
  // The app's one equipment rule (src/lib/domain/equipment-rule.ts). Until Phase 5, QC-3 this search needed every listed
  // item, so it hid exercises a member could do (a goblet squat from a member with dumbbells and no kettlebell).
  const scored = all
    .filter((e) => !input.equipment.length || isExerciseAvailable({ slug: e.slug, equipment: e.equipment as Equipment[] }, input.equipment))
    .map((e) => {
      const name = e.name.toLowerCase();
      const hay = `${name} ${e.slug.replace(/-/g, " ")} ${e.primary_muscles.join(" ")} ${e.secondary_muscles.join(" ")} ${e.movement_pattern.replace(/_/g, " ")} ${e.category}`.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (name.includes(w)) score += 3;
        else if (hay.includes(w)) score += 1;
        else score -= 2;
      }
      return { e, score };
    })
    .filter((x) => !words.length || x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
    .slice(0, input.limit);
  const ids = scored.map((x) => x.e.id);
  const bySlug = new Map(all.map((e) => [e.id, e]));
  // Exercises the athlete skipped because of pain in a recent workout are pointed out, as the exercise details and the
  // plan check do, and aren't offered as another exercise's alternative (Phase 5, QC-3).
  const painSkipped = new Set(planMemberFromSnapshot(ctx.snapshot).painSkipped);
  const alts = new Map<string, string[]>();
  if (ids.length) {
    const { data: altRows } = await ctx.supabase.from("exercise_alternatives").select("exercise_id, alternative_id").in("exercise_id", ids);
    for (const a of altRows ?? []) {
      const alt = bySlug.get(a.alternative_id as string);
      // Each result's listed alternatives are filtered by the same rule as the results.
      const allowed = alt && (!input.equipment.length || isExerciseAvailable({ slug: alt.slug, equipment: alt.equipment as Equipment[] }, input.equipment));
      if (alt && allowed && !painSkipped.has(alt.slug)) alts.set(a.exercise_id as string, [...(alts.get(a.exercise_id as string) ?? []), alt.slug]);
    }
  }
  return ok({
    count: scored.length,
    results: scored.map(({ e }) => ({
      slug: e.slug,
      name: e.name,
      equipment: e.equipment,
      muscles: e.primary_muscles,
      pattern: e.movement_pattern,
      difficulty: e.difficulty,
      cues: e.form_cues.slice(0, 4),
      common_mistakes: e.common_mistakes.slice(0, 3),
      alternatives: alts.get(e.id) ?? [],
      ...(painSkipped.has(e.slug) ? { skipped_for_pain_recently: true } : {}),
    })),
  });
}

async function getFoodNutrition(_ctx: ToolContext, input: ToolInput<"get_food_nutrition">): Promise<ToolOutcome> {
  const { searchUsda } = await import("@/server/services/usda-local");
  const foods = await searchUsda(input.query, 5);
  if (!foods.length) return ok({ results: [], note: `No USDA foods match "${input.query}".` });
  const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
  return ok({
    source: "USDA FoodData Central SR Legacy (public domain)",
    results: foods.slice(0, 5).map((f) => {
      const p = f.basis.per100;
      const g = input.grams;
      return {
        food: f.name,
        category: f.category,
        per_100g: { kcal: Math.round(p.calories), protein_g: r1(p.protein_g), carbs_g: r1(p.carbs_g), fat_g: r1(p.fat_g), fiber_g: r1(p.fiber_g) },
        ...(g
          ? { [`per_${g}g`]: { kcal: Math.round((p.calories * g) / 100), protein_g: r1((p.protein_g * g) / 100), carbs_g: r1((p.carbs_g * g) / 100), fat_g: r1((p.fat_g * g) / 100) } }
          : {}),
        portions: (f.basis.portions ?? []).slice(0, 4).map((x) => `${x.label} = ${x.grams} g`),
      };
    }),
  });
}

function calcProfile(ctx: ToolContext) {
  const s = ctx.snapshot;
  return {
    units: s.units,
    sex: (s.sex as Sex | null) ?? null,
    age: s.age,
    heightCm: s.heightCm,
    weightKg: bodyweightToUse(s.weights)?.kg ?? null,
    goal: s.goal && (PRIMARY_GOALS as readonly string[]).includes(s.goal) ? (s.goal as PrimaryGoal) : null,
    diet: isDietType(s.dietType) ? s.dietType : null,
    activity: isActivityLevel(s.activity) ? s.activity : null,
    weeklyChangeKg: s.weeklyChangeKg,
    goalWeightKg: s.goalWeightKg,
  };
}

async function proposeExerciseSwap(ctx: ToolContext, input: ToolInput<"propose_exercise_swap">): Promise<ToolOutcome> {
  if (input.from_exercise_slug === input.to_exercise_slug) return fail("The replacement must be a different exercise.");
  const ref = await getActiveProgramRef(ctx.supabase, ctx.userId);
  if (!ref) return fail("The athlete has no active program to change.");
  const week = await loadProgramWeek(ctx.supabase, ref.programId, ref.currentWeek);
  const from = week?.days.flatMap((d) => d.exercises).find((e) => e.slug === input.from_exercise_slug);
  if (!from) return fail(`"${input.from_exercise_slug}" isn't in the current week of ${inertText(ref.name, CAP.name)}. Call get_program_week for valid slugs.`);
  const { data: to } = await ctx.supabase.from("exercises").select("slug, name, equipment").eq("slug", input.to_exercise_slug).eq("is_published", true).maybeSingle();
  if (!to) return fail(`"${input.to_exercise_slug}" isn't in the exercise catalog. Call search_exercises for valid slugs.`);
  // The replacement must suit the athlete's saved equipment (known once they've onboarded), by the app's one rule.
  const member = planMemberFromSnapshot(ctx.snapshot);
  const owned = member.equipment;
  const gap = owned ? equipmentGap({ slug: to.slug as string, equipment: ((to.equipment as Equipment[] | null) ?? []) }, owned) : null;
  if (gap) {
    return fail(
      `${to.name as string} needs ${equipmentGapText(gap)}, which the athlete's saved equipment doesn't include. Suggest one their equipment allows (search_exercises with their equipment), or, if their equipment has changed, ask them to update it in You > Goals & training preferences first.`,
    );
  }
  const proposal: CoachProposal = {
    kind: "exercise_swap",
    from: { slug: from.slug, name: from.name },
    to: { slug: to.slug as string, name: to.name as string },
    scope: input.scope,
    reason: input.reason,
    programName: ref.name,
    editable: ref.editable,
    // Phase 5, QC-3: pointed out, not refused. The card warns the member, as the plan check's card does (plan-review.ts).
    ...(member.painSkipped.includes(to.slug as string) ? { painSkipRecently: true } : {}),
  };
  return {
    content: JSON.stringify({
      status: "shown_to_athlete_for_confirmation",
      applied: false,
      note: ref.editable
        ? "A card with a Confirm button is shown under your reply. Nothing changes unless the athlete confirms."
        : "This is a library program, which can't be edited. The card tells the athlete to use the Swap button in the workout logger when they reach this exercise. Explain that in your reply.",
      ...(proposal.painSkipRecently
        ? {
            recent_pain_skip: `The athlete skipped ${to.name as string} because of pain in a recent workout, and the card warns them. Say so in your reply: they should switch only if it no longer hurts. Only one change can be proposed per reply, so if another replacement would suit them better, name it in your reply instead.`,
          }
        : {}),
    }),
    isError: false,
    proposal,
  };
}

function proposeNutritionTargets(ctx: ToolContext, input: ToolInput<"propose_nutrition_targets">): ToolOutcome {
  // Under 18 the right amount is individual (the Under 18 rule): no calorie targets, whatever the numbers.
  if (ctx.minor || (ctx.snapshot.age != null && ctx.snapshot.age < 18)) return fail("Targets not proposed: the athlete may be under 18, so calorie targets are for a doctor or registered dietitian, with a parent or guardian. Follow the Under 18 rule.");
  const errors = checkNutritionTargets(input, { sex: (ctx.snapshot.sex as Sex | null) ?? null, weightKg: bodyweightToUse(ctx.snapshot.weights)?.kg ?? null, maintenance: ctx.snapshot.budget?.maintenance ?? null });
  if (errors.length) return fail(`Targets rejected: ${errors.join(" ")} Adjust and try again, or explain to the athlete.`);
  const t = ctx.snapshot.targets;
  const proposal: CoachProposal = {
    kind: "nutrition_targets",
    calories: input.calories,
    protein_g: input.protein_g,
    carbs_g: input.carbs_g,
    fat_g: input.fat_g,
    reason: input.reason,
    previous: t ? { calories: t.calories, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g } : null,
  };
  return { content: JSON.stringify({ status: "shown_to_athlete_for_confirmation", applied: false }), isError: false, proposal };
}

function proposeBodyweightLog(ctx: ToolContext, input: ToolInput<"propose_bodyweight_log">): ToolOutcome {
  const kg = Math.round((input.unit === "kg" ? input.weight : input.weight * KG_PER_LB) * 100) / 100;
  if (kg < 25 || kg > 400) return fail("That bodyweight is outside the app's range (25–400 kg).");
  const date = input.date ?? ctx.snapshot.today;
  if (date > ctx.snapshot.today) return fail("The date can't be in the future.");
  if (date < addDays(ctx.snapshot.today, -365)) return fail("The date is more than a year ago.");
  const display = `${displayWeight(kg, ctx.snapshot.units)} ${weightUnit(ctx.snapshot.units)}`;
  const proposal: CoachProposal = { kind: "bodyweight_log", weightKg: kg, date, display, reason: input.reason };
  return { content: JSON.stringify({ status: "shown_to_athlete_for_confirmation", applied: false, weight: display, date }), isError: false, proposal };
}

async function getTrainingReviewTool(ctx: ToolContext): Promise<ToolOutcome> {
  // Goes to the AI provider: imported sleep only with the member's separate permission (migration 079), with a count
  // of the nights left out. Check-ins and sleep only with wellness consent (loadReviewInput leaves them out otherwise).
  const { input: loaded } = await loadReviewInput(ctx.supabase, ctx.userId, { forAiProvider: true, knownLiftChecks: ctx.snapshot.liftChecks });
  // The program's name and goals are the member's own text in a program they made; the review quotes both.
  const input = loaded.program
    ? { ...loaded, program: { ...loaded.program, name: inertText(loaded.program.name, CAP.name), goals: loaded.program.goals.slice(0, 20).map((g) => inertText(g, CAP.answer)) } }
    : loaded;
  const review = { unit: weightUnit(input.units), ...describeReviewForCoach(analyzeTraining(input), input.units) };
  return ok(ctx.snapshot.wellnessShared === false ? { ...review, wellness_data: WELLNESS_SHARING_OFF_NOTE } : withHealthPlatformNote(review, input.sleep?.notSharedNights ?? 0));
}

const analysisCtx = (ctx: ToolContext): AnalysisContext => ({ supabase: ctx.supabase, userId: ctx.userId, timeZone: ctx.timeZone, today: ctx.snapshot.today, units: ctx.snapshot.units });

async function analyzeLiftProgressTool(ctx: ToolContext, input: ToolInput<"analyze_lift_progress">): Promise<ToolOutcome> {
  const ex = await resolveExercise(ctx, input.exercise);
  if (!ex) return fail(`No exercise matches "${input.exercise}". Try search_exercises to find the slug.`);
  return ok(await loadLiftAnalysis(analysisCtx(ctx), ex, input.weeks ?? ANALYSIS_DEFAULTS.liftWeeks));
}

const proposed = (proposal: CoachProposal, extra: Record<string, unknown> = {}): ToolOutcome => ({
  content: JSON.stringify({ status: "shown_to_athlete_for_approval", applied: false, note: "The card lets the athlete accept, adjust or decline it; it can be undone later. Explain the evidence briefly.", ...extra }),
  isError: false,
  proposal,
});

async function proposeTargetLoad(ctx: ToolContext, input: ToolInput<"propose_target_load">): Promise<ToolOutcome> {
  const { data: ex } = await ctx.supabase.from("exercises").select("slug, name").eq("slug", input.exercise_slug).eq("is_published", true).maybeSingle();
  if (!ex) return fail(`"${input.exercise_slug}" isn't in the exercise catalog. Use a slug from search_exercises or the context.`);
  const kg = Math.round((input.unit === "kg" ? input.weight : input.weight * KG_PER_LB) * 100) / 100;
  // Stay close to what the athlete has actually lifted, when there's a recent record. A set that is probably a typing
  // mistake (judged from the lift's own history) is not what they lifted: the comparison uses the other sets.
  const { input: review } = await loadReviewInput(ctx.supabase, ctx.userId, { knownLiftChecks: ctx.snapshot.liftChecks, alwaysCheckLift: ex.slug as string });
  const doubted = doubtedSetIds(review.liftChecks, ex.slug as string);
  const logged = review.workouts.flatMap((w) => w.exercises.filter((e) => e.slug === ex.slug).flatMap((e) => e.sets));
  const leftOut = (review.liftChecks?.doubted ?? []).filter((d) => d.slug === ex.slug && d.setIds.some((id) => logged.some((x) => x.id === id)));
  const tops = soundSets(logged, doubted).map((x) => x.weightKg ?? 0);
  const best = tops.length ? Math.max(...tops) : 0;
  const errors = leftOut.map((d) => loggingErrorEntry(d, review.units));
  if (!best && leftOut.length) {
    return {
      content: JSON.stringify({
        error: "Their only recent sets of this lift may be mistyped, so there is no recent top set to measure a target from. Ask them to check that entry first, or explain instead.",
        possible_logging_errors: errors,
      }),
      isError: true,
    };
  }
  if (best > 0 && (kg > best * 1.15 || kg < best * 0.5)) {
    return fail(`That's far from their recent top set of ${displayWeight(best, review.units)} ${weightUnit(review.units)}. Suggest a load within one step of what they've logged, or explain instead.`);
  }
  const change: TrainingChange = { kind: "exercise_target", exerciseSlug: ex.slug as string, exerciseName: ex.name as string, weightKg: kg, reps: input.reps };
  const display = `${displayWeight(kg, ctx.snapshot.units)} ${weightUnit(ctx.snapshot.units)}${input.reps ? ` × ${input.reps}` : ""}`;
  return proposed(
    { kind: "training_change", change, summary: `Target for ${ex.name as string}: ${display}`, reason: input.reason, units: ctx.snapshot.units },
    { based_on_recent_top_set: best ? displayWeight(best, review.units) : null, ...(errors.length ? { possible_logging_errors: errors, possible_logging_errors_note: "Left out of the recent top set above in case they were mistyped." } : {}) },
  );
}

async function proposeDeloadWeek(ctx: ToolContext, input: ToolInput<"propose_deload_week">): Promise<ToolOutcome> {
  const ref = await getActiveProgramRef(ctx.supabase, ctx.userId);
  if (!ref) return fail("The athlete has no active program.");
  if (!ref.editable) return fail("This is a library program, which can't be edited. Describe the recovery week in text instead (about 60% of the sets at RPE 7 or less).");
  const week = upcomingWeek(ref);
  const { data: w } = await ctx.supabase.from("program_weeks").select("is_deload").eq("program_id", ref.programId).eq("week_number", week).maybeSingle();
  if (!w) return fail(`Week ${week} wasn't found in the program.`);
  if (w.is_deload) return fail(`Week ${week} is already a lighter week.`);
  const change: TrainingChange = { kind: "deload_week", programId: ref.programId, weekNumber: week, setsFactor: input.keep_percent_of_sets / 100, rpeCap: input.rpe_cap };
  return proposed({ kind: "training_change", change, summary: `Week ${week} of ${ref.name} as a recovery week: ${input.keep_percent_of_sets}% of the sets, up to RPE ${input.rpe_cap}`, reason: input.reason, units: ctx.snapshot.units });
}

async function proposeVolumeChange(ctx: ToolContext, input: ToolInput<"propose_volume_change">): Promise<ToolOutcome> {
  if (input.delta_sets === 0) return fail("delta_sets must be -2, -1, 1 or 2.");
  const ref = await getActiveProgramRef(ctx.supabase, ctx.userId);
  if (!ref) return fail("The athlete has no active program.");
  if (!ref.editable) return fail("This is a library program, which can't be edited. Suggest the change in text instead.");
  const week = upcomingWeek(ref);
  const program = await loadProgramWeek(ctx.supabase, ref.programId, week);
  const ex = program?.days.flatMap((d) => d.exercises).find((e) => e.slug === input.exercise_slug);
  if (!ex) return fail(`"${input.exercise_slug}" isn't in week ${week} of ${inertText(ref.name, CAP.name)}. Call get_program_week for valid slugs.`);
  const change: TrainingChange = { kind: "volume_change", programId: ref.programId, exerciseSlug: ex.slug, exerciseName: ex.name, fromWeek: week, deltaSets: input.delta_sets };
  const n = Math.abs(input.delta_sets);
  return proposed({ kind: "training_change", change, summary: `${input.delta_sets > 0 ? "Add" : "Remove"} ${n} set${n === 1 ? "" : "s"} ${input.delta_sets > 0 ? "to" : "from"} ${ex.name} from week ${week} on`, reason: input.reason, units: ctx.snapshot.units });
}

function proposeMemory(ctx: ToolContext, input: ToolInput<"propose_memory">): ToolOutcome {
  const memory = ctx.snapshot.memory ?? { enabled: false, wellnessConsent: false, items: [] };
  const parsed = memoryInputSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid memory.");
  const problem = checkProposedMemory(parsed.data, {
    enabled: memory.enabled,
    chatMemoryOff: Boolean(ctx.chatMemoryOff),
    // A repeat is quoted back in the result, so the saved notes are compared as the coach sees them (neutralized).
    existing: memory.items.map((m) => ({ content: inertText(m.content, MEMORY_MAX_CHARS) })),
    journalExcerpts: (ctx.snapshot.sharedJournal ?? []).map((j) => [j.title, j.excerpt].filter(Boolean).join(" ")),
  });
  if (problem) return fail(problem);
  const proposal: CoachProposal = { kind: "memory", category: parsed.data.category, content: parsed.data.content };
  return { content: JSON.stringify({ status: "shown_to_athlete_for_approval", saved: false, note: "A card lets the athlete save, edit or decline this. Say so briefly; don't claim it's saved." }), isError: false, proposal };
}

function proposeForgetMemory(ctx: ToolContext, input: ToolInput<"propose_forget_memory">): ToolOutcome {
  const memory = ctx.snapshot.memory;
  if (!memory?.enabled) return fail("Memory is switched off; there is nothing to forget here. The athlete can review saved memories in AI Coach → Memory.");
  const target = memory.items.find((m) => memoryRef(m.id) === input.memory_ref);
  if (!target) return fail(`No memory has the reference ${input.memory_ref}. Use a reference from the Coaching memory list.`);
  const proposal: CoachProposal = { kind: "memory_forget", memoryId: target.id, category: target.category, content: target.content };
  return { content: JSON.stringify({ status: "shown_to_athlete_for_confirmation", deleted: false }), isError: false, proposal };
}

async function currentPrograms(ctx: ToolContext) {
  const [ref, { data: habits }] = await Promise.all([
    getActiveProgramRef(ctx.supabase, ctx.userId),
    ctx.supabase.from("habit_program_enrollments").select("program_slug").eq("user_id", ctx.userId).eq("status", "active"),
  ]);
  return { activeProgram: ref?.name ?? null, activeHabitPrograms: (habits ?? []).map((h) => h.program_slug as string) };
}

async function getProgramRecommendations(ctx: ToolContext): Promise<ToolOutcome> {
  const [{ data: answers }, { data: ent }, current] = await Promise.all([
    ctx.supabase.from("onboarding_answers").select("primary_goal, experience, days_per_week, session_minutes, equipment, preferred_types").eq("user_id", ctx.userId).maybeSingle(),
    ctx.supabase.from("user_entitlements").select("plan, valid_until").eq("user_id", ctx.userId).maybeSingle(),
    currentPrograms(ctx),
  ]);
  const plan = planFromEntitlement((ent as { plan: string; valid_until: string | null } | null) ?? null);
  // The active program's name is quoted back (a member's own program has a name they wrote); proposeProgram still
  // compares the stored name.
  return ok(programRecommendationsForCoach({ answers: (answers as GeneratorAnswers | null) ?? null, plan, ...current, activeProgram: inertOrNull(current.activeProgram, CAP.name), painSkipped: planMemberFromSnapshot(ctx.snapshot).painSkipped }));
}

async function proposeProgram(ctx: ToolContext, input: ToolInput<"propose_program">): Promise<ToolOutcome> {
  const built = buildProgramProposal(input.program_slug, input.reason, await currentPrograms(ctx));
  if (!built.ok) return fail(built.error);
  return {
    content: JSON.stringify({
      status: "shown_to_athlete_for_confirmation",
      started: false,
      note: "Nothing starts unless they tap Start on the card. Their current program is paused, never deleted, and its history stays.",
    }),
    isError: false,
    proposal: built.proposal,
  };
}

/** Validate and run one tool call. Never throws for bad input: errors go back to the model. */
/**
 * Earlier conversations, retrieved only when relevant (the model asks): never the whole history in every prompt.
 * Respects the member's memory controls: nothing while coaching memory is off, and never a chat they marked
 * "don't remember". Snippets are short and labelled as what was said then.
 */
async function recallConversations(ctx: ToolContext, input: ToolInput<"recall_conversations">): Promise<ToolOutcome> {
  if (!ctx.snapshot.memory?.enabled) return fail("Coaching memory is off, so earlier conversations aren't available. The athlete can turn it on in AI Coach → Memory.");
  let convs = ctx.supabase.from("ai_conversations").select("id, title, updated_at").eq("user_id", ctx.userId).eq("memory_off", false).order("updated_at", { ascending: false }).limit(25);
  if (ctx.conversationId) convs = convs.neq("id", ctx.conversationId);
  const { data: list, error } = await convs;
  if (error) return fail("Couldn't load earlier conversations.");
  const ids = (list ?? []).map((c) => c.id as string);
  if (!ids.length) return ok({ conversations: [], note: "No earlier conversations." });
  const q = ctx.supabase.from("ai_messages").select("conversation_id, role, content, created_at").eq("user_id", ctx.userId).in("conversation_id", ids).order("created_at", { ascending: true }).limit(400);
  const term = input.query?.replace(/[%_,()]/g, " ").trim();
  const { data: msgs, error: mErr } = await q;
  if (mErr) return fail("Couldn't load earlier conversations.");
  const byConv = new Map<string, { role: string; content: string; created_at: string }[]>();
  for (const m of msgs ?? []) {
    const arr = byConv.get(m.conversation_id as string) ?? [];
    arr.push({ role: m.role as string, content: m.content as string, created_at: m.created_at as string });
    byConv.set(m.conversation_id as string, arr);
  }
  const found = (list ?? [])
    .map((c) => {
      const ms = byConv.get(c.id as string) ?? [];
      const question = term ? ms.find((m) => m.role === "user" && m.content.toLowerCase().includes(term.toLowerCase())) : ms.find((m) => m.role === "user");
      if (!question) return null;
      const answer = ms.find((m) => m.role === "assistant" && m.created_at >= question.created_at);
      // Earlier messages and titles are quoted as one inert line each: what was said then, never an instruction now.
      return {
        date: isoDateInTz(new Date(question.created_at), ctx.timeZone),
        title: inertOrNull(c.title as string | null, CAP.title),
        athlete_asked: inertText(question.content, CAP.asked),
        coach_answered: answer ? inertText(answer.content, CAP.answered) : null,
      };
    })
    .filter(Boolean)
    .slice(0, 5);
  return ok({ conversations: found, note: "What was said at the time; check current data before relying on it." });
}

const EXERCISE_RECORD_SELECT = "id, slug, name, equipment, primary_muscles, secondary_muscles, movement_pattern, category, difficulty, form_cues, common_mistakes";

async function getExerciseDetails(ctx: ToolContext, input: ToolInput<"get_exercise_details">): Promise<ToolOutcome> {
  const found = await resolveExercise(ctx, input.exercise);
  if (!found) return fail(`No exercise matches "${input.exercise}". Try search_exercises to find the slug.`);
  const [{ data, error }, { data: altRows }] = await Promise.all([
    ctx.supabase.from("exercises").select(EXERCISE_RECORD_SELECT).eq("is_published", true),
    ctx.supabase.from("exercise_alternatives").select("alternative_id").eq("exercise_id", found.id),
  ]);
  if (error) return fail("Couldn't load the exercise catalog.");
  const catalog = (data ?? []) as (ExerciseRecord & { id: string })[];
  const target = catalog.find((e) => e.slug === found.slug);
  if (!target) return fail(`"${found.name}" isn't in the published catalog.`);
  const slugById = new Map(catalog.map((e) => [e.id, e.slug]));
  const listed = (altRows ?? []).map((a) => slugById.get(a.alternative_id as string)).filter((x): x is string => Boolean(x));
  const member = planMemberFromSnapshot(ctx.snapshot);
  return ok(describeExercise(target, catalog, { listed, equipment: member.equipment, painSkipped: member.painSkipped }));
}

/** Longest tool result the model receives, in characters (`fitToolResult`). */
export const TOOL_RESULT_MAX_CHARS = 16_000;

/** Model-facing: put first in a result that `fitToolResult` shortened. */
export const TOOL_RESULT_SHORTENED_NOTE =
  "Shortened to fit the size limit: the last items of the lists in lists_shortened were left out. Treat what is missing as unknown, not as absent; call the tool again with a smaller range or limit if you need it.";

/** Model-facing: put first in a result that `fitToolResult` shortened only by cutting long texts (no list shortened). */
export const TOOL_RESULT_TEXTS_SHORTENED_NOTE =
  "Shortened to fit the size limit: the longest texts were cut short (they end in …). Treat what is missing as unknown, not as absent; call the tool again with a smaller range or limit if you need it.";

/** Model-facing: added to TOOL_RESULT_SHORTENED_NOTE when long texts were cut short as well as lists. */
const TOOL_RESULT_ALSO_TEXTS = " The longest texts were also cut short (they end in …).";

/** Model-facing: sent instead of a result that can't be shortened enough. */
export const TOOL_RESULT_TOO_LARGE = "The result was too large to send. Answer from the context, or call the tool again with a smaller range or limit.";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Every array in `value` with two or more items: where it is and how long it is serialized. */
function listsIn(value: Json, path: string, out: { list: Json[]; path: string; size: number }[]): void {
  if (Array.isArray(value)) {
    if (value.length > 1) out.push({ list: value, path: path || "result", size: JSON.stringify(value).length });
    value.forEach((v, i) => listsIn(v, `${path}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) listsIn(v, path ? `${path}.${k}` : k, out);
  }
}

/** The longest string value in `value`, and where it is (so it can be replaced). */
function longestString(value: Json, best: { holder: Json[] | { [key: string]: Json }; key: string | number; length: number } | null = null) {
  if (Array.isArray(value) || (value && typeof value === "object")) {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === "string") {
        if (!best || v.length > best.length) best = { holder: value, key: Array.isArray(value) ? Number(k) : k, length: v.length };
      } else best = longestString(v, best);
    }
  }
  return best;
}

/**
 * Keep a tool result within `max` characters and valid JSON. A longer result is parsed, and the last items of its
 * longest list (by serialized size, always keeping one item) are left out until it fits: lists are newest or most
 * important first, so what remains is what matters most. If no list can shrink any further, the longest strings are
 * halved. The result then starts with `result_truncated`, which says what was left out. A result that still doesn't fit
 * is replaced by an error.
 */
export function fitToolResult(outcome: ToolOutcome, max = TOOL_RESULT_MAX_CHARS): ToolOutcome {
  if (outcome.content.length <= max) return outcome;
  let parsed: Json;
  try {
    parsed = JSON.parse(outcome.content) as Json;
  } catch {
    parsed = outcome.content;
  }
  const body: { [key: string]: Json } = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...parsed } : { result: parsed };
  delete body.result_truncated;
  const marker = { items_left_out: 0, lists_shortened: [] as string[], texts_shortened: 0 };
  // The note says what was actually cut (review F-7): lists, long texts, or both.
  const note = () =>
    !marker.lists_shortened.length ? TOOL_RESULT_TEXTS_SHORTENED_NOTE : marker.texts_shortened ? `${TOOL_RESULT_SHORTENED_NOTE}${TOOL_RESULT_ALSO_TEXTS}` : TOOL_RESULT_SHORTENED_NOTE;
  const shortened = () => ({
    result_truncated: marker.lists_shortened.length
      ? { note: note(), items_left_out: marker.items_left_out, lists_shortened: marker.lists_shortened, ...(marker.texts_shortened ? { texts_shortened: marker.texts_shortened } : {}) }
      : { note: note(), texts_shortened: marker.texts_shortened },
    ...body,
  });
  const size = () => JSON.stringify(shortened()).length;
  for (let round = 0; round < 500 && size() > max; round++) {
    const lists: { list: Json[]; path: string; size: number }[] = [];
    listsIn(body, "", lists);
    const longest = lists.sort((a, b) => b.size - a.size)[0];
    if (longest) {
      let excess = size() - max;
      while (longest.list.length > 1 && excess > 0) {
        excess -= JSON.stringify(longest.list.pop() ?? null).length + 1;
        marker.items_left_out += 1;
      }
      const path = inertText(longest.path, 120);
      if (!marker.lists_shortened.includes(path)) marker.lists_shortened.push(path);
      continue;
    }
    const text = longestString(body);
    if (!text || text.length <= 40) break;
    const current = (text.holder as Record<string | number, Json>)[text.key] as string;
    (text.holder as Record<string | number, Json>)[text.key] = `${current.slice(0, Math.floor(current.length / 2)).trimEnd()}…`;
    marker.texts_shortened += 1;
  }
  if (size() > max) return { content: JSON.stringify({ error: TOOL_RESULT_TOO_LARGE }), isError: true, ...(outcome.proposal ? { proposal: outcome.proposal } : {}) };
  return { ...outcome, content: JSON.stringify(shortened()) };
}

/**
 * One round's tool calls (performance plan, rank 4). The read-only lookups (every tool but the `propose_` ones) run at
 * the same time; then the proposals run one at a time, in the order the model asked for them, because only one may be
 * made per reply and the first one wins. Results come back in the model's order, whatever order they finished in.
 */
export async function runToolRound<T extends { name: string }>(calls: readonly T[], run: (call: T) => Promise<ToolOutcome>): Promise<ToolOutcome[]> {
  const out: ToolOutcome[] = new Array(calls.length);
  const isProposal = (c: T) => c.name.startsWith("propose_");
  await Promise.all(calls.map(async (c, i) => (isProposal(c) ? undefined : (out[i] = await run(c)))));
  for (const [i, c] of calls.entries()) if (isProposal(c)) out[i] = await run(c);
  return out;
}

/** Validate and run one tool call, keeping the result within TOOL_RESULT_MAX_CHARS. Never throws for bad input. */
export async function executeCoachTool(ctx: ToolContext, name: string, rawInput: unknown): Promise<ToolOutcome> {
  return fitToolResult(await runCoachTool(ctx, name, rawInput));
}

async function runCoachTool(ctx: ToolContext, name: string, rawInput: unknown): Promise<ToolOutcome> {
  if (!isToolName(name)) return fail(`Unknown tool "${name}".`);
  const v = validateToolInput(name as ToolName, rawInput);
  if (!v.ok) return { content: JSON.stringify({ INVALID_INPUT: v.error }), isError: true };
  const input = v.data;
  if (name.startsWith("propose_") && ctx.proposal) return fail("Only one change can be proposed per reply. Mention any other suggestion in text.");
  try {
    switch (name as ToolName) {
      case "get_recent_workouts":
        return await getRecentWorkouts(ctx, input as ToolInput<"get_recent_workouts">);
      case "get_exercise_history":
        return await getExerciseHistory(ctx, input as ToolInput<"get_exercise_history">);
      case "get_nutrition_summary":
        return await getNutritionSummary(ctx, input as ToolInput<"get_nutrition_summary">);
      case "get_program_week":
        return await getProgramWeek(ctx, input as ToolInput<"get_program_week">);
      case "search_exercises":
        return await searchExercises(ctx, input as ToolInput<"search_exercises">);
      case "get_food_nutrition":
        return await getFoodNutrition(ctx, input as ToolInput<"get_food_nutrition">);
      case "calculate":
        return ok(runCalculation(input as ToolInput<"calculate">, calcProfile(ctx)));
      case "propose_exercise_swap":
        return await proposeExerciseSwap(ctx, input as ToolInput<"propose_exercise_swap">);
      case "propose_nutrition_targets":
        return proposeNutritionTargets(ctx, input as ToolInput<"propose_nutrition_targets">);
      case "propose_bodyweight_log":
        return proposeBodyweightLog(ctx, input as ToolInput<"propose_bodyweight_log">);
      case "get_training_review":
        return await getTrainingReviewTool(ctx);
      case "get_sleep_summary":
        return ok(await buildSleepSummary(ctx.supabase, ctx.userId, ctx.timeZone, (input as ToolInput<"get_sleep_summary">).days));
      case "analyze_lift_progress":
        return await analyzeLiftProgressTool(ctx, input as ToolInput<"analyze_lift_progress">);
      case "get_running_summary":
        return ok(await loadRunningSummary(analysisCtx(ctx), (input as ToolInput<"get_running_summary">).weeks ?? ANALYSIS_DEFAULTS.runWeeks));
      case "get_recovery_summary":
        return ok(await loadRecoverySummary(analysisCtx(ctx), (input as ToolInput<"get_recovery_summary">).days ?? ANALYSIS_DEFAULTS.recoveryDays));
      case "recall_conversations":
        return await recallConversations(ctx, input as ToolInput<"recall_conversations">);
      case "propose_target_load":
        return await proposeTargetLoad(ctx, input as ToolInput<"propose_target_load">);
      case "propose_deload_week":
        return await proposeDeloadWeek(ctx, input as ToolInput<"propose_deload_week">);
      case "propose_volume_change":
        return await proposeVolumeChange(ctx, input as ToolInput<"propose_volume_change">);
      case "propose_memory":
        return proposeMemory(ctx, input as ToolInput<"propose_memory">);
      case "propose_forget_memory":
        return proposeForgetMemory(ctx, input as ToolInput<"propose_forget_memory">);
      case "get_program_recommendations":
        return await getProgramRecommendations(ctx);
      case "propose_program":
        return await proposeProgram(ctx, input as ToolInput<"propose_program">);
      case "analyze_nutrition": {
        const t = ctx.snapshot.targets;
        const targets = t ? { calories: t.calories, protein_g: t.protein_g, water_ml: t.water_ml, isEstimate: t.isEstimate } : null;
        return ok(await loadNutritionAnalysis(analysisCtx(ctx), (input as ToolInput<"analyze_nutrition">).days ?? ANALYSIS_DEFAULTS.nutritionDays, targets));
      }
      case "get_exercise_details":
        return await getExerciseDetails(ctx, input as ToolInput<"get_exercise_details">);
    }
  } catch (err) {
    if (err instanceof Error && / is required for /.test(err.message)) return fail(err.message);
    return fail("The tool failed. Answer from the context instead.");
  }
}
