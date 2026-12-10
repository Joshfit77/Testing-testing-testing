import { afterAll, describe, expect, it } from "vitest";
import { type FitnessProgress, runFitnessEval } from "../../scripts/ai-eval/fitness-eval";
import { snapshotAiBudgets, stackAvailable } from "./helpers";

/**
 * A coach run reports what it has done after every item, and once more when it fails part-way, after its budget proxy
 * has closed (so what it spent is final). (Its own file: the coach keeps one API client per process, pointed at the
 * first run's local proxy.)
 */
const available = await stackAvailable();

describe.skipIf(!available)("Fitness AI evaluation harness saves as it goes (self-test)", () => {
  let restoreBudgets: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await restoreBudgets?.();
  });

  it("a run stopped after k items has reported those k items, then settles with the reason", { timeout: 300_000 }, async () => {
    restoreBudgets = await snapshotAiBudgets();
    const seen: FitnessProgress[] = [];
    const run = runFitnessEval({
      set: "development",
      mode: "self-test",
      only: ["D01", "D02", "D03", "D04"],
      supabase: { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY! },
      log: () => {},
      onProgress: (p) => {
        seen.push({ ...p, records: p.records.map((r) => ({ ...r })) });
        // A fault outside any item, after the second: the run stops there.
        if (!p.closed && p.records.length === 2) throw new Error("stopped by the test after two items");
      },
    });
    await expect(run).rejects.toThrow(/stopped by the test/);
    const open = seen.filter((p) => !p.closed);
    expect(open.map((p) => p.records.map((r) => r.item))).toEqual([["D01"], ["D01", "D02"]]);
    expect(open.every((p) => p.meta.inProgress === true)).toBe(true);
    const closed = seen.filter((p) => p.closed);
    expect(closed).toHaveLength(1);
    expect(closed[0]!.records.map((r) => r.item)).toEqual(["D01", "D02"]);
    expect(closed[0]!.meta.stopped).toMatch(/^the run failed: stopped by the test after two items/);
    expect(closed[0]!.meta.inProgress).toBeUndefined();
  });
});
