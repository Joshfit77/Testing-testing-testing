import type Anthropic from "@anthropic-ai/sdk";
import { answerEveryToolCall, toolUsesOf } from "@/lib/ai/tool-results";
import { callToolMessage, toolCallParams } from "@/lib/biblical-ai/model-params";
import { PLAN_TOOL } from "@/lib/biblical-ai/prompt";
import { rawPlanSchema, type RawPlan, type StudyPlan } from "@/lib/biblical-ai/study-plan";
import { costMicros, priceFor, roundOutputBudget, tokenUsage } from "@/lib/domain/ai-economics";
import { sendOnce } from "@/server/services/provider-deadline";

/**
 * The personalized study's request loop (generateStudyPlan in biblical-ai.ts), separate so it can be tested with a
 * stand-in client. At most `maxAttempts` requests:
 *
 * - The plan tool is forced where the model allows it (Haiku 5.5) and named in the instructions elsewhere; one tool
 *   call per reply is asked for (src/lib/biblical-ai/model-params.ts).
 * - A plan cut off at the output limit is incomplete: asked again from the start with 1.6 times the room (it used to be
 *   sent back for correction as if it were a finished plan, with the same limit).
 * - A plan that fails the plan checks or the prose checks gets one corrective request listing the failures. Every tool
 *   call in the reply is answered (Phase 5, Stage B: a reply with several calls, only the first answered, is refused
 *   by the API; src/lib/ai/tool-results.ts). On the last attempt, a plan whose readings pass is kept with its prose
 *   cleaned by the checks.
 * - A reply in text instead of a tool call is asked to call the tool (models that can't be forced).
 */

export interface PlanLoopOptions {
  client: Anthropic;
  model: string;
  system: string;
  messages: Anthropic.MessageParam[];
  maxTokens: number;
  maxAttempts: number;
  /** One request's time limit (the whole study is limited by the page). */
  timeoutMs: number;
  signal?: AbortSignal;
  /** The plan's own checks (days, readings): the checked plan, or what is wrong with it. */
  checkPlan: (raw: RawPlan) => { plan: StudyPlan | null; failures: string[] };
  /** The prose checks (references, quotations, attribution): the cleaned plan and what was wrong. */
  checkProse: (plan: StudyPlan) => { plan: StudyPlan; failures: string[] };
  /** Called with each request's cost as soon as it is known, so a later failure doesn't lose what was billed. */
  onCost?: (costMicros: number) => void;
  /**
   * The most the study's requests may spend, in micro-USD (a founder test's hold, less what was spent before the loop;
   * members' studies have none). A later attempt is sent only with the output room the rest can pay for, and not at
   * all when that is less than the first attempt's room (it would be cut off again): the study then has no plan.
   */
  ceilingMicros?: number;
}

/** Input tokens a request is expected to add on top of what the previous one sent (the corrective or retry message). */
const RETRY_INPUT_MARGIN = 500;

export interface PlanLoopResult {
  plan: StudyPlan | null;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  stopReasons: string[];
  /** How many plan-tool calls each reply made (one is asked for). Counts only. */
  toolCallsPerReply: number[];
}

/** The model declined to write the plan; carries what the requests cost. */
export class PlanRefusedError extends Error {
  constructor(public readonly costMicros: number) {
    super("refused");
  }
}

export async function runPlanLoop(o: PlanLoopOptions): Promise<PlanLoopResult> {
  const r: PlanLoopResult = { plan: null, attempts: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, stopReasons: [], toolCallsPerReply: [] };
  const call = toolCallParams(o.model, PLAN_TOOL.name);
  const messages = [...o.messages];
  let maxTokens = o.maxTokens;
  // What the previous request sent, so the next one's input can be priced before it is sent (with a ceiling).
  let lastInputTokens = 0;
  for (let attempt = 1; attempt <= o.maxAttempts; attempt++) {
    if (o.ceilingMicros !== undefined && attempt > 1) {
      // Priced as cache writes (the dearest input), so the estimate is never low.
      const expectedInputMicros = (lastInputTokens + RETRY_INPUT_MARGIN) * priceFor(o.model).cacheWrite;
      const budget = roundOutputBudget({ model: o.model, ceilingMicros: o.ceilingMicros, spentMicros: r.costMicros, expectedInputMicros, maxTokens, minTokens: Math.min(maxTokens, o.maxTokens) });
      if (budget.finalRound) break;
      maxTokens = budget.maxTokens;
    }
    const msg = await sendOnce(o.timeoutMs, o.signal, (options) =>
      o.client.messages.create(
        { model: o.model, max_tokens: maxTokens, system: [{ type: "text", text: o.system, cache_control: { type: "ephemeral" } }], tools: [PLAN_TOOL as unknown as Anthropic.Tool], tool_choice: call.tool_choice, ...(call.thinking ? { thinking: call.thinking } : {}), messages },
        options,
      ),
    );
    const cost = costMicros(o.model, tokenUsage(msg.usage));
    // A correction carries the reply it answers; a retry from the start doesn't (it adds nothing).
    lastInputTokens = (msg.usage.input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0) + (msg.usage.cache_read_input_tokens ?? 0) + (msg.stop_reason === "max_tokens" ? 0 : (msg.usage.output_tokens ?? 0));
    r.attempts++;
    r.inputTokens += msg.usage.input_tokens;
    r.outputTokens += msg.usage.output_tokens;
    r.costMicros += cost;
    r.stopReasons.push(msg.stop_reason ?? "none");
    o.onCost?.(cost);
    if (msg.stop_reason === "refusal") throw new PlanRefusedError(r.costMicros);
    // Cut off at the output limit: the plan is incomplete, so ask again from the start with more room.
    if (msg.stop_reason === "max_tokens") {
      maxTokens = Math.round(o.maxTokens * 1.6);
      continue;
    }
    const calls = toolUsesOf(msg.content, PLAN_TOOL.name);
    r.toolCallsPerReply.push(calls.length);
    // Several calls in one reply (one is asked for): the first whose plan has the required structure is read.
    const chosen = calls.find((c) => rawPlanSchema.safeParse(c.input).success) ?? calls[0] ?? null;
    const raw = rawPlanSchema.safeParse(chosen?.input ?? null);
    const checked = raw.success ? o.checkPlan(raw.data) : { plan: null, failures: ["The plan did not match the required structure."] };
    let failures = checked.failures;
    if (checked.plan) {
      // Readings are valid; the prose gets the same reference, quotation and attribution checks as answers.
      const prose = o.checkProse(checked.plan);
      if (!prose.failures.length || attempt === o.maxAttempts || !chosen) {
        r.plan = prose.plan;
        break;
      }
      failures = prose.failures;
    }
    if (attempt >= o.maxAttempts) break;
    if (!chosen && !call.forced) {
      // Text instead of the tool call: asked to call the tool.
      messages.push({ role: "assistant", content: msg.content }, answerEveryToolCall(msg.content, null, callToolMessage(PLAN_TOOL.name), PLAN_TOOL.name));
      continue;
    }
    if (chosen) {
      const correction = `The plan failed these checks:\n${failures.slice(0, 15).map((f) => `- ${f}`).join("\n")}\nCall submit_plan again with a corrected plan.`;
      messages.push({ role: "assistant", content: msg.content }, answerEveryToolCall(msg.content, chosen.id, correction, PLAN_TOOL.name));
    }
  }
  return r;
}
