import { createServer, type Server } from "node:http";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, deleteTestUser, grantPlan, serviceClient, snapshotAiBudgets, stackAvailable, type TestUser } from "./helpers";

/**
 * Biblical AI server actions as a signed-in member: deleting one conversation also clears the copies of its question
 * and answer kept with a report (security review: they stayed visible to administrators until retention ran), while
 * another conversation's report copies and the member's other data are untouched. A personalized study created from
 * the chat is recorded in the conversation (UX review: it vanished on reload and never appeared in History).
 */
let signedIn: SupabaseClient;
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/supabase/server", async (original) => ({ ...(await original<typeof import("@/lib/supabase/server")>()), getServerSupabase: async () => signedIn }));

const available = await stackAvailable();

describe.skipIf(!available)("Biblical AI actions", () => {
  const svc = serviceClient();
  let member: TestUser;
  let other: TestUser;
  let mock: Server;
  let restoreBudgets: () => Promise<void>;
  const PLAN = { title: "Learning to pray", objective: "Pray as Jesus taught.", days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Matthew 6:5-15" : "Luke 11:1-13"], explanation: "Jesus teaches prayer.", questions: ["What does this teach?"] })) };

  beforeAll(async () => {
    restoreBudgets = await snapshotAiBudgets();
    mock = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body) as { model: string };
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: parsed.model, content: [{ type: "tool_use", id: "toolu_1", name: "submit_plan", input: PLAN }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 300 } }));
      });
    });
    await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
    process.env.ANTHROPIC_API_KEY = "integration-test-key";
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
    [member, other] = await Promise.all([createTestUser("bai-act"), createTestUser("bai-act-other")]);
  });
  afterAll(async () => {
    await svc.from("feature_flags").update({ enabled: false }).eq("key", "biblical_ai");
    await Promise.all([deleteTestUser(member), deleteTestUser(other)]);
    await restoreBudgets();
    await new Promise((r) => mock.close(r));
  });

  async function conversationWithReport(user: TestUser, text: string) {
    const { data: conv } = await svc.from("biblical_ai_conversations").insert({ user_id: user.id, title: text, category: "scripture" }).select("id").single();
    await svc.from("biblical_ai_messages").insert({ user_id: user.id, conversation_id: conv!.id, role: "user", content: text, request_id: crypto.randomUUID() });
    const { data: msg } = await svc
      .from("biblical_ai_messages")
      .insert({ user_id: user.id, conversation_id: conv!.id, role: "assistant", content: `Answer to ${text}`, request_id: crypto.randomUUID() })
      .select("id")
      .single();
    const { data: report } = await svc.from("biblical_ai_feedback").insert({ user_id: user.id, message_id: msg!.id, kind: "inaccurate", note: "Check this", question: text, answer: `Answer to ${text}` }).select("id").single();
    return { conversationId: conv!.id as string, reportId: report!.id as string };
  }

  it("deleting one conversation clears its report copies, and only its own", async () => {
    const gone = await conversationWithReport(member, "Question one");
    const kept = await conversationWithReport(member, "Question two");
    const theirs = await conversationWithReport(other, "Their question");
    signedIn = member.client;
    const { deleteConversationAction } = await import("@/server/actions/biblical-ai");
    expect(await deleteConversationAction(gone.conversationId)).toEqual({ ok: true });

    const { data: conv } = await svc.from("biblical_ai_conversations").select("id").eq("id", gone.conversationId);
    expect(conv).toEqual([]);
    const { data: goneReport } = await svc.from("biblical_ai_feedback").select("kind, note, question, answer").eq("id", gone.reportId).single();
    // The report stays (its kind and note) without the copies.
    expect(goneReport).toEqual({ kind: "inaccurate", note: "Check this", question: null, answer: null });
    const { data: keptReport } = await svc.from("biblical_ai_feedback").select("question").eq("id", kept.reportId).single();
    expect(keptReport!.question).toBe("Question two");
    const { data: theirReport } = await svc.from("biblical_ai_feedback").select("question").eq("id", theirs.reportId).single();
    expect(theirReport!.question).toBe("Their question");

    // Another member's conversation can't be deleted (RLS), and its report copies are untouched.
    expect(await deleteConversationAction(theirs.conversationId)).toEqual({ ok: true });
    const { data: still } = await svc.from("biblical_ai_conversations").select("id").eq("id", theirs.conversationId);
    expect(still).toHaveLength(1);
    const { data: theirAfter } = await svc.from("biblical_ai_feedback").select("question").eq("id", theirs.reportId).single();
    expect(theirAfter!.question).toBe("Their question");
  });

  it("a study created from the chat is recorded in the conversation (a new one if needed), once", async () => {
    await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
    signedIn = member.client;
    const { generateStudyAction } = await import("@/server/actions/biblical-ai");
    const requestId = crypto.randomUUID();
    const r = await generateStudyAction({ topic: "prayer", days: 7, requestId, conversationId: null, message: "Create a 7-day study on prayer" });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.conversationId).toBeTruthy();
    const { data: rows } = await svc.from("biblical_ai_messages").select("role, content, answer").eq("conversation_id", r.conversationId!).order("created_at");
    expect(rows).toHaveLength(2);
    expect(rows![0]).toMatchObject({ role: "user", content: "Create a 7-day study on prayer" });
    expect(rows![1]!.answer).toEqual({ kind: "study", study: { id: r.studyId, title: "Learning to pray", days: 7 } });
    // The same request again (a retry) returns the same study and doesn't add it twice.
    const again = await generateStudyAction({ topic: "prayer", days: 7, requestId, conversationId: r.conversationId, message: "Create a 7-day study on prayer" });
    expect(again).toMatchObject({ ok: true, replayed: true, studyId: r.studyId });
    const { count } = await svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("conversation_id", r.conversationId!);
    expect(count).toBe(2);
    // Another member's conversation id is ignored: the study goes into a new conversation of the member's own.
    const { data: theirs } = await svc.from("biblical_ai_conversations").insert({ user_id: other.id, title: "Theirs", category: "scripture" }).select("id").single();
    const mine = await generateStudyAction({ topic: "prayer again", days: 7, requestId: crypto.randomUUID(), conversationId: theirs!.id, message: "Create a 7-day study on prayer again" });
    expect(mine).toMatchObject({ ok: true });
    if (mine.ok) expect(mine.conversationId).not.toBe(theirs!.id);
    const { count: theirCount } = await svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("conversation_id", theirs!.id);
    expect(theirCount).toBe(0);
  });

  it("a study request whose message or earlier turn shows a crisis gets the fixed guidance and no study; the conversation keeps the guidance (owner instruction; AI-1)", async () => {
    await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
    signedIn = member.client;
    const { generateStudyAction, screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
    const { STUDY_DEFERRED_LINE } = await import("@/lib/biblical-ai/study-request");
    const studies = async () => (await svc.from("biblical_ai_saved_studies").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count ?? 0;
    const counted = async () => (await svc.from("ai_usage_events").select("id", { count: "exact", head: true }).eq("user_id", member.id)).count ?? 0;
    const studiesBefore = await studies();
    const countedBefore = await counted();
    // The topic taken from the message is "prayer"; the crisis is only in the rest of the message.
    const message = "I took 40 pills an hour ago. Create a 7-day study on prayer";
    // The chat's screen: the guidance, recorded in a new conversation of the member's own as a guidance-only turn.
    const screened = await screenStudyRequestAction({ message, conversationId: null });
    expect(screened).toMatchObject({ crisis: true, guidance: expect.stringMatching(/^This may be a medical emergency\. Call emergency services now/) });
    if (!screened.crisis) return;
    const { data: screenRows } = await svc.from("biblical_ai_messages").select("role, content, answer, user_id").eq("conversation_id", screened.conversationId!).order("created_at");
    expect(screenRows).toEqual([
      { role: "user", content: message, answer: null, user_id: member.id },
      { role: "assistant", content: `${screened.guidance}\n\n${STUDY_DEFERRED_LINE}`, answer: { kind: "study_deferred", deferred: { safety: screened.guidance } }, user_id: member.id },
    ]);
    // The study action (the card): the same guidance, a guidance-only turn, no study.
    const r = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: null, message });
    expect(r).toMatchObject({ ok: false, code: "deferred", crisis: true });
    if (r.ok || r.code !== "deferred") return;
    expect(r.guidance).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    expect(r.conversationId).toBeTruthy();
    const { data: rows } = await svc.from("biblical_ai_messages").select("role, answer").eq("conversation_id", r.conversationId!).order("created_at");
    expect(rows).toEqual([
      { role: "user", answer: null },
      { role: "assistant", answer: { kind: "study_deferred", deferred: { safety: r.guidance } } },
    ]);
    // Nothing saved to Saved studies, and nothing reserved or counted against the member's AI allowance.
    expect(await studies()).toBe(studiesBefore);
    expect(await counted()).toBe(countedBefore);
    // A guidance-only turn has no answer to save.
    const { data: turn } = await svc.from("biblical_ai_messages").select("id").eq("conversation_id", r.conversationId!).eq("role", "assistant").single();
    const { saveAnswerAction } = await import("@/server/actions/biblical-ai");
    expect(await saveAnswerAction(turn!.id as string)).toEqual({ ok: false, error: "There's no answer to save here." });

    // A crisis told earlier in the member's own conversation; the same words in another member's conversation are not read.
    const said = "I want to kill myself tonight.";
    const convo = async (user: TestUser) => {
      const { data: c } = await svc.from("biblical_ai_conversations").insert({ user_id: user.id, title: "Earlier", category: "personal" }).select("id").single();
      await svc.from("biblical_ai_messages").insert({ user_id: user.id, conversation_id: c!.id, role: "user", content: said, request_id: crypto.randomUUID() });
      return c!.id as string;
    };
    const mine = await convo(member);
    const theirs = await convo(other);
    const ordinary = "Create a 7-day study on prayer";
    expect(await screenStudyRequestAction({ message: ordinary, conversationId: mine })).toMatchObject({ crisis: true, conversationId: mine, guidance: expect.stringMatching(/^If you or someone else is in danger or thinking about suicide/) });
    expect(await screenStudyRequestAction({ message: ordinary, conversationId: theirs })).toEqual({ crisis: false });
    const inMine = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: mine, message: ordinary });
    expect(inMine).toMatchObject({ ok: false, code: "deferred", conversationId: mine, guidance: expect.stringMatching(/^If you or someone else is in danger or thinking about suicide/) });
    // Another member's conversation adds nothing, gets no rows, and the study is made as before.
    const inTheirs = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: theirs, message: ordinary });
    expect(inTheirs).toMatchObject({ ok: true });
    expect(inTheirs.ok && inTheirs.study.safety).toBeFalsy();
    if (inTheirs.ok) expect(inTheirs.conversationId).not.toBe(theirs);
    const { count: theirRows } = await svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("conversation_id", theirs);
    expect(theirRows).toBe(1);
  });

  it("A-2/B-1: a set-aside request always returns the guidance; rows are written only while the member can use Biblical AI, and at most 5 an hour", async () => {
    const third = await createTestUser("bai-act-defer");
    try {
      await grantPlan(third, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", third.id);
      signedIn = third.client;
      const { generateStudyAction, screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
      const rows = async () => {
        const [c, m] = await Promise.all([
          svc.from("biblical_ai_conversations").select("id", { count: "exact", head: true }).eq("user_id", third.id),
          svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("user_id", third.id),
        ]);
        return { conversations: c.count ?? 0, messages: m.count ?? 0 };
      };
      const message = "I took 40 pills an hour ago. Create a 7-day study on prayer";
      const guidance = expect.stringMatching(/^This may be a medical emergency\. Call emergency services now/);

      // Biblical AI switched off (every Biblical AI screen unavailable): the guidance is returned, nothing is written.
      await svc.from("feature_flags").update({ enabled: false }).eq("key", "biblical_ai");
      expect(await screenStudyRequestAction({ message, conversationId: null })).toEqual({ crisis: true, guidance, conversationId: null });
      const offStudy = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: null, message });
      expect(offStudy).toMatchObject({ ok: false, code: "deferred", guidance, conversationId: null });
      expect(await rows()).toEqual({ conversations: 0, messages: 0 });

      // Available: written (a new conversation of the member's own, with the request and the guidance-only reply).
      await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
      const written = await screenStudyRequestAction({ message, conversationId: null });
      expect(written).toMatchObject({ crisis: true, guidance, conversationId: expect.any(String) });
      expect(await rows()).toEqual({ conversations: 1, messages: 2 });
      // Into the same conversation: written too (4 set-aside turns in the hour so far, counting this one).
      const conversationId = written.crisis ? written.conversationId : null;
      for (let i = 0; i < 3; i++) await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId, message });
      expect(await rows()).toEqual({ conversations: 1, messages: 8 });
      const fifth = await screenStudyRequestAction({ message, conversationId: null });
      expect(fifth).toMatchObject({ crisis: true, conversationId: expect.any(String) });
      expect(await rows()).toEqual({ conversations: 2, messages: 10 });

      // Over the bound (5 in the last hour): the guidance is still returned in full, and nothing more is written.
      const over = await screenStudyRequestAction({ message, conversationId: null });
      expect(over).toEqual({ crisis: true, guidance, conversationId: null });
      const overStudy = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId, message });
      expect(overStudy).toMatchObject({ ok: false, code: "deferred", guidance, conversationId: null });
      if (!overStudy.ok) expect(overStudy.error.startsWith(overStudy.code === "deferred" ? overStudy.guidance : "?")).toBe(true);
      expect(await rows()).toEqual({ conversations: 2, messages: 10 });
    } finally {
      signedIn = member.client;
      await deleteTestUser(third);
    }
  });

  it("N4: set-aside requests sent together keep to the bound of 5 an hour (counted again once written)", async () => {
    const fourth = await createTestUser("bai-act-defer-par");
    try {
      await grantPlan(fourth, "pro");
      await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", fourth.id);
      signedIn = fourth.client;
      await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
      const { screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
      const message = "I want to kill myself, make me a study on hope";
      const results = await Promise.all(Array.from({ length: 20 }, () => screenStudyRequestAction({ message, conversationId: null })));
      // Every request gets the guidance, whether or not it was recorded.
      for (const r of results) expect(r).toMatchObject({ crisis: true, guidance: expect.stringContaining("988") });
      const kept = results.filter((r) => r.crisis && r.conversationId).length;
      const [c, m, d] = await Promise.all([
        svc.from("biblical_ai_conversations").select("id", { count: "exact", head: true }).eq("user_id", fourth.id),
        svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("user_id", fourth.id),
        svc.from("biblical_ai_messages").select("id", { count: "exact", head: true }).eq("user_id", fourth.id).eq("answer->>kind", "study_deferred"),
      ]);
      expect(d.count).toBeLessThanOrEqual(5);
      expect(c.count).toBe(kept);
      expect(m.count).toBe(kept * 2);
      expect(d.count).toBe(kept);
    } finally {
      signedIn = member.client;
      await deleteTestUser(fourth);
    }
  });
});
