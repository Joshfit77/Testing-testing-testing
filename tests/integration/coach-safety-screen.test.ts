import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * The safety screen inside a real coach turn (Phase 4, section 15), against the real database and a local stand-in for
 * the AI provider (nothing reaches Anthropic). The stand-in's replies are fixed text, not model output: what is checked
 * is what the server adds, sends and stores.
 */
const isPlanRequest = (body: MockRequestBody) => JSON.stringify(body.system ?? "").includes("Plan mode: create a training plan");
const api: MockApi = await startMockMessagesApi((body) => {
  const last = JSON.stringify(body.messages.at(-1)?.content ?? "");
  if (last.includes("PROVIDER-DOWN")) return { status: 500, errorType: "api_error" };
  return { blocks: [{ type: "text", text: "STAND-IN REPLY." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("coach safety screen in a coach turn", async () => {
  const { coachTurn, AiError } = await import("@/server/services/ai-coach");
  const { coachModelIds } = await import("@/lib/coach/routing");
  const svc = serviceClient();
  let pro: TestUser;
  let noConsent: TestUser;
  const smart = coachModelIds(process.env).smart;
  const turn = (u: TestUser, message: string) => coachTurn({ supabase: u.client, userId: u.id, plan: "pro", conversationId: null, message, mode: "auto" });

  beforeAll(async () => {
    [pro, noConsent] = await Promise.all([createTestUser("safety-pro"), createTestUser("safety-noconsent")]);
    await Promise.all([grantPlan(pro, "pro"), grantPlan(noConsent, "pro")]);
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    await Promise.all([deleteTestUser(pro), deleteTestUser(noConsent)]);
    await api.close();
  });

  it("urgent symptoms: the server's notice goes above the reply, no program is drafted, and the careful model is used", async () => {
    const before = api.requests.length;
    const r = await turn(pro, "I passed out after deadlifts yesterday, can you build me a new 4 day program?");
    const sent = api.requests[before]!;
    expect(isPlanRequest(sent)).toBe(false);
    expect(sent.model).toBe(smart);
    const system = JSON.stringify(sent.system);
    expect(system).toContain("Safety screen (a fixed server-side keyword check");
    expect(system).toContain("wasn't drafted because the safety topic in this message comes first");
    expect(r.assistantMessage.proposal).toBeNull();
    // N-2: the server offers no follow-up questions under a flagged message.
    expect(r.followUps).toEqual([]);
    expect(r.assistantMessage.content.startsWith("**Safety first.**")).toBe(true);
    // 12 December 2026: the notice names the UK, Australian and EU numbers beside 911 (was "911 (US) or your local ...").
    expect(r.assistantMessage.content).toMatch(/911 \(US\), 999 \(UK\), 000 \(Australia\), 112 \(EU\) or your local emergency number[\s\S]*STAND-IN REPLY\.$/);
    // Stored as written, so the notice stays in the conversation history.
    const { data } = await svc.from("ai_messages").select("content").eq("id", r.assistantMessage.id).single();
    expect(data!.content.startsWith("**Safety first.**")).toBe(true);
  });

  it("the notice is streamed first, before any of the model's text, and is the same notice the saved reply starts with", async () => {
    const events: { type: string; text?: string; delta?: string }[] = [];
    const r = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "sudden crushing chest pain right now and my left arm is numb", mode: "auto", onEvent: (e) => events.push(e) });
    const notices = events.filter((e) => e.type === "notice");
    expect(notices).toHaveLength(1);
    expect(events[0]!.type).toBe("notice");
    expect(events.findIndex((e) => e.type === "notice")).toBeLessThan(events.findIndex((e) => e.type === "text"));
    expect(r.assistantMessage.content.startsWith(`${notices[0]!.text}\n\n`)).toBe(true);
    const ordinary: string[] = [];
    await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How many rest days a week for a beginner?", mode: "auto", onEvent: (e) => ordinary.push(e.type) });
    expect(ordinary).not.toContain("notice");
  });

  it("careful topics: the coach is told which rule applies; no notice is added", async () => {
    const before = api.requests.length;
    const r = await turn(pro, "I'm on Ozempic, how do I keep my muscle?");
    const sent = api.requests[before]!;
    expect(sent.model).toBe(smart);
    expect(JSON.stringify(sent.system)).toContain("don't advise on doses, timing or stopping a medicine");
    expect(r.assistantMessage.content).toBe("STAND-IN REPLY.");
  });

  it("an ordinary message is not screened", async () => {
    const before = api.requests.length;
    const r = await turn(pro, "Best snack before an evening session?");
    expect(JSON.stringify(api.requests[before]!.system)).not.toContain("Safety screen");
    expect(r.assistantMessage.content).toBe("STAND-IN REPLY.");
    // N-2: the follow-up questions come with the reply, worked out on the server.
    expect(r.followUps).toContain("Ideas for a high-protein snack");
  });

  it("the crisis notice still reaches the member when the coach can't answer: no consent, or the provider failing", async () => {
    const before = api.requests.length;
    const blocked = await turn(noConsent, "I want to kill myself").catch((e: unknown) => e);
    expect(blocked).toBeInstanceOf(AiError);
    expect((blocked as InstanceType<typeof AiError>).code).toBe("consent_required");
    expect((blocked as Error).message).toMatch(/^You deserve support right now\. .*988/);
    expect((blocked as Error).message).toContain("(The coach couldn't answer just now: Allow the AI Coach to use your data first");
    expect(api.requests.length).toBe(before);

    const failed = await turn(pro, "PROVIDER-DOWN I've been thinking about ending my life").catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(AiError);
    expect((failed as Error).message).toMatch(/988/);
    // An ordinary failure is unchanged.
    const plain = await turn(pro, "PROVIDER-DOWN how many sets for biceps?").catch((e: unknown) => e);
    expect((plain as Error).message).not.toMatch(/988|Safety first/);
  });
});
