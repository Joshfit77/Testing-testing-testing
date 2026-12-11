import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Migration 109 (Phase 5 limits audit, G2(b) and G2(c)): one request id, one charge. The device's id for a request is
 * claimed on the request's hold before the AI provider is called. Another attempt with the same id while the first is
 * running is refused without a charge; an earlier attempt whose server died is given back to the member before the
 * retry is answered (its cost stays in the app's spend, and the per-minute and photo limits still count it).
 *
 * The first part calls the database function as the server does; the second runs the coach against a local stand-in for
 * the AI provider (nothing reaches Anthropic).
 */
const api: MockApi = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "Rest two to three minutes between heavy sets." }] }));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("one request id, one charge (claim_ai_request)", async () => {
  const svc = serviceClient();
  const { coachTurn, AiError } = await import("@/server/services/ai-coach");
  let member: TestUser;
  let other: TestUser;
  let restoreBudgets: () => Promise<void>;

  // As the server reserves: holds still open after 180 s are closed by the next reservation at 360 s.
  const reserve = (user: TestUser, kind = "bible_study") =>
    svc.rpc("reserve_ai_usage", {
      p_user_id: user.id,
      p_kind: kind,
      p_tier: "fast",
      p_chat_limit: 150,
      p_plan_limit: 4,
      p_smart_limit: 10,
      p_per_minute: 1000,
      p_estimate_micros: 2_000,
      p_user_budget_micros: 1_400_000,
      p_global_budget_micros: 1_000_000_000,
      p_max_inflight_user: 2,
      p_max_inflight_global: 1_000,
      p_inflight_seconds: 180,
      p_fast_estimate_micros: 3_400,
      p_global_daily_budget_micros: 1_000_000_000,
      p_route_reason: "feature",
    });
  const hold = async (user: TestUser = member, kind?: string) => {
    const r = await reserve(user, kind);
    expect(r.error).toBeNull();
    return String((r.data as { usage_id: string }[])[0]!.usage_id);
  };
  const claim = (usageId: string, requestId: string, user: TestUser = member, stale = 210) =>
    svc.rpc("claim_ai_request", { p_usage_id: usageId, p_user_id: user.id, p_request_id: requestId, p_stale_seconds: stale });
  const outcomes = (r: { data: unknown }) => ((r.data as { outcome: string }[] | null) ?? []).map((x) => x.outcome).filter((o) => o !== "alert");
  const ageBy = (usageId: string, seconds: number) => svc.from("ai_usage_events").update({ created_at: new Date(Date.now() - seconds * 1000).toISOString() }).eq("id", usageId);
  const rows = async (user: TestUser = member) => (await svc.from("ai_usage_events").select("id, request_id, finalized_at, cost_micros, reserved_micros").eq("user_id", user.id)).data ?? [];
  const returned = async (user: TestUser = member) => (await svc.from("ai_returned_requests").select("kind, charge_micros").eq("user_id", user.id)).data ?? [];
  const clear = async () => {
    for (const u of [member, other]) {
      const open = (await svc.from("ai_usage_events").select("id").eq("user_id", u.id).is("finalized_at", null)).data ?? [];
      for (const o of open) await svc.rpc("release_ai_usage", { p_usage_id: o.id, p_charge_micros: 0 });
      await svc.from("ai_usage_events").delete().eq("user_id", u.id);
      await svc.from("ai_returned_requests").delete().eq("user_id", u.id);
    }
  };

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    [member, other] = await Promise.all([createTestUser("claims"), createTestUser("claims-other")]);
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
  });
  afterAll(async () => {
    await clear();
    await Promise.all([deleteTestUser(member), deleteTestUser(other)]);
    await restoreBudgets();
    await api.close();
  });

  it("claims a request id on the hold; a second attempt with the same id while the first runs is refused", async () => {
    await clear();
    const requestId = crypto.randomUUID();
    const first = await hold();
    expect(outcomes(await claim(first, requestId))).toEqual(["claimed"]);
    const second = await hold();
    expect(outcomes(await claim(second, requestId))).toEqual(["in_progress"]);
    // The first attempt's claim is untouched; the second is not written.
    const r = await rows();
    expect(r.find((x) => x.id === first)?.request_id).toBe(requestId);
    expect(r.find((x) => x.id === second)?.request_id).toBeNull();
    // Another member's request with the same id is theirs alone.
    expect(outcomes(await claim(await hold(other), requestId, other))).toEqual(["claimed"]);
  });

  it("an attempt whose server died, still open, is given back to the member before the retry is claimed", async () => {
    await clear();
    const requestId = crypto.randomUUID();
    const dead = await hold();
    expect(outcomes(await claim(dead, requestId))).toEqual(["claimed"]);
    // Older than any request can run (210 s), not yet closed by the stale cleanup (360 s).
    await ageBy(dead, 300);
    const retry = await hold();
    expect(outcomes(await claim(retry, requestId))).toEqual(["claimed"]);
    const r = await rows();
    expect(r.map((x) => x.id)).toEqual([retry]);
    expect(r[0]!.request_id).toBe(requestId);
    // Its cost (the estimate it held) stays in the app's spend and still counts toward the per-minute and photo limits.
    expect(await returned()).toEqual([{ kind: "bible_study", charge_micros: 2_000 }]);
  });

  it("an attempt whose server died and that the stale cleanup closed is given back once, never twice", async () => {
    await clear();
    const requestId = crypto.randomUUID();
    const dead = await hold();
    expect(outcomes(await claim(dead, requestId))).toEqual(["claimed"]);
    await ageBy(dead, 600);
    // This reservation's stale cleanup closes the dead hold. Since migration 114 it gives it back to the member
    // (recorded as the system's failure, its estimate kept in the app's spend) instead of charging it.
    const retry = await hold();
    expect((await rows()).find((x) => x.id === dead)).toBeUndefined();
    expect(await returned()).toEqual([{ kind: "bible_study", charge_micros: 2_000 }]);
    // The retry's claim finds nothing more to give back.
    expect(outcomes(await claim(retry, requestId))).toEqual(["claimed"]);
    expect((await rows()).map((x) => x.id)).toEqual([retry]);
    expect(await returned()).toEqual([{ kind: "bible_study", charge_micros: 2_000 }]);
  });

  it("an attempt that ended and let its claim go is never given back: the same id later is a new request", async () => {
    await clear();
    const requestId = crypto.randomUUID();
    const answered = await hold();
    expect(outcomes(await claim(answered, requestId))).toEqual(["claimed"]);
    // Answered and counted, then the claim let go (forgetRequestId), as the server does once the answer is saved.
    expect((await svc.rpc("finalize_ai_usage", { p_usage_id: answered, p_model: "claude-haiku-5-5", p_input_tokens: 100, p_output_tokens: 50, p_cost_micros: 900, p_cache_read_tokens: 0, p_cache_write_tokens: 0, p_no_cache_cost_micros: 900 })).error).toBeNull();
    await svc.from("ai_usage_events").update({ request_id: null }).eq("id", answered);
    await ageBy(answered, 600);
    const again = await hold();
    expect(outcomes(await claim(again, requestId))).toEqual(["claimed"]);
    expect((await rows()).map((x) => x.id).sort()).toEqual([answered, again].sort());
    expect(await returned()).toEqual([]);
  });

  it("a hold given back lets its claim go with it", async () => {
    await clear();
    const requestId = crypto.randomUUID();
    const failed = await hold();
    expect(outcomes(await claim(failed, requestId))).toEqual(["claimed"]);
    expect((await svc.rpc("release_ai_usage", { p_usage_id: failed, p_charge_micros: 0 })).error).toBeNull();
    expect(outcomes(await claim(await hold(), requestId))).toEqual(["claimed"]);
  });

  it("refuses a hold that is not the member's or not open, and bad arguments; members and the public can't call it", async () => {
    await clear();
    const mine = await hold();
    expect((await claim(mine, crypto.randomUUID(), other)).error?.message).toContain("no open hold");
    expect((await claim(crypto.randomUUID(), crypto.randomUUID())).error?.message).toContain("no open hold");
    expect((await claim(mine, crypto.randomUUID(), member, 30)).error?.message).toContain("invalid arguments");
    const asMember = await member.client.rpc("claim_ai_request", { p_usage_id: mine, p_user_id: member.id, p_request_id: crypto.randomUUID(), p_stale_seconds: 210 });
    expect(asMember.error).not.toBeNull();
    // Members read their own rows (the id is their own device's), never another member's, and can't write the column.
    expect(((await other.client.from("ai_usage_events").select("id").eq("id", mine)).data ?? []).length).toBe(0);
    await member.client.from("ai_usage_events").update({ request_id: crypto.randomUUID() }).eq("id", mine);
    expect((await svc.from("ai_usage_events").select("request_id").eq("id", mine).single()).data?.request_id).toBeNull();
  });

  describe("the coach", () => {
    const conversation = async () => (await svc.from("ai_conversations").insert({ user_id: member.id, title: "Earlier" }).select("id").single()).data!.id as string;
    const askedMinutesAgo = (conversationId: string, requestId: string, minutes: number) =>
      svc.from("ai_messages").insert({ conversation_id: conversationId, user_id: member.id, role: "user", content: "How long should I rest?", request_id: requestId, created_at: new Date(Date.now() - minutes * 60_000).toISOString() });

    it("a re-send after the server died mid-answer is answered and charged once (G2(c))", async () => {
      await clear();
      const requestId = crypto.randomUUID();
      const conversationId = await conversation();
      // The first attempt: its question saved and its hold claimed, then its server died (no answer, hold still open).
      await askedMinutesAgo(conversationId, requestId, 5);
      const dead = await hold(member, "chat");
      expect(outcomes(await claim(dead, requestId))).toEqual(["claimed"]);
      await ageBy(dead, 290);
      const before = api.requests.length;
      const r = await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId, message: "How long should I rest?", mode: "chat", requestId });
      expect(r.assistantMessage.content).toContain("Rest two to three minutes");
      expect(api.requests.length - before).toBe(1);
      // One request counted: the dead attempt was given back, and the answered one let its claim go.
      const r2 = await rows();
      expect(r2).toHaveLength(1);
      expect(r2[0]).toMatchObject({ request_id: null });
      expect(r2[0]!.finalized_at).not.toBeNull();
      expect(await returned()).toEqual([{ kind: "chat", charge_micros: 2_000 }]);
      // A further retry gets the saved reply, with nothing asked or counted.
      const again = await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId, message: "How long should I rest?", mode: "chat", requestId });
      expect(again.assistantMessage.id).toBe(r.assistantMessage.id);
      expect(api.requests.length - before).toBe(1);
      expect(await rows()).toHaveLength(1);
    });

    it("a re-send while the earlier attempt may still be running is told to wait, and nothing is counted", async () => {
      await clear();
      const requestId = crypto.randomUUID();
      const conversationId = await conversation();
      // The question is older than four minutes (taken as abandoned), but its hold is younger than any request can run.
      await askedMinutesAgo(conversationId, requestId, 5);
      const running = await hold(member, "chat");
      expect(outcomes(await claim(running, requestId))).toEqual(["claimed"]);
      await ageBy(running, 60);
      const before = api.requests.length;
      const attempt = coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId, message: "How long should I rest?", mode: "chat", requestId });
      await expect(attempt).rejects.toBeInstanceOf(AiError);
      await expect(attempt).rejects.toMatchObject({ code: "in_progress" });
      expect(api.requests.length - before).toBe(0);
      expect((await rows()).map((x) => x.id)).toEqual([running]);
      expect((await svc.from("ai_messages").select("id", { count: "exact", head: true }).eq("user_id", member.id).eq("request_id", requestId)).count).toBe(0);
    });

    it("an ordinary answered turn lets its claim go", async () => {
      await clear();
      const requestId = crypto.randomUUID();
      await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId: null, message: "How long should I rest between sets?", mode: "chat", requestId });
      const r = await rows();
      expect(r).toHaveLength(1);
      expect(r[0]!.request_id).toBeNull();
    });
  });
});
