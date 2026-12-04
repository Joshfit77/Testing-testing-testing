import Anthropic from "@anthropic-ai/sdk";
import { ANSWER_TOOL, normalizeRawAnswer, rawAnswerSchema, type RawAnswer, type ValidationResult } from "@/lib/biblical-ai/answer";
import { callToolMessage, toolCallParams } from "@/lib/biblical-ai/model-params";
import { correctionMessage } from "@/lib/biblical-ai/prompt";
import { cacheControl, cacheTtlFor } from "@/lib/ai/prompt-cache";
import { costMicros, tokenUsage } from "@/lib/domain/ai-economics";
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
 * - Cut off at the output limit: asked again from the start with 1.6 times the room.
 * - An answer that fails the checks gets one corrective request listing the failures; the corrected answer replaces the
 *   first only if it is at least as good.
 * - No usable answer from the main model (text instead of an answer twice, cut off twice): one request to the
 *   fallback model (Haiku, forced tool), so the member still gets a checked answer.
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
}

export interface AnswerLoopResult {
  validated: ValidationResult | null;
  /** The checks' failures on the first answer that could be read. */
  firstFailures: string[];
  attempts: number;
  stopReasons: string[];
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  /** Everything the model wrote, before any check removed anything. */
  modelOutput: string;
  /** The model whose answer was kept (the fallback model if it was used). */
  answeredBy: string | null;
  usedFallback: boolean;
  usedStructuredOutput: boolean;
  /** Where an answer didn't match the required structure (field and problem), for diagnosis. */
  schemaIssues: string[];
  /** Answer checks failed or were corrected, plus unreadable or cut-off answers (for the app's metrics). */
  validationFailures: number;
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

function readAnswer(msg: Anthropic.Message, mode: Mode): { input: unknown; toolUseId: string | null } {
  if (mode === "tool") {
    const block = msg.content.find((b) => b.type === "tool_use" && b.name === ANSWER_TOOL.name);
    return block && block.type === "tool_use" ? { input: block.input, toolUseId: block.id } : { input: null, toolUseId: null };
  }
  const text = msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return { input: JSON.parse(text), toolUseId: null };
  } catch {
    return { input: null, toolUseId: null };
  }
}

export async function runAnswerLoop(o: AnswerLoopOptions): Promise<AnswerLoopResult> {
  const r: AnswerLoopResult = { validated: null, firstFailures: [], attempts: 0, stopReasons: [], costMicros: 0, inputTokens: 0, outputTokens: 0, modelOutput: "", answeredBy: null, usedFallback: false, usedStructuredOutput: false, validationFailures: 0, schemaIssues: [] };
  let sawAnswer = false;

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
    let msg: Anthropic.Message;
    try {
      // Only options that are set: the client refuses an undefined timeout.
      // One send per attempt: a timed-out attempt is never re-sent by the SDK (provider-deadline.ts).
      msg = await sendOnce(o.timeoutMs ?? DEFAULT_PROVIDER_DEADLINE_MS, o.signal, (options) => o.client.messages.create(params, options));
    } catch (err) {
      settle?.(0);
      // Structured output refused for this model: use the tool (with a nudge) from now on, and ask again.
      if (mode === "structured" && err instanceof Anthropic.BadRequestError) {
        structuredRefused.add(model);
        return ask(model, messages, maxTokens);
      }
      throw err;
    }
    const cost = costMicros(model, tokenUsage(msg.usage, ttl));
    settle?.(cost);
    r.attempts++;
    r.costMicros += cost;
    o.onCost?.(cost);
    r.inputTokens += msg.usage.input_tokens;
    r.outputTokens += msg.usage.output_tokens;
    r.stopReasons.push(msg.stop_reason ?? "none");
    r.modelOutput += JSON.stringify(msg.content);
    if (mode === "structured") r.usedStructuredOutput = true;
    return { msg, mode };
  }

  /** One model's attempts; returns whether the loop should stop (refusal). */
  async function attempts(model: string, maxAttempts: number, isFallback: boolean): Promise<boolean> {
    const messages = [...o.messages];
    let budget = o.maxTokens;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const { msg, mode } = await ask(model, messages, budget);
      if (msg.stop_reason === "refusal") return true;
      // Cut off at the output limit: the answer is incomplete, so ask again from the start with more room.
      if (msg.stop_reason === "max_tokens") {
        r.validationFailures++;
        budget = Math.round(o.maxTokens * 1.6);
        continue;
      }
      o.onStatus?.("checking");
      const { input, toolUseId } = readAnswer(msg, mode);
      const raw = rawAnswerSchema.safeParse(normalizeRawAnswer(input));
      if (!raw.success) {
        r.validationFailures++;
        // Which fields were wrong (the retest found Haiku's tool calls rejected twice on 6 of 124 turns, with no way to
        // tell why). Field paths and limits only: never the member's or the model's text.
        const issues = input ? structureIssues(raw.error) : [];
        r.schemaIssues.push(...issues);
        if (attempt >= maxAttempts) break;
        if (toolUseId) {
          messages.push({ role: "assistant", content: msg.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, is_error: true, content: structureCorrection(issues, "tool") }] });
        } else {
          // Text instead of a tool call (or unreadable JSON): ask once more.
          messages.push({ role: "assistant", content: msg.content }, { role: "user", content: mode === "structured" ? structureCorrection(issues, "structured") : callToolMessage(ANSWER_TOOL.name) });
        }
        continue;
      }
      const checked = o.validate(raw.data);
      if (!sawAnswer) {
        r.firstFailures = checked.failures;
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
      const correction = correctionMessage(checked.failures, mode === "structured" ? "structured" : "tool");
      if (toolUseId) messages.push({ role: "assistant", content: msg.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, is_error: true, content: correction }] });
      else messages.push({ role: "assistant", content: msg.content }, { role: "user", content: correction });
    }
    return false;
  }

  const refused = await attempts(o.model, o.maxAttempts, false);
  if (refused && !r.validated) throw new RefusedError(r.costMicros);
  if (!r.validated && o.fallbackModel && o.fallbackModel !== o.model && !o.signal?.aborted) {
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
