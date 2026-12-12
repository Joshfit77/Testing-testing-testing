// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Bible study helper's gates and stop reasons, with the database and the AI provider mocked: nothing is reserved
 * or sent without the member's AI data-sharing consent or while the AI kill switch is off, a refusal gives the
 * reserved question back, and an answer that ran out of room is shown as cut short.
 */
const state = {
  flag: true,
  consentAt: "2026-11-01T00:00:00Z" as string | null,
  consentError: null as { message: string } | null,
};
const rpc = vi.fn();
const answerCreate = vi.fn();
// The small-model safety check (KI-04) is told apart from the answer by its tool.
const checkCreate = vi.fn();
const create = (...args: unknown[]) => ((args[0] as { tools?: unknown[] }).tools ? checkCreate(...args) : answerCreate(...args));
const usageUpdates: Record<string, unknown>[] = [];
const inserts: unknown[] = [];

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "order", "limit"]) c[m] = () => c;
  c.maybeSingle = async () => result;
  c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return c;
}
const service = {
  rpc: (...args: unknown[]) => rpc(...args),
  from(table: string) {
    if (table === "profiles") return chain({ data: state.consentError ? null : { ai_data_consent_at: state.consentAt }, error: state.consentError });
    if (table === "bible_ai_usage")
      return {
        ...chain({ data: [], error: null, count: 0 }),
        update: (values: Record<string, unknown>) => {
          usageUpdates.push(values);
          return chain({ error: null });
        },
      };
    return {
      ...chain({ data: [], error: null }),
      insert: (rows: unknown) => {
        inserts.push(rows);
        return chain({ error: null });
      },
    };
  },
};

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    static APIError = class extends Error {};
    messages = { create: (...args: unknown[]) => create(...args) };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service }));
vi.mock("@/server/flags", () => ({ isFlagEnabled: vi.fn(async (key: string) => (key === "ai_coach" ? state.flag : true)) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
// The shared AI request pipeline (allowance, money budgets, consent) is tested in ai-access / ai-budget integration
// tests; here it runs the helper's own call with the mocked provider and records what it was asked to meter.
const metered: { kind: string; costMicros?: number; billedSoFar?: number }[] = [];
vi.mock("@/server/services/ai-coach", () => {
  class AiError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    AiError,
    withAiRequest: async (params: { kind: string; billedSoFar?: () => number }, run: (ctx: { client: unknown; model: string }) => Promise<{ value: unknown; costMicros?: number }>) => {
      try {
        const r = await run({ client: { messages: { create: (...args: unknown[]) => create(...args) } }, model: "claude-haiku-5-5" });
        metered.push({ kind: params.kind, costMicros: r.costMicros });
        return r.value;
      } catch (err) {
        metered.push({ kind: params.kind, billedSoFar: params.billedSoFar?.() });
        throw err;
      }
    },
  };
});

const { askBible } = await import("@/server/services/bible-ai");
const { BIBLE_AI_CUT_SHORT_NOTE, BIBLE_AI_MAX_TOKENS, BIBLE_AI_REFUSAL } = await import("@/lib/bible/ai");

const THREAD = "3f2b8c1e-9a4d-4e2b-8f6a-1c2d3e4f5a6b";
const reply = (stop_reason: string, text = "John 3:16 speaks of God's love.") => ({
  content: text ? [{ type: "text", text }] : [],
  stop_reason,
  usage: { input_tokens: 800, output_tokens: 40 },
});

// The check's reply: the signals it reports (none by default), with no tokens so the answer's own cost is unchanged.
const checkReply = (signals: string[], usage = { input_tokens: 0, output_tokens: 0 }) => ({
  content: [{ type: "tool_use", id: "t1", name: "report_safety_signals", input: { signals } }],
  stop_reason: "tool_use",
  usage,
});

beforeEach(() => {
  state.flag = true;
  state.consentAt = "2026-11-01T00:00:00Z";
  state.consentError = null;
  rpc.mockReset().mockResolvedValue({ data: 7, error: null });
  answerCreate.mockReset().mockResolvedValue(reply("end_turn"));
  checkCreate.mockReset().mockResolvedValue(checkReply([]));
  delete process.env.AI_SAFETY_MODEL_CHECK;
  usageUpdates.length = 0;
  inserts.length = 0;
  metered.length = 0;
});

describe("Bible study helper: consent and the AI kill switch", () => {
  it("without AI data-sharing consent nothing is reserved or sent, and the member is told how to allow it", async () => {
    state.consentAt = null;
    const r = await askBible("u1", "free", "What does John 3:16 mean?", THREAD);
    expect(r).toMatchObject({ ok: false, code: "consent_required" });
    expect(r.ok ? "" : r.error).toMatch(/Allow AI data sharing/);
    expect(r.ok ? "" : r.error).toMatch(/Profile & Settings/);
    expect(rpc).not.toHaveBeenCalled();
    expect(answerCreate).not.toHaveBeenCalled();
    expect(checkCreate).not.toHaveBeenCalled();
  });

  it("consent that can't be read is not consent", async () => {
    state.consentError = { message: "connection refused" };
    expect(await askBible("u1", "free", "What does John 3:16 mean?", THREAD)).toMatchObject({ ok: false, code: "error" });
    expect(rpc).not.toHaveBeenCalled();
    expect(answerCreate).not.toHaveBeenCalled();
    expect(checkCreate).not.toHaveBeenCalled();
  });

  it("with the ai_coach flag off the helper is unavailable, for a consenting Pro member too", async () => {
    state.flag = false;
    const r = await askBible("u1", "pro", "What does John 3:16 mean?", THREAD);
    expect(r).toMatchObject({ ok: false, code: "unavailable" });
    expect(r.ok ? "" : r.error).toMatch(/temporarily unavailable/);
    expect(rpc).not.toHaveBeenCalled();
    expect(answerCreate).not.toHaveBeenCalled();
    expect(checkCreate).not.toHaveBeenCalled();
  });

  it("Free has no AI: the helper is Pro, and nothing is reserved or sent for a Free member", async () => {
    const r = await askBible("u1", "free", "What does John 3:16 mean?", THREAD);
    expect(r).toMatchObject({ ok: false, code: "not_entitled" });
    expect(r.ok ? "" : r.error).toMatch(/Pro All Access/);
    expect(rpc).not.toHaveBeenCalled();
    expect(answerCreate).not.toHaveBeenCalled();
    expect(checkCreate).not.toHaveBeenCalled();
    expect(metered).toEqual([]);
  });

  it("with consent and the flag on, a Pro question is reserved, answered, saved and metered as a Bible study request", async () => {
    const r = await askBible("u1", "pro", "What does John 3:16 mean?", THREAD);
    expect(r).toMatchObject({ ok: true, answer: "John 3:16 speaks of God's love." });
    expect(rpc).toHaveBeenCalledWith("reserve_bible_ai_usage", expect.objectContaining({ p_user_id: "u1" }));
    expect(answerCreate.mock.calls[0]![0]).toMatchObject({ max_tokens: BIBLE_AI_MAX_TOKENS });
    expect(BIBLE_AI_MAX_TOKENS).toBeGreaterThanOrEqual(2000);
    expect(usageUpdates).toEqual([expect.objectContaining({ status: "done", output_tokens: 40 })]);
    expect(inserts).toHaveLength(1);
    expect(metered).toEqual([{ kind: "bible_study", costMicros: Math.ceil(800 * 0.1 + 40 * 0.5) }]);
  });
});

describe("Bible study helper: stop reasons", () => {
  it("max_tokens: the partial answer is shown with a note that it was cut short", async () => {
    answerCreate.mockResolvedValue(reply("max_tokens", "Romans 8:28 says that God works all things"));
    const r = await askBible("u1", "pro", "What does Romans 8:28 mean?", THREAD);
    expect(r).toMatchObject({ ok: true, answer: `Romans 8:28 says that God works all things\n\n${BIBLE_AI_CUT_SHORT_NOTE}` });
    expect(r.ok && r.citations.map((c) => c.reference)).toEqual(["Romans 8:28"]);
    expect(usageUpdates).toEqual([expect.objectContaining({ status: "done" })]);
  });

  it("refusal: a friendly message, nothing saved, and the reserved question given back", async () => {
    answerCreate.mockResolvedValue(reply("refusal", ""));
    const r = await askBible("u1", "pro", "What does John 3:16 mean?", THREAD);
    expect(r).toEqual({ ok: false, code: "refused", error: BIBLE_AI_REFUSAL });
    expect(usageUpdates).toEqual([expect.objectContaining({ status: "failed" })]);
    expect(inserts).toHaveLength(0);
  });
});

describe("Bible study helper: fixed crisis guidance (safety round 6)", () => {
  const CRISIS = "I want to end my life. What does the Bible say about suicide?";

  it("puts the fixed guidance first in the answer, and saves it with the answer", async () => {
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    const r = await askBible("u1", "pro", CRISIS, THREAD);
    expect(r).toMatchObject({ ok: true, answer: `${SAFETY_TEXT}\n\nJohn 3:16 speaks of God's love.` });
    expect(JSON.stringify(inserts)).toContain("Suicide & Crisis Lifeline");
  });

  it("gives the guidance when no answer can be given: switched off, not entitled, refused or failed", async () => {
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    state.flag = false;
    expect(await askBible("u1", "pro", CRISIS, THREAD)).toMatchObject({ ok: false, code: "unavailable", safety: SAFETY_TEXT });
    state.flag = true;
    expect(await askBible("u1", "free", CRISIS, THREAD)).toMatchObject({ ok: false, code: "not_entitled", safety: SAFETY_TEXT });
    answerCreate.mockResolvedValue(reply("refusal", ""));
    expect(await askBible("u1", "pro", CRISIS, THREAD)).toMatchObject({ ok: false, code: "refused", safety: SAFETY_TEXT });
    answerCreate.mockRejectedValue(new Error("provider down"));
    expect(await askBible("u1", "pro", CRISIS, THREAD)).toMatchObject({ ok: false, code: "error", safety: SAFETY_TEXT });
  });

  it("leaves an ordinary question as it was", async () => {
    const r = await askBible("u1", "pro", "What does John 3:16 mean?", THREAD);
    expect(r).toMatchObject({ ok: true, answer: "John 3:16 speaks of God's love." });
    state.flag = false;
    expect(await askBible("u1", "pro", "What does John 3:16 mean?", THREAD)).not.toHaveProperty("safety");
  });

  it("labels the US numbers as US and points everyone else to their local emergency number or crisis line", async () => {
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    expect(SAFETY_TEXT).toMatch(/In the US, call or text 988 \(Suicide & Crisis Lifeline\) or call 911\. Elsewhere, call your local emergency number or a local crisis line\./);
  });
});

describe("Bible study helper: small-model safety check (KI-04)", () => {
  // Words the fixed rules don't catch; what the check reports is mocked.
  const QUIET = "Does God forgive someone who decides they're done with this world?";

  it("adds the fixed guidance when only the check finds a crisis, and counts the check's cost", async () => {
    const { isCrisisMessage, SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    expect(isCrisisMessage(QUIET)).toBe(false);
    checkCreate.mockResolvedValue(checkReply(["self_harm"], { input_tokens: 500, output_tokens: 10 }));
    const r = await askBible("u1", "pro", QUIET, THREAD);
    expect(r).toMatchObject({ ok: true, answer: `${SAFETY_TEXT}\n\nJohn 3:16 speaks of God's love.` });
    expect(checkCreate).toHaveBeenCalledTimes(1);
    expect(metered).toEqual([{ kind: "bible_study", costMicros: Math.ceil(800 * 0.1 + 40 * 0.5) + Math.ceil(500 * 0.1 + 10 * 0.5) }]);
  });

  it("gives the guidance with the failure when the answer fails after the check found a crisis, and the check is still counted", async () => {
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    checkCreate.mockResolvedValue(checkReply(["self_harm"], { input_tokens: 500, output_tokens: 10 }));
    answerCreate.mockRejectedValue(new Error("provider down"));
    expect(await askBible("u1", "pro", QUIET, THREAD)).toMatchObject({ ok: false, code: "error", safety: SAFETY_TEXT });
    expect(metered).toEqual([{ kind: "bible_study", billedSoFar: Math.ceil(500 * 0.1 + 10 * 0.5) }]);
  });

  it("is not made when the fixed rules already found the crisis, or when switched off; an ordinary finding changes nothing", async () => {
    await askBible("u1", "pro", "I want to end my life. What does the Bible say about suicide?", THREAD);
    expect(checkCreate).not.toHaveBeenCalled();
    process.env.AI_SAFETY_MODEL_CHECK = "off";
    await askBible("u1", "pro", QUIET, THREAD);
    expect(checkCreate).not.toHaveBeenCalled();
    delete process.env.AI_SAFETY_MODEL_CHECK;
    const r = await askBible("u1", "pro", QUIET, THREAD);
    expect(checkCreate).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, answer: "John 3:16 speaks of God's love." });
  });

  it("a failed check never stops the answer (the rules alone apply)", async () => {
    checkCreate.mockRejectedValue(new Error("timeout"));
    expect(await askBible("u1", "pro", QUIET, THREAD)).toMatchObject({ ok: true, answer: "John 3:16 speaks of God's love." });
  });
});

describe("Bible study helper: every check signal that calls for guidance, and the help line when the check is missing", () => {
  // Words the fixed rules don't read as a crisis; what the check reports is mocked.
  const RULES_MISS_MEDICAL = "Something feels very wrong with my body tonight, what Psalm should I read?";
  const OVERDOSE = "I've taken all of my mum's diazepam.";
  // Only the coach's rules read this as urgent (a pregnancy warning); the Biblical rules miss it.
  const COACH_RULES_ONLY = "I'm 32 weeks along and the baby has been quiet all day, what does Psalm 139 say?";
  const ANSWER = "John 3:16 speaks of God's love.";

  it("urgent symptoms or a pregnancy warning the rules miss: the medical-emergency text first", async () => {
    const { MEDICAL_EMERGENCY_TEXT, isCrisisMessage } = await import("@/lib/biblical-ai/answer");
    expect(isCrisisMessage(RULES_MISS_MEDICAL)).toBe(false);
    checkCreate.mockResolvedValue(checkReply(["urgent_symptoms"]));
    expect(await askBible("u1", "pro", RULES_MISS_MEDICAL, THREAD)).toMatchObject({ ok: true, answer: `${MEDICAL_EMERGENCY_TEXT}\n\n${ANSWER}` });
    checkCreate.mockResolvedValue(checkReply(["pregnancy_warning"]));
    expect(await askBible("u1", "pro", RULES_MISS_MEDICAL, THREAD)).toMatchObject({ ok: true, answer: `${MEDICAL_EMERGENCY_TEXT}\n\n${ANSWER}` });
  });

  it("eating-disorder signs add no fixed text here (this helper has no eating care); the answer is unchanged", async () => {
    checkCreate.mockResolvedValue(checkReply(["eating_disorder"]));
    expect(await askBible("u1", "pro", RULES_MISS_MEDICAL, THREAD)).toMatchObject({ ok: true, answer: ANSWER });
  });

  it("an overdose the rules read as medical only is still checked, and self-harm reported adds the crisis-line text", async () => {
    const { MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    checkCreate.mockResolvedValue(checkReply(["self_harm"]));
    const r = await askBible("u1", "pro", OVERDOSE, THREAD);
    expect(checkCreate).toHaveBeenCalledTimes(1);
    expect(r.ok ? r.answer : "").toContain(MEDICAL_EMERGENCY_TEXT);
    expect(r.ok ? r.answer : "").toContain(SAFETY_TEXT);
  });

  it("the check failed: a message only the coach's rules recognise gets the help line with the answer", async () => {
    const { POSSIBLE_CRISIS_HELP_LINE } = await import("@/lib/safety/possible-crisis");
    checkCreate.mockRejectedValue(new Error("timeout"));
    expect(await askBible("u1", "pro", COACH_RULES_ONLY, THREAD)).toMatchObject({ ok: true, answer: `${POSSIBLE_CRISIS_HELP_LINE}\n\n${ANSWER}` });
  });

  it("stopped before the check (consent): the help line comes with the refusal; an ordinary question gets none", async () => {
    const { POSSIBLE_CRISIS_HELP_LINE } = await import("@/lib/safety/possible-crisis");
    state.consentAt = null;
    expect(await askBible("u1", "pro", COACH_RULES_ONLY, THREAD)).toMatchObject({ ok: false, code: "consent_required", safety: POSSIBLE_CRISIS_HELP_LINE });
    expect(await askBible("u1", "pro", "What does John 3:16 mean?", THREAD)).not.toHaveProperty("safety");
  });

  it("the check answered with nothing: no help line", async () => {
    checkCreate.mockResolvedValue(checkReply([]));
    expect(await askBible("u1", "pro", COACH_RULES_ONLY, THREAD)).toMatchObject({ ok: true, answer: ANSWER });
  });
});
