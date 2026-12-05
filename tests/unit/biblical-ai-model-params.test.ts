// @vitest-environment node
import { describe, expect, it } from "vitest";
import { callToolMessage, toolCallParams } from "@/lib/biblical-ai/model-params";

/**
 * Per-model request settings: Sonnet 5.5 rejects a forced tool call; Haiku 5.5 runs with thinking off. Every model is
 * asked for one tool call per reply (Phase 5, Stage B: Haiku with the tool forced called it six or more times in one
 * reply, and the corrective request that followed was refused by the API).
 */
describe("Biblical AI request settings by model", () => {
  it("Haiku 5.5: the tool is forced and thinking is off", () => {
    expect(toolCallParams("claude-haiku-5-5", "submit_study")).toEqual({ tool_choice: { type: "tool", name: "submit_study", disable_parallel_tool_use: true }, thinking: { type: "disabled" }, forced: true });
  });

  it("Sonnet 5.5: no forced tool call (a 400 there), thinking off between tools", () => {
    expect(toolCallParams("claude-sonnet-5-5", "submit_study")).toEqual({ tool_choice: { type: "auto", disable_parallel_tool_use: true }, thinking: { type: "between_tools" }, forced: false });
  });

  it("other current models that reject forced tool calls get auto, with thinking left to the model", () => {
    for (const m of ["claude-opus-5-5", "claude-fable-5-2", "claude-fable-5-1"]) {
      const p = toolCallParams(m, "submit_plan");
      expect(p.tool_choice, m).toEqual({ type: "auto", disable_parallel_tool_use: true });
      expect(p.thinking, m).toBeUndefined();
      expect(p.forced).toBe(false);
    }
  });

  it("the nudge names the tool", () => {
    expect(callToolMessage("submit_plan")).toMatch(/Call the submit_plan tool now/);
  });
});
