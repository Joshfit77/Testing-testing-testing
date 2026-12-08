/**
 * Phase 5, QC-3: the coach's calculator gives the numbers the published formulas give.
 *
 * Every expected value here was worked out by hand from the formula and checked again in a separate Python script (kept
 * with the Phase 5 evidence), never read back from the app:
 *   Epley e1RM = weight × (1 + reps ÷ 30); one rep is the weight itself; loadable steps are 2.5 kg and 5 lb.
 *   The estimate is given to one decimal, as every screen of the app shows it. Until 8 December 2026 the calculator
 *   gave two (116.67, 126.67, 133.33 below), so the coach could quote a different figure from the screen for one set.
 *   Mifflin–St Jeor = 10 × kg + 6.25 × cm − 5 × age, + 5 for men and − 161 for women (the midpoint, − 78, when
 *   neither is recorded), times the activity factor (1.2, 1.375, 1.55, 1.725). 7,700 kcal per kg of weekly change;
 *   a deficit of at most 1,000 kcal a day and 25% of maintenance; floors of 1,500 kcal (men, or not recorded) and
 *   1,200 kcal (women); rounded to 10 kcal.
 *   1 lb = 0.45359237 kg exactly (the international pound).
 */
import { describe, expect, it } from "vitest";
import { coachToolDefinitions, platesPerSide, runCalculation, validateToolInput, type CalcProfile, type ToolInput } from "@/lib/coach/tools";
import { EXERCISES } from "@/data/exercises";
import { loadIncrementKg, roundLoadKg } from "@/lib/domain/adaptive-training";
import { primaryRegions } from "@/lib/domain/body-regions";
import { WEEKLY_RATES_KG } from "@/lib/domain/calorie-budget";
import { totalVolume } from "@/lib/domain/strength";
import { KG_PER_LB } from "@/lib/domain/units";

const base: ToolInput<"calculate"> = { operation: "e1rm", weight: null, reps: null, percent: null, unit: null, bar_weight: null, weekly_change_kg: null, activity: null };
const metric: CalcProfile = { units: "metric", sex: "male", age: 34, heightCm: 178, weightKg: 83, goal: "lose_fat", diet: "balanced", activity: "light", weeklyChangeKg: -0.5 };
const imperial: CalcProfile = { ...metric, units: "imperial" };
const calc = (input: Partial<ToolInput<"calculate">>, profile: CalcProfile = metric) => runCalculation({ ...base, ...input }, profile) as Record<string, unknown>;

describe("e1rm: Epley, weight × (1 + reps ÷ 30)", () => {
  it.each([
    // weight, reps, unit, e1RM, nearest loadable
    [100, 1, "kg", 100, 100],
    [100, 3, "kg", 110, 110],
    [100, 5, "kg", 116.7, 117.5],
    [100, 8, "kg", 126.7, 127.5],
    [100, 10, "kg", 133.3, 132.5],
    [100, 12, "kg", 140, 140],
    [225, 5, "lb", 262.5, 265],
    [315, 3, "lb", 346.5, 345],
  ] as const)("%s %s × %s", (weight, reps, unit, e1rm, loadable) => {
    expect(calc({ operation: "e1rm", weight, reps, unit })).toMatchObject({ unit, e1rm, rounded_loadable: loadable });
  });

  it("uses the member's own unit when none is given (185 lb × 6 → 222 lb, 220 loadable)", () => {
    expect(calc({ operation: "e1rm", weight: 185, reps: 6 }, imperial)).toMatchObject({ unit: "lb", e1rm: 222, rounded_loadable: 220 });
  });

  it("gives the right reason when it can't estimate: too many reps, or no load at all", () => {
    expect(calc({ operation: "e1rm", weight: 100, reps: 13 })).toEqual({ unit: "kg", note: "An e1RM isn't reliable above 12 reps; use a heavier set." });
    // A load of zero used to get the rep-count note, which was not the reason.
    const zero = calc({ operation: "e1rm", weight: 0, reps: 5 });
    expect(zero).not.toHaveProperty("e1rm");
    expect(zero.note).toBe("An e1RM needs the load lifted, above zero.");
  });
});

describe("percent_of_1rm: 1RM × percent ÷ 100, then the nearest loadable weight", () => {
  it.each([
    [180, 72.5, "kg", 130.5, 130],
    [315, 80, "lb", 252, 250],
    [405, 92.5, "lb", 374.63, 375],
    [200, 110, "kg", 220, 220],
  ] as const)("%s %s at %s%%", (weight, percent, unit, exact, loadable) => {
    expect(calc({ operation: "percent_of_1rm", weight, percent, unit })).toMatchObject({ unit, exact, loadable });
  });
});

describe("plates: per side, from the heaviest plate down", () => {
  it.each([
    // total, bar, unit, per side, loaded, left over
    [100, 20, "kg", [25, 15], 100, 0],
    [102.5, 20, "kg", [25, 15, 1.25], 102.5, 0],
    [101, 20, "kg", [25, 15], 100, 1],
    [20, 20, "kg", [], 20, 0],
    [60, 15, "kg", [20, 2.5], 60, 0],
    [315, 45, "lb", [45, 45, 45], 315, 0],
    [185, 45, "lb", [45, 25], 185, 0],
    [135, 35, "lb", [45, 5], 135, 0],
    [137, 45, "lb", [45], 135, 2],
  ] as const)("%s %s on a %s bar", (total, bar, unit, perSide, loaded, remainder) => {
    expect(calc({ operation: "plates", weight: total, bar_weight: bar, unit })).toEqual({ unit, bar, perSide, loaded, remainder });
  });

  it("uses a 45 lb bar for a member who trains in pounds, and says when the target is lighter than the bar", () => {
    expect(calc({ operation: "plates", weight: 275 }, imperial)).toMatchObject({ unit: "lb", bar: 45, perSide: [45, 45, 25], loaded: 275, remainder: 0 });
    expect(calc({ operation: "plates", weight: 15 })).toEqual({ unit: "kg", note: "Target is lighter than the 20 kg bar." });
  });

  it("always loads the heaviest weight it can without going over (every 0.25 kg and 0.5 lb across the usual range)", () => {
    for (const [unit, bar, top, step, pair] of [
      ["kg", 20, 400, 0.25, 2.5],
      ["lb", 45, 900, 0.5, 5],
    ] as const) {
      for (let total = bar; total <= top; total += step) {
        const r = platesPerSide(total, bar, unit);
        const sum = r.perSide.reduce((a, b) => a + b, 0);
        expect(r.loaded).toBeCloseTo(bar + 2 * sum, 9);
        expect(r.loaded).toBeLessThanOrEqual(total + 1e-9);
        // Anything left over is less than the lightest pair of plates (2 × 1.25 kg, 2 × 2.5 lb).
        expect(total - r.loaded).toBeLessThan(pair);
        expect(r.remainder).toBeCloseTo(total - r.loaded, 2);
      }
    }
  });
});

describe("convert_weight: 1 lb = 0.45359237 kg", () => {
  it("uses the exact international pound", () => {
    expect(KG_PER_LB).toBe(0.45359237);
  });
  it.each([
    [100, "kg", { kg: 100, lb: 220.46 }],
    [20, "kg", { kg: 20, lb: 44.09 }],
    [225, "lb", { lb: 225, kg: 102.06 }],
    [45, "lb", { lb: 45, kg: 20.41 }],
    [1, "lb", { lb: 1, kg: 0.45 }],
  ] as const)("%s %s", (weight, unit, out) => {
    expect(calc({ operation: "convert_weight", weight, unit })).toEqual(out);
  });
});

describe("calorie_budget: Mifflin–St Jeor × activity, then the weekly pace", () => {
  type Budget = { maintenance: number; calories: number; protein_g: number; carbs_g: number; fat_g: number; dailyAdjustment: number; effectiveWeeklyChangeKg: number; floored: boolean; basis: string; maintenanceRange: [number, number] | null; note: string; inputs: { weightKg: number } };
  const budget = (input: Partial<ToolInput<"calculate">>, profile: CalcProfile = metric) => calc({ operation: "calorie_budget", ...input }, profile) as unknown as Budget;
  const macroKcal = (b: Budget) => b.protein_g * 4 + b.carbs_g * 4 + b.fat_g * 9;

  it("a man of 34, 178 cm, 83 kg, lightly active, losing 0.5 kg a week: 1,777.5 × 1.375 = 2,444; − 550 → 1,890 kcal", () => {
    const b = budget({});
    expect(b).toMatchObject({ maintenance: 2444, calories: 1890, dailyAdjustment: -554, effectiveWeeklyChangeKg: -0.5, floored: false, basis: "sex_specific", maintenanceRange: null });
    expect(Math.abs(macroKcal(b) - b.calories)).toBeLessThanOrEqual(7);
    // The asked pace is given, so there is nothing to explain.
    expect(b.note).not.toMatch(/budget gives about/);
  });

  it("takes an activity level or bodyweight asked about (in the member's own unit) in place of the saved one", () => {
    expect(budget({ activity: "active" })).toMatchObject({ maintenance: 2755, calories: 2210 });
    // 183 lb = 83.007 kg: the same budget, from pounds.
    expect(budget({ weight: 183 }, imperial)).toMatchObject({ maintenance: 2444, calories: 1890, inputs: { weightKg: 83.01 } });
  });

  it("keeps a deficit within 25% of maintenance (and says what pace that gives)", () => {
    // A woman of 28, 165 cm, 60 kg, mostly sitting, asking for 1 kg a week: 1,330.25 × 1.2 = 1,596; at most 399 below.
    const w = budget({ weekly_change_kg: -1 }, { ...metric, sex: "female", age: 28, heightCm: 165, weightKg: 60, activity: "sedentary" });
    expect(w).toMatchObject({ maintenance: 1596, calories: 1200, dailyAdjustment: -396, effectiveWeeklyChangeKg: -0.36, floored: false });
    expect(w.note).toContain("This budget gives about -0.36 kg/week, not -1: the app keeps a deficit within 25% of maintenance and at most 1,000 kcal a day.");
    // A man of 30, 185 cm, 120 kg, very active: 2,211.25 × 1.725 = 3,814; 25% (953.5) binds before 1,000.
    expect(budget({ weekly_change_kg: -1 }, { ...metric, age: 30, heightCm: 185, weightKg: 120, activity: "very_active" })).toMatchObject({
      maintenance: 3814,
      calories: 2860,
      effectiveWeeklyChangeKg: -0.87,
    });
  });

  it("never cuts more than 1,000 kcal a day, so 1 kg a week is never quite reached", () => {
    // A man of 25, 190 cm, 150 kg, very active: 2,567.5 × 1.725 = 4,429; 1,100 asked, 1,000 given.
    const big = { ...metric, age: 25, heightCm: 190, weightKg: 150, activity: "very_active" as const, goal: "build_muscle" as const };
    const b = budget({ weekly_change_kg: -1 }, big);
    expect(b).toMatchObject({ maintenance: 4429, calories: 3430, effectiveWeeklyChangeKg: -0.91 });
    expect(b.note).toContain("about -0.91 kg/week, not -1: the app keeps a deficit within 25% of maintenance and at most 1,000 kcal a day.");
    // Gaining 0.5 kg a week: + 550 → 4,980, as asked.
    const gain = budget({ weekly_change_kg: 0.5 }, big);
    expect(gain).toMatchObject({ maintenance: 4429, calories: 4980, effectiveWeeklyChangeKg: 0.5 });
    expect(gain.note).not.toMatch(/budget gives about/);
  });

  it("raises a budget below the floor to the floor (1,200 kcal for a woman), and says so", () => {
    // A woman of 45, 160 cm, 55 kg, mostly sitting: 1,164 × 1.2 = 1,397; 25% below is 1,047.75 → 1,050 → raised to 1,200.
    const b = budget({ weekly_change_kg: -0.5 }, { ...metric, sex: "female", age: 45, heightCm: 160, weightKg: 55, activity: "sedentary" });
    expect(b).toMatchObject({ maintenance: 1397, calories: 1200, floored: true, effectiveWeeklyChangeKg: -0.18 });
    expect(b.note).toContain("This budget gives about -0.18 kg/week, not -0.5: the app never sets a budget below 1,200 kcal.");
    // Maintenance itself below the floor: holding steady gives a small gain, for the floor's reason.
    // A woman of 70, 150 cm, 45 kg, mostly sitting: 876.5 × 1.2 = 1,052 → 1,050 → raised to 1,200 (+148 a day).
    const small = budget({ weekly_change_kg: 0 }, { ...metric, sex: "female", age: 70, heightCm: 150, weightKg: 45, activity: "sedentary" });
    expect(small).toMatchObject({ maintenance: 1052, calories: 1200, floored: true, effectiveWeeklyChangeKg: 0.13 });
    expect(small.note).toContain("This budget gives about 0.13 kg/week, not 0: the app never sets a budget below 1,200 kcal.");
  });

  it("without Male or Female recorded, uses the midpoint and shows the range either way (± 83 × the activity factor)", () => {
    // 40, 175 cm, 80 kg, active: (800 + 1,093.75 − 200 − 78) × 1.55 = 2,504; range 2,375–2,633.
    const b = budget({ weekly_change_kg: 0 }, { ...metric, sex: null, age: 40, heightCm: 175, weightKg: 80, activity: "active" });
    expect(b).toMatchObject({ maintenance: 2504, calories: 2500, basis: "midpoint", maintenanceRange: [2375, 2633], floored: false });
    expect(b.effectiveWeeklyChangeKg).toBeCloseTo(0, 9);
  });

  it("accepts only the paces the app offers, the same list in both schemas, and refuses any other with the reason", () => {
    const calcDef = coachToolDefinitions().find((d) => d.name === "calculate")!;
    const props = (calcDef.input_schema as { properties: Record<string, { anyOf?: { enum?: number[] }[]; enum?: number[] }> }).properties;
    const sent = props.weekly_change_kg!.enum ?? props.weekly_change_kg!.anyOf?.find((x) => x.enum)?.enum;
    expect(sent).toEqual([...WEEKLY_RATES_KG]);
    for (const pace of WEEKLY_RATES_KG) expect(validateToolInput("calculate", { ...base, operation: "calorie_budget", weekly_change_kg: pace }).ok).toBe(true);
    // 0.4 kg (a pound is 0.454 kg) used to pass and give the budget for no change at all, without saying so.
    for (const pace of [-0.4, -0.45, 0.1, -0.9]) {
      const r = validateToolInput("calculate", { ...base, operation: "calorie_budget", weekly_change_kg: pace });
      expect(r.ok, String(pace)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/weekly_change_kg: use one of the app's paces: -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5 kg per week/);
    }
  });
});

describe("training volume and the next load step", () => {
  it("counts completed working sets only: reps × load", () => {
    const work = { reps: 5, weightKg: 100, completed: true };
    const curls = { reps: 8, weightKg: 22.5, completed: true };
    expect(
      totalVolume([work, work, work, { ...work, weightKg: 60, isWarmup: true }, { ...work, completed: false }, { reps: 12, weightKg: null, completed: true }, curls, curls, curls, curls]),
    ).toBe(3 * 5 * 100 + 4 * 8 * 22.5);
  });

  it("steps 5 kg / 10 lb for lower-body barbell lifts and 2.5 kg / 5 lb for upper-body lifts, on the member's own plates", () => {
    expect(loadIncrementKg(["quadriceps", "glutes"], ["barbell"], "metric")).toBe(5);
    expect(loadIncrementKg(["chest"], ["barbell"], "metric")).toBe(2.5);
    expect(loadIncrementKg(["chest"], ["dumbbell"], "metric")).toBe(2);
    expect(loadIncrementKg(["quadriceps"], ["barbell"], "imperial")).toBeCloseTo(10 * KG_PER_LB, 12);
    expect(loadIncrementKg(["chest"], ["barbell"], "imperial")).toBeCloseTo(5 * KG_PER_LB, 12);
    // 225 lb squat + 10 lb = 235 lb; 185 lb bench + 5 lb = 190 lb (kept in kg, exactly on the pound grid).
    expect(roundLoadKg(225 * KG_PER_LB + loadIncrementKg(["quadriceps"], ["barbell"], "imperial"), "imperial")).toBeCloseTo(235 * KG_PER_LB, 9);
    expect(roundLoadKg(185 * KG_PER_LB + loadIncrementKg(["chest"], ["barbell"], "imperial"), "imperial")).toBeCloseTo(190 * KG_PER_LB, 9);
    expect(roundLoadKg(100 + 5, "metric")).toBe(105);
    expect(roundLoadKg(101.2, "metric")).toBe(100);
  });

  it("gives every dumbbell and kettlebell lift in the catalog the hand-held step: 2 kg, or 5 lb, a hand", () => {
    // The step used to look for "dumbbells" and "kettlebells", names the catalog never uses, so none of these got it.
    const handheld = EXERCISES.filter((e) => e.equipment.some((q) => q === "dumbbell" || q === "kettlebell"));
    expect(handheld.length).toBeGreaterThanOrEqual(46);
    for (const e of handheld) {
      expect(loadIncrementKg(primaryRegions(e.primary), e.equipment, "metric"), e.slug).toBe(2);
      expect(loadIncrementKg(primaryRegions(e.primary), e.equipment, "imperial"), e.slug).toBeCloseTo(5 * KG_PER_LB, 12);
    }
  });
});
