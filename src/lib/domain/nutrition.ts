import type { PrimaryGoal } from "./types";
import { macroSplitForDiet, type DietType } from "./diets";

export interface Macros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export const ZERO_MACROS: Macros = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };

export function sumMacros(items: Partial<Macros>[]): Macros {
  return items.reduce<Macros>(
    (acc, i) => ({
      calories: round1(acc.calories + (i.calories ?? 0)),
      protein_g: round1(acc.protein_g + (i.protein_g ?? 0)),
      carbs_g: round1(acc.carbs_g + (i.carbs_g ?? 0)),
      fat_g: round1(acc.fat_g + (i.fat_g ?? 0)),
    }),
    { ...ZERO_MACROS },
  );
}

/** Scale a food's per-serving macros by the number of servings eaten. */
export function scaleMacros(perServing: Macros, servings: number): Macros {
  return {
    calories: round1(perServing.calories * servings),
    protein_g: round1(perServing.protein_g * servings),
    carbs_g: round1(perServing.carbs_g * servings),
    fat_g: round1(perServing.fat_g * servings),
  };
}

/** Calories implied by macros (4/4/9 kcal per gram). Useful for sanity-checking manual entries. */
export function caloriesFromMacros(m: Pick<Macros, "protein_g" | "carbs_g" | "fat_g">): number {
  return Math.round(m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9);
}

/** What a member can choose: Male or Female (Phase 2). */
export const BIOLOGICAL_SEXES = ["male", "female"] as const;
export type BiologicalSex = (typeof BIOLOGICAL_SEXES)[number];
/**
 * What an account can hold. "unspecified" was an onboarding answer ("Prefer not to say") until Phase 2. Accounts that
 * gave it, or never answered, keep what they have: it can no longer be chosen, and nothing assigns Male or Female for
 * them. Where a calculation depends on it, the member is asked (sexForEstimates, calorieBudget's `basis`).
 */
export type Sex = BiologicalSex | "unspecified";

export function isBiologicalSex(v: unknown): v is BiologicalSex {
  return v === "male" || v === "female";
}

/** Male or Female when the account has one; null for an older account without it. Never a guess. */
export function sexForEstimates(v: unknown): BiologicalSex | null {
  return isBiologicalSex(v) ? v : null;
}

/** Why the app asks, in the member's words: shown wherever the question is. */
export const BIOLOGICAL_SEX_PURPOSE =
  "Used for physiological estimates only: your resting energy and calorie budget, the lowest daily calories we suggest, and the strength standards your lifts start out compared with.";

/** The Mifflin-St Jeor constants: +5 for men, −161 for women. */
const MIFFLIN_MALE = 5;
const MIFFLIN_FEMALE = -161;
/** How far apart the male and female resting estimates are for the same weight, height and age (kcal/day). */
export const MIFFLIN_SEX_GAP = MIFFLIN_MALE - MIFFLIN_FEMALE;

/**
 * Resting energy (kcal/day) by the Mifflin-St Jeor equation. Without Male or Female (an older account) it returns the
 * midpoint of the two, which is neither person's estimate: callers say so and show the range (calorieBudget).
 */
export function mifflinStJeor(weightKg: number, heightCm: number, age: number, sex: Sex | null | undefined): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return base + (sex === "male" ? MIFFLIN_MALE : sex === "female" ? MIFFLIN_FEMALE : (MIFFLIN_MALE + MIFFLIN_FEMALE) / 2);
}

/** Activity multiplier from weekly training days. */
export function activityFactor(trainingDaysPerWeek: number): number {
  const d = Math.min(Math.max(trainingDaysPerWeek, 0), 7);
  if (d <= 1) return 1.3;
  if (d <= 3) return 1.45;
  if (d <= 5) return 1.6;
  return 1.75;
}

/**
 * Lowest daily budget we will suggest without medical supervision: 1,500 kcal for men and 1,200 for women (the
 * commonly used minimums). An older account without Male or Female gets the higher of the two: when we don't know,
 * the cautious floor is the one that can't be too low for either.
 */
export function calorieFloor(sex: Sex | null | undefined): number {
  return sex === "female" ? 1200 : 1500;
}

/**
 * A clearly-labelled ESTIMATE of daily targets. With sex, age and height it uses the
 * Mifflin-St Jeor equation times an activity factor; otherwise a simple bodyweight rule.
 * Macros follow the chosen diet style. It does not account for body composition, medical
 * conditions, pregnancy or medications, and is not dietary advice.
 */
export function estimateNutritionTargets(input: {
  weightKg: number;
  trainingDaysPerWeek: number;
  goal: PrimaryGoal;
  sex?: Sex | null;
  age?: number | null;
  heightCm?: number | null;
  diet?: DietType | null;
}): Macros & { water_ml: number; is_estimate: true } {
  const { weightKg, trainingDaysPerWeek, goal } = input;
  let calories: number;
  if (input.sex && input.age && input.heightCm) {
    calories = mifflinStJeor(weightKg, input.heightCm, input.age, input.sex) * activityFactor(trainingDaysPerWeek);
  } else {
    // Rough maintenance: ~29–35 kcal/kg depending on activity.
    calories = weightKg * (29 + Math.min(Math.max(trainingDaysPerWeek, 0), 6));
  }
  if (goal === "lose_fat") calories *= 0.85; // modest ~15% deficit — never aggressive
  if (goal === "build_muscle") calories *= 1.08; // small surplus
  // The same floor as the calorie budget: 1,200 for women, 1,500 for men and when sex isn't on file.
  calories = clamp(Math.round(calories / 10) * 10, calorieFloor(input.sex), 5000);

  const proteinPerKg = goal === "lose_fat" || goal === "build_muscle" || goal === "build_strength" ? 1.8 : 1.4;
  const { protein_g, carbs_g, fat_g } = macroSplitForDiet(calories, weightKg, input.diet ?? "balanced", proteinPerKg);
  const water_ml = clamp(Math.round((weightKg * 33) / 50) * 50, 1500, 5000);
  return { calories, protein_g, carbs_g, fat_g, water_ml, is_estimate: true };
}

export function progressPct(value: number, target: number): number {
  if (!target || target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
function round1(n: number) {
  return Math.round(n * 10) / 10;
}

export interface NutrientTotal {
  total: number;
  /** Items that reported this nutrient. */
  count: number;
}

/**
 * Daily fiber, sugar and sodium totals (MyFitnessPal's "Nutrients" view). Only items that report a value
 * count, so the UI can say "from 3 of 5 foods with data" instead of treating missing data as zero.
 */
export function nutrientTotals(items: { fiber_g?: number | string | null; sugar_g?: number | string | null; sodium_mg?: number | string | null }[]): {
  items: number;
  fiber: NutrientTotal;
  sugar: NutrientTotal;
  sodium: NutrientTotal;
} {
  const sum = (key: "fiber_g" | "sugar_g" | "sodium_mg"): NutrientTotal => {
    let total = 0;
    let count = 0;
    for (const i of items) {
      const v = i[key];
      if (v == null || v === "") continue;
      total += Number(v);
      count++;
    }
    return { total, count };
  };
  return { items: items.length, fiber: sum("fiber_g"), sugar: sum("sugar_g"), sodium: sum("sodium_mg") };
}
