// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { PROVIDER_MESSAGE_KEYS, providerErrorSummary, providerMessageKey } from "@/lib/ai/provider-error";
import { requestLimitProblems } from "@/lib/ai/request-limits";

/**
 * What the app keeps about a provider error (Phase 5, Stage B review): status, error type, request id and a fixed key for
 * the cause, never the provider's wording (an invalid-request message can quote what was sent).
 */
const apiError = (status: number, type: string, message: string, requestId?: string) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, message, new Headers(requestId ? { "request-id": requestId } : {}));

const user = { role: "user", content: "Hi" };
// Well-formed strict tools (closed objects), so that each body below breaks exactly one rule.
const tools = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `t${i}`, strict: true, input_schema: { type: "object", properties: {}, required: [], additionalProperties: false } }));
const strictTool = (properties: Record<string, unknown>, required: string[]) => ({ name: "s", strict: true, input_schema: { type: "object", properties, required, additionalProperties: false } });
const props = (n: number, schema: Record<string, unknown>) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, schema]));

describe("provider error summaries", () => {
  it("names the two Stage B causes from the live API's own words", () => {
    expect(providerMessageKey("tools: Too many strict tools (25). The maximum number of strict tools supported is 20.")).toBe("too_many_strict_tools");
    expect(providerMessageKey("messages.2: `tool_use` ids were found without `tool_result` blocks immediately after: toolu_01ABC. Each `tool_use` block must have a corresponding `tool_result` block in the next message.")).toBe("tool_use_without_result");
    expect(providerMessageKey("prompt is too long: 250000 tokens > 200000 maximum")).toBe("prompt_too_long");
    expect(providerMessageKey("Something nobody has seen before")).toBe("other");
    expect(providerMessageKey("")).toBeNull();
    expect(providerMessageKey(undefined)).toBeNull();
  });

  it("names every problem the app's own request rules report, so the stand-in's refusals are classified like the live API's", () => {
    const assistantTwoCalls = { role: "assistant", content: [{ type: "tool_use", id: "toolu_a", name: "t", input: {} }, { type: "tool_use", id: "toolu_b", name: "t", input: {} }] };
    const bodies: [string, Record<string, unknown>][] = [
      ["too_many_strict_tools", { model: "claude-haiku-5-5", max_tokens: 10, tools: tools(21), messages: [user] }],
      ["too_many_cache_breakpoints", { model: "claude-haiku-5-5", max_tokens: 10, system: Array.from({ length: 5 }, () => ({ type: "text", text: "x", cache_control: { type: "ephemeral" } })), messages: [user] }],
      ["tool_choice_unsupported", { model: "claude-opus-5-5", max_tokens: 10, tools: tools(1), tool_choice: { type: "tool", name: "t0" }, messages: [user] }],
      ["too_many_optional_params", { model: "claude-haiku-5-5", max_tokens: 10, tools: [strictTool(props(25, { type: "string" }), [])], messages: [user] }],
      ["too_many_union_params", { model: "claude-haiku-5-5", max_tokens: 10, tools: [strictTool(props(17, { type: ["string", "null"] }), Object.keys(props(17, {})))], messages: [user] }],
      ["strict_schema_unsupported", { model: "claude-haiku-5-5", max_tokens: 10, tools: [strictTool({ n: { type: "integer", minimum: 1 } }, ["n"])], messages: [user] }],
      ["prefill_unsupported", { model: "claude-opus-5-5", max_tokens: 10, messages: [user, { role: "assistant", content: "{" }] }],
      ["thinking_budget_unsupported", { model: "claude-opus-5-5", max_tokens: 10, thinking: { type: "enabled", budget_tokens: 1024 }, messages: [user] }],
      ["sampling_unsupported", { model: "claude-opus-5-5", max_tokens: 10, temperature: 0, messages: [user] }],
      ["tool_use_without_result", { model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistantTwoCalls, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "1" }] }] }],
      ["tool_result_without_use", { model: "claude-haiku-5-5", max_tokens: 10, messages: [user, { role: "assistant", content: [{ type: "tool_use", id: "toolu_a", name: "t", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_a", content: "1" }, { type: "tool_result", tool_use_id: "toolu_gone", content: "2" }] }] }],
    ];
    for (const [key, body] of bodies) {
      const problems = requestLimitProblems(body);
      expect(problems, key).toHaveLength(1);
      expect(providerMessageKey(problems[0]), problems[0]).toBe(key);
    }
    // Every key is one word of lower-case letters and underscores (safe in a log line), and none is listed twice.
    const keys = PROVIDER_MESSAGE_KEYS.map(([k]) => k);
    expect(keys.every((k) => /^[a-z_]+$/.test(k))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps the status, the API's error type, the request id and the cause, and never the provider's wording", () => {
    const message = "prompt is too long: 250000 tokens > 200000 maximum (org_abc123, member text: my knee hurts)";
    const err = apiError(400, "invalid_request_error", message, "req_011CABCdef123");
    expect(err).toBeInstanceOf(Anthropic.BadRequestError);
    const s = providerErrorSummary(err);
    expect(s).toEqual({ status: 400, errorType: "invalid_request_error", requestId: "req_011CABCdef123", messageKey: "prompt_too_long" });
    expect(JSON.stringify(s)).not.toMatch(/org_abc123|knee|250000/);
    // An overloaded provider: a different status and type, an unknown cause.
    expect(providerErrorSummary(apiError(529, "overloaded_error", "Overloaded"))).toEqual({ status: 529, errorType: "overloaded_error", requestId: null, messageKey: "other" });
  });

  it("keeps only well-formed values: a strange error type or request id is never copied into the logs", () => {
    const s = providerErrorSummary(apiError(400, "invalid request <script>", "x", "req_<script>alert(1)</script>"));
    expect(s.errorType).toBe("unrecognised");
    expect(s.requestId).toBeNull();
    // Not a provider error at all (a database error, a defect): nothing to report.
    expect(providerErrorSummary(new Error("relation does not exist"))).toEqual({ status: null, errorType: null, requestId: null, messageKey: null });
    expect(providerErrorSummary("text")).toEqual({ status: null, errorType: null, requestId: null, messageKey: null });
    // A connection failure is a provider error without a status or body.
    expect(providerErrorSummary(new Anthropic.APIConnectionError({ message: "socket hang up" }))).toEqual({ status: null, errorType: null, requestId: null, messageKey: null });
  });
});
