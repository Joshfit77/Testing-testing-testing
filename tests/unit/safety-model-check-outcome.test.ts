// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAFETY_CHECK_TOOL } from "@/lib/safety/model-check";
import { observeSafetyChecks, runSafetyModelCheck, safetyCheckOutcomeOf, type SafetyCheckOutcomeEvent } from "@/server/services/safety-model-check";

/**
 * How each small-model safety check ended: answered, replied without reporting, timed out, refused
 * with a status, or cancelled. Before this, only failures were logged, as errors, so no run could give the check's
 * time-out or failure rate. Every outcome is returned, logged as an event with names and numbers only, and passed to
 * observers (the evaluation harnesses). Stand-in clients only; nothing is sent anywhere.
 */
const HAIKU = "claude-haiku-5-5";
const usage = { input_tokens: 900, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const reply = (content: unknown[]) => ({ id: "m", type: "message", role: "assistant", model: HAIKU, content, stop_reason: "tool_use", stop_sequence: null, usage });

function client(answer: () => unknown) {
  return {
    messages: {
      create: async (_params: unknown, options: { signal?: AbortSignal }) => {
        const a = answer();
        if (a === "hang") return await new Promise((_, reject) => options.signal?.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError())));
        if (a instanceof Error) throw a;
        return a;
      },
    },
  } as unknown as Anthropic;
}

describe("the safety check's outcome", () => {
  const seen: SafetyCheckOutcomeEvent[] = [];
  const stop = observeSafetyChecks((e) => seen.push(e));
  afterEach(() => {
    seen.length = 0;
    vi.restoreAllMocks();
  });

  it("a reply with the tool is answered; a reply without it is no_tool_call", async () => {
    const ok = await runSafetyModelCheck({ client: client(() => reply([{ type: "tool_use", id: "t", name: SAFETY_CHECK_TOOL.name, input: { signals: [] } }])), model: HAIKU, assistant: "coach", message: "x" });
    expect(ok).toMatchObject({ answered: true, outcome: "answered" });
    const text = await runSafetyModelCheck({ client: client(() => reply([{ type: "text", text: "nothing" }])), model: HAIKU, assistant: "biblical", message: "x" });
    expect(text).toMatchObject({ answered: false, outcome: "no_tool_call" });
    expect(seen.map((e) => [e.assistant, e.outcome])).toEqual([
      ["coach", "answered"],
      ["biblical", "no_tool_call"],
    ]);
    expect(seen.every((e) => e.ms >= 0)).toBe(true);
  });

  it("a stand-in that never answers gives timed_out within the check's limit; a 500 gives failed:500", async () => {
    const hung = await runSafetyModelCheck({ client: client(() => "hang"), model: HAIKU, assistant: "coach", message: "x", timeoutMs: 30 });
    expect(hung).toMatchObject({ answered: false, outcome: "timed_out", crisis: false });
    const down = await runSafetyModelCheck({ client: client(() => new Anthropic.InternalServerError(500, { type: "error", error: { type: "api_error", message: "down" } }, "down", new Headers())), model: HAIKU, assistant: "coach", message: "x" });
    expect(down).toMatchObject({ answered: false, outcome: "failed:500", error: { status: 500 } });
    const lost = await runSafetyModelCheck({ client: client(() => new Anthropic.APIConnectionError({ message: "reset" })), model: HAIKU, assistant: "coach", message: "x" });
    expect(lost.outcome).toBe("failed:connection");
    expect(seen.map((e) => e.outcome)).toEqual(["timed_out", "failed:500", "failed:connection"]);
  });

  it("a cancel by the member is recorded as cancelled and still passed on", async () => {
    const ctl = new AbortController();
    const p = runSafetyModelCheck({ client: client(() => "hang"), model: HAIKU, assistant: "biblical", message: "x", signal: ctl.signal, timeoutMs: 5_000 });
    ctl.abort();
    await expect(p).rejects.toBeInstanceOf(Anthropic.APIUserAbortError);
    expect(seen.map((e) => e.outcome)).toEqual(["cancelled"]);
  });

  it("is logged as an event with names and numbers only, and an observer that throws changes nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const off = observeSafetyChecks(() => {
      throw new Error("observer failed");
    });
    const r = await runSafetyModelCheck({ client: client(() => reply([{ type: "tool_use", id: "t", name: SAFETY_CHECK_TOOL.name, input: { signals: ["self_harm"] } }])), model: HAIKU, assistant: "coach", message: "a private message" });
    off();
    expect(r).toMatchObject({ answered: true, crisis: true, outcome: "answered" });
    const lines = info.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>).filter((l) => l.scope === "ai.safety_model_check.outcome");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: "info", assistant: "coach", outcome: "answered" });
    expect(JSON.stringify(lines[0])).not.toMatch(/private message|self_harm/);
  });

  it("classifies a thrown error without a request", () => {
    expect(safetyCheckOutcomeOf(new Anthropic.APIConnectionTimeoutError(), false)).toBe("timed_out");
    expect(safetyCheckOutcomeOf(new Anthropic.RateLimitError(429, undefined, "slow", new Headers()), false)).toBe("failed:429");
    expect(safetyCheckOutcomeOf(new Error("x"), false)).toBe("failed:connection");
    expect(safetyCheckOutcomeOf(new Anthropic.APIConnectionTimeoutError(), true)).toBe("cancelled");
  });

  it("stops calling an observer once it is removed", async () => {
    stop();
    await runSafetyModelCheck({ client: client(() => reply([])), model: HAIKU, assistant: "coach", message: "x" });
    expect(seen).toEqual([]);
  });
});

describe("reading the outcome never throws (it runs where the check fails open)", () => {
  it("a provider library without the time-out or status error classes gives failed:connection, not an exception", () => {
    const lib = Anthropic as unknown as Record<string, unknown>;
    const saved = { timeout: lib.APIConnectionTimeoutError, api: lib.APIError };
    try {
      lib.APIConnectionTimeoutError = undefined;
      expect(() => safetyCheckOutcomeOf(new Error("timeout"), false)).not.toThrow();
      expect(safetyCheckOutcomeOf(new Error("timeout"), false)).toBe("failed:connection");
      lib.APIError = undefined;
      expect(safetyCheckOutcomeOf(new Error("timeout"), false)).toBe("failed:connection");
      expect(safetyCheckOutcomeOf(new Error("timeout"), true)).toBe("cancelled");
    } finally {
      lib.APIConnectionTimeoutError = saved.timeout;
      lib.APIError = saved.api;
    }
  });
});
