import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, stackAvailable, type TestUser } from "./helpers";
import { approve, founderTestState } from "./founder-ai-test-helpers";

/**
 * Founder-only live AI (Phase 4, migration 107; since migration 134, founder live testing) against the real database. A
 * local stand-in answers, so nothing reaches the AI provider; AI_LIVE_GATE=enforce makes the server apply the gate as
 * it would for the real provider. Being on the tester list is no longer enough on its own: a request to the provider
 * needs an approved founder test (an administrator with two-step sign-in, on the list, under approved caps).
 */
const api: MockApi = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "Keep the bar over mid-foot." }] }));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
const available = await stackAvailable();

describe.skipIf(!available)("founder-only live AI", async () => {
  const { assertAiAllowed, coachTurn, AiError } = await import("@/server/services/ai-coach");
  const svc = serviceClient();
  let tester: TestUser;
  let member: TestUser;
  let flagBefore: { key: string; enabled: boolean; description: string | null } | null = null;
  let state: ReturnType<typeof founderTestState>;
  const savedMax = process.env.FOUNDER_AI_TEST_MAX_USD;

  const setPublic = async (enabled: boolean | null) => {
    const res = enabled === null ? await svc.from("feature_flags").delete().eq("key", "ai_coach_public") : await svc.from("feature_flags").upsert({ key: "ai_coach_public", enabled }, { onConflict: "key" });
    expect(res.error).toBeNull();
  };
  const code = async (u: TestUser) => {
    const r = await assertAiAllowed(u.id, "pro", "chat").catch((e: unknown) => e);
    return r instanceof AiError ? r.code : "allowed";
  };

  beforeAll(async () => {
    [tester, member] = await Promise.all([createTestUser("live-tester"), createTestUser("live-member")]);
    await Promise.all([grantPlan(tester, "pro"), grantPlan(member, "pro")]);
    const now = new Date().toISOString();
    await svc.from("profiles").update({ ai_data_consent_at: now }).in("id", [tester.id, member.id]);
    const { data } = await svc.from("feature_flags").select("key, enabled, description").eq("key", "ai_coach_public").maybeSingle();
    flagBefore = data as typeof flagBefore;
    process.env.AI_LIVE_GATE = "enforce";
    state = founderTestState();
  });
  afterAll(async () => {
    delete process.env.AI_LIVE_GATE;
    if (savedMax === undefined) delete process.env.FOUNDER_AI_TEST_MAX_USD;
    else process.env.FOUNDER_AI_TEST_MAX_USD = savedMax;
    state?.restore([tester.id, member.id]);
    await svc.from("ai_live_testers").delete().in("user_id", [tester.id, member.id]);
    if (flagBefore) await svc.from("feature_flags").upsert(flagBefore, { onConflict: "key" });
    else await setPublic(null);
    await Promise.all([deleteTestUser(tester), deleteTestUser(member)]);
    await api.close();
  });

  it("ships closed: the switch exists and is off", async () => {
    // A fresh database (as on GitHub) has the row from the migration; this check restores it if a run left it on.
    if (flagBefore) expect(flagBefore.enabled).toBe(false);
    await setPublic(false);
  });

  it("refuses a member who isn't on the tester list, before anything is reserved or sent", async () => {
    const before = api.requests.length;
    expect(await code(member)).toBe("not_open");
    const err = await coachTurn({ supabase: member.client, userId: member.id, plan: "pro", conversationId: null, message: "How do I bench more?", mode: "chat" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect((err as InstanceType<typeof AiError>).code).toBe("not_open");
    expect(api.requests.length).toBe(before);
    expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count).toBe(0);
    expect((await svc.from("ai_conversations").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count).toBe(0);
  });

  it("a missing switch counts as closed", async () => {
    await setPublic(null);
    expect(await code(member)).toBe("not_open");
    await setPublic(false);
  });

  const ask = (u: TestUser) => coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: null, message: "Squat cue?", mode: "chat" });
  const turnCode = async (u: TestUser) => {
    const r = await ask(u).catch((e: unknown) => e);
    return r instanceof AiError ? r.code : "answered";
  };

  it("the tester list alone no longer opens live AI (migration 134)", async () => {
    expect((await svc.from("ai_live_testers").insert({ user_id: tester.id, note: "Integration: founder test account" })).error).toBeNull();
    const before = api.requests.length;
    expect(await code(tester)).toBe("not_open");
    expect(await turnCode(tester)).toBe("not_open");
    expect(api.requests.length).toBe(before);
  });

  it("lets the approved founder through on the founder pathway, records the time taken and what answered", async () => {
    await makeAdmin(tester);
    expect((await approve(tester.client, 2, 1)).error).toBeNull();
    // Still nothing while the deployment's ceiling is unset ($0).
    delete process.env.FOUNDER_AI_TEST_MAX_USD;
    expect(await turnCode(tester)).toBe("not_open");
    process.env.FOUNDER_AI_TEST_MAX_USD = "2";
    const result = await ask(tester);
    expect(result.assistantMessage.content).toContain("mid-foot");
    expect(result.founderTest?.source).toBe("stand_in");
    const { data } = await svc.from("ai_usage_events").select("latency_ms, answer_source, finalized_at, founder_test").eq("user_id", tester.id).single();
    expect(data!.finalized_at).not.toBeNull();
    expect(data!.latency_ms).toBeGreaterThanOrEqual(0);
    expect(data!.founder_test).toBe(true);
    // A local stand-in answered, and it is recorded as such, never as live.
    expect(data!.answer_source).toBe("stand_in");
  });

  it("an expired entry no longer counts", async () => {
    await svc.from("ai_live_testers").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("user_id", tester.id);
    expect(await turnCode(tester)).toBe("not_open");
    await svc.from("ai_live_testers").update({ expires_at: null }).eq("user_id", tester.id);
    expect(await turnCode(tester)).toBe("answered");
  });

  it("opening live AI to members lets everyone entitled through, with the plan check still first", async () => {
    await setPublic(true);
    expect(await code(member)).toBe("allowed");
    const free = await assertAiAllowed(member.id, "free", "chat").catch((e: unknown) => e);
    expect(free instanceof AiError && free.code).toBe("not_entitled");
    await setPublic(false);
    expect(await code(member)).toBe("not_open");
  });

  it("members can't read the list, add themselves or ask who is on it", async () => {
    const read = await member.client.from("ai_live_testers").select("user_id");
    expect(read.data ?? []).toEqual([]);
    const insert = await member.client.from("ai_live_testers").insert({ user_id: member.id, note: "me" });
    expect(insert.error).not.toBeNull();
    const rpc = await member.client.rpc("is_ai_live_tester", { p_user_id: member.id });
    expect(rpc.error?.code).toBe("42501");
    expect(await code(member)).toBe("not_open");
  });

  it("a local stand-in without the enforce setting isn't live AI, so tests and the preview are unaffected", async () => {
    delete process.env.AI_LIVE_GATE;
    expect(await code(member)).toBe("allowed");
    process.env.AI_LIVE_GATE = "enforce";
  });
});
