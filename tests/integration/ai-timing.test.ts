import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi } from "../../scripts/ai-eval/mock-api";
import type { TurnTimings } from "@/server/services/ai-timing";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Where a coach turn's time goes (performance plan, rank 2), against a local stand-in for the Messages API: nothing
 * reaches Anthropic. The timings start when the server begins handling the message, so the database work before the
 * first model request is included, and each round, tool call and token count is recorded.
 */
let answer: (n: number) => MockAnswer = () => ({ blocks: [{ type: "text", text: "ok" }] });
let calls = 0;
const api: MockApi = await startMockMessagesApi(() => answer(++calls));
process.env.ANTHROPIC_BASE_URL = api.url;
const available = await stackAvailable();

describe.skipIf(!available)("coach turn timings", () => {
  let pro: TestUser;
  let restoreBudgets: () => Promise<void>;
  const svc = serviceClient();

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    pro = await createTestUser("coach-timing");
    await grantPlan(pro, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", pro.id);
  });
  afterAll(async () => {
    await deleteTestUser(pro);
    await api.close();
    await restoreBudgets();
  });

  it("records the preflight steps, each model round with its tokens, and the tool call between them, in order", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    calls = 0;
    answer = (n) =>
      n === 1
        ? { blocks: [{ type: "tool_use", id: "toolu_1", name: "get_recent_workouts", input: { days: 7 } }], usage: { input_tokens: 4000, output_tokens: 60 } }
        : { blocks: [{ type: "text", text: "Your week looks steady: keep the squat at 3 × 5." }], usage: { input_tokens: 4300, output_tokens: 40 } };
    const got: TurnTimings[] = [];
    const result = await coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "How did my training go this week?", mode: "chat", onTiming: (t) => got.push(t) });
    expect(result.assistantMessage.content).toContain("3 × 5");
    expect(got).toHaveLength(1);
    const t = got[0]!;
    expect(t.marks.map((m) => m.name)).toEqual(["history", "allowance", "consent", "message_saved", "context", "reserved", "ready", "saved"]);
    for (let i = 1; i < t.marks.length; i++) expect(t.marks[i]!.ms).toBeGreaterThanOrEqual(t.marks[i - 1]!.ms);
    const at = Object.fromEntries(t.marks.map((m) => [m.name, m.ms]));
    expect(t.requests.map((r) => r.kind)).toEqual(["chat", "chat"]);
    const [first, second] = t.requests;
    expect(first!.sentMs).toBeGreaterThanOrEqual(at.ready!);
    expect(first!.firstTextMs).toBeNull();
    expect(first!.tokens).toMatchObject({ input: 4000, output: 60 });
    expect(second!.sentMs).toBeGreaterThanOrEqual(first!.doneMs!);
    expect(second!.firstTextMs).not.toBeNull();
    expect(second!.tokens).toMatchObject({ input: 4300, output: 40 });
    expect(t.tools).toHaveLength(1);
    expect(t.tools[0]!.name).toBe("get_recent_workouts");
    expect(t.totalMs).toBeGreaterThanOrEqual(at.saved!);
    // Names, times and counts only: none of the member's or the coach's words.
    expect(JSON.stringify(t)).not.toMatch(/training|squat|steady/);
  });

  it("reports nothing for a turn that fails (no half-finished timings reach the harness)", async () => {
    const { coachTurn } = await import("@/server/services/ai-coach");
    answer = () => ({ status: 529, errorType: "overloaded_error", message: "Overloaded" });
    const got: TurnTimings[] = [];
    await expect(coachTurn({ supabase: pro.client, userId: pro.id, plan: "pro", conversationId: null, message: "Plan me a 3-day split.", mode: "plan", onTiming: (t) => got.push(t) })).rejects.toThrow(/busy/i);
    expect(got).toEqual([]);
  });
});
