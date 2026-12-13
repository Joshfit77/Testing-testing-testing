"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import type { ValidatedAnswer } from "@/lib/biblical-ai/answer";
import { STUDY_DURATIONS } from "@/lib/biblical-ai/config";
import { STUDY_DEFERRED_LINE, type DeferredStudy } from "@/lib/biblical-ai/study-request";
import { getUserPlan, requireAdmin, requireUser } from "@/server/auth";
import { logError, logInfo } from "@/server/log";
import { memberAiAvailability, memberAiRelease } from "@/server/ai-release";
import { biblicalAiFlagOn, biblicalAiLimits, generateStudyPlan, studyRequestNeedsCare, type PlanResult } from "@/server/services/biblical-ai";

/*
 * Biblical AI actions. Every one checks the signed-in member on the server and touches only that member's rows
 * (members can read and delete their own rows under RLS; inserts and updates go through the service role here, always
 * filtered by the member's id). Nothing here calls the AI provider except generateStudyAction.
 */

type Result = { ok: true; id?: string } | { ok: false; error: string };
const OFF: Result = { ok: false, error: "Biblical AI isn't available." };
const id = z.string().uuid();

async function member(): Promise<{ userId: string } | null> {
  const user = await requireUser();
  if (!(await biblicalAiFlagOn()) && !(await memberAiRelease(user.id)).biblical) return null;
  return { userId: user.id };
}

export async function renameConversationAction(conversationId: string, title: string): Promise<Result> {
  const m = await member();
  if (!m) return OFF;
  const t = z.string().trim().min(1).max(120).safeParse(title);
  if (!id.safeParse(conversationId).success || !t.success) return { ok: false, error: "Enter a title of up to 120 characters." };
  const { data, error } = await getServiceSupabase().from("biblical_ai_conversations").update({ title: t.data, updated_at: new Date().toISOString() }).eq("id", conversationId).eq("user_id", m.userId).select("id");
  if (error) {
    logError("biblical_ai.rename", error);
    return { ok: false, error: "Couldn't rename it. Please try again." };
  }
  if (!data?.length) return { ok: false, error: "That conversation no longer exists." };
  revalidatePath("/faith/biblical-ai");
  return { ok: true };
}

/** Delete one conversation and its messages (RLS: the member's own only). Saved copies of its answers are kept. */
export async function deleteConversationAction(conversationId: string): Promise<Result> {
  const user = await requireUser();
  if (!id.safeParse(conversationId).success) return { ok: false, error: "Not found." };
  const supabase = await getServerSupabase();
  // Reports keep only their kind and note: the copies of this conversation's questions and answers go with it.
  const { data: answers } = await supabase.from("biblical_ai_messages").select("id").eq("conversation_id", conversationId).eq("role", "assistant");
  const answerIds = (answers ?? []).map((a) => a.id as string);
  if (answerIds.length) {
    const reports = await getServiceSupabase().from("biblical_ai_feedback").update({ question: null, answer: null }).eq("user_id", user.id).in("message_id", answerIds);
    if (reports.error) {
      logError("biblical_ai.delete_conversation_reports", reports.error);
      return { ok: false, error: "Couldn't delete it. Please try again." };
    }
  }
  const { error } = await supabase.from("biblical_ai_conversations").delete().eq("id", conversationId);
  if (error) {
    logError("biblical_ai.delete_conversation", error);
    return { ok: false, error: "Couldn't delete it. Please try again." };
  }
  revalidatePath("/faith/biblical-ai");
  return { ok: true };
}

/** Delete every Biblical AI conversation (saved studies are kept unless the member deletes them too). */
export async function deleteAllConversationsAction(): Promise<Result> {
  const user = await requireUser();
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("biblical_ai_conversations").delete().eq("user_id", user.id);
  if (error) return { ok: false, error: "Couldn't delete your history. Please try again." };
  // Reports keep only their kind and note: the copies of questions and answers go with the history.
  const reports = await getServiceSupabase().from("biblical_ai_feedback").update({ question: null, answer: null }).eq("user_id", user.id);
  if (reports.error) logError("biblical_ai.delete_all_reports", reports.error);
  revalidatePath("/faith/biblical-ai");
  return { ok: true };
}

/** Save an answer to the member's studies (a copy: deleting the conversation later keeps it). */
export async function saveAnswerAction(messageId: string, bookmarked = false): Promise<Result> {
  const m = await member();
  if (!m) return OFF;
  if (!id.safeParse(messageId).success) return { ok: false, error: "Not found." };
  const service = getServiceSupabase();
  const { data: msg } = await service.from("biblical_ai_messages").select("id, conversation_id, answer").eq("id", messageId).eq("user_id", m.userId).eq("role", "assistant").maybeSingle();
  if (!msg?.answer) return { ok: false, error: "That answer no longer exists." };
  // A personalized study recorded in the conversation is already in Saved studies; a request set aside for crisis
  // guidance has no answer to save.
  const kind = (msg.answer as { kind?: string }).kind;
  if (kind === "study") return { ok: false, error: "That study is already in your saved studies." };
  if (kind === "study_deferred") return { ok: false, error: "There's no answer to save here." };
  const { data: existing } = await service.from("biblical_ai_saved_studies").select("id").eq("user_id", m.userId).eq("message_id", messageId).maybeSingle();
  if (existing) {
    if (bookmarked) await service.from("biblical_ai_saved_studies").update({ bookmarked: true, updated_at: new Date().toISOString() }).eq("id", existing.id).eq("user_id", m.userId);
    return { ok: true, id: existing.id as string };
  }
  const answer = msg.answer as ValidatedAnswer;
  const { data, error } = await service
    .from("biblical_ai_saved_studies")
    .insert({ user_id: m.userId, kind: "answer", title: answer.title.slice(0, 120) || "Bible study", conversation_id: msg.conversation_id, message_id: messageId, content: { answer }, bookmarked })
    .select("id")
    .single();
  if (error || !data) {
    logError("biblical_ai.save", error);
    return { ok: false, error: "Couldn't save it. Please try again." };
  }
  revalidatePath("/faith/biblical-ai/saved");
  return { ok: true, id: data.id as string };
}

export async function updateSavedStudyAction(studyId: string, input: { note?: string | null; bookmarked?: boolean; title?: string }): Promise<Result> {
  const m = await member();
  if (!m) return OFF;
  const parsed = z.object({ note: z.string().max(4000).nullish(), bookmarked: z.boolean().optional(), title: z.string().trim().min(1).max(120).optional() }).safeParse(input);
  if (!id.safeParse(studyId).success || !parsed.success) return { ok: false, error: "Check what you entered." };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.note !== undefined) patch.note = parsed.data.note?.trim() || null;
  if (parsed.data.bookmarked !== undefined) patch.bookmarked = parsed.data.bookmarked;
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  const { data, error } = await getServiceSupabase().from("biblical_ai_saved_studies").update(patch).eq("id", studyId).eq("user_id", m.userId).select("id");
  if (error || !data?.length) return { ok: false, error: "Couldn't update it." };
  revalidatePath("/faith/biblical-ai/saved");
  return { ok: true };
}

/** Mark a day of a personalized study done or not done. */
export async function setStudyDayDoneAction(studyId: string, day: number, done: boolean): Promise<Result> {
  const m = await member();
  if (!m) return OFF;
  if (!id.safeParse(studyId).success || !Number.isInteger(day) || day < 1 || day > 90) return { ok: false, error: "Not found." };
  const service = getServiceSupabase();
  const { data: row } = await service.from("biblical_ai_saved_studies").select("completed_days, content").eq("id", studyId).eq("user_id", m.userId).eq("kind", "plan").maybeSingle();
  if (!row) return { ok: false, error: "That study no longer exists." };
  const total = ((row.content as { plan?: { durationDays?: number } }).plan?.durationDays ?? 0) as number;
  if (day > total) return { ok: false, error: "Not found." };
  const set = new Set<number>((row.completed_days as number[]) ?? []);
  if (done) set.add(day);
  else set.delete(day);
  const { error } = await service.from("biblical_ai_saved_studies").update({ completed_days: [...set].sort((a, b) => a - b), updated_at: new Date().toISOString() }).eq("id", studyId).eq("user_id", m.userId);
  if (error) return { ok: false, error: "Couldn't save your progress." };
  revalidatePath(`/faith/biblical-ai/studies/${studyId}`);
  return { ok: true };
}

export async function deleteSavedStudyAction(studyId: string): Promise<Result> {
  await requireUser();
  if (!id.safeParse(studyId).success) return { ok: false, error: "Not found." };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("biblical_ai_saved_studies").delete().eq("id", studyId);
  if (error) return { ok: false, error: "Couldn't delete it." };
  revalidatePath("/faith/biblical-ai/saved");
  return { ok: true };
}

/**
 * Report an answer (inaccurate, helpful or unhelpful). An inaccuracy report includes the question and the answer, so
 * the team can check it; the screen says so before it is sent.
 */
export async function reportAnswerAction(messageId: string, kind: "inaccurate" | "helpful" | "unhelpful", note: string | null): Promise<Result> {
  const m = await member();
  if (!m) return OFF;
  const parsed = z.object({ kind: z.enum(["inaccurate", "helpful", "unhelpful"]), note: z.string().max(1000).nullish() }).safeParse({ kind, note });
  if (!id.safeParse(messageId).success || !parsed.success) return { ok: false, error: "Check what you entered." };
  const service = getServiceSupabase();
  const { data: msg } = await service.from("biblical_ai_messages").select("id, conversation_id, content, request_id").eq("id", messageId).eq("user_id", m.userId).eq("role", "assistant").maybeSingle();
  if (!msg) return { ok: false, error: "That answer no longer exists." };
  // At most 20 reports a day per member (abuse guard).
  const { count } = await service.from("biblical_ai_feedback").select("id", { count: "exact", head: true }).eq("user_id", m.userId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if ((count ?? 0) >= 20) return { ok: false, error: "Thank you. You've sent the most reports allowed today." };
  let question: string | null = null;
  if (parsed.data.kind === "inaccurate" && msg.request_id) {
    const { data: q } = await service.from("biblical_ai_messages").select("content").eq("user_id", m.userId).eq("request_id", msg.request_id).eq("role", "user").maybeSingle();
    question = (q?.content as string | undefined)?.slice(0, 2000) ?? null;
  }
  const { error } = await service.from("biblical_ai_feedback").insert({
    user_id: m.userId,
    message_id: messageId,
    kind: parsed.data.kind,
    note: parsed.data.note?.trim() || null,
    question: parsed.data.kind === "inaccurate" ? question : null,
    answer: parsed.data.kind === "inaccurate" ? String(msg.content).slice(0, 24000) : null,
  });
  if (error) {
    logError("biblical_ai.report", error);
    return { ok: false, error: "Couldn't send it. Please try again." };
  }
  logInfo("biblical_ai.report", { kind: parsed.data.kind });
  return { ok: true };
}

/** Create a personalized Bible study (Pro). */
export async function generateStudyAction(input: { topic: string; days: number; passage?: string | null; requestId: string; conversationId?: string | null; message?: string | null }): Promise<PlanResult & { conversationId?: string | null }> {
  const user = await requireUser();
  const parsed = z
    .object({
      topic: z.string().trim().min(3).max(160),
      days: z.number().refine((d) => (STUDY_DURATIONS as readonly number[]).includes(d)),
      passage: z.string().max(60).nullish(),
      requestId: z.string().uuid(),
      conversationId: z.string().uuid().nullish(),
      message: z.string().trim().min(1).max(600).nullish(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid", error: "Choose a topic and a length." };
  const { conversationId, message } = parsed.data;
  // Bounded below the page's 180 s limit, so the provider call stops (and isn't counted) before the request is cut off.
  // The member's whole message and their earlier questions in the conversation are read for crisis signs, not only the
  // topic taken from the message (the service checks the conversation is the member's own).
  const result = await generateStudyPlan({ userId: user.id, plan: await getUserPlan(user.id), ...parsed.data, session: await getServerSupabase(), signal: AbortSignal.timeout(170_000) });
  // Set aside for an acute crisis (no study made): the guidance is always returned. Asked in the chat, the request and
  // the guidance alone become part of the conversation, so reopening it shows the guidance (recordDeferredInConversation
  // says when that is written).
  if (!result.ok && result.code === "deferred") return message ? { ...result, conversationId: await recordDeferredInConversation(user.id, conversationId ?? null, message, result.guidance) } : result;
  if (!result.ok) return result;
  revalidatePath("/faith/biblical-ai/saved");
  // Asked for in the chat: the request and the created study become part of the conversation (shown again when it is
  // reopened, and listed in History). A replay of the same request isn't recorded twice.
  if (message === undefined || message === null || result.replayed) return { ...result, conversationId: conversationId ?? null };
  const study = { id: result.studyId, title: result.study.title, days: result.study.durationDays, ...(result.study.safety ? { safety: result.study.safety } : {}) };
  return { ...result, conversationId: await recordInConversation(user.id, conversationId ?? null, message, { content: study.title.slice(0, 120) || "Personalized study", answer: { kind: "study", study } }) };
}

/**
 * Before a study request in the chat is offered for confirmation: do the member's words, or their earlier questions in
 * this conversation (their own only), tell of an acute crisis (acuteCrisisInExchange)? If they do, the study is set
 * aside (owner instruction, 12 December 2026): the fixed guidance (safetyTextFor, as for a question) is always returned
 * for the screen to show first, with a gentle line that the study can be asked for later, and the request and the
 * guidance alone are recorded in the member's conversation (recordDeferredInConversation says when). This is the same
 * for every member (on Free, or with no questions left, too). A crisis that is not acute (a study about suicide or
 * grief after one) is `care`: the screen offers the study to a member who can make one (it carries the guidance at its
 * top) and otherwise sends the message as a question, whose answer or refusal carries the guidance. Nothing is sent to
 * the AI or counted. generateStudyPlan reads the same again on the server, so nothing depends on the screen asking.
 */
export async function screenStudyRequestAction(input: { message: string; conversationId?: string | null }): Promise<{ crisis: false; care?: true } | { crisis: true; guidance: string; conversationId: string | null }> {
  const user = await requireUser();
  // Read apart, so an unreadable conversation id still leaves the message itself screened.
  const message = z.string().trim().min(1).safeParse(input?.message);
  if (!message.success) return { crisis: false };
  const conversation = id.safeParse(input.conversationId);
  const said = message.data.slice(0, 4000);
  const care = await studyRequestNeedsCare(user.id, said, conversation.success ? conversation.data : null);
  if (!care.crisis) return { crisis: false };
  if (!care.acute) return { crisis: false, care: true };
  return { crisis: true, guidance: care.safetyText, conversationId: await recordDeferredInConversation(user.id, conversation.success ? conversation.data : null, said, care.safetyText) };
}

/** At most this many set-aside study requests are recorded for one member in an hour (each may start a conversation). */
const DEFERRED_RECORDS_PER_HOUR = 5;

/**
 * A study request set aside for an acute crisis, recorded in the member's conversation: the guidance only, no study.
 * The caller returns the guidance whatever happens here. Rows are written (with the service role) only while the member
 * can use Biblical AI, by the rule the chat page itself uses (memberAiAvailability: the `biblical_ai` flag, the AI kill
 * switch, the live-AI rule and an AI provider), and at most DEFERRED_RECORDS_PER_HOUR times an hour (counted before
 * writing and again after, so requests sent together keep to it). Otherwise, or when
 * that can't be read, nothing is written and null is returned (no conversation). Before, any signed-in member could
 * write conversations and messages this way without limit, with every Biblical AI screen off.
 */
async function recordDeferredInConversation(userId: string, conversationId: string | null, message: string, guidance: string): Promise<string | null> {
  if (!(await deferredRecordsUnder(userId, DEFERRED_RECORDS_PER_HOUR))) return null;
  const deferred: DeferredStudy = { safety: guidance };
  const written = await writeInConversation(userId, conversationId, message.slice(0, 4000), { content: `${guidance}\n\n${STUDY_DEFERRED_LINE}`, answer: { kind: "study_deferred", deferred } });
  // Counted again once written, so requests sent together can't all pass the count above: a record that takes the
  // member over the bound is taken back (its messages, and its conversation if this request started it). Of requests
  // sent together, every one may be taken back, never more than the bound kept.
  if (written.messageIds.length && !(await deferredRecordsUnder(userId, DEFERRED_RECORDS_PER_HOUR + 1))) {
    await takeBack(userId, written);
    return null;
  }
  return written.id;
}

/** Whether Biblical AI is open to the member and they have fewer than `limit` set-aside turns recorded in the last hour. */
async function deferredRecordsUnder(userId: string, limit: number): Promise<boolean> {
  try {
    if (!(await memberAiAvailability(userId)).biblical) return false;
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count, error } = await getServiceSupabase()
      .from("biblical_ai_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("role", "assistant")
      .eq("answer->>kind", "study_deferred")
      .gte("created_at", since);
    if (error) throw error;
    return (count ?? limit) < limit;
  } catch (err) {
    logError("biblical_ai.study_deferred_record", err);
    return false;
  }
}

/** Removes a record written by writeInConversation: its two messages, and the conversation if it was started for it. */
async function takeBack(userId: string, written: Written): Promise<void> {
  const service = getServiceSupabase();
  const { error } = await service.from("biblical_ai_messages").delete().in("id", written.messageIds).eq("user_id", userId);
  if (error) logError("biblical_ai.study_deferred_take_back", error);
  if (written.started && written.id) {
    const { error: convError } = await service.from("biblical_ai_conversations").delete().eq("id", written.id).eq("user_id", userId);
    if (convError) logError("biblical_ai.study_deferred_take_back", convError);
  }
}

type Reply = { content: string; answer: { kind: "study"; study: { id: string; title: string; days: number; safety?: string } } | { kind: "study_deferred"; deferred: DeferredStudy } };
/** What writeInConversation wrote: the conversation (null if none could be written), whether it started one, and the message ids. */
type Written = { id: string | null; started: boolean; messageIds: string[] };

/** Adds a study request and its outcome to the member's conversation (a new one if needed); returns its id, or null. */
async function recordInConversation(userId: string, conversationId: string | null, message: string, reply: Reply): Promise<string | null> {
  return (await writeInConversation(userId, conversationId, message, reply)).id;
}

async function writeInConversation(userId: string, conversationId: string | null, message: string, reply: Reply): Promise<Written> {
  const service = getServiceSupabase();
  let id = conversationId;
  let started = false;
  if (id) {
    // Only the member's own conversation.
    const { data } = await service.from("biblical_ai_conversations").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
    if (!data) id = null;
  }
  if (!id) {
    const { data, error } = await service.from("biblical_ai_conversations").insert({ user_id: userId, title: message.slice(0, 120), category: "personal" }).select("id").single();
    if (error || !data) {
      logError("biblical_ai.study_conversation", error);
      return { id: conversationId, started: false, messageIds: [] };
    }
    id = data.id as string;
    started = true;
  }
  // Explicit, distinct times, so the request is always read back before its reply (the guidance included).
  const askedAt = new Date();
  const { data: rows, error } = await service
    .from("biblical_ai_messages")
    .insert([
      { user_id: userId, conversation_id: id, role: "user", content: message, created_at: askedAt.toISOString() },
      { user_id: userId, conversation_id: id, role: "assistant", content: reply.content, answer: reply.answer, created_at: new Date(askedAt.getTime() + 1).toISOString() },
    ])
    .select("id");
  if (error) logError("biblical_ai.study_message", error);
  await service.from("biblical_ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
  return { id, started, messageIds: Array.isArray(rows) ? (rows as { id: string }[]).map((r) => r.id) : [] };
}

/** Founders: the administrators allowed to approve third-party reference material (FOUNDER_USER_IDS, comma-separated). */
function isFounder(userId: string): boolean {
  return (process.env.FOUNDER_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(userId);
}

/** Change a source's status (admin, with two-step sign-in). Approving third-party reference material needs a founder. */
export async function setSourceStatusAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const parsed = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,60}$/), status: z.enum(["pending_review", "approved", "disabled"]), reason: z.string().trim().min(3).max(1000) }).safeParse({
    slug: formData.get("slug"),
    status: formData.get("status"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return;
  const { error } = await getServiceSupabase().rpc("biblical_ai_set_source_status", { p_slug: parsed.data.slug, p_status: parsed.data.status, p_reason: parsed.data.reason, p_founder: isFounder(user.id), p_actor: user.id });
  if (error) logError("biblical_ai.source_status", error, { slug: parsed.data.slug });
  revalidatePath("/admin/biblical-ai");
}

/** Mark an inaccuracy report reviewed (admin). */
export async function markReportReviewedAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const reportId = id.safeParse(formData.get("id"));
  if (!reportId.success) return;
  await getServiceSupabase().from("biblical_ai_feedback").update({ status: "reviewed" }).eq("id", reportId.data);
  revalidatePath("/admin/biblical-ai");
}

export interface ConversationSummary {
  id: string;
  title: string;
  passage: string | null;
  updatedAt: string;
}

/** The member's conversations for the chat's history panel (their own rows only, under RLS; as many as the plan lists). */
export async function listConversationsAction(): Promise<{ ok: true; conversations: ConversationSummary[] } | { ok: false; error: string }> {
  const m = await member();
  if (!m) return { ok: false, error: "Biblical AI isn't available." };
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.from("biblical_ai_conversations").select("id, title, passage, updated_at").eq("user_id", m.userId).order("updated_at", { ascending: false }).limit(biblicalAiLimits(await getUserPlan(m.userId)).historyListed);
  if (error) {
    logError("biblical_ai.list", error);
    return { ok: false, error: "Couldn't load your conversations. Please try again." };
  }
  return { ok: true, conversations: (data ?? []).map((c) => ({ id: c.id as string, title: c.title as string, passage: (c.passage as string | null) ?? null, updatedAt: c.updated_at as string })) };
}
