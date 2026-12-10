import { describe, expect, it } from "vitest";
import {
  analyzeTraining,
  applyModification,
  consistencyText,
  describeReviewForCoach,
  friendlyDay,
  loadIncrementKg,
  repTarget,
  roundLoadKg,
  trainingModifySchema,
  type ReviewInput,
  type ReviewProgram,
  type ReviewWorkout,
} from "@/lib/domain/adaptive-training";
import { countsTowardVolume, primaryRegions, regionShares, VOLUME_CATEGORIES } from "@/lib/domain/body-regions";
import { EXERCISES } from "@/data/exercises";
import { addDays } from "@/lib/domain/dates";
import { KG_PER_LB } from "@/lib/domain/units";

const TODAY = "2026-10-22"; // a Thursday
const bench = { slug: "bench-press", name: "Bench Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "front delts"], category: "strength", equipment: ["barbell"] };
const squat = { slug: "back-squat", name: "Back Squat", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["hamstrings"], category: "strength", equipment: ["barbell"] };

const sets = (n: number, weightKg: number, reps: number, rpe: number | null = null) => Array.from({ length: n }, () => ({ weightKg, reps, rpe }));
const wo = (daysAgo: number, exercises: ReviewWorkout["exercises"]): ReviewWorkout => ({ date: addDays(TODAY, -daysAgo), exercises });

function program(over: Partial<ReviewProgram> = {}): ReviewProgram {
  return {
    programId: "11111111-1111-4111-8111-111111111111",
    name: "Strength Builder",
    editable: true,
    goals: ["build_strength"],
    currentWeek: 6,
    currentDay: 2,
    durationWeeks: 8,
    daysPerWeek: 3,
    startedOn: addDays(TODAY, -40),
    weeks: Array.from({ length: 8 }, (_, i) => ({ weekNumber: i + 1, isDeload: false })),
    upcoming: {
      weekNumber: 7,
      exercises: [
        { id: "pe-1", slug: "bench-press", name: "Bench Press", sets: 3, reps: "5", rpe: 8, primaryMuscles: ["chest"] },
        { id: "pe-2", slug: "back-squat", name: "Back Squat", sets: 3, reps: "5", rpe: 8, primaryMuscles: ["quadriceps", "glutes"] },
      ],
    },
    ...over,
  };
}

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return { today: TODAY, units: "metric", goal: "build_strength", goalChangedAfterProgramStart: false, workouts: [], program: program(), checkins: [], targets: {}, decided: new Set(), ...over };
}

describe("helpers", () => {
  it("reads rep targets and load steps", () => {
    expect(repTarget("5")).toBe(5);
    expect(repTarget("8-12")).toBe(12);
    expect(repTarget("AMRAP")).toBeNull();
    expect(repTarget(null)).toBeNull();
    expect(loadIncrementKg(primaryRegions(squat.primaryMuscles), ["barbell"], "metric")).toBe(5);
    expect(loadIncrementKg(primaryRegions(bench.primaryMuscles), ["barbell"], "metric")).toBe(2.5);
    expect(loadIncrementKg(["chest"], ["dumbbell"], "metric")).toBe(2);
    expect(roundLoadKg(101.2, "metric")).toBe(100);
    expect(Math.round((roundLoadKg(102.5, "imperial") / 0.45359237) * 10) / 10).toBe(225);
  });

  it("counts a set fully for primary muscles and half for supporting ones", () => {
    const shares = regionShares(bench.primaryMuscles, bench.secondaryMuscles);
    expect(Object.fromEntries(shares)).toEqual({ chest: 1, triceps: 0.5, shoulders: 0.5 });
    expect(Object.fromEntries(regionShares(["chest"], ["chest"]))).toEqual({ chest: 1 });
  });
});

describe("training review", () => {
  it("says what it can't see and suggests nothing without enough data", () => {
    // A program started 10 days ago, one workout logged.
    const r = analyzeTraining(input({ program: program({ startedOn: addDays(TODAY, -10), currentWeek: 2 }), workouts: [wo(2, [{ ...bench, sets: sets(3, 80, 5) }])] }));
    expect(r.recommendations).toEqual([]);
    expect(r.dataGaps.join(" ")).toMatch(/Only 1 logged workout/);
    expect(r.dataGaps.join(" ")).toMatch(/No recovery check-ins/);
  });

  it("says plainly when no workouts are logged, and gives the coach no per-muscle judgement then (Phase 5, QC-3)", () => {
    const none = analyzeTraining(input({ program: null }));
    expect(none.dataGaps).toContain("No workouts logged in the last 8 weeks, so there is no recent training to review.");
    expect(none.dataGaps.join(" ")).not.toMatch(/Only 0/);
    expect(none.recommendations).toEqual([]);
    // The member's screen still has every region at 0 sets; the coach gets none, so it can't call unseen training "below".
    expect(none.volume.length).toBeGreaterThan(0);
    expect(none.volume.every((v) => v.setsPerWeek === 0)).toBe(true);
    const coach = describeReviewForCoach(none, "metric");
    expect(coach.weekly_sets_by_region).toEqual([]);
    expect(coach.data_gaps).toContain("No workouts logged in the last 8 weeks, so there is no recent training to review.");

    // One logged workout: the regions come back, the trained one counted, and the gap is the "only 1" one.
    const oneReview = analyzeTraining(input({ program: null, workouts: [wo(2, [{ ...bench, sets: sets(3, 80, 5) }])] }));
    const one = describeReviewForCoach(oneReview, "metric");
    expect(one.weekly_sets_by_region.find((v) => v.region === "Chest")).toMatchObject({ sets_per_week: 3, usual_range: [10, 20], status: "below" });
    expect(one.weekly_sets_by_region.length).toBe(none.volume.filter((v) => v.range).length);
    expect(oneReview.dataGaps.join(" ")).toMatch(/Only 1 logged workout in the last 8 weeks/);
    expect(oneReview.dataGaps.join(" ")).not.toMatch(/No workouts logged/);
  });

  it("suggests the next load when the last two sessions hit every prescribed rep at or under the target RPE", () => {
    const presc = { reps: "5", rpe: 8 };
    const r = analyzeTraining(
      input({
        workouts: [wo(9, [{ ...bench, sets: sets(3, 100, 5, 7.5), prescribed: presc }]), wo(2, [{ ...bench, sets: sets(3, 100, 5, 8), prescribed: presc }])],
      }),
    );
    const rec = r.recommendations.find((x) => x.kind === "progress_load")!;
    expect(rec.change).toEqual({ kind: "exercise_target", exerciseSlug: "bench-press", exerciseName: "Bench Press", weightKg: 102.5, reps: 5 });
    expect(rec.why[0]).toContain("every set at 100 kg reached 5+ reps at RPE 8 or less");

    // A missed rep, an RPE above target, or an existing equal target: no suggestion.
    const missed = analyzeTraining(input({ workouts: [wo(9, [{ ...bench, sets: sets(3, 100, 5), prescribed: presc }]), wo(2, [{ ...bench, sets: [...sets(2, 100, 5), { weightKg: 100, reps: 4, rpe: null }], prescribed: presc }])] }));
    expect(missed.recommendations.filter((x) => x.kind === "progress_load")).toEqual([]);
    const hard = analyzeTraining(input({ workouts: [wo(9, [{ ...bench, sets: sets(3, 100, 5, 9), prescribed: presc }]), wo(2, [{ ...bench, sets: sets(3, 100, 5, 9.5), prescribed: presc }])] }));
    expect(hard.recommendations.filter((x) => x.kind === "progress_load")).toEqual([]);
    const already = analyzeTraining(
      input({ targets: { "bench-press": { weightKg: 102.5, reps: 5 } }, workouts: [wo(9, [{ ...bench, sets: sets(3, 100, 5), prescribed: presc }]), wo(2, [{ ...bench, sets: sets(3, 100, 5), prescribed: presc }])] }),
    );
    expect(already.recommendations.filter((x) => x.kind === "progress_load")).toEqual([]);
  });

  it("steps a heavy dumbbell lift by a dumbbell's step, not a barbell's (Phase 5, QC-3)", () => {
    const rdl = { slug: "romanian-deadlift", name: "Romanian Deadlift", primaryMuscles: ["hamstrings", "glutes"], secondaryMuscles: ["lower back"], category: "strength", equipment: ["barbell", "dumbbell"] };
    const presc = { reps: "8", rpe: 8 };
    const two = (kg: number) => [wo(9, [{ ...rdl, sets: sets(3, kg, 8, 7), prescribed: presc }]), wo(2, [{ ...rdl, sets: sets(3, kg, 8, 7.5), prescribed: presc }])];
    const next = (r: ReturnType<typeof analyzeTraining>) => r.recommendations.find((x) => x.kind === "progress_load")?.change;
    // 40 kg a hand + 2 kg = 42 kg → 42.5 kg on the 2.5 kg grid. A barbell's lower-body step made it 45 kg.
    expect(next(analyzeTraining(input({ workouts: two(40) })))).toMatchObject({ exerciseSlug: "romanian-deadlift", weightKg: 42.5, reps: 8 });
    // 80 lb + 5 lb = 85 lb. A barbell's lower-body step made it 90 lb.
    expect((next(analyzeTraining(input({ units: "imperial", workouts: two(80 * KG_PER_LB) }))) as { weightKg: number }).weightKg).toBeCloseTo(85 * KG_PER_LB, 2);
    // A barbell-only lower-body lift keeps its 5 kg step.
    expect(next(analyzeTraining(input({ workouts: two(100).map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, slug: "back-squat", name: "Back Squat", equipment: ["barbell"] })) })) })))).toMatchObject({ weightKg: 105 });
  });

  it("flags a stall and suggests a reset to about 90%", () => {
    const workouts = [30, 23, 16, 9, 2].map((d, i) => wo(d, [{ ...squat, sets: sets(3, i === 1 ? 140 : 137.5, 5), prescribed: { reps: "5", rpe: 8 } }]));
    const r = analyzeTraining(input({ workouts }));
    expect(r.lifts.find((l) => l.slug === "back-squat")).toMatchObject({ plateau: true, sessionsSinceBest: 3 });
    const rec = r.recommendations.find((x) => x.kind === "plateau")!;
    expect(rec.change).toMatchObject({ kind: "exercise_target", exerciseSlug: "back-squat", weightKg: 125, reps: 5 });
    expect(rec.why[0]).toMatch(/No new best estimated 1-rep max in the last 3 sessions/);
  });

  it("suggests a recovery week only with evidence, and only for an editable program", () => {
    const presc = { reps: "5", rpe: 7 };
    const workouts = [26, 23, 21, 19, 16, 14, 12, 9, 7, 5, 2].map((d) => wo(d, [{ ...bench, sets: sets(3, 100, 5, 8.5), prescribed: presc }]));
    const lowCheckins = [6, 4, 2, 1].map((d) => ({ date: addDays(TODAY, -d), readiness: 40 }));
    const r = analyzeTraining(input({ workouts, checkins: lowCheckins }));
    const rec = r.recommendations.find((x) => x.kind === "deload")!;
    expect(rec.change).toEqual({ kind: "deload_week", programId: program().programId, weekNumber: 7, setsFactor: 0.6, rpeCap: 7 });
    expect(rec.why.join(" ")).toMatch(/Average readiness 40\/100/);
    expect(rec.why.join(" ")).toMatch(/logged RPE is 1.5 above/);
    expect(rec.confidence).toBe("high");

    // Recent deload: nothing. Library program: advice without a change.
    const recent = analyzeTraining(input({ workouts, checkins: lowCheckins, program: program({ weeks: program().weeks.map((w) => ({ ...w, isDeload: w.weekNumber === 4 })) }) }));
    expect(recent.recommendations.filter((x) => x.kind === "deload")).toEqual([]);
    const library = analyzeTraining(input({ workouts, checkins: lowCheckins, program: program({ editable: false }) })).recommendations.find((x) => x.kind === "deload")!;
    expect(library.change).toBeNull();
    expect(library.blocked).toMatch(/library program/);

    // No signals and only 5 weeks in: no recovery week yet.
    const fine = analyzeTraining(input({ workouts: workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, sets: sets(3, 100, 5, 7) })) })) }));
    expect(fine.recommendations.filter((x) => x.kind === "deload")).toEqual([]);
  });

  it("suggests one more set when a trained region is well under the usual range and recovery is fine", () => {
    // Bench once a week, 3 sets: chest ~3 sets/week (range 10–20).
    const workouts = [20, 18, 13, 11, 6, 4].map((d, i) => wo(d, i % 2 ? [{ ...squat, sets: sets(3, 120, 5) }] : [{ ...bench, sets: sets(3, 80, 8) }]));
    const r = analyzeTraining(input({ goal: "build_muscle", workouts }));
    const chest = r.volume.find((v) => v.region === "chest")!;
    expect(chest.status).toBe("below");
    const rec = r.recommendations.find((x) => x.kind === "volume" && x.change?.kind === "volume_change" && x.change.exerciseSlug === "bench-press")!;
    expect(rec.change).toMatchObject({ kind: "volume_change", deltaSets: 1, fromWeek: 7 });
  });

  it("suggests fewer days when many planned sessions are missed, via the schedule preview", () => {
    const workouts = [20, 9].map((d) => wo(d, [{ ...bench, sets: sets(3, 80, 8) }]));
    const r = analyzeTraining(input({ workouts, program: program({ daysPerWeek: 4 }) }));
    const rec = r.recommendations.find((x) => x.kind === "frequency")!;
    expect(rec.change).toBeNull();
    expect(rec.link?.href).toBe("/profile/preferences?days=3#schedule");
    expect(rec.why[0]).toMatch(/2 of about 16 planned sessions/);
  });

  it("notes a changed goal, a low check-in today, and hides recommendations already decided", () => {
    const recent = program({ startedOn: addDays(TODAY, -10) });
    const r = analyzeTraining(input({ program: recent, goal: "build_muscle", goalChangedAfterProgramStart: true, checkins: [{ date: TODAY, readiness: 30 }] }));
    expect(r.recommendations.map((x) => x.kind)).toEqual(["low_readiness", "goal_change"]);
    const decided = analyzeTraining(input({ program: recent, goal: "build_muscle", goalChangedAfterProgramStart: true, checkins: [{ date: TODAY, readiness: 30 }], decided: new Set([`readiness:${TODAY}`]) }));
    expect(decided.turnedDown).toEqual([]);
    const rejected = analyzeTraining(input({ program: recent, goal: "build_muscle", goalChangedAfterProgramStart: true, checkins: [{ date: TODAY, readiness: 30 }], decided: new Set([`readiness:${TODAY}`]), rejected: new Set([`readiness:${TODAY}`]) }));
    expect(rejected.recommendations.map((r) => r.key)).not.toContain(`readiness:${TODAY}`);
    expect(rejected.turnedDown.map((r) => r.key)).toEqual([`readiness:${TODAY}`]);
    expect(decided.recommendations.map((x) => x.kind)).toEqual(["goal_change"]);
  });

  it("applies the member's adjustments within limits", () => {
    const target = { kind: "exercise_target" as const, exerciseSlug: "bench-press", exerciseName: "Bench Press", weightKg: 102.5, reps: 5 };
    expect(applyModification(target, { weight: 225, reps: 3 }, "imperial")).toMatchObject({ weightKg: 102.06, reps: 3 });
    const deload = { kind: "deload_week" as const, programId: "p", weekNumber: 7, setsFactor: 0.6, rpeCap: 7 };
    expect(applyModification(deload, { setsPercent: 50, rpeCap: 6 }, "metric")).toMatchObject({ setsFactor: 0.5, rpeCap: 6 });
    expect(trainingModifySchema.safeParse({ setsPercent: 20 }).success).toBe(false);
    expect(trainingModifySchema.safeParse({ deltaSets: 0 }).success).toBe(false);
    expect(trainingModifySchema.safeParse({ deltaSets: 3 }).success).toBe(false);
    expect(trainingModifySchema.safeParse({ hack: true }).success).toBe(false);
  });
});

describe("logged sleep in the review", () => {
  it("adds an advice-only suggestion after a short week of sleep, and a data gap when none is logged", () => {
    const nights = [0, 1, 2, 3].map((d) => ({ date: addDays(TODAY, -d), asleepMinutes: 390 }));
    const r = analyzeTraining(input({ sleep: { goalMinutes: 480, nights } }));
    const rec = r.recommendations.find((x) => x.kind === "short_sleep")!;
    expect(rec.change).toBeNull();
    expect(rec.why[0]).toBe("Average 6h 30m asleep over 4 logged nights against a 8h goal.");
    expect(rec.link?.href).toBe("/progress/sleep");
    expect(r.recovery.sleep).toEqual({ nights7: 4, avgAsleep7: 390, goalMinutes: 480 });
    expect(r.dataGaps.join(" ")).not.toMatch(/No sleep logged/);

    // Sleep logging on, no night logged. (Left out, the input now means sleep logging is off: see the next test.)
    const none = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: [] } }));
    expect(none.recommendations.some((x) => x.kind === "short_sleep")).toBe(false);
    expect(none.recovery.sleep).toBeNull();
    expect(none.dataGaps.join(" ")).toMatch(/No sleep logged/);

    // Enough sleep: nothing to say.
    const fine = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: nights.map((n) => ({ ...n, asleepMinutes: 470 })) } }));
    expect(fine.recommendations.some((x) => x.kind === "short_sleep")).toBe(false);
  });

  it("tells sleep logging switched off apart from no sleep logged (Phase 5, QC-3)", () => {
    // Off: sleep entries made before consent was withdrawn stay, so saying none was logged could be false.
    for (const off of [analyzeTraining(input({ sleep: null })), analyzeTraining(input())]) {
      expect(off.dataGaps).toContain("Sleep isn't part of this review: sleep logging (optional wellness data) isn't switched on.");
      expect(off.dataGaps.join(" ")).not.toMatch(/No sleep logged/);
      expect(off.recovery.sleep).toBeNull();
    }
    const on = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: [] } }));
    expect(on.dataGaps).toContain("No sleep logged in the last two weeks, so sleep isn't part of this review.");
    expect(on.dataGaps.join(" ")).not.toMatch(/isn't switched on/);
  });

  it("never says no sleep was logged for a health platform's nights the coach can't see (Phase 5, QC-3)", () => {
    // The coach's copy: three nights from a watch, not shared with the AI, and none entered in the app.
    const zero = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: [], notSharedNights: 3 } }));
    expect(zero.dataGaps).toContain("Sleep isn't part of this review: in the last two weeks 3 nights from Apple Health, Health Connect or a wearable aren't shared with the coach, and no other night was logged.");
    expect(zero.dataGaps.join(" ")).not.toMatch(/No sleep logged|isn't switched on/);
    expect(zero.recovery.sleep).toBeNull();

    // One night entered in the app as well: the figures cover it and say what they leave out, and the watch's nights
    // are not "no night recorded by a wearable".
    const one = [{ date: addDays(TODAY, -1), asleepMinutes: 420 }];
    const mixed = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: one, notSharedNights: 1 } }));
    expect(mixed.recovery.sleep).toEqual({ nights7: 1, avgAsleep7: 420, goalMinutes: 480 });
    expect(mixed.dataGaps).toContain("In the last two weeks 1 night from Apple Health, Health Connect or a wearable isn't shared with the coach, so the sleep figures here cover only nights entered in the app.");
    expect(mixed.dataGaps.join(" ")).not.toMatch(/No sleep logged|recorded by a wearable/);

    // The member's own review (every night; nothing left out) is unchanged.
    const own = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: one } }));
    expect(own.dataGaps.join(" ")).toMatch(/No night in the last two weeks was recorded by a wearable/);
    expect(own.dataGaps.join(" ")).not.toMatch(/shared with the coach/);
  });

  it("carries what the wearable recorded as context, averaged, and never as a change", () => {
    const nights = [0, 1, 2, 3, 8, 9].map((d) => ({ date: addDays(TODAY, -d), asleepMinutes: 390, recorded: d !== 3, hrAvg: d === 3 ? null : 50 + d, hrvAvgMs: d === 3 ? null : 40 + d / 2 }));
    const r = analyzeTraining(input({ sleep: { goalMinutes: 480, nights } }));
    expect(r.recovery.recorded).toEqual({ nights7: 3, nights14: 5, hrAvg7: 51, hrAvg14: 54, hrvAvg7: 40.5, hrvAvg14: 42 });
    const rec = r.recommendations.find((x) => x.kind === "short_sleep")!;
    expect(rec.why[1]).toBe("3 of those nights were recorded by your watch, overnight heart rate 51 bpm on average (54 over the fortnight).");
    expect(rec.change).toBeNull();
    expect(r.dataGaps.join(" ")).not.toMatch(/recorded by a wearable/);
    const manual = analyzeTraining(input({ sleep: { goalMinutes: 480, nights: nights.map((n) => ({ date: n.date, asleepMinutes: n.asleepMinutes })) } }));
    expect(manual.recovery.recorded).toBeNull();
    expect(manual.dataGaps.join(" ")).toMatch(/recorded by a wearable/);
  });
});

describe("consistency sentence (count, plan and % over the same days)", () => {
  it("a program started 21 days ago: workouts since then against the plan since then", () => {
    // 3 days a week for 21 days = about 9 planned; 7 done since the start, plus older workouts that don't count here.
    const days = [0, 2, 5, 8, 11, 14, 17];
    const workouts = [...days.map((d) => wo(d, [{ ...bench, sets: sets(3, 80, 5) }])), wo(25, [{ ...bench, sets: sets(3, 80, 5) }]), wo(27, [{ ...bench, sets: sets(3, 80, 5) }])];
    const c = analyzeTraining(input({ workouts, program: program({ startedOn: addDays(TODAY, -20) }) })).consistency;
    expect(c.sessionsLast28).toBe(9);
    expect([c.sessionsInWindow, c.plannedLast28, c.plannedWindowDays, c.pct]).toEqual([7, 9, 21, 78]);
    expect(consistencyText(c, TODAY, "Strength Builder")).toBe("7 workouts of about 9 planned since you started (78%) on Strength Builder. Last workout: today.");
  });

  it("a program running longer than 4 weeks: the last 4 weeks on both sides", () => {
    const workouts = [1, 3, 6, 9, 13].map((d) => wo(d, [{ ...squat, sets: sets(3, 100, 5) }]));
    const c = analyzeTraining(input({ workouts })).consistency;
    expect(consistencyText(c, TODAY, "Strength Builder")).toBe("5 workouts of about 12 planned in the last 4 weeks (42%) on Strength Builder. Last workout: yesterday.");
  });

  it("no program: just the count, and a readable date", () => {
    const c = analyzeTraining(input({ program: null, workouts: [wo(5, [{ ...bench, sets: sets(3, 80, 5) }])] })).consistency;
    expect(consistencyText(c, TODAY, null)).toBe("1 workout in the last 4 weeks. Last workout: Sat, Oct 17.");
    expect(friendlyDay(TODAY, TODAY)).toBe("today");
  });
});

/**
 * Owner decision, 2026-12-03: weekly muscle volume counts qualifying strength-training sets (strength and core
 * exercises), not cardio, conditioning, plyometric or mobility work. Built from the real catalog entries.
 */
describe("weekly muscle volume counts strength training only", () => {
  const rex = (slug: string, n: number) => {
    const e = EXERCISES.find((x) => x.slug === slug)!;
    return { slug, name: e.name, primaryMuscles: e.primary, secondaryMuscles: e.secondary, category: e.category, equipment: e.equipment, sets: sets(n, 0, 1) };
  };
  const vol = (workouts: ReviewWorkout[]) => Object.fromEntries(analyzeTraining(input({ workouts })).volume.map((v) => [v.region, v.setsPerWeek]));

  it("the rule: strength and core count; cardio, conditioning, plyometric and mobility do not; every catalog category is decided", () => {
    expect([...VOLUME_CATEGORIES].sort()).toEqual(["core", "strength"]);
    for (const c of ["cardio", "conditioning", "plyometric", "mobility"]) expect(countsTowardVolume(c), c).toBe(false);
    // A new category added to the catalog must be decided here, not counted or ignored by accident.
    expect([...new Set(EXERCISES.map((e) => e.category))].sort()).toEqual(["cardio", "conditioning", "core", "mobility", "plyometric", "strength"]);
  });

  it("a run, a stretch, a box jump and a burpee add nothing to any muscle's weekly sets", () => {
    const strengthOnly = [wo(2, [rex("back-squat", 4), rex("standing-calf-raise", 3)]), wo(9, [rex("back-squat", 4)])];
    const withOthers = [
      wo(2, [rex("back-squat", 4), rex("standing-calf-raise", 3), rex("zone-2-run", 1), rex("worlds-greatest-stretch", 2)]),
      wo(5, [rex("box-jump", 5), rex("burpee", 4)]),
      wo(9, [rex("back-squat", 4), rex("zone-2-run", 1)]),
    ];
    expect(vol(withOthers)).toEqual(vol(strengthOnly));
    expect(vol(strengthOnly).quadriceps).toBeGreaterThan(0);
    // Before the decision these four would have raised quadriceps, calves and glutes.
    expect(vol([wo(2, [rex("zone-2-run", 1), rex("box-jump", 5), rex("burpee", 4), rex("worlds-greatest-stretch", 2)])])).toEqual(vol([]));
  });

  it("core exercises still count toward the abdominals", () => {
    const v = vol([wo(2, [rex("cable-crunch", 3), rex("plank", 3)])]);
    expect(v.abdominals).toBeGreaterThan(0);
  });
});
