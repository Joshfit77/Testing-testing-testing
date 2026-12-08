import { describe, expect, it } from "vitest";
import { fmtWeight, liftTrends, topSet } from "@/lib/coach/context";
import { TOOL_GUIDANCE } from "@/lib/coach/knowledge";
import { analyzeLiftProgress, type AnalysisSession } from "@/lib/coach/lift-analysis";
import { runCalculation, type CalcProfile, type ToolInput } from "@/lib/coach/tools";
import { analyzeTraining, describeReviewForCoach, type ReviewInput } from "@/lib/domain/adaptive-training";
import { regionStats, type MapSession } from "@/lib/domain/body-map";
import { addDays } from "@/lib/domain/dates";
import { estimateOneRepMax } from "@/lib/domain/strength";
import type { UnitSystem } from "@/lib/domain/types";
import { displayWeight, formatWeight, toKg } from "@/lib/domain/units";

/**
 * One number, one reading (Phase 5, after the live pilot). In the pilot the coach gave a member's bench estimate as
 * 257.2 lb in one answer and 257.3 lb in another. Both came from the app's own figures: the training review rounded
 * the estimate to a tenth of a kilogram before converting it to pounds, and every other screen and tool converted
 * first. These tests hold every place that shows a load or an estimated one-rep max to the same figure, for loads as
 * members enter them in either unit.
 */

const TODAY = "2026-12-07";
const bench = { slug: "bench-press", name: "Bench Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], category: "strength", equipment: ["barbell"] };

/** Loads as members enter them: every 2.5 kg, and every 5 lb with the common 2.5 lb steps, stored as the app stores them. */
const LOADS: { units: UnitSystem; kg: number }[] = [
  ...Array.from({ length: 113 }, (_, i) => ({ units: "metric" as const, kg: toKg(20 + i * 2.5, "metric") })),
  ...Array.from({ length: 112 }, (_, i) => ({ units: "imperial" as const, kg: toKg(45 + i * 5, "imperial") })),
  ...[47.5, 132.5, 187.5, 222.5, 227.5, 317.5].map((lb) => ({ units: "imperial" as const, kg: toKg(lb, "imperial") })),
  // A member who logged in kilograms and now reads pounds, as in the pilot (100 kg is 220.5 lb).
  ...[60, 80, 100, 102.5, 120, 142.5, 180].map((kg) => ({ units: "imperial" as const, kg })),
];
const REPS = [1, 2, 3, 5, 6, 8, 10, 12];

function review(kg: number, reps: number, units: UnitSystem) {
  const set = { weightKg: kg, reps, rpe: 8 };
  const input: ReviewInput = {
    today: TODAY,
    units,
    goal: "build_strength",
    goalChangedAfterProgramStart: false,
    // Two sessions (a trend needs two); the earlier one lighter, so the best and the latest are this set.
    workouts: [
      { date: addDays(TODAY, -9), exercises: [{ ...bench, sets: [{ weightKg: toKg(kg * 0.9, "metric"), reps, rpe: 7 }] }] },
      { date: addDays(TODAY, -2), exercises: [{ ...bench, sets: [set, set, set] }] },
    ],
    program: null,
    checkins: [],
    targets: {},
    decided: new Set(),
  };
  return describeReviewForCoach(analyzeTraining(input), units).lifts.find((l) => l.slug === "bench-press")!;
}

function liftAnalysis(kg: number, reps: number, units: UnitSystem) {
  const session = (daysAgo: number, rpe: number): AnalysisSession => ({ date: addDays(TODAY, -daysAgo), sets: [1, 2, 3].map(() => ({ reps, weightKg: kg, rpe })) });
  // The same load in the four weeks before and in the last four, so the same-load comparison is given.
  return analyzeLiftProgress({ exercise: { slug: "bench-press", name: "Bench Press" }, today: TODAY, weeks: 12, units, sessions: [session(50, 7), session(43, 7), session(36, 7), session(20, 8), session(13, 8.5), session(6, 9)], program: null, sleep: [], checkins: [] });
}

describe("an estimated one-rep max reads the same wherever it is shown", () => {
  it("the training review, the lift analysis and the coach's snapshot give the figure the lift's own screen gives", () => {
    const differing: string[] = [];
    for (const { units, kg } of LOADS) {
      for (const reps of REPS) {
        const e1rm = estimateOneRepMax(kg, reps)!;
        // What Exercise history and Progress show: the stored estimate, converted, rounded once.
        const screen = formatWeight(e1rm, units);
        const inReview = review(kg, reps, units);
        const analysis = liftAnalysis(kg, reps, units);
        const unit = units === "imperial" ? "lb" : "kg";
        const got = {
          review_best: inReview.e1rm_best,
          review_last: inReview.e1rm_last,
          analysis_best: `${analysis.records.best_e1rm} ${unit}`,
          snapshot: fmtWeight(topSet([{ weightKg: kg, reps, seconds: null, rpe: null }])!.e1rmKg!, units),
        };
        for (const [where, value] of Object.entries(got)) if (value !== screen) differing.push(`${kg} kg × ${reps} (${units}): ${where} ${value}, screen ${screen}`);
      }
    }
    expect(differing).toEqual([]);
  });

  it("the pilot's case: 100 kg × 5 is 257.2 lb everywhere", () => {
    expect(formatWeight(estimateOneRepMax(100, 5), "imperial")).toBe("257.2 lb");
    expect(review(100, 5, "imperial").e1rm_best).toBe("257.2 lb");
    expect(liftAnalysis(100, 5, "imperial").records.best_e1rm).toBe(257.2);
    // The plateau finding quotes the same figure.
    const stalled = analyzeTraining({
      today: TODAY,
      units: "imperial",
      goal: "build_strength",
      goalChangedAfterProgramStart: false,
      workouts: [35, 28, 21, 14, 7, 1].map((d) => ({ date: addDays(TODAY, -d), exercises: [{ ...bench, sets: [{ weightKg: 100, reps: d === 35 ? 5 : 4, rpe: 9 }] }] })),
      program: null,
      checkins: [],
      targets: {},
      decided: new Set(),
    });
    const plateau = stalled.recommendations.find((r) => r.kind === "plateau");
    expect(plateau?.why[0]).toContain("best 257.2 lb");
  });
});

describe("a load reads as the member logged it", () => {
  it("the same-load comparison names the load in the member's unit, not half a kilogram converted", () => {
    const differing: string[] = [];
    for (const { units, kg } of LOADS) {
      const same = liftAnalysis(kg, 5, units).rpe.same_load;
      const logged = displayWeight(kg, units);
      if (!same || same.load !== logged) differing.push(`${kg} kg (${units}): same-load ${same?.load}, logged ${logged}`);
    }
    expect(differing).toEqual([]);
  });

  it("225 lb is 225 lb, and loads within half a unit are still the same load", () => {
    const a = liftAnalysis(toKg(225, "imperial"), 5, "imperial");
    expect(a.rpe.same_load).toMatchObject({ load: 225, reps: 5 });
    expect(a.findings.find((f) => f.id === "rpe_rising_at_same_load")!.evidence).toMatch(/^At 225 lb × 5: /);
    // A bar weighed slightly differently on two days is one load, in either unit.
    const mixed = (units: UnitSystem, x: number, y: number) =>
      analyzeLiftProgress({
        exercise: { slug: "bench-press", name: "Bench Press" },
        today: TODAY,
        weeks: 12,
        units,
        sessions: [50, 43, 36, 20, 13, 6].map((d) => ({ date: addDays(TODAY, -d), sets: [{ reps: 5, weightKg: d > 28 ? x : y, rpe: d > 28 ? 7 : 9 }] })),
        program: null,
        sleep: [],
        checkins: [],
      }).rpe.same_load;
    expect(mixed("metric", 100.2, 100)).toMatchObject({ load: 100, prior_sets: 3, recent_sets: 3 });
    expect(mixed("imperial", toKg(225.2, "imperial"), toKg(225, "imperial"))).toMatchObject({ load: 225, prior_sets: 3, recent_sets: 3 });
    // Half a kilogram apart is the same load in kilograms and a different one in pounds (1.1 lb).
    expect(mixed("imperial", 100, 100.5)).toBeNull();
  });
});

describe("the calculator gives the estimate the app shows for the same set", () => {
  const calcBase: ToolInput<"calculate"> = { operation: "e1rm", weight: null, reps: null, percent: null, unit: null, bar_weight: null, weekly_change_kg: null, activity: null };
  const member = (units: UnitSystem): CalcProfile => ({ units, sex: "male", age: 34, heightCm: 178, weightKg: 83, goal: "build_strength", diet: "balanced", activity: "light", weeklyChangeKg: 0 });
  const calcE1rm = (weight: number, reps: number, units: UnitSystem) => runCalculation({ ...calcBase, weight, reps }, member(units)) as { unit: string; e1rm?: number; rounded_loadable?: number };
  /** What the lift's own screen shows for a set entered at this load in the member's unit: stored in kilograms, estimated, converted and rounded once. */
  const screen = (entered: number, reps: number, units: UnitSystem) => displayWeight(estimateOneRepMax(toKg(entered, units), reps)!, units);

  it("a set logged in pounds: every load from 45 to 600 lb in 2.5 lb steps, at 2 to 12 reps", () => {
    const differing: string[] = [];
    let cases = 0;
    for (let lb = 45; lb <= 600; lb += 2.5) {
      for (let reps = 2; reps <= 12; reps++) {
        cases++;
        const got = calcE1rm(lb, reps, "imperial");
        if (got.unit !== "lb" || got.e1rm !== screen(lb, reps, "imperial")) differing.push(`${lb} lb × ${reps}: calculator ${got.e1rm} ${got.unit}, the app ${screen(lb, reps, "imperial")} lb`);
      }
    }
    expect(cases).toBe(2453);
    expect(differing).toEqual([]);
  });

  it("a set logged in kilograms: every load from 20 to 300 kg in 2.5 kg steps, at 2 to 12 reps", () => {
    const differing: string[] = [];
    for (let kg = 20; kg <= 300; kg += 2.5) {
      for (let reps = 2; reps <= 12; reps++) {
        const got = calcE1rm(kg, reps, "metric");
        if (got.unit !== "kg" || got.e1rm !== screen(kg, reps, "metric")) differing.push(`${kg} kg × ${reps}: calculator ${got.e1rm} ${got.unit}, the app ${screen(kg, reps, "metric")} kg`);
      }
    }
    expect(differing).toEqual([]);
  });

  it("52.5 lb × 3 is 57.7 lb, as the app shows it, and the nearest loadable weight is the nearest to that figure", () => {
    // By hand: 52.5 lb is stored as 23.81 kg; × (1 + 3/30) = 26.19 kg; ÷ 0.45359237 = 57.74 lb. In pounds alone it is 57.75.
    expect(formatWeight(estimateOneRepMax(toKg(52.5, "imperial"), 3), "imperial")).toBe("57.7 lb");
    expect(calcE1rm(52.5, 3, "imperial")).toMatchObject({ unit: "lb", e1rm: 57.7, rounded_loadable: 60 });
    expect(calcE1rm(100, 5, "metric")).toMatchObject({ unit: "kg", e1rm: 116.7, rounded_loadable: 117.5 });
    expect(calcE1rm(225, 5, "imperial")).toMatchObject({ unit: "lb", e1rm: 262.5, rounded_loadable: 265 });
  });

  it("the coach quotes the estimate of a logged set and keeps the calculator for sets that are not in the log", () => {
    // The pilot's set: logged as 100 kg × 5, read by a pound member as 220.5 lb × 5 with an estimate of 257.2 lb. The
    // pounds shown have already lost the digits that decide the last place (220.5 lb entered in pounds is stored as
    // 100.02 kg, and its estimate shows as 257.3 lb), so no calculator can give 257.2 lb back from "220.5 lb × 5".
    expect(displayWeight(100, "imperial")).toBe(220.5);
    expect(formatWeight(estimateOneRepMax(100, 5), "imperial")).toBe("257.2 lb");
    expect(calcE1rm(220.5, 5, "imperial").e1rm).toBe(screen(220.5, 5, "imperial"));
    expect(screen(220.5, 5, "imperial")).toBe(257.3);
    // So the instruction is to quote, not to recalculate.
    expect(TOOL_GUIDANCE).toContain("The e1RM of a set they logged is already in the context and the tool results: quote that figure, don't recalculate it.");
    expect(TOOL_GUIDANCE).toMatch(/Use calculate for arithmetic you show the athlete \([^)]*the e1RM of a set that isn't in their log[^)]*\)/);
    expect(TOOL_GUIDANCE).not.toMatch(/Use calculate for arithmetic you show the athlete \(e1RM,/);
  });
});

describe("the muscle map shows the estimate the lift's own screen shows", () => {
  const benchSets = (kg: number, reps: number) => ({ slug: "bench-press", name: "Bench Press", primary: ["chest", "triceps"], secondary: ["shoulders"], category: "strength", sets: [{ weightKg: kg, reps, durationSeconds: null, completed: true, isWarmup: false }] });
  /** The same set in the last 28 days and in the 28 days before, as the muscle map compares them. */
  const chest = (kg: number, reps: number) => {
    const sessions: MapSession[] = [
      { id: "recent", date: addDays(TODAY, -3), exercises: [benchSets(kg, reps)] },
      { id: "before", date: addDays(TODAY, -40), exercises: [benchSets(kg, reps)] },
    ];
    return regionStats("chest", { sessions, records: [], today: TODAY });
  };

  it("100 kg × 5 read in pounds is 257.2 lb in both 28-day periods and on the monthly chart", () => {
    const stats = chest(100, 5);
    // The muscle map shows these with formatWeight and displayWeight (src/components/progress/muscle-map.tsx).
    expect(formatWeight(stats.last28.bestE1rmKg, "imperial")).toBe("257.2 lb");
    expect(formatWeight(stats.previous28.bestE1rmKg, "imperial")).toBe("257.2 lb");
    expect(stats.strength!.points.map((p) => displayWeight(p.e1rmKg, "imperial"))).toEqual([257.2, 257.2]);
  });

  it("for loads as members enter them in either unit", () => {
    const differing: string[] = [];
    for (const { units, kg } of LOADS) {
      for (const reps of REPS) {
        const onScreen = formatWeight(estimateOneRepMax(kg, reps), units);
        const stats = chest(kg, reps);
        const got = { last_28_days: formatWeight(stats.last28.bestE1rmKg, units), monthly_point: `${displayWeight(stats.strength!.points.at(-1)!.e1rmKg, units)} ${units === "imperial" ? "lb" : "kg"}` };
        for (const [where, value] of Object.entries(got)) if (value !== onScreen) differing.push(`${kg} kg × ${reps} (${units}): ${where} ${value}, screen ${onScreen}`);
      }
    }
    expect(differing).toEqual([]);
  });
});

describe("a change between two sessions is one percentage wherever it is shown", () => {
  /** Two sessions at one load, then two at the next: one session in each of the last four weeks. */
  const fourWeeks = (firstKg: number, lastKg: number, reps: number) => [22, 15, 8, 1].map((d, i) => ({ date: addDays(TODAY, -d), kg: i < 2 ? firstKg : lastKg, reps }));
  function everywhere(firstKg: number, lastKg: number, reps: number, units: UnitSystem) {
    const sessions = fourWeeks(firstKg, lastKg, reps);
    const context = liftTrends(sessions.map((s) => ({ date: s.date, name: "Push", volumeKg: 0, exercises: [{ slug: "bench-press", name: "Bench Press", skipped: false, skipReason: null, sets: [{ weightKg: s.kg, reps: s.reps, seconds: null, rpe: 8 }] }] })))[0]!.changePct;
    const reviewed = describeReviewForCoach(
      analyzeTraining({ today: TODAY, units, goal: "build_strength", goalChangedAfterProgramStart: false, workouts: sessions.map((s) => ({ date: s.date, exercises: [{ ...bench, sets: [{ weightKg: s.kg, reps: s.reps, rpe: 8 }] }] })), program: null, checkins: [], targets: {}, decided: new Set() }),
      units,
    ).lifts.find((l) => l.slug === "bench-press")!.change_pct;
    const analysis = analyzeLiftProgress({ exercise: { slug: "bench-press", name: "Bench Press" }, today: TODAY, weeks: 4, units, sessions: sessions.map((s) => ({ date: s.date, sets: [{ weightKg: s.kg, reps: s.reps, rpe: 8 }] })), program: null, sleep: [], checkins: [] });
    return { context, review: reviewed, analysis_window: analysis.e1rm!.window_change_pct, analysis_long_term: analysis.long_term.change_pct };
  }

  it("the review's case: 40 kg × 3 twice, then 42.5 kg × 3 twice, is +6.3% in the context, the review and the lift analysis", () => {
    // By hand: 40 × 1.1 = 44 and 42.5 × 1.1 = 46.75; 2.75 ÷ 44 = 6.25%, which is 6.3% to one place. From the figures
    // as shown (44 and 46.8) it would be 6.4%.
    expect(everywhere(40, 42.5, 3, "metric")).toMatchObject({ context: 6.3, review: 6.3, analysis_window: 6.3 });
    expect(everywhere(40, 42.5, 8, "metric")).toMatchObject({ context: 6.2, review: 6.2, analysis_window: 6.2 });
  });

  it("600 cases: a 2.5 kg or 5 lb step from each of 100 loads, at 3, 5 and 8 reps, in both units", () => {
    const differing: string[] = [];
    let cases = 0;
    for (const units of ["metric", "imperial"] as const) {
      for (const reps of [3, 5, 8]) {
        for (let i = 0; i < 100; i++) {
          cases++;
          const [first, last] = units === "metric" ? [toKg(20 + i * 2.5, units), toKg(22.5 + i * 2.5, units)] : [toKg(45 + i * 5, units), toKg(50 + i * 5, units)];
          const got = everywhere(first!, last!, reps, units);
          if (got.review !== got.context || got.analysis_window !== got.context) differing.push(`${first} → ${last} kg × ${reps} (${units}): context ${got.context}, review ${got.review}, analysis ${got.analysis_window}`);
        }
      }
    }
    expect(cases).toBe(600);
    expect(differing).toEqual([]);
  });

  it("the longer view's change is worked out from the estimates themselves, not from the rounded figures it shows", () => {
    // Two sessions in each 13-week block: 40 kg × 3 in the older one, 42.5 kg × 3 in the newer.
    const a = analyzeLiftProgress({
      exercise: { slug: "bench-press", name: "Bench Press" },
      today: TODAY,
      weeks: 12,
      units: "metric",
      sessions: [120, 113, 8, 1].map((d) => ({ date: addDays(TODAY, -d), sets: [{ weightKg: d > 90 ? 40 : 42.5, reps: 3, rpe: 8 }] })),
      program: null,
      sleep: [],
      checkins: [],
    });
    expect(a.long_term.blocks.map((b) => b.best_e1rm)).toEqual([44, 46.8]);
    expect(a.long_term.change_pct).toBe(6.3);
  });
});

describe("the same-load comparison is named by the load last logged in it", () => {
  /** Three sessions in the four weeks before and three in the last four, one set each, oldest first. */
  const sameLoad = (units: UnitSystem, prior: number[], recent: number[]) =>
    analyzeLiftProgress({
      exercise: { slug: "bench-press", name: "Bench Press" },
      today: TODAY,
      weeks: 12,
      units,
      sessions: [50, 43, 36, 20, 13, 6].map((d, i) => ({ date: addDays(TODAY, -d), sets: [{ reps: 5, weightKg: toKg(i < 3 ? prior[i]! : recent[i - 3]!, units), rpe: i < 3 ? 7 : 9 }] })),
      program: null,
      sleep: [],
      checkins: [],
    });

  it("one odd entry at the start of the recent weeks does not name the group: five of six sets were 100 kg", () => {
    const a = sameLoad("metric", [100, 100, 100], [100.2, 100, 100]);
    expect(a.rpe.same_load).toMatchObject({ load: 100, reps: 5, prior_sets: 3, recent_sets: 3 });
    expect(a.findings.find((f) => f.id === "rpe_rising_at_same_load")!.evidence).toMatch(/^At 100 kg × 5: /);
  });

  it("the same in pounds: 225 lb, not 225.2 lb", () => {
    const a = sameLoad("imperial", [225, 225, 225], [225.2, 225, 225]);
    expect(a.rpe.same_load).toMatchObject({ load: 225, reps: 5, prior_sets: 3, recent_sets: 3 });
    expect(a.findings.find((f) => f.id === "rpe_rising_at_same_load")!.evidence).toMatch(/^At 225 lb × 5: /);
  });

  it("the load named is the latest one, wherever the odd entry sits", () => {
    expect(sameLoad("metric", [100.2, 100, 100], [100, 100, 100]).rpe.same_load).toMatchObject({ load: 100 });
    expect(sameLoad("metric", [100, 100, 100], [100, 100.2, 100]).rpe.same_load).toMatchObject({ load: 100 });
    // When the latest set is the odd one, that is what the member last logged, and it is what is named.
    expect(sameLoad("metric", [100, 100, 100], [100, 100, 100.2]).rpe.same_load).toMatchObject({ load: 100.2 });
  });
});
