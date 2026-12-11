// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { foldScript, normalizeRawAnswer, rawAnswerSchema, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { ANSWER_FORMAT, RefusedError, runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { passageText } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { DEFAULT_PROVIDER_DEADLINE_MS } from "@/server/services/provider-deadline";

/**
 * The shared answer request (app and live evaluation) with a stand-in client: structured output for the models that
 * can't be forced to call a tool, the tool forced elsewhere, cut-off retries, one correction, the fallback model, and
 * the cost hook the evaluation's budget uses. Found by the live evaluation of 2026-11-29: Sonnet answered in plain text
 * instead of calling the tool on 40 of 142 turns, and answers were cut off at the output limit.
 */
const GOOD = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }] };
const deps: ValidationDeps = { passageText, verseHasStrong, documents: new Map(), retrieved: ["John 3:16"] };
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

type Reply = { kind: "tool"; input: unknown } | { kind: "json"; input: unknown } | { kind: "text"; text: string } | { kind: "stop"; stop: "max_tokens" | "refusal" } | { kind: "bad_request" };
function fakeClient(replies: Reply[]) {
  const sent: Record<string, unknown>[] = [];
  const options: Record<string, unknown>[] = [];
  const client = {
    messages: {
      create: async (params: Record<string, unknown>, opts: Record<string, unknown> = {}) => {
        sent.push(params);
        options.push(opts);
        const r = replies.length > 1 ? replies.shift()! : replies[0]!;
        if (r.kind === "bad_request") throw new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: "output_config not supported" } }, "output_config not supported", new Headers());
        const content =
          r.kind === "tool" ? [{ type: "tool_use", id: "t1", name: "submit_study", input: r.input }] : r.kind === "json" ? [{ type: "text", text: JSON.stringify(r.input) }] : r.kind === "text" ? [{ type: "text", text: r.text }] : [{ type: "text", text: "{\"answer\": \"cut" }];
        return { id: "m", type: "message", role: "assistant", model: params.model, content, stop_reason: r.kind === "stop" ? r.stop : r.kind === "tool" ? "tool_use" : "end_turn", stop_sequence: null, usage };
      },
    },
  };
  return { client: client as unknown as Anthropic, sent, options };
}
const base = { system: "SYSTEM", messages: [{ role: "user" as const, content: "What does John 3:16 mean?" }], maxTokens: 2800, maxAttempts: 2, validate: (raw: Parameters<typeof validateAnswer>[0]) => validateAnswer(raw, deps, "standard") };

describe("the shared answer request", () => {
  it("Sonnet 5.5: the answer is requested as structured output (the answer schema, objects closed), with no tool", async () => {
    const { client, sent } = fakeClient([{ kind: "json", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5" });
    expect(r.validated?.answer.answer).toContain("God loved the world");
    expect(r.usedStructuredOutput).toBe(true);
    expect(r.answeredBy).toBe("claude-sonnet-5-5");
    expect(sent[0]).toMatchObject({ model: "claude-sonnet-5-5", output_config: { format: { type: "json_schema" } } });
    expect(sent[0]!.tools).toBeUndefined();
    expect(sent[0]!.tool_choice).toBeUndefined();
    expect(JSON.stringify(ANSWER_FORMAT.schema)).toMatch(/"additionalProperties":false/);
    expect((ANSWER_FORMAT.schema as { additionalProperties?: boolean }).additionalProperties).toBe(false);
  });

  it("Haiku 5.5: the tool is forced, thinking off; request options are always set (an undefined timeout is refused) and the limit is a signal the SDK won't retry", async () => {
    const { client, sent, options } = fakeClient([{ kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated).not.toBeNull();
    // No limit given: the features' default (provider-deadline.ts), as a signal; the SDK's own timeout lies past it.
    expect(Object.keys(options[0]!).sort()).toEqual(["signal", "timeout"]);
    expect(Object.values(options[0]!).every((v) => v !== undefined)).toBe(true);
    expect(options[0]!.signal).toBeInstanceOf(AbortSignal);
    expect(options[0]!.timeout).toBe(DEFAULT_PROVIDER_DEADLINE_MS + 10_000);
    const timed = fakeClient([{ kind: "tool", input: GOOD }]);
    await runAnswerLoop({ ...base, client: timed.client, model: "claude-haiku-5-5", timeoutMs: 90_000 });
    expect(timed.options[0]!.timeout).toBe(100_000);
    expect(timed.options[0]!.signal).toBeInstanceOf(AbortSignal);
    expect(sent[0]).toMatchObject({ tool_choice: { type: "tool", name: "submit_study" }, thinking: { type: "disabled" } });
    expect(sent[0]!.output_config).toBeUndefined();
  });

  it("an answer cut off at the output limit is asked again with 1.6 times the room", async () => {
    const { client, sent } = fakeClient([{ kind: "stop", stop: "max_tokens" }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated).not.toBeNull();
    expect(sent.map((s) => s.max_tokens)).toEqual([2800, 4480]);
  });

  it("quick answers: a first answer cut off doesn't use up the corrective request; other depths and the fallback unchanged (Stage B C18)", async () => {
    const bad = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
    const replies = (): Reply[] => [{ kind: "stop", stop: "max_tokens" }, { kind: "tool", input: bad }, { kind: "tool", input: GOOD }];
    const free = fakeClient(replies());
    const r = await runAnswerLoop({ ...base, client: free.client, model: "claude-haiku-5-5", freeCutOffRetry: true });
    expect(free.sent.map((s) => s.max_tokens)).toEqual([2800, 4480, 4480]);
    expect(JSON.stringify(free.sent[2]!.messages)).toMatch(/failed these checks/);
    expect(r.firstFailures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(r.validated?.failures).toEqual([]);
    // Without it (standard and deep answers), the re-ask is the second and last attempt, as before.
    const counted = fakeClient(replies());
    const c = await runAnswerLoop({ ...base, client: counted.client, model: "claude-haiku-5-5" });
    expect(counted.sent).toHaveLength(2);
    expect(c.validated?.failures.join(" ")).toMatch(/Hezekiah 3:5/);
    // Only one free re-ask: cut off twice, then a checked answer with no correction left.
    const twice = fakeClient([{ kind: "stop", stop: "max_tokens" }, { kind: "stop", stop: "max_tokens" }, { kind: "tool", input: bad }, { kind: "tool", input: GOOD }]);
    const t = await runAnswerLoop({ ...base, client: twice.client, model: "claude-haiku-5-5", freeCutOffRetry: true });
    expect(twice.sent).toHaveLength(3);
    expect(t.validated?.failures.join(" ")).toMatch(/Hezekiah 3:5/);
    // The fallback model is still asked once.
    const fb = fakeClient([{ kind: "text", text: "plain" }, { kind: "text", text: "plain" }, { kind: "stop", stop: "max_tokens" }, { kind: "tool", input: GOOD }]);
    const f = await runAnswerLoop({ ...base, client: fb.client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5", freeCutOffRetry: true });
    expect(fb.sent).toHaveLength(3);
    expect(f.validated).toBeNull();
  });

  it("nothing usable from Sonnet (unreadable twice): Haiku answers once, so the member still gets a checked answer", async () => {
    const { client, sent } = fakeClient([{ kind: "text", text: "Here is my answer in plain text." }, { kind: "text", text: "Still plain text." }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5" });
    expect(r.validated?.answer.answer).toContain("God loved the world");
    expect(r.usedFallback).toBe(true);
    expect(r.answeredBy).toBe("claude-haiku-5-5");
    expect(sent.map((s) => s.model)).toEqual(["claude-sonnet-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
    expect(sent[2]).toMatchObject({ tool_choice: { type: "tool", name: "submit_study" } });
  });

  it("a failed check gets one correction; the cost hook sees every request; a refusal with nothing checked throws", async () => {
    const costs: number[] = [];
    const bad = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
    const { client, sent } = fakeClient([{ kind: "tool", input: bad }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5", beforeCall: () => (c) => costs.push(c) });
    expect(r.firstFailures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(r.validated?.failures).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[1]!.messages)).toMatch(/failed these checks/);
    expect(costs).toHaveLength(2);
    expect(costs.every((c) => c > 0)).toBe(true);
    const refused = fakeClient([{ kind: "stop", stop: "refusal" }]);
    await expect(runAnswerLoop({ ...base, client: refused.client, model: "claude-haiku-5-5" })).rejects.toBeInstanceOf(RefusedError);
  });

  it("the corrective request says how to put a failed quotation right: the BSB words of the verse cited (Stage B C11)", async () => {
    const misquoted = { ...GOOD, answer: 'Jesus said that "God loved every single person in the whole wide world so very much" (John 3:16).' };
    const { client, sent } = fakeClient([{ kind: "tool", input: misquoted }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated?.failures).toEqual([]);
    expect(sent).toHaveLength(2);
    const correction = JSON.stringify(sent[1]!.messages);
    expect(correction).toMatch(/failed these checks:\\n- The quotation \\"God loved every single person/);
    expect(correction).toContain("How to put them right:");
    expect(correction).toContain("quote the BSB words of John 3:16 exactly, or give the point in your own words without quotation marks. John 3:16 in the BSB: For God so loved the world that He gave His one and only Son");
  });

  it("every request is logged (model, stop reason, tokens, cost, time; a failed one too) and the first checked answer is kept beside the corrected one (Stage B C19)", async () => {
    const bad = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
    const { client } = fakeClient([{ kind: "tool", input: bad }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.requests).toHaveLength(2);
    for (const q of r.requests) {
      expect(q).toMatchObject({ model: "claude-haiku-5-5", stopReason: "tool_use", inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 });
      expect(q.costMicros).toBeGreaterThan(0);
      expect(q.ms).toBeGreaterThanOrEqual(0);
    }
    expect(r.requests.reduce((a, q) => a + q.costMicros, 0)).toBe(r.costMicros);
    expect(r.firstChecked?.failures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(r.validated?.failures).toEqual([]);
    expect(r.firstChecked).not.toBe(r.validated);
    // Kept first time: the same object.
    const once = await runAnswerLoop({ ...base, client: fakeClient([{ kind: "tool", input: GOOD }]).client, model: "claude-haiku-5-5" });
    expect(once.firstChecked).toBe(once.validated);
    // A corrective request the API refused: logged as an error that cost nothing; the checked first answer is kept.
    const refused = await runAnswerLoop({ ...base, client: fakeClient([{ kind: "tool", input: bad }, { kind: "bad_request" }]).client, model: "claude-haiku-5-5" });
    expect(refused.requests.map((q) => q.stopReason)).toEqual(["tool_use", "error"]);
    expect(refused.requests[1]).toMatchObject({ costMicros: 0, inputTokens: 0, outputTokens: 0 });
    expect(refused.correctionError).toMatchObject({ status: 400 });
    // A cut-off answer is logged with its stop reason.
    const cut = await runAnswerLoop({ ...base, client: fakeClient([{ kind: "stop", stop: "max_tokens" }, { kind: "tool", input: GOOD }]).client, model: "claude-haiku-5-5" });
    expect(cut.requests.map((q) => q.stopReason)).toEqual(["max_tokens", "tool_use"]);
  });

  it("an answer that doesn't match the structure is asked again naming the fields to fix, and the fields are kept", async () => {
    // An over-long answer can't be repaired (the answer's text is never cut): asked again, naming the field.
    const tooLong = { ...GOOD, answer: `God loved the world (John 3:16). ${"Grace. ".repeat(1000)}` };
    const { client, sent } = fakeClient([{ kind: "tool", input: tooLong }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated).not.toBeNull();
    expect(r.schemaIssues).toHaveLength(1);
    expect(r.schemaIssues[0]).toMatch(/^answer: /);
    const correction = JSON.stringify(sent[1]!.messages);
    expect(correction).toMatch(/answer: /);
    expect(correction).toMatch(/Call submit_study again, fixing these/);
    // The model's text never goes into the issues: paths and limits only.
    expect(r.schemaIssues.join(" ")).not.toMatch(/God loved/);
  });

  it("mechanical shape slips are repaired before the check, so they cost no second request", async () => {
    const slips = {
      ...GOOD,
      scripture: ["John 3:16"],
      reflection_questions: "What does this show about God?",
      knowledge_used: ["a", "b", "c", "d", "e", "f", "g"],
      original_language: [{ reference: "John 3:16", strong: "G0025 (agapaō, to love)", explanation: "to love" }],
      history: [{ claim: "Written in the first century.", evidence: "tradition-ish" }],
      title: "A title that is far too long ".repeat(6),
    };
    const fixed = normalizeRawAnswer(slips) as Record<string, unknown>;
    expect(fixed.scripture).toEqual([{ reference: "John 3:16" }]);
    expect(fixed.reflection_questions).toEqual(["What does this show about God?"]);
    expect(fixed.knowledge_used).toHaveLength(6);
    expect((fixed.original_language as { strong: string }[])[0]!.strong).toBe("G0025");
    expect(fixed.history).toEqual([]);
    expect((fixed.title as string).length).toBeLessThanOrEqual(100);
    expect(rawAnswerSchema.safeParse(fixed).success).toBe(true);
    // In the loop: no structure issue and no second request for the shape (made-up document ids, like any content
    // problem, are still caught by the checks; they are left out here).
    const { knowledge_used: _ids, ...shapeOnly } = slips;
    const { client, sent } = fakeClient([{ kind: "tool", input: shapeOnly }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated).not.toBeNull();
    expect(r.schemaIssues).toEqual([]);
    expect(sent).toHaveLength(1);
    // Nothing is invented: a missing answer is still a structure failure.
    expect(rawAnswerSchema.safeParse(normalizeRawAnswer({ scripture: [] })).success).toBe(false);
  });

  // KI-07: each fake reply costs 200 micros on Haiku 5.5 (1,000 input and 200 output tokens) and 4,000 on Sonnet 5.5.
  it("per-question ceiling: once reached, no corrective request is sent and the first checked answer is kept", async () => {
    const bad = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
    const at = fakeClient([{ kind: "tool", input: bad }, { kind: "tool", input: GOOD }]);
    const stopped = await runAnswerLoop({ ...base, client: at.client, model: "claude-haiku-5-5", ceilingMicros: 200 });
    expect(at.sent).toHaveLength(1);
    expect(stopped.stoppedAtCeiling).toBe(true);
    expect(stopped.validated?.failures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(stopped.costMicros).toBe(200);
    // Below the ceiling nothing changes: the corrective request is sent and the corrected answer kept.
    const under = fakeClient([{ kind: "tool", input: bad }, { kind: "tool", input: GOOD }]);
    const normal = await runAnswerLoop({ ...base, client: under.client, model: "claude-haiku-5-5", ceilingMicros: 15_000 });
    expect(under.sent).toHaveLength(2);
    expect(normal.stoppedAtCeiling).toBeUndefined();
    expect(normal.validated?.failures).toEqual([]);
  });

  it("per-question ceiling: the re-ask and the fallback are not sent past it; the first request always is", async () => {
    const unreadable: Reply[] = [{ kind: "text", text: "Plain text." }, { kind: "text", text: "Plain text again." }, { kind: "tool", input: GOOD }];
    const one = fakeClient([...unreadable]);
    const first = await runAnswerLoop({ ...base, client: one.client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5", ceilingMicros: 4_000 });
    expect(one.sent.map((s) => s.model)).toEqual(["claude-sonnet-5-5"]);
    expect(first.validated).toBeNull();
    expect(first.stoppedAtCeiling).toBe(true);
    const two = fakeClient([...unreadable]);
    const second = await runAnswerLoop({ ...base, client: two.client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5", ceilingMicros: 8_000 });
    expect(two.sent.map((s) => s.model)).toEqual(["claude-sonnet-5-5", "claude-sonnet-5-5"]);
    expect(second.usedFallback).toBe(false);
    expect(second.costMicros).toBe(8_000);
    // A ceiling already used up by the planner and the safety check still lets the answer's first request through.
    const zero = fakeClient([{ kind: "tool", input: GOOD }]);
    const answered = await runAnswerLoop({ ...base, client: zero.client, model: "claude-haiku-5-5", ceilingMicros: 0 });
    expect(zero.sent).toHaveLength(1);
    expect(answered.validated?.failures).toEqual([]);
  });

  it("a budget stop from the hook stops before the request is sent", async () => {
    const { client, sent } = fakeClient([{ kind: "tool", input: GOOD }]);
    await expect(
      runAnswerLoop({
        ...base,
        client,
        model: "claude-haiku-5-5",
        beforeCall: () => {
          throw new Error("budget");
        },
      }),
    ).rejects.toThrow("budget");
    expect(sent).toHaveLength(0);
  });

  it("if the API refuses structured output for a model, that model uses the tool with a nudge instead", async () => {
    // A model name of its own: the refusal is remembered for the process.
    const { client, sent } = fakeClient([{ kind: "bad_request" }, { kind: "tool", input: GOOD }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-opus-5-5" });
    expect(r.validated).not.toBeNull();
    expect(sent[0]!.output_config).toBeDefined();
    expect(sent[1]).toMatchObject({ tool_choice: { type: "auto" } });
    expect(sent[1]!.output_config).toBeUndefined();
  });
});

const parsed = (over: Record<string, unknown>) => rawAnswerSchema.parse({ ...GOOD, ...over });

describe("original-language words come from the verified data", () => {
  it("Greek or Hebrew script that isn't among the verified words is flagged and removed; verified words stay", () => {
    expect(foldScript("ἀγάπη")).toBe(foldScript("αγαπη"));
    expect(foldScript("שָׁלוֹם")).toBe(foldScript("שלום"));
    const withWords: ValidationDeps = { ...deps, originalWords: ["ἠγάπησεν", "ἀγαπάω"] };
    const ok = validateAnswer(parsed({ answer: "The verb here is ἠγάπησεν, from ἀγαπάω (John 3:16)." }), withWords, "deep");
    expect(ok.failures).toEqual([]);
    expect(ok.answer.answer).toContain("ἠγάπησεν");
    const made = validateAnswer(parsed({ answer: "The word is εὐαγγέλιον (good news) in John 3:16." }), withWords, "deep");
    expect(made.failures.join(" ")).toMatch(/not among the verified words/);
    expect(made.answer.answer).not.toContain("εὐαγγέλιον");
    expect(made.answer.limitations.join(" ")).toMatch(/original-language word/);
    // Without verified words (a question that retrieved none), the check doesn't apply: transliterations stay prose.
    expect(validateAnswer(parsed({ answer: "God loved the world (John 3:16)." }), deps, "standard").failures).toEqual([]);
  });

  it("a word's meaning in quotation marks after \"means\" is a gloss, not a quotation of Scripture", () => {
    const r = validateAnswer(parsed({ answer: "In John 3:16 the verb agapaō means 'to love, to value, to esteem'. God loved the world (John 3:16)." }), deps, "standard");
    expect(r.answer.answer).toContain("'to love, to value, to esteem'");
    expect(r.failures).toEqual([]);
    // Without the cue, a short unverified quotation is still checked.
    const q = validateAnswer(parsed({ answer: "Jesus said 'love one another as I have loved you all'. God loved the world (John 3:16)." }), deps, "standard");
    // The unverified quotation's sentence is removed whole (no broken prose); the rest stays (live evaluation, phase 5).
    expect(q.answer.answer).not.toContain("love one another as I have loved you all");
    expect(q.answer.answer).toBe("God loved the world (John 3:16).");
    expect(q.failures.some((f) => /does not match the BSB wording/.test(f))).toBe(true);
  });
});
