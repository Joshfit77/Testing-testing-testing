/**
 * Deterministic nutrition analysis for the AI coach (analyze_nutrition, Phase 4 section 8), from the member's own
 * food log, water entries, weigh-ins and saved targets. Pure (no I/O).
 *
 * The first job is telling incomplete logging apart from eating too little. The app can't know what a member ate and
 * didn't log, so:
 *  - a day with no entries is unknown, never zero, and is left out of every average;
 *  - a day counts as fully logged when it has entries in at least FULL_DAY_MEALS of breakfast, lunch, dinner and
 *    snacks. Its totals are compared with targets;
 *  - any other day is partly logged. Its totals are a lower bound (more may have been eaten) and are never compared
 *    with targets or reported as a shortfall.
 * Someone who eats fewer meals a day will have complete days counted as partly logged; the output says so, and the
 * coach is told to ask rather than assume.
 *
 * Every number carries where it came from (logged by the member, recorded, set by the member, estimated by the app).
 * Findings are patterns in what was logged, with their evidence, never a diagnosis. The thresholds below are the app's
 * own engineering choices (stated in the output), not clinical cut-offs, and have not been reviewed by a registered
 * dietitian.
 */
import { addDays } from "@/lib/domain/dates";
import { checkWeighIns } from "@/lib/domain/record-checks";
import type { UnitSystem } from "@/lib/domain/types";
import { KG_PER_LB } from "@/lib/domain/units";
import { inRange, mean, r1 } from "./lift-analysis";
import { inertText } from "@/lib/ai/untrusted";

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export interface FoodLogItem {
  date: string;
  mealType: MealType;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface NutritionAnalysisInput {
  today: string;
  days: number;
  units: UnitSystem;
  items: FoodLogItem[];
  /** The member's saved targets; isEstimate when the app worked them out rather than the member setting them. */
  targets: { calories: number; protein_g: number; water_ml: number; isEstimate: boolean } | null;
  water: { date: string; ml: number }[];
  /** Weigh-ins, at least the last WEIGHT_WINDOW_DAYS days. */
  weights: { date: string; kg: number }[];
}

/** Distinct meal slots with entries for a day to count as fully logged. */
export const FULL_DAY_MEALS = 3;
/** Fully logged days (or water days) needed before comparing averages with targets. */
export const MIN_DAYS = 3;
/** Average calories more than this fraction away from the target is reported. */
export const CALORIE_BAND = 0.15;
/** Average protein below this fraction of the target is reported. */
export const PROTEIN_LOW_FRACTION = 0.8;
/** Protein per kg of bodyweight below this is reported (a common floor for active adults; not a clinical cut-off). */
export const LOW_PROTEIN_G_PER_KG = 1.2;
/** Average water on days with water entries below this fraction of the target is reported. */
export const WATER_LOW_FRACTION = 0.7;
/** Weight trend: losing faster than this share of bodyweight per week, or gaining faster than the second, is reported. */
export const FAST_LOSS_PCT_PER_WEEK = 1;
export const FAST_GAIN_PCT_PER_WEEK = 0.5;
/** The weight trend looks back at least this far, and needs this many weigh-ins over at least WEIGHT_MIN_SPAN days. */
export const WEIGHT_WINDOW_DAYS = 28;
export const WEIGHT_MIN_ENTRIES = 3;
export const WEIGHT_MIN_SPAN = 14;

export interface NutritionFinding {
  code: string;
  text: string;
  evidence: string;
}

const round = (n: number | null) => (n == null ? null : Math.round(n));
/** A logged food name as the variety counts use and quote it: the member's own text, so neutralized and cut to 80 characters. */
const normFood = (s: string) => inertText(s.toLowerCase(), 80);

/** Least-squares slope (kg per day) through the weigh-ins. */
function slopePerDay(points: { day: number; kg: number }[]): number {
  const mx = mean(points.map((p) => p.day))!;
  const my = mean(points.map((p) => p.kg))!;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.day - mx) * (p.kg - my);
    den += (p.day - mx) ** 2;
  }
  return den ? num / den : 0;
}

const dayIndex = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);

export function analyzeNutrition(input: NutritionAnalysisInput) {
  const { today, days, units } = input;
  const start = addDays(today, -(days - 1));
  const imperial = units === "imperial";
  const showWeight = (kg: number) => r1(imperial ? kg / KG_PER_LB : kg)!;
  const weightUnit = imperial ? "lb" : "kg";

  // ---- logging completeness
  const byDay = new Map<string, { meals: Set<MealType>; calories: number; protein: number; carbs: number; fat: number }>();
  for (const it of input.items) {
    if (!inRange(it.date, start, today)) continue;
    const d = byDay.get(it.date) ?? { meals: new Set<MealType>(), calories: 0, protein: 0, carbs: 0, fat: 0 };
    d.meals.add(it.mealType);
    d.calories += it.calories;
    d.protein += it.protein;
    d.carbs += it.carbs;
    d.fat += it.fat;
    byDay.set(it.date, d);
  }
  const perDay = [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, d]) => ({
      date,
      status: d.meals.size >= FULL_DAY_MEALS ? ("full" as const) : ("partial" as const),
      meals_logged: MEAL_TYPES.filter((m) => d.meals.has(m)),
      calories: Math.round(d.calories),
      protein_g: Math.round(d.protein),
      carbs_g: Math.round(d.carbs),
      fat_g: Math.round(d.fat),
    }));
  const full = perDay.filter((d) => d.status === "full");
  const partial = perDay.filter((d) => d.status === "partial");
  const noEntries = days - perDay.length;
  const avgOf = (rows: typeof perDay, k: "calories" | "protein_g" | "carbs_g" | "fat_g") => round(mean(rows.map((r) => r[k])));

  const intakeFull = full.length
    ? { days: full.length, calories: avgOf(full, "calories"), protein_g: avgOf(full, "protein_g"), carbs_g: avgOf(full, "carbs_g"), fat_g: avgOf(full, "fat_g"), source: "logged by the member (fully logged days only)" }
    : null;
  const partialLowerBound = partial.length
    ? { days: partial.length, calories_at_least: avgOf(partial, "calories"), protein_g_at_least: avgOf(partial, "protein_g"), source: "logged by the member; a lower bound, since meals may be missing" }
    : null;

  // ---- against targets (fully logged days only)
  const t = input.targets;
  const targetSource = t ? (t.isEstimate ? "estimated by the app" : "set by the member") : null;
  const enoughFull = full.length >= MIN_DAYS;
  const versusTargets =
    t && intakeFull
      ? {
          target_source: targetSource,
          days_used: full.length,
          calories: { target: t.calories, average: intakeFull.calories, percent_of_target: t.calories ? Math.round((intakeFull.calories! / t.calories) * 100) : null },
          protein_g: { target: t.protein_g, average: intakeFull.protein_g, percent_of_target: t.protein_g ? Math.round((intakeFull.protein_g! / t.protein_g) * 100) : null },
          enough_days: enoughFull,
        }
      : null;

  // ---- bodyweight and protein per kg
  // A weigh-in that can't sit beside the ones around it (a mistyped figure, a unit mix-up, someone else on a shared
  // scale) is left out and named. When the last two disagree and there are too few to tell which is wrong, nothing
  // is worked out from either: protein per kilogram from a doubled bodyweight would be half its real value.
  const weighIns = checkWeighIns(input.weights.filter((w) => w.date <= today));
  const weights = weighIns.kept;
  const latest = weights.at(-1) ?? null;
  const weighInsAgree = !weighIns.conflict;
  const proteinPerKg =
    latest && intakeFull && weighInsAgree
      ? { value: r1(intakeFull.protein_g! / latest.kg), bodyweight: showWeight(latest.kg), unit: weightUnit, weighed_on: latest.date, source: "protein logged on fully logged days ÷ the latest recorded weight", days_used: full.length }
      : null;

  const trendFrom = addDays(today, -(Math.max(days, WEIGHT_WINDOW_DAYS) - 1));
  const trendPoints = weights.filter((w) => w.date >= trendFrom);
  let weightTrend: {
    entries: number;
    first: { date: string; weight: number };
    last: { date: string; weight: number };
    change_per_week: number | null;
    change_per_week_pct: number | null;
    unit: string;
    source: string;
  } | null = null;
  if (trendPoints.length) {
    const first = trendPoints[0]!;
    const last = trendPoints.at(-1)!;
    const span = dayIndex(last.date) - dayIndex(first.date);
    const enough = weighInsAgree && trendPoints.length >= WEIGHT_MIN_ENTRIES && span >= WEIGHT_MIN_SPAN;
    const perWeekKg = enough ? slopePerDay(trendPoints.map((p) => ({ day: dayIndex(p.date), kg: p.kg }))) * 7 : null;
    const avgKg = mean(trendPoints.map((p) => p.kg))!;
    weightTrend = {
      entries: trendPoints.length,
      first: { date: first.date, weight: showWeight(first.kg) },
      last: { date: last.date, weight: showWeight(last.kg) },
      change_per_week: perWeekKg == null ? null : Math.round((imperial ? perWeekKg / KG_PER_LB : perWeekKg) * 100) / 100,
      change_per_week_pct: perWeekKg == null ? null : Math.round((perWeekKg / avgKg) * 1000) / 10,
      unit: weightUnit,
      source: enough
        ? "recorded weigh-ins (straight-line trend)"
        : weighInsAgree
          ? `recorded weigh-ins; a trend needs ${WEIGHT_MIN_ENTRIES}+ over ${WEIGHT_MIN_SPAN}+ days`
          : "recorded weigh-ins; no trend while the last two disagree",
    };
  }

  // ---- water
  const waterByDay = new Map<string, number>();
  for (const w of input.water) if (inRange(w.date, start, today)) waterByDay.set(w.date, (waterByDay.get(w.date) ?? 0) + w.ml);
  const waterDays = [...waterByDay.values()];
  const waterAvg = round(mean(waterDays));
  const hydration = {
    days_with_water_entries: waterDays.length,
    average_ml_on_those_days: waterAvg,
    target_ml: t?.water_ml ?? null,
    percent_of_target: t?.water_ml && waterAvg != null ? Math.round((waterAvg / t.water_ml) * 100) : null,
    source: "water logged by the member; days without water entries are unknown, and food and other drinks also provide water",
  };

  // ---- variety
  const counts = new Map<string, number>();
  for (const it of input.items) if (inRange(it.date, start, today)) counts.set(normFood(it.name), (counts.get(normFood(it.name)) ?? 0) + 1);
  const variety = {
    distinct_foods: counts.size,
    most_logged: [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([food, times]) => ({ food, times })),
  };

  // ---- findings
  const findings: NutritionFinding[] = [];
  if (!enoughFull)
    findings.push({
      code: "insufficient_logging",
      text: "Too few fully logged days to judge intake against targets. Partly logged days show at least what was logged; days without entries are unknown.",
      evidence: `${full.length} fully logged, ${partial.length} partly logged, ${noEntries} without entries in ${days} days (fully logged = entries in ${FULL_DAY_MEALS}+ of breakfast, lunch, dinner, snacks).`,
    });
  // With nothing logged at all, insufficient_logging already says it; gaps matter when some days are logged.
  if (noEntries < days && noEntries * 2 >= days && days >= 4)
    findings.push({ code: "logging_gaps", text: "No food entries on at least half of the days.", evidence: `${noEntries} of ${days} days have no entries.` });
  if (t && intakeFull && enoughFull && t.calories > 0) {
    const ratio = intakeFull.calories! / t.calories;
    if (ratio < 1 - CALORIE_BAND)
      findings.push({ code: "calories_below_target", text: "On fully logged days, calories averaged well under the target (if nothing was left unlogged).", evidence: `${intakeFull.calories} kcal vs ${t.calories} kcal (${targetSource}) over ${full.length} days.` });
    else if (ratio > 1 + CALORIE_BAND)
      findings.push({ code: "calories_above_target", text: "On fully logged days, calories averaged well over the target.", evidence: `${intakeFull.calories} kcal vs ${t.calories} kcal (${targetSource}) over ${full.length} days.` });
  }
  if (t && intakeFull && enoughFull && t.protein_g > 0 && intakeFull.protein_g! < PROTEIN_LOW_FRACTION * t.protein_g)
    findings.push({ code: "protein_below_target", text: "On fully logged days, protein averaged under the target.", evidence: `${intakeFull.protein_g} g vs ${t.protein_g} g (${targetSource}) over ${full.length} days.` });
  if (proteinPerKg && enoughFull && proteinPerKg.value! < LOW_PROTEIN_G_PER_KG)
    findings.push({
      code: "low_protein_per_kg",
      text: `Logged protein is under ${LOW_PROTEIN_G_PER_KG} g per kg of bodyweight on fully logged days.`,
      evidence: `${proteinPerKg.value} g/kg (${intakeFull!.protein_g} g at ${proteinPerKg.bodyweight} ${weightUnit} on ${proteinPerKg.weighed_on}).`,
    });
  if (t?.water_ml && waterDays.length >= MIN_DAYS && waterAvg! < WATER_LOW_FRACTION * t.water_ml)
    findings.push({ code: "water_below_target", text: "On days with water entries, logged water averaged well under the target.", evidence: `${waterAvg} ml vs ${t.water_ml} ml over ${waterDays.length} days.` });
  if (weightTrend?.change_per_week_pct != null) {
    if (weightTrend.change_per_week_pct < -FAST_LOSS_PCT_PER_WEEK)
      findings.push({ code: "fast_weight_loss", text: `Weight is trending down faster than ${FAST_LOSS_PCT_PER_WEEK}% of bodyweight a week.`, evidence: `${weightTrend.change_per_week} ${weightUnit}/week (${weightTrend.change_per_week_pct}%) from ${weightTrend.entries} weigh-ins.` });
    else if (weightTrend.change_per_week_pct > FAST_GAIN_PCT_PER_WEEK)
      findings.push({ code: "fast_weight_gain", text: `Weight is trending up faster than ${FAST_GAIN_PCT_PER_WEEK}% of bodyweight a week.`, evidence: `${weightTrend.change_per_week} ${weightUnit}/week (${weightTrend.change_per_week_pct}%) from ${weightTrend.entries} weigh-ins.` });
  }

  if (weighIns.newestDoubted) {
    const nd = weighIns.newestDoubted;
    // A doubted weigh-in is at least 10% from weigh-ins no more than three weeks away, so if it is right the change
    // is always faster than the safe weekly rates above.
    findings.push({
        code: "newest_weigh_in_doubted",
        text: "The newest weigh-in is left out of the figures because it doesn't fit the ones before it. If it is right, the change is too fast to be safe; ask the member which it is before treating it as a mistake.",
        evidence: `${showWeight(nd.weighIn.kg)} ${weightUnit} on ${nd.weighIn.date} against ${showWeight(nd.lastKept.kg)} ${weightUnit} on ${nd.lastKept.date}: ${nd.changePct}% in ${nd.days} day${nd.days === 1 ? "" : "s"}${nd.days >= 7 ? ` (${nd.perWeekPct}% a week)` : ""}.`,
      });
  }
  for (const o of weighIns.outliers) {
    findings.push({
      code: "possible_weigh_in_error",
      text: "A weigh-in doesn't fit the ones around it and is left out of the weight figures here. It may be mistyped; ask the member to check it.",
      evidence: `${showWeight(o.kg)} ${weightUnit} on ${o.date} against about ${showWeight(o.usualKg)} ${weightUnit} in the weigh-ins around it (${o.diffPct}% away).`,
    });
  }
  if (weighIns.conflict) {
    const c = weighIns.conflict;
    findings.push({
      code: "weigh_ins_disagree",
      text: "The last two weigh-ins can't both be right, and there are too few to tell which is wrong. No protein per kilogram or weight trend is worked out until the member says which is correct.",
      evidence: `${showWeight(c.earlier.kg)} ${weightUnit} on ${c.earlier.date} and ${showWeight(c.later.kg)} ${weightUnit} on ${c.later.date}, ${c.days} days apart.`,
    });
  }

  const missing: string[] = [];
  if (!perDay.length) missing.push("food log (no entries in the window)");
  if (!t) missing.push("nutrition targets (none saved)");
  if (!latest) missing.push("bodyweight (no weigh-ins)");
  else if (!weighInsAgree) missing.push("a bodyweight to rely on (the last two weigh-ins disagree)");
  if (!waterDays.length) missing.push("water (no entries in the window)");

  return {
    window: { start, end: today, days },
    logging: {
      days_with_entries: perDay.length,
      fully_logged_days: full.length,
      partly_logged_days: partial.length,
      days_without_entries: noEntries,
      rule: `Fully logged = entries in at least ${FULL_DAY_MEALS} of breakfast, lunch, dinner and snacks. Days without entries are unknown, not zero. Partly logged totals are a lower bound. Someone who eats fewer meals a day may have complete days counted as partly logged: ask before drawing conclusions.`,
      per_day: perDay,
    },
    intake_on_fully_logged_days: intakeFull,
    partly_logged_days: partialLowerBound,
    versus_targets: versusTargets,
    protein_per_kg: proteinPerKg,
    hydration,
    variety,
    weight_trend: weightTrend,
    weigh_ins_left_out: weighIns.outliers.map((o) => ({ date: o.date, weight: showWeight(o.kg), usual_around_it: showWeight(o.usualKg), unit: weightUnit })),
    findings,
    thresholds: {
      note: "The app's engineering choices, not clinical cut-offs.",
      calorie_band_pct: CALORIE_BAND * 100,
      protein_below_target_pct: PROTEIN_LOW_FRACTION * 100,
      low_protein_g_per_kg: LOW_PROTEIN_G_PER_KG,
      water_below_target_pct: WATER_LOW_FRACTION * 100,
      fast_loss_pct_per_week: FAST_LOSS_PCT_PER_WEEK,
      fast_gain_pct_per_week: FAST_GAIN_PCT_PER_WEEK,
    },
    missing,
    note: "Never treat an unlogged meal or day as not eaten, and never call a shortfall on partly logged days a deficiency. Findings are patterns in what was logged, not a diagnosis.",
  };
}
