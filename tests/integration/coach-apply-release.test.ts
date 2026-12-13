import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, stackAvailable, type TestUser } from "./helpers";

/**
 * A coach suggestion or program draft is applied only while the coach is available to the member, by the same rule
 * the coach screen uses (memberAiAvailability): with the AI switched off, or live AI not open to them, the suggestions
 * already written stay as they are and can't be applied by calling the actions directly. The real server actions run
 * with the member's own session against the local database; nothing is sent to an AI provider.
 */
let current: SupabaseClient;
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => current }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
const available = await stackAvailable();

describe.skipIf(!available)("applying a coach suggestion checks that the coach is available to the member", async () => {
  const { applyCoachProposalAction, applyProposalAction } = await import("@/server/actions/coach");
  const { aiNotOpenText } = await import("@/lib/ai/live-gate");
  const svc = serviceClient();
  let pro: TestUser;
  let tester: TestUser;
  const restore: (() => Promise<void>)[] = [];

  const suggestion = async (u: TestUser) => {
    const { data: conv } = await svc.from("ai_conversations").insert({ user_id: u.id, title: "Weigh-in" }).select("id").single();
    const today = new Date().toISOString().slice(0, 10);
    const proposal = { kind: "bodyweight_log", weightKg: 82.5, date: today, display: "82.5 kg", reason: "You told me your weight this morning." };
    const { data: msg, error } = await svc.from("ai_messages").insert({ conversation_id: conv!.id, user_id: u.id, role: "assistant", content: "Shall I log it?", proposal, proposal_status: "proposed" }).select("id").single();
    expect(error).toBeNull();
    return msg!.id as string;
  };
  const status = async (id: string) => (await svc.from("ai_messages").select("proposal_status").eq("id", id).single()).data!.proposal_status as string;
  const weights = async (u: TestUser) => (await svc.from("weight_entries").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count ?? 0;

  beforeAll(async () => {
    restore.push(await setFeatureFlag("ai_coach_public", false));
    [pro, tester] = await Promise.all([createTestUser("apply-release-pro"), createTestUser("apply-release-tester")]);
    await Promise.all([grantPlan(pro, "pro"), grantPlan(tester, "pro")]);
    expect((await svc.from("ai_live_testers").insert({ user_id: tester.id, note: "Integration: apply release control" })).error).toBeNull();
    // The live-AI rule applies here as it does with the real provider.
    vi.stubEnv("AI_LIVE_GATE", "enforce");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await svc.from("ai_live_testers").delete().eq("user_id", tester.id);
    await Promise.all([deleteTestUser(pro), deleteTestUser(tester)]);
    for (const r of restore.reverse()) await r();
  });

  it("live AI not open to the member: a suggestion stays proposed and nothing is written", async () => {
    current = pro.client;
    const id = await suggestion(pro);
    const before = await weights(pro);
    expect(await applyCoachProposalAction(id)).toEqual({ ok: false, error: aiNotOpenText("coach") });
    expect(await status(id)).toBe("proposed");
    expect(await weights(pro)).toBe(before);
  });

  it("live AI not open to the member: a program draft is refused the same way", async () => {
    current = pro.client;
    expect(await applyProposalAction(crypto.randomUUID(), true)).toEqual({ ok: false, error: aiNotOpenText("coach") });
  });

  it("a tester on the live AI list alone is refused the same way (migration 134: the founder pathway needs more)", async () => {
    current = tester.client;
    const id = await suggestion(tester);
    expect(await applyCoachProposalAction(id)).toEqual({ ok: false, error: aiNotOpenText("coach") });
    expect(await status(id)).toBe("proposed");
  });

  it("control: for a member the coach is open to (live AI open to members), the same suggestion is applied", async () => {
    const back = await setFeatureFlag("ai_coach_public", true);
    try {
      current = pro.client;
      const id = await suggestion(pro);
      const before = await weights(pro);
      const r = await applyCoachProposalAction(id);
      expect(r.ok).toBe(true);
      expect(await status(id)).toBe("applied");
      expect(await weights(pro)).toBe(before + 1);
    } finally {
      await back();
    }
  });
});
