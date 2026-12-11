import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { costMicros } from "@/lib/domain/ai-economics";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * How the coach behaves at the AI provider's edges (audit 2026-11-01, D3 and D4), against a local stand-in for the
 * Messages API: nothing reaches Anthropic.
 * - D3: a long reply is saved whole, as the member watched it stream (it was cut at 20,000 characters).
 * - D4: plan generation is sent once: the SDK's automatic retries could re-send (and re-bill) a slow or failed plan
 *   request until the route's time limit ended it mid-retry, with the reservation never given back.
 */
let answer: (body: { model: string; stream?: boolean; tools?: { name: string }[] }) => MockAnswer = () => ({ blocks: [{ type: "text", text: "ok" }] });
const api: MockApi = await startMockMessagesApi((body) => answer(body));
process.env.ANTHROPIC_BASE_URL = api.url;
const available = await stackAvailable();

describe.skipIf(!available)("AI coach at the provider's edges", () => {
  let pro: TestUser;
  const svc = serviceClient();
  const usageCount = async () => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;

  beforeAll(async () => {
    pro = await createTestUser("coach-edges");
    await grantPlan(pro, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    await deleteTestUser(pro);
    await api.close();
  });

  it("D3: a reply longer than 20,000 characters is saved whole", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    const long = Array.from({ length: 500 }, (_, i) => `Line ${i + 1}: keep the bar path over mid-foot and brace before each rep.`).join("\n");
    expect(long.length).toBeGreaterThan(30_000);
    answer = () => ({ blocks: [{ type: "text", text: long }], usage: { output_tokens: 9000 } });
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Give me every squat cue you know, in detail.", mode: "chat" });
    expect(result.assistantMessage.content).toBe(long);
    const { data } = await svc.from("ai_messages").select("content").eq("id", result.assistantMessage.id).single();
    expect((data!.content as string).length).toBe(long.length);
  });

  it("D3: a reply too long even for the larger limit ends with the visible 'shortened' note, never a cut-off one", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    const huge = "Brace, breathe, drive. ".repeat(4000); // 92,000 characters
    answer = () => ({ blocks: [{ type: "text", text: huge }], usage: { output_tokens: 12000 } });
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "More cues.", mode: "chat" });
    expect(result.assistantMessage.content.length).toBeLessThanOrEqual(60_000);
    expect(result.assistantMessage.content.endsWith("_(Response shortened — ask me to continue.)_")).toBe(true);
  });

  it("D4: a plan request the provider fails is sent once, reported as busy, and not charged", async () => {
    const { coachTurn, AiError } = await import("@/server/services/ai-coach");
    const before = api.requests.length;
    const counted = await usageCount();
    answer = () => ({ status: 529, errorType: "overloaded_error", message: "Overloaded" });
    const err = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Build me a 3-day strength plan.", mode: "plan" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as InstanceType<typeof AiError>).message).toMatch(/busy/i);
    // One attempt (it was three: the first plus two automatic retries).
    expect(api.requests.length - before).toBe(1);
    expect(await usageCount()).toBe(counted);
  });

  it("chat keeps the SDK's retries for a brief provider hiccup (the stream hasn't started, nothing is lost)", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    let calls = 0;
    answer = () => (++calls === 1 ? { status: 529, errorType: "overloaded_error" } : { blocks: [{ type: "text", text: "Back on track: 3 × 5 at RPE 7." }] });
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Quick squat tip?", mode: "chat" });
    expect(result.assistantMessage.content).toContain("3 × 5");
    expect(calls).toBe(2);
  });

  // Migration 114 review (COACH-1): when the provider is overloaded (529), rate-limited (429) or unreachable after the
  // small safety check was billed, the request is given back as provider_busy: never counted against the member,
  // never part of the failure slow-down, and the check's cost still goes into the app's spend. (A member of its own,
  // so the per-minute limit the other tests use up doesn't apply; the safety check is switched on for these tests.)
  for (const [label, failure] of [["overloaded (529)", { status: 529, errorType: "overloaded_error", message: "Overloaded" }], ["rate-limited (429)", { status: 429, errorType: "rate_limit_error", message: "Too many requests" }]] as const) {
    it(`a provider ${label} after the safety check is given back as provider_busy, never counted or slowed`, async () => {
      const { coachTurn, AiError } = await import("@/server/services/ai-coach");
      const member = await createTestUser("coach-busy");
      const check = process.env.AI_SAFETY_MODEL_CHECK;
      process.env.AI_SAFETY_MODEL_CHECK = "on";
      try {
        await grantPlan(member, "pro");
        await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
        let checks = 0;
        answer = (body) => {
          if (body.stream) return failure;
          checks++;
          return { blocks: [{ type: "tool_use", id: "toolu_check", name: body.tools![0]!.name, input: { categories: [] } }], usage: { input_tokens: 800, output_tokens: 20 } };
        };
        const err = await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId: null, message: "How many rest days a week?", mode: "chat" }).catch((e: unknown) => e);
        expect(checks).toBe(1);
        expect(err).toBeInstanceOf(AiError);
        expect((err as InstanceType<typeof AiError>).code).toBe("rate_limited");
        expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count ?? 0).toBe(0);
        const { data } = await svc.from("ai_returned_requests").select("failure_kind, failure_class, charge_micros").eq("user_id", member.id);
        expect(data!.length).toBe(1);
        expect(data![0]).toMatchObject({ failure_kind: "provider_busy", failure_class: "none" });
        expect(Number(data![0]!.charge_micros)).toBeGreaterThan(0);
      } finally {
        if (check === undefined) delete process.env.AI_SAFETY_MODEL_CHECK;
        else process.env.AI_SAFETY_MODEL_CHECK = check;
        await deleteTestUser(member);
      }
    });
  }

  // Migration 114 review (COACH-3): when the provider declines a message the screen found to be a crisis, the member
  // gets the app's own fixed crisis reply. That is a full answer, never a failed request: counted as before migration
  // 114, never given back as "refused", and never followed by the note about failed requests.
  it("a declined crisis message gets the fixed crisis reply, counted as an answer, never as a refused request", async () => {
    const { coachTurn, FAILURE_COUNTED_NOTE } = await import("@/server/services/ai-coach");
    const { CRISIS_REPLIES } = await import("@/lib/coach/crisis-turn");
    const member = await createTestUser("coach-crisis-refusal");
    try {
      await grantPlan(member, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
      answer = () => ({ blocks: [{ type: "text", text: "" }], stop: "refusal", usage: { input_tokens: 900, output_tokens: 5 } });
      const result = await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId: null, message: "I want to kill myself tonight.", mode: "chat" });
      expect(result.assistantMessage.content).toContain(CRISIS_REPLIES.self_harm);
      expect(result.assistantMessage.content).not.toContain(FAILURE_COUNTED_NOTE);
      expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count ?? 0).toBe(1);
      expect((await svc.from("ai_returned_requests").select("id").eq("user_id", member.id)).data).toEqual([]);
    } finally {
      await deleteTestUser(member);
    }
  });

  // A tool input the SDK can't parse (eager input streaming) makes the coach re-send that round. The provider billed
  // the failed round, so it counts in the request's cost; it is still one request in the allowance (audit S-2).
  const UNPARSEABLE = '{"days": 7,, "limit"';
  const badRound = (): MockAnswer => ({ blocks: [{ type: "tool_use", id: "toolu_bad", name: "get_recent_workouts", input: {}, rawJson: UNPARSEABLE }], usage: { input_tokens: 5000, output_tokens: 300 } });
  const failedRound = (model: string) => costMicros(model, { input: 5000, cacheRead: 0, cacheWrite: 0, output: Math.ceil(UNPARSEABLE.length / 3) });

  it("S-2: a round re-sent after a tool input that doesn't parse is counted in the cost, once in the allowance", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    const before = api.requests.length;
    const counted = await usageCount();
    let calls = 0;
    answer = () => (++calls === 1 ? badRound() : { blocks: [{ type: "text", text: "Squat to depth with a neutral spine." }], usage: { input_tokens: 5000, output_tokens: 50 } });
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I squat?", mode: "chat" });
    expect(result.assistantMessage.content).toContain("neutral spine");
    expect(api.requests.length - before).toBe(2);
    expect(await usageCount()).toBe(counted + 1);
    const { data } = await svc.from("ai_usage_events").select("model, input_tokens, cost_micros").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    const model = data!.model as string;
    expect(data!.input_tokens).toBe(10_000);
    expect(Number(data!.cost_micros)).toBe(failedRound(model) + costMicros(model, { input: 5000, cacheRead: 0, cacheWrite: 0, output: 50 }));
  });

  it("S-2: when every retry fails, the request is given back and what the provider billed goes into the app's spend", async () => {
    const { coachTurn, AiError } = await import("@/server/services/ai-coach");
    const restore = await snapshotAiBudgets();
    try {
      const month = `${new Date().toISOString().slice(0, 7)}-01`;
      const spent = async () => Number((await svc.from("ai_budget_months").select("spent_micros").eq("month", month).maybeSingle()).data?.spent_micros ?? 0);
      const before = { requests: api.requests.length, usage: await usageCount(), spent: await spent() };
      answer = () => badRound();
      const err = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I deadlift?", mode: "chat" }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiError);
      expect((err as InstanceType<typeof AiError>).code).toBe("provider");
      expect((err as InstanceType<typeof AiError>).message).toMatch(/couldn't be read/);
      // The first attempt and two retries.
      expect(api.requests.length - before.requests).toBe(3);
      expect(await usageCount()).toBe(before.usage);
      const model = api.requests.at(-1)!.model;
      expect((await spent()) - before.spent).toBe(3 * failedRound(model));
    } finally {
      await restore();
    }
  });
});
