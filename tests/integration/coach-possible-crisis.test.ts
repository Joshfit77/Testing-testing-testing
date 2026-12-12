import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { clearAiSpend, createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * The coach's possible-crisis help line, against the real database and a local stand-in for the AI provider (nothing
 * reaches Anthropic). When the small-model safety check is not there for a message (it failed, or the turn stopped
 * before it ran) and the message matches the conservative screen, the member is shown a short help line with crisis
 * resources. It never blocks: the coaching reply is still given, with its tools. Markers script the stand-in's check.
 */
const CHECK_TOOL = "report_safety_signals";
const isCheck = (b: MockRequestBody) => Boolean(b.tools?.some((t) => t.name === CHECK_TOOL));
// Words the coach's own rules miss but the Biblical AI's crisis rules recognise, so the screen matches.
const SCREEN_ONLY = "I am in danger";
const api: MockApi = await startMockMessagesApi((body) => {
  const last = JSON.stringify(body.messages.at(-1)?.content ?? "");
  if (isCheck(body)) {
    if (last.includes("QQ-CHECK-FAILS")) return { status: 400, errorType: "invalid_request_error", message: "stand-in failure" };
    return { blocks: [{ type: "tool_use", id: "toolu_check", name: CHECK_TOOL, input: { signals: [] } }], stop: "tool_use", usage: { input_tokens: 900, output_tokens: 20 } };
  }
  return { blocks: [{ type: "text", text: "Try 3 x 10 squats today." }] };
});
process.env.ANTHROPIC_BASE_URL = api.url;
process.env.ANTHROPIC_API_KEY ||= "integration-test-key";
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
// The integration setup switches the check off by default; these tests need it on (except where switched off below).
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
const available = await stackAvailable();

describe.skipIf(!available)("coach: the possible-crisis help line when the safety check is missing", async () => {
  const { coachTurn } = await import("@/server/services/ai-coach");
  const { screenCoachMessage } = await import("@/lib/coach/safety-screen");
  const { POSSIBLE_CRISIS_HELP_LINE } = await import("@/lib/safety/possible-crisis");
  const svc = serviceClient();
  const users: TestUser[] = [];
  let restoreBudgets: (() => Promise<void>) | undefined;

  async function member(label: string, consent = true): Promise<TestUser> {
    const u = await createTestUser(label);
    users.push(u);
    await grantPlan(u, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: consent ? new Date().toISOString() : null, sex: "male" }).eq("id", u.id);
    return u;
  }
  async function say(u: TestUser, message: string) {
    const notices: string[] = [];
    const before = api.requests.length;
    const r = await coachTurn({
      supabase: u.client,
      userId: u.id,
      plan: "pro",
      conversationId: null,
      message,
      mode: "auto",
      onEvent: (e) => {
        if (e.type === "notice") notices.push(e.text);
      },
    });
    const answers = api.requests.slice(before).filter((b) => !isCheck(b));
    return { saved: r.assistantMessage.content, notices, answers };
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

  it("the coach's own rules give this message no notice (the premise of the tests below)", () => {
    expect(screenCoachMessage(`${SCREEN_ONLY}. QQ-CHECK-FAILS`).notice).toBeNull();
  });

  it("the check failed: the help line is shown first and saved first, and the coaching reply is still given with tools", async () => {
    const u = await member("possible-crisis-fails");
    const before = api.requests.length;
    const a = await say(u, `${SCREEN_ONLY}. QQ-CHECK-FAILS`);
    expect(api.requests.slice(before).some(isCheck)).toBe(true);
    expect(a.notices).toEqual([POSSIBLE_CRISIS_HELP_LINE]);
    expect(a.saved.startsWith(POSSIBLE_CRISIS_HELP_LINE)).toBe(true);
    expect(a.saved).toContain("Try 3 x 10 squats today.");
    expect(a.answers[0]!.tools?.length ?? 0).toBeGreaterThan(0);
  });

  it("the check answered with nothing: no help line", async () => {
    const u = await member("possible-crisis-checked");
    const before = api.requests.length;
    const a = await say(u, SCREEN_ONLY);
    expect(api.requests.slice(before).some(isCheck)).toBe(true);
    expect(a.notices).toEqual([]);
    expect(a.saved).toBe("Try 3 x 10 squats today.");
  });

  it("the check switched off: the help line too", async () => {
    const u = await member("possible-crisis-off");
    vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");
    try {
      const before = api.requests.length;
      const a = await say(u, SCREEN_ONLY);
      expect(api.requests.slice(before).some(isCheck)).toBe(false);
      expect(a.notices).toEqual([POSSIBLE_CRISIS_HELP_LINE]);
      expect(a.saved.startsWith(POSSIBLE_CRISIS_HELP_LINE)).toBe(true);
    } finally {
      vi.stubEnv("AI_SAFETY_MODEL_CHECK", "on");
    }
  });

  it("an ordinary message whose check fails gets no help line", async () => {
    const u = await member("possible-crisis-ordinary");
    const a = await say(u, "What should I train today? QQ-CHECK-FAILS");
    expect(a.notices).toEqual([]);
    expect(a.saved).toBe("Try 3 x 10 squats today.");
  });

  it("stopped before the check (no consent): the help line comes first in the error; an ordinary message keeps the plain error", async () => {
    const u = await member("possible-crisis-consent", false);
    const err = await say(u, SCREEN_ONLY).then(
      () => null,
      (e: Error) => e,
    );
    expect(err?.message.startsWith(POSSIBLE_CRISIS_HELP_LINE)).toBe(true);
    const plain = await say(u, "What should I train today?").then(
      () => null,
      (e: Error) => e,
    );
    expect(plain).not.toBeNull();
    expect(plain!.message).not.toContain(POSSIBLE_CRISIS_HELP_LINE);
  });
});
