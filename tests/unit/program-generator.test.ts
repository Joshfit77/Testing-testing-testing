import { EXERCISES } from "@/data/exercises";
import { PROGRAMS } from "@/data/programs";
import { buildStarterProgram, chooseSplit, isExerciseAvailable, recommendPrograms, type CatalogExercise } from "@/lib/domain/program-generator";
import type { GeneratorAnswers } from "@/lib/domain/program-generator";
import { prescribedExercises } from "@/lib/coach/program-recommendations";
import { isListedProgram } from "@/data/program-retirements";
import type { Equipment } from "@/lib/domain/types";

const catalog: CatalogExercise[] = EXERCISES.map((e) => ({
  slug: e.slug,
  name: e.name,
  equipment: e.equipment,
  pattern: e.pattern,
  category: e.category,
  difficulty: e.difficulty,
  timed: e.timed,
  lowImpact: e.lowImpact,
}));
const bySlug = new Map(EXERCISES.map((e) => [e.slug, e]));

const base: GeneratorAnswers = {
  primary_goal: "build_strength",
  experience: "intermediate",
  days_per_week: 4,
  session_minutes: 60,
  equipment: ["barbell", "rack", "bench", "dumbbell", "pull_up_bar", "cable", "machine"],
  preferred_types: ["strength"],
};

describe("equipment availability", () => {
  it("requires a main implement and, for free weights, the bench or rack it's done on (the full rule: equipment-rule.test.ts)", () => {
    expect(isExerciseAvailable({ slug: "bench-press", equipment: ["barbell", "bench", "rack"] }, ["bench"])).toBe(false);
    // Until Phase 5, QC-3 a barbell alone was enough for a bench press: the bench and the rack were never required.
    expect(isExerciseAvailable({ slug: "bench-press", equipment: ["barbell", "bench", "rack"] }, ["barbell"])).toBe(false);
    expect(isExerciseAvailable({ slug: "bench-press", equipment: ["barbell", "bench", "rack"] }, ["barbell", "bench", "rack"])).toBe(true);
    expect(isExerciseAvailable({ slug: "goblet-squat", equipment: ["dumbbell", "kettlebell"] }, ["kettlebell"])).toBe(true);
    expect(isExerciseAvailable({ slug: "push-up", equipment: ["bodyweight"] }, [])).toBe(true);
    expect(isExerciseAvailable({ slug: "cat-cow", equipment: ["mat"] }, [])).toBe(true);
  });
});

describe("starter program generator", () => {
  it("chooses splits by days and goal", () => {
    expect(chooseSplit({ ...base, days_per_week: 2 })).toEqual(["full", "full"]);
    expect(chooseSplit({ ...base, days_per_week: 4 })).toEqual(["upper", "lower", "upper", "lower"]);
    expect(chooseSplit({ ...base, days_per_week: 3, primary_goal: "combat_sports" })).toContain("conditioning");
    expect(chooseSplit({ ...base, days_per_week: 9 })).toHaveLength(6);
  });

  it("only uses available exercises at or below the user's experience", () => {
    const answers: GeneratorAnswers = { ...base, experience: "new", equipment: [], days_per_week: 3, session_minutes: 30 };
    const program = buildStarterProgram(answers, catalog);
    expect(program.days).toHaveLength(3);
    for (const d of program.days) {
      expect(d.exercises.length).toBeGreaterThanOrEqual(3);
      for (const ex of d.exercises) {
        const e = bySlug.get(ex.ex)!;
        expect(e.difficulty).toBe("beginner");
        expect(isExerciseAvailable(e, [])).toBe(true);
      }
    }
  });

  it("respects low-impact preference", () => {
    const program = buildStarterProgram({ ...base, preferred_types: ["low_impact"], primary_goal: "improve_conditioning", days_per_week: 3 }, catalog);
    for (const d of program.days) for (const ex of d.exercises) expect(bySlug.get(ex.ex)!.category).not.toBe("plyometric");
  });

  it("uses heavier schemes for strength goals and is deterministic", () => {
    const a = buildStarterProgram(base, catalog);
    const b = buildStarterProgram(base, catalog);
    expect(a).toEqual(b);
    const first = a.days[0]!.exercises[0]!;
    expect(first.reps).toBe("4-6");
    expect(a.deloadFinalWeek).toBe(true);
  });

  it("prefers loaded, experience-appropriate lifts for strength goals", () => {
    const p = buildStarterProgram({ ...base, days_per_week: 3, equipment: ["barbell", "rack", "bench", "dumbbell", "pull_up_bar"] }, catalog);
    const squat = p.days[0]!.exercises[0]!;
    const e = bySlug.get(squat.ex)!;
    expect(e.pattern).toBe("squat");
    expect(e.equipment.some((x) => ["barbell", "dumbbell", "kettlebell"].includes(x))).toBe(true);
    expect(e.difficulty).not.toBe("beginner");
  });

  it("varies exercises across repeated day types", () => {
    const p = buildStarterProgram(base, catalog);
    const upperA = p.days[0]!.exercises.map((e) => e.ex);
    const upperB = p.days[2]!.exercises.map((e) => e.ex);
    expect(upperA).not.toEqual(upperB);
  });
});

describe("program recommendations", () => {
  it("ranks goal + equipment matches first and marks locked tiers", () => {
    const recs = recommendPrograms(
      { ...base, primary_goal: "mobility", equipment: [], preferred_types: ["mobility", "low_impact"], experience: "new", days_per_week: 4 },
      PROGRAMS,
      "free",
      prescribedExercises,
    );
    // Every mobility program here lists a band. Since Phase 5, QC-3 a towel or broomstick stands in for it in some
    // stretches (their own text), so this routine works with no equipment and comes first; until then none fitted and
    // daily-mobility-flow came first alphabetically.
    expect(recs[0]!.slug).toBe("flexibility-recovery-routines");
    expect(recs[0]!.reasons).toContain("Works with your equipment");
    // Since 2026-11 every structured library program is Pro: a Free member sees them all as locked, a Pro member none.
    expect(recs[0]!.locked).toBe(true);
    expect(recs.find((r) => r.slug === "powerlifting-base-block")!.locked).toBe(true);
    expect(recommendPrograms({ ...base, primary_goal: "mobility", equipment: [], preferred_types: ["mobility"], experience: "new", days_per_week: 4 }, PROGRAMS, "pro", prescribedExercises).every((r) => !r.locked)).toBe(true);
  });

  it("says a program works with the member's equipment only when every exercise it prescribes does (Phase 5, QC-3)", () => {
    const p = PROGRAMS.find((x) => x.slug === "powerlifting-base-block")!;
    expect(p.equipment).toEqual(expect.arrayContaining(["barbell", "rack", "bench"]));
    expect(prescribedExercises(p.slug).map((e) => e.slug)).toEqual(expect.arrayContaining(["back-squat", "bench-press"]));
    // A barbell but no rack or bench: until QC-3 only the listed implements were compared, so this program "worked".
    const noRackOrBench: GeneratorAnswers = { ...base, equipment: p.equipment.filter((e) => e !== "rack" && e !== "bench") };
    const without = recommendPrograms(noRackOrBench, [p], "pro", prescribedExercises)[0]!;
    expect(without.reasons).not.toContain("Works with your equipment");
    const withAll = recommendPrograms({ ...noRackOrBench, equipment: p.equipment }, [p], "pro", prescribedExercises)[0]!;
    expect(withAll.reasons).toContain("Works with your equipment");
    expect(withAll.score - without.score).toBe(2 + 2 * 1.5);
    // Every listed program prescribes catalog exercises the ranking can judge.
    for (const q of PROGRAMS.filter((x) => x.category !== "custom")) expect(prescribedExercises(q.slug).length, q.slug).toBeGreaterThan(0);
  });

  it("doesn't count a program's own optional extras against it (Phase 5, QC-3)", () => {
    const p = PROGRAMS.find((x) => x.slug === "womens-strength-progression")!;
    // It prescribes a trap-bar deadlift, noted "Use a conventional deadlift if no trap bar.", and lists no trap bar.
    expect(p.equipment).not.toContain("trap_bar");
    expect(prescribedExercises(p.slug).map((e) => e.slug)).toContain("trap-bar-deadlift");
    const r = recommendPrograms({ ...base, equipment: [...p.equipment] }, [p], "pro", prescribedExercises)[0]!;
    expect(r.reasons).toContain("Works with your equipment");
  });

  it("every listed program's own equipment list allows what it prescribes, but for that one optional extra (Phase 5, QC-3)", () => {
    // The ranking trusts these lists: an exercise a program's own list doesn't allow is taken as an optional extra.
    const gaps = PROGRAMS.filter((x) => x.category !== "custom" && isListedProgram(x.slug)).flatMap((x) =>
      prescribedExercises(x.slug)
        .filter((e) => !isExerciseAvailable(e, [...x.equipment]))
        .map((e) => `${x.slug}: ${e.slug}`),
    );
    expect(gaps).toEqual(["womens-strength-progression: trap-bar-deadlift"]);
  });

  it("judges a program none of whose exercises are known by every item on its own list (Phase 5, QC-3)", () => {
    const real = PROGRAMS.find((x) => x.slug === "powerlifting-base-block")!;
    const unknown = { ...real, slug: "not-in-the-catalog", equipment: ["barbell", "rack"] as Equipment[] };
    const reasons = (equipment: Equipment[]) => recommendPrograms({ ...base, equipment }, [unknown], "pro", () => [])[0]!.reasons;
    expect(reasons(["barbell"])).not.toContain("Works with your equipment");
    expect(reasons(["barbell", "rack"])).toContain("Works with your equipment");
  });
});
