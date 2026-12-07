import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { buildCustomProgram, LOW_IMPACT_KEPT_TYPES, LOW_IMPACT_LEFT_OUT_NOTE, MMA_SC_PREFIX, RUN_SLUGS, RUN_SWAP_NOTE, type CustomProgramInput } from "@/lib/domain/custom-programs";
import { expandProgram } from "@/lib/domain/program-expansion";
import { suitsLowImpact, type CatalogExercise } from "@/lib/domain/program-generator";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { lowImpactKeptNote, STARTER_PROGRAM, starterProgramInput, type StarterAnswers } from "@/lib/domain/starter-program";
import { EQUIPMENT, EXPERIENCE_LEVELS, PRIMARY_GOALS, type Equipment, type PrimaryGoal } from "@/lib/domain/types";

/**
 * Low impact among the training styles (Training preferences) reaches the starter program it rebuilds (Phase 5, QC-3).
 * Before, starterProgramInput didn't read training styles, so asking for low impact changed nothing.
 */
const catalog: CatalogExercise[] = EXERCISES.map((e) => ({
  slug: e.slug, name: e.name, equipment: e.equipment, pattern: e.pattern, category: e.category,
  difficulty: e.difficulty, timed: e.timed, lowImpact: e.lowImpact,
}));
const bySlug = new Map(catalog.map((c) => [c.slug, c]));
const SETUPS: Equipment[][] = [[...EQUIPMENT], ...EQUIPMENT_PRESETS.map((p) => p.items), []];
const answers = (goal: PrimaryGoal, over: Partial<StarterAnswers> = {}): StarterAnswers => ({
  goal, experience: "intermediate", daysPerWeek: 4, sessionMinutes: 60, age: 34, heightCm: 175, bodyweightKg: 82,
  equipment: [...EQUIPMENT], units: "imperial", ...over,
});
const allExercises = (a: StarterAnswers) => expandProgram(buildCustomProgram(starterProgramInput(a), catalog)).flatMap((w) => w.days.flatMap((d) => d.exercises));
const explosive = (a: StarterAnswers) => allExercises(a).filter((x) => !suitsLowImpact(bySlug.get(x.ex)!)).map((x) => x.ex);
const KEPT_NOTE = "built around sprints and jumps, so this plan keeps them";
const LEFT_OUT_NOTE = LOW_IMPACT_LEFT_OUT_NOTE;

describe("low impact in the starter program", () => {
  it("is passed to the builder only when asked for, so every other plan is built exactly as before", () => {
    expect("lowImpact" in starterProgramInput(answers("combat_sports"))).toBe(false);
    expect("lowImpact" in starterProgramInput(answers("combat_sports", { lowImpact: false }))).toBe(false);
    expect(starterProgramInput(answers("combat_sports", { lowImpact: true })).lowImpact).toBe(true);
  });

  it("changes the plan that matters: combat sports keeps jumps and throws without it and leaves them out with it", () => {
    expect(explosive(answers("combat_sports")).length).toBeGreaterThan(0);
    expect(explosive(answers("combat_sports", { lowImpact: true }))).toEqual([]);
  });

  for (const goal of PRIMARY_GOALS) {
    const kept = LOW_IMPACT_KEPT_TYPES.includes(STARTER_PROGRAM[goal].type);
    it(`${goal}: ${kept ? "keeps its sprints and jumps as written and says so" : "has no explosive exercise in any week, no empty day, and says so"} (every level, 2–6 days, 30–75 minutes, every equipment setup)`, () => {
      for (const experience of EXPERIENCE_LEVELS)
        for (const daysPerWeek of [2, 3, 4, 5, 6])
          for (const sessionMinutes of [30, 60, 75])
            for (const equipment of SETUPS) {
              const base = answers(goal, { experience, daysPerWeek, sessionMinutes, equipment });
              const plain = buildCustomProgram(starterProgramInput(base), catalog);
              const low = buildCustomProgram(starterProgramInput({ ...base, lowImpact: true }), catalog);
              if (kept) {
                // The same plan, with one more sentence in its description.
                const { description: dLow, ...restLow } = low;
                const { description: dPlain, ...restPlain } = plain;
                expect(restLow).toEqual(restPlain);
                expect(dLow).toContain(KEPT_NOTE);
                expect(dPlain).not.toContain(KEPT_NOTE);
                continue;
              }
              const weeks = expandProgram(low);
              expect(weeks.length).toBe(expandProgram(plain).length);
              expect(weeks[0]!.days.length).toBe(expandProgram(plain)[0]!.days.length);
              for (const w of weeks)
                for (const d of w.days) {
                  expect(d.exercises.length).toBeGreaterThan(0);
                  for (const x of d.exercises) expect(suitsLowImpact(bySlug.get(x.ex)!), `${goal} ${d.name}: ${x.ex}`).toBe(true);
                }
              expect(low.description).toContain(LEFT_OUT_NOTE);
              expect(plain.description).not.toContain(LEFT_OUT_NOTE);
              expect(low.lowImpact).toBe(false); // the library's "Low impact" mark is not claimed for a built plan
            }
    });
  }

  it("a run that stays in a low-impact plan (a 5K second goal) says how to swap it for brisk incline walking or a bike", () => {
    const swap = "walk briskly on an incline or use a bike instead";
    const notesOf = (a: StarterAnswers) => allExercises(a).filter((x) => RUN_SLUGS.has(x.ex)).map((x) => x.notes ?? "");
    const a = answers("build_muscle", { daysPerWeek: 5, secondaryGoal: "run_5k" });
    const plain = notesOf(a);
    const low = notesOf({ ...a, lowImpact: true });
    expect(low.length).toBeGreaterThan(0);
    expect(plain.some((n) => n.includes(swap))).toBe(false); // body mass index under 35: no note without low impact
    expect(low.every((n) => n.includes(swap)), low.find((n) => !n.includes(swap))).toBe(true);
    expect(low.every((n) => n.split(swap).length === 2), "said once per run").toBe(true);
    const low5k = buildCustomProgram(starterProgramInput({ ...a, lowImpact: true }), catalog);
    expect(low5k.description).toContain(`${LEFT_OUT_NOTE} Runs stay for your running goal, and each says how to swap it.`);
  });

  it("the conditioning starter for a member who asked for low impact uses their bike or rower, or brisk walking, instead of running", () => {
    const withBike = answers("improve_conditioning", { lowImpact: true, equipment: ["bodyweight", "bike"] });
    const withRower = answers("improve_conditioning", { lowImpact: true, equipment: ["bodyweight", "rower"] });
    const none = answers("improve_conditioning", { lowImpact: true, equipment: ["bodyweight"] });
    expect(starterProgramInput(withBike).cardio?.modality).toBe("bike");
    expect(starterProgramInput(withRower).cardio?.modality).toBe("row");
    expect(starterProgramInput(none).cardio?.modality).toBe("walk");
    expect(starterProgramInput(answers("improve_conditioning")).cardio?.modality).toBe("run"); // unchanged without low impact
    for (const a of [withBike, withRower, none, answers("improve_conditioning", { lowImpact: true })]) {
      const ex = allExercises(a);
      expect(ex.length).toBeGreaterThan(0);
      expect(ex.filter((x) => RUN_SLUGS.has(x.ex)).map((x) => x.ex)).toEqual([]);
      expect(buildCustomProgram(starterProgramInput(a), catalog).description).toContain(LEFT_OUT_NOTE);
    }
    expect(allExercises(answers("improve_conditioning")).some((x) => RUN_SLUGS.has(x.ex))).toBe(true); // the control
  });
});

describe("lowImpactKeptNote (Training preferences)", () => {
  it("speaks only when low impact is chosen and the main goal's starter program keeps its sprints and jumps", () => {
    expect(lowImpactKeptNote("athletic_performance", ["low_impact"])).toMatch(/sprints and jumps, so it keeps them/);
    expect(lowImpactKeptNote("athletic_performance", ["strength", "low_impact"])).not.toBeNull();
    expect(lowImpactKeptNote("athletic_performance", ["strength"])).toBeNull();
    expect(lowImpactKeptNote("combat_sports", ["low_impact"])).toBeNull();
    expect(lowImpactKeptNote(null, ["low_impact"])).toBeNull();
    for (const goal of PRIMARY_GOALS) expect(lowImpactKeptNote(goal, ["low_impact"]) !== null).toBe(LOW_IMPACT_KEPT_TYPES.includes(STARTER_PROGRAM[goal].type));
  });
});

describe("what low impact leaves out (Phase 5, QC-3 review)", () => {
  it("burpees, sprawls, skipping and sprint and agility drills are not low impact; their gentler swaps are", () => {
    for (const slug of ["burpee", "sprawl", "jump-rope", "agility-ladder-drills", "pro-agility-shuttle", "t-drill", "three-cone-drill", "reactive-mirror-drill"])
      expect(suitsLowImpact(bySlug.get(slug)!), slug).toBe(false);
    for (const slug of ["step-back-burpee", "mountain-climber", "shadowboxing", "bike-intervals", "brisk-walk", "battle-rope-waves", "goblet-squat"])
      expect(suitsLowImpact(bySlug.get(slug)!), slug).toBe(true);
  });
});

describe("combat sports, low impact (Phase 5, QC-3 review)", () => {
  const SETS: Equipment[][] = SETUPS;
  const build = (over: Partial<CustomProgramInput>) =>
    buildCustomProgram({ ...starterProgramInput(answers("combat_sports", { lowImpact: true })), ...over }, catalog);
  const plans = () => {
    const out: { label: string; plan: ReturnType<typeof buildCustomProgram> }[] = [];
    for (const goal of ["fight_shape", "strength_power", "fight_camp"])
      for (const daysPerWeek of [2, 3, 4, 5])
        for (const equipment of SETS) {
          try {
            out.push({ label: `${goal} ${daysPerWeek}d [${equipment.join(",")}]`, plan: build({ goal, daysPerWeek, equipment }) });
          } catch {
            // a goal or day count this type doesn't offer
          }
        }
    return out;
  };

  it("no runs where the day has another option, no burpees, sprawls or skipping", () => {
    const all = plans();
    expect(all.length).toBeGreaterThan(20);
    for (const { label, plan } of all)
      for (const w of expandProgram(plan))
        for (const d of w.days)
          for (const x of d.exercises) {
            expect(RUN_SLUGS.has(x.ex), `${label} ${d.name}: ${x.ex}`).toBe(false);
            expect(["burpee", "sprawl", "jump-rope"].includes(x.ex), `${label} ${d.name}: ${x.ex}`).toBe(false);
          }
  });

  it("day names and focus say what the day holds: no jumps named when none are there, no sprints named without them", () => {
    for (const { label, plan } of plans())
      for (const w of expandProgram(plan))
        for (const d of w.days) {
          const slugs = d.exercises.map((x) => x.ex);
          const hasJump = slugs.some((s) => ["trap-bar-jump", "box-jump", "broad-jump", "medicine-ball-slam"].includes(s));
          const hasSprint = slugs.some((s) => ["air-bike-sprint", "bike-intervals", "rowing-intervals", "battle-rope-waves"].includes(s));
          const text = `${d.name} | ${d.focus ?? ""}`;
          if (!hasJump) expect(/jump/i.test(text), `${label}: ${text}`).toBe(false);
          if (d.name.startsWith(`${MMA_SC_PREFIX} 1`) || d.name === "Fight Week — Primer")
            expect(/sprint|alactic/i.test(text), `${label}: ${text} [${slugs.join(",")}]`).toBe(hasSprint);
          if (!slugs.some((s) => s.startsWith("medicine-ball"))) expect(/throws/i.test(text), `${label}: ${text}`).toBe(false);
          if (!slugs.includes("sprawl")) expect(/\bsprawls\b/i.test(d.focus ?? ""), `${label}: ${text}`).toBe(false);
        }
  });

  it("notes never tell the member to throw or to be explosive when the exercise is not a throw or the plan is low impact", () => {
    for (const { label, plan } of plans())
      for (const w of expandProgram(plan))
        for (const d of w.days)
          for (const x of d.exercises) {
            const n = x.notes ?? "";
            if (!x.ex.startsWith("medicine-ball")) expect(/throw hard/i.test(n), `${label} ${d.name}: ${x.ex}: ${n}`).toBe(false);
            expect(/explosive/i.test(n), `${label} ${d.name}: ${x.ex}: ${n}`).toBe(false);
            if (x.ex === "step-back-burpee") expect(n).toMatch(/Step back to a plank/);
          }
  });

  it("without low impact the combat plan is unchanged in its names (the control)", () => {
    const plain = buildCustomProgram(starterProgramInput(answers("combat_sports")), catalog);
    const names = expandProgram(plain)[0]!.days.map((d) => `${d.name} | ${d.focus}`);
    expect(names).toContain(`${MMA_SC_PREFIX} 1 — Max Strength + Alactic Power | Jumps, heavy lower-body strength, upper pull and push, neck, then short all-out sprints`);
  });
});

describe("a run in any low-impact plan carries the swap note", () => {
  it("first 5K and endurance running plans built with low impact (the member chose running) say it on every run, once", () => {
    for (const goal of ["first_5k", "endurance"]) {
      const input: CustomProgramInput = {
        ...starterProgramInput(answers("improve_conditioning")),
        goal,
        cardio: { modality: "run", continuousMinutes: 10 },
        lowImpact: true,
      };
      const runs = expandProgram(buildCustomProgram(input, catalog)).flatMap((w) => w.days.flatMap((d) => d.exercises)).filter((x) => RUN_SLUGS.has(x.ex));
      expect(runs.length, goal).toBeGreaterThan(0);
      for (const r of runs) expect((r.notes ?? "").split(RUN_SWAP_NOTE).length, `${goal}: ${r.ex}: ${r.notes}`).toBe(2);
    }
  });
});
