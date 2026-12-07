import {
  COMBINABLE_TYPES,
  CUSTOM_TYPES,
  LOW_IMPACT_KEPT_TYPES,
  lowImpactCardioModality,
  weeksRange,
  type CustomProgramInput,
  type CustomProgramType,
} from "@/lib/domain/custom-programs";
import type { Equipment, ExperienceLevel, PrimaryGoal, UnitSystem } from "@/lib/domain/types";

/**
 * The program built automatically at the end of sign-up, from the onboarding answers. Each main goal maps
 * to one of the custom program types and one of its goals, then days and session length are fitted to
 * what that type supports.
 */
export const STARTER_PROGRAM: Record<PrimaryGoal, { type: CustomProgramType; goal: string }> = {
  build_strength: { type: "strength", goal: "get_stronger" },
  build_muscle: { type: "bodybuilding", goal: "mass" },
  lose_fat: { type: "bodybuilding", goal: "recomp" },
  improve_conditioning: { type: "cardio", goal: "endurance" },
  athletic_performance: { type: "speed", goal: "sport_speed" },
  combat_sports: { type: "mma", goal: "fight_shape" },
  general_health: { type: "strength", goal: "strength_size" },
  mobility: { type: "strength", goal: "get_stronger" },
};

/** Session length choices offered during onboarding. */
export const SESSION_MINUTES = [30, 45, 60, 75] as const;

export interface StarterAnswers {
  goal: PrimaryGoal;
  experience: ExperienceLevel;
  daysPerWeek: number;
  sessionMinutes: number;
  age: number;
  heightCm: number;
  bodyweightKg: number;
  equipment: Equipment[];
  units: UnitSystem;
  /** Optional second goal from onboarding (e.g. "run_5k"). */
  secondaryGoal?: string | null;
  /** "Low-impact" is among their training styles (Training preferences; the sign-up questionnaire doesn't ask). */
  lowImpact?: boolean;
}

export interface StarterWeek {
  /** Days a week of the main program (within what its kind of program supports). */
  mainDays: number;
  /** Run or conditioning days added for a running second goal, or null. */
  combine: { goal: "5k" | "conditioning"; days: 2 } | null;
  /** Sessions a week in all: the main program's days and any run or conditioning days. */
  sessions: number;
}

/**
 * The week the starter program has for an answer of `daysPerWeek` days. The main program gets the days its kind supports
 * (CUSTOM_TYPES): fewer are raised to its minimum, more lowered to its maximum. A running or conditioning second goal
 * becomes a combined week when the starter is a strength or muscle program and at least four days were asked for: two
 * run or conditioning days, and the main program gets the rest, still within its range, so a muscle program (three days
 * at least) asked for four days has three days and two runs, five sessions. Sign-up says what this returns
 * (fittedSchedule, goalPairing) and the builder makes it (starterProgramInput), so the two can't disagree (Phase 5, QC-3).
 */
export function starterWeek(goal: PrimaryGoal, daysPerWeek: number, secondaryGoal?: string | null): StarterWeek {
  const { type } = STARTER_PROGRAM[goal];
  const cfg = CUSTOM_TYPES[type];
  const asked = Math.round(daysPerWeek);
  const fit = (days: number) => Math.min(cfg.days.max, Math.max(cfg.days.min, days));
  const combineGoal = secondaryGoal === "run_5k" ? "5k" : secondaryGoal === "improve_conditioning" ? "conditioning" : null;
  const combine = combineGoal && COMBINABLE_TYPES.includes(type) && asked >= 4 ? ({ goal: combineGoal, days: 2 } as const) : null;
  const mainDays = fit(combine ? asked - combine.days : asked);
  return { mainDays, combine, sessions: mainDays + (combine?.days ?? 0) };
}

export function starterProgramInput(a: StarterAnswers): CustomProgramInput {
  const { type, goal } = STARTER_PROGRAM[a.goal];
  const cfg = CUSTOM_TYPES[type];
  const novice = a.experience === "new" || a.experience === "beginner";
  const sessionMinutes = Math.min(90, Math.max(30, Math.round(a.sessionMinutes || cfg.defaultMinutes)));
  const { mainDays, combine } = starterWeek(a.goal, a.daysPerWeek, a.secondaryGoal);
  const weeksDefault = weeksRange(type, goal).default;
  return {
    type,
    goal,
    ...(combine ? { combine } : {}),
    experience: a.experience,
    daysPerWeek: mainDays,
    sessionMinutes,
    weeks: combine ? Math.min(16, Math.max(4, weeksDefault)) : weeksDefault,
    units: a.units,
    age: a.age,
    heightCm: a.heightCm,
    bodyweightKg: a.bodyweightKg,
    maxesKg: {},
    goalMaxesKg: {},
    // Low impact: the conditioning plan uses the member's bike or rower, or brisk walking and stairs, instead of running
    // (a conditioning second goal does the same, in buildCustomProgram).
    cardio: cfg.cardioInput
      ? { modality: a.lowImpact ? lowImpactCardioModality(a.equipment) : "run", continuousMinutes: novice ? 10 : 20 }
      : null,
    division: null,
    equipment: a.equipment,
    ...(a.lowImpact ? { lowImpact: true } : {}),
  };
}

/**
 * Said in Training preferences when low impact is among the training styles and the starter program for the main goal
 * keeps its sprints and jumps (LOW_IMPACT_KEPT_TYPES), so the member knows before rebuilding. Null otherwise: for the
 * other goals the rebuilt plan leaves explosive exercises out and says so itself.
 */
export function lowImpactKeptNote(goal: PrimaryGoal | null, preferredTypes: readonly string[]): string | null {
  if (!goal || !preferredTypes.includes("low_impact") || !LOW_IMPACT_KEPT_TYPES.includes(STARTER_PROGRAM[goal].type)) return null;
  return "Your starter program for this goal is built around sprints and jumps, so it keeps them even with low impact chosen. If impact is a concern, choose another main goal, or swap those exercises in the workout logger.";
}
