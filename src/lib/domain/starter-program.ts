import {
  CUSTOM_TYPES,
  lowImpactCardioModality,
  weeksRange,
  type CustomProgramInput,
} from "@/lib/domain/custom-programs";
import { STARTER_PROGRAM, starterWeek } from "@/lib/domain/starter-program-basics";
import type { Equipment, ExperienceLevel, PrimaryGoal, UnitSystem } from "@/lib/domain/types";

export { LOW_IMPACT_KEPT_TYPES, SESSION_MINUTES, STARTER_PROGRAM, lowImpactKeptNote, starterWeek, type StarterWeek } from "@/lib/domain/starter-program-basics";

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

