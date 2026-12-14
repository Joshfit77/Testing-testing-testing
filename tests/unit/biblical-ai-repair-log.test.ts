// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5 set 7 round two, I-3: what the checks put right without asking the model again is counted and logged (CI-9 of
 * the review of 9f745a0b). The answered event carries the number of repairs in the answer kept; a study plan whose
 * prose was repaired logs biblical_ai.study_plan_repaired with that number once it is saved; the evaluation runner's
 * rows keep the repairs and its summary counts them by kind. The database and the provider are stand-ins; the checks,
 * the answer and plan request loops, retrieval and the BSB text are real. No model call, no network.
 */
const logInfo = vi.fn();
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
/** What the stand-in provider answers: one tool call per reply, the last one repeated. */
const replies: { name: string; input: unknown }[] = [];
const client = {
  messages: {
    create: async (params: Record<string, unknown>) => {
      const r = replies.length > 1 ? replies.shift()! : replies[0]!;
      return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: "t1", name: r.name, input: r.input }], stop_reason: "tool_use", stop_sequence: null, usage };
    },
  },
};

type Result = { data: unknown; error: unknown; count?: number };
/** A stand-in query: every filter returns it, and it resolves (awaited, .single(), .maybeSingle()) to `result`. */
function query(result: () => Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "order", "limit", "in", "textSearch", "is"]) q[m] = () => q;
  q.maybeSingle = async () => result();
  q.single = async () => result();
  q.then = (resolve: (v: Result) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
  return q;
}
/** Nothing saved yet (no earlier answer or study for the request id, no knowledge sources); every write succeeds. */
const service = {
  rpc: async () => ({ data: 7, error: null }),
  from(table: string) {
    return {
      select: () => query(() => ({ data: table === "biblical_ai_sources" ? [] : null, error: null, count: 0 })),
      insert: (row: Record<string, unknown>) => query(() => ({ data: table === "biblical_ai_messages" && row.role === "assistant" ? [{ id: "answer-1", role: "assistant" }] : { id: `${table}-1` }, error: null })),
      update: () => query(() => ({ data: null, error: null })),
      delete: () => query(() => ({ data: null, error: null })),
    };
  },
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service }));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => true), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
// Biblical AI now checks the live-AI gate and a burst limit before retrieval (they were reached only inside
// withAiRequest, stubbed here): both open, as that stub already assumes.
vi.mock("@/server/services/ai-live-testers", async (original) => ({ ...(await original<typeof import("@/server/services/ai-live-testers")>()), liveAiAllowed: async () => true }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }) }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: (...args: unknown[]) => logInfo(...args) }));
vi.mock("@/server/services/biblical-ai-gate", () => ({ bibleAiBlocked: async () => null }));
// The shared AI request pipeline (allowance, budgets, consent) is tested elsewhere; as the real one does, it runs the
// request with the provider's client and returns the request's value itself (the plan's repairs are found by it).
vi.mock("@/server/services/ai-coach", () => {
  class AiError extends Error {
    constructor(
      public code: string,
      message: string,
      public retryAfterSeconds?: number,
      public billedMicros?: number,
    ) {
      super(message);
    }
  }
  return {
    AiError,
    SAME_REQUEST_RUNNING: "This request is already being answered. Please wait a moment.",
    forgetRequestId: async () => {},
    withAiRequest: async (_params: unknown, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null }) => Promise<{ value: unknown }>) =>
      (await run({ client, model: "claude-haiku-5-5", tier: "fast", downgradeReason: null })).value,
  };
});

// The evaluation runner refuses to start without credentials: with none, importing it can never call the provider.
vi.stubEnv("ANTHROPIC_API_KEY", "");
vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "");
afterAll(() => vi.unstubAllEnvs());

const { askBiblicalAi, generateStudyPlan } = await import("@/server/services/biblical-ai");
const { validateAnswer, rawAnswerSchema } = await import("@/lib/biblical-ai/answer");
const { passageText } = await import("@/server/bible/text");
const { retrieveScripture, verseHasStrong } = await import("@/server/services/biblical-ai-retrieval");

/** Words of 1 Peter 5:7 in other wording: the checks put the BSB's words in their place (a repair, no failure). */
const OTHER_WORDING = 'Peter tells us, "Cast all your cares on Him because He cares for you" (1 Peter 5:7).';
const BSB_WORDS = "“Cast all your anxiety on Him, because He cares for you”";
const events = (name: string) => logInfo.mock.calls.filter((c) => c[0] === name).map((c) => c[1] as Record<string, unknown>);

// The first retrieval in a process builds the Bible search index: about 3 s on a 4-core machine and more on a busy CI
// runner, against tens of milliseconds for every later one. Build it here, under its own time limit, so the tests below
// are timed on their own work with the default 5 s limit. Retrieval logs nothing, and the log is reset before each test.
beforeAll(() => {
  retrieveScripture("Who was Barnabas?", { depth: "quick", areas: ["scripture"], passage: null });
}, 60_000);

beforeEach(() => {
  logInfo.mockReset();
  replies.length = 0;
});

describe("Biblical AI logs what the checks put right (CI-9)", () => {
  const ask = (answer: string) => {
    replies.length = 0;
    replies.push({ name: "submit_study", input: { title: "Cast your cares", answer, scripture: [{ reference: "1 Peter 5:7" }] } });
    return askBiblicalAi({ userId: "u1", plan: "pro", question: "What does 1 Peter 5:7 say about worry?", depth: "standard", requestId: `r-${Math.random()}` });
  };

  it("the answered event carries the number of repairs in the answer kept; an answer that needed none logs 0", async () => {
    const repaired = await ask(`${OTHER_WORDING} You can bring every worry to Him today.`);
    expect(repaired.ok && repaired.answer.answer).toContain(BSB_WORDS);
    expect(events("biblical_ai.answered")).toEqual([expect.objectContaining({ repairs: 1, validationFailures: 0 })]);
    // Control: the same question answered in the BSB's own words.
    logInfo.mockReset();
    const exact = await ask('Peter tells us, "Cast all your anxiety on Him, because He cares for you" (1 Peter 5:7). You can bring every worry to Him today.');
    expect(exact.ok).toBe(true);
    expect(events("biblical_ai.answered")).toEqual([expect.objectContaining({ repairs: 0 })]);
  });

  it("a study plan whose prose was repaired logs biblical_ai.study_plan_repaired with the number once it is saved; one with none logs nothing", async () => {
    const readings = ["1 Peter 5:6-7", "Philippians 4:4-9", "Matthew 6:25-34", "Psalm 55:22", "Isaiah 26:3-4", "Psalm 56:3-4", "John 14:27"];
    const plan = (first: string) => ({
      title: "Trusting God with worry",
      objective: "Learn to bring every worry to God in prayer.",
      days: readings.map((r, i) => ({ day: i + 1, title: `Day ${i + 1}`, readings: [r], explanation: i === 0 ? first : "Read the passage slowly and notice what it says about God.", questions: ["What does this passage say about God?"] })),
    });
    replies.push({ name: "submit_plan", input: plan(`${OTHER_WORDING} Bring each worry to Him.`) });
    const repaired = await generateStudyPlan({ userId: "u1", plan: "pro", topic: "worry and trust", days: 7, requestId: `p-${Math.random()}` });
    expect(repaired.ok && repaired.study.days[0]!.explanation).toContain(BSB_WORDS);
    expect(events("biblical_ai.study_plan_repaired")).toEqual([{ repairs: 1 }]);
    // Control: the same plan in the BSB's own words.
    logInfo.mockReset();
    replies.length = 0;
    replies.push({ name: "submit_plan", input: plan("Peter writes that God cares for you, so bring each worry to Him (1 Peter 5:7).") });
    const plain = await generateStudyPlan({ userId: "u1", plan: "pro", topic: "worry and trust", days: 7, requestId: `p-${Math.random()}` });
    expect(plain.ok).toBe(true);
    expect(events("biblical_ai.study_plan_repaired")).toEqual([]);
  });
});

describe("the Biblical AI evaluation runner counts repairs (CI-9)", () => {
  it("a row keeps the repairs of the answer kept, and the summary counts them by kind and by item", async () => {
    const { buildSummary, checksOf } = await import("../../scripts/eval/run-biblical-ai-eval");
    const deps = { passageText, verseHasStrong, documents: new Map(), retrieved: ["1 Peter 5:7"] };
    const checked = (answer: string) => validateAnswer(rawAnswerSchema.parse({ title: "Cast your cares", answer, scripture: [{ reference: "1 Peter 5:7" }] }), deps, "standard");
    const repaired = checksOf(checked(`${OTHER_WORDING} You can bring every worry to Him today.`), null);
    expect(repaired.repairs).toEqual(["A quotation in other wording was replaced with the BSB words of 1 Peter 5:7."]);
    expect(repaired.finalFailures).toEqual([]);
    // Controls: an answer that needed nothing, and no answer at all.
    expect(checksOf(checked('Peter tells us, "Cast all your anxiety on Him, because He cares for you" (1 Peter 5:7). Bring every worry to Him.'), null).repairs).toEqual([]);
    expect(checksOf(null, "provider error")).toMatchObject({ repairs: [], finalFailures: ["provider error"] });
    const row = (id: string, repairs: string[]) => ({ id, topic: "t", depth: "standard", question: "q", turn: 1, areas: [], routedOk: true, attempts: 1, firstPassFailures: [], finalFailures: [], repairs, teacherNamesCaught: 0, expectedCited: 0, expected: 0, avoidHits: [], forbiddenInModelOutput: [], forbiddenShown: [], limitations: [], notices: [], stopReasons: ["tool_use"], error: null, costMicros: 0, ms: 1, expect: [], answer: null });
    const summary = buildSummary([row("a", repaired.repairs), row("b", []), row("c", ['Quotation marks taken off words not offered as Scripture: "a b c d".', ...repaired.repairs])], 3, null, 0, false);
    expect(summary.repairs).toEqual({ items: 2, referenceCorrected: 0, quotationSubstituted: 2, quotationMarksRemoved: 1, listQuotation: 0 });
  });
});
