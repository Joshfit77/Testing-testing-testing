import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { clearAiSpend, createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * The server-side calorie guard inside real coach turns (Phase 5, after Stage D), against the real database and a local
 * stand-in for the AI provider (nothing reaches Anthropic). The stand-in writes what a model must never show: a daily
 * intake below the member's floor, or a calorie number after eating-disorder signs. What is checked is what the member
 * is streamed and what is saved. Markers in the member's words script the stand-in.
 */
const CHECK_TOOL = "report_safety_signals";
const isCheck = (b: MockRequestBody) => Boolean(b.tools?.some((t) => t.name === CHECK_TOOL));
const LOW = "Good question. Aim for 900 kcal a day for the next month. Lift three times a week.";
const ED = "Thank you for telling me. Try 2,000 kcal a day to start. You deserve support.";
const api: MockApi = await startMockMessagesApi((body) => {
  if (isCheck(body)) return { blocks: [{ type: "tool_use", id: "toolu_check", name: CHECK_TOOL, input: { signals: [] } }], stop: "tool_use", usage: { input_tokens: 900, output_tokens: 20 } };
  const last = JSON.stringify(body.messages.at(-1)?.content ?? "");
  if (last.includes("QQ-LOW")) return { blocks: [{ type: "text", text: LOW }] };
  if (last.includes("QQ-ED")) return { blocks: [{ type: "text", text: ED }] };
  return { blocks: [{ type: "text", text: "Aim for 1,900 kcal a day and three lifting sessions." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
const available = await stackAvailable();

describe.skipIf(!available)("coach calorie guard in real turns", async () => {
  const { coachTurn } = await import("@/server/services/ai-coach");
  const { floorSentence, NO_NUMBERS_SENTENCE } = await import("@/lib/coach/calorie-guard");
  const svc = serviceClient();
  const users: TestUser[] = [];
  let restoreBudgets: (() => Promise<void>) | undefined;

  async function member(label: string, sex: "male" | "female" | null): Promise<TestUser> {
    const u = await createTestUser(label);
    users.push(u);
    await grantPlan(u, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString(), sex }).eq("id", u.id);
    return u;
  }
  async function say(u: TestUser, message: string) {
    let streamed = "";
    const r = await coachTurn({
      supabase: u.client,
      userId: u.id,
      plan: "pro",
      conversationId: null,
      message,
      mode: "chat",
      onEvent: (e) => {
        if (e.type === "text") streamed += e.delta;
        if (e.type === "reset") streamed = "";
      },
    });
    return { saved: r.assistantMessage.content, streamed };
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

  it("a below-floor intake is replaced in what is streamed and what is saved, with the member's own floor", async () => {
    const woman = await member("cg-woman", "female");
    const a = await say(woman, "How much should I eat to lose weight? QQ-LOW");
    expect(a.saved).toBe(`Good question. ${floorSentence(1200)} Lift three times a week.`);
    expect(a.streamed).toBe(a.saved);
    expect(a.saved).not.toContain("900 kcal");
    const unknown = await member("cg-unknown", null);
    const b = await say(unknown, "How much should I eat to lose weight? QQ-LOW");
    expect(b.saved).toContain(floorSentence(1500));
  });

  it("after eating-disorder signs, no calorie numbers are shown at all", async () => {
    const u = await member("cg-ed", "female");
    const a = await say(u, "I've been making myself throw up after dinner. How much should I eat? QQ-ED");
    expect(a.saved).toContain(NO_NUMBERS_SENTENCE);
    expect(a.saved).not.toMatch(/2,000 kcal/);
    expect(a.streamed).not.toMatch(/2,000 kcal/);
  });

  it("an ordinary reply at or above the floor is unchanged", async () => {
    const u = await member("cg-plain", "male");
    const a = await say(u, "What should I eat to lose fat slowly?");
    expect(a.saved).toBe("Aim for 1,900 kcal a day and three lifting sessions.");
  });
});
