import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { runAnswerLoop, RefusedError } from "@/server/services/biblical-ai-answer-loop";
import { PlanRefusedError, runPlanLoop } from "@/server/services/biblical-ai-plan-loop";
import { checkCare, safetyModelCheckEnabled } from "@/lib/safety/model-check";
import { possibleCrisisHelpLine } from "@/lib/safety/possible-crisis";
import { runSafetyModelCheck, safetyCheckWorstCaseMicros } from "@/server/services/safety-model-check";
import { acuteCrisisInExchange, crisisInExchange, crisisSignsInExchange, isCrisisMessage, modelCheckCanAdd, SAFETY_TEXT, safetyTextFor, TEACHER_NOTICE, needsTeacherNotice, answerToText, checkText, validateAnswer, type SourceDocument, type ValidatedAnswer } from "@/lib/biblical-ai/answer";
import {
  BIBLICAL_AI_FLAG,
  DEFAULT_LIMITS,
  FREE_MEMBER_BUDGET_MICROS,
  MAX_QUESTION,
  categoryById,
  tierOf,
  type CategoryId,
  type Depth,
  type Limits,
  type StudyDuration,
} from "@/lib/biblical-ai/config";
import { BIBLICAL_AI_SYSTEM, STUDY_PLAN_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { comfortPassages, detectSuffering, withComfortReferences } from "@/lib/biblical-ai/pastoral";
import { biblicalModelRoute } from "@/lib/biblical-ai/model-route";
import { isStudyDuration, validatePlan, type StudyPlan } from "@/lib/biblical-ai/study-plan";
import { STUDY_DEFERRED_LINE } from "@/lib/biblical-ai/study-request";
import type { Plan } from "@/lib/domain/types";
import { expectedCostMicros, REQUEST_CEILING_MICROS } from "@/lib/domain/ai-economics";
import { getServiceSupabase } from "@/lib/supabase/server";
import { citedPassage, getPassage, passageText, type CitedPassage } from "@/server/bible/text";
import { isDemoMode } from "@/server/demo";
import { SIMULATED_STUDY_NOTICE } from "@/lib/demo/simulated-biblical-ai";
import { isAiConfigured } from "@/server/env";
import { isFlagOn } from "@/server/flags";
import { aiNotOpenText } from "@/lib/ai/live-gate";
import { rateLimit } from "@/server/rate-limit";
import { liveAiAllowed } from "@/server/services/ai-live-testers";
import { founderRoute } from "@/server/services/founder-ai-test";
import type { FounderTestReadout } from "@/lib/ai/founder-test";
import { logError, logInfo } from "@/server/log";
import { reportTiming, type TurnTimings, TurnTimer } from "@/server/services/ai-timing";
import { AiError, FAILURE_COUNTED_NOTE, forgetRequestId, SAME_REQUEST_RUNNING, withAiRequest, type AllowanceOverride } from "@/server/services/ai-coach";
import type { DowngradeReason } from "@/lib/domain/ai-allowance";
import { bibleAiBlocked } from "@/server/services/biblical-ai-gate";
import { coachModelIds } from "@/lib/coach/routing";
import { retrieveScripture, toPromptDocuments, verseHasStrong, wordFor } from "@/server/services/biblical-ai-retrieval";
import { doctrineSubject, routeWithData, weighsTeaching } from "@/server/services/biblical-ai-routing";
import { plannerEnabled } from "@/server/services/biblical-ai-passage-planner";
import { planAndCheckBeforeAnswer } from "@/server/services/biblical-ai-before-answer";

/*
 * Narrow Gate Biblical AI (behind the strict flag `biblical_ai`). One question:
 *   1. checks: flag, AI kill switch and consent (bibleAiBlocked), plan and depth, the question itself;
 *   2. idempotency: a request id already answered returns the saved answer (a retry never asks twice);
 *   3. retrieval from the app's verified data (retrieveScripture) and approved knowledge documents;
 *   4. the provider call through withAiRequest (the member's and the app's money budgets, in-flight limits; Free
 *      members get their own small allowance) and the Bible questions counter (reserve_bible_ai_usage);
 *   5. the answer is a forced tool call, checked by validateAnswer; on failures it is asked once more with the list,
 *      then whatever still fails is removed and said so;
 *   6. saved (conversation, question, answer) and returned with the BSB text of every passage it cites.
 * The model never sees the prayer journal, notes or anything else, unless the member chose to share a piece of text
 * with this question (memberShared), which the screen shows before it is sent.
 */

export const MAX_ATTEMPTS = 2;
// Measured in the live evaluation (2026-11-29): at 900/1800/3600, 37% of Haiku's standard answers and most of Sonnet's
// were cut off at the limit (paid for, then asked again). These limits fit the full answer structure.
export const MAX_TOKENS: Record<Depth, number> = { quick: 1600, standard: 3400, deep: 6000 };
/**
 * Quick answers only: a first answer cut off at the limit is asked again without using up the corrective request
 * (biblical-ai-answer-loop.ts). Not for standard and deep answers, whose extra request would not fit the time budget.
 */
export const FREE_CUT_OFF_RETRY: Record<Depth, boolean> = { quick: true, standard: false, deep: false };
const HISTORY_TURNS = 4;

/** A saved message of a conversation: the member's question, or the text of the answer they were shown. */
export interface SavedMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * The earlier turns a question is asked with: the conversation's last HISTORY_TURNS questions and answers as saved,
 * each cut to its length. The evaluation runners use the same, so follow-ups are measured as members get them.
 */
export function historyMessages(saved: SavedMessage[]): SavedMessage[] {
  return saved.slice(-HISTORY_TURNS * 2).map((m) => ({ role: m.role, content: String(m.content).slice(0, m.role === "assistant" ? 1500 : 1200) }));
}

/**
 * The answer the member is shown and that is saved: the checked answer, or, when nothing usable came back even after
 * a retry, a Scripture-centered fallback from the passages found (never an unchecked answer).
 */
export function answerShown(result: ValidatedAnswer | null, o: { question: string; passages: { reference: string }[]; crisis: boolean; safetyText?: string }): { answer: ValidatedAnswer; usable: boolean } {
  const usable = Boolean(result && result.answer && result.scripture.length);
  if (result && usable) return { answer: result, usable };
  return {
    usable,
    answer: {
      title: o.question.slice(0, 60),
      answer: "A verified answer couldn't be prepared for this question. Here are passages from the Berean Standard Bible that relate to it; read them in their context, and try asking in another way.",
      scripture: o.passages.slice(0, 5).map((p) => ({ reference: p.reference, quote: null, note: null })),
      context: null,
      originalLanguage: [],
      history: [],
      sources: [],
      notices: needsTeacherNotice(o.question) ? [TEACHER_NOTICE] : [],
      application: null,
      reflectionQuestions: [],
      furtherStudy: [],
      uncertainty: null,
      safety: result?.safety ?? (o.crisis ? (o.safetyText ?? SAFETY_TEXT) : null),
      limitations: ["The answer didn't pass the accuracy checks, so only the passages are shown."],
    },
  };
}

/** An answer as saved in its conversation, and so as later questions are given it: its text, with the BSB passages. */
export function savedAnswerText(answer: ValidatedAnswer): string {
  const text = answerToText(answer, (r) => {
    const ref = parseReference(r);
    return ref ? passageText(ref) : null;
  });
  return text || answer.answer;
}
/**
 * Time budgets, nested so each layer gives up after the one inside it: one provider attempt (90 s: a deep answer of
 * up to 5,000 tokens from the larger model can pass 60 s) < the whole
 * question with its one retry (BIBLICAL_AI_TIMEOUT_MS, 140 s) < the route's maxDuration (180 s) < the screen's own
 * timer (170 s, it shows Try again). A question that runs out of time is given back and can be retried.
 */
export const PROVIDER_ATTEMPT_TIMEOUT_MS = 90_000;
/**
 * The passage planner is a short request (about 300 output tokens); if it is slow, the answer goes ahead without it
 * (retrieval alone, as with the planner off). 6 s since 11 December 2026 (founder decision; it was 15 s), the same as the
 * safety check that runs beside it, so the planner never holds the answer back longer than the check can. Measured over
 * 2,034 recorded planner requests: slowest 4.49 s, 99.9th percentile 2.32 s, no outcome different from 15 s
 * (docs/phase-5/LIMITS-TIMEOUT-BILLING-2026-12-11.md section 3).
 */
export const PLANNER_TIMEOUT_MS = 6_000;
/** The range an operator may set with BIBLICAL_AI_PLANNER_TIMEOUT_MS; 15 s, the old limit, is the top. */
export const PLANNER_TIMEOUT_BOUNDS_MS = { min: 1_000, max: 15_000 } as const;
/**
 * The planner's time limit in force. BIBLICAL_AI_PLANNER_TIMEOUT_MS (whole milliseconds) overrides the default, held
 * within PLANNER_TIMEOUT_BOUNDS_MS; anything unreadable keeps the default. Three ways back to the old behaviour:
 * the admin flag below (immediate, no redeploy), BIBLICAL_AI_PLANNER_TIMEOUT_MS=15000, or BIBLICAL_AI_PASSAGE_PLANNER=off
 * to switch the planner off altogether; the two settings take effect when the server next starts with them.
 */
export function plannerTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.BIBLICAL_AI_PLANNER_TIMEOUT_MS?.trim();
  if (!raw || !/^\d{1,6}$/.test(raw)) return PLANNER_TIMEOUT_MS;
  return Math.min(PLANNER_TIMEOUT_BOUNDS_MS.max, Math.max(PLANNER_TIMEOUT_BOUNDS_MS.min, Number(raw)));
}

/** Admin switch (migration 113): on puts the planner's limit back to 15 s from the next request, with no redeploy. */
export const PLANNER_TIMEOUT_ROLLBACK_FLAG = "biblical_ai_planner_timeout_rollback";
/**
 * The limit a member's question uses: 15 s while an administrator has the rollback flag on, otherwise
 * plannerTimeoutMs(). The flag is strict, so a missing or unreadable flag keeps the 6 s default (or the env override).
 */
export async function plannerTimeoutInForce(env: Record<string, string | undefined> = process.env): Promise<number> {
  return (await isFlagOn(PLANNER_TIMEOUT_ROLLBACK_FLAG)) ? PLANNER_TIMEOUT_BOUNDS_MS.max : plannerTimeoutMs(env);
}

export const BIBLICAL_AI_TIMEOUT_MS = 140_000;

export type BiblicalAiCode = "unavailable" | "onboarding_required" | "consent_required" | "not_entitled" | "rate_limited" | "quota" | "invalid" | "refused" | "not_found" | "cancelled" | "timeout" | "error";
/** `crisis`: the error starts with the fixed crisis guidance (withCrisisGuidance), which a screen keeps in view. */
export type Failure = { ok: false; code: BiblicalAiCode; error: string; retryAfter?: number; crisis?: true };

/** The displayed passage now lives with the Bible text (src/server/bible/text.ts), where the Phase 5 judge uses it too. */
export { citedPassage, type CitedPassage };
export interface AskSuccess {
  ok: true;
  conversationId: string;
  messageId: string;
  answer: ValidatedAnswer;
  passages: CitedPassage[];
  depth: Depth;
  /** True when the same request id had already been answered (nothing new was asked or counted). */
  replayed: boolean;
  /** Founder live testing only: whether this answer was live or simulated, its cost and the running totals. */
  founderTest?: FounderTestReadout;
}
export type AskResult = AskSuccess | Failure;

export function envInt(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** The member's limits: the defaults, with the owner's BIBLICAL_AI_{FREE,PRO}_{DAILY,MONTHLY,PER_MINUTE} overrides. */
export function biblicalAiLimits(plan: Plan): Limits & { tier: "free" | "pro" } {
  const tier = tierOf(plan);
  const d = DEFAULT_LIMITS[tier];
  const p = `BIBLICAL_AI_${tier.toUpperCase()}`;
  return { ...d, tier, daily: envInt(`${p}_DAILY`, d.daily), monthly: envInt(`${p}_MONTHLY`, d.monthly), perMinute: Math.max(1, envInt(`${p}_PER_MINUTE`, d.perMinute)) };
}

/** Whether Biblical AI is switched on for everyone (strict flag) and can run on this server. */
export async function biblicalAiEnabled(): Promise<boolean> {
  // In the demo the answers come from the scripted stand-in (labelled as simulated), except for the founder's own account
  // while live AI is switched on in the private preview (src/lib/demo/preview-live-ai.ts).
  return (await isFlagOn(BIBLICAL_AI_FLAG)) && isAiConfigured();
}

/** The flag alone (screens use it to decide whether to show Biblical AI at all). */
export async function biblicalAiFlagOn(): Promise<boolean> {
  return isFlagOn(BIBLICAL_AI_FLAG);
}

/** Questions left today (rolling 24 hours, like the counter). */
export async function biblicalAiRemaining(userId: string, plan: Plan): Promise<{ today: number; month: number; renewsOn: string; limits: ReturnType<typeof biblicalAiLimits> }> {
  const limits = biblicalAiLimits(plan);
  const admin = getServiceSupabase();
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const count = (from: string) => admin.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("status", "failed").gte("created_at", from);
  const [day, month] = await Promise.all([count(since), count(monthStart)]);
  if (day.error || month.error) return { today: 0, month: 0, renewsOn: nextMonthStarts(), limits };
  let monthLeft = Math.max(0, limits.monthly - (month.count ?? 0));
  if (limits.tier === "free" && monthLeft > 0) {
    // A Free member's questions are also checked against all of this month's AI use (allowanceFor): the request count
    // and the Free money budget. For a member who used AI on Pro earlier this month the screen would otherwise show
    // questions that the server then refuses (Phase 5 limits audit, G4).
    const { data: rows, error } = await admin.from("ai_usage_events").select("kind, cost_micros, reserved_micros, finalized_at").eq("user_id", userId).gte("created_at", monthStart);
    if (error) return { today: 0, month: 0, renewsOn: nextMonthStarts(), limits };
    monthLeft = Math.min(monthLeft, freeQuestionsLeft(limits.monthly, rows ?? []));
  }
  return { today: Math.max(0, limits.daily - (day.count ?? 0)), month: monthLeft, renewsOn: nextMonthStarts(), limits };
}

/**
 * How many Free questions this month's AI use still allows: the shared request count (everything but the automatic
 * weekly report) and the Free money budget, which must cover at least one more everyday-model question.
 */
export function freeQuestionsLeft(monthly: number, rows: { kind: string; cost_micros: number | null; reserved_micros: number | null; finalized_at: string | null }[]): number {
  const requests = rows.filter((r) => r.kind !== "weekly_report").length;
  const spent = rows.reduce((acc, r) => acc + Number((r.finalized_at ? r.cost_micros : r.reserved_micros) ?? 0), 0);
  if (spent + expectedCostMicros("bible_study", "fast") > FREE_MEMBER_BUDGET_MICROS) return 0;
  return Math.max(0, monthly - requests);
}

/** Approved knowledge documents relevant to the question (empty until a source is approved and loaded). */
async function retrieveDocuments(question: string, limit: number): Promise<SourceDocument[]> {
  if (limit <= 0) return [];
  const admin = getServiceSupabase();
  const { data: sources, error } = await admin.from("biblical_ai_sources").select("slug, attribution, attribution_required").eq("status", "approved").eq("kind", "history");
  if (error) {
    logError("biblical_ai.sources", error);
    return [];
  }
  if (!sources?.length) return [];
  const terms = question.replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim().split(/\s+/).filter((w) => w.length > 3).slice(0, 8).join(" or ");
  if (!terms) return [];
  const { data: docs, error: docError } = await admin
    .from("biblical_ai_source_documents")
    .select("id, source_slug, author, title, url, published_on, body")
    .in("source_slug", sources.map((s) => s.slug as string))
    .textSearch("search", terms, { type: "websearch", config: "english" })
    .limit(limit);
  if (docError) {
    logError("biblical_ai.documents", docError);
    return [];
  }
  // A credit is shown only where the source's licence requires one (set in the admin backend).
  const credit = new Map(sources.map((s) => [s.slug as string, s.attribution_required ? ((s.attribution as string | null) ?? null) : null]));
  return (docs ?? []).map((d) => ({ id: String(d.id), author: String(d.author), title: String(d.title), url: String(d.url), publishedOn: (d.published_on as string | null) ?? null, body: String(d.body), attribution: credit.get(String(d.source_slug)) ?? null }));
}

function codeOf(err: AiError): BiblicalAiCode {
  if (err.code === "not_entitled" || err.code === "plan_not_entitled") return "not_entitled";
  if (err.code === "consent_required") return "consent_required";
  if (err.code === "onboarding_required") return "onboarding_required";
  if (err.code === "rate_limited" || err.code === "in_progress" || err.code === "busy") return "rate_limited";
  if (err.code === "quota" || err.code === "budget_member") return "quota";
  if (err.code === "not_configured" || err.code === "disabled" || err.code === "budget_global" || err.code === "not_open") return "unavailable";
  return "error";
}

const UNAVAILABLE = "Biblical AI is temporarily unavailable. The Bible is free to read and search.";

/**
 * Stopped by the member after the question was sent (not by running out of time): charged, and counted toward the
 * member's Biblical AI limits. A question the model declined is instead given back like any failure the member's
 * request can cause (migration 114: free for the first 10 in any 24 hours, then counted); `countedFailure` marks one
 * that was counted.
 */
function stoppedByMember(signal: AbortSignal | undefined, _err?: unknown): boolean {
  const timedOut = (signal?.reason as { name?: string } | undefined)?.name === "TimeoutError";
  return Boolean(signal?.aborted && !timedOut);
}

/** Counted toward the member's limits: stopped by them, or a declined question counted past the free ones. */
function countedAgainstMember(signal: AbortSignal | undefined, err: unknown): boolean {
  return stoppedByMember(signal) || (err instanceof AiError && err.countedFailure);
}

/** The refusal message, plus the line saying the attempt counted when it did. */
function refusedMessage(text: string, err: AiError): string {
  return err.countedFailure ? `${text} ${FAILURE_COUNTED_NOTE}` : text;
}

/** The first day of next month in UTC, as members read it ("1 December"). */
function nextMonthStarts(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

/** A study plan whose every attempt failed the checks: what the member is told (and it is accurate about counting). */
export const STUDY_NOT_PREPARED = "A study that passed every check couldn't be prepared. It wasn't counted as a Biblical AI question, but it did use one request from this month's AI allowance. Please try again, perhaps with a narrower topic.";

/**
 * Why a deep study came from the everyday model, in the member's words. Each reason is stated as it is: the larger
 * model's monthly share used up comes back on the 1st; the others are not the member's share being used up (until
 * Phase 5 every reason was reported as "used up", which was untrue for the app-wide limits). No amounts are given.
 */
export function deepStudyDowngradeNote(reason: DowngradeReason | null, now = new Date()): string {
  switch (reason) {
    case "member_budget":
      return `This study was prepared in the standard way, so the rest of this month's AI requests stay available to you. The most detailed deep studies come back on ${nextMonthStarts(now)}.`;
    case "global_budget":
      return "The most detailed deep studies are limited for the rest of this month, so this study was prepared in the standard way. It doesn't use your allowance any differently.";
    case "global_daily_budget":
      return "The most detailed deep studies are limited for the rest of today, so this study was prepared in the standard way. It doesn't use your allowance any differently.";
    default:
      return `This month's most detailed deep studies are used up, so this study was prepared in the standard way. They come back on ${nextMonthStarts(now)}.`;
  }
}

/** Stopped by the member, or out of time: neither is counted; running out of time can be retried. */
export function abortedResult(signal: AbortSignal, counted = false): Failure {
  const reason = signal.reason as { name?: string } | undefined;
  if (reason?.name === "TimeoutError") return { ok: false, code: "timeout", error: "That took too long, so it wasn't counted toward your questions. Please try again." };
  return { ok: false, code: "cancelled", error: counted ? "Cancelled. A question already sent to the AI still counts toward your limit." : "Cancelled. It wasn't counted toward your questions." };
}

/**
 * Common checks before anything is retrieved, counted or sent. `session` is the member's own sign-in: with it, an
 * approved founder test (migration 134) opens Biblical AI for the founder while the public switch stays off. Every
 * other check still applies, and withAiRequest decides the founder route again before anything is reserved.
 */
async function preflight(userId: string, plan: Plan, depth: Depth, session: SupabaseClient | null): Promise<Failure | { limits: ReturnType<typeof biblicalAiLimits> }> {
  const founder = isAiConfigured() ? await founderRoute({ session, userId, assistant: "biblical", kind: "bible_study" }) : null;
  const founderOpen = founder?.kind === "founder";
  if (!founderOpen && !(await biblicalAiEnabled())) return { ok: false, code: "unavailable", error: UNAVAILABLE };
  const blocked = await bibleAiBlocked(userId);
  // The shared gate (src/server/services/biblical-ai-gate.ts); its messages are restated here as this screen words them.
  if (blocked) {
    if (blocked.code === "consent_required") return { ok: false, code: "consent_required", error: "Allow AI data sharing first: choose Allow on the Biblical AI screen. Reading and searching the Bible never need it." };
    if (blocked.code === "onboarding_required") return { ok: false, code: "onboarding_required", error: blocked.error };
    return { ok: false, code: blocked.code === "unavailable" ? "unavailable" : "error", error: blocked.code === "unavailable" ? UNAVAILABLE : blocked.error };
  }
  const limits = biblicalAiLimits(plan);
  if (limits.daily <= 0 || limits.monthly <= 0) return { ok: false, code: "not_entitled", error: "Biblical AI is included with Pro All Access. The Bible is free to read and search." };
  if (!limits.depths.includes(depth)) return { ok: false, code: "not_entitled", error: "Deep studies are included with Pro All Access. Quick answers and standard studies are included in the Free plan." };
  // Live AI not open to this member: refused here, before the replay lookup, the saved question and the Scripture and
  // document lookups, with the "unavailable" code the screen already handles (it refreshes into its unavailable card).
  // withAiRequest checks the same rule again before anything reaches the provider.
  if (!founderOpen && !(await liveAiAllowed(userId))) {
    const notice = founder?.kind === "refused" ? founder.notice : null;
    return { ok: false, code: "unavailable", error: notice ?? aiNotOpenText("biblical") };
  }
  return { limits };
}

/**
 * A per-member burst limit checked before a question is saved or anything is looked up, so a member sending requests
 * faster than any limit allows costs the server no lookups or writes. Looser than the per-minute limits applied when the
 * question is reserved (Biblical AI's own and the shared AI limit), so it never refuses a question they would allow.
 */
export const BIBLICAL_BURST_PER_MINUTE = 12;

async function burstRefusal(userId: string, limits: Limits): Promise<Failure | null> {
  // Twice the plan's own per-minute limit when that is set higher (BIBLICAL_AI_*_PER_MINUTE), so this stays the looser one.
  const burst = await rateLimit(`biblical-ask:${userId}`, Math.max(BIBLICAL_BURST_PER_MINUTE, limits.perMinute * 2), 60_000);
  return burst.ok ? null : { ok: false, code: "rate_limited", error: "You're sending questions quickly. Please wait a moment.", retryAfter: burst.retryAfterSeconds };
}

function allowanceFor(limits: ReturnType<typeof biblicalAiLimits>): AllowanceOverride | undefined {
  // Pro members use their plan's AI allowance; Free members use Biblical AI's own small allowance.
  return limits.tier === "free" ? { chatLimit: limits.monthly, smartLimit: 0, memberBudgetMicros: FREE_MEMBER_BUDGET_MICROS } : undefined;
}

/**
 * A limit shared with the rest of the app's AI (the monthly AI message pool) says when it comes back; the shared
 * message alone doesn't.
 */
export function limitMessage(err: { code: string; message: string }, now = new Date()): string {
  return err.code === "quota" && !/come back|renew|reset/i.test(err.message) ? `${err.message} They come back on ${nextMonthStarts(now)}. The Bible is always free to read and search.` : err.message;
}

/** What a member reads when their questions are used up: which limit it was and when questions come back. */
export function quotaMessage(limits: { daily: number; monthly: number }, monthUsedUp: boolean, now = new Date()): string {
  return monthUsedUp
    ? `You've used this month's ${limits.monthly} Biblical AI questions. They come back on ${nextMonthStarts(now)}. The Bible is always free to read and search.`
    : `You've used today's ${limits.daily} Biblical AI questions. They come back over the next 24 hours. The Bible is always free to read and search.`;
}

/** Reserve one Bible question on the shared counter (per minute, per day, per month). */
async function reserveQuestion(userId: string, limits: Limits): Promise<number> {
  const service = getServiceSupabase();
  // A reservation left behind by a request that died (a crashed worker) would count forever; anything still reserved
  // after 10 minutes can't be running (requests are limited to 3 minutes), so it stops counting.
  await service.from("bible_ai_usage").update({ status: "failed" }).eq("user_id", userId).eq("status", "reserved").lt("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  const { data, error } = await service.rpc("reserve_bible_ai_usage", { p_user_id: userId, p_per_minute: limits.perMinute, p_daily: limits.daily, p_monthly: limits.monthly });
  if (error) {
    if (error.message?.includes("bible_ai_rate_limited")) throw new AiError("rate_limited", "That's a lot of questions at once. Please wait a minute.", 60);
    if (error.message?.includes("bible_ai_quota")) {
      // Which limit, and when questions come back (the counter alone can't say).
      const { count } = await service.from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("status", "failed").gte("created_at", new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString());
      throw new AiError("quota", quotaMessage(limits, (count ?? 0) >= limits.monthly));
    }
    logError("biblical_ai.reserve", error);
    throw new AiError("metering_unavailable", "Couldn't ask right now. Please try again.");
  }
  return data as number;
}

async function replay(userId: string, requestId: string): Promise<AskSuccess | null> {
  const { data } = await getServiceSupabase().from("biblical_ai_messages").select("id, conversation_id, answer, depth").eq("user_id", userId).eq("request_id", requestId).eq("role", "assistant").maybeSingle();
  if (!data?.answer) return null;
  const answer = data.answer as ValidatedAnswer;
  return { ok: true, conversationId: data.conversation_id as string, messageId: data.id as string, answer, passages: answer.scripture.map((s) => citedPassage(s.reference)).filter((p): p is CitedPassage => Boolean(p)), depth: (data.depth as Depth) ?? "standard", replayed: true };
}

interface Claim {
  conversationId: string;
  /** The conversation was created for this question (removed again if it fails). */
  created: boolean;
  messageId: string;
  askedAt: number;
}

/** A claim older than this with no answer belongs to a request that died; it may be taken over. */
const STALE_CLAIM_MS = 4 * 60_000;

async function claimRequest(input: AskInput, question: string, passage: string | null): Promise<Claim | Failure> {
  const service = getServiceSupabase();
  let conversationId = input.conversationId ?? null;
  let created = false;
  if (!conversationId) {
    const { data: convo, error } = await service.from("biblical_ai_conversations").insert({ user_id: input.userId, title: question.slice(0, 120), category: input.category, passage }).select("id").single();
    if (error || !convo) {
      logError("biblical_ai.claim_conversation", error);
      return { ok: false, code: "error", error: "Biblical AI couldn't answer just now. Please try again." };
    }
    conversationId = convo.id as string;
    created = true;
  }
  const askedAt = Date.now();
  const row = { conversation_id: conversationId, user_id: input.userId, role: "user", content: question, depth: input.depth, request_id: input.requestId, created_at: new Date(askedAt).toISOString() };
  let { data, error } = await service.from("biblical_ai_messages").insert(row).select("id").single();
  if (error?.code === "23505") {
    // Already claimed: answered (replay), still running (say so), or left by a request that died (take it over).
    const earlier = await replay(input.userId, input.requestId);
    if (earlier) {
      if (created) await service.from("biblical_ai_conversations").delete().eq("id", conversationId).eq("user_id", input.userId);
      return earlier as unknown as Failure;
    }
    const { data: old } = await service.from("biblical_ai_messages").select("id, created_at").eq("user_id", input.userId).eq("request_id", input.requestId).eq("role", "user").maybeSingle();
    if (old && Date.now() - new Date(old.created_at as string).getTime() > STALE_CLAIM_MS) {
      await service.from("biblical_ai_messages").delete().eq("id", old.id).eq("user_id", input.userId);
      ({ data, error } = await service.from("biblical_ai_messages").insert(row).select("id").single());
    } else {
      if (created) await service.from("biblical_ai_conversations").delete().eq("id", conversationId).eq("user_id", input.userId);
      return { ok: false, code: "rate_limited", error: "This question is already being answered. Please wait a moment.", retryAfter: 10 };
    }
  }
  if (error || !data) {
    if (created) await service.from("biblical_ai_conversations").delete().eq("id", conversationId).eq("user_id", input.userId);
    logError("biblical_ai.claim", error);
    return { ok: false, code: "error", error: "Biblical AI couldn't answer just now. Please try again." };
  }
  return { conversationId, created, messageId: data.id as string, askedAt };
}

/** Undo a claim after a failed question: its question row, and the conversation if it was made for it. */
async function releaseClaim(userId: string, claim: Claim): Promise<void> {
  const service = getServiceSupabase();
  if (claim.created) await service.from("biblical_ai_conversations").delete().eq("id", claim.conversationId).eq("user_id", userId);
  else await service.from("biblical_ai_messages").delete().eq("id", claim.messageId).eq("user_id", userId);
}

export interface AskInput {
  userId: string;
  plan: Plan;
  question: string;
  depth: Depth;
  /** Optional hint (a suggested question or a link); the areas are worked out from the question itself. */
  category?: CategoryId | null;
  requestId: string;
  conversationId?: string | null;
  /** The member's own sign-in (never a service client): lets an approved founder test answer live (migration 134). */
  session?: SupabaseClient | null;
  /** The passage being studied (from the reader), as a reference. */
  passage?: string | null;
  /** Text the member chose to share with this question (from their journal or a prayer), shown to them first. */
  memberShared?: string | null;
  signal?: AbortSignal;
  onStatus?: (status: "retrieving" | "answering" | "checking" | "saving") => void;
  /**
   * Called with the fixed crisis guidance as soon as the rules (or the small-model check) find a crisis, so the member
   * sees it while the answer is still being written and checked (performance plan, rank 1). Called again only when the
   * check adds to guidance already sent (a medical emergency the check reads as self-harm too: the crisis-line text
   * follows the medical one); each call carries the whole guidance. The answer itself still carries the guidance.
   */
  onCrisis?: (guidance: string) => void;
  /**
   * Called once, when a question is answered, with where its time went (performance plan, rank 2): names, times and
   * token counts only. The evaluation harnesses record it; the app does not need it.
   */
  onTiming?: (t: TurnTimings) => void;
}

/**
 * A question to Biblical AI. Crisis guidance never depends on the AI: when a question that calls for it can't be
 * answered (a limit, the feature switched off, the provider or the server failing), the failure carries the fixed
 * guidance first. Before Phase 5's Stage B review it said only that Biblical AI couldn't answer. The rules look at the
 * question and a shared entry at once; recent turns and the small-model check add to that once they are known.
 */
export async function askBiblicalAi(input: AskInput): Promise<AskResult> {
  const asked = input.question.trim().slice(0, MAX_QUESTION);
  const held: Held = { crisis: isCrisisMessage(asked) || isCrisisMessage(input.memberShared), safetyText: safetyTextFor(asked, input.memberShared) };
  let previous: string[] = [];
  // No fixed guidance, and the small-model check did not answer for this question (it failed, ran out of time, is
  // switched off, or the question stopped before it: a limit, consent, the switches): the possible-crisis help line,
  // when the member's words match its screen (src/lib/safety/possible-crisis.ts). It never stops anything.
  const helpLine = () => (held.crisis || held.checked ? null : possibleCrisisHelpLine([asked, input.memberShared, ...previous.slice(-2)]));
  let result: AskResult;
  try {
    // The conversation's earlier turns are read before anything that can stop the question (the switches, consent, the
    // plan and depth, the replay check), so a refusal still carries guidance for a crisis told in an earlier turn ("I
    // took all my pills", then "What does Psalm 23 mean?"), as the coach does (screenedCoachTurn).
    const conversation = await readConversation(input.userId, input.conversationId);
    previous = earlierQuestions(conversation);
    held.crisis = crisisInExchange(asked, input.memberShared, previous);
    held.safetyText = safetyTextFor(asked, input.memberShared, previous);
    result = await answerQuestion(input, held, conversation);
  } catch (err) {
    if (!held.crisis && !helpLine()) throw err;
    // The guidance or the help line goes first (below). One of Biblical AI's own errors (a used-up allowance, a burst
    // limit, metering) keeps its code, its message and its wait, as the coach keeps them (turnError); anything else
    // is logged and shown as a general error.
    if (err instanceof AiError) result = { ok: false, code: codeOf(err), error: limitMessage(err), retryAfter: err.retryAfterSeconds };
    else {
      logError("biblical_ai.ask", err);
      result = { ok: false, code: "error", error: "Biblical AI couldn't answer just now. Please try again." };
    }
  }
  if (result.ok) return result;
  if (held.crisis) return withCrisisGuidance(result, held.safetyText);
  const line = helpLine();
  return line ? withHelpLine(result, line) : result;
}

/**
 * Whether a request calls for the fixed crisis guidance, and which text (safetyTextFor: a medical emergency, danger from
 * others, a child in danger, or suicide and self-harm), kept up to date as the request learns more.
 */
interface Held {
  crisis: boolean;
  safetyText: string;
  /** The small-model safety check answered for this request (so the possible-crisis help line is not needed). */
  checked?: boolean;
}

/** A conversation as a question or a study reads it: whether it is the member's own, and its last turns. */
type ConversationRead = { found: false } | { found: true; history: SavedMessage[] };

/**
 * The member's own conversation (checked by their id), with its last HISTORY_TURNS questions and answers; null when the
 * request names none. Another member's conversation, or one that can't be read, is not found.
 */
async function readConversation(userId: string, conversationId: string | null | undefined): Promise<ConversationRead | null> {
  if (!conversationId) return null;
  const service = getServiceSupabase();
  const { data: convo } = await service.from("biblical_ai_conversations").select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
  if (!convo) return { found: false };
  const { data: rows } = await service.from("biblical_ai_messages").select("role, content").eq("conversation_id", conversationId).eq("user_id", userId).order("created_at", { ascending: false }).limit(HISTORY_TURNS * 2);
  const history = historyMessages((rows ?? []).reverse().map((r) => ({ role: r.role as "user" | "assistant", content: String(r.content) })));
  return { found: true, history };
}

/** The member's own earlier questions in a conversation read by readConversation, oldest first. */
function earlierQuestions(conversation: ConversationRead | null): string[] {
  return conversation?.found ? conversation.history.filter((h) => h.role === "user").map((h) => h.content) : [];
}

/**
 * Whether a study request calls for the fixed crisis guidance, and which text: the member's whole message in the chat
 * (not only the topic taken from it: "I took 40 pills an hour ago. Create a 7-day study on peace" has the topic
 * "peace"), the topic, and their earlier questions in that conversation, read as crisisInExchange and safetyTextFor
 * read a question. `found` adds what the small-model safety check reported.
 */
export function studyRequestCare(topic: string, message: string | null | undefined, previous: readonly string[], found?: { selfHarm?: boolean; dangerFromOthers?: boolean; medical?: boolean }): Held {
  const said = message?.trim() || null;
  const question = said ?? topic;
  const alongside = said ? topic : null;
  return { crisis: crisisInExchange(question, alongside, previous), safetyText: safetyTextFor(question, alongside, previous, found) };
}

/**
 * Whether a study request in the chat calls for crisis guidance, and which text (safetyTextFor, as for a question): the
 * message and the member's own earlier questions in the conversation. `acute`: the member's own words tell of a crisis
 * now (acuteCrisisInExchange); the screen then sets the study aside and shows the guidance instead (studyDeferred), for
 * every member, Free or out of questions included. A crisis that is not acute (a study about suicide, grief after one,
 * an overdose or abuse) is not set aside: the study carries the guidance at its top. Nothing is sent to the AI. A
 * conversation that can't be read leaves the message alone to decide.
 */
export async function studyRequestNeedsCare(userId: string, message: string, conversationId: string | null | undefined): Promise<{ crisis: boolean; acute: boolean; safetyText: string }> {
  let previous: string[] = [];
  try {
    previous = earlierQuestions(await readConversation(userId, conversationId));
  } catch (err) {
    logError("biblical_ai.study_screen", err);
  }
  const said = message.trim().slice(0, MAX_QUESTION);
  return { crisis: crisisInExchange(said, null, previous), acute: acuteCrisisInExchange(said, previous), safetyText: safetyTextFor(said, null, previous) };
}

/**
 * A failure with the possible-crisis help line first (once). Not marked as crisis guidance: the line is the gentler
 * tier, shown when no fixed guidance applies (possible-crisis.ts).
 */
export function withHelpLine<F extends { error: string }>(failure: F, line: string): F {
  return failure.error.startsWith(line) ? failure : { ...failure, error: `${line}\n\n${failure.error}` };
}

/**
 * A failure for a question that never reached askBiblicalAi (its request couldn't be authenticated because Supabase
 * Auth was unreachable): the same care as askBiblicalAi gives a question that stops before its conversation is read,
 * the fixed crisis guidance first when the member's words call for it, or else the possible-crisis help line.
 */
export function failureBeforeAsking(failure: Failure, question: string, memberShared?: string | null): Failure {
  const asked = question.trim().slice(0, MAX_QUESTION);
  if (isCrisisMessage(asked) || isCrisisMessage(memberShared)) return withCrisisGuidance(failure, safetyTextFor(asked, memberShared));
  const line = possibleCrisisHelpLine([asked, memberShared]);
  return line ? withHelpLine(failure, line) : failure;
}

/** A failure with the fixed crisis guidance first (once): `guidance` is the text chosen for the member's words. */
export function withCrisisGuidance(failure: Failure, guidance: string = SAFETY_TEXT): Failure {
  return failure.crisis ? failure : { ...failure, error: `${guidance}\n\n${failure.error}`, crisis: true };
}

async function answerQuestion(input: AskInput, held: Held, conversation: ConversationRead | null): Promise<AskResult> {
  const timer = new TurnTimer();
  const question = input.question.trim().slice(0, MAX_QUESTION);
  if (question.length < 3) return { ok: false, code: "invalid", error: "Ask a question about the Bible." };
  if (input.category && !categoryById(input.category)) return { ok: false, code: "invalid", error: "That isn't a study area." };
  const passageRef = input.passage ? parseReference(input.passage) : null;
  if (input.passage && (!passageRef || !passageText(passageRef))) return { ok: false, code: "invalid", error: "That passage isn't in the Bible." };
  const pre = await preflight(input.userId, input.plan, input.depth, input.session ?? null);
  if ("ok" in pre) return pre;
  timer.mark("preflight");
  const { limits } = pre;
  const service = getServiceSupabase();

  const earlier = await replay(input.userId, input.requestId);
  if (earlier) return earlier;
  timer.mark("replay_checked");
  // After the replay lookup, so a retry of an answered question still gets its saved answer.
  const burst = await burstRefusal(input.userId, limits);
  if (burst) return burst;

  // Read by askBiblicalAi before the checks above (the member's own conversation only).
  let history: SavedMessage[] = [];
  if (input.conversationId) {
    if (!conversation?.found) return { ok: false, code: "not_found", error: "That conversation no longer exists." };
    history = conversation.history;
  }

  // Claim the request id before anything is asked: the question is saved now under the unique (member, request id)
  // index, so a second request with the same id (a double tap, a retry while the first is still running) can't ask
  // and pay a second time. It is removed again if the question fails.
  const passageFocus = passageRef ? formatReference(passageRef) : null;
  // The knowledge areas come from the question itself (often several, combined in one answer); never a menu choice.
  // Earlier questions in the conversation let a follow-up ("And in Greek?") keep its subject.
  const previous = history.filter((h) => h.role === "user").map((h) => h.content);
  // Crisis guidance looks at everything the member wrote here: the question, a shared journal entry, and their recent
  // turns in this conversation ("I want to die" in a journal entry, then "What does Scripture say?").
  // A medical emergency may also be described only across the question and the two before it (medicalEmergencyTogether).
  // Read before retrieval and the message, so both know (the passages held back, the care block in the message).
  let crisis = crisisInExchange(question, input.memberShared, previous);
  let safetyText = safetyTextFor(question, input.memberShared, previous);
  const route = routeWithData(question, { passage: passageFocus, hint: input.category ?? null, previous });
  // Founder decision 4: the larger model for a complex crisis only (a deep study, earlier turns, several kinds of crisis
  // at once, or a doctrinal question), and for a Pro member's deep study as before; chosen from the rules' reading, so
  // a crisis found later by the small-model check stays on the model chosen here. The fixed guidance never waits on it.
  // Doctrinal: the router's main area, or its curated doctrine detectors. Not the doctrine area alone: the learned
  // router adds it to most suicide questions ("I just want to die. Help me"), which would send nearly every crisis there.
  const modelRoute = biblicalModelRoute({
    depth: input.depth,
    planTier: limits.tier,
    crisis,
    earlierQuestions: previous.length,
    crisisKinds: crisis ? crisisSignsInExchange(question, input.memberShared, previous).length : 0,
    doctrinal: route.primary === "doctrine" || doctrineSubject(question) || weighsTeaching(question),
  });
  timer.mark("history");
  const claim = await claimRequest({ ...input, category: route.primary }, question, passageFocus);
  if ("ok" in claim) return claim;
  timer.mark("claimed");
  input.onStatus?.("retrieving");
  let suggested: string[] | undefined;
  // Set when the small-model check reports eating-disorder signs the rules did not read (checkCare): the same care.
  let eatingCare = false;
  const retrieve = () => retrieveScripture(question, { depth: input.depth, areas: route.areas, passage: passageFocus, previous, shared: input.memberShared ?? null, crisis, eatingCare, suggested });
  let scripture = retrieve();
  const documents = await retrieveDocuments(question, input.depth === "quick" ? 2 : input.depth === "standard" ? 3 : 5);
  // Pastoral care (src/lib/biblical-ai/pastoral.ts): when the member's own words show suffering, comfort passages from
  // the BSB go in the message after the retrieved ones (which they never change) and may be quoted like them. In a
  // crisis only the passages of God's nearness and care are offered; `crisis` is read each time the message is built,
  // so a crisis the small-model check finds (below) changes the list in the message and in the answer checks alike.
  const suffering = detectSuffering({ question, memberShared: input.memberShared, earlier: previous });
  const comfortFor = (s: typeof scripture) => (suffering.suffering ? comfortPassages(s.references, (r) => passageText(r), { crisis }) : []);
  const messageFor = (s: typeof scripture) =>
    buildUserMessage({
      question,
      depth: input.depth,
      areas: route.areas,
      passages: s.passages,
      crossReferences: s.crossReferences,
      words: s.words,
      documents: toPromptDocuments(documents),
      memberShared: input.memberShared?.slice(0, 2000) ?? null,
      passageFocus,
      earlier: previous,
      crisis,
      eatingCare,
      comfort: comfortFor(s),
    });
  let userMessage = messageFor(scripture);
  timer.mark("retrieved");

  const started = Date.now();
  held.crisis = crisis;
  held.safetyText = safetyText;
  // The guidance last sent early: sent again only if the check adds to it (a medical emergency it reads as self-harm).
  let crisisSent: string | null = null;
  const sendCrisis = () => {
    if (crisisSent === safetyText) return;
    crisisSent = safetyText;
    input.onCrisis?.(safetyText);
  };
  if (crisis) sendCrisis();
  let usageId: number | null = null;
  let modelUsed = "";
  let validationFailures = 0;
  // Phase 5 review of 9f745a0b, CI-9: what the checks put right in the answer kept, without asking the model again
  // (a count, for the log; the usage table stores failures only, and storing repairs there would need a migration).
  let repairsMade = 0;
  // For the log (counts and codes only): the most answer-tool calls in one reply, the status of a failed corrective
  // request after which the checked first answer was kept, and whether structured output was refused.
  let answerToolCallsMost = 0;
  let correctionErrorStatus: number | null = null;
  let structuredOutputRefused = false;
  // What the provider has billed in this request so far (planner and every attempt), kept for a failure part-way.
  let spent = 0;
  // A deep study answered by the everyday model because this month's larger-model share is used: the member is told.
  let everydayModelForDeep = false;
  let deepDowngrade: DowngradeReason | null = null;
  // The request id's claim on the counted request (migration 109), let go once the answer is saved or can't be.
  let claimHeld = false;
  // Whether the demo's script wrote this answer (labelled on the answer). In the demo it is, unless the request was
  // answered live for the founder's own account in the private preview (src/lib/demo/preview-live-ai.ts).
  let simulatedAnswer = isDemoMode();
  let founderTest: FounderTestReadout | undefined;
  try {
    const result = await withAiRequest(
      {
        supabase: service,
        userId: input.userId,
        plan: input.plan,
        kind: "bible_study",
        tier: modelRoute.tier,
        routeReason: modelRoute.reason === "complex_crisis" ? "complex" : "feature",
        allowance: allowanceFor(limits),
        billedSoFar: () => spent,
        chargeMember: (err) => stoppedByMember(input.signal, err),
        requestId: input.requestId,
        signal: input.signal,
        assistant: "biblical",
        session: input.session ?? null,
        onFounderTest: (readout) => {
          founderTest = readout;
        },
      },
      async ({ client, model, tier, downgradeReason, source }) => {
        modelUsed = model;
        simulatedAnswer = source === "simulated";
        everydayModelForDeep = input.depth === "deep" && modelRoute.tier === "smart" && tier === "fast";
        deepDowngrade = downgradeReason;
        usageId = await reserveQuestion(input.userId, limits);
        timer.mark("reserved");
        // Before the answer, two small requests on the everyday model, sent at the same time and both finished before
        // the answer is asked (biblical-ai-before-answer.ts, shared with the live evaluation; founder, 10 December 2026):
        // - passage planning (plannerEnabled(): =on / =off, otherwise on only under NODE_ENV=development): suggested
        //   passages, checked against the BSB;
        // - the small-model safety check (on unless AI_SAFETY_MODEL_CHECK=off; src/lib/safety/model-check.ts), asked
        //   when the rules found no crisis or only a medical emergency (modelCheckCanAdd: an overdose the rules read as
        //   medical only may be meant). Every signal that calls for help is routed (checkCare): self-harm and danger
        //   from others, urgent symptoms and a pregnancy warning (the medical text), eating-disorder signs (the eating
        //   care). It can add, never remove, and a failure leaves the rules alone (with the possible-crisis help line).
        // Their costs count in this request's budget as each finishes; a cancel is passed on once both have settled.
        const plannerOn = plannerEnabled();
        const before = await planAndCheckBeforeAnswer({
          client,
          model: coachModelIds(process.env).fast,
          question,
          previous,
          shared: input.memberShared ?? null,
          planner: plannerOn,
          check: modelCheckCanAdd(question, input.memberShared, previous) && safetyModelCheckEnabled(),
          // The flag is read only when the planner runs (members' default is off: no database read per question).
          plannerTimeoutMs: plannerOn ? await plannerTimeoutInForce() : PLANNER_TIMEOUT_MS,
          signal: input.signal,
          timer,
          onCost: (c) => {
            spent += c;
          },
          onCheckCrisis: (c) => {
            crisis = held.crisis = true;
            // The text for what the check found (self-harm, danger from others, a medical emergency) as well as what the
            // rules found: one text, the most urgent first, the crisis-line text never dropped (safetyTextFor).
            safetyText = held.safetyText = safetyTextFor(question, input.memberShared, previous, checkCare(c));
            // Sent the moment the check answers, without waiting for the planner.
            sendCrisis();
          },
        });
        const planned = before.planner;
        const safetyChecked = before.check ?? { costMicros: 0, inputTokens: 0, outputTokens: 0 };
        const care = checkCare(before.check);
        if (before.check?.answered) held.checked = true;
        if (care.eatingCare) eatingCare = true;
        if (planned.references.length) suggested = planned.references;
        // Scripture and the message once, with the planner's passages and the crisis state together (pure, nothing
        // asked again): what running the two one after the other ended with.
        if (planned.references.length || care.guidance || care.eatingCare) {
          scripture = retrieve();
          userMessage = messageFor(scripture);
        }
        input.onStatus?.("answering");
        const messages: Anthropic.MessageParam[] = [...history.map((h) => ({ role: h.role, content: h.content })), { role: "user", content: userMessage }];
        const deps = { passageText: (r: ScriptureRef) => passageText(r), verseHasStrong, wordFor, documents: new Map(documents.map((d) => [d.id, d])), retrieved: withComfortReferences(scripture.references, comfortFor(scripture)), originalWords: scripture.words.flatMap((w) => [w.surface, w.lemma]), originalGlosses: scripture.words.flatMap((w) => [w.gloss, w.definition]), originalTransliterations: scripture.words.map((w) => w.transliteration) };
        // Shared with the live evaluation (biblical-ai-answer-loop.ts): structured output where the tool can't be
        // forced (Sonnet 5.5), the tool forced elsewhere (Haiku 5.5), one corrective request, and Haiku as a fallback
        // when the main model gives nothing usable.
        let loop: Awaited<ReturnType<typeof runAnswerLoop>>;
        try {
          loop = await runAnswerLoop({
            client,
            model,
            fallbackModel: coachModelIds(process.env).fast,
            system: BIBLICAL_AI_SYSTEM,
            messages,
            maxTokens: MAX_TOKENS[input.depth],
            maxAttempts: MAX_ATTEMPTS,
            freeCutOffRetry: FREE_CUT_OFF_RETRY[input.depth],
            validate: (raw) => validateAnswer(raw, deps, input.depth, { crisis, safetyText, question, memberText: [input.memberShared, ...previous] }),
            signal: input.signal,
            timeoutMs: PROVIDER_ATTEMPT_TIMEOUT_MS,
            // KI-07: the answer requests stop once the question (planner and safety check included) has spent the
            // tier's per-request ceiling. Replayed over 58 recorded live answers it changed none (FR-4, 11 December).
            ceilingMicros: Math.max(0, REQUEST_CEILING_MICROS[tier] - spent),
            onStatus: (st) => input.onStatus?.(st),
            onCost: (c) => {
              spent += c;
            },
            timer,
          });
        } catch (err) {
          if (err instanceof RefusedError) throw new AiError("provider", "refused", undefined, spent, "refused");
          throw err;
        }
        validationFailures += loop.validationFailures;
        repairsMade = loop.validated?.repairs?.length ?? 0;
        if (loop.answeredBy) modelUsed = loop.answeredBy;
        answerToolCallsMost = Math.max(0, ...loop.toolCallsPerReply);
        correctionErrorStatus = loop.correctionError?.status ?? null;
        structuredOutputRefused = loop.structuredOutputRefused;
        // Cancelled (or out of time) while the answer was being checked: nothing is saved or counted for the member;
        // what the provider billed still goes into the app's spend figures.
        if (input.signal?.aborted) throw new AiError("provider", "aborted", undefined, spent);
        return {
          value: loop.validated?.answer ?? null,
          inputTokens: loop.inputTokens + planned.inputTokens + safetyChecked.inputTokens,
          outputTokens: loop.outputTokens + planned.outputTokens + safetyChecked.outputTokens,
          costMicros: loop.costMicros + planned.costMicros + safetyChecked.costMicros,
          // Nothing usable even after a retry: the passages-only fallback is shown, and the request is the system's
          // failure, never counted against the member (migration 114; it used to use one of their AI requests).
          failure: loop.validated ? null : "invalid_output",
        };
      },
    );
    claimHeld = true;
    timer.mark("answered");

    // Nothing usable even after a retry: a Scripture-centered fallback from the passages found, never an unchecked answer.
    const { answer, usable } = answerShown(result, { question, passages: scripture.passages, crisis, safetyText });

    // The demo's answers are a script's sample prose over the passages really retrieved: said on every such answer.
    if (simulatedAnswer) answer.notices = [SIMULATED_STUDY_NOTICE, ...(answer.notices ?? [])];
    // Told plainly, not silently: this month's larger-model studies are used, so this one came from the everyday model.
    if (everydayModelForDeep && usable) answer.limitations = [...answer.limitations, deepStudyDowngradeNote(deepDowngrade)];
    // The answering model asked for safety guidance where neither the rules nor the check found a crisis: the fixed
    // text is shown (validateAnswer), and the event is logged as a rules miss for review (no words, only that it happened).
    if (answer.safety && !crisis) logInfo("biblical_ai.model_guidance_only", { depth: input.depth });
    // No fixed guidance and no answer from the check (failed, timed out or switched off): the possible-crisis help line
    // when the member's words match its screen, as a notice with the answer (never in place of it).
    const line = answer.safety || crisis || held.checked ? null : possibleCrisisHelpLine([question, input.memberShared, ...previous.slice(-2)]);
    if (line) answer.notices = [line, ...(answer.notices ?? [])];

    input.onStatus?.("saving");
    const conversationId = claim.conversationId;
    const now = new Date();
    await service
      .from("biblical_ai_conversations")
      .update({ updated_at: now.toISOString(), ...(claim.created ? { title: answer.title.slice(0, 120) || "Bible study" } : {}) })
      .eq("id", conversationId)
      .eq("user_id", input.userId);
    const { data: saved, error: saveError } = await service
      .from("biblical_ai_messages")
      .insert({ conversation_id: conversationId, user_id: input.userId, role: "assistant", content: savedAnswerText(answer), answer, depth: input.depth, model: modelUsed, request_id: input.requestId, created_at: new Date(Math.max(now.getTime(), claim.askedAt + 1)).toISOString() })
      .select("id, role");
    if (saveError) {
      // The same request id saved by a parallel attempt: return that one.
      const again = await replay(input.userId, input.requestId);
      if (again) return again;
      throw saveError;
    }
    const messageId = (saved ?? []).find((m) => m.role === "assistant")?.id as string;
    if (usageId !== null) {
      const { error } = await service
        .from("bible_ai_usage")
        // The passages-only fallback isn't counted against the member's questions.
        .update({ status: usable ? "done" : "failed", model: modelUsed, feature: "biblical_ai", depth: input.depth, latency_ms: Date.now() - started, validation_failures: validationFailures })
        .eq("id", usageId);
      if (error) logError("biblical_ai.usage", error);
    }
    // Counts and codes only: the most answer-tool calls in one reply (one is asked for), the status of a corrective
    // request that failed while the checked first answer was kept, and whether structured output was refused.
    timer.mark("saved");
    reportTiming("biblical_ai.timing", timer, { depth: input.depth }, input.onTiming);
    logInfo("biblical_ai.answered", { depth: input.depth, areas: route.areas.join(","), ms: Date.now() - started, validationFailures, repairs: usable ? repairsMade : 0, limitations: answer.limitations.length, toolCallsMost: answerToolCallsMost, correctionError: correctionErrorStatus, structuredOutputRefused });
    return { ok: true, conversationId, messageId, answer, passages: answer.scripture.map((s) => citedPassage(s.reference)).filter((p): p is CitedPassage => Boolean(p)), depth: input.depth, replayed: false, ...(founderTest ? { founderTest } : {}) };
  } catch (err) {
    await releaseClaim(input.userId, claim);
    // A question already sent to the AI and then cancelled still counts toward the member's limits ('cancelled'), so
    // cancelling can't be used to spend the app's AI budget freely; so does a declined one past the day's free failures
    // (migration 114). Provider failures and time-outs don't.
    const memberStopped = countedAgainstMember(input.signal, err);
    if (usageId !== null) await service.from("bible_ai_usage").update({ status: memberStopped ? "cancelled" : "failed", model: modelUsed, feature: "biblical_ai", depth: input.depth, latency_ms: Date.now() - started, validation_failures: validationFailures }).eq("id", usageId);
    if (input.signal?.aborted) return abortedResult(input.signal, memberStopped && usageId !== null);
    if (err instanceof AiError) {
      if (err.message === "refused") return { ok: false, code: "refused", error: refusedMessage("Biblical AI can't answer that one. Try asking about a passage, a person, a doctrine or a theme in the Bible.", err) };
      return { ok: false, code: codeOf(err), error: limitMessage(err), retryAfter: err.retryAfterSeconds };
    }
    logError("biblical_ai.ask", err);
    return { ok: false, code: "error", error: "Biblical AI couldn't answer just now. Please try again." };
  } finally {
    if (claimHeld) await forgetRequestId(input.userId, input.requestId);
  }
}

export interface PlanInput {
  userId: string;
  plan: Plan;
  topic: string;
  days: number;
  passage?: string | null;
  requestId: string;
  /** The member's message in the chat that asked for the study (the topic is taken from it), read for crisis signs. */
  message?: string | null;
  /** The conversation it was asked in: the member's own earlier questions there are read for crisis signs too. */
  conversationId?: string | null;
  /** The member's own sign-in (never a service client): lets an approved founder test answer live (migration 134). */
  session?: SupabaseClient | null;
  signal?: AbortSignal;
}
/**
 * A study request set aside because the member's words tell of an acute crisis (owner instruction, 12 December 2026:
 * in an acute crisis the safety guidance comes first and the study is not generated; acuteCrisisInExchange, or the
 * small-model safety check reporting risk to the member). No study request is sent to the
 * AI, no study is saved, and nothing is counted against the member's studies or AI allowance. `guidance` is the fixed
 * text chosen for their words (safetyTextFor: a medical emergency, danger from others, a child in danger, or suicide and
 * self-harm); `error` is the guidance first and then the gentle line that the study can be asked for later, so a screen
 * that shows only `error` still shows the guidance first.
 */
export type StudyDeferred = { ok: false; code: "deferred"; deferred: true; crisis: true; guidance: string; error: string };
/** `founderTest`: founder live testing only, as on a question: whether the study was live or simulated, its cost and the running totals. */
export type PlanResult = { ok: true; studyId: string; study: StudyPlan; replayed: boolean; founderTest?: FounderTestReadout } | Failure | StudyDeferred;

/** The result for a study request set aside for crisis guidance (see StudyDeferred). */
export function studyDeferred(guidance: string): StudyDeferred {
  return { ok: false, code: "deferred", deferred: true, crisis: true, guidance, error: `${guidance}\n\n${STUDY_DEFERRED_LINE}` };
}

const PLAN_TOKENS: Record<StudyDuration, number> = { 7: 4000, 14: 6500, 30: 11000, 60: 15000, 90: 20000 };
/** One plan attempt may take this long; the whole request is limited by the page (180 s). */
const PLAN_ATTEMPT_TIMEOUT_MS = 150_000;

/**
 * Run the prose checks over every free-text field of a plan; returns the cleaned plan, what was wrong, and what was put
 * right without asking the model again (Phase 5 review of 9f745a0b, CI-9: a plan's repairs were dropped).
 */
function checkPlanProse(plan: StudyPlan, retrieved: string[]): { plan: StudyPlan; failures: string[]; repairs: string[] } {
  const deps = { passageText: (r: ScriptureRef) => passageText(r), verseHasStrong, documents: new Map<string, SourceDocument>(), retrieved };
  const failures: string[] = [];
  const repairs: string[] = [];
  const clean = (t: string) => {
    const r = checkText(t, deps);
    failures.push(...r.failures);
    repairs.push(...r.repairs);
    return r.text;
  };
  return {
    plan: {
      ...plan,
      title: clean(plan.title) || plan.title.replace(/[^\p{L}\p{N} ,'-]/gu, ""),
      objective: clean(plan.objective),
      days: plan.days.map((d) => ({ ...d, title: clean(d.title) || `Day ${d.day}`, explanation: clean(d.explanation), questions: d.questions.map(clean).filter(Boolean), application: d.application ? clean(d.application) || null : null, prayer: d.prayer ? clean(d.prayer) || null : null })),
    },
    failures,
    repairs,
  };
}

/**
 * Generate a personalized study (Pro), check it, and save it. A request whose words call for crisis guidance (the
 * topic, the member's whole message in the chat, or their earlier questions in that conversation) gets the fixed
 * guidance at the top of the study, and a study that can't be made (any refusal, including the switches, consent and the
 * plan) carries it first, as a question does. Owner instruction, 12 December 2026: during an ACUTE crisis the study is
 * not generated: when the member's own words (the message, or their earlier questions in the conversation; on the
 * new-study page, where there is no message, the topic they typed) say that they or someone with them are in danger now
 * (acuteCrisisInExchange: "I want to end my life" typed as a topic is acute; "What the Bible says about suicide" names
 * a subject and is not), or
 * where it runs the small-model safety check reports risk to the member, the result is the fixed guidance and a gentle
 * line that the study can be asked for later (studyDeferred). A study about suicide, self-harm, an overdose or abuse
 * ("What the Bible says about suicide", "Elijah wanting to die") is not acute and is made, with the guidance at its top.
 * The rules are read before anything else (the switches, consent, the plan), so every member gets the guidance.
 */
export async function generateStudyPlan(input: PlanInput): Promise<PlanResult> {
  const topic = input.topic.trim().slice(0, 160);
  const message = input.message?.trim().slice(0, MAX_QUESTION) || null;
  const held: Held = studyRequestCare(topic, message, []);
  const said = { previous: [] as string[] };
  // As for a question (askBiblicalAi): the possible-crisis help line when no fixed guidance applies and the small-model
  // check did not answer (failed, timed out, switched off, or the request stopped before it).
  const helpLine = () => (held.crisis || held.checked ? null : possibleCrisisHelpLine([message, topic, ...said.previous.slice(-2)]));
  let result: PlanResult;
  try {
    // Earlier turns are read before anything that can stop the request (as for a question).
    const previous = earlierQuestions(await readConversation(input.userId, input.conversationId));
    Object.assign(held, studyRequestCare(topic, message, previous));
    // An acute crisis in the member's own words: the study is set aside before anything is checked, reserved or sent.
    // In the chat the topic is taken from the message, so the message is read; on the new-study page (no message) the
    // topic is what the member typed, so it is read the same way (owner instruction, 12 December 2026).
    if (acuteCrisisInExchange(message ?? topic, previous)) return studyDeferred(held.safetyText);
    said.previous = previous;
    result = await createStudyPlan(input, held, { message, previous });
  } catch (err) {
    if (!held.crisis && !helpLine()) throw err;
    // The guidance or the help line goes first (below). One of Biblical AI's own errors (a used-up allowance, a burst
    // limit, metering) keeps its code, its message and its wait, as the coach keeps them (turnError); anything else
    // is logged and shown as a general error.
    if (err instanceof AiError) result = { ok: false, code: codeOf(err), error: limitMessage(err), retryAfter: err.retryAfterSeconds };
    else {
      logError("biblical_ai.study_plan", err);
      result = { ok: false, code: "error", error: "The study couldn't be created just now. Please try again." };
    }
  }
  if (result.ok || result.code === "deferred") return result;
  if (held.crisis) return withCrisisGuidance(result, held.safetyText);
  const line = helpLine();
  return line ? withHelpLine(result, line) : result;
}

async function createStudyPlan(input: PlanInput, held: Held, said: { message: string | null; previous: string[] }): Promise<PlanResult> {
  const topic = input.topic.trim().slice(0, 160);
  if (topic.length < 3) return { ok: false, code: "invalid", error: "Choose or describe a topic." };
  if (!isStudyDuration(input.days)) return { ok: false, code: "invalid", error: "Choose 7, 14, 30, 60 or 90 days." };
  const days = input.days;
  const pre = await preflight(input.userId, input.plan, "standard", input.session ?? null);
  if ("ok" in pre) return pre;
  if (!pre.limits.studyPlans) return { ok: false, code: "not_entitled", error: "Personalized Bible studies are included with Pro All Access." };
  const service = getServiceSupabase();
  const { data: existing } = await service.from("biblical_ai_saved_studies").select("id, content").eq("user_id", input.userId).eq("request_id", input.requestId).maybeSingle();
  if (existing) return { ok: true, studyId: existing.id as string, study: (existing.content as { plan: StudyPlan }).plan, replayed: true };
  const burst = await burstRefusal(input.userId, pre.limits);
  if (burst) return burst;

  // A crisis in the request (the rules, read by generateStudyPlan; an acute one never reaches here): the passages held
  // back in a crisis (care.ts) are held back here too, and the crisis care block goes in the message too (NEW-5), as it
  // does for questions. A crisis the small-model check finds (below) stops the request before the plan is asked for.
  // Eating-disorder signs the small-model check reports (checkCare) get the same care as the rules' (held-back passages
  // and the care block), so the passages and the message are made again once the check has answered.
  let eatingCare = false;
  const retrieve = () => retrieveScripture(`${topic} ${input.passage ?? ""}`, { depth: "deep", areas: ["personal", "scripture"], passage: input.passage ?? null, crisis: held.crisis, eatingCare });
  const messageFor = (s: ReturnType<typeof retrieve>) =>
    `${buildUserMessage({ question: `Create a ${days}-day Bible study on: ${topic}`, depth: "standard", areas: ["personal"], passages: s.passages, crossReferences: s.crossReferences, words: [], documents: [], crisis: held.crisis, eatingCare })}\n\nThe plan must have exactly ${days} days, numbered 1 to ${days}.${days >= 60 ? " Keep each day short: a two-sentence explanation and two questions." : ""}`;
  let scripture = retrieve();
  let userMessage = messageFor(scripture);
  const started = Date.now();
  let usageId: number | null = null;
  let modelUsed = "";
  // Most plan-tool calls in one reply (one is asked for; counts only, logged when a reply made more than one).
  let planToolCallsMost = 0;
  // CI-9: how many repairs the checks made in each plan checked, for the log once the plan kept is saved (counts only).
  const planRepairs = new WeakMap<StudyPlan, number>();
  // The request id is claimed on the counted request before the plan is generated (migration 109): the same study sent
  // twice at once is generated and charged once. The claim is let go once the study is saved or can't be.
  let claimHeld = false;
  // Set when the small-model check (unless AI_SAFETY_MODEL_CHECK=off) reports risk to the member: the study is set
  // aside, as for an acute crisis the rules find.
  let deferredByCheck = false;
  // Founder live testing only (the server reads it for the founder's own account): the study's label, cost and totals.
  let founderTest: FounderTestReadout | undefined;
  try {
    let spent = 0;
    const study = await withAiRequest({ supabase: service, userId: input.userId, plan: input.plan, kind: "bible_study", tier: "fast", allowance: allowanceFor(pre.limits), billedSoFar: () => spent, chargeMember: (err) => stoppedByMember(input.signal, err), requestId: input.requestId, signal: input.signal, assistant: "biblical", session: input.session ?? null, onFounderTest: (readout) => {
      founderTest = readout;
    } }, async ({ client, model, founderHoldMicros }) => {
      modelUsed = model;
      usageId = await reserveQuestion(input.userId, pre.limits);
      let inputTokens = 0;
      let outputTokens = 0;
      let cost = 0;
      // The check runs for a crisis the rules found not to be acute too (a study about suicide): only it can tell a
      // subject from risk to the member that the rules don't read as acute.
      if (safetyModelCheckEnabled()) {
        const checkModel = coachModelIds(process.env).fast;
        // The member's whole message (with the topic, when it was changed on the card) and their earlier questions.
        const checked = said.message ? (said.message.toLowerCase().includes(topic.toLowerCase()) ? said.message : `${said.message}\n${topic}`) : topic;
        try {
          const c = await runSafetyModelCheck({ client, model: checkModel, assistant: "biblical", message: checked, earlier: said.previous, signal: input.signal });
          inputTokens += c.inputTokens;
          outputTokens += c.outputTokens;
          cost += c.costMicros;
          spent = cost;
          if (c.answered) held.checked = true;
          // Every signal that calls for fixed guidance (checkCare): self-harm, danger from others, and a medical
          // emergency (urgent symptoms, a pregnancy warning), which the rules' acute reading sets aside too.
          const care = checkCare(c);
          if (care.eatingCare && !care.guidance) {
            eatingCare = true;
            scripture = retrieve();
            userMessage = messageFor(scripture);
          }
          if (care.guidance) {
            held.crisis = true;
            held.safetyText = studyRequestCare(topic, said.message, said.previous, care).safetyText;
            // The plan is not asked for. The reservation is given back ("rerouted": not the member's failure, never
            // counted, as for a coach draft answered in chat for a safety topic); the check's own cost stays in the
            // app's figures, as it does for every check.
            deferredByCheck = true;
            return { value: null, inputTokens, outputTokens, costMicros: cost, failure: "rerouted" as const };
          }
        } catch (err) {
          // Only a cancel reaches here; the check may have been billed.
          spent = cost + safetyCheckWorstCaseMicros(checkModel);
          throw err;
        }
      }
      const messages: Anthropic.MessageParam[] = [{ role: "user", content: userMessage }];
      // The plan's request loop (biblical-ai-plan-loop.ts): one tool call per reply and every call answered, a plan cut
      // off at the output limit asked again with more room, one corrective request listing the failures.
      let loop: Awaited<ReturnType<typeof runPlanLoop>>;
      try {
        loop = await runPlanLoop({
          client,
          model,
          system: STUDY_PLAN_SYSTEM,
          messages,
          maxTokens: PLAN_TOKENS[days],
          maxAttempts: MAX_ATTEMPTS,
          timeoutMs: PLAN_ATTEMPT_TIMEOUT_MS,
          signal: input.signal,
          checkPlan: (raw) => validatePlan(raw, { days, topic, verseCount: (r) => getPassage(r).filter((v) => v.text).length }),
          checkProse: (plan) => {
            const checked = checkPlanProse(plan, scripture.references);
            planRepairs.set(checked.plan, checked.repairs.length);
            return checked;
          },
          onCost: (c) => {
            cost += c;
            spent = cost;
          },
          // A founder test may not spend more than it holds (what the safety check spent counts first); members: none.
          ...(founderHoldMicros !== null ? { ceilingMicros: Math.max(0, founderHoldMicros - cost) } : {}),
        });
      } catch (err) {
        if (err instanceof PlanRefusedError) throw new AiError("provider", "refused", undefined, cost, "refused");
        throw err;
      }
      planToolCallsMost = Math.max(0, ...loop.toolCallsPerReply);
      // No plan that passed the checks: the system's failure, never counted against the member (migration 114).
      return { value: loop.plan, inputTokens: inputTokens + loop.inputTokens, outputTokens: outputTokens + loop.outputTokens, costMicros: cost, failure: loop.plan ? null : "invalid_output" };
    });
    claimHeld = true;
    if (deferredByCheck) {
      // Nothing generated: the Biblical AI question reserved for the study is given back too.
      if (usageId !== null) await service.from("bible_ai_usage").update({ status: "failed", model: modelUsed, feature: "study_plan", latency_ms: Date.now() - started }).eq("id", usageId);
      return studyDeferred(held.safetyText);
    }
    if (planToolCallsMost > 1) logInfo("biblical_ai.multiple_tool_calls", { feature: "study_plan", most: planToolCallsMost });
    if (!study) {
      if (usageId !== null) await service.from("bible_ai_usage").update({ status: "failed", model: modelUsed, feature: "study_plan", latency_ms: Date.now() - started }).eq("id", usageId);
      // Not counted as a Biblical AI question, nor against the month's AI allowance (migration 114: a study the checks
      // rejected is the system's failure). Repeated failures of this kind pause the member's requests for a while
      // (reserve_ai_usage's slow-down) instead, so they can't be repeated at the app's expense without limit.
      return { ok: false, code: "error", error: STUDY_NOT_PREPARED };
    }
    // A request about self-harm, abuse or danger that is not acute (its topic, the member's message or earlier
    // questions) gets the fixed crisis guidance at the top of the study.
    if (held.crisis) study.safety = held.safetyText;
    // No fixed guidance and no answer from the small-model check: the possible-crisis help line at the top, when the
    // member's words match its screen (the study is made as asked).
    else if (!held.checked) {
      const line = possibleCrisisHelpLine([said.message, topic, ...said.previous.slice(-2)]);
      if (line) study.safety = line;
    }
    const { data: row, error } = await service
      .from("biblical_ai_saved_studies")
      .insert({ user_id: input.userId, kind: "plan", title: study.title.slice(0, 120), content: { plan: study }, request_id: input.requestId })
      .select("id")
      .single();
    if (error?.code === "23505") {
      // The same request was sent twice at once (a double tap): the other one saved it; return that study.
      const { data: same } = await service.from("biblical_ai_saved_studies").select("id, content").eq("user_id", input.userId).eq("request_id", input.requestId).maybeSingle();
      if (same) {
        if (usageId !== null) await service.from("bible_ai_usage").update({ status: "failed", model: modelUsed, feature: "study_plan", latency_ms: Date.now() - started }).eq("id", usageId);
        return { ok: true, studyId: same.id as string, study: (same.content as { plan: StudyPlan }).plan, replayed: true, ...(founderTest ? { founderTest } : {}) };
      }
    }
    if (error || !row) throw error ?? new Error("study not saved");
    if (usageId !== null) await service.from("bible_ai_usage").update({ status: "done", model: modelUsed, feature: "study_plan", latency_ms: Date.now() - started }).eq("id", usageId);
    const repaired = planRepairs.get(study) ?? 0;
    if (repaired > 0) logInfo("biblical_ai.study_plan_repaired", { repairs: repaired });
    return { ok: true, studyId: row.id as string, study, replayed: false, ...(founderTest ? { founderTest } : {}) };
  } catch (err) {
    // As for questions: a refusal or a stop after the provider was called counts as "cancelled" (it counts towards
    // the daily and monthly limits), so repeated refusals or abandoned requests can't spend without limit.
    // Running out of time is not the member's doing: it isn't counted, and the message says so (it used to be counted
    // while the message said it wasn't).
    const counted = countedAgainstMember(input.signal, err);
    if (usageId !== null) await service.from("bible_ai_usage").update({ status: counted ? "cancelled" : "failed", model: modelUsed, feature: "study_plan", latency_ms: Date.now() - started }).eq("id", usageId);
    if (input.signal?.aborted) return abortedResult(input.signal, counted && usageId !== null);
    if (err instanceof AiError) {
      if (err.message === "refused") return { ok: false, code: "refused", error: refusedMessage("Biblical AI can't create a study on that topic. Try another topic.", err) };
      // The same study sent again while the first is still being prepared: not generated or counted a second time.
      if (err.code === "in_progress" && err.message === SAME_REQUEST_RUNNING) return { ok: false, code: "rate_limited", error: "This study is already being prepared. Please wait a moment.", retryAfter: err.retryAfterSeconds };
      return { ok: false, code: codeOf(err), error: limitMessage(err), retryAfter: err.retryAfterSeconds };
    }
    logError("biblical_ai.plan", err);
    return { ok: false, code: "error", error: "The study couldn't be created just now. Please try again." };
  } finally {
    if (claimHeld) await forgetRequestId(input.userId, input.requestId);
  }
}
