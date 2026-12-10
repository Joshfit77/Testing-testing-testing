import { describe, expect, it } from "vitest";
import { runToolRound } from "@/server/coach/tools";

/** Performance plan, rank 4: a round's read-only lookups run together; proposals after them, one at a time, in order. */
describe("runToolRound", () => {
  const outcome = (content: string) => ({ content, isError: false });

  it("runs the read-only lookups at the same time and keeps the model's order in the results", async () => {
    let running = 0;
    let most = 0;
    const calls = [{ name: "get_recent_workouts", ms: 30 }, { name: "get_sleep_summary", ms: 5 }, { name: "calculate", ms: 15 }];
    const out = await runToolRound(calls, async (c) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, c.ms));
      running--;
      return outcome(c.name);
    });
    expect(most).toBe(3);
    expect(out.map((o) => o.content)).toEqual(["get_recent_workouts", "get_sleep_summary", "calculate"]);
  });

  it("runs proposals one at a time, after the lookups, in the order asked, so the first proposal is the one kept", async () => {
    const log: string[] = [];
    let running = 0;
    const calls = [{ name: "propose_target_load" }, { name: "get_exercise_history" }, { name: "propose_deload_week" }, { name: "search_exercises" }];
    const out = await runToolRound(calls, async (c) => {
      running++;
      if (c.name.startsWith("propose_")) expect(running).toBe(1);
      log.push(`start ${c.name}`);
      await new Promise((r) => setTimeout(r, 5));
      log.push(`end ${c.name}`);
      running--;
      return outcome(c.name);
    });
    expect(out.map((o) => o.content)).toEqual(calls.map((c) => c.name));
    const firstProposal = log.indexOf("start propose_target_load");
    expect(log.indexOf("end get_exercise_history")).toBeLessThan(firstProposal);
    expect(log.indexOf("end search_exercises")).toBeLessThan(firstProposal);
    expect(log.indexOf("end propose_target_load")).toBeLessThan(log.indexOf("start propose_deload_week"));
  });

  it("an empty round runs nothing", async () => {
    expect(await runToolRound([], async () => outcome("x"))).toEqual([]);
  });
});
