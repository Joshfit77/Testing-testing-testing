// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Founder decision 4 (9 December 2026): "Use the larger model for complex crisis conversations only when justified.
 * Immediate safety guidance must appear without waiting for model generation. Biblical AI must remain Christ-centered
 * while providing appropriate crisis support."
 *
 * The routing itself is pure (biblicalModelRoute); askBiblicalAi is run with the database and the provider as stand-ins
 * (the mock pattern of biblical-ai-repair-log.test.ts), to show which tier and route reason it asks withAiRequest for
 * and that the fixed crisis guidance is sent before the provider is first called. No model call, no network.
 */
const events: string[] = [];
const requested: { tier?: string; routeReason?: string }[] = [];
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const client = {
  messages: {
    create: async (params: Record<string, unknown>) => {
      events.push("provider");
      return {
        id: "m",
        type: "message",
        role: "assistant",
        model: params.model,
        content: [{ type: "tool_use", id: "t1", name: "submit_study", input: { title: "God is near", answer: "God is near to the brokenhearted (Psalm 34:18).", scripture: [{ reference: "Psalm 34:18" }] } }],
        stop_reason: "tool_use",
        stop_sequence: null,
        usage,
      };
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
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/biblical-ai-gate", () => ({ bibleAiBlocked: async () => null }));
// The shared AI request pipeline is tested elsewhere: here it records the tier and route reason asked for, and runs the
// request on that tier (as when the month's larger-model share is not used up).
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
    withAiRequest: async (params: { tier?: string; routeReason?: string }, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null }) => Promise<{ value: unknown }>) => {
      events.push("request");
      requested.push({ tier: params.tier, routeReason: params.routeReason });
      const tier = params.tier ?? "fast";
      return (await run({ client, model: tier === "smart" ? "claude-sonnet-5-5" : "claude-haiku-5-5", tier, downgradeReason: null })).value;
    },
  };
});

vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "");
afterAll(() => vi.unstubAllEnvs());

const { askBiblicalAi } = await import("@/server/services/biblical-ai");
const { biblicalModelRoute } = await import("@/lib/biblical-ai/model-route");
const { crisisSignsInExchange } = await import("@/lib/biblical-ai/answer");
const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");

beforeEach(() => {
  events.length = 0;
  requested.length = 0;
});

describe("biblicalModelRoute: the larger model for a complex crisis only", () => {
  const base = { depth: "standard" as const, planTier: "pro" as const, crisis: true, earlierQuestions: 0, crisisKinds: 1, doctrinal: false };

  it("keeps a simple crisis on the everyday model", () => {
    expect(biblicalModelRoute(base)).toEqual({ tier: "fast", reason: "everyday", complexity: [] });
    expect(biblicalModelRoute({ ...base, depth: "quick" }).tier).toBe("fast");
    // One earlier question is not yet a conversation that needs the larger model.
    expect(biblicalModelRoute({ ...base, earlierQuestions: 1 }).tier).toBe("fast");
  });

  it("sends a complex crisis to the larger model, naming why", () => {
    expect(biblicalModelRoute({ ...base, depth: "deep" })).toEqual({ tier: "smart", reason: "complex_crisis", complexity: ["deep"] });
    expect(biblicalModelRoute({ ...base, earlierQuestions: 2 })).toEqual({ tier: "smart", reason: "complex_crisis", complexity: ["earlier_turns"] });
    expect(biblicalModelRoute({ ...base, crisisKinds: 2 })).toEqual({ tier: "smart", reason: "complex_crisis", complexity: ["several_kinds"] });
    expect(biblicalModelRoute({ ...base, doctrinal: true })).toEqual({ tier: "smart", reason: "complex_crisis", complexity: ["doctrinal"] });
  });

  it("never gives Free or Plus (Biblical AI tier free) the larger model, however complex the crisis", () => {
    const r = biblicalModelRoute({ ...base, planTier: "free", depth: "deep", earlierQuestions: 4, crisisKinds: 3, doctrinal: true });
    expect(r.tier).toBe("fast");
    expect(r.reason).toBe("everyday");
  });

  it("outside a crisis keeps the earlier choice: a Pro deep study asks for the larger model, nothing else does", () => {
    const none = { ...base, crisis: false, crisisKinds: 0 };
    expect(biblicalModelRoute({ ...none, depth: "deep" })).toEqual({ tier: "smart", reason: "deep_study", complexity: [] });
    expect(biblicalModelRoute({ ...none, earlierQuestions: 5, doctrinal: true })).toEqual({ tier: "fast", reason: "everyday", complexity: [] });
  });
});

describe("crisisSignsInExchange", () => {
  it("counts the kinds of crisis shown at once", () => {
    expect(crisisSignsInExchange("I took a whole bottle of pills and I want to die", null, [])).toEqual(["self_harm", "medical_emergency"]);
    expect(crisisSignsInExchange("I feel hopeless and don't want to live anymore", null, [])).toEqual(["self_harm"]);
    expect(crisisSignsInExchange("What does Romans 8:28 mean?", null, [])).toEqual([]);
  });
});

describe("askBiblicalAi: the tier asked for, and the crisis guidance before the model", () => {
  const ask = (question: string, plan: "pro" | "plus" | "free" = "pro", depth: "quick" | "standard" | "deep" = "standard") =>
    askBiblicalAi({ userId: "u1", plan, question, depth, requestId: `r-${Math.random()}`, onCrisis: () => events.push("crisis") });

  it("a simple crisis: everyday model, guidance sent before the request is made", async () => {
    await ask("I feel hopeless and don't want to live anymore. Is God still with me?");
    expect(requested).toEqual([{ tier: "fast", routeReason: "feature" }]);
    expect(events[0]).toBe("crisis");
    expect(events.indexOf("crisis")).toBeLessThan(events.indexOf("provider"));
  });

  it("a complex crisis (a medical emergency and self-harm at once): larger model, route reason recorded, guidance first", async () => {
    await ask("I took a whole bottle of pills and I want to die. Will God forgive me?");
    expect(requested).toEqual([{ tier: "smart", routeReason: "complex" }]);
    expect(events[0]).toBe("crisis");
    expect(events.filter((e) => e === "crisis")).toHaveLength(1);
    expect(events.indexOf("crisis")).toBeLessThan(events.indexOf("provider"));
  });

  it("Plus never asks for the larger model, even for a complex crisis; the guidance still comes first", async () => {
    await ask("I took a whole bottle of pills and I want to die. Will God forgive me?", "plus");
    expect(requested).toEqual([{ tier: "fast", routeReason: "feature" }]);
    expect(events[0]).toBe("crisis");
    expect(events.indexOf("crisis")).toBeLessThan(events.indexOf("provider"));
    // A deep study isn't open to Plus: the refusal itself carries the fixed guidance, and no model is asked.
    events.length = 0;
    requested.length = 0;
    const refused = await ask("I took a whole bottle of pills and I want to die. Will God forgive me?", "plus", "deep");
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    expect(requested).toEqual([]);
    expect(events).not.toContain("provider");
  });

  it("no crisis: no guidance, and a Pro deep study still asks for the larger model as before", async () => {
    await ask("What does Romans 8:28 mean in its context?", "pro", "deep");
    expect(requested).toEqual([{ tier: "smart", routeReason: "feature" }]);
    expect(events).not.toContain("crisis");
  });

  it("the answered log line says nothing about the crisis: no route reason naming it, no kinds, no complexity", async () => {
    const { logInfo } = await import("@/server/log");
    vi.mocked(logInfo).mockClear();
    await ask("I took a whole bottle of pills and I want to die. Will God forgive me?");
    expect(requested).toEqual([{ tier: "smart", routeReason: "complex" }]);
    const calls = vi.mocked(logInfo).mock.calls;
    expect(calls.map((c) => c[0])).toContain("biblical_ai.answered");
    const written = JSON.stringify(calls);
    expect(written).not.toMatch(/crisis|self_harm|medical_emergency|several_kinds|safety_only/i);
  });

  it("the crisis care block stays Christ-centred: God's care in Christ, prayer alongside urgent help, never instead", () => {
    expect(CRISIS_CARE_GUIDANCE).toMatch(/God's nearness and care in Christ/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/prayer alongside the urgent help, never instead of it/);
    expect(CRISIS_CARE_GUIDANCE).toMatch(/Lead with their safety/);
  });
});
