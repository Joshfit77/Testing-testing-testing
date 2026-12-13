// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getDashboardData } from "@/server/services/dashboard";
import { getNutritionDaily } from "@/server/services/progress";
import { isoDateInTz } from "@/lib/domain/dates";

/**
 * Today's food totals and the daily nutrition figures read the day's meals with their foods embedded. The API returns
 * at most 1,000 rows for an embedded list too, so a meal of 1,200 foods counted only 1,000 of them. A meal whose list
 * reaches that limit now has its foods read in full; other meals cost no extra request.
 */
type Call = { table: string; ops: [string, unknown[]][] };

/** Answers `meals` from `meals` (with each meal's embedded list cut at 1,000, as the API does) and `meal_items` by meal. */
function apiLike(meals: { id: string; eaten_on: string; foods: Record<string, number>[] }[]) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      let range: [number, number] = [0, 999];
      let mealId: string | null = null;
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "lt", "gt", "in", "order", "limit"]) {
        chain[m] = (...args: unknown[]) => {
          call.ops.push([m, args]);
          if (m === "eq" && args[0] === "meal_id") mealId = args[1] as string;
          return chain;
        };
      }
      chain.range = (from: number, to: number) => {
        call.ops.push(["range", [from, to]]);
        range = [from, Math.min(to, from + 999)];
        return chain;
      };
      const rows = () => {
        if (table === "meals") return meals.map((m) => ({ id: m.id, eaten_on: m.eaten_on, meal_items: m.foods.slice(0, 1000) }));
        if (table === "meal_items") return meals.find((m) => m.id === mealId)?.foods ?? [];
        return [];
      };
      chain.maybeSingle = async () => ({ data: null, error: null });
      chain.single = async () => ({ data: null, error: null });
      chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: rows().slice(range[0], range[1] + 1), error: null, count: 0 }).then(resolve, reject);
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}
const foods = (n: number) => Array.from({ length: n }, () => ({ calories: 1, protein_g: 0.5, carbs_g: 0, fat_g: 0 }));

describe("a meal of more than 1,000 foods is counted in full", () => {
  it("daily nutrition: all 1,200 foods of the big meal, and no extra request for an ordinary one", async () => {
    const { client, calls } = apiLike([
      { id: "big", eaten_on: "2026-12-01", foods: foods(1200) },
      { id: "small", eaten_on: "2026-12-01", foods: foods(999) },
    ]);
    const [day] = await getNutritionDaily(client, "member-1", "2026-12-01", "2026-12-01");
    expect(day).toMatchObject({ items: 2199, calories: 2199, protein: 1100 });
    const itemReads = calls.filter((c) => c.table === "meal_items");
    expect(itemReads.map((c) => c.ops.find(([m, a]) => m === "eq" && a[0] === "meal_id")?.[1][1])).toEqual(["big", "big"]);
    expect(itemReads.map((c) => c.ops.find(([m]) => m === "range")?.[1])).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it("today's totals on Home: all 1,200 foods", async () => {
    const today = isoDateInTz(new Date(), "UTC");
    const { client } = apiLike([{ id: "big", eaten_on: today, foods: foods(1200) }]);
    const data = await getDashboardData(client, "member-1", "UTC");
    expect(data.nutrition.calories).toBe(1200);
    expect(data.nutrition.protein_g).toBe(600);
  });
});
