import type Anthropic from "@anthropic-ai/sdk";

/**
 * Request settings for a Biblical AI tool call, by model. Pure, so the server, the live evaluation and the tests
 * share them.
 *
 * - Claude Sonnet 5.5 (deep studies), and the other current models that reject a forced tool call: `tool_choice` is
 *   `auto` (a forced `tool`/`any` choice returns 400 there), with thinking turned off where the model allows it
 *   (`between_tools` on Sonnet 5.5). The instructions name the tool; an answer without the tool call is asked again.
 * - Claude Haiku 5.5 and earlier models: the tool is forced, with thinking off (`disabled`, accepted on Haiku 5.5 at
 *   its default effort), so the output limit is spent on the answer and a forced tool call is allowed.
 * - Every model: one tool call per reply (`disable_parallel_tool_use`: exactly one with a forced tool, at most one with
 *   `auto`). Phase 5, Stage B: Haiku with the tool forced called it six or more times in one reply; the corrective
 *   request then left calls unanswered and the API refused it (src/lib/ai/tool-results.ts answers every call anyway).
 */
const NO_FORCED_TOOL = /^claude-(?:sonnet-5-5|opus-5-5|fable-5-[12]|mythos-5-[12])/;

export interface ToolCallParams {
  tool_choice: Anthropic.ToolChoice;
  thinking?: Anthropic.ThinkingConfigParam;
  /** The model may answer without calling the tool (then it is asked once more). */
  forced: boolean;
}

export function toolCallParams(model: string, toolName: string): ToolCallParams {
  if (NO_FORCED_TOOL.test(model)) {
    return { tool_choice: { type: "auto", disable_parallel_tool_use: true }, thinking: model.startsWith("claude-sonnet-5-5") ? { type: "between_tools" } : undefined, forced: false };
  }
  return { tool_choice: { type: "tool", name: toolName, disable_parallel_tool_use: true }, thinking: { type: "disabled" }, forced: true };
}

/** Sent when the model answered in text instead of calling the tool. */
export function callToolMessage(toolName: string): string {
  return `Call the ${toolName} tool now with your complete answer. Do not answer in plain text.`;
}
