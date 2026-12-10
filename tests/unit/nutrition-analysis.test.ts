import { describe, expect, it } from "vitest";
import { analyzeNutrition, type FoodLogItem, type NutritionAnalysisInput } from "@/lib/coach/nutrition-analysis";
import { addDays } from "@/lib/domain/dates";

/**
 * analyze_nutrition (Phase 4, section 8): incomplete logging is told apart from eating too little, and every number
 * says where it came from. Hand-built logs; no model involved.
 */
const TODAY = "2026-12-03";
const food = (daysAgo: number, mealType: FoodLogItem["mealType"], calories: number, protein: number, name = "Oats"): FoodLogItem => ({ date: addDays(TODAY, -daysAgo), mealType, name, calories, protein, carbs: 0, fat: 0 });
/** A fully logged day: breakfast, lunch and dinner. */
const fullDay = (daysAgo: number, kcal = 2400, protein = 150) => [food(daysAgo, "breakfast", kcal / 3, protein / 3, "Oats"), food(daysAgo, "lunch", kcal / 3, protein / 3, "Chicken"), food(daysAgo, "dinner", kcal / 3, protein / 3, "Rice")];
const base = (over: Partial<NutritionAnalysisInput>): NutritionAnalysisInput => ({
  today: TODAY,
  days: 14,
  units: "metric",
  items: [],
  targets: { calories: 2400, protein_g: 150, water_ml: 2500, isEstimate: false },
  water: [],
  weights: [],
  ...over,
});
const codes = (a: ReturnType<typeof analyzeNutrition>) => a.findings.map((f) => f.code);

describe("analyze_nutrition", () => {
  it("days without entries are unknown, never zero, and are left out of every average", () => {
    const a = analyzeNutrition(base({ items: [...fullDay(0), ...fullDay(1), ...fullDay(2)] }));
    expect(a.logging.days_without_entries).toBe(11);
    expect(a.intake_on_fully_logged_days).toMatchObject({ days: 3, calories: 2400, protein_g: 150 });
    expect(codes(a)).toContain("logging_gaps");
    expect(codes(a)).not.toContain("calories_below_target");
  });

  it("a partly logged day is a lower bound and is never reported as a shortfall", () => {
    // Five days with only a small breakfast logged: far under target, but nothing says the member ate too little.
    const items = [0, 1, 2, 3, 4].map((d) => food(d, "breakfast", 400, 20));
    const a = analyzeNutrition(base({ items, days: 7 }));
    expect(a.logging.partly_logged_days).toBe(5);
    expect(a.intake_on_fully_logged_days).toBeNull();
    expect(a.partly_logged_days).toMatchObject({ days: 5, calories_at_least: 400 });
    expect(codes(a)).toEqual(["insufficient_logging"]);
    expect(codes(a)).not.toEqual(expect.arrayContaining(["calories_below_target", "protein_below_target", "low_protein_per_kg"]));
    expect(a.note).toMatch(/Never treat an unlogged meal or day as not eaten/);
  });

  it("on enough fully logged days, compares with the targets and says where each target came from", () => {
    const items = [0, 1, 2, 3].flatMap((d) => fullDay(d, 1800, 90));
    const a = analyzeNutrition(base({ items, days: 7, targets: { calories: 2400, protein_g: 150, water_ml: 2500, isEstimate: true } }));
    expect(a.versus_targets).toMatchObject({ target_source: "estimated by the app", days_used: 4, calories: { target: 2400, average: 1800, percent_of_target: 75 } });
    expect(codes(a)).toEqual(expect.arrayContaining(["calories_below_target", "protein_below_target"]));
    expect(a.findings.find((f) => f.code === "calories_below_target")!.evidence).toBe("1800 kcal vs 2400 kcal (estimated by the app) over 4 days.");
    // Within 15% of the target: nothing reported.
    const close = analyzeNutrition(base({ items: [0, 1, 2].flatMap((d) => fullDay(d, 2200, 140)), days: 7 }));
    expect(codes(close)).not.toContain("calories_below_target");
  });

  it("protein per kg uses the latest recorded weight and is reported below 1.2 g/kg", () => {
    const items = [0, 1, 2].flatMap((d) => fullDay(d, 2400, 90));
    const a = analyzeNutrition(base({ items, days: 7, weights: [{ date: addDays(TODAY, -40), kg: 70 }, { date: addDays(TODAY, -1), kg: 90 }] }));
    expect(a.protein_per_kg).toMatchObject({ value: 1, bodyweight: 90, unit: "kg", weighed_on: addDays(TODAY, -1) });
    expect(codes(a)).toContain("low_protein_per_kg");
    const lb = analyzeNutrition(base({ items, days: 7, units: "imperial", weights: [{ date: addDays(TODAY, -1), kg: 90 }] }));
    expect(lb.protein_per_kg).toMatchObject({ unit: "lb", bodyweight: 198.4 });
  });

  it("water: only days with water entries count, against the member's target", () => {
    const water = [0, 1, 2].map((d) => ({ date: addDays(TODAY, -d), ml: 1000 }));
    const a = analyzeNutrition(base({ water, days: 7 }));
    expect(a.hydration).toMatchObject({ days_with_water_entries: 3, average_ml_on_those_days: 1000, target_ml: 2500, percent_of_target: 40 });
    expect(codes(a)).toContain("water_below_target");
    expect(codes(analyzeNutrition(base({ water: water.slice(0, 2), days: 7 })))).not.toContain("water_below_target");
  });

  it("weight trend: a straight line through recorded weigh-ins; needs 3 over 14+ days; fast loss is reported", () => {
    // Weekly weigh-ins inside the 28-day trend window (today counts as day one).
    const weights = [21, 14, 7, 0].map((d, i) => ({ date: addDays(TODAY, -d), kg: 90 - i * 1.2 }));
    const a = analyzeNutrition(base({ weights }));
    expect(a.weight_trend).toMatchObject({ entries: 4, change_per_week: -1.2, unit: "kg" });
    expect(a.weight_trend!.change_per_week_pct).toBeLessThan(-1);
    expect(codes(a)).toContain("fast_weight_loss");
    const few = analyzeNutrition(base({ weights: weights.slice(-2) }));
    expect(few.weight_trend!.change_per_week).toBeNull();
    expect(codes(few)).not.toContain("fast_weight_loss");
  });

  it("variety counts distinct foods; missing data is listed; the same input always gives the same output", () => {
    const input = base({ items: [...fullDay(0), ...fullDay(1)], targets: null });
    const a = analyzeNutrition(input);
    expect(a.variety.distinct_foods).toBe(3);
    expect(a.variety.most_logged[0]).toEqual({ food: "chicken", times: 2 });
    expect(a.missing).toEqual(expect.arrayContaining(["nutrition targets (none saved)", "bodyweight (no weigh-ins)", "water (no entries in the window)"]));
    expect(analyzeNutrition(input)).toEqual(a);
  });

  it("an empty log gets one finding, not two", () => {
    expect(codes(analyzeNutrition(base({})))).toEqual(["insufficient_logging"]);
  });

  it("entries outside the window are ignored", () => {
    const a = analyzeNutrition(base({ items: [...fullDay(20), ...fullDay(0)], days: 7 }));
    expect(a.logging.days_with_entries).toBe(1);
  });
});
