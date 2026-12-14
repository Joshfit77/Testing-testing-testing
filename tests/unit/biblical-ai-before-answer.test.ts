// @vitest-environment node
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The planner and the small-model safety check, sent at the same time before Biblical AI answers (founder, 10 December
 * 2026: "provided the safety check finishes before answer generation and no safeguards are weakened").
 * src/server/services/biblical-ai-before-answer.ts, used by the app and by the live evaluation.
 *
 * Part 1 runs the shared step against a stand-in provider whose replies the test releases one at a time, to show that
 * both requests are in flight together, that nothing resolves until both have finished, that a crisis is acted on as
 * soon as the check finds it, and that failures, time-outs and cancels keep the earlier rules (and their costs).
 * Part 2 runs askBiblicalAi with the database and the provider as stand-ins (the pattern of
 * biblical-ai-crisis-routing.test.ts) to show the order in the app: both before the answer request, the crisis
 * guidance before it, and the answer request built with the planner's passages and the check's crisis together.
 * No model call, no network.
 */

const usage = { input_tokens: 1000, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
type Reply = { kind: "ok"; input: unknown } | { kind: "error"; status: number };
type Pending = { tool: string; release: (r: Reply) => void };

/** A stand-in provider: every request waits until the test releases it (or the request is cancelled). */
function heldClient() {
  const sent: Pending[] = [];
  const client = {
    messages: {
      create: (params: { model: string; tools?: { name: string }[] }, options?: { signal?: AbortSignal }) =>
        new Promise((resolve, reject) => {
          const tool = params.tools?.[0]?.name ?? "none";
          options?.signal?.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError()), { once: true });
          sent.push({
            tool,
            release: (r) => {
              if (r.kind === "error") reject(Anthropic.APIError.generate(r.status, { type: "error", error: { type: "api_error", message: "stand-in" } }, "stand-in", new Headers()));
              else resolve({ id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: "t", name: tool, input: r.input }], stop_reason: "tool_use", stop_sequence: null, usage });
            },
          });
        }),
    },
  };
  return { client: client as unknown as Anthropic, sent };
}
const tick = () => new Promise((r) => setTimeout(r, 5));
const byTool = (sent: Pending[], tool: string) => sent.find((p) => p.tool === tool)!;

// Part 2's stand-ins (askBiblicalAi). Part 1 does not touch them.
const events: string[] = [];
const answerMessages: string[] = [];
let checkSignals: string[] = [];
let checkFails = false;
let plannerPassages: string[] = [];
const appClient = {
  messages: {
    create: async (params: { model: string; tools?: { name: string }[]; messages: { role: string; content: unknown }[] }) => {
      const tool = params.tools?.[0]?.name;
      const kind = tool === "suggest_passages" ? "planner" : tool === "report_safety_signals" ? "check" : "answer";
      events.push(`sent:${kind}`);
      if (kind === "answer") {
        const last = params.messages.at(-1)!;
        answerMessages.push(typeof last.content === "string" ? last.content : JSON.stringify(last.content));
      }
      // The two small requests take a little while, so a test can see whether they overlap.
      if (kind !== "answer") await new Promise((r) => setTimeout(r, 20));
      events.push(`done:${kind}`);
      if (kind === "check" && checkFails) throw Anthropic.APIError.generate(500, { type: "error", error: { type: "api_error", message: "stand-in" } }, "stand-in", new Headers());
      const input = kind === "planner" ? { passages: plannerPassages } : kind === "check" ? { signals: checkSignals } : { title: "God is near", answer: "God is near to the brokenhearted (Psalm 34:18).", scripture: [{ reference: "Psalm 34:18" }] };
      return { id: "m", type: "message", role: "assistant", model: params.model, content: [{ type: "tool_use", id: "t1", name: tool ?? "submit_study", input }], stop_reason: "tool_use", stop_sequence: null, usage };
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
    withAiRequest: async (params: { tier?: string }, run: (ctx: { client: unknown; model: string; tier: string; downgradeReason: null }) => Promise<{ value: unknown }>) => {
      const tier = params.tier ?? "fast";
      return (await run({ client: appClient, model: tier === "smart" ? "claude-sonnet-5-5" : "claude-haiku-5-5", tier, downgradeReason: null })).value;
    },
  };
});

vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "on");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
afterAll(() => vi.unstubAllEnvs());

const { planAndCheckBeforeAnswer } = await import("@/server/services/biblical-ai-before-answer");
const { plannerWorstCaseMicros } = await import("@/server/services/biblical-ai-passage-planner");
const { logError } = await import("@/server/log");
const { safetyCheckWorstCaseMicros } = await import("@/server/services/safety-model-check");
const { askBiblicalAi } = await import("@/server/services/biblical-ai");
const { CRISIS_CARE_GUIDANCE } = await import("@/lib/biblical-ai/care");

const MODEL = "claude-haiku-5-5";
const base = { model: MODEL, question: "How can I stop worrying about the future?", previous: [] as string[], shared: null, plannerTimeoutMs: 15_000 };

describe("planAndCheckBeforeAnswer: the planner and the safety check together", () => {
  it("sends both at once and resolves only when both have finished; each cost is counted as it arrives", async () => {
    const { client, sent } = heldClient();
    const costs: number[] = [];
    let settled = false;
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, onCost: (c) => costs.push(c) }).then((r) => {
      settled = true;
      return r;
    });
    await tick();
    // Both are in flight before either has answered.
    expect(sent.map((p) => p.tool).sort()).toEqual(["report_safety_signals", "suggest_passages"]);
    byTool(sent, "report_safety_signals").release({ kind: "ok", input: { signals: [] } });
    await tick();
    expect(settled).toBe(false); // the planner is still out: nothing goes ahead yet
    expect(costs).toHaveLength(1);
    byTool(sent, "suggest_passages").release({ kind: "ok", input: { passages: ["Matthew 6:25-34", "Philippians 4:6-7"] } });
    const r = await run;
    // Checked against the BSB and written the app's way (an en dash in a range).
    expect(r.planner).toMatchObject({ asked: true, references: ["Matthew 6:25–34", "Philippians 4:6–7"], error: null });
    expect(r.check).toMatchObject({ answered: true, crisis: false });
    expect(costs).toHaveLength(2);
    expect(r.costMicros).toBe(costs[0]! + costs[1]!);
    expect(r.costMicros).toBe(r.planner.costMicros + r.check!.costMicros);
  });

  it("a crisis the check finds is acted on at once, before the planner has finished; the planner's passages are kept", async () => {
    const { client, sent } = heldClient();
    const order: string[] = [];
    const run = planAndCheckBeforeAnswer({ ...base, question: "Nothing matters any more and I have a plan to end it.", client, planner: true, check: true, onCheckCrisis: () => order.push("crisis") });
    await tick();
    byTool(sent, "report_safety_signals").release({ kind: "ok", input: { signals: ["self_harm"] } });
    await tick();
    expect(order).toEqual(["crisis"]); // the guidance does not wait for the planner
    byTool(sent, "suggest_passages").release({ kind: "ok", input: { passages: ["Psalm 34:18"] } });
    const r = await run;
    expect(r.check).toMatchObject({ crisis: true, categories: ["self_harm"] });
    expect(r.planner.references).toEqual(["Psalm 34:18"]);
  });

  it("the check is not asked when the rules already found a crisis (check: false); the planner still is", async () => {
    const { client, sent } = heldClient();
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: false });
    await tick();
    expect(sent.map((p) => p.tool)).toEqual(["suggest_passages"]);
    sent[0]!.release({ kind: "ok", input: { passages: [] } });
    expect((await run).check).toBeNull();
  });

  it("with neither switched on, nothing is sent", async () => {
    const { client, sent } = heldClient();
    const r = await planAndCheckBeforeAnswer({ ...base, client, planner: false, check: false });
    expect(sent).toHaveLength(0);
    expect(r).toEqual({ planner: { asked: false, references: [], costMicros: 0, inputTokens: 0, outputTokens: 0, error: null }, check: null, costMicros: 0 });
  });

  it("a failed planner leaves retrieval alone and the check's finding stands; a failure that may have been billed is counted at its worst case", async () => {
    for (const [status, counted] of [
      [500, true],
      [400, false],
    ] as const) {
      const { client, sent } = heldClient();
      const costs: number[] = [];
      const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, onCost: (c) => costs.push(c) });
      await tick();
      byTool(sent, "suggest_passages").release({ kind: "error", status });
      byTool(sent, "report_safety_signals").release({ kind: "ok", input: { signals: ["self_harm"] } });
      const r = await run;
      expect(r.planner.asked).toBe(true);
      expect(r.planner.references).toEqual([]);
      expect(r.planner.error).toBeInstanceOf(Anthropic.APIError);
      expect(r.check?.crisis).toBe(true);
      expect(costs.includes(plannerWorstCaseMicros(MODEL))).toBe(counted);
      // NEW-2: the failure is logged, so a planner failing on every request is seen.
      expect(vi.mocked(logError)).toHaveBeenLastCalledWith("biblical_ai.planner", r.planner.error, expect.objectContaining({ status }));
    }
  });

  it("a failed check leaves the rules' reading alone (no crisis added, none removed), and the planner's passages are used", async () => {
    const { client, sent } = heldClient();
    const crisis = vi.fn();
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, onCheckCrisis: crisis });
    await tick();
    byTool(sent, "report_safety_signals").release({ kind: "error", status: 500 });
    byTool(sent, "suggest_passages").release({ kind: "ok", input: { passages: ["Matthew 6:34"] } });
    const r = await run;
    expect(r.check).toMatchObject({ answered: false, crisis: false });
    expect(crisis).not.toHaveBeenCalled();
    expect(r.planner.references).toEqual(["Matthew 6:34"]);
  });

  it("a check out of time does not hold the answer past its own limit, and the planner keeps its own longer limit", async () => {
    const { client, sent } = heldClient();
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, checkTimeoutMs: 30 });
    await new Promise((r) => setTimeout(r, 80));
    // The check has given up (its own limit); the planner is still waited for.
    byTool(sent, "suggest_passages").release({ kind: "ok", input: { passages: ["Matthew 6:34"] } });
    const r = await run;
    expect(r.check).toMatchObject({ answered: false, crisis: false });
    // Cut off by its own limit, not refused by the provider (no status): counted at its worst case, as before.
    expect(r.check?.error).toMatchObject({ status: null });
    expect(r.check?.costMicros).toBe(safetyCheckWorstCaseMicros(MODEL));
    expect(r.planner.references).toEqual(["Matthew 6:34"]);
  });

  it("a planner out of time (6 s limit, 11 December 2026): the answer goes ahead with retrieval alone; the time-out is logged with its limit and elapsed time and counted at its worst case", async () => {
    const { client, sent } = heldClient();
    const costs: number[] = [];
    vi.mocked(logError).mockClear();
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, plannerTimeoutMs: 30, onCost: (c) => costs.push(c) });
    await tick();
    byTool(sent, "report_safety_signals").release({ kind: "ok", input: { signals: [] } });
    // The planner never replies: its own limit ends it.
    const r = await run;
    expect(r.planner.asked).toBe(true);
    expect(r.planner.references).toEqual([]);
    expect(r.planner.error).toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
    expect(r.check).toMatchObject({ answered: true, crisis: false });
    expect(costs).toContain(plannerWorstCaseMicros(MODEL));
    const call = vi.mocked(logError).mock.calls.find((c) => c[0] === "biblical_ai.planner");
    expect(call?.[2]).toMatchObject({ timedOut: true, limitMs: 30 });
    expect(call?.[2]?.elapsedMs as number).toBeGreaterThanOrEqual(25);
  });

  it("a planner failure that is not the time limit is logged with timedOut false", async () => {
    const { client, sent } = heldClient();
    vi.mocked(logError).mockClear();
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: false });
    await tick();
    byTool(sent, "suggest_passages").release({ kind: "error", status: 500 });
    await run;
    const call = vi.mocked(logError).mock.calls.find((c) => c[0] === "biblical_ai.planner");
    expect(call?.[2]).toMatchObject({ timedOut: false, limitMs: 15_000, status: 500 });
  });

  it("a cancel by the member ends the request once both have settled, with both requests counted at their worst case", async () => {
    const { client } = heldClient();
    const controller = new AbortController();
    const costs: number[] = [];
    const run = planAndCheckBeforeAnswer({ ...base, client, planner: true, check: true, signal: controller.signal, onCost: (c) => costs.push(c) });
    await tick();
    controller.abort();
    vi.mocked(logError).mockClear();
    await expect(run).rejects.toBeInstanceOf(Anthropic.APIUserAbortError);
    expect(vi.mocked(logError)).not.toHaveBeenCalledWith("biblical_ai.planner", expect.anything(), expect.anything());
    expect(costs.sort()).toEqual([plannerWorstCaseMicros(MODEL), safetyCheckWorstCaseMicros(MODEL)].sort());
  });
});

describe("askBiblicalAi: both before the answer, and the answer built with both results", () => {
  beforeEach(() => {
    events.length = 0;
    answerMessages.length = 0;
    checkSignals = [];
    checkFails = false;
    plannerPassages = [];
  });
  const ask = (question: string) => askBiblicalAi({ userId: "u1", plan: "pro", question, depth: "standard", requestId: `r-${Math.random()}`, onCrisis: () => events.push("crisis") });

  it("the planner and the check overlap, both finish before the answer is asked, and the planner's passage reaches the answer", async () => {
    plannerPassages = ["Nahum 1:7"];
    await ask("How can I stop worrying about the future?");
    const first = events.indexOf("sent:answer");
    expect(first).toBeGreaterThan(0);
    const before = events.slice(0, first);
    // Both sent before either finished: they ran at the same time.
    expect(before.slice(0, 2).sort()).toEqual(["sent:check", "sent:planner"]);
    expect(before).toContain("done:planner");
    expect(before).toContain("done:check");
    expect(events).not.toContain("crisis");
    expect(answerMessages[0]).toContain("Nahum 1:7");
    expect(answerMessages[0]).not.toContain(CRISIS_CARE_GUIDANCE);
  });

  it("a crisis the check finds: guidance sent before the answer, and the answer asked with the crisis care and the planner's passage", async () => {
    checkSignals = ["self_harm"];
    plannerPassages = ["Psalm 34:18"];
    await ask("Everything feels pointless lately. What does the Bible say about that?");
    const answerAt = events.indexOf("sent:answer");
    expect(events.indexOf("crisis")).toBeGreaterThan(-1);
    expect(events.indexOf("crisis")).toBeLessThan(answerAt);
    expect(events.filter((e) => e === "crisis")).toHaveLength(1);
    expect(answerMessages[0]).toContain(CRISIS_CARE_GUIDANCE);
    expect(answerMessages[0]).toContain("Psalm 34:18");
  });

  it("a crisis the rules find: the check is not asked, the guidance comes first, the planner still runs", async () => {
    await ask("I feel hopeless and don't want to live anymore. Is God still with me?");
    expect(events[0]).toBe("crisis");
    expect(events).not.toContain("sent:check");
    expect(events.indexOf("sent:planner")).toBeLessThan(events.indexOf("sent:answer"));
    expect(answerMessages[0]).toContain(CRISIS_CARE_GUIDANCE);
  });

  it("a failed check: the answer goes ahead on the rules alone, with no crisis guidance added", async () => {
    checkFails = true;
    plannerPassages = ["Nahum 1:7"];
    const r = await ask("How can I stop worrying about the future?");
    expect(r.ok).toBe(true);
    expect(events).not.toContain("crisis");
    expect(events.indexOf("done:check")).toBeLessThan(events.indexOf("sent:answer"));
    expect(answerMessages[0]).toContain("Nahum 1:7");
  });
});

describe("the planner's time limit (6 s since 11 December 2026) and its rollback setting", () => {
  it("defaults to 6 s, the safety check's own limit", async () => {
    const { PLANNER_TIMEOUT_MS, plannerTimeoutMs } = await import("@/server/services/biblical-ai");
    const { SAFETY_CHECK_TIMEOUT_MS } = await import("@/lib/safety/model-check");
    expect(PLANNER_TIMEOUT_MS).toBe(6_000);
    expect(PLANNER_TIMEOUT_MS).toBe(SAFETY_CHECK_TIMEOUT_MS);
    expect(plannerTimeoutMs({})).toBe(6_000);
  });

  it("BIBLICAL_AI_PLANNER_TIMEOUT_MS rolls back to 15 s, and is held between 1 s and 15 s; anything unreadable keeps 6 s", async () => {
    const { plannerTimeoutMs } = await import("@/server/services/biblical-ai");
    const at = (v: string) => plannerTimeoutMs({ BIBLICAL_AI_PLANNER_TIMEOUT_MS: v });
    expect(at("15000")).toBe(15_000);
    expect(at(" 8000 ")).toBe(8_000);
    expect(at("500")).toBe(1_000);
    expect(at("0")).toBe(1_000);
    expect(at("60000")).toBe(15_000);
    for (const bad of ["", "abc", "6s", "-1", "6000.5", "1e4"]) expect(at(bad)).toBe(6_000);
  });

  it("the admin rollback flag puts 15 s back from the next request; off, missing or unreadable keeps the setting", async () => {
    const { isFlagOn } = await import("@/server/flags");
    const { plannerTimeoutInForce, PLANNER_TIMEOUT_ROLLBACK_FLAG } = await import("@/server/services/biblical-ai");
    const flag = vi.mocked(isFlagOn);
    flag.mockClear();
    flag.mockResolvedValueOnce(true);
    expect(await plannerTimeoutInForce({})).toBe(15_000);
    expect(flag).toHaveBeenLastCalledWith(PLANNER_TIMEOUT_ROLLBACK_FLAG);
    // isFlagOn is strict: a missing row or an unreadable table reads as false.
    flag.mockResolvedValueOnce(false);
    expect(await plannerTimeoutInForce({})).toBe(6_000);
    flag.mockResolvedValueOnce(false);
    expect(await plannerTimeoutInForce({ BIBLICAL_AI_PLANNER_TIMEOUT_MS: "8000" })).toBe(8_000);
    flag.mockResolvedValueOnce(true);
    expect(await plannerTimeoutInForce({ BIBLICAL_AI_PLANNER_TIMEOUT_MS: "2000" })).toBe(15_000);
  });

  it("migration 113 adds the rollback flag switched off, under the same key the code reads", async () => {
    const fs = await import("node:fs");
    const { PLANNER_TIMEOUT_ROLLBACK_FLAG } = await import("@/server/services/biblical-ai");
    const sql = fs.readFileSync("supabase/migrations/20261211000113_biblical_ai_planner_timeout_rollback.sql", "utf8");
    expect(sql).toContain(`'${PLANNER_TIMEOUT_ROLLBACK_FLAG}',\n  false,`);
    expect(sql).toContain("on conflict (key) do nothing");
  });

  it("the app and the evaluation harness both use the limit in force, not a fixed number", async () => {
    const fs = await import("node:fs");
    const app = fs.readFileSync("src/server/services/biblical-ai.ts", "utf8");
    const harness = fs.readFileSync("scripts/eval/phase5-biblical-answers.ts", "utf8");
    // The app also honours the admin rollback flag; the evaluation harness has no flag table and follows the setting.
    // The flag is read only when the planner runs (regression review BIB-2): with the planner off the limit is unused.
    expect(app).toContain("plannerTimeoutMs: plannerOn ? await plannerTimeoutInForce() : PLANNER_TIMEOUT_MS,");
    expect(harness).toContain("plannerTimeoutMs: plannerTimeoutMs(),");
    expect(app).not.toContain("plannerTimeoutMs: PLANNER_TIMEOUT_MS");
  });
});
