import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { describe, expect, it } from "vitest";
import { MAX_OPTIONAL_PARAMS, MAX_STRICT_TOOLS, MAX_UNION_PARAMS, requestLimitProblems } from "@/lib/ai/request-limits";
import { ANSWER_TOOL } from "@/lib/biblical-ai/answer";
import { PLAN_TOOL } from "@/lib/biblical-ai/prompt";
import { coachToolDefinitions } from "@/lib/coach/tools";
import { aiMealPlanOutputSchema } from "@/lib/domain/ai-meal-plan";
import { foodPhotoOutputSchema } from "@/lib/domain/food-photo";
import { labelPhotoOutputSchema } from "@/lib/domain/label-photo";
import { reportAnalysisSchema } from "@/lib/domain/weekly-report";
import { productExplanationSchema } from "@/lib/food-quality-ai";
import { SAFETY_CHECK_TOOL } from "@/lib/safety/model-check";
import { aiPlanOutputSchema } from "@/lib/validation/ai";
import { ANSWER_FORMAT } from "@/server/services/biblical-ai-answer-loop";
import { PLANNER_TOOL } from "@/server/services/biblical-ai-passage-planner";

/**
 * Every tool list and output schema the app sends, as a request carries it, against the live API's request rules
 * (src/lib/ai/request-limits.ts). Stage B (5 December 2026) refused every coach chat request for a rule no no-cost
 * test applied (25 strict tools; 20 allowed); the structured outputs guide documents two more limits on the same
 * schemas (24 optional and 16 union parameters per request) and the keywords a strict schema may not use.
 */
type J = Record<string, unknown>;
const user = [{ role: "user", content: "hi" }];
const format = (schema: unknown) => ({ effort: "medium", format: betaZodOutputFormat(schema as never) });

/** Optional and union parameters a request's strict schemas use, counted the way the guide counts them. */
function strictTotals(body: J): { strictTools: number; optional: number; unions: number } {
  const totals = { strictTools: 0, optional: 0, unions: 0 };
  const walk = (s: unknown) => {
    if (!s || typeof s !== "object" || Array.isArray(s)) return;
    const o = s as J;
    if (o.properties && typeof o.properties === "object") {
      const required = new Set((o.required as string[] | undefined) ?? []);
      for (const [k, v] of Object.entries(o.properties as J)) {
        if (!required.has(k)) totals.optional++;
        if (v && typeof v === "object" && (Array.isArray((v as J).anyOf) || Array.isArray((v as J).type))) totals.unions++;
        walk(v);
      }
    }
    if (o.items) walk(o.items);
    for (const key of ["anyOf", "allOf"]) if (Array.isArray(o[key])) (o[key] as unknown[]).forEach(walk);
  };
  for (const t of (body.tools as J[] | undefined) ?? []) if (t.strict === true) {
    totals.strictTools++;
    walk(t.input_schema);
  }
  const f = (body.output_config as J | undefined)?.format as J | undefined;
  if (f?.type === "json_schema") walk(f.schema);
  return totals;
}

const REQUESTS: { what: string; models: string[]; body: J }[] = [
  { what: "coach chat (every tool)", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], body: { max_tokens: 12000, messages: user, tools: coachToolDefinitions(), tool_choice: { type: "auto" }, output_config: { effort: "medium" } } },
  { what: "coach chat, last round (no more tool calls)", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], body: { max_tokens: 2000, messages: user, tools: coachToolDefinitions(), tool_choice: { type: "none" }, output_config: { effort: "medium" } } },
  { what: "coach program draft", models: ["claude-sonnet-5-5"], body: { max_tokens: 16000, messages: user, output_config: format(aiPlanOutputSchema) } },
  { what: "Biblical answer (structured output)", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], body: { max_tokens: 4000, messages: user, output_config: { format: ANSWER_FORMAT } } },
  { what: "Biblical answer (tool mode)", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], body: { max_tokens: 4000, messages: user, tools: [ANSWER_TOOL], tool_choice: { type: "auto" } } },
  { what: "Biblical study plan", models: ["claude-sonnet-5-5"], body: { max_tokens: 8000, messages: user, tools: [PLAN_TOOL], tool_choice: { type: "auto" } } },
  { what: "Biblical passage planner", models: ["claude-haiku-5-5"], body: { max_tokens: 400, messages: user, tools: [PLANNER_TOOL], tool_choice: { type: "auto" } } },
  { what: "small-model safety check", models: ["claude-haiku-5-5"], body: { max_tokens: 200, messages: user, tools: [SAFETY_CHECK_TOOL], tool_choice: { type: "auto" } } },
  { what: "label photo", models: ["claude-haiku-5-5"], body: { max_tokens: 2000, messages: user, output_config: format(labelPhotoOutputSchema) } },
  { what: "meal plan", models: ["claude-sonnet-5-5"], body: { max_tokens: 8000, messages: user, output_config: format(aiMealPlanOutputSchema) } },
  { what: "food photo", models: ["claude-haiku-5-5"], body: { max_tokens: 2000, messages: user, output_config: format(foodPhotoOutputSchema) } },
  { what: "weekly report", models: ["claude-haiku-5-5"], body: { max_tokens: 2000, messages: user, output_config: format(reportAnalysisSchema) } },
  { what: "food quality explanation", models: ["claude-haiku-5-5"], body: { max_tokens: 1000, messages: user, output_config: format(productExplanationSchema) } },
];

describe("every request the app sends passes the live API's request rules", () => {
  for (const r of REQUESTS) {
    it(r.what, () => {
      for (const model of r.models) expect(requestLimitProblems({ model, ...r.body })).toEqual([]);
      const t = strictTotals(r.body);
      expect(t.strictTools).toBeLessThanOrEqual(MAX_STRICT_TOOLS);
      expect(t.optional).toBeLessThanOrEqual(MAX_OPTIONAL_PARAMS);
      expect(t.unions).toBeLessThanOrEqual(MAX_UNION_PARAMS);
    });
  }

  it("the coach's chat request keeps room under every strict-schema limit (measured 7 December 2026: 15 of 20 strict tools, 0 of 24 optional, 11 of 16 union parameters)", () => {
    expect(strictTotals(REQUESTS[0]!.body)).toEqual({ strictTools: 15, optional: 0, unions: 11 });
  });

  it("the Stage B coach request (all 25 tools strict) is refused, for the strict-tool count alone: the one rule it broke", () => {
    const stageB = coachToolDefinitions().map((t) => ({ ...t, strict: true }));
    const body = { model: "claude-haiku-5-5", max_tokens: 12000, messages: user, tools: stageB, tool_choice: { type: "auto" }, output_config: { effort: "medium" } };
    expect(requestLimitProblems(body)).toEqual(["Too many strict tools (25). The maximum number of strict tools supported is 20."]);
    // At the documented union limit, not over it: the strict-tool count was the only rule broken.
    expect(strictTotals(body)).toEqual({ strictTools: 25, optional: 0, unions: 16 });
  });
});
