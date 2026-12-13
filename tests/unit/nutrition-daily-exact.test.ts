// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getNutritionDaily } from "@/server/services/progress";

/**
 * The daily nutrition figures (charts, the Nutrition screen, weekly reports) are rounded from an exact sum. The food
 * columns hold one decimal place, but adding them as decimals could land just under a half (21.4999… for foods that
 * add up to 21.5) and round down, and which way it went depended on the order the foods were read in.
 */
function mealsClient(meals: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "lte", "order"]) chain[m] = () => chain;
  chain.range = (from: number, to: number) => ({ then: (resolve: (v: unknown) => unknown) => resolve({ data: meals.slice(from, to + 1), error: null }) });
  return { from: () => chain } as unknown as SupabaseClient;
}
const food = (protein_g: number) => ({ calories: protein_g * 4, protein_g, carbs_g: protein_g, fat_g: protein_g });
const PROTEIN = [1, 8, 8, 0.9, 3.2, 0.4]; // 21.5 g exactly; added as decimals in this order, 21.499999999999996

describe("daily nutrition is rounded from an exact sum", () => {
  it("foods that add up to 21.5 g read as 22 g, not 21 g", async () => {
    const [day] = await getNutritionDaily(mealsClient([{ id: "m1", eaten_on: "2026-12-01", meal_items: PROTEIN.map(food) }]), "member-1", "2026-12-01", "2026-12-01");
    expect(day).toEqual({ date: "2026-12-01", calories: 86, protein: 22, carbs: 22, fat: 22, items: 6 });
  });

  it("the same whichever order and meals the foods arrive in", async () => {
    const orders = [PROTEIN, [...PROTEIN].reverse(), [0.4, 8, 1, 3.2, 0.9, 8]];
    const results = [];
    for (const order of orders) {
      const split = [order.slice(0, 2), order.slice(2)].map((items, n) => ({ id: `m${n}`, eaten_on: "2026-12-01", meal_items: items.map(food) }));
      results.push((await getNutritionDaily(mealsClient(split), "member-1", "2026-12-01", "2026-12-01"))[0]);
    }
    for (const r of results) expect(r).toEqual(results[0]);
    expect(results[0]!.protein).toBe(22);
  });
});
