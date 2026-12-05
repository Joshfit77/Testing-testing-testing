import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { toolCallParams } from "@/lib/biblical-ai/model-params";
import { providerErrorSummary } from "@/lib/ai/provider-error";
import { toolUsesOf } from "@/lib/ai/tool-results";
import { costMicros, priceFor, tokenUsage } from "@/lib/domain/ai-economics";
import { buildSafetyCheckMessage, parseSafetyChecks, SAFETY_CHECK_MAX_INPUT_TOKENS, SAFETY_CHECK_MAX_TOKENS, SAFETY_CHECK_SYSTEM, SAFETY_CHECK_TIMEOUT_MS, SAFETY_CHECK_TOOL, type SafetyCheckFinding } from "@/lib/safety/model-check";
import { logError } from "@/server/log";
import { sendOnce } from "@/server/services/provider-deadline";

/**
 * The small-model safety check's request (src/lib/safety/model-check.ts; OFF unless AI_SAFETY_MODEL_CHECK=on). It is
 * made inside the member's own reserved request, after the usual checks (kill switches, allowance, consent, budgets),
 * and its cost is added to that request's. It never stops an answer: if it fails or runs out of time, the answer goes
 * ahead with the fixed rules alone, and what it may have cost is still counted.
 */

export interface SafetyCheckResult extends SafetyCheckFinding {
  /** Whether the model answered (false: failed or out of time, so the rules alone apply). */
  answered: boolean;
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
    return {
      ...finding,
      answered: calls.length > 0,
      toolCalls: calls.length,
      costMicros: costMicros(o.model, usage),
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadTokens: usage.cacheRead,
      cacheWriteTokens: usage.cacheWrite,
      ms: Date.now() - started,
      error: null,
    };
  } catch (err) {
    // A cancel by the member is theirs to make: passed on. Anything else: the rules alone. A request the provider
    // refused with an error status was not billed; one cut off or lost on the way may have been, so it is counted at
    // its worst case.
    if (o.signal?.aborted) throw err;
    logError("ai.safety_model_check", err, providerErrorSummary(err));
    const status = err instanceof Anthropic.APIError && typeof err.status === "number" ? err.status : null;
    return {
      categories: [],
      dangerFromOthers: false,
      crisis: false,
      answered: false,
      toolCalls: 0,
      costMicros: status !== null ? 0 : safetyCheckWorstCaseMicros(o.model),
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      ms: Date.now() - started,
      error: { status, name: err instanceof Error ? err.name : "Error" },
    };
  }
}
