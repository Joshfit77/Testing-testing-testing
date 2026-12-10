import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * One coach, no category to choose (Phase 4, section 3), against the real database and a local stand-in for the AI
 * provider (nothing reaches Anthropic). The member just types; the server decides.
 */
const PLAN = {
  name: "Upper/Lower 4-Day",
  summary: "Four days, upper and lower.",
  weeks: 6,
  session_minutes: 60,
  difficulty: "intermediate",
  progression: "Add a rep each week; add load at the top of the range; deload in week 6.",
  days: [
    { name: "Upper A", focus: "Press", exercises: [{ exercise_slug: "bench-press", sets: 3, reps: "5", seconds: null, rest_seconds: 150, rpe: 7.5, notes: null }] },
    { name: "Lower A", focus: "Squat", exercises: [{ exercise_slug: "back-squat", sets: 3, reps: "5", seconds: null, rest_seconds: 180, rpe: 7.5, notes: null }] },
  ],
};
const isPlanRequest = (body: MockRequestBody) => JSON.stringify(body.system ?? "").includes("Plan mode: create a training plan");
const api: MockApi = await startMockMessagesApi((body) =>
  isPlanRequest(body)
    ? { blocks: [{ type: "text", text: JSON.stringify({ reply: "Here is a four-day upper/lower draft.", plan: PLAN }) }] }
    : { blocks: [{ type: "text", text: "Rest two to three minutes between heavy sets." }] },
);
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("one coach: the server decides between chat and a program draft", async () => {
  const { coachTurn } = await import("@/server/services/ai-coach");
  const svc = serviceClient();
  let pro: TestUser;
  let flagBefore: { key: string; enabled: boolean; description: string | null } | null = null;
  const kinds = async () => ((await svc.from("ai_usage_events").select("kind").eq("user_id", pro.id).order("created_at")).data ?? []).map((r) => r.kind as string);

  beforeAll(async () => {
    pro = await createTestUser("coach-unified");
    await grantPlan(pro, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
    const { data } = await svc.from("feature_flags").select("key, enabled, description").eq("key", "ai_plan_generation").maybeSingle();
    flagBefore = data as typeof flagBefore;
  });
  afterAll(async () => {
    if (flagBefore) await svc.from("feature_flags").upsert(flagBefore, { onConflict: "key" });
    else await svc.from("feature_flags").delete().eq("key", "ai_plan_generation");
    await deleteTestUser(pro);
    await api.close();
  });

  it("a typed program request is drafted as a program to review; nothing is saved to the member's programs", async () => {
    const before = api.requests.length;
    const r = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Can you build me a 4 day upper lower split?", mode: "auto" });
    expect(isPlanRequest(api.requests[before]!)).toBe(true);
    expect(r.assistantMessage.proposal).toMatchObject({ name: "Upper/Lower 4-Day" });
    expect(r.assistantMessage.proposal_status).toBe("proposed");
    // The app's own checks travel with the draft: an estimated length per day and the weekly sets it counted. This
    // stand-in plan has no warm-up, substitutes or deload, so those default to empty.
    const stored = r.assistantMessage.proposal as { review?: { dayMinutes: number[]; weeklySets: Record<string, number>; checks: unknown[] }; deload: string };
    expect(stored.review?.dayMinutes).toHaveLength(2);
    expect(stored.review?.weeklySets.chest).toBeGreaterThan(0);
    expect(stored.deload).toBe("");
    expect(await kinds()).toEqual(["plan"]);
    expect((await svc.from("training_programs").select("id", { count: "exact", head: true }).eq("owner_id", pro.id).ilike("name", "Upper/Lower%")).count).toBe(0);
  });

  it("an ordinary question is answered in chat", async () => {
    const before = api.requests.length;
    const r = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How long should I rest between heavy sets?", mode: "auto" });
    expect(isPlanRequest(api.requests[before]!)).toBe(false);
    expect(r.assistantMessage.proposal).toBeNull();
    expect(r.assistantMessage.content).toContain("Rest two to three minutes");
    expect((await kinds()).at(-1)).toBe("chat");
  });

  it("when drafting is switched off, a program request is answered in chat and the coach is told why", async () => {
    await svc.from("feature_flags").upsert({ key: "ai_plan_generation", enabled: false }, { onConflict: "key" });
    const before = api.requests.length;
    const r = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Write me an 8 week glute focused program", mode: "auto" });
    const sent = api.requests[before]!;
    expect(isPlanRequest(sent)).toBe(false);
    expect(JSON.stringify(sent.system)).toContain("can't be drafted as a reviewable program right now (program drafting is switched off for now)");
    expect(r.assistantMessage.proposal).toBeNull();
    await svc.from("feature_flags").upsert({ key: "ai_plan_generation", enabled: true }, { onConflict: "key" });
  });

  it("an explicit mode from an older client is still honoured", async () => {
    const before = api.requests.length;
    await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Build me a 3 day strength plan", mode: "chat" });
    expect(isPlanRequest(api.requests[before]!)).toBe(false);
  });
});
