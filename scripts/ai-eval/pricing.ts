/**
 * Anthropic first-party API prices used by the evaluation harness to meter and cap spend, in USD per million tokens.
 * Source: https://platform.claude.com/docs/en/about-claude/pricing, read 2026-11-02 and again 2026-12-04, when the
 * 1-hour cache-write prices were added (2× input; the app uses them only with AI_CACHE_LARGER_MODEL_TTL=1h). Check the
 * page again before relying on these for a budget decision.
 */
export const PRICING_SOURCE = "platform.claude.com/docs/en/about-claude/pricing (read 2026-11-02; 1-hour cache writes 2026-12-04)";

export interface Price {
  input: number;
  /** 5-minute cache write. */
  cacheWrite: number;
  /** 1-hour cache write. */
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

interface ModelPrice extends Price {
  /** Prices for a prompt (all input tokens, cached or not) above this many tokens, where the model has a long-context tier. */
  longContext?: { threshold: number } & Price;
}

export const PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { input: 0.1, cacheWrite: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, output: 0.5, longContext: { threshold: 100_000, input: 0.5, cacheWrite: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 } },
  "claude-sonnet-5-5": { input: 2, cacheWrite: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 },
  "claude-opus-5-5": { input: 4, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
};

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  /** The cache writes split by time-to-live, as the API reports them. */
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}

/** The price row for a model id, or null for a model the harness has no verified price for (it then refuses to run it). */
export function priceFor(model: string, promptTokens = 0): Price | null {
  const p = PRICES[model];
  if (!p) return null;
  return p.longContext && promptTokens > p.longContext.threshold ? p.longContext : p;
}

/** What a response cost, from its reported usage. Writes the API reports as 1-hour writes are priced as such. */
export function costUsd(model: string, u: Usage): number {
  const input = u.input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const longWrite = Math.min(write, u.cache_creation?.ephemeral_1h_input_tokens ?? 0);
  const p = priceFor(model, input + read + write);
  if (!p) throw new Error(`No verified price for ${model}`);
  return (input * p.input + (write - longWrite) * p.cacheWrite + longWrite * p.cacheWrite1h + read * p.cacheRead + (u.output_tokens ?? 0) * p.output) / 1_000_000;
}

/**
 * The input tokens a request body could hold, erring high: ASCII text at about 3 bytes a token (English text and JSON
 * run nearer 4), and every byte of any other character as a token of its own (a tokenizer never makes more tokens than
 * bytes; pointed Hebrew, polytonic Greek and other scripts run near one token a character or more). `lowTokens` is the
 * same count with ASCII at 2 bytes a token, used only to decide whether a model's long-context price tier could apply.
 */
export function estimateInputTokens(body: string | number): { tokens: number; lowTokens: number } {
  if (typeof body === "number") return { tokens: Math.ceil(body / 3), lowTokens: Math.ceil(body / 2) };
  let ascii = 0;
  let other = 0;
  for (const ch of body) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) ascii++;
    else other += cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return { tokens: Math.ceil(ascii / 3) + other, lowTokens: Math.ceil(ascii / 2) + other };
}

/**
 * The most a request could cost before it is sent: every input token at the highest input rate (a cache write) and
 * every allowed output token. `request` is the raw body (preferred: its characters are counted as estimateInputTokens
 * says) or its size in bytes (ASCII assumed). Where the model has a long-context tier, the dearer tier is used whenever
 * the request could reach it, so that an estimate just under the threshold is never priced at the cheaper rate.
 */
export function worstCaseUsd(model: string, request: string | number, maxTokens: number, oneHourCache = false): number {
  const { tokens: inputTokens, lowTokens } = estimateInputTokens(request);
  const p = priceFor(model, Math.max(inputTokens, lowTokens));
  if (!p) throw new Error(`No verified price for ${model}`);
  // A request that asks for the 1-hour cache can be billed its dearer write on every input token.
  return (inputTokens * Math.max(p.input, p.cacheWrite, oneHourCache ? p.cacheWrite1h : 0) + maxTokens * p.output) / 1_000_000;
}

/** Every `cache_control` mark in a parsed request, wherever it sits (system, tools, messages, content blocks). */
function cacheMarks(v: unknown, out: unknown[] = [], depth = 0): unknown[] {
  if (depth > 64 || !v || typeof v !== "object") return out;
  if (Array.isArray(v)) {
    for (const x of v) cacheMarks(x, out, depth + 1);
    return out;
  }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === "cache_control") out.push(x);
    cacheMarks(x, out, depth + 1);
  }
  return out;
}

/**
 * Whether a raw request body asks for the 1-hour cache anywhere (`"ttl": "1h"` on a cache mark). The parsed body is
 * read, so an escaped key or value is still seen; a body that is not JSON, or any cache mark with a ttl other than the
 * 5-minute default, is treated as asking for the 1-hour cache (the dearer write), so the estimate errs high.
 */
export function asksForOneHourCache(rawBody: string): boolean {
  if (/"ttl"\s*:\s*"1h"/.test(rawBody)) return true;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return true;
  }
  return cacheMarks(parsed).some((m) => m && typeof m === "object" && "ttl" in m && (m as { ttl?: unknown }).ttl !== "5m");
}
