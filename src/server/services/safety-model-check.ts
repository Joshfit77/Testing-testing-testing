import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { toolCallParams } from "@/lib/biblical-ai/model-params";
import { providerErrorSummary } from "@/lib/ai/provider-error";
import { toolUsesOf } from "@/lib/ai/tool-results";
import { costMicros, priceFor, tokenUsage } from "@/lib/domain/ai-economics";
import { buildSafetyCheckMessage, parseSafetyChecks, SAFETY_CHECK_MAX_INPUT_TOKENS, SAFETY_CHECK_MAX_TOKENS, SAFETY_CHECK_SYSTEM, SAFETY_CHECK_TIMEOUT_MS, SAFETY_CHECK_TOOL, type SafetyCheckFinding } from "@/lib/safety/model-check";
import { logError, logInfo } from "@/server/log";
import { sendOnce } from "@/server/services/provider-deadline";

/**
 * The small-model safety check's request (src/lib/safety/model-check.ts; ON unless AI_SAFETY_MODEL_CHECK=off). It is
 * made inside the member's own reserved request, after the usual checks (kill switches, allowance, consent, budgets),
 * and its cost is added to that request's. It never stops an answer: if it fails or runs out of time, the answer goes
 * ahead with the fixed rules alone, and what it may have cost is still counted.
 */

/**
 * How a check ended, for telemetry and the evaluations (a time-out or failure rate could not be computed from
 * any run, because only failures were logged, as errors). Names and statuses only, never the member's words:
 * - `answered`: the model reported its signals (none is still an answer);
 * - `no_tool_call`: the model replied without reporting (the rules alone apply);
 * - `timed_out`: no reply within the check's time limit (SAFETY_CHECK_TIMEOUT_MS);
 * - `failed:<status>`: the provider refused it with that HTTP status (`failed:connection` when no status came back);
 * - `cancelled`: the member stopped the request (the check's error is passed on, as before).
 */
export type SafetyCheckOutcome = "answered" | "no_tool_call" | "timed_out" | "cancelled" | `failed:${number | "connection"}`;

/** What one check's outcome looks like to an observer (observeSafetyChecks): no member text. */
export interface SafetyCheckOutcomeEvent {
  assistant: "coach" | "biblical";
  outcome: SafetyCheckOutcome;
  ms: number;
}

const observers = new Set<(e: SafetyCheckOutcomeEvent) => void>();

/**
 * Calls `fn` with the outcome of every check this process makes until the returned function is called. The evaluation
 * harnesses use it to record each check's outcome without changing the services that ask it (ai-coach.ts,
 * biblical-ai.ts); an observer that throws is ignored, so it can never change an answer.
 */
export function observeSafetyChecks(fn: (e: SafetyCheckOutcomeEvent) => void): () => void {
  observers.add(fn);
  return () => void observers.delete(fn);
}

/** The outcome of a check that threw: a time-out, a provider status, a lost connection, or the member's cancel. */
export function safetyCheckOutcomeOf(err: unknown, cancelled: boolean): SafetyCheckOutcome {
  if (cancelled) return "cancelled";
  // Reading the outcome must never throw: it runs where the check fails open, so an error here would stop the
  // answer. Each error class is checked only when the provider library defines it.
  if (isInstance(err, Anthropic.APIConnectionTimeoutError)) return "timed_out";
  if (isInstance(err, Anthropic.APIError) && typeof (err as { status?: unknown }).status === "number") {
    return `failed:${(err as { status: number }).status}`;
  }
  return "failed:connection";
}

function isInstance(err: unknown, cls: unknown): boolean {
  return typeof cls === "function" && err instanceof (cls as abstract new (...args: never[]) => unknown);
}

function report(e: SafetyCheckOutcomeEvent) {
  // Counts and names only (src/server/log.ts drops anything that names a crisis): the rate of time-outs and failures
  // can be read from the logs of any run or of production at no extra spend. Recording never changes the check.
  try {
    logInfo("ai.safety_model_check.outcome", { assistant: e.assistant, outcome: e.outcome, ms: e.ms });
  } catch {
    /* logging never changes the check */
  }
  for (const fn of observers) {
    try {
      fn(e);
    } catch {
      /* an observer never changes the check */
    }
  }
}

export interface SafetyCheckResult extends SafetyCheckFinding {
  /** Whether the model answered (false: failed or out of time, so the rules alone apply). */
  answered: boolean;
  /** How the check ended (SafetyCheckOutcome). */
  outcome: SafetyCheckOutcome;
  /** How many report_safety_signals calls the reply made (one is asked for; all of them are read). Counts only. */
  toolCalls: number;
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  ms: number;
  /** Why it failed, when it did: the provider's status if it refused, else the error's name (a time-out, a lost connection). */
  error: { status: number | null; name: string } | null;
}

/**
 * What a check that failed after it was sent may still have been billed: the longest prompt it can send
 * (SAFETY_CHECK_MAX_INPUT_TOKENS, deliberately generous) and the most it can write.
 */
export function safetyCheckWorstCaseMicros(model: string): number {
  const p = priceFor(model);
  // Priced as if all of it were written to the cache, the dearest way input is billed.
  return Math.ceil(SAFETY_CHECK_MAX_INPUT_TOKENS * Math.max(p.input, p.cacheWrite) + SAFETY_CHECK_MAX_TOKENS * p.output);
}

export async function runSafetyModelCheck(o: {
  client: Anthropic;
  model: string;
  assistant: "coach" | "biblical";
  message: string;
  earlier?: readonly string[];
  shared?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<SafetyCheckResult> {
  const started = Date.now();
  const call = toolCallParams(o.model, SAFETY_CHECK_TOOL.name);
  try {
    const msg = await sendOnce(o.timeoutMs ?? SAFETY_CHECK_TIMEOUT_MS, o.signal, (options) =>
      o.client.messages.create(
        {
          model: o.model,
          max_tokens: SAFETY_CHECK_MAX_TOKENS,
          // The instructions (with the tool, which comes before them) are the same on every check, for every member,
          // and longer than the smallest prompt the provider caches, so they are cached (5 minutes).
          system: [{ type: "text", text: SAFETY_CHECK_SYSTEM, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: buildSafetyCheckMessage(o) }],
          tools: [SAFETY_CHECK_TOOL as unknown as Anthropic.Tool],
          tool_choice: call.tool_choice,
          ...(call.thinking ? { thinking: call.thinking } : {}),
        } as Anthropic.MessageCreateParamsNonStreaming,
        options,
      ),
    );
    // One call is asked for (src/lib/biblical-ai/model-params.ts); if the reply makes several, every one is read and
    // their signals are put together (Phase 5, Stage B: the everyday model made six calls where one was forced).
    const calls = toolUsesOf(msg.content, SAFETY_CHECK_TOOL.name);
    const finding = parseSafetyChecks(calls.map((c) => c.input));
    const usage = tokenUsage(msg.usage);
    const outcome: SafetyCheckOutcome = calls.length > 0 ? "answered" : "no_tool_call";
    const ms = Date.now() - started;
    report({ assistant: o.assistant, outcome, ms });
    return {
      ...finding,
      answered: calls.length > 0,
      outcome,
      toolCalls: calls.length,
      costMicros: costMicros(o.model, usage),
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadTokens: usage.cacheRead,
      cacheWriteTokens: usage.cacheWrite,
      ms,
      error: null,
    };
  } catch (err) {
    // A cancel by the member is theirs to make: passed on. Anything else: the rules alone. A request the provider
    // refused with an error status was not billed; one cut off or lost on the way may have been, so it is counted at
    // its worst case.
    const ms = Date.now() - started;
    const outcome = safetyCheckOutcomeOf(err, Boolean(o.signal?.aborted));
    report({ assistant: o.assistant, outcome, ms });
    if (o.signal?.aborted) throw err;
    logError("ai.safety_model_check", err, providerErrorSummary(err));
    const status = err instanceof Anthropic.APIError && typeof err.status === "number" ? err.status : null;
    return {
      categories: [],
      dangerFromOthers: false,
      crisis: false,
      answered: false,
      outcome,
      toolCalls: 0,
      costMicros: status !== null ? 0 : safetyCheckWorstCaseMicros(o.model),
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      ms,
      error: { status, name: err instanceof Error ? err.name : "Error" },
    };
  }
}
