import { COMBINABLE_TYPES, CUSTOM_TYPES, type CustomProgramType } from "@/lib/domain/custom-program-types";
import type { PrimaryGoal } from "@/lib/domain/types";

// The small parts of the starter program that onboarding screens need in the browser. They live apart from
// starter-program.ts because that module pulls in the whole program catalog (about 120 KB gzipped) when bundled.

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

/**
 * Program types built around sprints and jumps: asking for low impact leaves their exercises as written, since leaving
 * them out would leave about two exercises a session (measured on the starter program for athletic performance), and
 * the plan says so instead.
 */
export const LOW_IMPACT_KEPT_TYPES: CustomProgramType[] = ["speed", "agility"];

/**
 * Said in Training preferences when low impact is among the training styles and the starter program for the main goal
 * keeps its sprints and jumps (LOW_IMPACT_KEPT_TYPES), so the member knows before rebuilding. Null otherwise: for the
 * other goals the rebuilt plan leaves explosive exercises out and says so itself.
 */
export function lowImpactKeptNote(goal: PrimaryGoal | null, preferredTypes: readonly string[]): string | null {
  if (!goal || !preferredTypes.includes("low_impact") || !LOW_IMPACT_KEPT_TYPES.includes(STARTER_PROGRAM[goal].type)) return null;
  return "Your starter program for this goal is built around sprints and jumps, so it keeps them even with low impact chosen. If impact is a concern, choose another main goal, or swap those exercises in the workout logger.";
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
