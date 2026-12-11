import Anthropic from "@anthropic-ai/sdk";
import { ANSWER_TOOL, normalizeRawAnswer, rawAnswerSchema, type RawAnswer, type ValidationResult } from "@/lib/biblical-ai/answer";
import { callToolMessage, toolCallParams } from "@/lib/biblical-ai/model-params";
import { answerEveryToolCall, toolUsesOf } from "@/lib/ai/tool-results";
import { correctionMessage } from "@/lib/biblical-ai/prompt";
import { cacheControl, cacheTtlFor } from "@/lib/ai/prompt-cache";
import { costMicros, tokenUsage } from "@/lib/domain/ai-economics";
import type { TurnTimer } from "@/server/services/ai-timing";
import { DEFAULT_PROVIDER_DEADLINE_MS, sendOnce } from "@/server/services/provider-deadline";

/**
 * The Biblical AI answer request, shared by the app (biblical-ai.ts) and the live evaluation, so the evaluation measures
 * exactly what members get. At most `maxAttempts` requests to the main model, then, if nothing usable came back, one
 * request to the fallback model:
 *
 * - Models that can't be forced to call a tool (Claude Sonnet 5.5): the answer is requested as structured output
 *   (`output_config.format`, the answer schema), which guarantees its shape. The first live evaluation (2026-11-29)
 *   found Sonnet answering in plain text instead of calling the tool on 40 of 142 turns. If the API refuses
 *   structured output for a model (400), that model goes back to the tool with `auto` and a nudge.
 * - Other models (Claude Haiku 5.5): the tool is forced, thinking off.
 * - Cut off at the output limit: asked again from the start with 1.6 times the room. With `freeCutOffRetry` (quick
 *   answers), the first such re-ask doesn't use up the corrective request (Phase 5, Stage B: five quick answers cut off
 *   at the limit used their only retry, so failures in the re-asked answer were never corrected).
 * - An answer that fails the checks gets one corrective request listing the failures; the corrected answer replaces the
 *   first only if it is at least as good. If that corrective request fails in a way the provider doesn't bill (refused
 *   as invalid, rate-limited, overloaded, a server error), the first answer, already checked, is kept instead of the
 *   question failing (Phase 5, Stage B: members would have seen an error after an answer had been paid for).
 * - No usable answer from the main model (text instead of an answer twice, cut off twice): one request to the
 *   fallback model (Haiku, forced tool), so the member still gets a checked answer.
 * - One tool call per reply is asked for; if a reply makes several anyway, the first whose answer has the required
 *   structure is read, and every call is answered when the model is asked again (src/lib/ai/tool-results.ts).
 */

export interface AnswerLoopOptions {
  client: Anthropic;
  model: string;
  /** Asked once if the main model gave nothing usable (omit or equal to `model` for none). */
  fallbackModel?: string;
  system: string;
  messages: Anthropic.MessageParam[];
  maxTokens: number;
  maxAttempts: number;
  /** The main model's first cut-off answer is asked again without counting as an attempt (not for the fallback). */
  freeCutOffRetry?: boolean;
  validate: (raw: RawAnswer) => ValidationResult;
  signal?: AbortSignal;
  timeoutMs?: number;
  onStatus?: (status: "checking") => void;
  /**
   * Called before each request with its model, output limit and size; may throw to stop (a budget), and may return a
   * function called afterwards with what the request cost (or 0 if it failed).
   */
  beforeCall?: (req: { model: string; maxTokens: number; inputChars: number }) => ((costMicros: number) => void) | void;
  /** Called with each request's cost as soon as it is known, so a later failure doesn't lose what was already billed. */
  onCost?: (costMicros: number) => void;
  /** Where the question's time goes (performance plan, rank 2): each request's send and finish, with its tokens. */
  timer?: TurnTimer;
  /**
   * The most this question's answer requests may spend (KI-07). Once what they have cost reaches it, no further request
   * is sent (no corrective request, cut-off re-ask or fallback): the best checked answer so far is kept, or, with none,
   * the caller's Scripture-centred fallback is shown. The first request is always sent. So one question costs at most
   * this plus the one request that crossed it. Omit for no ceiling.
   */
  ceilingMicros?: number;
}

/** One request of a question, as an evaluation records it: counts only, never the member's or the model's text. */
export interface AnswerRequestLog {
  model: string;
  /** Why the reply stopped ("tool_use", "end_turn", "max_tokens", "refusal"), or "error" when the request failed. */
  stopReason: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costMicros: number;
  ms: number;
}

export interface AnswerLoopResult {
  validated: ValidationResult | null;
  /** The checks' failures on the first answer that could be read. */
  firstFailures: string[];
  /** The first answer that could be read, as checked; the same object as `validated` when it was kept. */
  firstChecked: ValidationResult | null;
  /** Each request in order, failed ones included (Phase 5, Stage B C19: the evaluation kept only totals). */
  requests: AnswerRequestLog[];
  attempts: number;
  stopReasons: string[];
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  /** Everything the model wrote, before any check removed anything. */
  modelOutput: string;
  /** True when a further request was not sent because the question had reached its ceiling (ceilingMicros). */
  stoppedAtCeiling?: boolean;
  /** The model whose answer was kept (the fallback model if it was used). */
  answeredBy: string | null;
  usedFallback: boolean;
  usedStructuredOutput: boolean;
  /** Where an answer didn't match the required structure (field and problem), for diagnosis. */
  schemaIssues: string[];
  /** Answer checks failed or were corrected, plus unreadable or cut-off answers (for the app's metrics). */
  validationFailures: number;
  /**
   * How many answer-tool calls each reply in tool mode made (one is asked for; Stage B saw six or more in one reply).
   * Counts only, for the app's metrics and the evaluation.
   */
  toolCallsPerReply: number[];
  /** The API refused structured output for the model during this question; it answered with the tool instead. */
  structuredOutputRefused: boolean;
  /**
   * The corrective request failed with an error the provider doesn't bill, and the first answer (already checked) was
   * kept: its HTTP status and error type, never its text. Null when no corrective request failed.
   */
  correctionError: { status: number; type: string } | null;
}

/** Models for which the API refused structured output in this process: they use the tool with a nudge instead. */
const structuredRefused = new Set<string>();

/** The answer schema as a structured-output format: every object closed (`additionalProperties: false`). */
function closeObjects(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(closeObjects);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) out[k] = closeObjects(v);
  if (out.type === "object") out.additionalProperties = false;
  return out;
}
export const ANSWER_FORMAT = { type: "json_schema" as const, schema: closeObjects(ANSWER_TOOL.input_schema) as Record<string, unknown> };

/** The added instruction when the answer is requested as structured output instead of a tool call. */
export const STRUCTURED_NOTE =
  "For this reply, give the complete answer as the JSON object the response format requires, with the same fields as submit_study (there is no tool to call).";

type Mode = "structured" | "tool";

function modeFor(model: string): Mode {
  return !toolCallParams(model, ANSWER_TOOL.name).forced && !structuredRefused.has(model) ? "structured" : "tool";
}

/**
 * The answer in a reply. In tool mode, a reply may call the answer tool more than once (asked for one call): the first
 * call whose answer has the required structure is read, else the first call (its structure problems are then named).
 */
function readAnswer(msg: Anthropic.Message, mode: Mode): { input: unknown; toolUseId: string | null; calls: number } {
  if (mode === "tool") {
    const calls = toolUsesOf(msg.content, ANSWER_TOOL.name);
    const block = calls.find((c) => rawAnswerSchema.safeParse(normalizeRawAnswer(c.input)).success) ?? calls[0];
    return block ? { input: block.input, toolUseId: block.id, calls: calls.length } : { input: null, toolUseId: null, calls: 0 };
  }
  const text = msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return { input: JSON.parse(text), toolUseId: null, calls: 0 };
  } catch {
    return { input: null, toolUseId: null, calls: 0 };
  }
}

/** The provider's own error message, when it sent one (the SDK's message otherwise). */
function providerMessage(err: InstanceType<typeof Anthropic.APIError>): string {
  const body = err.error as { error?: { message?: unknown } } | undefined;
  return typeof body?.error?.message === "string" ? body.error.message : err.message;
}

/** The provider's error type ("invalid_request_error", "overloaded_error", ...), or "unknown". */
function providerErrorType(err: InstanceType<typeof Anthropic.APIError>): string {
  const body = err.error as { error?: { type?: unknown } } | undefined;
  return typeof body?.error?.type === "string" ? body.error.type : "unknown";
}

/**
 * A 400 about structured output itself (the response format or its schema): the model answers with the tool from now
 * on. Any other 400 (a request the API refuses for another reason) is an error, not a reason to stop using structured
 * output in this process: before Phase 5's review, any 400 switched the model to the tool for good.
 */
export function isStructuredOutputRefusal(err: unknown): boolean {
  if (!(err instanceof Anthropic.BadRequestError)) return false;
  const message = providerMessage(err);
  return !/^messages\b/.test(message) && /output_config|output_format|json_schema|structured output|response format|\bformat\b/i.test(message);
}

/**
 * A request that failed in a way the provider doesn't bill and that isn't the member's or the server's doing: refused
 * as invalid (400), rate-limited (429), overloaded (529) or a server error (5xx). Cancels, time-outs, lost connections
 * and refused credentials are not (they end the question as before).
 */
function unbilledProviderFailure(err: unknown, signal?: AbortSignal): { status: number; type: string } | null {
  if (signal?.aborted || !(err instanceof Anthropic.APIError) || typeof err.status !== "number") return null;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return null;
  if (err.status !== 400 && err.status !== 429 && err.status < 500) return null;
  return { status: err.status, type: providerErrorType(err) };
}

export async function runAnswerLoop(o: AnswerLoopOptions): Promise<AnswerLoopResult> {
  const r: AnswerLoopResult = { validated: null, firstFailures: [], firstChecked: null, requests: [], attempts: 0, stopReasons: [], costMicros: 0, inputTokens: 0, outputTokens: 0, modelOutput: "", answeredBy: null, usedFallback: false, usedStructuredOutput: false, validationFailures: 0, schemaIssues: [], toolCallsPerReply: [], structuredOutputRefused: false, correctionError: null };
  let sawAnswer = false;
  /** At or over the question's ceiling with at least one request sent: send nothing more (KI-07). */
  const atCeiling = (): boolean => {
    if (o.ceilingMicros === undefined || r.attempts === 0 || r.costMicros < o.ceilingMicros) return false;
    r.stoppedAtCeiling = true;
    return true;
  };

  async function ask(model: string, messages: Anthropic.MessageParam[], maxTokens: number): Promise<{ msg: Anthropic.Message; mode: Mode }> {
    const mode = modeFor(model);
    const call = toolCallParams(model, ANSWER_TOOL.name);
    // The instructions are the same for every question: cached for 1 hour on the larger model when
    // AI_CACHE_LARGER_MODEL_TTL=1h, otherwise 5 minutes as before (src/lib/ai/prompt-cache.ts).
    const ttl = cacheTtlFor(model);
    const system: Anthropic.TextBlockParam[] = [{ type: "text", text: o.system, cache_control: cacheControl(ttl) }];
    if (mode === "structured") system.push({ type: "text", text: STRUCTURED_NOTE });
    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: maxTokens,
      system,
      messages,
      ...(mode === "structured"
        ? { output_config: { format: ANSWER_FORMAT } }
        : { tools: [ANSWER_TOOL as unknown as Anthropic.Tool], tool_choice: call.tool_choice }),
      ...(call.thinking ? { thinking: call.thinking } : {}),
    } as Anthropic.MessageCreateParamsNonStreaming;
    const inputChars = o.system.length + JSON.stringify(messages).length + JSON.stringify(mode === "structured" ? ANSWER_FORMAT : ANSWER_TOOL).length;
    const settle = o.beforeCall?.({ model, maxTokens, inputChars });
    const sentAt = Date.now();
    const timed = o.timer?.request(sawAnswer ? "correction" : "answer");
    let msg: Anthropic.Message;
    try {
      // Only options that are set: the client refuses an undefined timeout.
      // One send per attempt: a timed-out attempt is never re-sent by the SDK (provider-deadline.ts).
      msg = await sendOnce(o.timeoutMs ?? DEFAULT_PROVIDER_DEADLINE_MS, o.signal, (options) => o.client.messages.create(params, options));
    } catch (err) {
      settle?.(0);
      timed?.done();
      r.requests.push({ model, stopReason: "error", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costMicros: 0, ms: Date.now() - sentAt });
      // Structured output refused for this model: use the tool (with a nudge) from now on, and ask again.
      if (mode === "structured" && isStructuredOutputRefusal(err)) {
        structuredRefused.add(model);
        r.structuredOutputRefused = true;
        return ask(model, messages, maxTokens);
      }
      throw err;
    }
    const used = tokenUsage(msg.usage, ttl);
    timed?.done(used);
    const cost = costMicros(model, used);
    settle?.(cost);
    r.attempts++;
    r.costMicros += cost;
    o.onCost?.(cost);
    r.inputTokens += msg.usage.input_tokens;
    r.outputTokens += msg.usage.output_tokens;
    r.stopReasons.push(msg.stop_reason ?? "none");
    r.requests.push({
      model,
      stopReason: msg.stop_reason ?? "none",
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
      costMicros: cost,
      ms: Date.now() - sentAt,
    });
    r.modelOutput += JSON.stringify(msg.content);
    if (mode === "structured") r.usedStructuredOutput = true;
    return { msg, mode };
  }

  /** One model's attempts; returns whether the loop should stop (refusal). */
  async function attempts(model: string, maxAttempts: number, isFallback: boolean): Promise<boolean> {
    const messages = [...o.messages];
    let budget = o.maxTokens;
    let cutOffRetried = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (atCeiling()) break;
      let reply: { msg: Anthropic.Message; mode: Mode };
      try {
        reply = await ask(model, messages, budget);
      } catch (err) {
        // A checked answer is already in hand (this was the corrective request): keep it rather than fail the question.
        const failure = r.validated ? unbilledProviderFailure(err, o.signal) : null;
        if (!failure) throw err;
        r.correctionError = failure;
        return false;
      }
      const { msg, mode } = reply;
      if (msg.stop_reason === "refusal") return true;
      // Cut off at the output limit: the answer is incomplete, so ask again from the start with more room.
      if (msg.stop_reason === "max_tokens") {
        r.validationFailures++;
        budget = Math.round(o.maxTokens * 1.6);
        if (o.freeCutOffRetry && !isFallback && !cutOffRetried) {
          cutOffRetried = true;
          attempt--;
        }
        continue;
      }
      o.onStatus?.("checking");
      const { input, toolUseId, calls } = readAnswer(msg, mode);
      if (mode === "tool") r.toolCallsPerReply.push(calls);
      const raw = rawAnswerSchema.safeParse(normalizeRawAnswer(input));
      if (!raw.success) {
        r.validationFailures++;
        // Which fields were wrong (the retest found Haiku's tool calls rejected twice on 6 of 124 turns, with no way to
        // tell why). Field paths and limits only: never the member's or the model's text.
        const issues = input ? structureIssues(raw.error) : [];
        r.schemaIssues.push(...issues);
        if (attempt >= maxAttempts) break;
        // A call whose answer didn't match the structure: named in its tool result. Text instead of a tool call (or
        // unreadable JSON): asked once more. Every tool call in the reply is answered either way.
        const again = toolUseId ? structureCorrection(issues, "tool") : mode === "structured" ? structureCorrection(issues, "structured") : callToolMessage(ANSWER_TOOL.name);
        messages.push({ role: "assistant", content: msg.content }, answerEveryToolCall(msg.content, toolUseId, again, ANSWER_TOOL.name));
        continue;
      }
      const checked = o.validate(raw.data);
      if (!sawAnswer) {
        r.firstFailures = checked.failures;
        r.firstChecked = checked;
        sawAnswer = true;
      }
      // The corrective attempt replaces the first only if it is at least as good.
      if (!r.validated || checked.failures.length <= r.validated.failures.length) {
        r.validated = checked;
        r.answeredBy = model;
        r.usedFallback = isFallback;
      }
      if (!checked.failures.length || attempt >= maxAttempts) break;
      r.validationFailures += checked.failures.length;
      const correction = correctionMessage(checked.failures, mode === "structured" ? "structured" : "tool", checked.hints);
      messages.push({ role: "assistant", content: msg.content }, answerEveryToolCall(msg.content, toolUseId, correction, ANSWER_TOOL.name));
    }
    return false;
  }

  const refused = await attempts(o.model, o.maxAttempts, false);
  if (refused && !r.validated) throw new RefusedError(r.costMicros);
  if (!r.validated && o.fallbackModel && o.fallbackModel !== o.model && !o.signal?.aborted && !atCeiling()) {
    const fallbackRefused = await attempts(o.fallbackModel, 1, true);
    if (fallbackRefused && !r.validated) throw new RefusedError(r.costMicros);
  }
  if (r.validated?.failures.length) r.validationFailures += r.validated.failures.length;
  return r;
}

/** Field path and problem for each structure error, e.g. "knowledge_used: at most 6 items" (at most 6 listed). */
export function structureIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string[] {
  return error.issues.slice(0, 6).map((i) => `${i.path.map(String).join(".") || "answer"}: ${i.message}`);
}

/** The corrective request after an answer that didn't match the structure, naming what to fix when known. */
export function structureCorrection(issues: string[], mode: Mode): string {
  const again = mode === "tool" ? "Call submit_study again" : "Give the complete answer again as the required JSON object";
  return issues.length
    ? `The answer did not match the required structure:\n${issues.map((i) => `- ${i}`).join("\n")}\n${again}, fixing these and keeping everything else.`
    : `The answer did not match the required structure. ${again} with every required field.`;
}

/** The model refused, with no checked answer to keep; carries what the requests cost. */
export class RefusedError extends Error {
  constructor(public readonly costMicros: number) {
    super("refused");
  }
}
