// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { requestLimitProblems } from "@/lib/ai/request-limits";
import { answerEveryToolCall, notUsedMessage } from "@/lib/ai/tool-results";
import { validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import type { StudyPlan } from "@/lib/biblical-ai/study-plan";
import { passageText } from "@/server/bible/text";
import { isStructuredOutputRefusal, runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { PlanRefusedError, runPlanLoop } from "@/server/services/biblical-ai-plan-loop";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";

/**
 * Phase 5, Stage B: two Biblical AI questions (K-031, K-059) failed with "The AI service returned an error" because the
 * everyday model, with the answer tool forced, called it six or more times in one reply, and the corrective request
 * answered only the first call; the API refuses a request that leaves a tool call unanswered. The study-plan loop had
 * the same pattern. The stand-in client here refuses every request the live API would refuse (the same rules as the
 * evaluation's stand-in, src/lib/ai/request-limits.ts), and can reply with several tool calls at once.
 */
const GOOD = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }] };
const BAD_REFERENCE = { ...GOOD, answer: "Read Hezekiah 3:5 today." };
const NO_ANSWER = { title: "Missing the answer field" };
const deps: ValidationDeps = { passageText, verseHasStrong, documents: new Map(), retrieved: ["John 3:16"] };
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

type Reply =
  | { calls: unknown[]; tool?: string }
  | { text: string }
  | { stop: "max_tokens" | "refusal" }
  | { error: { status: number; type: string; message: string } };

/** A stand-in client that enforces the live API's request rules and answers from a script. */
function strictClient(replies: Reply[]) {
  const sent: Record<string, unknown>[] = [];
  const client = {
    messages: {
      create: async (params: Record<string, unknown>) => {
        sent.push(structuredClone(params));
        const problems = requestLimitProblems(params);
        if (problems.length) throw Anthropic.APIError.generate(400, { type: "error", error: { type: "invalid_request_error", message: problems[0] } }, problems[0], new Headers());
        const r = replies.length > 1 ? replies.shift()! : replies[0]!;
        if ("error" in r) throw Anthropic.APIError.generate(r.error.status, { type: "error", error: { type: r.error.type, message: r.error.message } }, r.error.message, new Headers());
        const n = sent.length;
        const tool = "calls" in r ? (r.tool ?? ((params.tools as { name: string }[] | undefined)?.[0]?.name ?? "submit_study")) : "";
        const content =
          "calls" in r
            ? r.calls.map((input, i) => ({ type: "tool_use", id: `toolu_${n}_${i}`, name: tool, input }))
            : "text" in r
              ? [{ type: "text", text: r.text }]
              : [{ type: "text", text: "{\"answer\": \"cut" }];
        const stop = "stop" in r ? r.stop : "calls" in r ? "tool_use" : "end_turn";
        return { id: `msg_${n}`, type: "message", role: "assistant", model: params.model, content, stop_reason: stop, stop_sequence: null, usage };
      },
    },
  };
  return { client: client as unknown as Anthropic, sent };
}

const base = { system: "SYSTEM", messages: [{ role: "user" as const, content: "What does John 3:16 mean?" }], maxTokens: 2800, maxAttempts: 2, validate: (raw: Parameters<typeof validateAnswer>[0]) => validateAnswer(raw, deps, "standard") };
type Msg = { role: string; content: unknown };
const lastUser = (params: Record<string, unknown>) => (params.messages as Msg[]).at(-1)!;
const results = (m: Msg) => (m.content as { type: string; tool_use_id: string; is_error?: boolean; content: string }[]).filter((b) => b.type === "tool_result");

describe("answering every tool call of a reply", () => {
  const reply = [
    { type: "text", text: "Here it is." },
    { type: "tool_use", id: "a", name: "submit_study", input: {} },
    { type: "tool_use", id: "b", name: "submit_study", input: {} },
    { type: "tool_use", id: "c", name: "submit_study", input: {} },
  ] as Anthropic.ContentBlock[];

  it("answers each call in the reply's order; the chosen one carries the message, the others are told they were not used", () => {
    const turn = answerEveryToolCall(reply, "b", "Fix these.", "submit_study");
    expect(turn.role).toBe("user");
    expect(turn.content).toEqual([
      { type: "tool_result", tool_use_id: "a", is_error: true, content: notUsedMessage("submit_study") },
      { type: "tool_result", tool_use_id: "b", is_error: true, content: "Fix these." },
      { type: "tool_result", tool_use_id: "c", is_error: true, content: notUsedMessage("submit_study") },
    ]);
  });

  it("with no chosen call, the first carries the message; a reply without calls gets plain text", () => {
    const turn = answerEveryToolCall(reply, null, "Fix these.", "submit_study");
    expect((turn.content as { content: string }[])[0]!.content).toBe("Fix these.");
    expect(answerEveryToolCall([{ type: "text", text: "plain" }] as Anthropic.ContentBlock[], null, "Call the tool.", "submit_study")).toEqual({ role: "user", content: "Call the tool." });
  });

  it("the turn it builds is one the API accepts after such a reply; answering only the first call is refused (the Stage B defect)", () => {
    const user = { role: "user", content: "q" };
    const assistant = { role: "assistant", content: reply };
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistant, answerEveryToolCall(reply, "a", "Fix.", "submit_study")] })).toEqual([]);
    const old = { role: "user", content: [{ type: "tool_result", tool_use_id: "a", is_error: true, content: "Fix." }] };
    expect(requestLimitProblems({ model: "claude-haiku-5-5", max_tokens: 10, messages: [user, assistant, old] })[0]).toMatch(/tool_use` ids were found without `tool_result` blocks immediately after: b, c/);
  });
});

describe("the answer request when a reply calls the tool several times", () => {
  it("Stage B's case: six calls, all failing the checks; the correction answers all six and the corrected answer is kept", async () => {
    const { client, sent } = strictClient([{ calls: Array.from({ length: 6 }, () => BAD_REFERENCE) }, { calls: [GOOD] }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated?.failures).toEqual([]);
    expect(r.validated?.answer.answer).toContain("God loved the world");
    expect(r.firstFailures.join(" ")).toMatch(/Hezekiah 3:5/);
    expect(r.toolCallsPerReply).toEqual([6, 1]);
    expect(r.correctionError).toBeNull();
    expect(sent).toHaveLength(2);
    const answered = results(lastUser(sent[1]!));
    expect(answered.map((b) => b.tool_use_id)).toEqual(Array.from({ length: 6 }, (_, i) => `toolu_1_${i}`));
    expect(answered[0]!.content).toMatch(/failed these checks/);
    expect(answered.slice(1).every((b) => b.content === notUsedMessage("submit_study") && b.is_error)).toBe(true);
  });

  it("the first call whose answer has the required structure is read, so no corrective request is needed", async () => {
    const { client, sent } = strictClient([{ calls: [NO_ANSWER, GOOD, BAD_REFERENCE] }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated?.failures).toEqual([]);
    expect(r.schemaIssues).toEqual([]);
    expect(r.toolCallsPerReply).toEqual([3]);
    expect(sent).toHaveLength(1);
  });

  it("several calls, none with the required structure: the structure correction answers every call", async () => {
    const { client, sent } = strictClient([{ calls: [NO_ANSWER, NO_ANSWER, NO_ANSWER] }, { calls: [GOOD] }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
    expect(r.validated?.failures).toEqual([]);
    expect(r.schemaIssues.length).toBeGreaterThan(0);
    const answered = results(lastUser(sent[1]!));
    expect(answered).toHaveLength(3);
    expect(answered[0]!.content).toMatch(/Call submit_study again/);
  });

  it("every request asks for one tool call per reply, on the main model and the fallback", async () => {
    const { client, sent } = strictClient([{ text: "plain text" }, { text: "still plain" }, { calls: [GOOD] }]);
    const r = await runAnswerLoop({ ...base, client, model: "claude-sonnet-5-5", fallbackModel: "claude-haiku-5-5" });
    expect(r.usedFallback).toBe(true);
    expect(sent[2]).toMatchObject({ model: "claude-haiku-5-5", tool_choice: { type: "tool", name: "submit_study", disable_parallel_tool_use: true } });
    const haiku = strictClient([{ calls: [GOOD] }]);
    await runAnswerLoop({ ...base, client: haiku.client, model: "claude-haiku-5-5" });
    expect(haiku.sent[0]).toMatchObject({ tool_choice: { disable_parallel_tool_use: true } });
  });
});

describe("a corrective request that fails after a checked answer", () => {
  const failing = (status: number, type: string, message: string) => strictClient([{ calls: [BAD_REFERENCE] }, { error: { status, type, message } }]);

  it("refused as invalid, rate-limited or overloaded: the first answer, already checked, is kept and the error is recorded (codes only)", async () => {
    for (const [status, type] of [[400, "invalid_request_error"], [429, "rate_limit_error"], [529, "overloaded_error"], [500, "api_error"]] as const) {
      const { client, sent } = failing(status, type, "the provider's words");
      const r = await runAnswerLoop({ ...base, client, model: "claude-haiku-5-5" });
      expect(sent, String(status)).toHaveLength(2);
      // The answer kept is the checked one: the reference that isn't in the BSB is marked as such for the member.
      expect(r.validated?.answer.answer).toContain("Hezekiah 3:5 [reference not found in the BSB]");
      expect(r.validated?.failures.join(" ")).toMatch(/Hezekiah 3:5/);
      expect(r.correctionError).toEqual({ status, type });
      expect(r.attempts).toBe(1);
      expect(JSON.stringify(r.correctionError)).not.toMatch(/provider's words/);
    }
  });

  it("refused credentials, a cancel, or a failure before any answer was checked still end the question", async () => {
    const auth = failing(401, "authentication_error", "invalid x-api-key");
    await expect(runAnswerLoop({ ...base, client: auth.client, model: "claude-haiku-5-5" })).rejects.toBeInstanceOf(Anthropic.AuthenticationError);
    const first = strictClient([{ error: { status: 529, type: "overloaded_error", message: "Overloaded" } }]);
    await expect(runAnswerLoop({ ...base, client: first.client, model: "claude-haiku-5-5" })).rejects.toBeInstanceOf(Anthropic.APIError);
    const cancel = new AbortController();
    const cancelled = strictClient([{ calls: [BAD_REFERENCE] }, { error: { status: 529, type: "overloaded_error", message: "Overloaded" } }]);
    await expect(
      runAnswerLoop({
        ...base,
        client: cancelled.client,
        model: "claude-haiku-5-5",
        signal: cancel.signal,
        onStatus: () => cancel.abort(),
      }),
    ).rejects.toBeInstanceOf(Anthropic.APIError);
  });
});

describe("structured output is given up for a model only when the API refuses structured output itself", () => {
  const badRequest = (message: string) => Anthropic.APIError.generate(400, { type: "error", error: { type: "invalid_request_error", message } }, message, new Headers());

  it("tells a refusal of the response format from other refused requests", () => {
    expect(isStructuredOutputRefusal(badRequest("output_config.format: this model does not support structured outputs"))).toBe(true);
    expect(isStructuredOutputRefusal(badRequest("output_config not supported"))).toBe(true);
    expect(isStructuredOutputRefusal(badRequest("messages.2: `tool_use` ids were found without `tool_result` blocks immediately after: toolu_1"))).toBe(false);
    expect(isStructuredOutputRefusal(badRequest("prompt is too long: 250000 tokens > 200000 maximum"))).toBe(false);
    expect(isStructuredOutputRefusal(Anthropic.APIError.generate(529, { type: "error", error: { type: "overloaded_error", message: "format" } }, "format", new Headers()))).toBe(false);
  });

  it("another 400 is an error for that question only: the model keeps structured output for the next one", async () => {
    // A model name of its own: what is refused is remembered for the process.
    const model = "claude-fable-5-2";
    const refused = strictClient([{ error: { status: 400, type: "invalid_request_error", message: "prompt is too long: 250000 tokens > 200000 maximum" } }]);
    await expect(runAnswerLoop({ ...base, client: refused.client, model })).rejects.toBeInstanceOf(Anthropic.BadRequestError);
    expect(refused.sent).toHaveLength(1);
    const next = strictClient([{ text: JSON.stringify(GOOD) }]);
    const r = await runAnswerLoop({ ...base, client: next.client, model });
    expect(r.usedStructuredOutput).toBe(true);
    expect(r.structuredOutputRefused).toBe(false);
    expect(next.sent[0]!.output_config).toBeDefined();
  });

  it("a refusal of structured output itself switches that model to the tool, one call per reply, and says so", async () => {
    const model = "claude-fable-5-1";
    const { client, sent } = strictClient([{ error: { status: 400, type: "invalid_request_error", message: "output_config.format is not supported for this model" } }, { calls: [GOOD] }]);
    const r = await runAnswerLoop({ ...base, client, model });
    expect(r.structuredOutputRefused).toBe(true);
    expect(r.validated?.failures).toEqual([]);
    expect(sent[1]).toMatchObject({ tool_choice: { type: "auto", disable_parallel_tool_use: true } });
    expect(sent[1]!.output_config).toBeUndefined();
  });
});

describe("the study-plan request loop", () => {
  const DAY = (day: number) => ({ day, title: `Day ${day}`, readings: ["John 3:16"], explanation: "God's love for the world.", questions: ["What does this show?"] });
  const PLAN = { title: "God's love", objective: "Read about God's love.", days: [DAY(1), DAY(2)] };
  const NO_DAYS = { title: "No days" };
  const plan = (over: Partial<StudyPlan> = {}): StudyPlan => ({ title: PLAN.title, objective: PLAN.objective, topic: "love", durationDays: 7, days: PLAN.days.map((d) => ({ ...d, application: null, prayer: null })), ...over });
  const opts = {
    system: "PLAN SYSTEM",
    messages: [{ role: "user" as const, content: "Create a 7-day Bible study on: love" }],
    maxTokens: 4000,
    maxAttempts: 2,
    timeoutMs: 60_000,
    checkPlan: () => ({ plan: plan(), failures: [] as string[] }),
    checkProse: (p: StudyPlan) => ({ plan: p, failures: [] as string[] }),
  };

  it("a reply with several calls: the first plan with the required structure is read, without a corrective request", async () => {
    const { client, sent } = strictClient([{ calls: [NO_DAYS, PLAN, PLAN] }]);
    const r = await runPlanLoop({ ...opts, client, model: "claude-haiku-5-5" });
    expect(r.plan?.title).toBe("God's love");
    expect(r.toolCallsPerReply).toEqual([3]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ tool_choice: { type: "tool", name: "submit_plan", disable_parallel_tool_use: true } });
  });

  it("a plan failing its checks in a reply with several calls: the correction answers every call (it used to answer the first only)", async () => {
    let checks = 0;
    const { client, sent } = strictClient([{ calls: [PLAN, PLAN] }, { calls: [PLAN] }]);
    const r = await runPlanLoop({ ...opts, client, model: "claude-haiku-5-5", checkPlan: () => (checks++ === 0 ? { plan: null, failures: ["Day 2 repeats day 1's reading."] } : { plan: plan(), failures: [] }) });
    expect(r.plan).not.toBeNull();
    expect(sent).toHaveLength(2);
    const answered = results(lastUser(sent[1]!));
    expect(answered.map((b) => b.tool_use_id)).toEqual(["toolu_1_0", "toolu_1_1"]);
    expect(answered[0]!.content).toMatch(/Day 2 repeats day 1's reading/);
    expect(answered[1]!.content).toBe(notUsedMessage("submit_plan"));
  });

  it("a plan cut off at the output limit is asked again from the start with 1.6 times the room, not corrected as if finished", async () => {
    const { client, sent } = strictClient([{ stop: "max_tokens" }, { calls: [PLAN] }]);
    const r = await runPlanLoop({ ...opts, client, model: "claude-haiku-5-5" });
    expect(r.plan).not.toBeNull();
    expect(sent.map((s) => s.max_tokens)).toEqual([4000, 6400]);
    expect(sent[1]!.messages).toEqual(sent[0]!.messages);
    expect(r.stopReasons).toEqual(["max_tokens", "tool_use"]);
  });

  it("with a ceiling (a founder test's hold), a later attempt is sent only with room it can afford, and not at all without enough", async () => {
    // Each stand-in reply costs 1,000 input and 200 output tokens on the everyday model: 200 micro-USD.
    const ample = strictClient([{ stop: "max_tokens" }, { calls: [PLAN] }]);
    await runPlanLoop({ ...opts, client: ample.client, model: "claude-haiku-5-5", ceilingMicros: 1_000_000 });
    expect(ample.sent.map((s) => s.max_tokens)).toEqual([4000, 6400]);
    // Room for about 6,225 output tokens after the first attempt and the retry's input: the retry gets that much.
    const tight = strictClient([{ stop: "max_tokens" }, { calls: [PLAN] }]);
    await runPlanLoop({ ...opts, client: tight.client, model: "claude-haiku-5-5", ceilingMicros: 3_500 });
    expect(tight.sent.map((s) => s.max_tokens)).toEqual([4000, 6225]);
    // Not even the first attempt's room left: the retry is not sent, and no plan is made.
    const spent = strictClient([{ stop: "max_tokens" }, { calls: [PLAN] }]);
    const r = await runPlanLoop({ ...opts, client: spent.client, model: "claude-haiku-5-5", ceilingMicros: 2_000 });
    expect(spent.sent).toHaveLength(1);
    expect(r.plan).toBeNull();
    expect(r.costMicros).toBeLessThanOrEqual(2_000);
  });

  it("on the last attempt, a plan whose readings pass is kept with its prose cleaned; prose failures before that are corrected", async () => {
    let prose = 0;
    const { client, sent } = strictClient([{ calls: [PLAN] }, { calls: [PLAN] }]);
    const r = await runPlanLoop({ ...opts, client, model: "claude-haiku-5-5", checkProse: (p) => ({ plan: { ...p, objective: `cleaned ${++prose}` }, failures: ["names a teacher"] }) });
    expect(sent).toHaveLength(2);
    expect(r.plan?.objective).toBe("cleaned 2");
    expect(results(lastUser(sent[1]!))[0]!.content).toMatch(/names a teacher/);
  });

  it("text instead of the tool call on a model that can't be forced is asked to call the tool; a refusal carries its cost", async () => {
    const { client, sent } = strictClient([{ text: "Here is a plan in prose." }, { calls: [PLAN] }]);
    const r = await runPlanLoop({ ...opts, client, model: "claude-sonnet-5-5" });
    expect(r.plan).not.toBeNull();
    expect(lastUser(sent[1]!).content).toMatch(/Call the submit_plan tool now/);
    expect(sent[0]).toMatchObject({ tool_choice: { type: "auto", disable_parallel_tool_use: true } });
    const costs: number[] = [];
    const refused = strictClient([{ stop: "refusal" }]);
    const err = await runPlanLoop({ ...opts, client: refused.client, model: "claude-haiku-5-5", onCost: (c) => costs.push(c) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlanRefusedError);
    expect((err as PlanRefusedError).costMicros).toBe(costs[0]);
    expect(costs[0]).toBeGreaterThan(0);
  });
});
