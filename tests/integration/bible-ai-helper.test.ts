import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, stackAvailable, type TestUser } from "./helpers";

/**
 * The Bible study helper's whole server path against the real database, with a local stand-in for the AI API:
 * quota reserved, passages retrieved, answer checked, history saved (both turns), usage metered, limits enforced.
 */
const available = await stackAvailable();
const svc = serviceClient();
let mock: Server;
const requests: { system: string; messages: { role: string; content: string }[] }[] = [];
/** The stand-in's next stop reason (a refusal, for the counted-failure test); then back to a full answer. */
let nextStop: string | null = null;
/** What the stand-in bills for the small safety check (only sent while the check is switched on). */
const CHECK_USAGE = { input_tokens: 600, output_tokens: 30 };

describe.skipIf(!available)("Bible study helper (server path)", () => {
  let user: TestUser;
  let askBible: typeof import("@/server/services/bible-ai").askBible;
  beforeAll(async () => {
    mock = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body);
        requests.push(parsed);
        res.setHeader("content-type", "application/json");
        // The small safety check (the only request with a tool): a finding with nothing in it.
        if (parsed.tools?.length) {
          res.end(JSON.stringify({ id: "msg_check", type: "message", role: "assistant", model: parsed.model, content: [{ type: "tool_use", id: "toolu_check", name: parsed.tools[0].name, input: { categories: [] } }], stop_reason: "tool_use", stop_sequence: null, usage: CHECK_USAGE }));
          return;
        }
        const stop = nextStop ?? "end_turn";
        res.end(
          JSON.stringify({
            id: "msg_it",
            type: "message",
            role: "assistant",
            model: "claude-haiku-5-5",
            content: [{ type: "text", text: "John 3:16 speaks of God's love. See also Psalm 151:2." }],
            stop_reason: stop,
            stop_sequence: null,
            usage: { input_tokens: 800, output_tokens: 40 },
          }),
        );
      });
    });
    await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
    const port = (mock.address() as { port: number }).port;
    process.env.ANTHROPIC_API_KEY = "integration-test-key";
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
    ({ askBible } = await import("@/server/services/bible-ai"));
    user = await createTestUser("bible-ai");
    // The helper is a Pro AI feature (Free has no generative AI, 2026-11-13).
    await grantPlan(user, "pro");
    // Nothing is sent to the AI provider until the member allows it.
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", user.id);
  });
  afterAll(async () => {
    nextStop = null;
    await deleteTestUser(user);
    await new Promise((r) => mock.close(r));
  });

  it("answers from retrieved BSB passages, marks references that don't exist, and saves both turns", async () => {
    const thread = crypto.randomUUID();
    const r = await askBible(user.id, "pro", "What does John 3:16 mean?", thread);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.answer).toBe("John 3:16 speaks of God's love. See also Psalm 151:2 [reference not found in the BSB].");
    expect(r.citations.map((c) => c.reference)).toEqual(["John 3:16"]);
    expect(r.citations[0]!.text).toMatch(/^For God so loved the world/);
    expect(requests.at(-1)!.messages.at(-1)!.content).toContain("John 3:16: For God so loved the world");
    const { data: rows } = await svc.from("bible_ai_messages").select("role, content, citations").eq("thread_id", thread).order("created_at");
    expect(rows).toEqual([
      { role: "user", content: "What does John 3:16 mean?", citations: [] },
      { role: "assistant", content: r.answer, citations: ["John 3:16"] },
    ]);
    const { data: usage } = await svc.from("bible_ai_usage").select("status, input_tokens, output_tokens").eq("user_id", user.id);
    expect(usage).toEqual([{ status: "done", input_tokens: 800, output_tokens: 40 }]);
  });

  it("sends the conversation so far, and stops at the per-minute limit with a clear message", async () => {
    const thread = crypto.randomUUID();
    expect((await askBible(user.id, "pro", "Who wrote Romans?", thread)).ok).toBe(true);
    expect((await askBible(user.id, "pro", "And to whom?", thread)).ok).toBe(true);
    // The second question went with the first turn as history.
    expect(requests.at(-1)!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    // The Pro per-minute limit (5 questions, counting the earlier test's) stops the next ones with a clear message.
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await askBible(user.id, "pro", `One more ${i}?`, thread));
    const limited = results.find((r) => !r.ok);
    expect(limited).toMatchObject({ ok: false, code: "rate_limited" });
    expect(results.filter((r) => r.ok).length).toBeLessThanOrEqual(2);
  });

  it("a declined question counted past the day's free failures says so (migration 114, adversarial review)", async () => {
    const { FAILURE_COUNTED_NOTE } = await import("@/server/services/ai-coach");
    const { BIBLE_AI_REFUSAL } = await import("@/lib/bible/ai");
    const other = await createTestUser("bible-ai-counted");
    try {
      await grantPlan(other, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", other.id);
      // The first one declined is free: no note.
      nextStop = "refusal";
      const free = await askBible(other.id, "pro", "Tell me something about the Psalms?", crypto.randomUUID());
      expect(free).toMatchObject({ ok: false, code: "refused" });
      if (!free.ok) expect(free.error).not.toContain(FAILURE_COUNTED_NOTE);
      // Ten free ones already used today (two minutes ago, so the per-minute limit isn't reached).
      const earlier = new Date(Date.now() - 120_000).toISOString();
      await svc.from("ai_returned_requests").insert(Array.from({ length: 10 }, () => ({ user_id: other.id, kind: "bible_study", charge_micros: 1_000, failure_kind: "refused", created_at: earlier })));
      const counted = await askBible(other.id, "pro", "Tell me more about the Psalms?", crypto.randomUUID());
      expect(counted).toMatchObject({ ok: false, code: "refused" });
      if (!counted.ok) {
        expect(counted.error).toContain(FAILURE_COUNTED_NOTE);
        expect(counted.error.startsWith(BIBLE_AI_REFUSAL)).toBe(true);
      }
      const rows = (await svc.from("ai_usage_events").select("failure_kind").eq("user_id", other.id)).data ?? [];
      expect(rows).toEqual([{ failure_kind: "refused" }]);
    } finally {
      nextStop = null;
      await svc.from("ai_returned_requests").delete().eq("user_id", other.id);
      await deleteTestUser(other);
    }
  });

  // Migration 114 review (BIB-1): the safety check's cost is part of the question's cost. It was dropped whenever the
  // answer's own token counts were passed on, so the member's request and the app's spend were under-counted.
  it("a question's recorded cost includes the small safety check made alongside it", async () => {
    const { costMicros } = await import("@/lib/domain/ai-economics");
    const other = await createTestUser("bible-ai-check-cost");
    const check = process.env.AI_SAFETY_MODEL_CHECK;
    process.env.AI_SAFETY_MODEL_CHECK = "on";
    try {
      await grantPlan(other, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", other.id);
      const before = requests.length;
      const r = await askBible(other.id, "pro", "What does Psalm 23 teach about God's care?", crypto.randomUUID());
      expect(r.ok).toBe(true);
      expect(requests.slice(before).filter((q) => (q as { tools?: unknown[] }).tools?.length).length).toBe(1);
      const { data } = await svc.from("ai_usage_events").select("model, cost_micros").eq("user_id", other.id).single();
      const model = data!.model as string;
      const answer = costMicros(model, { input: 800, cacheRead: 0, cacheWrite: 0, output: 40 });
      const checked = costMicros(model, { input: CHECK_USAGE.input_tokens, cacheRead: 0, cacheWrite: 0, output: CHECK_USAGE.output_tokens });
      expect(Number(data!.cost_micros)).toBe(answer + checked);
    } finally {
      if (check === undefined) delete process.env.AI_SAFETY_MODEL_CHECK;
      else process.env.AI_SAFETY_MODEL_CHECK = check;
      await deleteTestUser(other);
    }
  });
});
