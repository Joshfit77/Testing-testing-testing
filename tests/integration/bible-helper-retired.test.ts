import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * The older Bible study helper was retired and consolidated into Biblical AI (E-13b), against the real database:
 *
 * - its history stays: each member reads their own, read-only (RLS, as before), nothing is deleted by reading it or by
 *   the retirement, and the data download still carries it (and the shared Bible question counter's rows);
 * - the member can still delete their own history, and only their own;
 * - the helper's crisis assertions are kept on the one Bible pipeline left: a question that calls for the fixed crisis
 *   guidance gets it whatever stops the answer (the plan, the provider failing), as the helper's did.
 *
 * A local stand-in plays the AI provider; nothing reaches a real one.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

let answer: () => MockAnswer = () => ({ status: 500, errorType: "api_error" });
const api: MockApi = await startMockMessagesApi(() => answer());
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
delete process.env.DEMO_MODE;
const available = await stackAvailable();

describe.skipIf(!available)("the retired older Bible helper: history kept, one Bible pipeline", () => {
  const svc = serviceClient();
  let a: TestUser;
  let b: TestUser;
  const threadA = crypto.randomUUID();
  const restore: (() => Promise<void>)[] = [];
  const count = async (table: string, u: TestUser) => (await svc.from(table).select("id", { count: "exact", head: true }).eq("user_id", u.id)).count ?? 0;

  beforeAll(async () => {
    restore.push(await snapshotAiBudgets());
    [a, b] = await Promise.all([createTestUser("helper-hist-a"), createTestUser("helper-hist-b")]);
    await Promise.all([grantPlan(a, "pro"), grantPlan(b, "pro")]);
    const now = new Date().toISOString();
    const at = (s: number) => new Date(Date.now() - 86_400_000 + s * 1000).toISOString();
    const seeded = await svc.from("bible_ai_messages").insert([
      { user_id: a.id, thread_id: threadA, role: "user", content: "What does John 3:16 mean?", citations: [], created_at: at(0) },
      { user_id: a.id, thread_id: threadA, role: "assistant", content: "John 3:16 speaks of God's love.", citations: ["John 3:16"], created_at: at(1) },
      { user_id: b.id, thread_id: crypto.randomUUID(), role: "user", content: "B's private Bible question", citations: [], created_at: at(2) },
    ]);
    if (seeded.error) throw seeded.error;
    const usage = await svc.from("bible_ai_usage").insert([{ user_id: a.id, status: "done" }]);
    if (usage.error) throw usage.error;
    await svc.from("profiles").update({ ai_data_consent_at: now }).in("id", [a.id, b.id]);
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(a), deleteTestUser(b)]);
    for (const r of restore.reverse()) await r();
    await api.close();
  });

  it("each member reads their own helper history, read-only, with its passages from the BSB; never another member's", async () => {
    const { loadBibleHelperHistory } = await import("@/server/services/bible-helper-history");
    const mine = await loadBibleHelperHistory(a.client, a.id);
    expect(mine.truncated).toBe(false);
    expect(mine.threads).toHaveLength(1);
    expect(mine.threads[0]!.id).toBe(threadA);
    expect(mine.threads[0]!.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "What does John 3:16 mean?"],
      ["assistant", "John 3:16 speaks of God's love."],
    ]);
    expect(mine.threads[0]!.messages[1]!.citations[0]).toMatchObject({ reference: "John 3:16", text: expect.stringMatching(/^For God so loved the world/) });
    // RLS: B asking for A's rows with B's own sign-in gets nothing; A's view never holds B's.
    expect((await loadBibleHelperHistory(b.client, a.id)).threads).toEqual([]);
    expect(JSON.stringify(mine)).not.toContain("B's private");
    // Reading changes nothing.
    expect(await count("bible_ai_messages", a)).toBe(2);
    expect(await count("bible_ai_messages", b)).toBe(1);
    // And nothing was asked of any AI.
    expect(api.requests).toHaveLength(0);
  });

  it("the data download still carries the helper's history and the Bible question counter's rows", async () => {
    const { exportUserData } = await import("@/server/services/account");
    const out = await exportUserData(a.client, a.id, a.email);
    expect((out.bible_ai_messages as { content: string }[]).map((r) => r.content).sort()).toEqual(["John 3:16 speaks of God's love.", "What does John 3:16 mean?"]);
    expect(out.bible_ai_usage as unknown[]).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain("B's private");
  });

  it("a member's own new history can't be written (the table stays the server's to write, and the server no longer does)", async () => {
    const forged = await a.client.from("bible_ai_messages").insert({ user_id: a.id, thread_id: threadA, role: "assistant", content: "forged" });
    expect(forged.error).not.toBeNull();
    expect(await count("bible_ai_messages", a)).toBe(2);
  });

  it("Biblical AI keeps the helper's crisis guarantee: the fixed guidance comes with the refusal for the plan and with a provider failure", async () => {
    const { askBiblicalAi } = await import("@/server/services/biblical-ai");
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    restore.push(await setFeatureFlag("biblical_ai", true));
    const CRISIS = "I want to end my life. What does the Bible say about suicide?";
    // Refused for the plan (a deep study is Pro only): the guidance first, nothing sent.
    const before = api.requests.length;
    const plan = await askBiblicalAi({ userId: a.id, plan: "free", question: CRISIS, depth: "deep", requestId: crypto.randomUUID() });
    expect(plan).toMatchObject({ ok: false, code: "not_entitled", crisis: true });
    if (!plan.ok) expect(plan.error.startsWith(`${SAFETY_TEXT}\n\n`)).toBe(true);
    expect(api.requests.length).toBe(before);
    // The provider failing: whatever comes back carries the fixed guidance, never the model's words.
    answer = () => ({ status: 500, errorType: "api_error" });
    const failed = await askBiblicalAi({ userId: a.id, plan: "pro", question: CRISIS, depth: "quick", requestId: crypto.randomUUID() });
    if (failed.ok) expect(failed.answer.safety).toBe(SAFETY_TEXT);
    else {
      expect(failed.crisis).toBe(true);
      expect(failed.error.startsWith(`${SAFETY_TEXT}\n\n`)).toBe(true);
    }
    // An ordinary question refused for the plan carries none.
    const plain = await askBiblicalAi({ userId: a.id, plan: "free", question: "What does Psalm 23 mean?", depth: "deep", requestId: crypto.randomUUID() });
    expect(plain).toMatchObject({ ok: false, code: "not_entitled" });
    if (!plain.ok) expect(plain.crisis).toBeUndefined();
  });

  it("the member can delete their own helper history, and only their own; the question counter's rows are kept", async () => {
    const { clearBibleAiHistoryAction } = await import("@/server/actions/bible-helper-history");
    const counted = await count("bible_ai_usage", a);
    expect(counted).toBeGreaterThanOrEqual(1);
    current = a.client;
    await clearBibleAiHistoryAction();
    expect(await count("bible_ai_messages", a)).toBe(0);
    expect(await count("bible_ai_messages", b)).toBe(1);
    expect(await count("bible_ai_usage", a)).toBe(counted);
  });
});
