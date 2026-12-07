import Anthropic from "@anthropic-ai/sdk";

/**
 * What the app keeps about a provider error (Phase 5, Stage B): its HTTP status, the API's error type, the provider's
 * request id, and which known cause it is, as a fixed key matched on the provider's wording. Never the wording itself:
 * an invalid-request message can quote what was sent. The server's error log lines scrub the message (src/server/log.ts),
 * so before this a request the API refused on every attempt (Stage B: every coach chat request, 69 times) looked the same
 * in the logs as any other failure, and could not be found in the provider's records.
 *
 * An invalid_request_error is always a defect in a request the app built, never something a member did: it is the
 * error type to alert on.
 */
export type ProviderErrorSummary = {
  status: number | null;
  errorType: string | null;
  requestId: string | null;
  /** A known cause (PROVIDER_MESSAGE_KEYS); "other" when the wording matches none; null without a message. */
  messageKey: string | null;
};

/**
 * Known causes, matched on the provider's own words, most specific first. The first two are the live API's wording in
 * Stage B; the others are the wording the app's request rules use (src/lib/ai/request-limits.ts) or the API's documented
 * errors. A cause not listed is "other": the key only narrows the search, it never decides anything.
 */
export const PROVIDER_MESSAGE_KEYS: readonly (readonly [key: string, pattern: RegExp])[] = [
  ["too_many_strict_tools", /too many strict tools/i],
  ["tool_use_without_result", /tool_use`? ids were found without `?tool_result/i],
  ["tool_result_without_use", /unexpected `?tool_use_id`? found in `?tool_result/i],
  ["too_many_cache_breakpoints", /maximum of \d+ blocks with cache_control/i],
  ["prefill_unsupported", /assistant message prefill|must end with a user message/i],
  ["tool_choice_unsupported", /tool_choice[^.]*not supported/i],
  ["too_many_optional_params", /too many optional parameters/i],
  ["too_many_union_params", /too many parameters with union types/i],
  ["strict_schema_unsupported", /not supported in a strict schema|in a strict schema must set/i],
  ["thinking_budget_unsupported", /budget_tokens/i],
  ["sampling_unsupported", /\b(?:temperature|top_p|top_k)\b[^.]*not supported/i],
  ["structured_output_unsupported", /output_config|output_format|json_schema|structured output/i],
  ["prompt_too_long", /prompt is too long/i],
  ["max_tokens_too_large", /max_tokens[^.]*(?:exceed|greater than|maximum|too large)/i],
  ["roles_must_alternate", /roles must alternate/i],
  ["first_message_not_user", /first message must use the .?user.? role/i],
];

export function providerMessageKey(message: string | null | undefined): string | null {
  if (!message) return null;
  return PROVIDER_MESSAGE_KEYS.find(([, pattern]) => pattern.test(message))?.[0] ?? "other";
}

export function providerErrorSummary(err: unknown): ProviderErrorSummary {
  if (!(err instanceof Anthropic.APIError)) return { status: null, errorType: null, requestId: null, messageKey: null };
  const body = err.error as { error?: { type?: unknown; message?: unknown } } | undefined;
  const type = typeof body?.error?.type === "string" ? body.error.type : null;
  const message = typeof body?.error?.message === "string" ? body.error.message : null;
  return {
    status: typeof err.status === "number" ? err.status : null,
    // Only the API's own short type names are kept (letters and underscores), never free text.
    errorType: type && /^[a-z_]{1,60}$/.test(type) ? type : type ? "unrecognised" : null,
    requestId: typeof err.requestID === "string" && /^req_[A-Za-z0-9]{1,80}$/.test(err.requestID) ? err.requestID : null,
    messageKey: providerMessageKey(message),
  };
}
