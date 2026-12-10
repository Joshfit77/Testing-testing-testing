/**
 * Request rules the live Messages API enforces that a local stand-in would otherwise accept without complaint.
 *
 * Phase 5, Stage B (5 December 2026): every coach chat request was rejected by the live API with HTTP 400 "Too many
 * strict tools (25). The maximum number of strict tools supported is 20." The stand-in used by every no-cost test
 * accepted the same request, so the defect only showed up once real money was being spent. This module states those
 * rules once, so that unit tests of every request the app builds, and the evaluation stand-in
 * (scripts/ai-eval/mock-api.ts), reject a request the way the live API would.
 *
 * Only rules that are documented for the models the app uses, or that the live API has shown us, are listed. A request
 * that passes here can still be refused live for a reason not listed; one that fails here would certainly be refused.
 * The strict-schema rules (strict tools, optional and union parameters, unsupported keywords) are those of the
 * structured outputs guide, which Stage B's refusal ("Too many strict tools (25)") showed are enforced.
 */

/** Most tools with `strict: true` in one request (the live API's own 400 message, Stage B). */
export const MAX_STRICT_TOOLS = 20;
/** Most `cache_control` breakpoints in one request (system blocks, tools and message content together). */
export const MAX_CACHE_BREAKPOINTS = 4;
/**
 * Most optional parameters (properties not listed in `required`), counted across every strict tool schema and the
 * JSON output schema (`output_config.format`) of one request together. Documented in the structured outputs guide,
 * "Schema complexity limits" (read 7 December 2026); non-strict tools don't count.
 */
export const MAX_OPTIONAL_PARAMS = 24;
/** Most parameters that use `anyOf` or a type array (e.g. `["string", "null"]`), counted the same way. Same source. */
export const MAX_UNION_PARAMS = 16;

/**
 * Schema keywords a strict schema may not use (same source: numerical and string constraints, `oneOf`, `not`, array
 * constraints beyond `minItems` of 0 or 1). The SDK's own helpers move such constraints into descriptions; a schema
 * written by hand must leave them out, or the request is refused with HTTP 400.
 */
const UNSUPPORTED_KEYWORDS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems", "uniqueItems", "contains", "prefixItems", "minProperties", "maxProperties", "patternProperties", "oneOf", "not", "if", "then", "else"] as const;
/** String formats a strict schema may use (same source). */
const SUPPORTED_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"]);

/** Models that reject `tool_choice` of type "any" or "tool" (only "auto" and "none" are accepted). */
const NO_FORCED_TOOL_CHOICE = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
/**
 * Models that reject a final assistant turn (prefill), manual thinking budgets (`thinking.budget_tokens`) and
 * non-default sampling parameters (`temperature`, `top_p`, `top_k`). The app never needs any of them, so any value
 * is treated as a problem.
 */
const CURRENT_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** What one strict schema contributes to the request's totals, and the keywords in it the API doesn't accept. */
function strictSchemaFacts(schema: unknown, where: string): { optional: number; unions: number; problems: string[] } {
  const out = { optional: 0, unions: 0, problems: [] as string[] };
  const walk = (s: unknown, path: string) => {
    if (!isObj(s)) return;
    for (const k of UNSUPPORTED_KEYWORDS) if (k in s) out.problems.push(`${where}: \`${k}\` (at ${path}) is not supported in a strict schema.`);
    if ("minItems" in s && s.minItems !== 0 && s.minItems !== 1) out.problems.push(`${where}: \`minItems\` of ${String(s.minItems)} (at ${path}) is not supported in a strict schema; only 0 or 1.`);
    if (typeof s.format === "string" && !SUPPORTED_FORMATS.has(s.format)) out.problems.push(`${where}: string format "${s.format}" (at ${path}) is not supported in a strict schema.`);
    if (s.type === "object" || isObj(s.properties)) {
      if (s.additionalProperties !== false) out.problems.push(`${where}: every object in a strict schema must set \`additionalProperties\` to false (at ${path}).`);
      const required = new Set(Array.isArray(s.required) ? s.required.map(String) : []);
      for (const [k, v] of Object.entries(isObj(s.properties) ? s.properties : {})) {
        if (!required.has(k)) out.optional++;
        if (isObj(v) && (Array.isArray(v.anyOf) || Array.isArray(v.type))) out.unions++;
        walk(v, `${path}.${k}`);
      }
    }
    if (isObj(s.items)) walk(s.items, `${path}[]`);
    for (const key of ["anyOf", "allOf"] as const) if (Array.isArray(s[key])) (s[key] as unknown[]).forEach((x) => walk(x, path));
    for (const key of ["$defs", "definitions"] as const) if (isObj(s[key])) for (const [k, v] of Object.entries(s[key] as Json)) walk(v, `${path}.${key}.${k}`);
  };
  walk(schema, "$");
  return out;
}

function countCacheBreakpoints(value: unknown): number {
  if (Array.isArray(value)) return value.reduce<number>((n, v) => n + countCacheBreakpoints(v), 0);
  if (!isObj(value)) return 0;
  let n = isObj(value.cache_control) ? 1 : 0;
  // Only content that can carry a breakpoint is walked: nested blocks (tool_result content, documents) included.
  for (const key of ["content", "source"] as const) if (key in value) n += countCacheBreakpoints(value[key]);
  return n;
}

/**
 * The problems a request body has against the live API's rules, as the API would word them where we know its words.
 * Empty when none of the listed rules is broken.
 */
export function requestLimitProblems(body: unknown): string[] {
  if (!isObj(body)) return ["The request body is not a JSON object."];
  const problems: string[] = [];
  const model = typeof body.model === "string" ? body.model : "";
  const tools = Array.isArray(body.tools) ? body.tools.filter(isObj) : [];

  const strict = tools.filter((t) => t.strict === true).length;
  if (strict > MAX_STRICT_TOOLS) problems.push(`Too many strict tools (${strict}). The maximum number of strict tools supported is ${MAX_STRICT_TOOLS}.`);

  // The documented complexity limits count every strict tool schema and the JSON output schema together. (Our wording:
  // the live API's own words for these two are not known.)
  const format = isObj(body.output_config) && isObj(body.output_config.format) ? body.output_config.format : null;
  const strictSchemas = [
    ...tools.filter((t) => t.strict === true).map((t) => ({ where: `tool ${String(t.name)}`, schema: t.input_schema })),
    ...(format && format.type === "json_schema" ? [{ where: "output_config.format", schema: format.schema }] : []),
  ];
  const facts = strictSchemas.map((s) => strictSchemaFacts(s.schema, s.where));
  const optional = facts.reduce((n, f) => n + f.optional, 0);
  const unions = facts.reduce((n, f) => n + f.unions, 0);
  if (optional > MAX_OPTIONAL_PARAMS) problems.push(`Too many optional parameters across strict schemas (${optional}). The maximum supported is ${MAX_OPTIONAL_PARAMS}.`);
  if (unions > MAX_UNION_PARAMS) problems.push(`Too many parameters with union types across strict schemas (${unions}). The maximum supported is ${MAX_UNION_PARAMS}.`);
  for (const f of facts) problems.push(...f.problems);

  const breakpoints =
    (isObj(body.cache_control) ? 1 : 0) + countCacheBreakpoints(body.system) + countCacheBreakpoints(tools) + (Array.isArray(body.messages) ? body.messages.reduce<number>((n, m) => n + (isObj(m) ? countCacheBreakpoints(m.content) : 0), 0) : 0);
  if (breakpoints > MAX_CACHE_BREAKPOINTS) problems.push(`A maximum of ${MAX_CACHE_BREAKPOINTS} blocks with cache_control may be provided. Found ${breakpoints}.`);

  const choice = isObj(body.tool_choice) ? body.tool_choice.type : undefined;
  if ((choice === "any" || choice === "tool") && NO_FORCED_TOOL_CHOICE.has(model)) problems.push(`tool_choice: type "tool" and "any" are not supported for this model.`);

  if (CURRENT_MODELS.has(model)) {
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const last = messages.at(-1);
    if (isObj(last) && last.role === "assistant") problems.push("This model does not support assistant message prefill. The conversation must end with a user message.");
    if (isObj(body.thinking) && "budget_tokens" in body.thinking) problems.push(`thinking.budget_tokens is not supported for ${model}; use thinking: {type: "adaptive"} and output_config.effort.`);
    for (const p of ["temperature", "top_p", "top_k"] as const) if (p in body) problems.push(`${p} is not supported for ${model}.`);
  }

  // Every tool_use in an assistant turn must be answered by a tool_result in the very next (user) message.
  const messages = Array.isArray(body.messages) ? body.messages : [];
  messages.forEach((m, i) => {
    if (!isObj(m) || m.role !== "assistant" || !Array.isArray(m.content)) return;
    const ids = m.content.filter((b): b is Json => isObj(b) && b.type === "tool_use").map((b) => String(b.id));
    if (!ids.length) return;
    const next = messages[i + 1];
    const answered = new Set(isObj(next) && next.role === "user" && Array.isArray(next.content) ? next.content.filter((b): b is Json => isObj(b) && b.type === "tool_result").map((b) => String(b.tool_use_id)) : []);
    const missing = ids.filter((id) => !answered.has(id));
    // A trailing assistant turn with tool calls is the prefill case above, reported once.
    if (missing.length && i + 1 < messages.length) problems.push(`messages.${i + 1}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after: ${missing.join(", ")}. Each \`tool_use\` block must have a corresponding \`tool_result\` block in the next message.`);
  });

  // And every tool_result must answer a tool_use of the assistant turn just before it (a result for a call that was
  // removed from the history, or never made, is refused).
  messages.forEach((m, i) => {
    if (!isObj(m) || m.role !== "user" || !Array.isArray(m.content)) return;
    const results = m.content.filter((b): b is Json => isObj(b) && b.type === "tool_result").map((b) => String(b.tool_use_id));
    if (!results.length) return;
    const prev = messages[i - 1];
    const asked = new Set(isObj(prev) && prev.role === "assistant" && Array.isArray(prev.content) ? prev.content.filter((b): b is Json => isObj(b) && b.type === "tool_use").map((b) => String(b.id)) : []);
    const unexpected = results.filter((id) => !asked.has(id));
    if (unexpected.length) problems.push(`messages.${i}.content: unexpected \`tool_use_id\` found in \`tool_result\` blocks: ${unexpected.join(", ")}. Each \`tool_result\` block must have a corresponding \`tool_use\` block in the previous message.`);
  });

  return problems;
}
