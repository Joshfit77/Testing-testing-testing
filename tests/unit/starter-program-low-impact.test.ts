import { describe, expect, it } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { buildCustomProgram, LOW_IMPACT_KEPT_TYPES, LOW_IMPACT_LEFT_OUT_NOTE, MMA_SC_PREFIX, RUN_SLUGS, RUN_SWAP_NOTE, type CustomProgramInput } from "@/lib/domain/custom-programs";
import { expandProgram } from "@/lib/domain/program-expansion";
import { suitsLowImpact, type CatalogExercise } from "@/lib/domain/program-generator";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { lowImpactKeptNote, STARTER_PROGRAM, starterProgramInput, type StarterAnswers } from "@/lib/domain/starter-program";
import { EQUIPMENT, EXPERIENCE_LEVELS, PRIMARY_GOALS, type Equipment, type PrimaryGoal } from "@/lib/domain/types";
import { isHardRun, RUNNING_SLUGS } from "@/lib/domain/combined-goals";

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
    }, 30_000); // a full sweep of every setup: about 3 s alone, slower when the whole suite shares the machine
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

// Second independent review of the low-impact correction (LI-R1, LI-R3, LI-R5, LI-R6, MUT-1).
describe("a conditioning second goal with low impact (LI-R1)", () => {
  const strengthPlus = (equipment: Equipment[], lowImpact: boolean) =>
    answers("build_strength", { daysPerWeek: 5, secondaryGoal: "improve_conditioning", equipment, lowImpact });
  const runsIn = (a: StarterAnswers) => allExercises(a).filter((x) => RUN_SLUGS.has(x.ex)).map((x) => x.ex);

  it("uses the member's bike or rower, or brisk walking and stairs, as the conditioning starter does; never runs", () => {
    const cases: [Equipment[], string][] = [
      [["bodyweight", "bike"], "bike-intervals"],
      [["bodyweight", "rower"], "rowing-intervals"],
      [["bodyweight"], "stair-climb"],
    ];
    for (const [equipment, expected] of cases) {
      const a = strengthPlus(equipment, true);
      expect(starterProgramInput(a).combine).toEqual({ goal: "conditioning", days: 2 });
      expect(runsIn(a), equipment.join("+")).toEqual([]);
      expect(allExercises(a).some((x) => x.ex === expected), `${equipment.join("+")}: ${expected}`).toBe(true);
      const plan = buildCustomProgram(starterProgramInput(a), catalog);
      expect(plan.description).toContain(LEFT_OUT_NOTE);
      expect(plan.description).not.toMatch(/running goal|chose running|Hard runs|easy runs/);
      expect(plan.description).toContain("Hard sessions are never on or next to a heavy leg day");
      for (const w of plan.weekTemplates!) expect(w.focus).not.toMatch(/· Running:/);
      for (const w of expandProgram(plan)) for (const d of w.days) expect(d.exercises.length).toBeGreaterThan(0);
    }
  });

  it("the same plan from the Pro program builder (strength with conditioning, no cardio answers) does the same", () => {
    const input: CustomProgramInput = { ...starterProgramInput(strengthPlus(["bodyweight", "rower"], false)), cardio: null, lowImpact: true };
    const ex = expandProgram(buildCustomProgram(input, catalog)).flatMap((w) => w.days.flatMap((d) => d.exercises));
    expect(ex.filter((x) => RUN_SLUGS.has(x.ex))).toEqual([]);
    expect(ex.some((x) => x.ex === "rowing-intervals")).toBe(true);
  });

  it("without low impact the conditioning days still run, and say so as before (the control)", () => {
    const a = strengthPlus(["bodyweight", "bike"], false);
    expect(runsIn(a).length).toBeGreaterThan(0);
    const plan = buildCustomProgram(starterProgramInput(a), catalog);
    expect(plan.description).toContain("Hard runs are never on or next to a heavy leg day; keep easy runs truly easy");
    expect(plan.weekTemplates![0]!.focus).toMatch(/· Running:/);
  });

  it("a run the member chose for a non-5K running plan says they chose running, not that it is their running goal", () => {
    const input: CustomProgramInput = { ...starterProgramInput(answers("improve_conditioning")), goal: "endurance", cardio: { modality: "run", continuousMinutes: 20 }, lowImpact: true };
    const d = buildCustomProgram(input, catalog).description;
    expect(d).toContain(`${LEFT_OUT_NOTE} Runs stay because you chose running, and each says how to swap it.`);
    expect(d).not.toContain("running goal");
  });
});

describe("low-impact warm-ups leave out skipping and jump rope (LI-R3)", () => {
  const SKIP = /skipping|jump rope/i;
  const warmups = (plan: ReturnType<typeof buildCustomProgram>) => [
    ...(plan.warmup ?? []),
    ...expandProgram(plan).flatMap((w) => w.days.flatMap((d) => d.warmup ?? [])),
  ];

  for (const goal of PRIMARY_GOALS) {
    const kept = LOW_IMPACT_KEPT_TYPES.includes(STARTER_PROGRAM[goal].type);
    it(`${goal}: ${kept ? "keeps its warm-up as written (its plan keeps its sprints and jumps)" : "no skipping or jump rope in any warm-up, the same number of warm-up lines and the same session lengths"}`, () => {
      for (const daysPerWeek of [3, 5])
        for (const sessionMinutes of [30, 60]) {
          const base = answers(goal, { daysPerWeek, sessionMinutes });
          const plain = buildCustomProgram(starterProgramInput(base), catalog);
          const low = buildCustomProgram(starterProgramInput({ ...base, lowImpact: true }), catalog);
          if (kept) {
            expect(low.warmup).toEqual(plain.warmup);
            continue;
          }
          for (const line of warmups(low)) expect(SKIP.test(line), `${goal}: ${line}`).toBe(false);
          expect(low.warmup!.length).toBe(plain.warmup!.length);
        }
    });
  }

  it("the standard and combat warm-ups still offer skipping or jump rope without low impact (the control)", () => {
    expect(warmups(buildCustomProgram(starterProgramInput(answers("build_strength")), catalog)).some((l) => SKIP.test(l))).toBe(true);
    expect(warmups(buildCustomProgram(starterProgramInput(answers("combat_sports")), catalog)).some((l) => SKIP.test(l))).toBe(true);
  });
});

describe("combat day focus names only what the session kept (LI-R6, pre-existing)", () => {
  it("at every session length, with and without low impact, sprawls and mat work are named only when they are in the day", () => {
    let checked = 0;
    for (const lowImpact of [false, true])
      for (const sessionMinutes of [30, 45, 60, 75])
        for (const daysPerWeek of [3, 4, 5])
          for (const equipment of SETUPS) {
            const plan = buildCustomProgram(starterProgramInput(answers("combat_sports", { lowImpact, sessionMinutes, daysPerWeek, equipment })), catalog);
            for (const w of expandProgram(plan))
              for (const d of w.days) {
                if (!d.name.startsWith(`${MMA_SC_PREFIX} 3`)) continue;
                checked++;
                const slugs = d.exercises.map((x) => x.ex);
                const focus = d.focus ?? "";
                const label = `${lowImpact ? "low impact " : ""}${sessionMinutes}m ${d.name}: ${focus} [${slugs.join(",")}]`;
                expect(/sprawl/i.test(focus), label).toBe(slugs.some((s) => ["sprawl", "burpee", "step-back-burpee"].includes(s)));
                expect(/mat work/i.test(focus), label).toBe(slugs.some((s) => ["hip-escape", "bear-crawl"].includes(s)));
                expect(/\bneck\b/i.test(focus), label).toBe(slugs.some((s) => ["neck-isometrics", "band-neck-training"].includes(s)));
              }
          }
    expect(checked).toBeGreaterThan(100);
  });

  it("a full-length session keeps the original wording (the control)", () => {
    const plan = buildCustomProgram(starterProgramInput(answers("combat_sports", { sessionMinutes: 75 })), catalog);
    const day = expandProgram(plan)[0]!.days.find((d) => d.name.startsWith(`${MMA_SC_PREFIX} 3`))!;
    expect(day.focus).toBe("Rounds matched to 5-minute fight rounds, sprawls, mat work and neck");
  });
});

describe("an agility plan built with low impact (MUT-1, LI-R5)", () => {
  const agility = (lowImpact: boolean): CustomProgramInput => ({
    ...starterProgramInput(answers("athletic_performance")),
    type: "agility",
    goal: "change_of_direction",
    ...(lowImpact ? { lowImpact: true } : {}),
  });

  it("keeps its drills as written and says so, in words that fit the builder (another goal or program style)", () => {
    const plain = buildCustomProgram(agility(false), catalog);
    const low = buildCustomProgram(agility(true), catalog);
    const { description: dLow, ...restLow } = low;
    const { description: dPlain, ...restPlain } = plain;
    expect(restLow).toEqual(restPlain);
    expect(dLow).toContain("You asked for low impact, but agility training is built around sprints and jumps, so this plan keeps them.");
    expect(dLow).toContain("build a plan for another goal or program style");
    expect(dLow).not.toContain("choose another main goal");
    expect(dLow).not.toContain(LEFT_OUT_NOTE);
    expect(dPlain).not.toContain("You asked for low impact");
    // Its impact drills are still there.
    const slugs = expandProgram(low).flatMap((w) => w.days.flatMap((d) => d.exercises.map((x) => x.ex)));
    expect(slugs.some((s) => !suitsLowImpact(bySlug.get(s)!))).toBe(true);
  });
});

// Third review of the low-impact correction (LIV-1 to LIV-4).
describe("a conditioning second goal with no runs names its hard session as conditioning (LIV-1)", () => {
  const RUN_NOTE = "a hard run is within a day";
  const COND_NOTE = "a hard conditioning session is within a day";
  const notesOf = (a: StarterAnswers) => allExercises(a).map((x) => x.notes ?? "").join("\n");

  it("strength days moderated next to bike, rower or stairs work never say a hard run is within a day", () => {
    let moderated = 0;
    for (const goal of ["build_muscle", "build_strength", "general_health", "lose_fat"] as const)
      for (const equipment of [["bodyweight"], ["bodyweight", "bike"], ["bodyweight", "rower"], [...EQUIPMENT]] as Equipment[][])
        for (const daysPerWeek of [4, 5, 6]) {
          const a = answers(goal, { daysPerWeek, equipment, secondaryGoal: "improve_conditioning", lowImpact: true });
          const notes = notesOf(a);
          expect(allExercises(a).some((x) => RUN_SLUGS.has(x.ex))).toBe(false);
          expect(notes.includes(RUN_NOTE), `${goal} ${equipment.join("+")} d${daysPerWeek}`).toBe(false);
          if (notes.includes(COND_NOTE)) moderated++;
        }
    // The probe found moderated days in these plans (build_muscle, bodyweight only, 4–5 days); the note is there, reworded.
    expect(moderated).toBeGreaterThan(0);
  });

  it("with runs (no low impact) a moderated day still says a hard run is within a day (the control)", () => {
    const a = answers("build_muscle", { daysPerWeek: 5, equipment: ["bodyweight"], secondaryGoal: "improve_conditioning" });
    expect(notesOf(a)).toContain(RUN_NOTE);
    expect(notesOf(a)).not.toContain(COND_NOTE);
  });

  // Final check (LIV2-T1): the probe found moderated days in 5K second-goal plans whose runs are zone 2 and run/walk as
  // well as intervals (e.g. build_muscle, advanced, 4 days, 45 minutes). Listing only running-intervals as running would
  // call their hard session conditioning.
  it("a moderated strength day in a plan with a 5K second goal says a hard run is within a day", () => {
    let moderated = 0;
    for (const goal of ["build_muscle", "build_strength"] as const)
      for (const experience of EXPERIENCE_LEVELS)
        for (const daysPerWeek of [4, 5])
          for (const sessionMinutes of [45, 60])
            for (const equipment of SETUPS) {
              const a = answers(goal, { experience, daysPerWeek, sessionMinutes, equipment, secondaryGoal: "run_5k" });
              const notes = notesOf(a);
              const label = `${goal} ${experience} d${daysPerWeek} m${sessionMinutes} ${equipment.join("+")}`;
              expect(allExercises(a).some((x) => RUN_SLUGS.has(x.ex)), label).toBe(true);
              expect(notes.includes(COND_NOTE), label).toBe(false);
              if (notes.includes(RUN_NOTE)) moderated++;
            }
    expect(moderated).toBeGreaterThan(0);
  });
});

describe("the running list in combined-goals.ts matches RUN_SLUGS (LIV2-N1)", () => {
  it("both lists hold the same slugs, so a moderated day names a run exactly when the plan holds one", () => {
    expect([...RUNNING_SLUGS].sort()).toEqual([...RUN_SLUGS].sort());
  });
});

describe("a steady bike or rower session is the easy session, as an easy run is (LIV-2)", () => {
  const CONDITIONING = /· (Intervals|Zone 2 A|Long Session)$/;
  const hardDays = (a: StarterAnswers) =>
    buildCustomProgram(starterProgramInput(a), catalog).weekTemplates!.map((w) =>
      w.days.filter((d) => CONDITIONING.test(d.name)).map((d) => `${d.name.replace(/^\w{3} · /, "")}:${isHardRun(d)}`).sort(),
    );

  it("one continuous bike or rower block is easy; repeats on the same machine are hard", () => {
    const day = (sets: number) => ({ name: "x", focus: "", minutes: 30, exercises: [{ ex: "bike-intervals", sets, seconds: sets === 1 ? 1800 : 180, rest: sets === 1 ? 0 : 120 }] });
    expect(isHardRun(day(1))).toBe(false);
    expect(isHardRun(day(4))).toBe(true);
    expect(isHardRun({ ...day(1), exercises: [{ ...day(1).exercises[0]!, ex: "rowing-intervals" }] })).toBe(false);
    expect(isHardRun({ ...day(4), exercises: [{ ...day(4).exercises[0]!, ex: "rowing-intervals" }] })).toBe(true);
  });

  it("a low-impact conditioning second goal on a bike or rower has the same hard and easy days as the running version", () => {
    for (const goal of ["build_strength", "build_muscle"] as const)
      for (const equipment of [["bodyweight", "bike"], ["bodyweight", "rower"], [...EQUIPMENT]] as Equipment[][])
        for (const daysPerWeek of [4, 5]) {
          const base = answers(goal, { daysPerWeek, equipment, secondaryGoal: "improve_conditioning" });
          const running = hardDays(base);
          const low = hardDays({ ...base, lowImpact: true });
          expect(low, `${goal} ${equipment.join("+")} d${daysPerWeek}`).toEqual(running);
          // Only the interval day is hard.
          expect(low.flat().filter((x) => x.endsWith(":true")).every((x) => x.startsWith("Intervals:"))).toBe(true);
          expect(low.flat().some((x) => x === "Zone 2 A:false")).toBe(true);
        }
  });
});

describe("cardio plans without runs use words for the bike, rower or walk (LIV-3, pre-existing)", () => {
  const endurance = (modality: "run" | "bike" | "row" | "walk"): CustomProgramInput => ({
    ...starterProgramInput(answers("improve_conditioning")),
    type: "cardio",
    goal: "endurance",
    daysPerWeek: 4,
    cardio: { modality, continuousMinutes: 20 },
  });

  for (const modality of ["bike", "row", "walk"] as const)
    it(`${modality}: no strides, no run/walk and no running economy`, () => {
      const plan = buildCustomProgram(endurance(modality), catalog);
      const ex = expandProgram(plan).flatMap((w) => w.days.flatMap((d) => d.exercises));
      expect(ex.some((x) => RUN_SLUGS.has(x.ex))).toBe(false);
      const notes = ex.map((x) => x.notes ?? "").join("\n");
      expect(notes).not.toMatch(/\bStrides\b/);
      expect(notes).toContain("Short pickups: 1 min brisk, 2 min easy. Stay smooth.");
      expect(plan.description).not.toMatch(/run\/walk|running economy/);
      expect(plan.description).toContain("Build your aerobic engine with zone 2 and intervals.");
      // Final check (LIV2-W1): the note names the member's activity ("efficiency" alone was vague).
      const gain = { bike: "pedalling efficiency", row: "rowing efficiency", walk: "walking efficiency" }[modality];
      expect(plan.description).toContain(`strength work improves ${gain} and resilience`);
    });

  it("a running plan keeps strides, run/walk and running economy (the control)", () => {
    const plan = buildCustomProgram(endurance("run"), catalog);
    const notes = expandProgram(plan).flatMap((w) => w.days.flatMap((d) => d.exercises.map((x) => x.notes ?? ""))).join("\n");
    expect(notes).toContain("Strides: 1 min brisk, 2 min easy. Stay smooth.");
    expect(plan.description).toContain("Build your aerobic engine with zone 2, intervals and run/walk.");
    expect(plan.description).toContain("strength work improves running economy and resilience");
  });

  // Final check (LIV2-T2): the builder always sends "run" for a first 5K, but the API accepts any modality.
  it("a first 5K runs and keeps the run/walk description whatever modality the request names", () => {
    for (const modality of ["bike", "row", "walk"] as const) {
      // BMI about 37.6: a running plan's runs then carry the swap note, which reads the guarded modality.
      const input: CustomProgramInput = { ...endurance(modality), goal: "first_5k", daysPerWeek: 3, heightCm: 175, bodyweightKg: 115 };
      const plan = buildCustomProgram(input, catalog);
      const runs = expandProgram(plan).flatMap((w) => w.days.flatMap((d) => d.exercises)).filter((x) => RUN_SLUGS.has(x.ex));
      expect(runs.length, modality).toBeGreaterThan(0);
      for (const x of runs) expect(x.notes, modality).toContain(RUN_SWAP_NOTE);
      expect(plan.description, modality).toContain("Build your aerobic engine with zone 2, intervals and run/walk.");
      expect(plan.description, modality).not.toContain("Build your aerobic engine with zone 2 and intervals.");
    }
  });

  it("a low-impact conditioning second goal on a bike has no strides on its deload or test intervals", () => {
    const a = answers("build_strength", { daysPerWeek: 4, equipment: ["bodyweight", "bike"], secondaryGoal: "improve_conditioning", lowImpact: true });
    const notes = allExercises(a).map((x) => x.notes ?? "").join("\n");
    expect(notes).not.toMatch(/\bStrides\b/);
    expect(notes).toContain("Short pickups");
  });
});

describe("combat S&C 2 focus names only what the session kept (LIV-4, pre-existing)", () => {
  const ROT = ["medicine-ball-scoop-toss", "medicine-ball-rotational-throw", "landmine-rotation", "cable-woodchop", "pallof-press"];
  const PUNCH = ["medicine-ball-shot-put", "landmine-press", "push-up", "dumbbell-bench-press"];
  const LEG = ["bulgarian-split-squat", "reverse-lunge", "step-up", "goblet-squat"];
  const GLY = ["air-bike-sprint", "bike-intervals", "rowing-intervals", "running-intervals", "battle-rope-waves", "burpee", "mountain-climber"];

  it("at every session length, with and without low impact, each named part is in the day", () => {
    let checked = 0;
    let short = 0;
    for (const lowImpact of [false, true])
      for (const sessionMinutes of [30, 45, 60, 75])
        for (const daysPerWeek of [3, 4, 5])
          for (const equipment of SETUPS) {
            const plan = buildCustomProgram(starterProgramInput(answers("combat_sports", { lowImpact, sessionMinutes, daysPerWeek, equipment })), catalog);
            for (const w of expandProgram(plan))
              for (const d of w.days) {
                if (!d.name.startsWith(`${MMA_SC_PREFIX} 2`)) continue;
                checked++;
                const slugs = d.exercises.map((x) => x.ex);
                const focus = d.focus ?? "";
                const label = `${lowImpact ? "low impact " : ""}${sessionMinutes}m ${d.name}: ${focus} [${slugs.join(",")}]`;
                expect(/rotational/i.test(focus), label).toBe(slugs.some((s) => ROT.includes(s)));
                expect(/punch/i.test(focus), label).toBe(slugs.some((s) => PUNCH.includes(s)));
                expect(/single-leg/i.test(focus), label).toBe(slugs.some((s) => LEG.includes(s)));
                expect(/glycolytic/i.test(focus), label).toBe(slugs.some((s) => GLY.includes(s)));
                if (!/rotational/i.test(focus)) short++;
              }
          }
    expect(checked).toBeGreaterThan(100);
    // The short sessions that cut the rotational work were checked too.
    expect(short).toBeGreaterThan(0);
  });

  it("a 30-minute session that keeps split squats and sprints says so", () => {
    const plan = buildCustomProgram(starterProgramInput(answers("combat_sports", { sessionMinutes: 30 })), catalog);
    const day = expandProgram(plan)[0]!.days.find((d) => d.name.startsWith(`${MMA_SC_PREFIX} 2`))!;
    expect(day.exercises.map((x) => x.ex)).toEqual(["bulgarian-split-squat", "air-bike-sprint"]);
    expect(day.focus).toBe("Single-leg strength, then glycolytic intervals");
  });

  it("a full-length session keeps the original wording (the control)", () => {
    const plan = buildCustomProgram(starterProgramInput(answers("combat_sports", { sessionMinutes: 75 })), catalog);
    const day = expandProgram(plan)[0]!.days.find((d) => d.name.startsWith(`${MMA_SC_PREFIX} 2`))!;
    expect(day.focus).toBe("Rotational and punch power, single-leg strength, then glycolytic intervals");
  });
});
