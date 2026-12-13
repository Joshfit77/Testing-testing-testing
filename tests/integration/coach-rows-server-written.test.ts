import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi } from "../../scripts/ai-eval/mock-api";
import { clearAiSpend, createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Coach conversations and messages are written only by the server, inside a coach turn that has passed the plan,
 * release, consent and allowance checks. A member's own session can read, rename, switch memory off, dismiss a
 * proposal and delete, but can't add conversations or messages directly, whatever their plan. The real coach turn still
 * saves the conversation, the member's question and the reply (a local stand-in answers; nothing reaches Anthropic).
 */
const api: MockApi = await startMockMessagesApi(() => ({ blocks: [{ type: "text", text: "STAND-IN REPLY." }] }));
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("coach conversations and messages are written only by the server", async () => {
  const { coachTurn } = await import("@/server/services/ai-coach");
  const svc = serviceClient();
  const users: TestUser[] = [];
  let free: TestUser;
  let pro: TestUser;
  let restoreBudgets: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    await clearAiSpend();
    free = await createTestUser("coach-rows-free");
    pro = await createTestUser("coach-rows-pro");
    users.push(free, pro);
    await grantPlan(pro, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await Promise.all(users.map((u) => deleteTestUser(u)));
    await restoreBudgets?.();
    await api.close();
  });

  const count = async (table: "ai_conversations" | "ai_messages", userId: string) =>
    (await svc.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId)).count ?? 0;

  it.each([
    ["a Free member", () => free],
    ["a Pro member", () => pro],
  ])("%s can't add a conversation or a message of their own directly", async (_label, who) => {
    const u = who();
    const conversation = await u.client.from("ai_conversations").insert({ user_id: u.id, title: "Direct" }).select("id");
    expect(conversation.error).not.toBeNull();
    // A conversation the server made for them: still no direct question into it, and no bulk rows.
    const { data: own } = await svc.from("ai_conversations").insert({ user_id: u.id, title: "Server made" }).select("id").single();
    const one = await u.client.from("ai_messages").insert({ conversation_id: own!.id, user_id: u.id, role: "user", content: "Hi" });
    expect(one.error).not.toBeNull();
    const many = await u.client.from("ai_messages").insert(Array.from({ length: 50 }, () => ({ conversation_id: own!.id, user_id: u.id, role: "user", content: "x" })));
    expect(many.error).not.toBeNull();
    expect(await count("ai_conversations", u.id)).toBe(1);
    expect(await count("ai_messages", u.id)).toBe(0);
    await svc.from("ai_conversations").delete().eq("id", own!.id);
  });

  it("a coach turn still saves the conversation, the question and the reply, and continues the conversation", async () => {
    const first = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How should I progress my bench?", mode: "chat" });
    expect(first.assistantMessage.content).toContain("STAND-IN REPLY.");
    const next = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: first.conversationId, message: "And my squat?", mode: "chat" });
    expect(next.conversationId).toBe(first.conversationId);
    // The member reads their own rows with their own session, as the coach screen does.
    const { data: rows, error } = await pro.client.from("ai_messages").select("role, content, user_id").eq("conversation_id", first.conversationId).order("created_at");
    expect(error).toBeNull();
    expect(rows!.map((r) => r.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(rows!.every((r) => r.user_id === pro.id)).toBe(true);
    expect(rows![0]!.content).toBe("How should I progress my bench?");
    // What members can still do themselves: rename, switch memory off and delete their conversation.
    expect((await pro.client.from("ai_conversations").update({ title: "Bench", memory_off: true }).eq("id", first.conversationId).select("id")).data).toHaveLength(1);
    expect((await pro.client.from("ai_conversations").delete({ count: "exact" }).eq("id", first.conversationId)).count).toBe(1);
  });

  it("another member's conversation id is still refused, and nothing is written to it", async () => {
    const { data: theirs } = await svc.from("ai_conversations").insert({ user_id: free.id, title: "Not yours" }).select("id").single();
    await expect(coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: theirs!.id as string, message: "Hello", mode: "chat" })).rejects.toMatchObject({ code: "not_found" });
    expect((await svc.from("ai_messages").select("id").eq("conversation_id", theirs!.id)).data).toEqual([]);
    await svc.from("ai_conversations").delete().eq("id", theirs!.id);
  });
});
