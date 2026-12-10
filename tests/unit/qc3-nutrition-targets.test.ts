import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_LEVELS, calorieBudget, MAX_CALORIE_TARGET, WEEKLY_RATES_KG } from "@/lib/domain/calorie-budget";
import { DIET_TYPES, MACRO_TARGET_MAX, macroSplitForDiet } from "@/lib/domain/diets";
import { caloriesFromMacros, estimateNutritionTargets } from "@/lib/domain/nutrition";
import { PRIMARY_GOALS } from "@/lib/domain/types";
import { coachProposalSchema, TOOL_INPUT_SCHEMAS } from "@/lib/coach/tools";
import { nutritionGoalsSchema } from "@/lib/validation/schemas";

/**
 * Phase 5, QC-3 (6 December 2026): daily targets add up to their calories. On keto, carnivore and low-carb, fat fills
 * what protein and the style's carbs leave; at high budgets it stopped at the old 400 g limit, so the three targets
 * added up to less than the calories (up to 2,360 kcal less for the heaviest members the sign-up form accepts), and a
 * member eating to their macros would have eaten well under the budget the app set for them.
 */
describe("daily targets add up to their calories (QC-3)", () => {
  it("a 150 kg athlete gaining on keto: fat fills what protein and keto's carbs leave", () => {
    const b = calorieBudget({ sex: "male", age: 25, heightCm: 190, weightKg: 150, activity: "very_active", weeklyChangeKg: 0.5, goal: "build_muscle", diet: "keto" });
    // Resting 1500 + 1187.5 − 125 + 5 = 2567.5; × 1.725 = 4429; + 550 for 0.5 kg a week = 4979 → 4,980 kcal.
    expect(b.calories).toBe(4980);
    // Protein 1.6 g/kg = 240 g (960 kcal), carbs 25 g (100 kcal), fat (4,980 − 1,060) ÷ 9 = 435.6 → 436 g.
    // Before: fat stopped at 400 g and the three added up to 4,660 kcal, 320 short.
    expect([b.protein_g, b.carbs_g, b.fat_g]).toEqual([240, 25, 436]);
    expect(caloriesFromMacros(b)).toBe(4984);
  });

  it("the older estimate at its 5,000 kcal ceiling on keto: 135 kg, six training days, building muscle", () => {
    const t = estimateNutritionTargets({ weightKg: 135, trainingDaysPerWeek: 6, goal: "build_muscle", diet: "keto" });
    // 135 × 35 = 4,725; × 1.08 = 5,103 → 5,100 → the 5,000 ceiling. Protein 1.6 g/kg = 216 g, carbs 25 g,
    // fat (5,000 − 864 − 100) ÷ 9 = 448.4 → 448 g. Before: 400 g of fat, 4,564 kcal in all.
    expect([t.calories, t.protein_g, t.carbs_g, t.fat_g]).toEqual([5000, 216, 25, 448]);
    expect(caloriesFromMacros(t)).toBe(4996);
  });

  it("when carbs reach the most a target can hold, fat takes the rest: 8,000 kcal at 300 kg on the Daniel fast", () => {
    // Protein 1.2 g/kg = 360 g (1,440 kcal); fat 25% = 222 g (1,998 kcal); carbs would be (8,000 − 3,438) ÷ 4 = 1,141 g,
    // past the 1,000 g a target can hold. Before: 1,000 g of carbs and 222 g of fat, 7,438 kcal in all, 562 short.
    // Now fat takes those 562 kcal: 222 + 62 = 284 g.
    const m = macroSplitForDiet(8000, 300, "daniel_fast", 1.4);
    expect(m).toEqual({ protein_g: 360, carbs_g: 1000, fat_g: 284 });
    expect(caloriesFromMacros(m)).toBe(7996);
  });

  it("every profile the sign-up form accepts, by either estimate: the macros add up to the calories, and every target can be saved", () => {
    const failures: string[] = [];
    let n = 0;
    const check = (label: string, t: { calories: number; protein_g: number; carbs_g: number; fat_g: number }) => {
      n++;
      const kcal = caloriesFromMacros(t);
      const savable =
        t.calories >= 800 &&
        t.calories <= MAX_CALORIE_TARGET &&
        [t.protein_g, t.carbs_g, t.fat_g].every((g) => Number.isInteger(g) && g >= 0) &&
        t.protein_g <= MACRO_TARGET_MAX.protein_g &&
        t.carbs_g <= MACRO_TARGET_MAX.carbs_g &&
        t.fat_g <= MACRO_TARGET_MAX.fat_g;
      // Whole grams: fat rounds by up to 4.5 kcal and carbs by up to 2, so within 7 kcal either way.
      if (Math.abs(kcal - t.calories) > 7 || !savable) failures.push(`${label}: ${t.calories} kcal, macros ${kcal} kcal (P${t.protein_g} C${t.carbs_g} F${t.fat_g})`);
    };
    for (const diet of DIET_TYPES)
      for (const goal of PRIMARY_GOALS)
        for (const weightKg of [25, 40, 60, 80, 100, 120, 150, 180, 230, 280, 340, 400]) {
          for (const sex of ["male", "female", null] as const)
            for (const activity of ACTIVITY_LEVELS)
              for (const weeklyChangeKg of WEEKLY_RATES_KG)
                for (const [age, heightCm] of [
                  [16, 210],
                  [18, 200],
                  [35, 170],
                  [80, 140],
                ] as const)
                  check(
                    `budget ${diet} ${goal} ${weightKg} kg ${sex} ${activity} ${weeklyChangeKg} ${age} y ${heightCm} cm`,
                    calorieBudget({ sex, age, heightCm, weightKg, activity, weeklyChangeKg, goal, diet }),
                  );
          for (let days = 0; days <= 7; days++) {
            check(`estimate ${diet} ${goal} ${weightKg} kg ${days} days`, estimateNutritionTargets({ weightKg, trainingDaysPerWeek: days, goal, diet }));
            check(
              `estimate ${diet} ${goal} ${weightKg} kg ${days} days, male 30 y 185 cm`,
              estimateNutritionTargets({ weightKg, trainingDaysPerWeek: days, goal, diet, sex: "male", age: 30, heightCm: 185 }),
            );
          }
        }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(failures).toHaveLength(0);
    expect(n).toBeGreaterThan(300_000);
  });

  it("the targets form, the coach's proposals and the database hold the same limits, and fat alone can carry the largest calorie target", () => {
    const max = { calories: MAX_CALORIE_TARGET, ...MACRO_TARGET_MAX };
    const reason = "Fits the budget.";
    const asProposal = (t: typeof max) => ({ kind: "nutrition_targets", ...t, reason, previous: null });
    expect(nutritionGoalsSchema.safeParse({ ...max, water_ml: 2500 }).success).toBe(true);
    expect(TOOL_INPUT_SCHEMAS.propose_nutrition_targets.safeParse({ ...max, reason }).success).toBe(true);
    expect(coachProposalSchema.safeParse(asProposal(max)).success).toBe(true);
    for (const k of ["protein_g", "carbs_g", "fat_g"] as const) {
      const over = { ...max, [k]: max[k] + 1 };
      expect(nutritionGoalsSchema.safeParse({ ...over, water_ml: 2500 }).success, `form ${k}`).toBe(false);
      expect(TOOL_INPUT_SCHEMAS.propose_nutrition_targets.safeParse({ ...over, reason }).success, `coach tool ${k}`).toBe(false);
      expect(coachProposalSchema.safeParse(asProposal(over)).success, `coach proposal ${k}`).toBe(false);
    }
    // 8,000 kcal ÷ 9 = 889 g: whatever protein and a style's carbs leave, fat can fill it.
    expect(MACRO_TARGET_MAX.fat_g * 9).toBeGreaterThanOrEqual(MAX_CALORIE_TARGET);
    // The database checks the same numbers: the last migration to set each one.
    const dir = path.resolve(__dirname, "../../supabase/migrations");
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync(path.join(dir, f), "utf8"))
      .join("\n");
    for (const k of ["protein_g", "carbs_g", "fat_g"] as const) {
      const set = [...sql.matchAll(new RegExp(`check \\(${k} between 0 and (\\d+)\\)`, "g"))].map((m) => Number(m[1]));
      expect(set.at(-1), k).toBe(MACRO_TARGET_MAX[k]);
    }
  });
});
