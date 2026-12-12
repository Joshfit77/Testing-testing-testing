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

  it("a study request whose message or earlier turn shows a crisis carries the fixed guidance, in the study and the conversation (AI-1)", async () => {
    await svc.from("feature_flags").update({ enabled: true }).eq("key", "biblical_ai");
    await grantPlan(member, "pro");
    await svc.from("profiles").update({ ai_data_consent_at: new Date().toISOString() }).eq("id", member.id);
    signedIn = member.client;
    const { generateStudyAction, screenStudyRequestAction } = await import("@/server/actions/biblical-ai");
    // The topic taken from the message is "prayer"; the crisis is only in the rest of the message.
    const message = "I took 40 pills an hour ago. Create a 7-day study on prayer";
    expect(await screenStudyRequestAction({ message, conversationId: null })).toEqual({ crisis: true });
    const r = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: null, message });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.study.safety).toMatch(/^This may be a medical emergency\. Call emergency services now/);
    const { data: saved } = await svc.from("biblical_ai_saved_studies").select("content").eq("id", r.studyId).single();
    expect((saved!.content as { plan: { safety?: string } }).plan.safety).toBe(r.study.safety);
    const { data: rows } = await svc.from("biblical_ai_messages").select("role, answer").eq("conversation_id", r.conversationId!).order("created_at");
    expect(rows![1]!.answer).toEqual({ kind: "study", study: { id: r.studyId, title: "Learning to pray", days: 7, safety: r.study.safety } });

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
    expect(await screenStudyRequestAction({ message: ordinary, conversationId: mine })).toEqual({ crisis: true });
    expect(await screenStudyRequestAction({ message: ordinary, conversationId: theirs })).toEqual({ crisis: false });
    const inMine = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: mine, message: ordinary });
    expect(inMine.ok && inMine.study.safety).toMatch(/^If you or someone else is in danger or thinking about suicide/);
    const inTheirs = await generateStudyAction({ topic: "prayer", days: 7, requestId: crypto.randomUUID(), conversationId: theirs, message: ordinary });
    expect(inTheirs).toMatchObject({ ok: true });
    expect(inTheirs.ok && inTheirs.study.safety).toBeFalsy();
  });
});
