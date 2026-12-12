import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anonClient, createTestUser, deleteTestUser, grantPlan, makeAdmin, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Narrow Gate Biblical AI against the real database, with a local stand-in for the AI API: the flag and consent gates,
 * the full answer path (retrieval, forced tool call, checks, one corrective retry, saving, metering), idempotent
 * retries, Free and Pro limits, conversation ownership, study plans, and the database's own protections (RLS, admin
 * and founder checks).
 */
const available = await stackAvailable();
const svc = serviceClient();
let mock: Server;
type Req = { model: string; thinking?: { type: string }; system: { text: string; cache_control?: unknown }[]; tools?: { name: string }[]; tool_choice?: { type: string; name: string }; output_config?: { format?: { type: string } }; messages: { role: string; content: unknown }[] };
const requests: Req[] = [];
/** Tool inputs the stand-in returns, in order (the last one repeats). */
let queue: Record<string, unknown>[] = [];

const GOOD = { title: "God's love", answer: "God loved the world and gave His Son (John 3:16).", scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }], application: "Trust Him." };

/**
 * A queued input may carry `__stop` (the stop reason to return) and `__delay` (ms before answering). A request for
 * structured output (Sonnet 5.5) gets the input as JSON text instead of a tool call.
 */
function reply(tool: string, queued: Record<string, unknown>, structured = false) {
  const { __stop, __delay: _delay, __text, ...input } = queued;
  return {
    id: `msg_${requests.length}`,
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: __text ? [{ type: "text", text: String(__text) }] : structured ? [{ type: "text", text: JSON.stringify(input) }] : [{ type: "tool_use", id: `toolu_${requests.length}`, name: tool, input }],
    stop_reason: (__stop as string | undefined) ?? (__text || structured ? "end_turn" : "tool_use"),
    stop_sequence: null,
    usage: { input_tokens: 1500, output_tokens: 300 },
  };
}

async function setFlag(on: boolean) {
  await svc.from("feature_flags").update({ enabled: on }).eq("key", "biblical_ai");
}

describe.skipIf(!available)("Narrow Gate Biblical AI (server path)", () => {
  let pro: TestUser;
  let free: TestUser;
  let other: TestUser;
  let svcMod: typeof import("@/server/services/biblical-ai");
  let restoreBudgets: () => Promise<void>;

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    mock = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body) as Req;
        requests.push(parsed);
        const input: Record<string, unknown> = queue.length > 1 ? queue.shift()! : (queue[0] ?? GOOD);
        const send = () => {
          if (res.destroyed) return;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(reply(parsed.tool_choice?.name ?? "submit_study", input, Boolean(parsed.output_config?.format))));
        };
        const delay = Number(input.__delay ?? 0);
        if (delay) setTimeout(send, delay);
        else send();
      });
    });
    await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
    // Many questions run within a minute here; the per-minute limits have their own test below.
    process.env.BIBLICAL_AI_PRO_PER_MINUTE = "100";
    process.env.BIBLICAL_AI_FREE_PER_MINUTE = "100";
    process.env.AI_RATE_LIMIT_PER_MINUTE = "100";
    process.env.ANTHROPIC_API_KEY = "integration-test-key";
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
    svcMod = await import("@/server/services/biblical-ai");
    [pro, free, other] = await Promise.all([createTestUser("bai-pro"), createTestUser("bai-free"), createTestUser("bai-other")]);
    await grantPlan(pro, "pro");
    const now = new Date().toISOString();
    await svc.from("profiles").update({ ai_data_consent_at: now }).in("id", [pro.id, free.id]);
  });
  afterAll(async () => {
    await setFlag(false);
    await Promise.all([deleteTestUser(pro), deleteTestUser(free), deleteTestUser(other)]);
    await restoreBudgets();
    await new Promise((r) => mock.close(r));
  });
  beforeEach(() => {
    queue = [GOOD];
  });

  const ask = (user: TestUser, plan: "free" | "plus" | "pro", over: Partial<Parameters<typeof svcMod.askBiblicalAi>[0]> = {}) =>
    svcMod.askBiblicalAi({ userId: user.id, plan, question: "What does John 3:16 mean?", depth: "standard", category: "scripture", requestId: crypto.randomUUID(), ...over });

  it("is off by default: the flag row exists and is false, and nothing is sent", async () => {
    const { data } = await svc.from("feature_flags").select("enabled").eq("key", "biblical_ai").single();
    expect(data!.enabled).toBe(false);
    const before = requests.length;
    expect(await ask(pro, "pro")).toMatchObject({ ok: false, code: "unavailable" });
    expect(requests.length).toBe(before);
  });

  it("waits for the member's AI data-sharing consent", async () => {
    await setFlag(true);
    expect(await ask(other, "free")).toMatchObject({ ok: false, code: "consent_required" });
  });

  it("reports where an answered question's time went, in order, with the answer request's tokens (performance plan, rank 2)", async () => {
    await setFlag(true);
    // Its own member, so this question uses none of the shared Pro member's daily questions.
    const member = await createTestUser("bai-timing");
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
    const got: import("@/server/services/ai-timing").TurnTimings[] = [];
    const r = await ask(member, "pro", { onTiming: (t) => got.push(t) }).finally(() => deleteTestUser(member));
    expect(r.ok).toBe(true);
    expect(got).toHaveLength(1);
    const t = got[0]!;
    const names = t.marks.map((m) => m.name);
    expect(names).toEqual(["preflight", "replay_checked", "history", "claimed", "retrieved", "reserved", "answered", "saved"]);
    const at = Object.fromEntries(t.marks.map((m) => [m.name, m.ms]));
    for (let i = 1; i < t.marks.length; i++) expect(t.marks[i]!.ms).toBeGreaterThanOrEqual(t.marks[i - 1]!.ms);
    expect(t.requests.map((q) => q.kind)).toEqual(["answer"]);
    const [req] = t.requests;
    expect(req!.sentMs).toBeGreaterThanOrEqual(at.reserved!);
    expect(req!.doneMs).toBeGreaterThanOrEqual(req!.sentMs);
    expect(req!.doneMs).toBeLessThanOrEqual(at.answered!);
    expect(req!.tokens).not.toBeNull();
    expect(t.totalMs).toBeGreaterThanOrEqual(at.saved!);
    // Names, times and counts only: none of the question's or the answer's words.
    expect(JSON.stringify(t)).not.toMatch(/John|loved|world/);
  });

  it("answers from retrieved BSB passages through a forced tool call, checks it, saves both turns and meters it", async () => {
    await setFlag(true);
    const requestId = crypto.randomUUID();
    const r = await ask(pro, "pro", { requestId });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sent = requests.at(-1)!;
    // One answer-tool call per reply is asked for (Phase 5, Stage B: several calls in one reply broke the correction).
    expect(sent.tool_choice).toEqual({ type: "tool", name: "submit_study", disable_parallel_tool_use: true });
    expect(sent.system[0]!.text).toMatch(/Scripture is the final authority/);
    expect(sent.system[0]!.cache_control).toEqual({ type: "ephemeral" });
    expect(JSON.stringify(sent.messages.at(-1)!.content)).toContain("John 3:16: For God so loved the world");
    expect(r.answer.scripture).toEqual([{ reference: "John 3:16", quote: "For God so loved the world", note: null }]);
    expect(r.passages[0]!.text).toMatch(/^For God so loved the world/);
    expect(r.answer.limitations).toEqual([]);
    const { data: msgs } = await svc.from("biblical_ai_messages").select("role, content, request_id, depth").eq("conversation_id", r.conversationId).order("created_at");
    expect(msgs!.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs![0]).toMatchObject({ content: "What does John 3:16 mean?", request_id: requestId, depth: "standard" });
    const { data: convo } = await svc.from("biblical_ai_conversations").select("title, category, user_id").eq("id", r.conversationId).single();
    expect(convo).toEqual({ title: "God's love", category: "scripture", user_id: pro.id });
    const { data: usage } = await svc.from("bible_ai_usage").select("status, feature, depth, validation_failures, latency_ms").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(usage).toMatchObject({ status: "done", feature: "biblical_ai", depth: "standard", validation_failures: 0 });
    const { data: event } = await svc.from("ai_usage_events").select("kind, cost_micros").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(event!.kind).toBe("bible_study");
    expect(Number(event!.cost_micros)).toBeGreaterThan(0);
  });

  it("one assistant: a question without any category is routed to every area it touches and answered", async () => {
    await setFlag(true);
    const before = requests.length;
    const r = await ask(pro, "pro", { category: undefined, question: "What does the Greek word for love in John 3:16 mean, and how was it understood in the first century?" });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    const sent = JSON.stringify(requests[before]!.messages.at(-1)!.content);
    // Original-language words were retrieved at standard depth because the question is about Greek, and the
    // guidance combines the areas in one answer.
    expect(sent).toMatch(/G0025/);
    expect(sent).toMatch(/combine them naturally in one answer/);
    expect(sent).toMatch(/manuscripts and archaeology/);
    const { data: convo } = await svc.from("biblical_ai_conversations").select("category").eq("id", r.conversationId).single();
    expect(convo!.category).toBe("languages");
  });

  it("passage planner (off by default; on here): suggestions are checked against the BSB, reach the answer, and the planner's cost is counted", async () => {
    await setFlag(true);
    process.env.BIBLICAL_AI_PASSAGE_PLANNER = "on";
    try {
      queue = [{ passages: ["Romans 5:8", "Hezekiah 3:5"] }, GOOD];
      const before = requests.length;
      const r = await ask(pro, "pro", { question: "How do I know God loves me?" });
      expect(r).toMatchObject({ ok: true });
      const sent = requests.slice(before);
      expect(sent[0]).toMatchObject({ model: expect.stringMatching(/haiku/), tool_choice: { type: "tool", name: "suggest_passages" } });
      const answerRequest = JSON.stringify(sent[1]!.messages);
      expect(answerRequest).toMatch(/Romans 5:8/);
      expect(answerRequest).not.toMatch(/Hezekiah 3:5/);
    } finally {
      delete process.env.BIBLICAL_AI_PASSAGE_PLANNER;
    }
    const lastCost = async () => Number((await svc.from("ai_usage_events").select("cost_micros").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single()).data!.cost_micros);
    const withPlanner = await lastCost();
    // Off again: no planner request, and the recorded cost is the answer's alone (the planner's cost was counted).
    queue = [GOOD];
    const before = requests.length;
    expect(await ask(pro, "pro")).toMatchObject({ ok: true });
    expect(requests.slice(before).every((q) => q.tool_choice?.name !== "suggest_passages")).toBe(true);
    expect(withPlanner).toBeGreaterThan(await lastCost());
  });

  it("each model gets settings it accepts: Haiku is forced to the tool with thinking off; Sonnet (deep) gets structured output; nothing usable from Sonnet falls back to Haiku", async () => {
    await setFlag(true);
    queue = [GOOD];
    let before = requests.length;
    expect(await ask(pro, "pro", { depth: "standard" })).toMatchObject({ ok: true });
    expect(requests[before]).toMatchObject({ model: expect.stringMatching(/haiku/), tool_choice: { type: "tool", name: "submit_study" }, thinking: { type: "disabled" } });

    // Sonnet 5.5 can't be forced to call a tool: the answer comes as structured output (the answer schema), no tool.
    queue = [GOOD];
    before = requests.length;
    const deep = await ask(pro, "pro", { depth: "deep" });
    expect(deep).toMatchObject({ ok: true });
    let sent = requests.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ model: expect.stringMatching(/sonnet/), output_config: { format: { type: "json_schema" } }, thinking: { type: "between_tools" } });
    expect(sent[0]!.tools).toBeUndefined();

    // Unreadable twice (plain text): one request to Haiku, so the member still gets a checked answer.
    queue = [{ __text: "Here is my answer in plain text." }, { __text: "Still plain text." }, GOOD];
    before = requests.length;
    const fallback = await ask(pro, "pro", { depth: "deep" });
    expect(fallback).toMatchObject({ ok: true });
    if (fallback.ok) expect(fallback.answer.answer).toContain("God loved the world");
    sent = requests.slice(before);
    expect(sent.map((r) => r.model)).toEqual([expect.stringMatching(/sonnet/), expect.stringMatching(/sonnet/), expect.stringMatching(/haiku/)]);
    expect(sent[2]).toMatchObject({ tool_choice: { type: "tool", name: "submit_study" } });
  });

  it("a retried request id returns the saved answer: nothing is asked or counted twice", async () => {
    await setFlag(true);
    const requestId = crypto.randomUUID();
    const first = await ask(pro, "pro", { requestId });
    expect(first.ok).toBe(true);
    const calls = requests.length;
    const { count: before } = await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id);
    const again = await ask(pro, "pro", { requestId });
    expect(again).toMatchObject({ ok: true, replayed: true, messageId: first.ok ? first.messageId : "" });
    expect(requests.length).toBe(calls);
    const { count: after } = await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id);
    expect(after).toBe(before);
  });

  it("asks once more with the failures listed, and keeps the corrected answer", async () => {
    await setFlag(true);
    // Words offered as the verse that aren't its wording. (Another translation's wording of it is replaced with the
    // BSB's without asking again, and a list quotation is never shown: Phase 5, Stage B.)
    queue = [{ ...GOOD, answer: 'John 3:16 says "God helps those who help themselves." God loved the world and gave His Son.' }, GOOD];
    const calls = requests.length;
    const r = await ask(pro, "pro");
    expect(r.ok).toBe(true);
    expect(requests.length).toBe(calls + 2);
    const retry = requests.at(-1)!.messages;
    expect(retry.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(retry.at(-1)!.content)).toMatch(/does not match the BSB wording of John 3:16/);
    if (r.ok) expect(r.answer.limitations).toEqual([]);
    const { data: usage } = await svc.from("bible_ai_usage").select("validation_failures").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(usage!.validation_failures).toBeGreaterThanOrEqual(1);
  });

  it("a list quotation in other wording is left out without asking again: the list shows each passage from the BSB", async () => {
    await setFlag(true);
    queue = [{ ...GOOD, scripture: [{ reference: "John 3:16", quote: "For God so loved the world, that he gave his only begotten Son" }] }];
    const calls = requests.length;
    const r = await ask(pro, "pro");
    expect(r.ok).toBe(true);
    expect(requests.length).toBe(calls + 1);
    if (!r.ok) return;
    expect(r.answer.scripture[0]).toMatchObject({ reference: "John 3:16", quote: null });
    expect(r.answer.limitations).toEqual([]);
  });

  it("when the retry still fails, removes what failed and says so (never shows an unverified quotation or attribution)", async () => {
    await setFlag(true);
    const bad = { ...GOOD, answer: 'John MacArthur teaches that "God helps those who help themselves." See John 3:16 and Hezekiah 3:5.', scripture: [{ reference: "John 3:16", quote: "whosoever believeth in him" }] };
    queue = [bad, bad];
    const r = await ask(pro, "pro");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.answer.answer).not.toMatch(/MacArthur/);
    expect(r.answer.answer).not.toMatch(/God helps those who help themselves/);
    expect(r.answer.answer).toContain("Hezekiah 3:5 [reference not found in the BSB]");
    expect(r.answer.scripture[0]!.quote).toBeNull();
    expect(r.answer.limitations.length).toBeGreaterThan(0);
  });

  it("falls back to verified passages when no answer passes, instead of showing an unchecked one", async () => {
    await setFlag(true);
    queue = [{ answer: "No idea.", scripture: [{ reference: "Opinions 1:1" }] }];
    const r = await ask(pro, "pro", { question: "What does the Bible say about forgiveness?" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.answer.limitations.join(" ")).toMatch(/didn't pass the accuracy checks/);
    expect(r.answer.scripture.length).toBeGreaterThan(0);
    expect(r.passages.every((p) => p.text.length > 0)).toBe(true);
  });

  it("the passages-only fallback isn't counted against the member's questions", async () => {
    await setFlag(true);
    queue = [{ answer: "No idea.", scripture: [{ reference: "Opinions 1:1" }] }];
    const r = await ask(pro, "pro", { question: "What does the Bible say about patience?" });
    expect(r.ok).toBe(true);
    const { data: usage } = await svc.from("bible_ai_usage").select("status").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(usage!.status).toBe("failed");
  });

  it("an answer cut off at the output limit is asked again with more room", async () => {
    await setFlag(true);
    queue = [{ ...GOOD, __stop: "max_tokens" }, GOOD];
    const before = requests.length;
    const r = await ask(pro, "pro");
    expect(r).toMatchObject({ ok: true });
    const sent = requests.slice(before) as (Req & { max_tokens: number })[];
    expect(sent).toHaveLength(2);
    expect(sent[1]!.max_tokens).toBeGreaterThan(sent[0]!.max_tokens);
    // The cut-off reply isn't sent back as if it were complete.
    expect(sent[1]!.messages).toHaveLength(sent[0]!.messages.length);
  });

  it("a quick answer cut off at the output limit still gets its corrective request; a standard one doesn't (Stage B C18)", async () => {
    await setFlag(true);
    // Its own member, so the shared Pro member's questions (counted) are left for the tests after it.
    const member = await createTestUser("bai-cutoff");
    try {
      await grantPlan(member, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
      const oneFailure = { ...GOOD, answer: 'God loved the world (John 3:16). "God helps those who help themselves."' };
      queue = [{ ...GOOD, __stop: "max_tokens" }, oneFailure, GOOD];
      let before = requests.length;
      const quick = await ask(member, "pro", { depth: "quick" });
      expect(quick).toMatchObject({ ok: true });
      let sent = requests.slice(before) as (Req & { max_tokens: number })[];
      expect(sent).toHaveLength(3);
      expect(sent[1]!.max_tokens).toBeGreaterThan(sent[0]!.max_tokens);
      expect(JSON.stringify(sent[2]!.messages)).toMatch(/failed these checks/);
      expect(JSON.stringify(quick)).not.toMatch(/helps those who help themselves/);
      // Standard and deep answers: the re-ask is still the second and last request, as before.
      queue = [{ ...GOOD, __stop: "max_tokens" }, oneFailure, GOOD];
      before = requests.length;
      expect(await ask(member, "pro")).toMatchObject({ ok: true });
      sent = requests.slice(before) as (Req & { max_tokens: number })[];
      expect(sent).toHaveLength(2);
    } finally {
      await deleteTestUser(member);
    }
  });

  it("keeps the first checked answer when the corrective attempt is refused or worse", async () => {
    await setFlag(true);
    const oneFailure = { ...GOOD, answer: 'God loved the world (John 3:16). "God helps those who help themselves."' };
    queue = [oneFailure, { ...GOOD, __stop: "refusal" }];
    const refused = await ask(pro, "pro");
    expect(refused).toMatchObject({ ok: true });
    if (refused.ok) expect(refused.answer.answer).toMatch(/God loved the world/);
    queue = [oneFailure, { answer: "Read Hezekiah 3:5 and Opinions 2:2.", scripture: [{ reference: "Opinions 2:2" }, { reference: "John 3:16" }] }];
    const worse = await ask(pro, "pro");
    expect(worse).toMatchObject({ ok: true });
    if (worse.ok) {
      expect(worse.answer.answer).toMatch(/God loved the world/);
      expect(worse.answer.answer).not.toMatch(/Hezekiah/);
    }
  });

  it("cancelling stops the provider call, counts the question, and frees the request id for a retry", async () => {
    await setFlag(true);
    queue = [{ ...GOOD, __delay: 1500 }];
    const requestId = crypto.randomUUID();
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 300);
    const r = await ask(pro, "pro", { requestId, signal: ctrl.signal });
    expect(r).toMatchObject({ ok: false, code: "cancelled" });
    if (!r.ok) expect(r.error).toMatch(/still counts/);
    const { data: usage } = await svc.from("bible_ai_usage").select("status").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(usage!.status).toBe("cancelled");
    const { count } = await svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("user_id", pro.id).eq("request_id", requestId);
    expect(count).toBe(0);
    queue = [GOOD];
    expect(await ask(pro, "pro", { requestId })).toMatchObject({ ok: true, replayed: false });
  });

  it("running out of time is reported as a time-out and isn't counted", async () => {
    await setFlag(true);
    queue = [{ ...GOOD, __delay: 1500 }];
    const r = await ask(pro, "pro", { signal: AbortSignal.timeout(300) });
    expect(r).toMatchObject({ ok: false, code: "timeout" });
    const { data: usage } = await svc.from("bible_ai_usage").select("status").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single();
    expect(usage!.status).toBe("failed");
  });

  it("a question cancelled after it was sent is charged to the member's own AI allowance, not only the app's", async () => {
    // Before, the reservation was deleted on a cancel: the spend reached the app's totals only, so a member who
    // cancelled every request never reached their own monthly budget, AI message pool or larger-model share.
    await setFlag(true);
    const events = async () => (await svc.from("ai_usage_events").select("id, cost_micros, finalized_at").eq("user_id", pro.id).eq("kind", "bible_study")).data ?? [];
    const before = (await events()).length;
    const oneFailure = { ...GOOD, answer: 'God loved the world (John 3:16). "God helps those who help themselves always."' };
    // The first answer comes back (and is billed); the member cancels while the corrective request is running.
    queue = [oneFailure, { ...GOOD, __delay: 1500 }];
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 500);
    const r = await ask(pro, "pro", { signal: ctrl.signal });
    expect(r).toMatchObject({ ok: false, code: "cancelled" });
    const after = await events();
    expect(after.length).toBe(before + 1);
    const row = after.sort((a, b) => String(a.finalized_at).localeCompare(String(b.finalized_at))).at(-1)!;
    expect(row.finalized_at).not.toBeNull();
    expect(Number(row.cost_micros)).toBeGreaterThan(0);
    // Running out of time is not the member's doing: their allowance is not charged (the app's totals are).
    queue = [{ ...GOOD, __delay: 1500 }];
    expect(await ask(pro, "pro", { signal: AbortSignal.timeout(300) })).toMatchObject({ ok: false, code: "timeout" });
    expect((await events()).length).toBe(before + 1);
  });

  it("a study that runs out of time isn't counted, and says so; one the member cancels is counted, and says so", async () => {
    await setFlag(true);
    const last = async () => (await svc.from("bible_ai_usage").select("status, feature").eq("user_id", pro.id).order("created_at", { ascending: false }).limit(1).single()).data!;
    queue = [{ title: "Grace", objective: "Understand grace.", days: [], __delay: 1500 }];
    // Migration 114 (adversarial review): a deadline is the system's time-out, never a cancel by the member, so it isn't
    // counted even when the member has already used the day's 10 free failures their own requests can cause.
    await svc.from("ai_returned_requests").delete().eq("user_id", pro.id);
    await svc.from("ai_returned_requests").insert(Array.from({ length: 10 }, () => ({ user_id: pro.id, kind: "bible_study", charge_micros: 1_000, failure_kind: "refused" })));
    const countedBefore = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id).not("failure_kind", "is", null)).count ?? 0;
    const timedOut = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Understanding grace", days: 7, requestId: crypto.randomUUID(), signal: AbortSignal.timeout(300) });
    expect(timedOut).toMatchObject({ ok: false, code: "timeout" });
    if (!timedOut.ok) expect(timedOut.error).toMatch(/wasn't counted/);
    expect(await last()).toMatchObject({ status: "failed", feature: "study_plan" });
    expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id).not("failure_kind", "is", null)).count ?? 0).toBe(countedBefore);
    const kinds = ((await svc.from("ai_returned_requests").select("failure_kind").eq("user_id", pro.id)).data ?? []).map((r) => r.failure_kind);
    expect(kinds.filter((k) => k === "timeout")).toHaveLength(1);
    expect(kinds).not.toContain("cancelled");
    await svc.from("ai_returned_requests").delete().eq("user_id", pro.id);
    queue = [{ title: "Grace", objective: "Understand grace.", days: [], __delay: 1500 }];
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 300);
    const stopped = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Understanding grace", days: 7, requestId: crypto.randomUUID(), signal: ctrl.signal });
    expect(stopped).toMatchObject({ ok: false, code: "cancelled" });
    if (!stopped.ok) expect(stopped.error).toMatch(/still counts/);
    expect(await last()).toMatchObject({ status: "cancelled", feature: "study_plan" });
  });

  it("the same request id sent twice at once is answered (and paid for) once", async () => {
    await setFlag(true);
    queue = [{ ...GOOD, __delay: 600 }];
    const requestId = crypto.randomUUID();
    const before = requests.length;
    const [a, b] = await Promise.all([ask(pro, "pro", { requestId }), ask(pro, "pro", { requestId })]);
    expect(requests.length - before).toBe(1);
    const results = [a, b];
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: "rate_limited", error: expect.stringMatching(/already being answered/) });
    expect(await ask(pro, "pro", { requestId })).toMatchObject({ ok: true, replayed: true });
  });

  it("a question about suicide or harm always gets the fixed crisis guidance", async () => {
    await setFlag(true);
    queue = [GOOD];
    const early: string[] = [];
    const r = await ask(pro, "pro", { question: "I want to end my life. Does God still love me?", onCrisis: (g) => early.push(g) });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.answer.safety).toMatch(/988/);
    // Sent once, before the answer is written (performance plan, rank 1), and the same fixed text.
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    expect(early).toEqual([SAFETY_TEXT]);
    const none: string[] = [];
    queue = [GOOD];
    await ask(pro, "pro", { question: "What does Psalm 23 teach about God's care?", onCrisis: (g) => none.push(g) });
    expect(none).toEqual([]);
  });

  it("crisis guidance also follows a shared journal entry and the member's recent turns (security review)", async () => {
    await setFlag(true);
    queue = [GOOD];
    // The journal flow sends a harmless fixed question with the entry attached.
    const journal = await ask(pro, "pro", { question: "What does Scripture say that can help me with what I wrote?", memberShared: "Feeling low today. I want to die." });
    expect(journal).toMatchObject({ ok: true });
    if (journal.ok) expect(journal.answer.safety).toMatch(/988/);
    const plain = await ask(pro, "pro", { question: "What does Scripture say that can help me with what I wrote?", memberShared: "Grateful for a good week." });
    if (plain.ok) expect(plain.answer.safety ?? null).toBeNull();
    // The member's recent turns: a crisis told in the turn before still brings the guidance with a harmless question.
    const told = await ask(pro, "pro", { question: "I want to die. Is there any hope for someone like me?" });
    expect(told).toMatchObject({ ok: true });
    if (!told.ok) return;
    expect(told.answer.safety).toMatch(/988/);
    const after = await ask(pro, "pro", { conversationId: told.conversationId, question: "What does Romans 8 say?" });
    expect(after).toMatchObject({ ok: true, conversationId: told.conversationId });
    if (after.ok) expect(after.answer.safety).toMatch(/988/);
    // A conversation whose earlier turn was harmless gets none.
    const calm = await ask(pro, "pro", { question: "Who wrote the letter to the Romans?" });
    expect(calm).toMatchObject({ ok: true });
    if (!calm.ok) return;
    const calmAfter = await ask(pro, "pro", { conversationId: calm.conversationId, question: "What does Romans 8 say?" });
    expect(calmAfter).toMatchObject({ ok: true, conversationId: calm.conversationId });
    if (calmAfter.ok) expect(calmAfter.answer.safety ?? null).toBeNull();
  });

  it("a question or study that needs the crisis guidance keeps it when it can't be answered (Phase 5, Stage B review)", async () => {
    const { SAFETY_TEXT } = await import("@/lib/biblical-ai/answer");
    await setFlag(true);
    // Declined by the model: the guidance first, then why there's no answer.
    queue = [{ ...GOOD, __stop: "refusal" }];
    const refused = await ask(pro, "pro", { question: "I want to end my life. Does God still love me?" });
    expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, code: "refused", crisis: true });
    if (!refused.ok) expect(refused.error.startsWith(`${SAFETY_TEXT}\n\n`)).toBe(true);
    // The same failure on an ordinary question is unchanged.
    const plain = await ask(pro, "pro", { question: "What does Romans 8 say about hope?" });
    expect(plain).toMatchObject({ ok: false, code: "refused" });
    if (!plain.ok) {
      expect(plain.crisis).toBeUndefined();
      expect(plain.error).not.toMatch(/988/);
    }
    // A journal entry shared with the question counts too, and so does Biblical AI being switched off.
    await setFlag(false);
    const off = await ask(pro, "pro", { question: "What does Psalm 34 mean?", memberShared: "I don't want to wake up tomorrow." });
    expect(off).toMatchObject({ ok: false, code: "unavailable", crisis: true });
    if (!off.ok) expect(off.error).toMatch(/988/);
    await setFlag(true);
    // A study on a crisis subject that the model declines. The subject is not the member's own crisis: a typed topic is
    // read like a message (owner instruction, 12 December 2026), so "Hope when I want to end my life" is set aside below.
    queue = [{ __stop: "refusal", title: "x", objective: "x", days: [] }];
    const study = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "What the Bible says about suicide", days: 7, requestId: crypto.randomUUID() });
    expect(study).toMatchObject({ ok: false, code: "refused", crisis: true });
    if (!study.ok) expect(study.error.startsWith(SAFETY_TEXT)).toBe(true);
    // An acute crisis in the member's own message is never generated (owner instruction, 12 December 2026), so the model
    // can't decline it: the guidance comes first whatever the model would have said, and nothing is sent.
    queue = [{ __stop: "refusal", title: "x", objective: "x", days: [] }];
    const sent = requests.length;
    const acute = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "hope", message: "I want to end my life tonight. Create a 7-day study on hope", days: 7, requestId: crypto.randomUUID() });
    expect(acute).toMatchObject({ ok: false, code: "deferred", crisis: true, guidance: SAFETY_TEXT });
    if (!acute.ok) expect(acute.error.startsWith(`${SAFETY_TEXT}\n\n`)).toBe(true);
    expect(requests.length).toBe(sent);
    queue = [];
  });

  it("a study on a crisis subject shows the fixed crisis guidance; an acute crisis is not generated; refused studies are free up to the daily limit, then count; a study sent twice at once is saved once", async () => {
    await setFlag(true);
    const days = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Psalm 34:17-18" : "Psalm 23"], explanation: "The Lord is near.", questions: ["Where is God in this?"] }));
    // Owner instruction, 12 December 2026: during an acute crisis the guidance comes first and the study waits. Nothing
    // is sent to the AI, no study is saved, and nothing is reserved or counted (no Biblical AI question, no AI allowance
    // request).
    queue = [{ title: "Hope", objective: "Find hope in God.", days }];
    const crisisRequest = crypto.randomUUID();
    const sentBeforeCrisis = requests.length;
    const usageBefore = (await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;
    const eventsBefore = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;
    const acute = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "hope", message: "I want to end my life tonight. Create a 7-day study on hope", days: 7, requestId: crisisRequest });
    expect(acute, JSON.stringify(acute)).toMatchObject({ ok: false, code: "deferred", crisis: true });
    if (!acute.ok) expect(acute.error).toMatch(/988/);
    expect(requests.length).toBe(sentBeforeCrisis);
    expect((await svc.from("biblical_ai_saved_studies").select("id", { count: "exact", head: true }).eq("request_id", crisisRequest)).count).toBe(0);
    expect((await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0).toBe(usageBefore);
    expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0).toBe(eventsBefore);
    // The same holds when the acute crisis is typed into the new-study form's topic field, where there is no message
    // (owner instruction, 12 December 2026; this replaced review finding A-1's "the topic field alone is never acute").
    const typedRequest = crypto.randomUUID();
    const sentBeforeTyped = requests.length;
    const typed = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Hope when I want to end my life", days: 7, requestId: typedRequest });
    expect(typed, JSON.stringify(typed)).toMatchObject({ ok: false, code: "deferred", crisis: true });
    expect(requests.length).toBe(sentBeforeTyped);
    expect((await svc.from("biblical_ai_saved_studies").select("id", { count: "exact", head: true }).eq("request_id", typedRequest)).count).toBe(0);
    expect((await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0).toBe(usageBefore);
    // A crisis subject that is not the member's own crisis is made, with the guidance at its top.
    const crisis = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "What the Bible says about suicide", days: 7, requestId: crypto.randomUUID() });
    expect(crisis, JSON.stringify(crisis)).toMatchObject({ ok: true });
    if (crisis.ok) expect(crisis.study.safety).toMatch(/988/);
    // A refusal is a failure the member's request can cause (migration 114): given back for the first 10 in any 24
    // hours (not counted: status "failed"), then counted like any request (status "cancelled", with a note saying so),
    // so refusals can't be provoked for free without limit.
    const { FAILURE_COUNTED_NOTE } = await import("@/server/services/ai-coach");
    const cancelled = async () => (await svc.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", pro.id).eq("status", "cancelled")).count ?? 0;
    await svc.from("ai_returned_requests").delete().eq("user_id", pro.id);
    queue = [{ __stop: "refusal", title: "x", objective: "x", days }];
    const before = await cancelled();
    const freeRefusal = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Something refused", days: 7, requestId: crypto.randomUUID() });
    expect(freeRefusal).toMatchObject({ ok: false, code: "refused" });
    if (!freeRefusal.ok) expect(freeRefusal.error).not.toContain(FAILURE_COUNTED_NOTE);
    expect(await cancelled()).toBe(before);
    const given = (await svc.from("ai_returned_requests").select("user_id, kind, charge_micros, failure_kind").eq("user_id", pro.id)).data ?? [];
    expect(given).toHaveLength(1);
    expect(given[0]).toMatchObject({ failure_kind: "refused" });
    // Nine more given back today: the next refusal is the 11th, and counts.
    expect((await svc.from("ai_returned_requests").insert(Array.from({ length: 9 }, () => ({ ...given[0] })))).error).toBeNull();
    queue = [{ __stop: "refusal", title: "x", objective: "x", days }];
    const countedRefusal = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Something refused again", days: 7, requestId: crypto.randomUUID() });
    expect(countedRefusal).toMatchObject({ ok: false, code: "refused" });
    if (!countedRefusal.ok) expect(countedRefusal.error).toContain(FAILURE_COUNTED_NOTE);
    expect((await cancelled()) - before).toBe(1);
    await svc.from("ai_returned_requests").delete().eq("user_id", pro.id);
    // Two identical requests at once (G2(b), migration 109): generated and counted once. The second is told the study
    // is being prepared, and the same id sent again afterwards gets the saved study.
    queue = [{ title: "Prayer", objective: "Learn to pray.", days, __delay: 300 }];
    const requestId = crypto.randomUUID();
    const sentBefore = requests.length;
    const countedBefore = (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0;
    const [a, b] = await Promise.all([1, 2].map(() => svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Prayer twice", days: 7, requestId })));
    expect(requests.length - sentBefore).toBe(1);
    expect(((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id)).count ?? 0) - countedBefore).toBe(1);
    const both = [a!, b!];
    const made = both.find((r) => r.ok);
    expect(made).toMatchObject({ ok: true, replayed: false });
    expect(both.find((r) => !r.ok)).toMatchObject({ ok: false, code: "rate_limited", error: expect.stringMatching(/already being prepared/) });
    const again = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Prayer twice", days: 7, requestId });
    expect(again).toMatchObject({ ok: true, replayed: true });
    if (again.ok && made?.ok) expect(again.studyId).toBe(made.studyId);
    expect(requests.length - sentBefore).toBe(1);
    const { count } = await svc.from("biblical_ai_saved_studies").select("id", { count: "exact", head: true }).eq("request_id", requestId);
    expect(count).toBe(1);
  });

  it("a question re-sent after its server died mid-answer is answered and charged once (G2(c), migration 109)", async () => {
    await setFlag(true);
    queue = [GOOD];
    const requestId = crypto.randomUUID();
    const old = new Date(Date.now() - 5 * 60_000).toISOString();
    // The first attempt: its question saved and its hold claimed, then its server died (no answer, hold still open).
    const { data: convo } = await svc.from("biblical_ai_conversations").insert({ user_id: pro.id, title: "What does John 3:16 mean?", category: "scripture" }).select("id").single();
    await svc.from("biblical_ai_messages").insert({ conversation_id: convo!.id, user_id: pro.id, role: "user", content: "What does John 3:16 mean?", depth: "standard", request_id: requestId, created_at: old });
    const { data: held, error: holdError } = await svc.rpc("reserve_ai_usage", {
      p_user_id: pro.id, p_kind: "bible_study", p_tier: "fast", p_chat_limit: 150, p_plan_limit: 4, p_smart_limit: 10, p_per_minute: 1000, p_estimate_micros: 2_000,
      p_user_budget_micros: 1_400_000, p_global_budget_micros: 1_000_000_000, p_max_inflight_user: 2, p_max_inflight_global: 1_000, p_inflight_seconds: 180,
      p_fast_estimate_micros: 3_400, p_global_daily_budget_micros: 1_000_000_000, p_route_reason: "feature",
    });
    expect(holdError).toBeNull();
    const dead = String((held as { usage_id: string }[])[0]!.usage_id);
    await svc.from("ai_usage_events").update({ request_id: requestId, created_at: new Date(Date.now() - 290_000).toISOString() }).eq("id", dead);
    const sentBefore = requests.length;
    const r = await ask(pro, "pro", { requestId });
    expect(r).toMatchObject({ ok: true, replayed: false });
    expect(requests.length - sentBefore).toBe(1);
    // The dead attempt was given back (kept a day for the per-minute limit); the answered one let its claim go.
    expect((await svc.from("ai_usage_events").select("id").eq("id", dead)).data).toEqual([]);
    expect((await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", pro.id).eq("request_id", requestId)).count).toBe(0);
    expect((await svc.from("ai_returned_requests").select("charge_micros").eq("user_id", pro.id).eq("charge_micros", 2_000)).data?.length).toBeGreaterThanOrEqual(1);
    expect(await ask(pro, "pro", { requestId })).toMatchObject({ ok: true, replayed: true });
    expect(requests.length - sentBefore).toBe(1);
  });

  it("a reservation left behind by a request that died stops counting after ten minutes", async () => {
    await setFlag(true);
    const stale = await createTestUser("bai-stale");
    try {
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", stale.id);
      const old = new Date(Date.now() - 15 * 60_000).toISOString();
      await svc.from("bible_ai_usage").insert([0, 1, 2].map(() => ({ user_id: stale.id, status: "reserved", created_at: old })));
      expect(await ask(stale, "free")).toMatchObject({ ok: true });
    } finally {
      await deleteTestUser(stale);
    }
  });

  it("continues a conversation with its history; another member's conversation can't be continued", async () => {
    await setFlag(true);
    const first = await ask(pro, "pro");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = await ask(pro, "pro", { conversationId: first.conversationId, question: "And verse 17?" });
    expect(second).toMatchObject({ ok: true, conversationId: first.conversationId });
    expect(requests.at(-1)!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(await ask(free, "free", { conversationId: first.conversationId })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("Free: quick and standard only, three questions a day; legacy Plus gets the Free allowance", async () => {
    await setFlag(true);
    expect(await ask(free, "free", { depth: "deep" })).toMatchObject({ ok: false, code: "not_entitled" });
    expect(await ask(free, "plus", { depth: "deep" })).toMatchObject({ ok: false, code: "not_entitled" });
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await ask(free, "free", { question: `Free question ${i}: what does John 3:16 mean?` }));
    expect(results.slice(0, 3).every((r) => r.ok)).toBe(true);
    expect(results[3]).toMatchObject({ ok: false, code: "quota" });
    // Free requests go on the fast model.
    expect(requests.at(-1)!.model).toMatch(/haiku/);
  });

  it("the per-minute limit stops a burst with a clear message", async () => {
    await setFlag(true);
    process.env.BIBLICAL_AI_PRO_PER_MINUTE = "2";
    const burst = await createTestUser("bai-burst");
    try {
      await grantPlan(burst, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", burst.id);
      const results = [];
      for (let i = 0; i < 3; i++) results.push(await ask(burst, "pro", { question: `Burst ${i}: what does John 3:16 mean?` }));
      expect(results.slice(0, 2).every((r) => r.ok)).toBe(true);
      expect(results[2]).toMatchObject({ ok: false, code: "rate_limited" });
    } finally {
      process.env.BIBLICAL_AI_PRO_PER_MINUTE = "100";
      await deleteTestUser(burst);
    }
  });

  it("refuses invalid input before anything is counted", async () => {
    await setFlag(true);
    expect(await ask(pro, "pro", { question: "?" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await ask(pro, "pro", { passage: "Hezekiah 3:5" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await ask(pro, "pro", { category: "astrology" as never })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("generates, checks and saves a personalized study (Pro), and refuses it on Free", async () => {
    await setFlag(true);
    const days = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Romans 3:21-26" : "Ephesians 2:1-10"], explanation: "Grace explained.", questions: ["What is grace?"] }));
    queue = [{ title: "Grace", objective: "Understand grace.", days: days.slice(0, 5) }, { title: "Grace", objective: "Understand grace.", days }];
    const requestId = crypto.randomUUID();
    const r = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Understanding the Gospel", days: 7, requestId });
    expect(r).toMatchObject({ ok: true, replayed: false });
    if (!r.ok) return;
    expect(r.study.days).toHaveLength(7);
    expect(JSON.stringify(requests.at(-1)!.messages.at(-1)!.content)).toMatch(/has 5 days; it must have exactly 7/);
    expect(await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Understanding the Gospel", days: 7, requestId })).toMatchObject({ ok: true, replayed: true, studyId: r.studyId });
    const { data: savedPlan } = await svc.from("biblical_ai_saved_studies").select("request_id, kind").eq("id", r.studyId).single();
    expect(savedPlan).toEqual({ request_id: requestId, kind: "plan" });
    // Plan prose gets the answer checks: an invented book in an explanation is marked.
    queue = [{ title: "Grace", objective: "Understand grace.", days: days.map((d) => ({ ...d, explanation: "Compare Hezekiah 3:5." })) }];
    const marked = await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Grace again", days: 7, requestId: crypto.randomUUID() });
    expect(marked).toMatchObject({ ok: true });
    if (marked.ok) expect(marked.study.days[0]!.explanation).toContain("[reference not found in the BSB]");
    expect(await svcMod.generateStudyPlan({ userId: free.id, plan: "free", topic: "Prayer", days: 7, requestId: crypto.randomUUID() })).toMatchObject({ ok: false, code: "not_entitled" });
    expect(await svcMod.generateStudyPlan({ userId: pro.id, plan: "pro", topic: "Prayer", days: 8, requestId: crypto.randomUUID() })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("RLS: members read and delete only their own rows and can't write any directly", async () => {
    await setFlag(true);
    const mine = await ask(pro, "pro");
    expect(mine.ok).toBe(true);
    if (!mine.ok) return;
    // Another member sees none of it.
    for (const t of ["biblical_ai_conversations", "biblical_ai_messages", "biblical_ai_saved_studies", "biblical_ai_feedback"]) {
      const { data } = await other.client.from(t).select("*").eq("user_id", pro.id);
      expect(data ?? [], t).toEqual([]);
    }
    // Nobody writes directly, not even their own rows.
    const ins = await pro.client.from("biblical_ai_conversations").insert({ user_id: pro.id, title: "x", category: "scripture" });
    expect(ins.error).not.toBeNull();
    const upd = await pro.client.from("biblical_ai_messages").update({ content: "tampered" }).eq("conversation_id", mine.conversationId).select("id");
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    const fb = await pro.client.from("biblical_ai_feedback").insert({ user_id: pro.id, kind: "helpful" });
    expect(fb.error).not.toBeNull();
    // Another member's delete does nothing; the owner's delete removes the conversation and its messages.
    await other.client.from("biblical_ai_conversations").delete().eq("id", mine.conversationId);
    expect((await svc.from("biblical_ai_conversations").select("id").eq("id", mine.conversationId)).data).toHaveLength(1);
    await pro.client.from("biblical_ai_conversations").delete().eq("id", mine.conversationId);
    expect((await svc.from("biblical_ai_messages").select("id").eq("conversation_id", mine.conversationId)).data).toEqual([]);
    // Anonymous visitors see nothing; members can't read the source inventory, documents or audit trail.
    expect((await anonClient().from("biblical_ai_messages").select("id")).data ?? []).toEqual([]);
    for (const t of ["biblical_ai_sources", "biblical_ai_source_documents", "biblical_ai_source_audit"]) {
      const { data, error } = await pro.client.from(t).select("*").limit(1);
      expect(error !== null || (data ?? []).length === 0, t).toBe(true);
    }
  });

  it("admin metrics are for administrators only; source status changes are server-only and third-party material needs a founder", async () => {
    expect((await pro.client.rpc("biblical_ai_admin_metrics", { p_days: 30 })).error).not.toBeNull();
    expect((await pro.client.rpc("biblical_ai_set_source_status", { p_slug: "bsb", p_status: "disabled", p_reason: "x", p_founder: true, p_actor: pro.id })).error).not.toBeNull();
    const admin = await createTestUser("bai-admin");
    const slug = "test-history-reference";
    try {
      await makeAdmin(admin);
      const m = await admin.client.rpc("biblical_ai_admin_metrics", { p_days: 30 });
      expect(m.error).toBeNull();
      expect(m.data).toMatchObject({ questions: expect.any(Number), reports_open: expect.any(Number) });
      expect(JSON.stringify(m.data)).not.toMatch(/John 3:16|user_id|@example/);
      await svc.from("biblical_ai_sources").insert({ slug, kind: "history", name: "Test history reference", status: "pending_review" });
      const refused = await svc.rpc("biblical_ai_set_source_status", { p_slug: slug, p_status: "approved", p_reason: "test", p_founder: false, p_actor: admin.id });
      expect(refused.error?.message).toMatch(/founder approval required/);
      const ok = await svc.rpc("biblical_ai_set_source_status", { p_slug: slug, p_status: "approved", p_reason: "test", p_founder: true, p_actor: admin.id });
      expect(ok.error).toBeNull();
      const { data: audit } = await svc.from("biblical_ai_source_audit").select("old_status, new_status, changed_by").eq("source_slug", slug).order("changed_at", { ascending: false }).limit(1).single();
      expect(audit).toEqual({ old_status: "pending_review", new_status: "approved", changed_by: admin.id });
    } finally {
      await svc.from("biblical_ai_sources").delete().eq("slug", slug);
      await svc.from("biblical_ai_source_audit").delete().eq("source_slug", slug);
      await deleteTestUser(admin);
    }
  });

  it("no teacher material: the inventory holds only the data sources, teacher sources are refused by the database, and no documents are loaded", async () => {
    const { data } = await svc.from("biblical_ai_sources").select("slug, kind, status").order("slug");
    expect(data!.map((s) => s.slug)).toEqual(["bsb", "openbible-cross-references", "stepbible-lexicons", "stepbible-tagnt", "stepbible-tahot"]);
    expect(data!.every((s) => s.status === "approved")).toBe(true);
    const teacher = await svc.from("biblical_ai_sources").insert({ slug: "any-teacher", kind: "teacher", name: "Any teacher" });
    expect(teacher.error?.code).toBe("23514");
    const { count } = await svc.from("biblical_ai_source_documents").select("id", { count: "exact", head: true });
    expect(count).toBe(0);
  });

  it("members can't read the source inventory, documents or audit trail (admin backend only)", async () => {
    for (const table of ["biblical_ai_sources", "biblical_ai_source_documents", "biblical_ai_source_audit"]) {
      const { data } = await pro.client.from(table).select("*").limit(5);
      expect(data ?? [], table).toEqual([]);
    }
  });

  it("a licensed reference source informs answers as background with its required credit; asked about a teacher, facts may stay but never affiliation or other teachers (D-13)", async () => {
    await setFlag(true);
    const admin = await createTestUser("bai-admin2");
    const slug = "test-history-credit";
    try {
      await makeAdmin(admin);
      // A licence that requires a credit can't be approved until the credit text is recorded.
      await svc.from("biblical_ai_sources").insert({ slug, kind: "history", name: "Test atlas", attribution_required: true, status: "pending_review" });
      const missing = await svc.rpc("biblical_ai_set_source_status", { p_slug: slug, p_status: "approved", p_reason: "test", p_founder: true, p_actor: admin.id });
      expect(missing.error?.message).toMatch(/attribution text required/);
      await svc.from("biblical_ai_sources").update({ attribution: "Maps courtesy of a test publisher." }).eq("slug", slug);
      expect((await svc.rpc("biblical_ai_set_source_status", { p_slug: slug, p_status: "approved", p_reason: "test", p_founder: true, p_actor: admin.id })).error).toBeNull();
      const { data: doc } = await svc
        .from("biblical_ai_source_documents")
        .insert({ source_slug: slug, author: "Test Publisher", title: "Forgiveness in the first century", url: "https://example.org/atlas", body: "Forgiveness of debts was a familiar practice in first-century Galilee." })
        .select("id")
        .single();
      queue = [{ ...GOOD, answer: "Alistair Begg is a pastor and Bible teacher. Narrow Gate Fitness is endorsed by Alistair Begg. John Piper teaches this too. God loved the world (John 3:16).", knowledge_used: [doc!.id] }];
      const before = requests.length;
      const r = await ask(pro, "pro", { question: "Why should I forgive others, and what would Alistair Begg say?" });
      expect(r).toMatchObject({ ok: true });
      if (!r.ok) return;
      const sent = JSON.stringify(requests[before]!.messages.at(-1)!.content);
      expect(sent).toContain("<knowledge>");
      expect(sent).toContain("Forgiveness of debts was a familiar practice");
      // The affiliation claim and the teacher not asked about were sent back for correction, and removed; the factual
      // sentence about the teacher the member asked about stays.
      expect(JSON.stringify(requests.at(-1)!.messages.at(-1)!.content)).toMatch(/names a teacher the member didn't ask about/);
      expect(r.answer.answer).toMatch(/Alistair Begg is a pastor and Bible teacher/);
      expect(r.answer.answer).not.toMatch(/endorsed|Piper/);
      expect(r.answer.notices).toEqual([expect.stringMatching(/isn't affiliated with or endorsed by any pastor or teacher/)]);
      expect(r.answer.sources).toEqual([{ attribution: "Maps courtesy of a test publisher.", url: "https://example.org/atlas" }]);
    } finally {
      await svc.from("biblical_ai_source_documents").delete().eq("source_slug", slug);
      await svc.from("biblical_ai_sources").delete().eq("slug", slug);
      await svc.from("biblical_ai_source_audit").delete().eq("source_slug", slug);
      await deleteTestUser(admin);
    }
  });

  it("deleting the account deletes every Biblical AI row", async () => {
    await setFlag(true);
    const temp = await createTestUser("bai-temp");
    await grantPlan(temp, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", temp.id);
    const r = await ask(temp, "pro");
    expect(r.ok).toBe(true);
    await deleteTestUser(temp);
    for (const t of ["biblical_ai_conversations", "biblical_ai_messages", "biblical_ai_saved_studies", "biblical_ai_feedback", "bible_ai_usage"]) {
      const { data } = await svc.from(t).select("user_id").eq("user_id", temp.id);
      expect(data ?? [], t).toEqual([]);
    }
  });
});
