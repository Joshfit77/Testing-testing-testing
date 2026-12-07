import { EXERCISES } from "@/data/exercises";
import { PROGRAMS, programDayMinutes } from "@/data/programs";
import { isListedProgram } from "@/data/program-retirements";
import * as recommendations from "@/lib/coach/program-recommendations";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { EQUIPMENT_PHRASES, isExerciseAvailable } from "@/lib/domain/equipment-rule";
import { sessionLengthLabel, sessionMinutesRange } from "@/lib/domain/program-catalog";
import { expandProgram } from "@/lib/domain/program-expansion";
import { recommendPrograms, type GeneratorAnswers } from "@/lib/domain/program-generator";
import { SESSION_MINUTES } from "@/lib/domain/starter-program";
import { EXPERIENCE_LEVELS, PRIMARY_GOALS, type Difficulty, type Equipment, type Plan } from "@/lib/domain/types";

/**
 * Phase 5, QC-3: what the coach is told about the training programs it may recommend.
 * - Among programs with the same score, ones the member's equipment allows now come first, so the coach's eight can lack a
 *   program for the member's goal that the alphabet used to let in. When none of the eight is for it, the highest-ranked
 *   program that is comes ninth, so the coach can say what it would take instead of not knowing it exists.
 * - Each program says what it asks beyond the member's answers, from the checks behind the score: equipment they lack (how
 *   many of its exercises and sessions their equipment allows, and the fewest items on its list that would allow all of
 *   it), a level above theirs, more sessions a week than the days they train (the calendar and any reminders follow the
 *   program's own days) and, when they asked for low impact, a program that isn't low impact, with its explosive
 *   exercises (a library program keeps them as written: nothing in the app leaves them out). The note asks the coach to
 *   say so only when a listed program asks one of these.
 * - Session length is each session's own estimate, as the library's cards show it, and a program their plan doesn't
 *   include is marked (a legacy Plus plan includes the library but not its Pro programs).
 */

const { LOW_IMPACT_NOTE, prescribedExercises, programRecommendationsForCoach, TELL_THEM } = recommendations;
const library = PROGRAMS.filter((p) => p.category !== "custom" && isListedProgram(p.slug));
const bySlug = new Map(library.map((p) => [p.slug, p]));
const EXERCISE = new Map(EXERCISES.map((e) => [e.slug, e]));
const ITEM = new Map(Object.entries(EQUIPMENT_PHRASES).map(([item, phrase]) => [phrase, item as Equipment]));
const RANK: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const LEVEL_RANK: Record<GeneratorAnswers["experience"], number> = { new: 0, beginner: 0, intermediate: 1, advanced: 2 };
const kit = (label: string) => [...EQUIPMENT_PRESETS.find((p) => p.label === label)!.items];
const answersFor = (o: Partial<GeneratorAnswers> = {}): GeneratorAnswers => ({
  primary_goal: "build_strength",
  experience: "intermediate",
  days_per_week: 4,
  session_minutes: 60,
  equipment: ["bodyweight"],
  preferred_types: [],
  ...o,
});
type Listed = {
  slug: string;
  level: Difficulty;
  sessions_per_week: number;
  session_length: string;
  why_it_fits: string[];
  not_included_in_their_plan?: true;
  equipment_they_lack?: { their_equipment_allows?: string; sessions_they_could_do_as_written?: string; needs_equipment_they_lack: string[] };
  levels_above_theirs?: number;
  sessions_beyond_their_days_per_week?: number;
  not_a_low_impact_program?: true;
  explosive_exercises?: string[];
  listed_because?: string;
};
const coachFor = (answers: GeneratorAnswers, plan: Plan = "pro") => programRecommendationsForCoach({ answers, plan, activeProgram: null, activeHabitPrograms: [] });
const listFor = (answers: GeneratorAnswers, plan: Plan = "pro") => coachFor(answers, plan).training_programs as Listed[];
const forGoal = (slug: string, goal: GeneratorAnswers["primary_goal"]) => bySlug.get(slug)!.goals.includes(goal);
const id = (a: GeneratorAnswers) => `${a.primary_goal}/${a.experience}/${a.equipment.join("+")}/${a.days_per_week}d/${a.session_minutes}m/${a.preferred_types.join("+")}`;
const BASE_NOTE = "Ranked by the app from the athlete's onboarding answers. Recommend only from these lists; weigh their history, limitations and recovery from your context too.";

/** Every answer onboarding allows with an equipment preset and the given training styles. */
function* everyAnswer(preferred_types: GeneratorAnswers["preferred_types"] = [], minutes: readonly number[] = SESSION_MINUTES) {
  for (const primary_goal of PRIMARY_GOALS)
    for (const experience of EXPERIENCE_LEVELS)
      for (const preset of EQUIPMENT_PRESETS)
        for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
          for (const session_minutes of minutes) yield answersFor({ primary_goal, experience, days_per_week, session_minutes, equipment: [...preset.items], preferred_types });
}

// Each check over every answer ranks the library a few thousand times.
const LONG = 120_000;

describe("the coach's program list always has a program for the member's goal when the library has one (Phase 5, QC-3)", () => {
  it("puts the highest-ranked program for the goal ninth when none of the eight is for it, and leaves the eight as ranked", { timeout: LONG }, () => {
    // Measured at no cost over these 3,584 answers: the eight lacked a program for the goal in 360 of them at 559650b6
    // (280 for combat sports) and in 392 with the ranking change alone, though the library has programs for every goal.
    const problems: string[] = [];
    let checked = 0;
    let ninth = 0;
    for (const answers of everyAnswer()) {
      checked++;
      const list = listFor(answers);
      const goal = answers.primary_goal;
      if (list.slice(0, 8).some((p) => forGoal(p.slug, goal))) {
        if (list.length !== 8) problems.push(`${id(answers)}: ${list.length} programs although the eight have one for the goal`);
        if (list.some((p) => p.listed_because)) problems.push(`${id(answers)}: listed_because without a ninth program`);
        if (checked % 7 === 0) {
          const all = recommendPrograms(answers, library, "pro", prescribedExercises);
          if (list.map((p) => p.slug).join() !== all.slice(0, 8).map((r) => r.slug).join()) problems.push(`${id(answers)}: the eight are not the ranking's first eight`);
        }
        continue;
      }
      const all = recommendPrograms(answers, library, "pro", prescribedExercises);
      if (list.slice(0, 8).map((p) => p.slug).join() !== all.slice(0, 8).map((r) => r.slug).join()) problems.push(`${id(answers)}: the eight are not the ranking's first eight`);
      const best = all.findIndex((r) => forGoal(r.slug, goal));
      if (best < 0) {
        if (list.length !== 8) problems.push(`${id(answers)}: ${list.length} programs though the library has none for the goal`);
        continue;
      }
      ninth++;
      if (list.length !== 9 || list[8]!.slug !== all[best]!.slug) problems.push(`${id(answers)}: expected ${all[best]!.slug} ninth, got ${list[8]?.slug ?? "nothing"}`);
      else if (list[8]!.listed_because !== `None of the 8 above is for their primary goal; this is the highest-ranked program for it (${best + 1} of ${all.length}).`)
        problems.push(`${id(answers)}: listed_because ${list[8]!.listed_because}`);
    }
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThan(3000);
    expect(ninth).toBeGreaterThan(300);
  });

  it("shows a member with no equipment who trains one day a week the closest program for building muscle, with what it needs", () => {
    // None of the eight is for building muscle. With the ranking change alone, the two programs for it that the alphabet
    // had let in (barbell-strength-foundations and bench-press-specialist, neither of which they could do) dropped out and
    // nothing for their goal was left. Of the programs for it, this one's exercises their equipment allows most of.
    const list = listFor(answersFor({ primary_goal: "build_muscle", experience: "intermediate", days_per_week: 1, session_minutes: 45, equipment: kit("Bodyweight only") }));
    expect(list).toHaveLength(9);
    expect(list.slice(0, 8).some((p) => forGoal(p.slug, "build_muscle"))).toBe(false);
    expect(list[8]).toMatchObject({
      slug: "calisthenics-foundations",
      session_length: "30–45 min",
      equipment_they_lack: { their_equipment_allows: "8 of its 11 exercises", sessions_they_could_do_as_written: "0 of its 24", needs_equipment_they_lack: ["a pull-up bar", "a resistance band"] },
      sessions_beyond_their_days_per_week: 2,
    });
    expect(list[8]!.listed_because).toMatch(/^None of the 8 above is for their primary goal; this is the highest-ranked program for it \(9 of \d+\)\.$/);
  });
});

describe("the coach is told what a program asks beyond the member's answers (Phase 5, QC-3)", () => {
  // Worked out here from the catalog and each program's weeks, not with the code under test.
  const own = (slug: string) => prescribedExercises(slug).filter((e) => isExerciseAvailable(e, bySlug.get(slug)!.equipment));
  const sessionsOf = (slug: string) => expandProgram(bySlug.get(slug)!).flatMap((w) => w.days.map((d) => d.exercises.map((e) => e.ex)));
  // Conditioning drills that jump, land or sprint on foot: low impact leaves them out too (QC-3 follow-up), so the coach's
  // list names them alongside the plyometric and power exercises.
  const onFootImpact = new Set(["burpee", "sprawl", "jump-rope", "agility-ladder-drills", "pro-agility-shuttle", "t-drill", "three-cone-drill", "reactive-mirror-drill"]);
  const explosiveOf = (slug: string) =>
    prescribedExercises(slug).flatMap((e) => {
      const x = EXERCISE.get(e.slug)!;
      return x.lowImpact || (x.category !== "plyometric" && x.pattern !== "power" && !onFootImpact.has(x.slug)) ? [] : [x.name];
    });
  const expectedCache = new Map<string, { allowed: number; total: number; asWritten: string }>();
  const expected = (slug: string, equipment: Equipment[]) => {
    const key = `${slug}|${equipment.join(",")}`;
    if (!expectedCache.has(key)) {
      const exercises = own(slug);
      const blocked = new Set(exercises.filter((e) => !isExerciseAvailable(e, equipment)).map((e) => e.slug));
      const sessions = sessionsOf(slug);
      const doable = sessions.filter((s) => !s.some((ex) => blocked.has(ex))).length;
      expectedCache.set(key, { allowed: exercises.length - blocked.size, total: exercises.length, asWritten: `${doable} of its ${sessions.length}` });
    }
    return expectedCache.get(key)!;
  };
  const namedCache = new Map<string, string | null>();
  /** Index lists: fewer first, then the one whose first differing index is lower. */
  const before = (a: number[], b: number[]) => {
    if (a.length !== b.length) return a.length < b.length;
    const k = a.findIndex((v, i) => v !== b[i]);
    return k >= 0 && a[k]! < b[k]!;
  };
  /**
   * Why the items named aren't the fewest on the program's list that allow every exercise its list allows (of sets as few,
   * the first in its order), or null when they are. Every set of the items on its list they lack is tried.
   */
  const namedProblem = (slug: string, equipment: Equipment[], named: string[]) => {
    const key = `${slug}|${equipment.join(",")}|${named.join(",")}`;
    if (!namedCache.has(key)) {
      const items = named.map((n) => ITEM.get(n));
      const owned = new Set<Equipment>([...equipment, "bodyweight", "mat"]);
      const enough = (extra: Equipment[]) => own(slug).every((e) => isExerciseAvailable(e, [...equipment, ...extra]));
      const lacking = bySlug.get(slug)!.equipment.filter((i) => !owned.has(i));
      const at = (items as Equipment[]).map((i) => lacking.indexOf(i));
      let problem: string | null = null;
      if (!named.length) problem = "nothing named";
      else if (items.some((i) => !i || owned.has(i) || !bySlug.get(slug)!.equipment.includes(i))) problem = `names an item they have or that isn't on its list: ${named.join(", ")}`;
      else if (at.some((v, k) => k > 0 && v <= at[k - 1]!)) problem = `not in the order of its list: ${named.join(", ")}`;
      else if (!enough(items as Equipment[])) problem = `not enough: ${named.join(", ")}`;
      else
        for (let m = 0; m < 2 ** lacking.length && !problem; m++) {
          const idx = lacking.map((_, i) => i).filter((i) => m & (2 ** i));
          if (before(idx, at) && enough(idx.map((i) => lacking[i]!))) problem = `${named.join(", ")} named, but ${idx.map((i) => EQUIPMENT_PHRASES[lacking[i]!]).join(", ") || "nothing"} would do`;
        }
      namedCache.set(key, problem);
    }
    return namedCache.get(key)!;
  };

  /** Checks every listed program's fields against the member's answers; returns how often each field was seen. */
  const checkAll = (answersList: Iterable<GeneratorAnswers>, problems: string[]) => {
    const seen = { lack: 0, above: 0, extra: 0, plain: 0, notLowImpact: 0, explosive: 0 };
    for (const answers of answersList) {
      const lowImpact = answers.preferred_types.includes("low_impact");
      for (const p of listFor(answers)) {
        const where = `${id(answers)} ${p.slug}`;
        const program = bySlug.get(p.slug)!;
        const { allowed, total, asWritten } = expected(p.slug, answers.equipment);
        const lack = p.equipment_they_lack;
        if (allowed === total) {
          if (lack) problems.push(`${where}: equipment_they_lack on a program their equipment allows`);
          if (!p.why_it_fits.includes("Works with your equipment")) problems.push(`${where}: allowed but not said to work with their equipment`);
        } else if (!lack) problems.push(`${where}: ${allowed} of ${total} exercises allowed and no equipment_they_lack`);
        else {
          seen.lack++;
          if (lack.their_equipment_allows !== `${allowed} of its ${total} exercises`) problems.push(`${where}: their_equipment_allows ${lack.their_equipment_allows}, expected ${allowed} of ${total}`);
          if (lack.sessions_they_could_do_as_written !== asWritten) problems.push(`${where}: sessions_they_could_do_as_written ${lack.sessions_they_could_do_as_written}, expected ${asWritten}`);
          const problem = namedProblem(p.slug, answers.equipment, lack.needs_equipment_they_lack);
          if (problem) problems.push(`${where}: ${problem}`);
          if (p.why_it_fits.includes("Works with your equipment")) problems.push(`${where}: said to work with their equipment`);
        }
        const above = Math.max(0, RANK[p.level] - LEVEL_RANK[answers.experience]);
        if ("levels_above_theirs" in p !== above > 0 || (p.levels_above_theirs ?? 0) !== above) problems.push(`${where}: levels_above_theirs ${p.levels_above_theirs}, expected ${above}`);
        if (above) seen.above++;
        const extra = Math.max(0, p.sessions_per_week - answers.days_per_week);
        if ("sessions_beyond_their_days_per_week" in p !== extra > 0 || (p.sessions_beyond_their_days_per_week ?? 0) !== extra)
          problems.push(`${where}: sessions_beyond_their_days_per_week ${p.sessions_beyond_their_days_per_week}, expected ${extra}`);
        if (extra) seen.extra++;
        const notLowImpact = lowImpact && !program.lowImpact;
        if ("not_a_low_impact_program" in p !== notLowImpact) problems.push(`${where}: not_a_low_impact_program ${p.not_a_low_impact_program}, expected ${notLowImpact}`);
        if (notLowImpact) seen.notLowImpact++;
        const explosive = notLowImpact ? explosiveOf(p.slug) : [];
        if (JSON.stringify(p.explosive_exercises ?? []) !== JSON.stringify(explosive))
          problems.push(`${where}: explosive_exercises ${JSON.stringify(p.explosive_exercises)}, expected ${JSON.stringify(explosive)}`);
        if ("exercises_left_out_of_low_impact_plans" in p) problems.push(`${where}: says exercises are left out of low-impact plans`);
        if (explosive.length) seen.explosive++;
        if (p.not_included_in_their_plan) problems.push(`${where}: not_included_in_their_plan on a Pro plan`);
        const length = sessionLengthLabel(sessionMinutesRange(programDayMinutes(p.slug) ?? [], program.sessionMinutes));
        if (p.session_length !== length) problems.push(`${where}: session_length ${p.session_length}, expected ${length}`);
        if (allowed === total && !above && !extra && !notLowImpact) seen.plain++;
      }
    }
    return seen;
  };

  it("names equipment they lack, a level above theirs and sessions beyond their week on exactly the programs that ask them", { timeout: LONG }, () => {
    const problems: string[] = [];
    const seen = checkAll(everyAnswer(), problems);
    expect(problems).toEqual([]);
    for (const kind of ["lack", "above", "extra", "plain"] as const) expect(seen[kind], kind).toBeGreaterThan(100);
    expect(seen.notLowImpact).toBe(0);
  });

  it("with low impact asked for, also marks every program that isn't low impact and names its explosive exercises", { timeout: LONG }, () => {
    const problems: string[] = [];
    const seen = checkAll(everyAnswer(["low_impact"], [30, 60]), problems);
    expect(problems).toEqual([]);
    for (const kind of ["lack", "above", "extra", "plain", "notLowImpact", "explosive"] as const) expect(seen[kind], kind).toBeGreaterThan(50);
  });

  it("tells the coach how little of a gym program a member with no equipment could do", () => {
    // The independent review's example: this program came first for an intermediate member with no equipment who wants to
    // build muscle, six 30-minute days a week, and the coach was told nothing about the equipment it needs.
    expect(recommendations.equipmentShortfall(bySlug.get("push-pull-legs-12-week")!, kit("Bodyweight only"))).toEqual({
      their_equipment_allows: "2 of its 38 exercises",
      sessions_they_could_do_as_written: "0 of its 72",
      needs_equipment_they_lack: ["a barbell", "a squat rack", "a bench", "dumbbells", "a cable machine", "a weight machine", "a pull-up bar"],
    });
  });

  it("names only the items on a program's list that its blocked exercises need", () => {
    // The member has a barbell and dumbbells but no rack, bench or pull-up bar: the barbell isn't named.
    expect(recommendations.equipmentShortfall(bySlug.get("barbell-strength-foundations")!, ["barbell", "dumbbell"])).toEqual({
      their_equipment_allows: "2 of its 7 exercises",
      sessions_they_could_do_as_written: "0 of its 36",
      needs_equipment_they_lack: ["a squat rack", "a bench", "a pull-up bar"],
    });
  });

  it("names one item, not both, where an exercise can be done with either", () => {
    // The independent reviews' examples. A weight machine alone allows all 24 exercises of this program for a home gym;
    // the cable machine was named too. Here dumbbells and a band allow everything; a bench was named too.
    const shortfall = (slug: string, label: string) => recommendations.equipmentShortfall(bySlug.get(slug)!, kit(label));
    expect(shortfall("powerbuilding-4-day", "Home gym")).toMatchObject({ their_equipment_allows: "20 of its 24 exercises", needs_equipment_they_lack: ["a weight machine"] });
    expect(shortfall("conjugate-4-day", "Home gym").needs_equipment_they_lack).toEqual(["a weight machine", "a sled", "an ab wheel"]);
    expect(shortfall("movement-quality-foundations", "Bodyweight only").needs_equipment_they_lack).toEqual(["dumbbells", "a resistance band"]);
    expect(shortfall("grappling-mat-endurance", "Bodyweight only").needs_equipment_they_lack).not.toContain("dumbbells");
  });

  it("names one item alone where it does for two exercises, not one item for each", () => {
    // Found by checking every equipment list a member could have (below): with a barbell, rack, bench, ab wheel and band,
    // this program's lat pulldown needs a cable machine or a weight machine, and its chest-supported row dumbbells (with
    // their bench) or a weight machine. A weight machine does for both; dumbbells and a cable machine were named.
    expect(recommendations.equipmentShortfall(bySlug.get("powerlifting-peaking-12-week")!, ["barbell", "rack", "bench", "ab_wheel", "band"])).toEqual({
      their_equipment_allows: "15 of its 17 exercises",
      sessions_they_could_do_as_written: "26 of its 48",
      needs_equipment_they_lack: ["a weight machine"],
    });
  });

  it("names the fewest items for every equipment list a member could have, on every program", { timeout: LONG }, () => {
    // Every set of the items that matter to each program: those on its list and every item its listed exercises can use.
    const problems: string[] = [];
    let checked = 0;
    for (const program of library) {
      const exercises = own(program.slug);
      const items = [...new Set<Equipment>([...program.equipment, ...exercises.flatMap((e) => e.equipment)])].filter((e) => e !== "bodyweight" && e !== "mat");
      expect(items.length, program.slug).toBeLessThanOrEqual(14);
      for (let m = 0; m < 2 ** items.length; m++) {
        const equipment = items.filter((_, i) => m & (2 ** i));
        if (exercises.every((e) => isExerciseAvailable(e, equipment))) continue;
        const problem = namedProblem(program.slug, equipment, recommendations.equipmentShortfall(program, equipment).needs_equipment_they_lack);
        if (problem) problems.push(`${program.slug} with ${equipment.join("+") || "nothing"}: ${problem}`);
        checked++;
      }
    }
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThan(20_000);
  });

  it("names the items on its list they don't have when none of a program's exercises is known", () => {
    expect(recommendations.equipmentShortfall({ slug: "not-a-library-program", equipment: ["barbell", "bench", "bodyweight", "mat"] }, ["dumbbell"])).toEqual({
      needs_equipment_they_lack: ["a barbell", "a bench"],
    });
  });

  it("asks the coach to tell the member only when a listed program asks something of them, and says the calendar follows the program's days", () => {
    expect(TELL_THEM).toBe(
      "If you suggest a program with equipment they lack, a level above theirs, more sessions a week than the days they train or, when they asked for low impact, one that isn't a low-impact program, say so; a program's sessions per week also set their calendar and any workout reminders they have on.",
    );
    expect(coachFor(answersFor()).note).toBe(`${BASE_NOTE} ${TELL_THEM}`);
    // A new member with a full gym, three 30-minute days and no style: none of the eight asks anything of them.
    const plain = coachFor(answersFor({ experience: "new", days_per_week: 3, session_minutes: 30, equipment: kit("Full gym") }));
    expect((plain.training_programs as Listed[]).some((p) => p.equipment_they_lack || p.levels_above_theirs || p.sessions_beyond_their_days_per_week || p.not_a_low_impact_program)).toBe(false);
    expect(plain.note).toBe(BASE_NOTE);
  });

  it("tells a member who asked for low impact which programs aren't, and names their explosive exercises, which they keep", () => {
    // Found by the fifth independent review: the coach was told these exercises are "left out of low-impact plans", but no
    // plan the app builds or starts leaves them out (the sign-up plan doesn't read training styles; a library program
    // starts as written), so it could tell a member their jumps would be dropped.
    expect(LOW_IMPACT_NOTE).toBe(
      "not_a_low_impact_program: the library doesn't mark it low impact. explosive_exercises: its jumps, throws and other explosive exercises, which stay in it as written unless they swap them.",
    );
    // Athletic performance with no equipment: the eight are low-impact, running and mobility programs; the program for
    // their goal comes ninth.
    const athletic = listFor(answersFor({ primary_goal: "athletic_performance", experience: "intermediate", days_per_week: 3, session_minutes: 45, equipment: kit("Bodyweight only"), preferred_types: ["low_impact"] }));
    // Its agility drills are named too, since low impact leaves them out of the plans the app builds (QC-3 follow-up).
    expect(athletic[8]).toMatchObject({
      slug: "agility-footwork",
      not_a_low_impact_program: true,
      explosive_exercises: [
        "Agility Ladder Drills",
        "Lateral Bound (Skater Jump)",
        "5-10-5 Pro Agility Shuttle",
        "Box Jump",
        "Pogo Jumps",
        "T-Drill",
        "Three-Cone (L) Drill",
        "Reactive Mirror Drill",
      ],
    });
    expect(athletic.find((p) => p.slug === "5k-training")).toMatchObject({ not_a_low_impact_program: true });
    expect(athletic.find((p) => p.slug === "5k-training")!.explosive_exercises).toBeUndefined();
    expect(athletic.find((p) => p.slug === "walk-to-run-beginner")!.not_a_low_impact_program).toBeUndefined();
    const combat = coachFor(answersFor({ primary_goal: "combat_sports", experience: "new", days_per_week: 2, session_minutes: 45, equipment: kit("Dumbbells only"), preferred_types: ["low_impact"] }));
    const listed = combat.training_programs as Listed[];
    expect(listed.slice(0, 8).every((p) => !p.not_a_low_impact_program)).toBe(true);
    expect(listed[8]).toMatchObject({ slug: "mma-off-camp-2-day", not_a_low_impact_program: true, explosive_exercises: ["Box Jump", "Medicine Ball Rotational Throw"] });
    expect(combat.note).toBe(`${BASE_NOTE} ${TELL_THEM} ${LOW_IMPACT_NOTE}`);
    // Without low impact asked for, the same member's note says nothing about it.
    const noStyle = coachFor(answersFor({ primary_goal: "combat_sports", experience: "new", days_per_week: 2, session_minutes: 45, equipment: kit("Dumbbells only") }));
    expect(noStyle.note).not.toContain(LOW_IMPACT_NOTE);
  });

  it("marks the programs a legacy Plus plan doesn't include, and none on Pro", () => {
    // Plus kept the program library but not its Pro programs; starting one is refused ("Structured programs are included
    // with Pro"). Before, a Plus member's coach was told only that their plan includes programs.
    const answers = answersFor({ primary_goal: "build_muscle", experience: "intermediate", equipment: kit("Full gym") });
    const plus = listFor(answers, "plus");
    expect(plus.some((p) => p.not_included_in_their_plan)).toBe(true);
    for (const p of plus) expect(Boolean(p.not_included_in_their_plan), p.slug).toBe(bySlug.get(p.slug)!.tier === "pro");
    expect(listFor(answers, "pro").some((p) => p.not_included_in_their_plan)).toBe(false);
    // Found by the fifth independent review: the top of a Plus member's result still said nothing was needed to start one.
    expect(coachFor(answers, "plus")).toMatchObject({
      plan_includes_programs: true,
      starting_requires: "Pro, for the programs marked not_included_in_their_plan (programs they started before keep working)",
    });
    expect(coachFor(answers, "pro")).toMatchObject({ plan_includes_programs: true, starting_requires: null });
    expect(coachFor(answers, "free")).toMatchObject({ plan_includes_programs: false, starting_requires: "Pro (programs they started before keep working)" });
  });

  it("gives each session's length as the library's card does, on the list and on the card for starting a program", () => {
    // The stored figure for this program is 55 minutes; its sessions run from 40 to 130.
    const p = bySlug.get("half-marathon-base-80-20")!;
    expect(p.sessionMinutes).toBe(55);
    const proposal = recommendations.buildProgramProposal(p.slug, "Base building.", { activeProgram: null, activeHabitPrograms: [] });
    expect(proposal.ok && proposal.proposal.summary).toBe(`${p.weeks} weeks · ${p.days.length} sessions a week · 40–130 min`);
    const listed = listFor(answersFor({ primary_goal: "improve_conditioning", experience: "intermediate", days_per_week: 4, session_minutes: 60, equipment: kit("Full gym"), preferred_types: ["cardio"] })).find((x) => x.slug === p.slug);
    expect(listed?.session_length).toBe("40–130 min");
  });
});
