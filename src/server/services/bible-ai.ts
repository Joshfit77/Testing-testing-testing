import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getServiceSupabase } from "@/lib/supabase/server";
import {
  BIBLE_AI_CONSENT_REQUIRED,
  BIBLE_AI_CUT_SHORT_NOTE,
  BIBLE_AI_DISABLED,
  BIBLE_AI_LIMITS,
  BIBLE_AI_MAX_QUESTION,
  BIBLE_AI_MAX_TOKENS,
  BIBLE_AI_REFUSAL,
  BIBLE_AI_SYSTEM,
  buildBibleAiMessage,
  checkCitations,
  findReferences,
  markUnverified,
  searchTerms,
  type ContextPassage,
} from "@/lib/bible/ai";
import { formatReference } from "@/lib/bible/reference";
import type { Plan } from "@/lib/domain/types";
import { getPassage, passageParts, passageText, searchBible } from "@/server/bible/text";
import type { TextPart } from "@/lib/bible/red-letter";
import { isDemoMode } from "@/server/demo";
import { isAiConfigured } from "@/server/env";
import { isFlagEnabled } from "@/server/flags";
import { logError } from "@/server/log";
import { AiError, FAILURE_COUNTED_NOTE, withAiRequest } from "@/server/services/ai-coach";
import { hasFeature } from "@/lib/domain/plans";
import { isCrisisMessage, modelCheckCanAdd, safetyTextFor } from "@/lib/biblical-ai/answer";
import { checkCare, safetyModelCheckEnabled } from "@/lib/safety/model-check";
import { possibleCrisisHelpLine } from "@/lib/safety/possible-crisis";
import { runSafetyModelCheck, type SafetyCheckResult } from "@/server/services/safety-model-check";
import { costMicros, tokenUsage } from "@/lib/domain/ai-economics";
import { DEFAULT_PROVIDER_DEADLINE_MS, sendOnce } from "@/server/services/provider-deadline";

/*
 * The Bible study helper. Its own quota (bible_ai_usage; the fitness coach's allowance is untouched), its own history
 * (bible_ai_messages) and its own instructions. What the model sees: the member's question, the earlier turns of this
 * conversation, and BSB passages retrieved from the verified text. Never the prayer journal, notes or any other data.
 */

export const BIBLE_AI_MODEL = () => process.env.BIBLE_AI_MODEL || "claude-haiku-5-5";
const MAX_PASSAGE_VERSES = 40;
const MAX_CONTEXT_VERSES = 80;
const HISTORY_TURNS = 6;


/** Passages for a question: any references it names, then verses containing its distinctive words. */
export function retrievePassages(question: string): ContextPassage[] {
  const out: ContextPassage[] = [];
  let verses = 0;
  for (const { ref } of findReferences(question)) {
    if (!ref) continue;
    const vs = getPassage(ref).slice(0, MAX_PASSAGE_VERSES);
    if (!vs.length || verses + vs.length > MAX_CONTEXT_VERSES) continue;
    verses += vs.length;
    out.push({ reference: formatReference(ref), text: vs.map((v) => v.text).join(" ") });
  }
  const terms = searchTerms(question);
  if (terms.length && verses < MAX_CONTEXT_VERSES) {
    // All the words first; if that's too narrow, the two most distinctive.
    const all = searchBible(terms.join(" "), { limit: 12 });
    const hits = all.total ? all.hits : searchBible(terms.slice(0, 2).join(" "), { limit: 12 }).hits;
    for (const h of hits) {
      if (verses >= MAX_CONTEXT_VERSES || out.some((p) => p.reference === h.reference)) continue;
      verses++;
      out.push({ reference: h.reference, text: h.text });
    }
  }
  return out;
}

export interface BibleAnswer {
  ok: true;
  threadId: string;
  answer: string;
  citations: { reference: string; text: string; parts?: TextPart[] }[];
  unverified: string[];
}
export type BibleAskResult =
  | BibleAnswer
  | {
      ok: false;
      code: "unavailable" | "consent_required" | "not_entitled" | "rate_limited" | "quota" | "invalid" | "refused" | "error";
      error: string;
      /** The fixed crisis guidance, when the question called for it and no answer could be given. */
      safety?: string;
    };

export const BIBLE_AI_PRO_ONLY = "The AI Bible study helper is included with Pro All Access. Reading, searching, highlights, journeys, prayer and the 40-day challenge are included in the Free plan.";

/**
 * Whether the helper may send anything to the AI provider for this member, checked before any quota is reserved:
 * the AI kill switch (the `ai_coach` flag turns every AI feature off) and the member's own AI data-sharing consent,
 * the same two conditions as the coach (assertAiAllowed and coachTurn in ai-coach.ts). Null when it may.
 */
export async function bibleAiBlocked(userId: string): Promise<Extract<BibleAskResult, { ok: false }> | null> {
  if (!(await isFlagEnabled("ai_coach"))) return { ok: false, code: "unavailable", error: BIBLE_AI_DISABLED };
  const { data: consent, error } = await getServiceSupabase().from("profiles").select("ai_data_consent_at").eq("id", userId).maybeSingle();
  if (error) {
    // Not knowing must never read as "allowed".
    logError("bible_ai.consent", error);
    return { ok: false, code: "error", error: "Couldn't ask right now. Please try again." };
  }
  if (!consent?.ai_data_consent_at) return { ok: false, code: "consent_required", error: BIBLE_AI_CONSENT_REQUIRED };
  return null;
}

/**
 * Ask the Bible study helper. It is a Pro AI feature (2026-11-13 owner decision: Free members have no generative AI;
 * reading, prayer, journeys and the 40-day challenge stay free) and runs under exactly the same rules as every other
 * AI request (withAiRequest): Pro on the server, the member's AI consent, one request from their monthly allowance,
 * their money budget and the global one, held before the provider is called. Its own daily question limit applies
 * on top.
 */
/**
 * A question to the helper. One that calls for crisis guidance (the Biblical AI's own check) gets the fixed guidance
 * whatever happens: first in the answer, or with the message when no answer can be given (unavailable, limits,
 * refusal or an error). It is never the model's own words. Safety round 6, 4 December 2026.
 */
export async function askBible(userId: string, plan: Plan, questionRaw: string, threadId: string): Promise<BibleAskResult> {
  const crisis = isCrisisMessage(questionRaw);
  // The fixed text for the kind of crisis (a medical emergency, danger from others, a child in danger, or suicide).
  // The holder: the small-model safety check (made inside the request) can add guidance the fixed rules missed.
  const found: FoundGuidance = { guidance: crisis ? safetyTextFor(questionRaw) : null, checked: false };
  const result = await answerBible(userId, plan, questionRaw, threadId, found);
  if (result.ok) return result;
  if (found.guidance) return { ...result, safety: found.guidance };
  // No fixed guidance, and the check did not answer (failed, timed out, switched off, or the question stopped before
  // it): the possible-crisis help line when the question matches its screen (src/lib/safety/possible-crisis.ts).
  const line = found.checked ? null : possibleCrisisHelpLine([questionRaw]);
  return line ? { ...result, safety: line } : result;
}

/**
 * A failure for a question that never reached askBible (the member couldn't be checked because Supabase Auth was
 * unreachable): the fixed crisis guidance when the question calls for it, or else the possible-crisis help line, as
 * askBible gives a question that stops before the small-model check.
 */
export function bibleFailureBeforeAsking(failure: Extract<BibleAskResult, { ok: false }>, questionRaw: string): Extract<BibleAskResult, { ok: false }> {
  const guidance = isCrisisMessage(questionRaw) ? safetyTextFor(questionRaw) : possibleCrisisHelpLine([questionRaw]);
  return guidance ? { ...failure, safety: guidance } : failure;
}

/** The guidance found for a question so far, and whether the small-model check answered for it. */
interface FoundGuidance {
  guidance: string | null;
  checked: boolean;
}

async function answerBible(userId: string, plan: Plan, questionRaw: string, threadId: string, found: FoundGuidance): Promise<BibleAskResult> {
  const question = questionRaw.trim().slice(0, BIBLE_AI_MAX_QUESTION);
  if (question.length < 3) return { ok: false, code: "invalid", error: "Ask a question about the Bible." };
  if (!isAiConfigured() || isDemoMode()) return { ok: false, code: "unavailable", error: "The Bible study helper isn't available yet." };
  const blocked = await bibleAiBlocked(userId);
  if (blocked) return blocked;
  if (!hasFeature(plan, "ai_bible_study")) return { ok: false, code: "not_entitled", error: BIBLE_AI_PRO_ONLY };
  const limits = BIBLE_AI_LIMITS.pro;
  const service = getServiceSupabase();
  const passages = retrievePassages(question);
  // What the safety check cost, for a request that fails after it was sent (billedSoFar).
  let checkSpent = 0;
  // A refusal or a cut-off answer counted past the day's free failures (migration 114): the member is told so.
  let counted = false;
  try {
    const result = await withAiRequest({ supabase: service, userId, plan, kind: "bible_study", tier: "fast", billedSoFar: () => checkSpent, onCounted: () => { counted = true; } }, async ({ client, model }) => {
      // The helper's own daily and monthly question limits, on top of the member's AI allowance.
      const { data: usageId, error: quotaError } = await service.rpc("reserve_bible_ai_usage", { p_user_id: userId, p_per_minute: limits.perMinute, p_daily: limits.daily, p_monthly: limits.monthly });
      if (quotaError) {
        if (quotaError.message?.includes("bible_ai_rate_limited")) throw new AiError("rate_limited", "That's a lot of questions at once. Please wait a minute.", 60);
        if (quotaError.message?.includes("bible_ai_quota")) throw new AiError("quota", `You've reached today's limit of ${limits.daily} Bible questions. The Bible is free to read and search.`);
        logError("bible_ai.reserve", quotaError);
        throw new AiError("metering_unavailable", "Couldn't ask right now. Please try again.");
      }
      const { data: history } = await service.from("bible_ai_messages").select("role, content").eq("user_id", userId).eq("thread_id", threadId).order("created_at", { ascending: false }).limit(HISTORY_TURNS);
      // Every signal that calls for fixed guidance (checkCare): self-harm, danger from others, and a medical emergency
      // (urgent symptoms, a pregnancy warning). A medical emergency the rules found is read again with what the check
      // adds (an overdose it reads as self-harm too: the crisis-line text follows the medical one). This helper has no
      // eating-disorder care of its own, so an eating_disorder signal adds nothing here.
      const applyCheck = (c: SafetyCheckResult | null) => {
        if (c?.answered) found.checked = true;
        const care = checkCare(c);
        if (care.guidance) found.guidance = safetyTextFor(question, null, earlier, care);
      };
      const earlier = [...(history ?? [])].filter((m) => m.role === "user").map((m) => String(m.content)).slice(0, 2).reverse();
      // KI-04: the same small-model safety check the Biblical AI and the coach make, alongside the answer (no added
      // wait), when the fixed rules found nothing or only a medical emergency (modelCheckCanAdd). It never stops an
      // answer; a failed check leaves the rules alone.
      const checking: Promise<SafetyCheckResult | null> = modelCheckCanAdd(question) && safetyModelCheckEnabled()
        ? runSafetyModelCheck({ client, model, assistant: "biblical", message: question, earlier }).then((c) => { checkSpent = c.costMicros; return c; })
        : Promise.resolve(null);
      let msg: Anthropic.Message;
      try {
        msg = await sendOnce(DEFAULT_PROVIDER_DEADLINE_MS, undefined, (options) => client.messages.create({
          model,
          max_tokens: BIBLE_AI_MAX_TOKENS,
          system: BIBLE_AI_SYSTEM,
          messages: [
            ...[...(history ?? [])].reverse().map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 4000) })),
            { role: "user" as const, content: buildBibleAiMessage(question, passages) },
          ],
        }, options));
      } catch (err) {
        await Promise.all([checking.then(applyCheck), service.from("bible_ai_usage").update({ status: "failed", model }).eq("id", usageId as number)]);
        throw err;
      }
      const check0 = await checking;
      applyCheck(check0);
      // No fixed guidance and no answer from the check: the possible-crisis help line, first, when the question matches.
      const guidance = found.guidance ?? (found.checked ? null : possibleCrisisHelpLine([question]));
      const usage = {
        inputTokens: msg.usage.input_tokens + (check0?.inputTokens ?? 0),
        outputTokens: msg.usage.output_tokens + (check0?.outputTokens ?? 0),
        costMicros: costMicros(model, tokenUsage(msg.usage)) + (check0?.costMicros ?? 0),
        usage: msg.usage,
      };
      if (msg.stop_reason === "refusal") {
        // Nothing is saved and the helper's own question count is given back. The provider call is a "refused" failure
        // (migration 114): given back for the first 10 in any 24 hours, then counted as an ordinary request.
        await service.from("bible_ai_usage").update({ status: "failed", model }).eq("id", usageId as number);
        return { value: { ok: false, code: "refused", error: BIBLE_AI_REFUSAL } as BibleAskResult, ...usage, failure: "refused" as const };
      }
      const raw = msg.content
        .filter((b) => b.type === "text")
        .map((b) => (b as { text: string }).text)
        .join("\n")
        .trim();
      const check = checkCitations(raw, (r) => getPassage(r).length > 0);
      const marked = markUnverified(raw || "I couldn't answer that. Try asking it another way.", check.unverified);
      // Out of room mid-answer: what was written is still shown, and said to be incomplete.
      const written = msg.stop_reason === "max_tokens" ? `${marked}\n\n${BIBLE_AI_CUT_SHORT_NOTE}` : marked;
      // The fixed crisis guidance comes first, and is saved with the answer so it is there when the history is read.
      const answer = guidance ? `${guidance}\n\n${written}` : written;
      const citations = check.verified.slice(0, 12).map((r) => ({ reference: formatReference(r), text: passageText(r) ?? "", parts: passageParts(r) ?? undefined }));
      // Explicit, distinct times so the question and its answer never tie when read back as history.
      const askedAt = new Date();
      const answeredAt = new Date(askedAt.getTime() + 1);
      const [saved, metered] = await Promise.all([
        service.from("bible_ai_messages").insert([
          { user_id: userId, thread_id: threadId, role: "user", content: question, citations: [], created_at: askedAt.toISOString() },
          { user_id: userId, thread_id: threadId, role: "assistant", content: answer.slice(0, 20000), citations: citations.map((c) => c.reference), created_at: answeredAt.toISOString() },
        ]),
        service.from("bible_ai_usage").update({ status: "done", model, input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens }).eq("id", usageId as number),
      ]);
      if (saved.error) logError("bible_ai.history", saved.error);
      if (metered.error) logError("bible_ai.usage", metered.error);
      // Cut off at the output limit (shown, marked incomplete): a "truncated" failure, as in the coach (migration 114).
      return { value: { ok: true, threadId, answer, citations, unverified: check.unverified } as BibleAskResult, ...usage, failure: msg.stop_reason === "max_tokens" ? ("truncated" as const) : null };
    });
    if (!counted) return result;
    return result.ok ? { ...result, answer: `${result.answer}\n\n${FAILURE_COUNTED_NOTE}` } : { ...result, error: `${result.error} ${FAILURE_COUNTED_NOTE}` };
  } catch (err) {
    if (err instanceof AiError) return { ok: false, code: bibleCode(err.code), error: err.message };
    logError("bible_ai.call", err);
    return { ok: false, code: "error", error: "The helper couldn't answer just now. Please try again." };
  }
}

function bibleCode(code: AiError["code"]): Extract<BibleAskResult, { ok: false }>["code"] {
  if (code === "not_entitled") return "not_entitled";
  if (code === "consent_required") return "consent_required";
  if (code === "rate_limited" || code === "in_progress" || code === "busy") return "rate_limited";
  if (code === "quota" || code === "budget_member") return "quota";
  if (code === "not_configured" || code === "disabled" || code === "budget_global" || code === "not_open") return "unavailable";
  return "error";
}

/** Questions left today, for the page. */
export async function bibleAiRemainingToday(userId: string, plan: Plan): Promise<number> {
  if (!hasFeature(plan, "ai_bible_study")) return 0;
  const limits = BIBLE_AI_LIMITS.pro;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await getServiceSupabase().from("bible_ai_usage").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("status", "failed").gte("created_at", since);
  return Math.max(0, limits.daily - (count ?? 0));
}
