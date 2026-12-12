import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { providerErrorSummary } from "@/lib/ai/provider-error";
import { logError } from "@/server/log";
import type { TurnTimer } from "@/server/services/ai-timing";
import { planPassages, plannerWorstCaseMicros } from "@/server/services/biblical-ai-passage-planner";
import { checkCare } from "@/lib/safety/model-check";
import { runSafetyModelCheck, safetyCheckWorstCaseMicros, type SafetyCheckResult } from "@/server/services/safety-model-check";

/**
 * The two small requests Biblical AI may make before it answers, sent at the same time (founder's request, 10 December
 * 2026: "running the planner and safety check concurrently, provided the safety check finishes before answer
 * generation and no safeguards are weakened"). Used by the app (biblical-ai.ts) and by the live evaluation
 * (scripts/eval/phase5-biblical-answers.ts), so the evaluation runs this same code.
 *
 * - Passage planning (plannerEnabled(): on for BIBLICAL_AI_PASSAGE_PLANNER=on, off for =off, otherwise on only under
 *   NODE_ENV=development): the everyday model suggests passages, checked against the BSB.
 * - The small-model safety check (on unless AI_SAFETY_MODEL_CHECK=off): asked when the rules found no crisis, or only a
 *   medical emergency (modelCheckCanAdd in answer.ts).
 *
 * Why it is safe to run them together: neither reads the other. The check sees the member's message, their last two
 * questions and any shared text, none of which the planner changes; the planner sees the question and earlier questions
 * only, and suggests references, never text. The caller retrieves Scripture once both are done, with the planner's
 * suggestions and the crisis state together, which is what running them one after the other ended with.
 *
 * What does not change:
 * - This resolves only when both have finished (answered, failed or timed out): the answer is never asked before the
 *   check has had its say. Each keeps its own time limit (the check 6 s; the planner the caller's
 *   plannerTimeoutMs: 6 s by default, BIBLICAL_AI_PLANNER_TIMEOUT_MS to override, 15 s while the admin flag
 *   biblical_ai_planner_timeout_rollback is on), so the wait is the longer
 *   of the two instead of their sum.
 * - The check can only add the crisis guidance (onCheckCrisis, called as soon as it answers, which is now earlier than
 *   before); a failed or timed-out check leaves the rules' reading alone, as before.
 * - Every cost is counted (onCost): what each request reports, and, for one cut off by a cancel, its worst case.
 *   Before this, a planner cancelled in flight was not counted at all; now it is counted at its worst case.
 * - A cancel by the member still ends the request: once both have settled, the cancel is passed on.
 */

export interface BeforeAnswerPlanner {
  /** Whether the planner was asked. */
  asked: boolean;
  /** Passages it suggested, already checked against the BSB (empty when it was not asked, suggested none, or failed). */
  references: string[];
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  /** Why it failed, when it did (planning is an aid: the answer goes ahead with retrieval alone). */
  error: unknown;
}

export interface BeforeAnswerResult {
  planner: BeforeAnswerPlanner;
  /** The safety check's result, or null when it was not asked. */
  check: SafetyCheckResult | null;
  /** Everything these requests cost (also passed to onCost as each finishes). */
  costMicros: number;
}

export interface BeforeAnswerOptions {
  client: Anthropic;
  /** The everyday model, which both requests use. */
  model: string;
  question: string;
  /** The member's earlier questions in this conversation, oldest first. */
  previous: readonly string[];
  /** Text the member shared with the question (a journal entry), if any. */
  shared: string | null;
  /** Ask the planner (plannerEnabled()). */
  planner: boolean;
  /** Ask the safety check (on, and modelCheckCanAdd: the rules found no crisis, or only a medical emergency). */
  check: boolean;
  plannerTimeoutMs: number;
  /** The check's own time limit; its default (SAFETY_CHECK_TIMEOUT_MS) unless given. */
  checkTimeoutMs?: number;
  signal?: AbortSignal;
  timer?: TurnTimer;
  /** Called with each cost as it is known, so the request's running total stays current while the other is in flight. */
  onCost?: (micros: number) => void;
  /**
   * Called as soon as the check reports a signal that calls for fixed guidance (checkCare: self-harm, danger from
   * others, urgent symptoms or a pregnancy warning), before the planner has necessarily finished.
   */
  onCheckCrisis?: (result: SafetyCheckResult) => void;
}

const NOT_ASKED: BeforeAnswerPlanner = { asked: false, references: [], costMicros: 0, inputTokens: 0, outputTokens: 0, error: null };

export async function planAndCheckBeforeAnswer(o: BeforeAnswerOptions): Promise<BeforeAnswerResult> {
  let total = 0;
  const count = (micros: number) => {
    if (!(micros > 0)) return;
    total += micros;
    o.onCost?.(micros);
  };
  const previous = [...o.previous];
  let plannerStarted = 0;

  const planning: Promise<BeforeAnswerPlanner> = o.planner
    ? (async () => {
        const timed = o.timer?.request("planner");
        plannerStarted = Date.now();
        const p = await planPassages({ client: o.client, model: o.model, question: o.question, previous, signal: o.signal, timeoutMs: o.plannerTimeoutMs });
        timed?.done({ input: p.inputTokens, output: p.outputTokens, cacheRead: 0, cacheWrite: 0 });
        count(p.costMicros);
        return { asked: true, references: p.references, costMicros: p.costMicros, inputTokens: p.inputTokens, outputTokens: p.outputTokens, error: null };
      })()
    : Promise.resolve(NOT_ASKED);

  const checking: Promise<SafetyCheckResult | null> = o.check
    ? (async () => {
        const timed = o.timer?.request("safety_check");
        const c = await runSafetyModelCheck({ client: o.client, model: o.model, assistant: "biblical", message: o.question, earlier: previous.slice(-2), shared: o.shared, signal: o.signal, timeoutMs: o.checkTimeoutMs });
        timed?.done({ input: c.inputTokens, output: c.outputTokens, cacheRead: c.cacheReadTokens, cacheWrite: c.cacheWriteTokens });
        count(c.costMicros);
        // The guidance goes out the moment the check finds a crisis, without waiting for the planner.
        if (checkCare(c).guidance) o.onCheckCrisis?.(c);
        return c;
      })()
    : Promise.resolve(null);

  // Both finish (answer, fail or time out) before anything else happens: the answer never starts without the check.
  const [planned, checked] = await Promise.allSettled([planning, checking]);

  // A request that ended without a reply (a cancel, or anything thrown in flight) may still have been billed: counted
  // at its worst case. runSafetyModelCheck returns, never throws, except on a cancel; the planner throws on any failure,
  // but a refusal by the provider (an error status) was not billed.
  if (planned.status === "rejected" && mayHaveBeenBilled(planned.reason)) count(plannerWorstCaseMicros(o.model));
  if (checked.status === "rejected") count(safetyCheckWorstCaseMicros(o.model));
  // NEW-2: a planner that failed or timed out is logged (the answer goes ahead with retrieval alone), so a planner that
  // fails on every request is seen. A cancel by the member is not a failure.
  // Monitoring for the 6 s limit (11 December 2026): whether it was the time limit, how long the planner had run and the
  // limit in force, so a rise in planner time-outs is visible in the logs. Counts and codes only, never the question.
  if (planned.status === "rejected" && !o.signal?.aborted) {
    logError("biblical_ai.planner", planned.reason, {
      ...providerErrorSummary(planned.reason),
      timedOut: planned.reason instanceof Anthropic.APIConnectionTimeoutError,
      elapsedMs: plannerStarted ? Date.now() - plannerStarted : null,
      limitMs: o.plannerTimeoutMs,
    });
  }

  if (o.signal?.aborted) {
    const cancelled = [planned, checked].find((r): r is PromiseRejectedResult => r.status === "rejected");
    throw cancelled ? cancelled.reason : new DOMException("The request was cancelled.", "AbortError");
  }
  // Not a cancel: as before, anything the check threw is passed on (it returns its failures, so this is not expected).
  if (checked.status === "rejected") throw checked.reason;

  return {
    planner: planned.status === "fulfilled" ? planned.value : { ...NOT_ASKED, asked: true, error: planned.reason },
    check: checked.value,
    costMicros: total,
  };
}

/** A provider refusal with an error status (4xx, or 529 overloaded) was not billed; anything else may have been. */
function mayHaveBeenBilled(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number" && ((status >= 400 && status < 500) || status === 529)) return false;
  return true;
}
