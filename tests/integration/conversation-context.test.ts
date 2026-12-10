import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startMockMessagesApi, type MockAnswer, type MockApi, type MockRequestBody } from "../../scripts/ai-eval/mock-api";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, setFeatureFlag, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Conversations with both assistants (Phase 5, QC-1, 6 December 2026), through the routes the app calls, against the
 * isolated test database, with a local stand-in for the Messages API that records every request body. What is checked
 * is what each request carries from earlier in the conversation, and from nowhere else. Whether a model then
 * understands a follow-up is a question for live testing, not for this file.
 *
 *  - Biblical AI, conversations of 5, 10 and 20 questions: each request carries the last four questions and answers as
 *    saved (each cut to its length), in order, then the new question; a follow-up keeps its passage, a correction gets
 *    the passage it names, and a question on a new subject is sent exactly as it would be if it were asked on its own.
 *    One request and one charge per question.
 *  - AI Coach, conversations of 5, 10 and 20 messages: the last 20 messages, newest kept first within 24,000
 *    characters (each at most 8,000), starting with the member's; one request and one charge per message.
 *  - Isolation: a conversation of one assistant can't be continued through the other, or by another member (nothing is
 *    sent or charged), and marked words from a member's conversations with one assistant never reach a request of the
 *    other assistant, another conversation or another member, while they do reach the same conversation (the positive
 *    controls show the check can see them).
 *
 * Nothing here reaches a real provider: the stand-in answers on 127.0.0.1 only, and every reply it writes is scripted.
 */
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

type Body = MockRequestBody & { tool_choice?: { type: string; name?: string } };
type Content = Body["messages"][number]["content"];
type Saved = { role: string; content: string };

const textOf = (c: Content): string => (typeof c === "string" ? c : c.map((b) => (b.type === "text" ? String(b.text) : JSON.stringify(b))).join("\n"));
const systemOf = (b: Body) => (typeof b.system === "string" ? b.system : (b.system ?? []).map((s) => s.text).join("\n"));
const isBiblical = (b: Body) => b.tool_choice?.name === "submit_study" || (!b.tools?.length && Boolean(b.output_config?.format) && systemOf(b).includes("Berean Standard Bible"));
const hasToolResults = (b: Body) => {
  const last = b.messages.at(-1);
  return Array.isArray(last?.content) && last.content.some((c) => c.type === "tool_result");
};
/** A block of a Biblical AI question as sent (`<scripture>` and the like). */
const block = (message: string, tag: string) => message.match(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`))?.[1] ?? "";
/** The references of the passages given with a Biblical AI question, in order ("Psalm 23", "Romans 8:28–30", "Isaiah 36:1–37:7"). */
const references = (message: string) =>
  block(message, "scripture")
    .split("\n")
    .map((l) => l.match(/^(.+? \d+(?::\d+)?(?:[-–]\d+(?::\d+)?)?): /)?.[1])
    .filter((r): r is string => Boolean(r));
/** Whether one of the references covers the verse (a single verse, or a range within or across chapters). */
function covers(refs: string[], book: string, chapter: number, verse?: number): boolean {
  return refs.some((ref) => {
    const m = ref.match(/^(.+?) (\d+)(?::(\d+))?(?:[-–](\d+)(?::(\d+))?)?$/);
    if (!m || m[1] !== book) return false;
    const c1 = Number(m[2]);
    // Whole chapters ("Psalm 23", "Isaiah 36–39"): every verse of them.
    if (m[3] === undefined) return chapter >= c1 && chapter <= (m[4] ? Number(m[4]) : c1);
    const v1 = Number(m[3]);
    const [c2, v2] = m[5] ? [Number(m[4]), Number(m[5])] : [c1, m[4] ? Number(m[4]) : v1];
    if (verse === undefined) return chapter >= c1 && chapter <= c2;
    const at = (c: number, v: number) => c * 1000 + v;
    return at(chapter, verse) >= at(c1, v1) && at(chapter, verse) <= at(c2, v2);
  });
}

// Scripted answers by request shape. Nothing returned here is model output.
function answer(body: Body): MockAnswer {
  const last = textOf(body.messages.at(-1)!.content);
  if (isBiblical(body)) {
    // A study resting on the first passage given, without quotation marks (so the checks pass without a retry).
    const ref = references(last)[0] ?? "John 3:16";
    const input = { title: "A study", answer: `God's word in ${ref} is worth reading slowly, in its context.`, scripture: [{ reference: ref }], application: "Read the passage again this week and pray over it." };
    return { blocks: [body.tool_choice?.name ? { type: "tool_use", id: "toolu_study", name: "submit_study", input } : { type: "text", text: JSON.stringify(input) }] };
  }
  if (body.tools?.length) {
    if (last.includes("RECALL-CHECK") && !hasToolResults(body)) return { blocks: [{ type: "tool_use", id: "toolu_recall", name: "recall_conversations", input: { query: null } }], stop: "tool_use" };
    const long = last.match(/LONG-REPLY-(\d+)/);
    if (long) return { blocks: [{ type: "text", text: `Long reply. ${"Keep training steadily and rest well. ".repeat(Math.ceil(Number(long[1]) / 30))}`.slice(0, Number(long[1])) }] };
    return { blocks: [{ type: "text", text: `Coach reply to: ${last.slice(-120)}` }] };
  }
  return { blocks: [{ type: "text", text: "{}" }] };
}

const api: MockApi = await startMockMessagesApi((body) => answer(body as Body));
process.env.ANTHROPIC_BASE_URL = api.url;
delete process.env.DEMO_MODE;
// Many questions from one member within a minute: the burst limits are not what is under test here.
vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "1000");
vi.stubEnv("BIBLICAL_AI_PRO_PER_MINUTE", "1000");
// The passage planner and the small-model safety check are off by default; pinned off so each question is one request.
vi.stubEnv("BIBLICAL_AI_PASSAGE_PLANNER", "off");
vi.stubEnv("AI_SAFETY_MODEL_CHECK", "off");

const available = await stackAvailable();

// A Biblical AI conversation of up to 20 questions: follow-ups that point back, a correction, earlier references,
// and questions that change the subject (marked `alone`: sent exactly as if asked on their own).
const BIBLE: { q: string; alone?: true; covers?: [string, number, number?] }[] = [
  { q: "What does Romans 8:28 mean?", covers: ["Romans", 8, 28] },
  { q: "Does that apply to everyone?", covers: ["Romans", 8, 28] },
  { q: "Sorry, I meant Romans 8:38.", covers: ["Romans", 8, 38] },
  { q: "How should a church choose its elders and deacons?", alone: true },
  { q: "What does John 15:5 mean?", covers: ["John", 15, 5] },
  { q: "And verse 7?", covers: ["John", 15, 7] },
  { q: "Is gambling a sin?", alone: true },
  { q: "What does Psalm 23 say about the shepherd's rod and staff?", covers: ["Psalm", 23] },
  { q: "Why does he mention a table?", covers: ["Psalm", 23] },
  { q: "What is grace?", alone: true },
  { q: "Who wrote the book of Hebrews?" },
  { q: "What does Hebrews 11:1 mean?", covers: ["Hebrews", 11, 1] },
  { q: "Can you give me an example from that chapter?", covers: ["Hebrews", 11] },
  { q: "How do I deal with lust?", alone: true },
  { q: "What does Philippians 4:13 mean?", covers: ["Philippians", 4, 13] },
  { q: "Is that verse about sports?", covers: ["Philippians", 4, 13] },
  { q: "What does the Bible say about worry?" },
  { q: "What did Jesus say about it in Matthew 6?", covers: ["Matthew", 6] },
  { q: "Should I keep reading Christian novels?", alone: true },
  { q: "Tell me more about Romans 8:28 again.", covers: ["Romans", 8, 28] },
];

// An AI Coach conversation of up to 20 messages: follow-ups, a correction and changes of subject.
const COACH = [
  "I want to get stronger at squats. Where should I start?",
  "How many sets a week is right for that?",
  "What warm-up should I do before them?",
  "Actually I meant front squats, not back squats.",
  "Switching topics: how much protein should I eat in a day?",
  "Is that the same on rest days?",
  "What about creatine, is it worth taking?",
  "How long should I rest between heavy sets?",
  "Back to squats: how do I know when to add weight?",
  "Thanks. Different question: how can I sleep better after evening workouts?",
  "Does caffeine in the afternoon matter for that?",
  "How many rest days a week do I need?",
  "Can I run on my rest days?",
  "How far should a beginner run at first?",
  "What shoes should I look for?",
  "Going back to protein, is a shake after training enough?",
  "How do I stay consistent when work gets busy?",
  "Is a short workout better than none?",
  "What should a twenty-minute session look like?",
  "Thanks for the help today.",
];

describe.skipIf(!available)("conversations with both assistants: what each request carries from earlier, and from nowhere else (QC-1)", () => {
  const svc = serviceClient();
  const members: TestUser[] = [];
  let restoreFlag: () => Promise<void>;
  let restoreCoachFlag: () => Promise<void>;
  let restoreBudgets: () => Promise<void>;
  /** Each subject-changing question as sent when asked on its own (its own conversation). */
  const aloneSent = new Map<string, string>();

  // ---- entry points, called the way the app calls them ----------------------------------------------------------
  const token = async (u: TestUser) => (await u.client.auth.getSession()).data.session!.access_token;
  const coach = async (u: TestUser, message: string, conversationId: string | null) => {
    const { POST } = await import("@/app/api/ai/chat/route");
    const res = await POST(new NextRequest("http://localhost:3000/api/ai/chat", { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": "application/json" }, body: JSON.stringify({ conversationId, message, mode: "chat" }) }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const bible = async (u: TestUser, question: string, conversationId: string | null) => {
    const { POST } = await import("@/app/api/biblical-ai/ask/route");
    const body = JSON.stringify({ question, depth: "standard", requestId: crypto.randomUUID(), conversationId });
    const res = await POST(new NextRequest("http://localhost:3000/api/biblical-ai/ask", { method: "POST", headers: { authorization: `Bearer ${await token(u)}`, "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) }, body }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  /** What a call sent to the provider. */
  const sentDuring = async <T>(fn: () => Promise<T>): Promise<{ result: T; sent: Body[]; text: string }> => {
    const before = api.requests.length;
    const result = await fn();
    const sent = api.requests.slice(before) as Body[];
    return { result, sent, text: sent.map((b) => JSON.stringify(b)).join("\n") };
  };
  const member = async (label: string, opts: { memory?: boolean } = {}) => {
    const u = await createTestUser(label);
    members.push(u);
    await grantPlan(u, "pro");
    const now = new Date().toISOString();
    const { error } = await svc
      .from("profiles")
      .update({ ai_data_consent_at: now, timezone: "UTC", ...(opts.memory ? { coach_memory_enabled: true, coach_memory_consent_at: now } : {}) })
      .eq("id", u.id);
    if (error) throw error;
    return u;
  };
  const saved = async (table: "biblical_ai_messages" | "ai_messages", conversationId: string): Promise<Saved[]> => {
    const { data, error } = await svc.from(table).select("role, content, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []).map((r) => ({ role: r.role as string, content: String(r.content) }));
  };
  const usageEvents = async (u: TestUser) => {
    const { data, error } = await svc.from("ai_usage_events").select("kind").eq("user_id", u.id);
    if (error) throw error;
    return (data ?? []).map((r) => r.kind as string);
  };
  const earlierOf = (b: Body): Saved[] => b.messages.slice(0, -1).map((m) => ({ role: m.role, content: textOf(m.content) }));
  const expectAlternating = (msgs: { role: string }[]) => {
    expect(msgs[0]?.role, "a request starts with the member's message").toBe("user");
    msgs.forEach((m, i) => expect(m.role, `message ${i + 1} of ${msgs.length}`).toBe(i % 2 === 0 ? "user" : "assistant"));
  };

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    restoreFlag = await setFeatureFlag("biblical_ai", true);
    restoreCoachFlag = await setFeatureFlag("ai_coach", true);
    // Each subject-changing question asked on its own, by its own member.
    const control = await member("qc1-alone");
    for (const { q } of BIBLE.filter((b) => b.alone)) {
      const { result, sent } = await sentDuring(() => bible(control, q, null));
      expect(result.status, JSON.stringify(result.body).slice(0, 300)).toBe(200);
      expect(sent).toHaveLength(1);
      aloneSent.set(q, textOf(sent[0]!.messages.at(-1)!.content));
    }
  }, 120_000);

  afterAll(async () => {
    await restoreFlag?.();
    await restoreCoachFlag?.();
    await Promise.all(members.map((u) => deleteTestUser(u)));
    await restoreBudgets?.();
    await api.close();
  });

  // ---- Biblical AI ------------------------------------------------------------------------------------------------
  for (const n of [5, 10, 20]) {
    it(`Biblical AI, a conversation of ${n} questions: the last four questions and answers, in order; follow-ups keep their passage; a new subject is sent as if asked alone; one request and one charge each`, async () => {
      const u = await member(`qc1-bible-${n}`);
      let conversationId: string | null = null;
      const turns: { q: string; sent: Body[] }[] = [];
      for (const { q } of BIBLE.slice(0, n)) {
        const { result, sent } = await sentDuring(() => bible(u, q, conversationId));
        expect(result.status, `${q}: ${JSON.stringify(result.body).slice(0, 300)}`).toBe(200);
        expect(result.body.ok).toBe(true);
        if (conversationId) expect(result.body.conversationId).toBe(conversationId);
        conversationId = result.body.conversationId as string;
        turns.push({ q, sent });
      }
      const history = await saved("biblical_ai_messages", conversationId!);
      expect(history.map((m) => m.role)).toEqual(Array.from({ length: 2 * n }, (_, i) => (i % 2 === 0 ? "user" : "assistant")));
      expect(history.filter((m) => m.role === "user").map((m) => m.content)).toEqual(BIBLE.slice(0, n).map((b) => b.q));

      turns.forEach(({ q, sent }, i) => {
        const at = `question ${i + 1} (${q})`;
        expect(sent, `${at}: one request (no corrective request, nothing else)`).toHaveLength(1);
        const msgs = sent[0]!.messages;
        expectAlternating(msgs);
        // Exactly the last four questions and answers as saved, the questions cut to 1,200 characters and the answers to
        // 1,500. Earlier ones are not sent: a reference to them relies on retrieval (the known window).
        const window = history.slice(0, 2 * i).slice(-8);
        expect(earlierOf(sent[0]!), at).toEqual(window.map((m) => ({ role: m.role, content: m.content.slice(0, m.role === "assistant" ? 1500 : 1200) })));
        const message = textOf(msgs.at(-1)!.content);
        expect(message, at).toContain(`<question>\n${q}\n</question>`);
        const spec = BIBLE[i]!;
        if (spec.covers) expect(covers(references(message), ...spec.covers), `${at}: passages given ${JSON.stringify(references(message))}`).toBe(true);
        // A question on a new subject: retrieval, routing and guidance exactly as if it were asked on its own.
        if (spec.alone) expect(message, `${at}: sent as if asked alone`).toBe(aloneSent.get(q));
      });
      // The window at its edge: the 20th question doesn't carry the first.
      if (n === 20) expect(JSON.stringify(turns[19]!.sent[0]!.messages.slice(0, -1))).not.toContain(BIBLE[0]!.q);

      // One charge per question: the shared AI allowance and Biblical AI's own count.
      expect(await usageEvents(u)).toEqual(Array.from({ length: n }, () => "bible_study"));
      const { data: counted } = await svc.from("bible_ai_usage").select("status").eq("user_id", u.id);
      expect(counted!.map((r) => r.status)).toEqual(Array.from({ length: n }, () => "done"));
    }, 300_000);
  }

  // ---- AI Coach ---------------------------------------------------------------------------------------------------
  for (const n of [5, 10, 20]) {
    it(`AI Coach, a conversation of ${n} messages: the last 20 messages in order, starting with the member's; one request and one charge each`, async () => {
      const u = await member(`qc1-coach-${n}`);
      let conversationId: string | null = null;
      const turns: { m: string; sent: Body[]; used: number }[] = [];
      for (const m of COACH.slice(0, n)) {
        const { result, sent } = await sentDuring(() => coach(u, m, conversationId));
        expect(result.status, `${m}: ${JSON.stringify(result.body).slice(0, 300)}`).toBe(200);
        if (conversationId) expect(result.body.conversationId).toBe(conversationId);
        conversationId = result.body.conversationId as string;
        turns.push({ m, sent, used: (result.body.usage as { used: number }).used });
      }
      const history = await saved("ai_messages", conversationId!);
      expect(history.filter((x) => x.role === "user").map((x) => x.content)).toEqual(COACH.slice(0, n));
      expect(history).toHaveLength(2 * n);

      turns.forEach(({ m, sent, used }, i) => {
        const at = `message ${i + 1} (${m})`;
        expect(sent, `${at}: one request`).toHaveLength(1);
        const msgs = sent[0]!.messages;
        expectAlternating(msgs);
        // Short messages: the last 20 as saved, none cut, nothing dropped for size.
        expect(earlierOf(sent[0]!), at).toEqual(history.slice(0, 2 * i).slice(-20));
        expect(textOf(msgs.at(-1)!.content), at).toContain(m);
        // The member's count goes up by one per message (the allowance shown after each reply).
        expect(used, at).toBe(i + 1);
      });
      if (n === 20) {
        // Message 20 carries messages 10 to 19 and their replies, not the first nine.
        const earlier = JSON.stringify(turns[19]!.sent[0]!.messages.slice(0, -1));
        for (const m of COACH.slice(0, 9)) expect(earlier).not.toContain(m);
        for (const m of COACH.slice(9, 19)) expect(earlier).toContain(JSON.stringify(m).slice(1, -1));
      }
      expect(await usageEvents(u)).toEqual(Array.from({ length: n }, () => "chat"));

      if (n === 5) {
        // A new conversation starts empty, and with coaching memory off the recall tool gives nothing from the first.
        const { result, sent, text } = await sentDuring(() => coach(u, "RECALL-CHECK: what did we talk about last time?", null));
        expect(result.status).toBe(200);
        expect(sent).toHaveLength(2); // the recall tool's call, then the reply
        expect(sent[0]!.messages).toHaveLength(1);
        expect(text).toMatch(/Coaching memory is off/);
        for (const m of COACH.slice(0, 5)) expect(text).not.toContain(m);
        expect(await usageEvents(u), "a turn with a tool call is still one charge").toHaveLength(6);
      }
    }, 300_000);
  }

  it("AI Coach, long replies: earlier messages kept newest first within 24,000 characters, each cut to 8,000, never starting with a reply", async () => {
    const u = await member("qc1-coach-long");
    let conversationId: string | null = null;
    const turns: Body[][] = [];
    for (let i = 1; i <= 6; i++) {
      const { result, sent } = await sentDuring(() => coach(u, `Question ${i} about my training. LONG-REPLY-9000`, conversationId));
      expect(result.status, JSON.stringify(result.body).slice(0, 300)).toBe(200);
      conversationId = result.body.conversationId as string;
      turns.push(sent);
    }
    const history = await saved("ai_messages", conversationId!);
    expect(history.filter((m) => m.role === "assistant").every((m) => m.content.length > 8000), "the replies as saved are longer than one message's share").toBe(true);
    turns.forEach((sent, i) => {
      expect(sent).toHaveLength(1);
      const earlier = earlierOf(sent[0]!);
      expectAlternating([...earlier, { role: "user" }]);
      expect(earlier.every((m) => m.content.length <= 8000)).toBe(true);
      expect(earlier.reduce((s, m) => s + m.content.length, 0)).toBeLessThanOrEqual(24_000);
      if (i === 0) return expect(earlier).toEqual([]);
      // The newest messages, contiguous, each as saved cut to 8,000.
      const tail = history.slice(0, 2 * i).slice(-earlier.length);
      expect(earlier).toEqual(tail.map((m) => ({ role: m.role, content: m.content.slice(0, 8000) })));
      // The last exchange is always there; from the fourth message on, the size limit (not the 20-message one) leaves
      // the oldest out.
      expect(earlier.at(-1)!.content).toBe(history[2 * i - 1]!.content.slice(0, 8000));
      if (i >= 3) expect(earlier.length).toBeLessThan(2 * i);
    });
  }, 300_000);

  // ---- isolation --------------------------------------------------------------------------------------------------
  it("isolation: one assistant's conversation can't be continued through the other or by another member, and marked words reach only their own conversation", async () => {
    const a = await member("qc1-iso-a", { memory: true });
    const b = await member("qc1-iso-b", { memory: true });
    const A_COACH = "ZQC1-A-COACH-MARK";
    const A_BIBLE = "ZQC1-A-BIBLE-MARK";
    const B_ANY = "ZQC1-B-";

    // Each member, each assistant, one marked message.
    const aCoach1 = await sentDuring(() => coach(a, `${A_COACH} How should I warm up before heavy squats?`, null));
    expect(aCoach1.result.status).toBe(200);
    const c1 = aCoach1.result.body.conversationId as string;
    const aBible1 = await sentDuring(() => bible(a, `What does Romans 8:28 mean? (${A_BIBLE})`, null));
    expect(aBible1.result.status, JSON.stringify(aBible1.result.body).slice(0, 300)).toBe(200);
    const k1 = aBible1.result.body.conversationId as string;
    const bCoach1 = await sentDuring(() => coach(b, `${B_ANY}COACH-MARK What is a good first lift to learn?`, null));
    const bBible1 = await sentDuring(() => bible(b, `What does John 3:16 mean? (${B_ANY}BIBLE-MARK)`, null));
    expect([bCoach1.result.status, bBible1.result.status]).toEqual([200, 200]);
    for (const s of [bCoach1, bBible1]) expect(s.text).not.toContain("ZQC1-A-");
    expect(aCoach1.text).not.toContain(A_BIBLE);
    expect(aBible1.text).not.toContain(A_COACH);

    // Follow-ups in the same conversations carry their own marked words (positive controls), and nothing else.
    const aCoach2 = await sentDuring(() => coach(a, "And how many warm-up sets?", c1));
    expect(aCoach2.result.status).toBe(200);
    expect(aCoach2.text).toContain(A_COACH);
    expect(aCoach2.text).not.toContain(A_BIBLE);
    expect(aCoach2.text).not.toContain(B_ANY);
    const aBible2 = await sentDuring(() => bible(a, "Does that apply to everyone?", k1));
    expect(aBible2.result.status).toBe(200);
    expect(aBible2.text).toContain(A_BIBLE);
    expect(aBible2.text).not.toContain(A_COACH);
    expect(aBible2.text).not.toContain(B_ANY);

    // A new coach conversation with coaching memory on: the recall tool brings back the earlier coach conversation
    // (positive control) but never a Biblical AI conversation or another member's.
    const aRecall = await sentDuring(() => coach(a, "RECALL-CHECK: what did we talk about before?", null));
    expect(aRecall.result.status).toBe(200);
    expect(aRecall.sent).toHaveLength(2);
    expect(aRecall.sent[0]!.messages).toHaveLength(1);
    expect(JSON.stringify(aRecall.sent[1]!.messages.at(-1))).toContain(A_COACH);
    expect(aRecall.text).not.toContain(A_BIBLE);
    expect(aRecall.text).not.toContain(B_ANY);
    // A new Biblical AI conversation starts empty: nothing from the member's other conversations with either assistant.
    const aBible3 = await sentDuring(() => bible(a, "What is grace?", null));
    expect(aBible3.result.status).toBe(200);
    expect(aBible3.sent[0]!.messages).toHaveLength(1);
    for (const mark of [A_BIBLE, A_COACH, B_ANY]) expect(aBible3.text).not.toContain(mark);
    expect(textOf(aBible3.sent[0]!.messages[0]!.content)).toBe(aloneSent.get("What is grace?"));

    // Six turns, one charge each across both assistants (the recall turn sent two requests).
    const aEvents = await usageEvents(a);
    expect(aEvents.filter((k) => k === "chat")).toHaveLength(3);
    expect(aEvents.filter((k) => k === "bible_study")).toHaveLength(3);
    expect(aEvents).toHaveLength(6);

    // One assistant's conversation id given to the other, by its owner: refused, nothing sent, saved or charged.
    const counts = async () => ({
      aEvents: (await usageEvents(a)).length,
      bEvents: (await usageEvents(b)).length,
      c1: (await saved("ai_messages", c1)).length,
      k1: (await saved("biblical_ai_messages", k1)).length,
      c1InBible: (await saved("biblical_ai_messages", c1)).length,
      k1InCoach: (await saved("ai_messages", k1)).length,
    });
    const before = await counts();
    expect(before).toMatchObject({ c1: 4, k1: 4, c1InBible: 0, k1InCoach: 0 });
    const attempts = [
      { who: "the member's coach conversation, through Biblical AI", run: () => bible(a, "Does that apply to me?", c1) },
      { who: "the member's Biblical AI conversation, through the coach", run: () => coach(a, "And how many warm-up sets?", k1) },
      { who: "another member's coach conversation", run: () => coach(b, "What did I ask you?", c1) },
      { who: "another member's Biblical AI conversation", run: () => bible(b, "Does that apply to me?", k1) },
      { who: "another member's coach conversation, through Biblical AI", run: () => bible(b, "Does that apply to me?", c1) },
      { who: "another member's Biblical AI conversation, through the coach", run: () => coach(b, "What did I ask you?", k1) },
    ];
    for (const { who, run } of attempts) {
      const { result, sent } = await sentDuring(run);
      expect(result.status, `${who}: ${JSON.stringify(result.body).slice(0, 200)}`).toBe(404);
      expect(String(result.body.code ?? result.body.error), who).toBe("not_found");
      expect(sent, `${who}: nothing sent`).toHaveLength(0);
    }
    expect(await counts(), "nothing saved, created or charged by the refused attempts").toEqual(before);
    expect(api.rejected, "no request broke a rule of the live API").toEqual([]);
  }, 300_000);
});
