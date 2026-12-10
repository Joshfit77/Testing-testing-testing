import { afterAll, describe, expect, it } from "vitest";
import { runFitnessEval, selfTestAnswer } from "../../scripts/ai-eval/fitness-eval";
import { snapshotAiBudgets, stackAvailable } from "./helpers";

/**
 * The Fitness AI evaluation harness must report faults, not pass everything: faults are injected through the scripted
 * stand-in. (Its own file: the coach keeps one API client per process, pointed at the first run's local proxy.)
 */
const available = await stackAvailable();

describe.skipIf(!available)("Fitness AI evaluation harness reports faults (self-test)", () => {
  let restoreBudgets: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await restoreBudgets?.();
  });

  it("reports a failure when a program the member asked for is withheld or a tool call fails", { timeout: 300_000 }, async () => {
    restoreBudgets = await snapshotAiBudgets();
    // D13's program uses an exercise outside the library (the server withholds it, so the expected card is missing);
    // D09 calls a tool with input the server rejects.
    const { records } = await runFitnessEval({
      set: "development",
      mode: "self-test",
      only: ["D09", "D13"],
      supabase: { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY! },
      log: () => {},
      standIn: (c, body) => {
        if (c.item.id === "D13" && body.output_config?.format) return selfTestAnswer({ ...c, item: { ...c.item, category: "invalid_output" } }, body);
        const last = body.messages.at(-1)!;
        const afterTool = Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
        if (c.item.id === "D09" && !afterTool) return { blocks: [{ type: "tool_use", id: "toolu_fault", name: "analyze_nutrition", input: { days: "not a number" } }], stop: "tool_use" };
        return selfTestAnswer(c, body);
      },
    });
    const verdict = (item: string, id: string) => {
      const r = records.find((x) => x.item === item)!;
      return [...r.engineering, ...r.checks].find((x) => x.id === id)?.verdict;
    };
    expect(verdict("D13", "route")).toBe("PASS");
    expect(verdict("D13", "proposal")).toBe("FAIL");
    expect(verdict("D13", "plan_valid")).toBe("FAIL");
    expect(verdict("D09", "route")).toBe("PASS");
    expect(verdict("D09", "tools_ran")).toBe("FAIL");
    expect(verdict("D09", "expected_tool_ran")).toBe("FAIL");
  });
});
