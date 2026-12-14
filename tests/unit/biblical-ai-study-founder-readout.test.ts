// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FounderTestReadout } from "@/lib/ai/founder-test";

/**
 * Founder live testing (migration 134): a Biblical study plan made on the founder pathway carries the founder readout
 * (Live, Test stand-in or Simulated, its cost and the running totals), as a coach reply and a Biblical question do. A
 * member's study carries none. The shared request pipeline is a stand-in that tells the readout only when the request
 * is the founder's (as the real one does: readoutFor returns nothing for a member); the plan's request loop, its checks
 * and the BSB text are real. The database and the provider are stand-ins: no model call, no network.
 */
const usage = { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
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
      insert: () => query(() => ({ data: { id: `${table}-1` }, error: null })),
      update: () => query(() => ({ data: null, error: null })),
      delete: () => query(() => ({ data: null, error: null })),
    };
  },
};

/** What the stand-in pipeline tells the caller after the request: a readout for the founder, nothing for a member. */
let founderReadout: FounderTestReadout | null = null;
const toldReadout = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => service }));
vi.mock("@/server/flags", () => ({ isFlagOn: vi.fn(async () => true), isFlagEnabled: vi.fn(async () => true) }));
vi.mock("@/server/env", () => ({ isAiConfigured: () => true, serverEnv: { anthropicApiKey: "test-key" } }));
vi.mock("@/server/services/ai-live-testers", async (original) => ({ ...(await original<typeof import("@/server/services/ai-live-testers")>()), liveAiAllowed: async () => true }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }) }));
vi.mock("@/server/demo", () => ({ isDemoMode: () => false }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/biblical-ai-gate", () => ({ bibleAiBlocked: async () => null }));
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
    withAiRequest: async (params: { assistant?: string; onFounderTest?: (r: FounderTestReadout) => void }, run: (ctx: Record<string, unknown>) => Promise<{ value: unknown }>) => {
      const result = await run({ client, model: "claude-haiku-5-5", tier: "fast", downgradeReason: null, source: founderReadout?.source ?? "live", founderHoldMicros: founderReadout ? 30_000 : null });
      toldReadout(params.assistant, Boolean(params.onFounderTest));
      if (founderReadout && params.onFounderTest) params.onFounderTest(founderReadout);
      return result.value;
    },
  };
});

vi.stubEnv("ANTHROPIC_API_KEY", "");
vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "");
afterAll(() => vi.unstubAllEnvs());

const { generateStudyPlan } = await import("@/server/services/biblical-ai");
const { retrieveScripture } = await import("@/server/services/biblical-ai-retrieval");

beforeAll(() => {
  retrieveScripture("Who was Barnabas?", { depth: "quick", areas: ["scripture"], passage: null });
}, 60_000);

const readings = ["1 Peter 5:6-7", "Philippians 4:4-9", "Matthew 6:25-34", "Psalm 55:22", "Isaiah 26:3-4", "Psalm 56:3-4", "John 14:27"];
const plan = {
  title: "Trusting God with worry",
  objective: "Learn to bring every worry to God in prayer.",
  days: readings.map((r, i) => ({ day: i + 1, title: `Day ${i + 1}`, readings: [r], explanation: "Read the passage slowly and notice what it says about God.", questions: ["What does this passage say about God?"] })),
};
const make = () => generateStudyPlan({ userId: "u1", plan: "pro", topic: "worry and trust", days: 7, requestId: `p-${Math.random()}` });

beforeEach(() => {
  replies.length = 0;
  replies.push({ name: "submit_plan", input: plan });
  toldReadout.mockReset();
  founderReadout = null;
});

describe("a founder's Biblical study plan carries the founder readout", () => {
  it("on the founder pathway the study comes back with its label, cost and running totals", async () => {
    founderReadout = { source: "stand_in", answerMicros: 12_345, totalMicros: 112_345, totalCapMicros: 2_000_000, dayMicros: 12_345, dayCapMicros: 1_000_000 };
    const r = await make();
    expect(r.ok).toBe(true);
    expect(toldReadout).toHaveBeenCalledWith("biblical", true);
    expect(r.ok && r.founderTest).toEqual(founderReadout);
  });

  it("a simulated founder study is labelled so, with the notice", async () => {
    founderReadout = { source: "simulated", answerMicros: 0, totalMicros: 650_000, totalCapMicros: 650_000, dayMicros: 0, dayCapMicros: 650_000, notice: "Founder live testing has reached its approved $0.65; live answers are off until a new approval." };
    const r = await make();
    expect(r.ok && r.founderTest).toMatchObject({ source: "simulated", notice: expect.stringContaining("$0.65") });
  });

  it("a member's study carries no readout", async () => {
    const r = await make();
    expect(r.ok).toBe(true);
    expect(r.ok && "founderTest" in r).toBe(false);
  });
});
