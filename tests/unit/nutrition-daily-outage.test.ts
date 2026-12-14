// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getNutritionDaily } from "@/server/services/progress";
import { DatabaseReadError, isReadOutageError } from "@/lib/supabase/read-error";

/**
 * The 14-day history on Nutrition (and the charts and weekly reports) reads the member's meals. When that read got no
 * answer (the read deadline, a network error) or a 5xx, the raw error was thrown, which the page couldn't tell from a
 * coding mistake, so Nutrition answered with the error page (a 500) instead of "try again". It now throws
 * DatabaseReadError for an outage; a refused query (4xx) is thrown as it was.
 */
function failingMeals(answer: { error: unknown; status: number }) {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "lte", "order"]) chain[m] = () => chain;
  chain.range = () => ({ then: (resolve: (v: unknown) => unknown) => resolve({ data: null, ...answer }) });
  return { from: () => chain } as unknown as SupabaseClient;
}
const NO_ANSWER = { message: "AbortError: The database read took longer than 8000 ms", details: "", hint: "", code: "" };

describe("the daily nutrition read when the meals can't be read", () => {
  it("no answer (the read deadline): DatabaseReadError, which a page turns into 'try again'", async () => {
    const err = await getNutritionDaily(failingMeals({ error: NO_ANSWER, status: 0 }), "member-1", "2026-12-01", "2026-12-14").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DatabaseReadError);
    expect((err as Error).message).toBe("A database read failed (nutrition_daily)");
    expect(isReadOutageError(err)).toBe(true);
  });

  it("a 5xx: the same", async () => {
    const err = await getNutritionDaily(failingMeals({ error: { message: "upstream", code: "XX000" }, status: 503 }), "member-1", "2026-12-01", "2026-12-14").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DatabaseReadError);
  });

  it("a refused query (4xx) is thrown as it was, not reported as an outage", async () => {
    const refused = { message: "column x does not exist", code: "42703" };
    const err = await getNutritionDaily(failingMeals({ error: refused, status: 400 }), "member-1", "2026-12-01", "2026-12-14").catch((e: unknown) => e);
    expect(err).toBe(refused);
    expect(isReadOutageError(err)).toBe(false);
  });
});
