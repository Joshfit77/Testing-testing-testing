/**
 * The saved onboarding answers (and profile) turned into what the Training preferences preview and the Pro program
 * builder start from. Pure, so what the pages pass on, low impact included, is tested (Phase 5, QC-3 review).
 */
import type { BuilderInitial } from "@/components/train/program-builder";
import type { StarterAnswers } from "./starter-program";
import type { Equipment, ExperienceLevel, PrimaryGoal, UnitSystem } from "./types";

/** "Low impact" is among the member's training styles (onboarding_answers.preferred_types). */
export function prefersLowImpact(preferredTypes: unknown): boolean {
  return Array.isArray(preferredTypes) && preferredTypes.includes("low_impact");
}

/** The onboarding_answers columns these read; any may be missing on an older or partial row. */
export interface SavedAnswers {
  primary_goal?: unknown;
  experience?: unknown;
  days_per_week?: unknown;
  session_minutes?: unknown;
  equipment?: unknown;
  secondary_goal?: unknown;
  preferred_types?: unknown;
}

export interface SavedProfile {
  birth_year: number | null;
  height_cm: number | string | null;
  unit_system: UnitSystem;
}

/** The Pro program builder's starting answers, low impact prefilled from the training styles. */
export function builderInitialFromAnswers(profile: SavedProfile, answers: SavedAnswers | null, weightKg: number | string | null | undefined, year: number): BuilderInitial {
  return {
    units: profile.unit_system,
    age: profile.birth_year ? year - profile.birth_year : undefined,
    heightCm: profile.height_cm ? Number(profile.height_cm) : undefined,
    weightKg: weightKg ? Number(weightKg) : undefined,
    experience: (answers?.experience as ExperienceLevel | undefined) ?? undefined,
    daysPerWeek: (answers?.days_per_week as number | undefined) ?? undefined,
    sessionMinutes: (answers?.session_minutes as number | undefined) ?? undefined,
    equipment: (answers?.equipment as Equipment[] | undefined) ?? ["bodyweight", "mat"],
    lowImpact: prefersLowImpact(answers?.preferred_types),
  };
}

/**
 * The answers the Training preferences schedule preview rebuilds the starter program from, low impact included, or
 * null when something it needs (goal, age, height, weight) isn't saved yet.
 */
export function previewAnswersFromSaved(profile: SavedProfile, answers: SavedAnswers | null, weightKg: number | string | null | undefined, year: number): StarterAnswers | null {
  if (!answers?.primary_goal || !profile.birth_year || !profile.height_cm || !weightKg) return null;
  return {
    goal: answers.primary_goal as PrimaryGoal,
    experience: answers.experience as ExperienceLevel,
    daysPerWeek: answers.days_per_week as number,
    sessionMinutes: answers.session_minutes as number,
    age: year - profile.birth_year,
    heightCm: Number(profile.height_cm),
    bodyweightKg: Number(weightKg),
    equipment: (answers.equipment as Equipment[] | undefined) ?? [],
    units: profile.unit_system,
    secondaryGoal: (answers.secondary_goal as string | null | undefined) ?? null,
    lowImpact: prefersLowImpact(answers.preferred_types),
  };
}
