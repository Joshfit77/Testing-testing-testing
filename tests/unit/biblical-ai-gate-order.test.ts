// @vitest-environment node
/**
 * Biblical AI refuses before doing any work when it can't answer: with live AI not open to the member, or with the
 * member sending questions faster than any limit allows, the question and its conversation are never saved and the
 * Scripture and document lookups never run. The refusal is the same "unavailable" state the screen already shows
 * (code "unavailable", which makes the screen refresh into its unavailable card), worded for Biblical AI.
 * Production configuration (the real provider, the public switch off, no tester), with the database stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.ANTHROPIC_API_KEY = "sk-ant-placeholder-not-a-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
process.env.NGF_DEPLOYMENT = "production";
delete process.env.DEMO_MODE;
delete process.env.AI_LIVE_GATE;

const flags: Record<string, boolean> = { ai_coach: true, ai_plan_generation: true, ai_coach_public: false, biblical_ai: true };
const writes: string[] = [];
const reads: string[] = [];
const rpcCalls: string[] = [];
const PROFILE = { ai_data_consent_at: "2026-11-01T00:00:00Z", onboarding_completed_at: "2026-11-01T00:00:00Z", birth_year: 1990, timezone: "UTC" };
const chain = (table: string): unknown => {
  const q: unknown = new Proxy(function () {}, {
    get(_t, p) {
      if (p === "then") return (res: (v: unknown) => void) => res({ data: table === "profiles" ? PROFILE : [], error: null, count: 0 });
      if (p === "maybeSingle" || p === "single") return async () => ({ data: table === "profiles" ? PROFILE : p === "single" ? { id: "00000000-0000-4000-8000-000000000abc" } : null, error: null });
      if (p === "insert" || p === "upsert" || p === "update" || p === "delete") writes.push(`${String(p)}:${table}`);
      return () => q;
    },
    apply() {
      return q;
    },
  });
  return q;
};
const db = {
  from: (t: string) => {
    reads.push(t);
    return chain(t);
  },
  rpc: async (fn: string) => {
    rpcCalls.push(fn);
    return fn === "is_ai_live_tester" ? { data: false, error: null } : { data: null, error: { message: `unexpected rpc ${fn}` } };
  },
};
vi.mock("@/lib/supabase/server", () => ({ getServiceSupabase: () => db, getServerSupabase: async () => db }));
vi.mock("@/server/flags", () => ({
  isFlagEnabled: vi.fn(async (k: string) => flags[k] ?? true),
  isFlagOn: vi.fn(async (k: string) => flags[k] === true),
  getFlags: vi.fn(async () => flags),
}));
const limited = new Set<string>();
const rateLimit = vi.fn(async (key: string) => ({ ok: !limited.has(key.split(":")[0]!), retryAfterSeconds: 30 }));
vi.mock("@/server/rate-limit", () => ({ rateLimit: (key: string) => rateLimit(key) }));
vi.mock("@/server/log", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/server/services/billing", () => ({ getLegacyAiTerms: vi.fn(async () => []) }));
const retrieveScripture = vi.fn();
vi.mock("@/server/services/biblical-ai-retrieval", async (original) => {
  const real = await original<typeof import("@/server/services/biblical-ai-retrieval")>();
  return { ...real, retrieveScripture: (...args: Parameters<typeof real.retrieveScripture>) => (retrieveScripture(...args), real.retrieveScripture(...args)) };
});
const fetchSpy = vi.spyOn(globalThis, "fetch");

const { askBiblicalAi, generateStudyPlan } = await import("@/server/services/biblical-ai");
const { aiNotOpenText } = await import("@/lib/ai/live-gate");

const ask = (n: number, depth: "quick" | "deep" = "deep") =>
  askBiblicalAi({ userId: "11111111-1111-4111-8111-111111111111", plan: "pro", question: `What does John 3:16 teach about God's love? (${n})`, depth, requestId: `22222222-2222-4222-8222-22222222222${n}` });

beforeEach(() => {
  writes.length = 0;
  reads.length = 0;
  rpcCalls.length = 0;
  retrieveScripture.mockClear();
  rateLimit.mockClear();
  limited.clear();
  fetchSpy.mockClear();
  flags.ai_coach_public = false;
});

describe("Biblical AI checks live AI and the burst limit before any saved row or lookup", () => {
  it("live AI not open: unavailable, worded for Biblical AI, with nothing saved, looked up or reserved", async () => {
    for (let i = 0; i < 3; i++) {
      const r = await ask(i);
      expect(r).toEqual({ ok: false, code: "unavailable", error: aiNotOpenText("biblical") });
    }
    expect(writes).toEqual([]);
    expect(reads).not.toContain("biblical_ai_messages");
    expect(reads).not.toContain("biblical_ai_conversations");
    expect(reads).not.toContain("biblical_ai_sources");
    expect(retrieveScripture).not.toHaveBeenCalled();
    expect(rpcCalls.filter((f) => f.startsWith("reserve"))).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("a study plan request while live AI is not open: the same, before the saved-study lookup", async () => {
    const r = await generateStudyPlan({ userId: "11111111-1111-4111-8111-111111111111", plan: "pro", topic: "Learning to pray", days: 7, requestId: "33333333-3333-4333-8333-333333333333" });
    expect(r).toEqual({ ok: false, code: "unavailable", error: aiNotOpenText("biblical") });
    expect(writes).toEqual([]);
    expect(reads).not.toContain("biblical_ai_saved_studies");
    expect(retrieveScripture).not.toHaveBeenCalled();
  });

  it("live AI open but the member is over the burst limit: rate limited before the question is saved or anything is looked up", async () => {
    flags.ai_coach_public = true;
    limited.add("biblical-ask");
    const r = await ask(5);
    expect(r).toMatchObject({ ok: false, code: "rate_limited", retryAfter: 30 });
    expect(rateLimit.mock.calls.map(([k]) => k)).toContain("biblical-ask:11111111-1111-4111-8111-111111111111");
    expect(writes).toEqual([]);
    expect(reads).not.toContain("biblical_ai_sources");
    expect(retrieveScripture).not.toHaveBeenCalled();
  });

  it("the burst limit is looser than the per-minute limits that follow, so it never refuses a question they would allow", async () => {
    const { BIBLICAL_BURST_PER_MINUTE } = await import("@/server/services/biblical-ai");
    const { DEFAULT_LIMITS } = await import("@/lib/biblical-ai/config");
    expect(BIBLICAL_BURST_PER_MINUTE).toBeGreaterThanOrEqual(Math.max(DEFAULT_LIMITS.free.perMinute, DEFAULT_LIMITS.pro.perMinute, 6) * 2);
  });
});
