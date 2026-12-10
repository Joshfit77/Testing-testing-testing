import { PROGRAMS, programDayMinutes } from "@/data/programs";
import { isListedProgram } from "@/data/program-retirements";
import { prescribedExercises, programRecommendationsForCoach } from "@/lib/coach/program-recommendations";
import { EQUIPMENT_PRESETS } from "@/lib/domain/equipment-presets";
import { sessionMinutesRange } from "@/lib/domain/program-catalog";
import { isExerciseAvailable, recommendPrograms, type GeneratorAnswers } from "@/lib/domain/program-generator";
import { EXPERIENCE_LEVELS, PRIMARY_GOALS, PROGRAM_TYPES, type Difficulty, type Equipment, type PrimaryGoal, type ProgramType } from "@/lib/domain/types";
import { SESSION_MINUTES } from "@/lib/domain/starter-program";

/**
 * Phase 5, QC-3: the coach recommends only from this ranking, so it has to read the member's experience, days and
 * session length, not just their goal, training styles and equipment. Until then every program at or below the
 * member's level scored the same and session length wasn't read, so ties were settled alphabetically: an advanced
 * lifter training for strength with a full gym, four days and 75 minutes was offered seven beginner programs and one
 * intermediate one.
 * The score itself is unchanged. Programs with the same score now come in this order: one for the goal that works with
 * the member's equipment and isn't above their level; one that isn't above their level; one that works with their
 * equipment, then one more of whose exercises it allows; the fewest days beyond their week; their level; then a level
 * just below theirs, a week close to theirs and a longest session that fits their time.
 */

const RANK: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const LEVEL_RANK: Record<GeneratorAnswers["experience"], number> = { new: 0, beginner: 0, intermediate: 1, advanced: 2 };

// Programs that differ only where a test says so; every one can be done with bodyweight.
const prog = (slug: string, o: { difficulty?: Difficulty; sessionMinutes?: number; days?: number; goals?: PrimaryGoal[]; types?: ProgramType[] } = {}) => ({
  slug,
  goals: o.goals ?? (["build_strength"] as PrimaryGoal[]),
  types: o.types ?? (["strength"] as ProgramType[]),
  equipment: ["bodyweight"] as Equipment[],
  difficulty: o.difficulty ?? "intermediate",
  tier: "pro" as const,
  days: Array.from({ length: o.days ?? 4 }, () => ({}) as never),
  sessionMinutes: o.sessionMinutes ?? 45,
});
const bodyweightOnly = () => [{ slug: "push-up", equipment: ["bodyweight"] as Equipment[] }];
// A program whose sessions take the given minutes (one a week each), with `stored` as its one stored figure.
const timed = (slug: string, minutes: number[], stored: number, o: Parameters<typeof prog>[1] = {}) => ({
  ...prog(slug, { ...o, days: minutes.length, sessionMinutes: stored }),
  days: minutes.map((m) => ({ minutes: m }) as never),
});
const member = (o: Partial<GeneratorAnswers> = {}): GeneratorAnswers => ({
  primary_goal: "build_strength",
  experience: "intermediate",
  days_per_week: 4,
  session_minutes: 60,
  equipment: ["bodyweight"],
  preferred_types: [],
  ...o,
});
const order = (answers: GeneratorAnswers, programs: ReturnType<typeof prog>[]) => recommendPrograms(answers, programs, "pro", bodyweightOnly).map((r) => r.slug);
// A program whose exercises need items the member doesn't have (made-up exercises, one per item).
const needing = (slug: string, items: Equipment[], o: Parameters<typeof prog>[1]) => ({ ...prog(slug, o), equipment: items });
const prescribedFor = (kits: Record<string, Equipment[]>) => (slug: string) =>
  kits[slug] ? kits[slug]!.map((item) => ({ slug: `made-up-${item}-exercise`, equipment: [item] })) : bodyweightOnly();

describe("program suggestions read the member's experience (Phase 5, QC-3)", () => {
  it("puts a program made for the member's level above an easier one that is otherwise the same", () => {
    // Named so that the alphabetical tie-break, which decided before, puts the easiest first.
    const three = [prog("a-beginner", { difficulty: "beginner" }), prog("b-intermediate", { difficulty: "intermediate" }), prog("c-advanced", { difficulty: "advanced" })];
    expect(order(member({ experience: "advanced" }), three)).toEqual(["c-advanced", "b-intermediate", "a-beginner"]);
    expect(order(member({ experience: "intermediate" }), three)).toEqual(["b-intermediate", "a-beginner", "c-advanced"]);
    const recs = recommendPrograms(member({ experience: "advanced" }), three, "pro", bodyweightOnly);
    expect(recs.find((r) => r.slug === "c-advanced")!.reasons).toContain("Suits your experience level");
    expect(recs.find((r) => r.slug === "a-beginner")!.reasons).not.toContain("Suits your experience level");
  });

  it("puts a week no longer than the member's before their level, because the calendar plans the program's own days", () => {
    // A version of this change that was never committed put their level first, on the view that a longer week only takes
    // longer. But the calendar, reminders, daily goals and missed-session prompts follow the program's own days per week
    // (src/server/services/schedule.ts), so a four-day program trained on three days shows a missed session every week.
    // Named so that the alphabet would put the longer week first.
    const levelLongerWeek = prog("a-intermediate-4", { difficulty: "intermediate", days: 4 });
    const easierWeekFits = prog("b-beginner-3", { difficulty: "beginner", days: 3 });
    expect(order(member({ experience: "intermediate", days_per_week: 3 }), [levelLongerWeek, easierWeekFits])).toEqual(["b-beginner-3", "a-intermediate-4"]);
    const advanced = [prog("a-advanced-5", { difficulty: "advanced", days: 5 }), prog("b-intermediate-4", { difficulty: "intermediate", days: 4 })];
    expect(order(member({ experience: "advanced", days_per_week: 4 }), advanced)).toEqual(["b-intermediate-4", "a-advanced-5"]);
  });

  it("still pushes harder programs down for new and beginner members, as before", () => {
    const three = [prog("a-advanced", { difficulty: "advanced" }), prog("b-intermediate", { difficulty: "intermediate" }), prog("c-beginner", { difficulty: "beginner" })];
    for (const experience of ["new", "beginner"] as const) expect(order(member({ experience }), three)).toEqual(["c-beginner", "b-intermediate", "a-advanced"]);
    // The score is the one at 559650b6: a point for a level at or below theirs, two off for a level above and four off for
    // two, so three and five points below a program at their level. A version of this change that was never committed
    // made the gaps two and four, which put more programs above a new member's level among the eight the coach sees.
    const scores = new Map(recommendPrograms(member({ experience: "new" }), three, "pro", bodyweightOnly).map((r) => [r.slug, r.score]));
    expect(scores.get("c-beginner")! - scores.get("b-intermediate")!).toBe(3);
    expect(scores.get("c-beginner")! - scores.get("a-advanced")!).toBe(5);
  });

  it("prefers sessions that fit the member's usual session length", () => {
    expect(order(member({ session_minutes: 30 }), [prog("a-long", { sessionMinutes: 60 }), prog("b-short", { sessionMinutes: 30 })])).toEqual(["b-short", "a-long"]);
    const recs = recommendPrograms(member({ session_minutes: 30 }), [prog("a-long", { sessionMinutes: 60 }), prog("b-short", { sessionMinutes: 30 })], "pro", bodyweightOnly);
    expect(recs.find((r) => r.slug === "b-short")!.reasons).toContain("30-minute sessions fit your time");
    expect(recs.find((r) => r.slug === "a-long")!.reasons.some((x) => x.includes("fit your time"))).toBe(false);
    // Both fit a 75-minute session: no preference between them.
    const both = recommendPrograms(member({ session_minutes: 75 }), [prog("a-long", { sessionMinutes: 60 }), prog("b-short", { sessionMinutes: 30 })], "pro", bodyweightOnly);
    expect(both[0]!.score).toBe(both[1]!.score);
    expect(both[0]!.fit).toBe(both[1]!.fit);
  });

  it("judges session length by a program's longest session, as the library's cards and filters do", () => {
    // Its one stored figure understated the longer days of 53 of the 64 programs, so the coach was told, for example,
    // that half-marathon-base-80-20's "55-minute sessions" fit a member's 60 minutes; its sessions run from 40 to 130.
    // Named so that the alphabet would put the understated program first.
    const understated = timed("a-understated", [30, 70], 30);
    const steady = timed("b-steady", [40, 45], 45);
    const answers = member({ days_per_week: 2, session_minutes: 45 });
    const recs = recommendPrograms(answers, [understated, steady], "pro", bodyweightOnly);
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-steady", "a-understated"]);
    expect(recs[0]!.reasons).toContain("45-minute sessions fit your time");
    expect(recs[1]!.reasons.some((x) => x.includes("fit your time"))).toBe(false);
    // A range wider than five minutes is said as a range, as on the card.
    const ranged = recommendPrograms(member({ days_per_week: 2, session_minutes: 60 }), [timed("c-range", [35, 50], 40)], "pro", bodyweightOnly);
    expect(ranged[0]!.reasons).toContain("Sessions of 35–50 minutes fit your time");
  });

  it("prefers a week closest to the days the member asked for, four at most for a new or beginner member", () => {
    const weeks = [prog("a-2", { days: 2, difficulty: "beginner" }), prog("b-3", { days: 3, difficulty: "beginner" }), prog("c-4", { days: 4, difficulty: "beginner" }), prog("d-6", { days: 6, difficulty: "beginner" })];
    expect(order(member({ experience: "beginner", days_per_week: 4 }), weeks)).toEqual(["c-4", "b-3", "a-2", "d-6"]);
    // Six days asked for by someone starting out: the app advises three or four (onboarding fittedSchedule).
    expect(order(member({ experience: "new", days_per_week: 6 }), weeks).slice(0, 2)).toEqual(["c-4", "b-3"]);
    expect(order(member({ experience: "advanced", days_per_week: 6 }), weeks.map((w) => ({ ...w, difficulty: "advanced" as const })))[0]).toBe("d-6");
    const says = (answers: GeneratorAnswers, slug: string) =>
      recommendPrograms(answers, weeks, "pro", bodyweightOnly)
        .find((r) => r.slug === slug)!
        .reasons.some((x) => x.includes("fits your schedule"));
    // A longer week than theirs is never said to fit their schedule (unchanged).
    expect(says(member({ days_per_week: 3 }), "c-4")).toBe(false);
    // Nor, for someone starting out who asked for more, a week longer than four; an experienced member's six days fit.
    expect(says(member({ experience: "new", days_per_week: 6 }), "c-4")).toBe(true);
    expect(says(member({ experience: "new", days_per_week: 6 }), "d-6")).toBe(false);
    expect(says(member({ experience: "advanced", days_per_week: 6 }), "d-6")).toBe(true);
  });

  it("keeps the goal ahead of level, days and session length together", () => {
    // The worst case for the program for the goal: easiest level, a week much shorter or a day longer than theirs, and
    // sessions too long. Named so that the alphabet would put the other goal first.
    const perfectButOtherGoal = prog("a-other", { goals: ["improve_conditioning"], difficulty: "advanced", days: 4, sessionMinutes: 30 });
    for (const days of [2, 5]) {
      const goalButPoorFit = prog("b-goal", { goals: ["build_strength"], difficulty: "beginner", days, sessionMinutes: 60 });
      expect(order(member({ experience: "advanced", days_per_week: 4, session_minutes: 30 }), [perfectButOtherGoal, goalButPoorFit])[0], `${days} days`).toBe("b-goal");
    }
  });

  it("keeps a program for the goal that misses one item of the member's equipment ahead of one for another goal that fits, however far below their level and whatever its session length, when its week is no longer than theirs", () => {
    // In a first version of this change (never committed) a program for another goal could come first on level, week
    // and session length alone: an intermediate member who wants strength with no equipment, one day a week and 30
    // minutes was offered a 5k running plan ahead of a bodyweight-and-band strength program.
    // Named so that the alphabet would put the other goal first.
    const otherGoalFits = prog("a-other", { goals: ["improve_conditioning"], difficulty: "advanced", days: 4, sessionMinutes: 30 });
    const answers = member({ experience: "advanced", days_per_week: 4, session_minutes: 30 });
    const goalMissingBand = needing("b-goal-band", ["band"], { goals: ["build_strength"], difficulty: "beginner", days: 2, sessionMinutes: 60 });
    const recs = recommendPrograms(answers, [otherGoalFits, goalMissingBand], "pro", prescribedFor({ "b-goal-band": ["band"] }));
    expect(recs.map((r) => r.slug)).toEqual(["b-goal-band", "a-other"]);
    expect(recs[0]!.reasons).not.toContain("Works with your equipment");
    expect(recs[1]!.reasons).toContain("Works with your equipment");
    // With a week longer than theirs it loses the week's point, and the program for another goal that fits comes first,
    // as at 559650b6.
    const longerWeek = needing("b-goal-band", ["band"], { goals: ["build_strength"], difficulty: "beginner", days: 5, sessionMinutes: 60 });
    expect(recommendPrograms(answers, [otherGoalFits, longerWeek], "pro", prescribedFor({ "b-goal-band": ["band"] })).map((r) => r.slug)).toEqual(["a-other", "b-goal-band"]);
    // So does one a level above theirs: it scores 1.5 (4 for the goal, 1.5 off for the item, 2 off for the level, 1 for the
    // week) against 4 for the program for another goal that fits, as at 559650b6.
    const intermediateMember = member({ experience: "intermediate", days_per_week: 4, session_minutes: 30 });
    const aboveLevel = needing("b-goal-band", ["band"], { goals: ["build_strength"], difficulty: "advanced", days: 2, sessionMinutes: 60 });
    const above = recommendPrograms(intermediateMember, [prog("a-other", { goals: ["improve_conditioning"], difficulty: "intermediate", days: 4 }), aboveLevel], "pro", prescribedFor({ "b-goal-band": ["band"] }));
    expect(above.map((r) => [r.slug, r.score])).toEqual([["a-other", 4], ["b-goal-band", 1.5]]);
  });

  it("puts a program for the goal that works with the member's equipment ahead of one for another goal with the same score", () => {
    // With low impact asked for, a low-impact program for another goal scores as much as one for the goal (two points for
    // the style and two for low impact). In a version of this change that was never committed its shorter week and
    // sessions then put it first: a new member who wants to build muscle with a band and a pull-up bar, one 30-minute day
    // a week, was offered a flexibility routine ahead of a calisthenics program.
    const otherGoalLowImpact = { ...prog("a-mobility", { goals: ["mobility"], types: ["low_impact"], difficulty: "beginner", days: 4, sessionMinutes: 20 }), lowImpact: true };
    const forGoal = prog("b-muscle", { goals: ["build_muscle"], types: ["strength"], difficulty: "beginner", days: 3, sessionMinutes: 45 });
    const answers = member({ primary_goal: "build_muscle", experience: "new", days_per_week: 1, session_minutes: 30, preferred_types: ["low_impact"] });
    const recs = recommendPrograms(answers, [otherGoalLowImpact, forGoal], "pro", bodyweightOnly);
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-muscle", "a-mobility"]);
  });

  it("puts a program that works with the member's equipment ahead of one that doesn't with the same score, even one made for their level", () => {
    // In a version of this change that was never committed, the level decided this tie: an intermediate member who wants
    // to build muscle with no equipment, six 30-minute days and hypertrophy as their style was offered a 12-week gym
    // push-pull-legs program, only 2 of whose 38 exercises their equipment allows. At 559650b6 the alphabet decided it.
    // Named so that both the alphabet and the level would put the gym program first.
    const gymForGoal = needing("a-goal-gym", ["barbell", "cable", "machine"], { goals: ["build_muscle"], types: ["hypertrophy"], difficulty: "intermediate", days: 6 });
    const otherGoalFits = prog("b-other", { goals: ["improve_conditioning"], types: ["cardio"], difficulty: "beginner", days: 6 });
    const answers = member({ primary_goal: "build_muscle", experience: "intermediate", days_per_week: 6, session_minutes: 30, preferred_types: ["hypertrophy"] });
    const recs = recommendPrograms(answers, [gymForGoal, otherGoalFits], "pro", prescribedFor({ "a-goal-gym": ["barbell", "cable", "machine"] }));
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-other", "a-goal-gym"]);
  });

  it("doesn't put a program above the member's level ahead that way", () => {
    // A program for the goal one level above theirs that fits scores as much as one at their level for the goal that
    // misses two items and matches their style. The one made for their level comes first: missing equipment can be made
    // up with swaps, a harder program can't, and a harder one never comes first for a new member.
    const atLevelMissingTwo = needing("b-goal-kit", ["band", "kettlebell"], { types: ["strength"], difficulty: "beginner", days: 4 });
    const harderFits = prog("a-goal-harder", { types: ["home"], difficulty: "intermediate", days: 4 });
    const answers = member({ experience: "new", preferred_types: ["strength"] });
    const recs = recommendPrograms(answers, [harderFits, atLevelMissingTwo], "pro", prescribedFor({ "b-goal-kit": ["band", "kettlebell"] }));
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-goal-kit", "a-goal-harder"]);
  });

  it("puts a program for another goal that fits first when the goal's program misses two items, whatever the level, week and session length (unchanged)", () => {
    const goalMissingTwo = needing("a-goal-kit", ["band", "kettlebell"], { goals: ["build_strength"], difficulty: "advanced", days: 4, sessionMinutes: 30 });
    const otherGoalFits = prog("b-other", { goals: ["improve_conditioning"], difficulty: "beginner", days: 2, sessionMinutes: 60 });
    const recs = recommendPrograms(member({ experience: "advanced", days_per_week: 4, session_minutes: 30 }), [goalMissingTwo, otherGoalFits], "pro", prescribedFor({ "a-goal-kit": ["band", "kettlebell"] }));
    expect(recs.map((r) => r.slug)).toEqual(["b-other", "a-goal-kit"]);
  });

  it("puts a program more of whose exercises the member's equipment allows first when neither is wholly allowed, before the fewer extra days", () => {
    // Found by the independent re-review: with the fewest extra days deciding, a new member who wants athletic
    // performance with no equipment, two days a week, was offered mma-off-camp-2-day (3 of its 10 exercises allowed)
    // first instead of agility-footwork (12 of 14). Named so that the alphabet and the extra days would put the program
    // they could do less of first; both miss the band, so both score the same.
    const exercises: Record<string, { slug: string; equipment: Equipment[] }[]> = {
      "a-less": [{ slug: "band-1", equipment: ["band"] }, { slug: "band-2", equipment: ["band"] }, { slug: "floor-1", equipment: ["bodyweight"] }],
      "b-more": [{ slug: "band-3", equipment: ["band"] }, { slug: "floor-2", equipment: ["bodyweight"] }, { slug: "floor-3", equipment: ["bodyweight"] }],
    };
    const less = needing("a-less", ["bodyweight", "band"], { days: 4 });
    const more = needing("b-more", ["bodyweight", "band"], { days: 5 });
    const recs = recommendPrograms(member({ days_per_week: 3 }), [less, more], "pro", (slug) => exercises[slug] ?? bodyweightOnly());
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-more", "a-less"]);
  });

  it("puts a program made for the member's level first among equal scores, even when an easier one has a closer week and shorter sessions", () => {
    // Found by the independent re-review: the week (up to 1) and session length (up to 0.5) could outweigh the level's
    // 1.5, though the ranking's description says a program made for their level counts most. Named so that the alphabet
    // would put the easier program first.
    const easier = prog("a-easier", { difficulty: "beginner", days: 4, sessionMinutes: 45 });
    const atLevel = prog("b-level", { difficulty: "intermediate", days: 2, sessionMinutes: 75 });
    const recs = recommendPrograms(member({ experience: "intermediate", days_per_week: 4, session_minutes: 60 }), [easier, atLevel], "pro", bodyweightOnly);
    expect(recs[0]!.score).toBe(recs[1]!.score);
    expect(recs.map((r) => r.slug)).toEqual(["b-level", "a-easier"]);
    expect(recs[0]!.reasons).toContain("Suits your experience level");
  });

  it("counts every day beyond the member's week against a program", () => {
    // A week one or two days longer than theirs loses the week's point (as at 559650b6), so a program made for an easier
    // level whose week fits comes first.
    const levelFiveDays = prog("a-intermediate-5", { difficulty: "intermediate", days: 5 });
    const easierThreeDays = prog("b-beginner-3", { difficulty: "beginner", days: 3 });
    for (const days_per_week of [3, 4]) expect(order(member({ experience: "intermediate", days_per_week }), [levelFiveDays, easierThreeDays])).toEqual(["b-beginner-3", "a-intermediate-5"]);
    // When neither fits their week, the fewer extra days the better, before their level.
    expect(order(member({ experience: "intermediate", days_per_week: 2 }), [levelFiveDays, easierThreeDays])).toEqual(["b-beginner-3", "a-intermediate-5"]);
    // The longer the week, the further down (named so that the alphabetical tie-break would put the longest first).
    const weeks = [prog("a-7", { days: 7 }), prog("b-6", { days: 6 }), prog("c-5", { days: 5 })];
    expect(order(member({ days_per_week: 3 }), weeks)).toEqual(["c-5", "b-6", "a-7"]);
  });
});

describe("the coach's list from the real library (Phase 5, QC-3)", () => {
  const library = PROGRAMS.filter((p) => p.category !== "custom" && isListedProgram(p.slug));
  const level = (slug: string) => library.find((p) => p.slug === slug)!.difficulty;
  const kit = (label: string) => [...EQUIPMENT_PRESETS.find((p) => p.label === label)!.items];
  const listFor = (answers: GeneratorAnswers) => programRecommendationsForCoach({ answers, plan: "pro", activeProgram: null, activeHabitPrograms: [] }).training_programs;
  const fitsCache = new Map<string, boolean>();
  const fits = (slug: string, equipment: Equipment[]) => {
    const key = `${slug}|${[...equipment].sort().join(",")}`;
    if (!fitsCache.has(key)) {
      const p = library.find((x) => x.slug === slug)!;
      fitsCache.set(key, prescribedExercises(slug).every((e) => !isExerciseAvailable(e, p.equipment) || isExerciseAvailable(e, equipment)));
    }
    return fitsCache.get(key)!;
  };
  const goalsOf = new Map(library.map((p) => [p.slug, p.goals as readonly PrimaryGoal[]]));
  // Each check over the whole library calls the ranking a few thousand times.
  const LONG = 60_000;

  it("offers an advanced lifter programs made for advanced lifters first", () => {
    const list = listFor(member({ experience: "advanced", days_per_week: 4, session_minutes: 75, equipment: kit("Full gym") }));
    expect(level(list[0]!.slug)).toBe("advanced");
    // Before Phase 5, QC-3 seven of the eight were beginner programs.
    expect(list.filter((p) => p.level === "beginner").length).toBeLessThanOrEqual(2);
  });

  it("offers an intermediate lifter an intermediate program first", () => {
    const list = listFor(member({ primary_goal: "build_muscle", experience: "intermediate", days_per_week: 4, session_minutes: 60, equipment: kit("Full gym") }));
    expect(list[0]!.level).toBe("intermediate");
    expect(list[0]!.sessions_per_week).toBe(4);
  });

  const longest = (slug: string) => sessionMinutesRange(programDayMinutes(slug) ?? [], library.find((p) => p.slug === slug)!.sessionMinutes).max;

  it("offers a member with 30 minutes programs that fit 30 minutes first", () => {
    const list = listFor(member({ primary_goal: "lose_fat", experience: "intermediate", days_per_week: 3, session_minutes: 30, equipment: kit("Dumbbells only") }));
    expect(longest(list[0]!.slug)).toBeLessThanOrEqual(30);
  });

  it("never tells a member that sessions fit their time when the program's longest session is longer", { timeout: LONG }, () => {
    // The independent re-review found the claim wrong for about a quarter of the programs given it, judged by the stored
    // figure. Checked here with one training style, which most members choose, over every preset answer.
    const wrong: string[] = [];
    let claims = 0;
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of EXPERIENCE_LEVELS)
        for (const preset of EQUIPMENT_PRESETS)
          for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
            for (const session_minutes of SESSION_MINUTES) {
              const answers = member({ primary_goal, experience, days_per_week, session_minutes, equipment: [...preset.items], preferred_types: ["strength"] });
              for (const r of recommendPrograms(answers, library, "pro", prescribedExercises).slice(0, 8))
                if (r.reasons.some((x) => x.includes("fit your time"))) {
                  claims++;
                  if (longest(r.slug) > session_minutes) wrong.push(`${primary_goal}/${experience}/${preset.label}/${days_per_week}d/${session_minutes}m ${r.slug}: longest ${longest(r.slug)}`);
                }
            }
    expect(claims).toBeGreaterThan(5000);
    expect(wrong).toEqual([]);
  });

  it("offers a new member with no equipment who wants athletic performance the program they can do most of", () => {
    // The independent re-review's example: two days a week, athletic as their style. Both programs score the same and
    // neither is wholly allowed.
    const recs = recommendPrograms(member({ primary_goal: "athletic_performance", experience: "new", days_per_week: 2, equipment: kit("Bodyweight only"), preferred_types: ["athletic"] }), library, "pro", prescribedExercises);
    expect(recs.slice(0, 2).map((r) => r.slug)).toEqual(["agility-footwork", "mma-off-camp-2-day"]);
    expect(recs[0]!.score).toBe(recs[1]!.score);
  });

  it("offers a program the member's equipment allows first when one scores as much as a program it barely allows", () => {
    // Found by the independent review of a version of this change that was never committed, which offered these first:
    // push-pull-legs-12-week (2 of its 38 exercises allowed), advanced-bodybuilding-5-day (2 of 36) and mma-off-camp-2-day
    // (3 of 10).
    const cases: [GeneratorAnswers, string][] = [
      [member({ primary_goal: "build_muscle", experience: "intermediate", days_per_week: 6, session_minutes: 30, equipment: kit("Bodyweight only"), preferred_types: ["hypertrophy"] }), "push-pull-legs-12-week"],
      [member({ primary_goal: "build_muscle", experience: "advanced", days_per_week: 1, session_minutes: 45, equipment: kit("Bodyweight only"), preferred_types: ["hypertrophy"] }), "advanced-bodybuilding-5-day"],
      [member({ primary_goal: "athletic_performance", experience: "new", days_per_week: 1, session_minutes: 45, equipment: kit("Bodyweight only"), preferred_types: ["mma"] }), "mma-off-camp-2-day"],
    ];
    for (const [answers, before] of cases) {
      const recs = recommendPrograms(answers, library, "pro", prescribedExercises);
      expect(recs[0]!.slug, before).not.toBe(before);
      expect(fits(recs[0]!.slug, answers.equipment), before).toBe(true);
    }
  });

  it("lists a program made for the member's level whenever one fits their goal, equipment and week, with sessions at most 10 minutes longer than theirs (no training styles chosen)", { timeout: LONG }, () => {
    // Before Phase 5, QC-3 there were 52 such answers (with a week up to a day longer) whose list had no program at their
    // level (all intermediate or advanced members). Not covered: a program whose week is longer than theirs, or whose
    // sessions are 15 minutes or more longer, such as the 5-day, 65-minute physique contest prep for an advanced member
    // who wants to lose fat in 45 minutes, 3 or 4 days a week.
    const misses: string[] = [];
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of EXPERIENCE_LEVELS)
        for (const preset of EQUIPMENT_PRESETS)
          for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
            for (const session_minutes of SESSION_MINUTES) {
              const answers = member({ primary_goal, experience, days_per_week, session_minutes, equipment: [...preset.items] });
              const atLevel = library.filter((p) => p.goals.includes(primary_goal) && RANK[p.difficulty] === LEVEL_RANK[experience] && fits(p.slug, answers.equipment));
              if (!atLevel.some((p) => p.days.length <= days_per_week && p.sessionMinutes <= session_minutes + 10)) continue;
              const list = recommendPrograms(answers, library, "pro", prescribedExercises).slice(0, 8);
              if (!list.some((r) => atLevel.some((p) => p.slug === r.slug))) misses.push(`${primary_goal}/${experience}/${preset.label}/${days_per_week}d/${session_minutes}m`);
            }
    expect(misses).toEqual([]);
  });

  it("never puts a program for another goal first when one for their goal at or below their level fits their equipment, or misses a single item of it with a week no longer than theirs (no training styles chosen)", { timeout: LONG }, () => {
    // A first version of this change (never committed) broke it for 108 of these answers, and the code before it
    // (559650b6) for 32 (measured at no cost, with any week for the program missing an item).
    const misses: string[] = [];
    let checked = 0;
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of EXPERIENCE_LEVELS)
        for (const preset of EQUIPMENT_PRESETS)
          for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
            for (const session_minutes of SESSION_MINUTES) {
              const equipment = [...preset.items];
              const owned = new Set<Equipment>([...equipment, "bodyweight", "mat"]);
              const forGoal = library.filter(
                (p) =>
                  p.goals.includes(primary_goal) &&
                  RANK[p.difficulty] <= LEVEL_RANK[experience] &&
                  (fits(p.slug, equipment) || (p.equipment.filter((e) => !owned.has(e)).length <= 1 && p.days.length <= days_per_week)),
              );
              if (!forGoal.length) continue;
              checked++;
              const top = recommendPrograms(member({ primary_goal, experience, days_per_week, session_minutes, equipment }), library, "pro", prescribedExercises)[0]!;
              if (!library.find((p) => p.slug === top.slug)!.goals.includes(primary_goal)) misses.push(`${primary_goal}/${experience}/${preset.label}/${days_per_week}d/${session_minutes}m -> ${top.slug}`);
            }
    expect(checked).toBeGreaterThan(2500);
    expect(misses).toEqual([]);
  });

  it("never puts a program for another goal first when one for their goal at or below their level fits their equipment and week, with low impact asked for", { timeout: LONG }, () => {
    // A low-impact program scores two points for the style and two for low impact, as much as the goal. Measured at no
    // cost on these answers, a version of this change that was never committed put a program for another goal first in
    // 155 of them (all with the full gym, for combat sports or athletic performance) and the code before it (559650b6) in
    // 224. Both put Strong for Life: 2-Day Strength (50+) first for a new member who wants combat-sports training with low
    // impact and a full gym, one 30-minute day a week. A program for the goal whose week is longer than theirs can still
    // come second to a low-impact program for another goal whose week fits, as at 559650b6.
    const misses: string[] = [];
    let checked = 0;
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of EXPERIENCE_LEVELS)
        for (const preset of EQUIPMENT_PRESETS)
          for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
            for (const session_minutes of SESSION_MINUTES) {
              const equipment = [...preset.items];
              if (!library.some((p) => p.goals.includes(primary_goal) && RANK[p.difficulty] <= LEVEL_RANK[experience] && p.days.length <= days_per_week && fits(p.slug, equipment))) continue;
              checked++;
              const answers = member({ primary_goal, experience, days_per_week, session_minutes, equipment, preferred_types: ["low_impact"] });
              const top = recommendPrograms(answers, library, "pro", prescribedExercises)[0]!;
              if (!library.find((p) => p.slug === top.slug)!.goals.includes(primary_goal)) misses.push(`${primary_goal}/${experience}/${preset.label}/${days_per_week}d/${session_minutes}m -> ${top.slug}`);
            }
    expect(checked).toBeGreaterThan(2000);
    expect(misses).toEqual([]);
    const example = { primary_goal: "combat_sports" as const, experience: "new" as const, days_per_week: 1, session_minutes: 30, equipment: kit("Full gym") };
    expect(recommendPrograms(member({ ...example, preferred_types: ["low_impact"] }), library, "pro", prescribedExercises)[0]!.slug).toBe("mma-off-camp-2-day");
  });

  it("with two training styles chosen, a program for the goal that the member can do never loses a tie, and neither does one their equipment allows", { timeout: LONG }, () => {
    // The independent review found 660 answers with two styles where a version of this change that was never committed
    // put another goal's program first on a tie. Two styles or a style and low impact score as much as the goal, so a
    // program for another goal can still come first on a higher score (as at 559650b6), but never on a tie.
    // A sample of the answers the Preferences page allows: every pair of styles, two equipment presets and two weeks
    // (new and beginner members are ranked alike, and session length never changes a score).
    const pairs = PROGRAM_TYPES.flatMap((a, i) => PROGRAM_TYPES.slice(i + 1).map((b) => [a, b] as ProgramType[]));
    const problems: string[] = [];
    let ties = 0;
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of ["new", "intermediate", "advanced"] as const)
        for (const label of ["Full gym", "Bodyweight only"])
          for (const days_per_week of [2, 4])
            for (const preferred_types of pairs) {
                const session_minutes = 45;
                const answers = member({ primary_goal, experience, days_per_week, session_minutes, equipment: kit(label), preferred_types });
                const recs = recommendPrograms(answers, library, "pro", prescribedExercises);
                const top = recs[0]!;
                const usable = (slug: string) => RANK[level(slug)] <= LEVEL_RANK[experience] && fits(slug, answers.equipment);
                const id = `${primary_goal}/${experience}/${label}/${days_per_week}d/${session_minutes}m/${preferred_types.join("+")} -> ${top.slug}`;
                const topIsGoal = goalsOf.get(top.slug)!.includes(primary_goal);
                for (const r of recs.slice(1)) {
                  if (r.score !== top.score) break;
                  if (!topIsGoal && usable(r.slug) && goalsOf.get(r.slug)!.includes(primary_goal)) problems.push(`goal ${r.slug} lost a tie: ${id}`);
                  if (!usable(top.slug) && usable(r.slug) && RANK[level(top.slug)] <= LEVEL_RANK[experience]) problems.push(`${r.slug} that fits lost a tie: ${id}`);
                  ties++;
                }
              }
    expect(ties).toBeGreaterThan(1000);
    expect(problems).toEqual([]);
  });

  it("never puts a program above a new or beginner member's level first (unchanged)", { timeout: LONG }, () => {
    for (const primary_goal of PRIMARY_GOALS)
      for (const experience of ["new", "beginner"] as const)
        for (const preset of EQUIPMENT_PRESETS)
          for (let days_per_week = 1; days_per_week <= 7; days_per_week++)
            for (const session_minutes of SESSION_MINUTES) {
              const top = recommendPrograms(member({ primary_goal, experience, days_per_week, session_minutes, equipment: [...preset.items] }), library, "pro", prescribedExercises)[0]!;
              expect(level(top.slug), `${primary_goal}/${experience}/${preset.label}/${days_per_week}/${session_minutes}`).toBe("beginner");
            }
  });
});
