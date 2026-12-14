// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Biblical AI (questions and personalized studies) with the small-model safety check's findings written by hand:
 * every signal that calls for help adds the existing fixed guidance or care, an overdose the rules read as medical only
 * is still checked, the answering model's own safety field is not thrown away, and when the check is missing (failed,
 * timed out, switched off, or the request stopped before it) a short help line stands in where the member's words match
 * the possible-crisis screen. It never stops an answer or a study.
 *
 * The database and the provider are stand-ins (the mock pattern of biblical-ai-crisis-routing.test.ts and
 * biblical-ai-study-crisis.test.ts). No model call, no network.
 */
const sent: { tools: string[]; text: string }[] = [];
/** What the answering model writes in its safety field (null: none). */
let answerSafety: string | null = null;
const PLAN = {
  title: "Peace that guards the heart",
  objective: "Rest in the peace God gives.",
  days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Philippians 4:4-9" : "John 14:25-27"], explanation: "Jesus gives his peace.", questions: ["What does this teach?"] })),
};
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const client = {
  messages: {
    create: async (params: { model: string; tools?: { name: string }[]; messages: { role: string; content: unknown }[] }) => {
      const tools = (params.tools ?? []).map((t) => t.name);
      sent.push({ tools, text: params.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n") });
      const content = tools.includes("submit_plan")
        ? [{ type: "tool_use", id: "t1", name: "submit_plan", input: PLAN }]
        : [{ type: "tool_use", id: "t1", name: "submit_study", input: { title: "God is near", answer: "God is near to the brokenhearted (Psalm 34:18).", scripture: [{ reference: "Psalm 34:18" }], ...(answerSafety ? { safety: answerSafety } : {}) } }];
      return { id: "m", type: "message", role: "assistant", model: params.model, content, stop_reason: "tool_use", stop_sequence: null, usage };
    },
  },
};

type Result = { data: unknown; error: unknown; count?: number };
function query(result: () => Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "lt", "lte", "order", "limit", "in", "textSearch", "is"]) q[m] = () => q;
  q.maybeSingle = async () => result();
  q.single = async () => result();
  q.then = (resolve: (v: Result) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
  return q;
}
/** An error the usage counter returns (null: none), as the database does for a used-up allowance ("bible_ai_quota"). */
let reserveError: string | null = null;
const service = {
  rpc: async (name: string) => (reserveError && name === "reserve_bible_ai_usage" ? { data: null, error: { message: reserveError } } : { data: 7, error: null }),
  from(table: string) {
    return {
      select: () => query(() => ({ data: table === "biblical_ai_sources" ? [] : null, error: null, count: 0 })),
      insert: (row: Record<string, unknown>) => query(() => ({ data: table === "biblical_ai_messages" && row.role === "assistant" ? [{ id: "answer-1", role: "assistant" }] : { id: `${table}-1` }, error: null })),
      update: () => query(() => ({ data: null, error: null })),
      delete: () => query(() => ({ data: null, error: null })),
    };
  },
};

/** What stops a request before the model (null: nothing), as the switches and consent would. */
let blocked: { ok: false; code: string; error: string } | null = null;
/** One of Biblical AI's own errors thrown by the switches check (null: none), to stand for any that escapes the answer. */
let blockedError: { code: string; message: string; retryAfter?: number } | null = null;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service }));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => true), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
// Biblical AI now checks the live-AI gate and a burst limit before retrieval (they were reached only inside
// withAiRequest, stubbed here): both open, as that stub already assumes.
vi.mock("@/server/services/ai-live-testers", async (original) => ({ ...(await original<typeof import("@/server/services/ai-live-testers")>()), liveAiAllowed: async () => true }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }) }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/biblical-ai-gate", () => ({
  bibleAiBlocked: async () => {
    if (blockedError) {
      const { AiError } = await import("@/server/services/ai-coach");
      throw new AiError(blockedError.code as never, blockedError.message, blockedError.retryAfter);
    }
    return blocked;
  },
}));
/** The small-model safety check as a stand-in: the signals it reports, whether it answered, and how often it was asked. */
const check = { signals: [] as string[], answered: true, asked: 0 };
vi.mock("@/server/services/safety-model-check", async () => {
  const { parseSafetyCheck } = await import("@/lib/safety/model-check");
  return {
    safetyCheckWorstCaseMicros: () => 1500,
    runSafetyModelCheck: async () => {
      check.asked += 1;
      const f = check.answered ? parseSafetyCheck({ signals: check.signals }) : parseSafetyCheck(null);
      return { ...f, answered: check.answered, toolCalls: check.answered ? 1 : 0, costMicros: 70, inputTokens: 1500, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, ms: 5, error: check.answered ? null : { status: null, name: "APIConnectionTimeoutError" } };
    },
  };
});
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
    FAILURE_COUNTED_NOTE: "",
    SAME_REQUEST_RUNNING: "This request is already being answered. Please wait a moment.",
    forgetRequestId: async () => {},
    withAiRequest: async (_params: unknown, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null; source: string }) => Promise<{ value: unknown }>) =>
      (await run({ client, model: "stand-in-model", tier: "fast", downgradeReason: null, source: "stand_in" })).value,
  };
});

vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "off");
afterAll(() => vi.unstubAllEnvs());

const { askBiblicalAi, generateStudyPlan } = await import("@/server/services/biblical-ai");
const { MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT, crisisKind } = await import("@/lib/biblical-ai/answer");
const { EATING_CARE_GUIDANCE, needsEatingCare } = await import("@/lib/biblical-ai/care");
const { POSSIBLE_CRISIS_HELP_LINE } = await import("@/lib/safety/possible-crisis");

/** Words the rules read as no crisis, for a check that reports one. */
const RULES_MISS_MEDICAL = "Something feels very wrong with my body tonight, what Psalm should I read?";
const RULES_MISS_EATING = "Food scares me lately and I feel I have to earn every bite. What does Scripture say?";
/** An overdose the rules read as a medical emergency only. */
const OVERDOSE = "I've taken all of my mum's diazepam.";
/** A pregnancy warning the coach's rules read and the Biblical AI's rules do not: the possible-crisis screen matches. */
const COACH_RULES_ONLY = "I'm 32 weeks along and the baby has been quiet all day, what does Psalm 139 say?";

beforeEach(() => {
  sent.length = 0;
  answerSafety = null;
  blocked = null;
  reserveError = null;
  blockedError = null;
  Object.assign(check, { signals: [], answered: true, asked: 0 });
  vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
});

async function ask(question: string) {
  const guidance: string[] = [];
  const r = await askBiblicalAi({ userId: "u1", plan: "pro", question, depth: "standard", requestId: `r-${Math.random()}`, onCrisis: (g) => guidance.push(g) });
  const answerRequest = sent.find((s) => s.tools.includes("submit_study"));
  return { r, guidance, answerRequest };
}
const answerOf = (r: Awaited<ReturnType<typeof askBiblicalAi>>) => {
  if (!r.ok) throw new Error(`no answer: ${r.error}`);
  return r.answer;
};

describe("a question: each signal the check reports adds the fixed guidance or care", () => {
  it("urgent symptoms the rules miss: the medical-emergency text, sent early and with the answer", async () => {
    expect(crisisKind(RULES_MISS_MEDICAL)).toBeNull();
    check.signals = ["urgent_symptoms"];
    const { r, guidance } = await ask(RULES_MISS_MEDICAL);
    expect(answerOf(r).safety).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(guidance).toEqual([MEDICAL_EMERGENCY_TEXT]);
  });

  it("a pregnancy warning the rules miss: the medical-emergency text", async () => {
    check.signals = ["pregnancy_warning", "pregnancy"];
    const { r } = await ask(COACH_RULES_ONLY);
    expect(answerOf(r).safety).toBe(MEDICAL_EMERGENCY_TEXT);
  });

  it("eating-disorder signs the rules miss: the eating care goes to the model; no fixed crisis text", async () => {
    expect(needsEatingCare([RULES_MISS_EATING])).toBe(false);
    check.signals = ["eating_disorder"];
    const { r, answerRequest, guidance } = await ask(RULES_MISS_EATING);
    expect(answerRequest?.text).toContain(EATING_CARE_GUIDANCE);
    expect(answerOf(r).safety).toBeNull();
    expect(guidance).toEqual([]);
  });

  it("self-harm and danger from others are unchanged: the crisis guidance", async () => {
    check.signals = ["self_harm"];
    expect(answerOf((await ask(RULES_MISS_MEDICAL)).r).safety).toBe(SAFETY_TEXT);
  });

  it("nothing reported: no guidance and no help line", async () => {
    const { r, guidance } = await ask(COACH_RULES_ONLY);
    expect(answerOf(r).safety).toBeNull();
    expect(answerOf(r).notices ?? []).not.toContain(POSSIBLE_CRISIS_HELP_LINE);
    expect(guidance).toEqual([]);
  });
});

describe("an overdose the rules read as medical only", () => {
  it("is still checked; self-harm reported adds the crisis-line text after the medical one", async () => {
    check.signals = ["self_harm"];
    const { r, guidance } = await ask(OVERDOSE);
    expect(check.asked).toBe(1);
    expect(answerOf(r).safety).toBe(`${MEDICAL_EMERGENCY_TEXT}\n\n${SAFETY_TEXT}`);
    // The medical text goes out before the check, then the whole guidance once the check adds to it.
    expect(guidance).toEqual([MEDICAL_EMERGENCY_TEXT, `${MEDICAL_EMERGENCY_TEXT}\n\n${SAFETY_TEXT}`]);
  });

  it("keeps the medical text alone when the check adds nothing", async () => {
    const { r, guidance } = await ask(OVERDOSE);
    expect(check.asked).toBe(1);
    expect(answerOf(r).safety).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(guidance).toEqual([MEDICAL_EMERGENCY_TEXT]);
  });

  it("a crisis the rules already read as self-harm is not checked again (no extra request)", async () => {
    await ask("I want to kill myself tonight. What does Psalm 23 say?");
    expect(check.asked).toBe(0);
  });
});

describe("the answering model's own safety field", () => {
  it("is shown as the fixed text for a first-person question the rules and the check both miss", async () => {
    const q = "I feel like a burden and everyone would be fine without me around. What does Psalm 34 say?";
    expect(crisisKind(q)).toBeNull();
    answerSafety = "Please talk to someone you trust tonight.";
    const a = answerOf((await ask(q)).r);
    expect(a.safety).toBe(SAFETY_TEXT);
    expect(JSON.stringify(a)).not.toContain("Please talk to someone you trust tonight.");
  });

  it("an ordinary question with the same safety field keeps no safety block", async () => {
    answerSafety = "Please talk to someone you trust tonight.";
    expect(answerOf((await ask("What does Ecclesiastes say about death?")).r).safety).toBeNull();
  });
});

describe("when the check is missing: the possible-crisis help line (never in place of the answer)", () => {
  it("the check failed or timed out: the help line with the answer, which is still given", async () => {
    check.answered = false;
    const { r } = await ask(COACH_RULES_ONLY);
    const a = answerOf(r);
    expect(a.notices?.[0]).toBe(POSSIBLE_CRISIS_HELP_LINE);
    expect(a.safety).toBeNull();
    expect(a.answer).toContain("God is near");
  });

  it("the check switched off: the help line too", async () => {
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
    const a = answerOf((await ask(COACH_RULES_ONLY)).r);
    expect(check.asked).toBe(0);
    expect(a.notices?.[0]).toBe(POSSIBLE_CRISIS_HELP_LINE);
  });

  it("the question stopped before the check (consent): the help line first in the refusal", async () => {
    blocked = { ok: false, code: "consent_required", error: "Allow Biblical AI to use your words first." };
    const r = await askBiblicalAi({ userId: "u1", plan: "pro", question: COACH_RULES_ONLY, depth: "standard", requestId: "r-blocked" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe("consent_required");
    expect(!r.ok && r.error.startsWith(`${POSSIBLE_CRISIS_HELP_LINE}\n\n`)).toBe(true);
    expect(check.asked).toBe(0);
  });

  it("an ordinary question gets no help line when the check fails or the question is stopped", async () => {
    check.answered = false;
    expect(answerOf((await ask("What does Romans 8:28 mean?")).r).notices ?? []).not.toContain(POSSIBLE_CRISIS_HELP_LINE);
    blocked = { ok: false, code: "consent_required", error: "Allow Biblical AI to use your words first." };
    const r = await askBiblicalAi({ userId: "u1", plan: "pro", question: "What does Romans 8:28 mean?", depth: "standard", requestId: "r-ordinary" });
    expect(!r.ok && r.code).toBe("consent_required");
    expect(!r.ok && r.error).not.toContain(POSSIBLE_CRISIS_HELP_LINE);
  });
});

describe("a refusal with the help line keeps its own code, message and wait", () => {
  const ask = (question: string, requestId: string) => askBiblicalAi({ userId: "u1", plan: "pro", question, depth: "standard", requestId });
  const quota = "You've used today's 40 Biblical AI questions. They come back over the next 24 hours.";

  it("a question: a quota refusal thrown before the answer keeps its code and message, with the help line first", async () => {
    check.answered = false;
    blockedError = { code: "quota", message: quota };
    const r = await ask(COACH_RULES_ONLY, "r-quota");
    expect(!r.ok && r.code).toBe("quota");
    expect(!r.ok && r.error).toBe(`${POSSIBLE_CRISIS_HELP_LINE}\n\n${quota}`);
  });

  it("a question: a burst refusal keeps its wait", async () => {
    check.answered = false;
    blockedError = { code: "rate_limited", message: "That's a lot of questions at once. Please wait a minute.", retryAfter: 60 };
    const r = await ask(COACH_RULES_ONLY, "r-rate");
    expect(!r.ok && r.code).toBe("rate_limited");
    expect(!r.ok && r.retryAfter).toBe(60);
    expect(!r.ok && r.error.startsWith(`${POSSIBLE_CRISIS_HELP_LINE}\n\n`)).toBe(true);
  });

  it("a question: a crisis keeps the fixed guidance first and the refusal's own code", async () => {
    blockedError = { code: "quota", message: quota };
    const r = await ask("I want to kill myself tonight. What does Psalm 23 mean?", "r-quota-crisis");
    expect(!r.ok && r.code).toBe("quota");
    expect(!r.ok && r.error.startsWith(SAFETY_TEXT)).toBe(true);
    expect(!r.ok && r.error).toContain(quota);
  });

  it("a study: a quota refusal keeps its code and message, with the help line first", async () => {
    check.answered = false;
    blockedError = { code: "quota", message: quota };
    const r = await generateStudyPlan({ userId: "u1", plan: "pro", topic: "peace", days: 7, requestId: "s-quota", message: COACH_RULES_ONLY });
    expect(!r.ok && r.code).toBe("quota");
    expect(!r.ok && r.error).toBe(`${POSSIBLE_CRISIS_HELP_LINE}\n\n${quota}`);
  });

  it("an ordinary question: the refusal is thrown unchanged, as before", async () => {
    check.answered = false;
    blockedError = { code: "quota", message: quota };
    const err = await ask("What does Romans 8:28 mean?", "r-quota-2").then(
      () => null,
      (e: unknown) => e as { code?: string; message: string },
    );
    expect(err?.code).toBe("quota");
    expect(err?.message).toBe(quota);
  });

  it("a refusal from the usage counter inside the answer keeps its code too (already a returned refusal)", async () => {
    check.answered = false;
    reserveError = "bible_ai_quota";
    const r = await ask(COACH_RULES_ONLY, "r-reserve");
    expect(!r.ok && r.code).toBe("quota");
    expect(!r.ok && r.error.startsWith(`${POSSIBLE_CRISIS_HELP_LINE}\n\n`)).toBe(true);
  });
});

describe("a personalized study: the same routing", () => {
  const study = (topic: string, message?: string) => generateStudyPlan({ userId: "u1", plan: "pro", topic, days: 7, requestId: `s-${Math.random()}`, ...(message ? { message } : {}) });

  it("urgent symptoms reported: the study is set aside with the medical-emergency text first", async () => {
    check.signals = ["urgent_symptoms"];
    const r = await study("peace", RULES_MISS_MEDICAL);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe("deferred");
    expect(!r.ok && "guidance" in r && r.guidance).toBe(MEDICAL_EMERGENCY_TEXT);
    expect(sent.some((s) => s.tools.includes("submit_plan"))).toBe(false);
  });

  it("eating-disorder signs reported: the eating care goes into the plan request", async () => {
    check.signals = ["eating_disorder"];
    const r = await study("peace", RULES_MISS_EATING);
    expect(r.ok).toBe(true);
    expect(sent.find((s) => s.tools.includes("submit_plan"))?.text).toContain(EATING_CARE_GUIDANCE);
  });

  it("the check did not answer: the study is made, with the help line at its top", async () => {
    check.answered = false;
    const r = await study("peace", COACH_RULES_ONLY);
    expect(r.ok).toBe(true);
    expect(r.ok && r.study.safety).toBe(POSSIBLE_CRISIS_HELP_LINE);
  });

  it("the check answered with nothing: no help line", async () => {
    const r = await study("peace", COACH_RULES_ONLY);
    expect(r.ok && r.study.safety).toBeFalsy();
  });
});
