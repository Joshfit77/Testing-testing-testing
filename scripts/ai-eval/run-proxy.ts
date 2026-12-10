/**
 * Phase 5: the one way a runner sends model requests, live or to its stand-in: through the budget proxy
 * (budget-proxy.ts), never straight to the provider.
 *
 * Before 7 December the Biblical AI answers, the passage planner, the Biblical judge, the small-model safety check and
 * the cache check each sent their requests straight to the provider and priced them themselves: a request that failed
 * was counted at nothing whatever the failure, and the SDK's own re-sends (after a server error or a dropped connection)
 * were never seen at all. Through the proxy every attempt is counted by the same rule as the coach's: metered when the
 * API reports its usage; nothing for a 4xx or a 529, which the API does not bill; otherwise the worst case reserved for
 * it before it was sent (billingFor). The run's spending is the proxy's total, and the proxy refuses any request that
 * could take the run past its cap.
 *
 * The live upstream is the provider's API, or ANTHROPIC_BASE_URL when it is set (as the SDK itself reads it), so a test
 * can run a live mode against a local stand-in without anything leaving the machine.
 */
import Anthropic from "@anthropic-ai/sdk";
import { startBudgetProxy, type BudgetProxy, type MeteredCall } from "./budget-proxy";

export const ANTHROPIC_API = "https://api.anthropic.com";
/** The key the runner's own client is given: the proxy holds the real one and never forwards this. */
export const PROXY_CLIENT_KEY = "ai-eval-local-proxy";

/**
 * Starts the run's proxy: live, to the provider with the real key and the run's cap; otherwise to the runner's local
 * stand-in, with no cap (nothing is spent).
 */
export function startRunProxy(o: { live: boolean; key: string; standInUrl?: string | null; maxUsd: number; log?: (line: string) => void }): Promise<BudgetProxy> {
  if (o.live && !o.key) throw new Error("BLOCKED: no provider key. Nothing was sent.");
  if (!o.live && !o.standInUrl) throw new Error("A stand-in run needs its stand-in's address.");
  const upstream = o.live ? process.env.ANTHROPIC_BASE_URL || ANTHROPIC_API : o.standInUrl!;
  return startBudgetProxy({ upstream, apiKey: o.live ? o.key : "standin-no-key", limits: { maxRequests: 100_000, maxUsd: o.live ? o.maxUsd : Number.POSITIVE_INFINITY }, log: o.log });
}

/** The runner's SDK client: it talks to the proxy only. Each of its re-sends is a request of its own there. */
export function proxiedClient(proxy: BudgetProxy, maxRetries: number): Anthropic {
  return new Anthropic({ apiKey: PROXY_CLIENT_KEY, baseURL: proxy.url, maxRetries });
}

/**
 * The proxy refused the request itself (the run's cap, a model with no verified price, or a stop after the API refused
 * several requests in a row): the run stops; it is not the API's verdict on the request.
 */
export function proxyRefused(err: unknown, proxy: Pick<BudgetProxy, "stopped">): boolean {
  return proxy.stopped() !== null && err instanceof Anthropic.BadRequestError && /Evaluation (budget|stopped)/.test(err.message);
}

export interface CallTotals {
  requests: number;
  /** Requests answered in full (HTTP 200, usage reported). */
  succeeded: number;
  billing: { metered: number; notBilled: number; uncertain: number };
  costUsd: number;
  /** What the uncertain requests were counted at (their worst cases). */
  uncertainUsd: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  /** Failed requests by status and the provider's error type, e.g. "500 api_error" or "0 proxy_closed". */
  failures: Record<string, number>;
}

/** Totals of a run's calls (no tags, no text): what a record keeps when its calls cannot be listed one by one. */
export function callTotals(calls: readonly MeteredCall[]): CallTotals {
  const t: CallTotals = { requests: calls.length, succeeded: 0, billing: { metered: 0, notBilled: 0, uncertain: 0 }, costUsd: 0, uncertainUsd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, failures: {} };
  for (const c of calls) {
    if (c.billing === "metered") t.billing.metered++;
    else if (c.billing === "not-billed") t.billing.notBilled++;
    else t.billing.uncertain++;
    t.costUsd += c.costUsd;
    if (c.billing === "uncertain") t.uncertainUsd += c.costUsd;
    t.tokens.input += c.usage.input_tokens ?? 0;
    t.tokens.output += c.usage.output_tokens ?? 0;
    t.tokens.cacheRead += c.usage.cache_read_input_tokens ?? 0;
    t.tokens.cacheWrite += c.usage.cache_creation_input_tokens ?? 0;
    if (c.status === 200 && !c.error && c.billing === "metered") t.succeeded++;
    else {
      const why = `${c.status} ${c.error?.type ?? (c.billing === "uncertain" ? "no usage reported" : "error")}`;
      t.failures[why] = (t.failures[why] ?? 0) + 1;
    }
  }
  t.costUsd = Number(t.costUsd.toFixed(6));
  t.uncertainUsd = Number(t.uncertainUsd.toFixed(6));
  return t;
}
