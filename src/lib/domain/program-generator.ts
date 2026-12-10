import type { ProgramDaySeed, ProgramExerciseSeed, ProgramSeed } from "@/data/programs";
import { STANDARD_COOLDOWN, STANDARD_WARMUP, seedSessionMinutes } from "@/data/programs";
import { sessionMinutesRange } from "./program-catalog";
import { fitSessionToMinutes, framingMinutes } from "./session-time";
import { canAccessTier } from "./plans";
import { isExerciseAvailable } from "./equipment-rule";
import type { Difficulty, Equipment, ExerciseCategory, ExperienceLevel, MovementPattern, Plan, PrimaryGoal, ProgramType } from "./types";

export interface CatalogExercise {
  slug: string;
  name: string;
  equipment: Equipment[];
  pattern: MovementPattern;
  category: ExerciseCategory;
  difficulty: Difficulty;
  timed?: boolean;
  lowImpact?: boolean;
}

export interface GeneratorAnswers {
  primary_goal: PrimaryGoal;
  experience: ExperienceLevel;
  days_per_week: number;
  session_minutes: number;
  equipment: Equipment[];
  preferred_types: ProgramType[];
}

/** The app's one equipment rule is in ./equipment-rule (Phase 5, QC-3); exported here too for existing callers. */
export { isExerciseAvailable };

const DIFFICULTY_RANK: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const EXPERIENCE_MAX: Record<ExperienceLevel, number> = { new: 0, beginner: 0, intermediate: 1, advanced: 2 };

type DayKind = "full" | "upper" | "lower" | "conditioning" | "mobility";

const DAY_SLOTS: Record<DayKind, MovementPattern[]> = {
  full: ["squat", "horizontal_push", "hinge", "horizontal_pull", "lunge", "core", "carry"],
  upper: ["horizontal_push", "vertical_pull", "vertical_push", "horizontal_pull", "isolation", "core"],
  lower: ["squat", "hinge", "lunge", "core", "isolation", "carry"],
  conditioning: ["conditioning", "power", "conditioning", "core", "conditioning", "carry"],
  mobility: ["mobility", "mobility", "mobility", "mobility", "mobility", "core"],
};

const DAY_NAMES: Record<DayKind, string> = {
  full: "Full Body",
  upper: "Upper Body",
  lower: "Lower Body",
  conditioning: "Conditioning",
  mobility: "Mobility & Recovery",
};

export function chooseSplit(answers: GeneratorAnswers): DayKind[] {
  const days = Math.min(6, Math.max(2, Math.round(answers.days_per_week)));
  if (answers.primary_goal === "mobility") {
    return Array.from({ length: days }, (_, i) => (i % 3 === 2 ? "full" : "mobility"));
  }
  const conditioningFocus =
    answers.primary_goal === "improve_conditioning" ||
    answers.primary_goal === "combat_sports" ||
    answers.preferred_types.some((t) => ["mma", "boxing", "grappling", "functional", "cardio"].includes(t));
  switch (days) {
    case 2:
      return ["full", "full"];
    case 3:
      return conditioningFocus ? ["full", "conditioning", "full"] : ["full", "full", "full"];
    case 4:
      return conditioningFocus ? ["upper", "lower", "conditioning", "full"] : ["upper", "lower", "upper", "lower"];
    case 5:
      return ["upper", "lower", "conditioning", "upper", "lower"];
    default:
      return ["upper", "lower", "conditioning", "upper", "lower", "mobility"];
  }
}

interface Scheme {
  sets: number;
  reps: string;
  rest: number;
  rpe: number;
}

function schemeFor(goal: PrimaryGoal, experience: ExperienceLevel, slotIndex: number): Scheme {
  const novice = experience === "new" || experience === "beginner";
  const primary = slotIndex < 2;
  let s: Scheme;
  switch (goal) {
    case "build_strength":
      s = primary ? { sets: 4, reps: "4-6", rest: 180, rpe: 7 } : { sets: 3, reps: "8-10", rest: 90, rpe: 7 };
      break;
    case "build_muscle":
      s = primary ? { sets: 4, reps: "6-10", rest: 120, rpe: 7.5 } : { sets: 3, reps: "10-15", rest: 75, rpe: 8 };
      break;
    case "athletic_performance":
      s = primary ? { sets: 4, reps: "3-5", rest: 150, rpe: 7 } : { sets: 3, reps: "6-8", rest: 90, rpe: 7 };
      break;
    case "lose_fat":
    case "improve_conditioning":
    case "combat_sports":
      s = { sets: 3, reps: "8-12", rest: 60, rpe: 7 };
      break;
    default:
      s = { sets: 3, reps: "8-12", rest: 75, rpe: 6.5 };
  }
  if (novice) {
    s = { ...s, sets: Math.min(s.sets, 3), rpe: Math.min(s.rpe, 6.5), reps: s.reps === "4-6" || s.reps === "3-5" ? "6-8" : s.reps };
  }
  return s;
}

const LOADED: Equipment[] = ["barbell", "dumbbell", "kettlebell", "trap_bar", "machine", "cable", "sandbag", "landmine"];

/** Prefer movements that match the user's experience and, for strength/muscle goals, external load. */
function candidateScore(e: CatalogExercise, answers: GeneratorAnswers, maxDifficulty: number, lowImpact: boolean): number {
  const gap = maxDifficulty - DIFFICULTY_RANK[e.difficulty];
  let score = gap === 0 ? 2 : gap === 1 ? 1 : 0;
  const loadGoal = ["build_strength", "build_muscle", "athletic_performance"].includes(answers.primary_goal);
  const owned = new Set(answers.equipment);
  if (loadGoal && e.equipment.some((x) => LOADED.includes(x) && owned.has(x))) score += 3;
  if (lowImpact && e.lowImpact) score += 2;
  return score;
}

/**
 * Whether an exercise suits a member who asked for low impact: not jumps, throws, explosive lifts or the conditioning
 * drills that jump or sprint on foot (IMPACT_CONDITIONING), unless marked low impact. The starter program and the Pro
 * program builder leave the rest out when the member asked for low impact (CustomProgramInput.lowImpact; speed and
 * agility plans keep theirs and say so), as does buildStarterProgram below, which only its tests still call; library
 * programs start as written. The coach's program list names a program's explosive exercises for a member who asked for
 * low impact (Phase 5, QC-3).
 */
export function suitsLowImpact(e: Pick<CatalogExercise, "slug" | "category" | "pattern" | "lowImpact">): boolean {
  return Boolean(e.lowImpact) || (e.category !== "plyometric" && e.pattern !== "power" && !IMPACT_CONDITIONING.has(e.slug));
}

/**
 * Conditioning drills that jump, land or sprint on foot but are filed as conditioning rather than plyometric or power, so
 * the category check alone let them into low-impact plans (Phase 5, QC-3 review: burpees and sprawls in about one in ten
 * low-impact combat plans). Runs are not here: a low-impact plan avoids them where it has another choice, and a run that
 * stays (the member's own running goal) says how to swap it for brisk incline walking or a bike.
 */
export const IMPACT_CONDITIONING: ReadonlySet<string> = new Set([
  "burpee",
  "sprawl",
  "jump-rope",
  "agility-ladder-drills",
  "pro-agility-shuttle",
  "t-drill",
  "three-cone-drill",
  "reactive-mirror-drill",
]);

function exercisesPerSession(minutes: number): number {
  return Math.min(7, Math.max(3, Math.round(minutes / 10)));
}

/**
 * Build a personalized starter program from onboarding answers. Deterministic so the same
 * answers always produce the same plan.
 */
export function buildStarterProgram(answers: GeneratorAnswers, catalog: CatalogExercise[]): ProgramSeed {
  const maxDifficulty = EXPERIENCE_MAX[answers.experience];
  const lowImpact = answers.preferred_types.includes("low_impact");
  const pool = catalog.filter(
    (e) =>
      isExerciseAvailable(e, answers.equipment) &&
      DIFFICULTY_RANK[e.difficulty] <= maxDifficulty &&
      (!lowImpact || suitsLowImpact(e)),
  );

  const split = chooseSplit(answers);
  const perSession = exercisesPerSession(answers.session_minutes);
  const usage = new Map<string, number>();
  const kindCounts = new Map<DayKind, number>();

  const days: ProgramDaySeed[] = split.map((kind) => {
    const occurrence = kindCounts.get(kind) ?? 0;
    kindCounts.set(kind, occurrence + 1);
    const slots = DAY_SLOTS[kind].slice(0, perSession);
    const chosen = new Set<string>();
    const exercises: ProgramExerciseSeed[] = [];

    slots.forEach((pattern, slotIndex) => {
      const candidates = pool
        .filter((e) => e.pattern === pattern && !chosen.has(e.slug))
        .map((e) => ({ e, score: candidateScore(e, answers, maxDifficulty, lowImpact) - 3 * (usage.get(e.slug) ?? 0) }))
        .sort((a, b) => b.score - a.score || a.e.slug.localeCompare(b.e.slug));
      if (candidates.length === 0) return;
      const pick = candidates[0]!.e;
      chosen.add(pick.slug);
      usage.set(pick.slug, (usage.get(pick.slug) ?? 0) + 1);

      if (pick.timed || kind === "mobility" || pick.pattern === "conditioning") {
        const seconds = kind === "mobility" ? 40 : pick.pattern === "conditioning" ? 30 : 30;
        exercises.push({
          ex: pick.slug,
          sets: kind === "conditioning" ? 4 : 2,
          seconds,
          rest: kind === "conditioning" ? 30 : 30,
        });
      } else if (pick.pattern === "power") {
        exercises.push({ ex: pick.slug, sets: 3, reps: "3-5", rest: 90, notes: "Stop the set if speed drops." });
      } else {
        const s = schemeFor(answers.primary_goal, answers.experience, slotIndex);
        // Unloaded bodyweight moves don't need the long rests (or ramp-up sets) of heavy barbell work.
        const unloaded = pick.equipment.every((x) => ["bodyweight", "mat", "box", "bench"].includes(x));
        exercises.push({ ex: pick.slug, sets: s.sets, reps: pick.pattern === "core" ? "8-12" : s.reps, rest: unloaded ? Math.min(s.rest, 90) : s.rest, rpe: s.rpe });
      }
    });

    // Fit to the chosen length with the shared session-time estimate (warm-up, sets, rest, transitions), trimming
    // accessories before the first two (main) exercises, so the label never exceeds the choice.
    const fit = fitSessionToMinutes(exercises, answers.session_minutes, framingMinutes(STANDARD_WARMUP, STANDARD_COOLDOWN), (_e, i) => i < 2, { minExercises: 3 });
    exercises.splice(0, exercises.length, ...fit.exercises);

    const suffix = (kindCounts.get(kind) ?? 1) > 1 || split.filter((k) => k === kind).length > 1 ? ` ${String.fromCharCode(65 + occurrence)}` : "";
    return {
      name: `${DAY_NAMES[kind]}${suffix}`,
      focus: kind === "conditioning" ? "Work capacity" : kind === "mobility" ? "Move well" : "Strength",
      minutes: Math.max(10, fit.minutes),
      exercises,
    };
  });
  const statedMinutes = Math.max(...days.map((d) => d.minutes));

  const novice = answers.experience === "new" || answers.experience === "beginner";
  const weeks = novice ? 4 : 6;
  const model =
    answers.primary_goal === "build_strength" || answers.primary_goal === "athletic_performance"
      ? "linear_rpe"
      : answers.primary_goal === "improve_conditioning" || answers.primary_goal === "combat_sports"
        ? "density"
        : answers.primary_goal === "mobility"
          ? "steady"
          : "volume_wave";

  const equipmentUsed = [...new Set(days.flatMap((d) => d.exercises.flatMap((e) => catalog.find((c) => c.slug === e.ex)?.equipment ?? [])))]
    .filter((e) => answers.equipment.includes(e) || e === "bodyweight");

  return {
    slug: "starter",
    name: "Your Starter Program",
    summary: `${split.length} sessions per week, up to about ${statedMinutes} minutes each, built around your goals and equipment.`,
    description:
      "Generated from your onboarding answers. It favors exercises that match your equipment and experience. Swap any exercise " +
      "for an alternative, skip anything that causes pain, and update your answers at any time to rebuild it.",
    category: novice ? "beginner" : "strength",
    types: answers.preferred_types,
    difficulty: novice ? "beginner" : answers.experience === "advanced" ? "advanced" : "intermediate",
    weeks,
    sessionMinutes: statedMinutes,
    maxSessionMinutes: answers.session_minutes,
    goals: [answers.primary_goal],
    equipment: equipmentUsed,
    tier: "free",
    lowImpact,
    progression:
      model === "linear_rpe"
        ? "Add a small amount of weight when you complete all reps at or below the target RPE. The final week is a deload."
        : model === "density"
          ? "Each week, add a round or trim rest by 10 seconds while keeping quality high. The final week is a deload."
          : model === "steady"
            ? "Increase hold times or reps gradually as movements feel easier."
            : "Add reps within the range each week; once you reach the top of the range on every set, add load. The final week is a deload.",
    progressionModel: model,
    deloadFinalWeek: model !== "steady",
    warmup: STANDARD_WARMUP,
    cooldown: STANDARD_COOLDOWN,
    days,
  };
}

export interface ProgramRecommendation {
  slug: string;
  /**
   * The goal, preferred training styles, equipment, experience level, days per week and low impact when asked for. It
   * decides the order; the tie-breaks Phase 5, QC-3 added for equal scores (see recommendPrograms) don't change it.
   */
  score: number;
  /**
   * A level just below theirs, the week and session length (Phase 5, QC-3): the last measure before the alphabet among
   * programs with the same score (see recommendPrograms for the keys before it).
   */
  fit: number;
  reasons: string[];
  locked: boolean;
  /**
   * The checks behind the score, so the coach can say what a program asks beyond the member's answers (Phase 5, QC-3):
   * whether it is for their goal, whether their equipment allows it, how many levels it is above theirs and how many more
   * sessions a week it has than the days they train.
   */
  forGoal: boolean;
  worksWithEquipment: boolean;
  levelsAbove: number;
  extraDays: number;
  /** They asked for low impact and the library doesn't mark this program low impact (the mark the score counts). */
  notLowImpact: boolean;
}

/**
 * Rank library programs against a user's answers. Locked programs are still returned (marked). `prescribed` gives the
 * catalog exercises a program prescribes, with their equipment (src/lib/coach/program-recommendations.ts
 * prescribedExercises).
 *
 * The order is decided by `score`, which the tie-breaks below don't change: 4 points for the goal; 2 for each preferred
 * training style; 2 when the program works with their equipment, or 1.5 to 4 off when it doesn't; 1 for a level at or
 * below theirs, or 2 off for one level above and 4 off for two; 1 for a week no longer than theirs; 2 for a low-impact
 * program when they asked for low impact.
 * Programs with the same score used to be ordered alphabetically. Since Phase 5, QC-3 they are ordered by, in turn:
 *   1. a program for their goal that works with their equipment and isn't above their level;
 *   2. a program that isn't above their level (missing equipment can be made up with swaps, a harder program can't);
 *   3. a program that works with their equipment, then one more of whose exercises their equipment allows;
 *   4. the fewest days beyond their week (the calendar, reminders, daily goals and missed-session prompts follow the
 *      program's own days per week: src/server/services/schedule.ts);
 *   5. a program made for their level;
 *   6. `fit`, a sum: 0.25 for a level just below theirs; for a week no longer than theirs, 1 when it has the days they
 *      asked for (four at most for a new or beginner member), 0.25 less for each day away, and 0.25 at least; 0.5 for a
 *      longest session no longer than their usual one, or 0.5 off for one more than 10 minutes longer;
 *   7. the alphabet.
 * So the level a program is made for, how close its week is to theirs and its session length only decide between
 * programs the score ranks equally. That was enough for the case that prompted it: an advanced lifter training for
 * strength with a full gym, four days and 75 minutes was offered seven beginner programs and one intermediate one.
 */
export function recommendPrograms(
  answers: GeneratorAnswers,
  programs: Pick<ProgramSeed, "slug" | "goals" | "types" | "equipment" | "difficulty" | "tier" | "days" | "weekTemplates" | "lowImpact" | "sessionMinutes">[],
  plan: Plan,
  prescribed: (programSlug: string) => readonly { slug: string; equipment: readonly Equipment[] }[],
): ProgramRecommendation[] {
  const maxDifficulty = EXPERIENCE_MAX[answers.experience];
  const owned = new Set<Equipment>([...answers.equipment, "bodyweight", "mat"]);
  // Someone new or under a year in is steered to four days at most, as their plan already advises (fittedSchedule).
  const novice = answers.experience === "new" || answers.experience === "beginner";
  const idealDays = novice ? Math.min(answers.days_per_week, 4) : answers.days_per_week;
  const lowImpactAsked = answers.preferred_types.includes("low_impact");
  return programs
    .map((p) => {
      let score = 0;
      let fit = 0;
      const reasons: string[] = [];
      const forGoal = p.goals.includes(answers.primary_goal);
      if (forGoal) {
        score += 4;
        reasons.push("Matches your primary goal");
      }
      const typeMatches = p.types.filter((t) => answers.preferred_types.includes(t));
      if (typeMatches.length) {
        score += 2 * typeMatches.length;
        reasons.push("Fits your preferred training style");
      }
      // Judged from the program's own exercises by the app's equipment rule: every one the program's equipment list
      // allows must be one the member's allows too (the rest are the program's own optional extras). Until Phase 5, QC-3
      // only the listed implements were compared, so a member with a barbell and no rack or bench was told a barbell
      // program worked with their equipment.
      // A program none of whose exercises are known here is judged by every item on its own list instead.
      const exercises = prescribed(p.slug);
      const listed = exercises.filter((e) => isExerciseAvailable(e, p.equipment));
      const usable = listed.filter((e) => isExerciseAvailable(e, answers.equipment)).length;
      const fits = exercises.length ? usable === listed.length : p.equipment.every((e) => owned.has(e));
      // How much of it their equipment allows, which orders programs it doesn't wholly allow (Phase 5, QC-3).
      const usableShare = listed.length ? usable / listed.length : fits ? 1 : 0;
      if (fits) {
        score += 2;
        reasons.push("Works with your equipment");
      } else {
        const missing = p.equipment.filter((e) => !owned.has(e));
        score -= Math.min(4, Math.max(1, missing.length) * 1.5);
      }
      const diff = DIFFICULTY_RANK[p.difficulty] - maxDifficulty;
      if (diff <= 0) score += 1;
      else score -= 2 * diff;
      // Among programs with the same score, one made for their level comes first (a key of its own), then one a level
      // below (Phase 5, QC-3).
      if (diff === 0) reasons.push("Suits your experience level");
      else if (diff === -1) fit += 0.25;
      const extraDays = Math.max(0, p.days.length - answers.days_per_week);
      if (!extraDays) {
        score += 1;
        // Among those, the closer to the days they asked for the better (Phase 5, QC-3). A new or beginner member who asked
        // for five days or more isn't told that a week longer than four fits their schedule.
        fit += Math.max(0.25, 1 - 0.25 * Math.abs(idealDays - p.days.length));
        if (p.days.length <= idealDays) reasons.push(`${p.days.length} sessions per week fits your schedule`);
      }
      // Session length: their usual session from onboarding against the program's longest session, as the library's
      // cards and filters judge it; the one stored figure understated the longer days of many programs (Phase 5, QC-3).
      const length = sessionMinutesRange(seedSessionMinutes(p), p.sessionMinutes);
      if (length.max <= answers.session_minutes) {
        fit += 0.5;
        reasons.push(length.max - length.min <= 5 ? `${length.max}-minute sessions fit your time` : `Sessions of ${length.min}–${length.max} minutes fit your time`);
      } else if (length.max > answers.session_minutes + 10) fit -= 0.5;
      if (p.lowImpact && lowImpactAsked) score += 2;
      const recommendation: ProgramRecommendation = {
        slug: p.slug,
        score: Math.round(score * 10) / 10,
        fit,
        reasons,
        locked: !canAccessTier(plan, p.tier),
        forGoal,
        worksWithEquipment: fits,
        levelsAbove: Math.max(0, diff),
        extraDays,
        notLowImpact: lowImpactAsked && !p.lowImpact,
      };
      return { recommendation, goalFirst: forGoal && fits && diff <= 0, notAbove: diff <= 0, fits, usableShare, extraDays, atLevel: diff === 0 };
    })
    .sort(
      (a, b) =>
        b.recommendation.score - a.recommendation.score ||
        Number(b.goalFirst) - Number(a.goalFirst) ||
        Number(b.notAbove) - Number(a.notAbove) ||
        Number(b.fits) - Number(a.fits) ||
        b.usableShare - a.usableShare ||
        a.extraDays - b.extraDays ||
        Number(b.atLevel) - Number(a.atLevel) ||
        b.recommendation.fit - a.recommendation.fit ||
        a.recommendation.slug.localeCompare(b.recommendation.slug),
    )
    .map((r) => r.recommendation);
}
