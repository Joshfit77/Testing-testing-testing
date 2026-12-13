// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getDashboardData } from "@/server/services/dashboard";
import { getNutritionDaily } from "@/server/services/progress";
import { isoDateInTz } from "@/lib/domain/dates";

/**
 * Today's food totals (Home, Profile, the Progress hub) and the daily nutrition chart read from the member's meals for
 * the day or range, with each meal's foods embedded, instead of from every food the member has ever logged joined to
 * its meal. Filtering the foods by a column of their embedded meal kept the database from narrowing to the day first,
 * so every render read the member's whole food history. The totals themselves are unchanged.
 */
type Call = { table: string; ops: [string, unknown[]][] };

/** A Supabase stand-in that records every query and answers each table from `rows` (paged by range). */
function recordingClient(rows: Record<string, unknown[]>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      let range: [number, number] | null = null;
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "gte", "lte", "lt", "gt", "in", "is", "order", "limit"]) {
        chain[m] = (...args: unknown[]) => {
          call.ops.push([m, args]);
          return chain;
        };
      }
      chain.range = (from: number, to: number) => {
        call.ops.push(["range", [from, to]]);
        range = [from, to];
        return chain;
      };
      const result = () => {
        const all = rows[table] ?? [];
        return { data: range ? all.slice(range[0], range[1] + 1) : all, error: null, count: all.length };
      };
      chain.maybeSingle = async () => ({ data: null, error: null });
      chain.single = async () => ({ data: null, error: null });
      chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const opsOf = (call: Call | undefined, name: string) => (call?.ops ?? []).filter(([m]) => m === name).map(([, a]) => a);
const embeddedMealFilters = (calls: Call[]) =>
  calls.flatMap((c) => c.ops.filter(([m, a]) => ["eq", "gte", "lte", "lt", "gt", "in"].includes(m) && typeof a[0] === "string" && (a[0] as string).startsWith("meal.")));

describe("today's food totals", () => {
  it("start from the member's logged, non-template meals for today and add up their embedded foods", async () => {
    const today = isoDateInTz(new Date(), "UTC");
    const { client, calls } = recordingClient({
      meals: [{ meal_items: [{ calories: 300, protein_g: 20 }, { calories: 120.5, protein_g: 4.5 }] }, { meal_items: [] }, { meal_items: [{ calories: 80, protein_g: 0 }] }],
    });
    const data = await getDashboardData(client, "member-1", "UTC");
    expect(data.nutrition.calories).toBe(500.5);
    expect(data.nutrition.protein_g).toBe(24.5);

    expect(calls.some((c) => c.table === "meal_items")).toBe(false);
    expect(embeddedMealFilters(calls)).toEqual([]);
    const meals = calls.find((c) => c.table === "meals");
    expect(String(opsOf(meals, "select")[0]?.[0])).toMatch(/meal_items\(\s*calories,\s*protein_g\s*\)/);
    const eqs = opsOf(meals, "eq");
    expect(eqs).toContainEqual(["user_id", "member-1"]);
    expect(eqs).toContainEqual(["eaten_on", today]);
    expect(eqs).toContainEqual(["status", "logged"]);
    expect(eqs).toContainEqual(["is_template", false]);
  });
});

describe("daily nutrition (charts and the Nutrition screen)", () => {
  it("pages through the member's meals in the range, never through every food they've logged", async () => {
    // 1,001 meals: one more than a page, so a second page is read. Each has two foods.
    const meals = Array.from({ length: 1001 }, (_, i) => ({
      eaten_on: i < 600 ? "2026-12-01" : "2026-12-02",
      meal_items: [
        { calories: 100, protein_g: 10, carbs_g: 5.5, fat_g: 2.1 },
        { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
      ],
    }));
    const { client, calls } = recordingClient({ meals });
    const days = await getNutritionDaily(client, "member-1", "2026-12-01", "2026-12-03");

    expect(days).toEqual([
      { date: "2026-12-01", calories: 60000, protein: 6000, carbs: 3300, fat: 1260, items: 1200 },
      { date: "2026-12-02", calories: 40100, protein: 4010, carbs: 2206, fat: 842, items: 802 },
      { date: "2026-12-03", calories: 0, protein: 0, carbs: 0, fat: 0, items: 0 },
    ]);
    expect(calls.some((c) => c.table === "meal_items")).toBe(false);
    expect(embeddedMealFilters(calls)).toEqual([]);
    const pages = calls.filter((c) => c.table === "meals");
    expect(pages.map((p) => opsOf(p, "range")[0])).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    for (const p of pages) {
      expect(String(opsOf(p, "select")[0]?.[0])).toMatch(/eaten_on,\s*meal_items\(\s*calories,\s*protein_g,\s*carbs_g,\s*fat_g\s*\)/);
      const filters = [...opsOf(p, "eq"), ...opsOf(p, "gte"), ...opsOf(p, "lte")];
      expect(filters).toEqual(expect.arrayContaining([["user_id", "member-1"], ["status", "logged"], ["is_template", false], ["eaten_on", "2026-12-01"], ["eaten_on", "2026-12-03"]]));
      expect(opsOf(p, "order").map((a) => a[0])).toEqual(["eaten_on", "id"]);
    }
  });
});
