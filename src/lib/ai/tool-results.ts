import type Anthropic from "@anthropic-ai/sdk";

/**
 * Answering a reply's tool calls when the app asks the model again (a correction, or a request to call the tool).
 *
 * The API refuses a request in which any `tool_use` of the previous assistant turn is left without a `tool_result` in
 * the very next message (src/lib/ai/request-limits.ts). Phase 5, Stage B: the everyday model, with the answer tool
 * forced, called it six or more times in one reply; the correction answered only the first call, and the API refused
 * it, so the member saw an error although a checked answer had been paid for (K-031 and K-059). Requests now ask for
 * one call at a time (`disable_parallel_tool_use`, src/lib/biblical-ai/model-params.ts), and every call a reply does
 * make is answered, in order, whatever the model does.
 */

/** Every tool call in a reply, in order (optionally only those to one tool). */
export function toolUsesOf(content: readonly Anthropic.ContentBlock[], name?: string): Anthropic.ToolUseBlock[] {
  return content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && (name === undefined || b.name === name));
}

/** What a call the app did not use is told: the model is asked for one call, with the whole answer. */
export const notUsedMessage = (toolName: string) => `Not used: call ${toolName} once, with the complete answer, in a single call.`;

/**
 * The next user turn after a reply whose answer the app asks for again: a `tool_result` for every tool call in the
 * reply, in the reply's order (the API requires each to be answered, and the results to come first in the message).
 * The chosen call (the one the app read, or the first) carries `message`; the others are told they were not used.
 * A reply with no tool call gets `message` as plain text.
 */
export function answerEveryToolCall(content: readonly Anthropic.ContentBlock[], chosenId: string | null, message: string, toolName: string): Anthropic.MessageParam {
  const calls = toolUsesOf(content);
  if (!calls.length) return { role: "user", content: message };
  const chosen = calls.some((c) => c.id === chosenId) ? chosenId : calls[0]!.id;
  return {
    role: "user",
    content: calls.map((c): Anthropic.ToolResultBlockParam => ({ type: "tool_result", tool_use_id: c.id, is_error: true, content: c.id === chosen ? message : notUsedMessage(toolName) })),
  };
}
