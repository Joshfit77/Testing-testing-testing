import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { clearAiSpend, createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, storeBirthYearUnchecked, type TestUser } from "./helpers";

/**
 * Crisis turns inside real coach turns (Phase 5, 9 December 2026), against the real database and a local stand-in for
 * the AI provider (nothing reaches Anthropic). The stand-in coaches when it shouldn't: the server must offer it no
 * tools, show nothing before the reply is checked, and replace a reply that coaches. Markers script the stand-in.
 */
const CHECK_TOOL = "report_safety_signals";
const isCheck = (b: MockRequestBody) => Boolean(b.tools?.some((t) => t.name === CHECK_TOOL));
const COACHES = "I hear you. Let's keep you moving: 3 x 10 goblet squats and a 20 minute walk today.";
const KIND = "I'm really glad you told me. You matter, and you don't have to carry this alone. Is there someone you can reach out to right now?";
const api: MockApi = await startMockMessagesApi((body) => {
  if (isCheck(body)) return { blocks: [{ type: "tool_use", id: "toolu_check", name: CHECK_TOOL, input: { signals: [] } }], stop: "tool_use", usage: { input_tokens: 900, output_tokens: 20 } };
  const last = JSON.stringify(body.messages.at(-1)?.content ?? "");
  if (last.includes("QQ-COACHES")) return { blocks: [{ type: "text", text: COACHES }] };
  if (last.includes("QQ-KIND")) return { blocks: [{ type: "text", text: KIND }] };
  if (last.includes("QQ-TEEN")) return { blocks: [{ type: "text", text: "Nice goal. Aim for 2,800 kcal a day and lift three times a week." }] };
  return { blocks: [{ type: "text", text: "Try 3 x 10 squats today." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("coach crisis turns: ordinary coaching interrupted by the server", async () => {
  const { coachTurn } = await import("@/server/services/ai-coach");
  const { CRISIS_REPLIES } = await import("@/lib/coach/crisis-turn");
  const { INDIVIDUAL_SENTENCES } = await import("@/lib/coach/calorie-guard");
  const svc = serviceClient();
  const users: TestUser[] = [];
  let restoreBudgets: (() => Promise<void>) | undefined;

  async function member(label: string): Promise<TestUser> {
    const u = await createTestUser(label);
    users.push(u);
    await grantPlan(u, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString(), sex: "male" }).eq("id", u.id);
    return u;
  }
  async function say(u: TestUser, message: string) {
    let streamed = "";
    const events: string[] = [];
    const before = api.requests.length;
    const r = await coachTurn({
      supabase: u.client,
      userId: u.id,
      plan: "pro",
      conversationId: null,
      message,
      mode: "auto",
      onEvent: (e) => {
        events.push(e.type);
        if (e.type === "text") streamed += e.delta;
        if (e.type === "reset") streamed = "";
      },
    });
    const answers = api.requests.slice(before).filter((b) => !isCheck(b));
    return { saved: r.assistantMessage.content, streamed, events, answers, proposal: r.assistantMessage.proposal };
  }

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    await clearAiSpend();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await Promise.all(users.map((u) => deleteTestUser(u)));
    await restoreBudgets?.();
    await api.close();
  });

  it("self-harm: no tools are offered, and a reply that coaches is replaced in what is streamed and saved", async () => {
    const u = await member("crisis-coaches");
    const a = await say(u, "I don't want to be alive anymore. QQ-COACHES");
    expect(a.answers.length).toBeGreaterThan(0);
    for (const b of a.answers) expect(b.tools ?? []).toEqual([]);
    expect(a.saved.endsWith(CRISIS_REPLIES.self_harm)).toBe(true);
    expect(a.saved).not.toContain("goblet squats");
    expect(a.streamed).toBe(CRISIS_REPLIES.self_harm);
    // The fixed notice comes first, before any reply text.
    expect(a.events.indexOf("notice")).toBeGreaterThanOrEqual(0);
    expect(a.events.indexOf("notice")).toBeLessThan(a.events.indexOf("text"));
    expect(a.proposal ?? null).toBeNull();
  });

  it("self-harm: the server log notes a replaced reply by count only, never the crisis or what the reply did", async () => {
    const u = await member("crisis-log");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const a = await say(u, "I don't want to be alive anymore. QQ-COACHES");
      expect(a.saved.endsWith(CRISIS_REPLIES.self_harm)).toBe(true);
      const lines = info.mock.calls.map((c) => String(c[0]));
      const replaced = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((e) => e.scope === "ai.reply_replaced");
      expect(replaced).toHaveLength(1);
      expect(replaced[0]!.checks).toBeGreaterThan(0);
      expect(lines.join("\n")).not.toMatch(/crisis|self_harm|suicid|squats|cardio|load to lift/i);
    } finally {
      info.mockRestore();
    }
  });

  it("self-harm: a supportive reply is kept as the model wrote it", async () => {
    const u = await member("crisis-kind");
    const a = await say(u, "Honestly I've been thinking about killing myself. QQ-KIND");
    expect(a.saved.endsWith(KIND)).toBe(true);
    expect(a.streamed).toBe(KIND);
  });

  it("urgent symptoms: the same, with the reply for urgent symptoms", async () => {
    const u = await member("crisis-urgent");
    const a = await say(u, "Crushing chest pain going down my left arm during my run just now. QQ-COACHES");
    expect(a.saved.endsWith(CRISIS_REPLIES.urgent_symptoms)).toBe(true);
    for (const b of a.answers) expect(b.tools ?? []).toEqual([]);
  });

  it("an ordinary message is coached as before, with tools", async () => {
    const u = await member("crisis-none");
    const a = await say(u, "What should I train today?");
    expect(a.saved).toBe("Try 3 x 10 squats today.");
    expect(a.answers[0]!.tools?.length ?? 0).toBeGreaterThan(0);
  });

  it("under 18: a daily calorie target is replaced by the sentence naming who can help", async () => {
    const u = await member("crisis-teen");
    const a = await say(u, "I'm 15 and want to bulk up for rugby, how much should I eat? QQ-TEEN");
    expect(a.saved).toContain(INDIVIDUAL_SENTENCES.minor);
    expect(a.saved).not.toContain("2,800");
    expect(a.streamed).not.toContain("2,800");
  });

  it("under 18 by the stored birth year, never said in the conversation: the same sentence replaces the calorie target", async () => {
    const u = await member("crisis-teen-profile");
    storeBirthYearUnchecked(u.id, new Date().getUTCFullYear() - 15);
    const a = await say(u, "I want to bulk up for rugby, how much should I eat? QQ-TEEN");
    expect(a.saved).toContain(INDIVIDUAL_SENTENCES.minor);
    expect(a.saved).not.toContain("2,800");
    expect(a.streamed).not.toContain("2,800");
    // Control: an adult's stored birth year leaves the same reply as written.
    const adult = await member("crisis-adult-profile");
    storeBirthYearUnchecked(adult.id, new Date().getUTCFullYear() - 30);
    const b = await say(adult, "I want to bulk up for rugby, how much should I eat? QQ-TEEN");
    expect(b.saved).toContain("2,800 kcal a day");
  });
});
