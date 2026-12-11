/**
 * AI cost economics (pure, unit-tested): what an AI request costs, what a Pro member actually pays us after store
 * and payment fees, and how much AI each member can use per month sustainably. Every limit the server enforces
 * (the per-member monthly AI budget, the request allowance and the larger-model share) is derived here, so a price
 * or fee change flows through one place. See docs/pro/AI_COST.md for the worked numbers.
 *
 * Units: money in micro-USD (1 USD = 1,000,000) so sums stay exact integers. A model price of $X per million
 * tokens is exactly X micro-USD per token.
 */
import { APPROVED_PRO_PRICE_CENTS } from "./plans";
import type { CacheTtl } from "@/lib/ai/prompt-cache";

export const MICROS_PER_USD = 1_000_000;

/**
 * Anthropic first-party prices, USD per million tokens (platform.claude.com/docs/en/about-claude/pricing, read
 * 2026-11-02 and again 2026-12-04; docs/ai-eval/COST_MODEL.md). `cacheWrite` is the 5-minute cache (1.25× input),
 * `cacheWrite1h` the 1-hour cache (2× input). Prompts in this app stay far below the 100,000-token long-context tier.
 */
export const MODEL_PRICES: Record<string, { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, cacheWrite: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, cacheWrite: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 },
  "claude-opus-5-5": { input: 4, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
};

export interface TokenUsage {
  /** Uncached input tokens. */
  input: number;
  /** Every cache write, whatever its time-to-live. */
  cacheWrite: number;
  /** Of `cacheWrite`, those written to the 1-hour cache (2× the input price rather than 1.25×). Absent means none. */
  cacheWrite1h?: number;
  cacheRead: number;
  output: number;
}

/** Price table for a model id; an unknown model is priced as the most expensive known one, never as free. */
export function priceFor(model: string) {
  const exact = MODEL_PRICES[model];
  if (exact) return exact;
  const family = Object.keys(MODEL_PRICES).find((k) => model.startsWith(k.replace(/-\d+-\d+$/, "")));
  return family ? MODEL_PRICES[family]! : MODEL_PRICES["claude-opus-5-5"]!;
}

/** Cost of one provider call in micro-USD, rounded up. 1-hour cache writes are priced as such. */
export function costMicros(model: string, u: TokenUsage): number {
  const p = priceFor(model);
  const longWrites = Math.min(u.cacheWrite, u.cacheWrite1h ?? 0);
  const raw = u.input * p.input + (u.cacheWrite - longWrites) * p.cacheWrite + longWrites * p.cacheWrite1h + u.cacheRead * p.cacheRead + u.output * p.output;
  return Math.ceil(raw);
}

/** Usage block as the Anthropic SDK reports it. */
/**
 * What the same tokens would have cost with no prompt caching: every input token (uncached, cache read and cache write)
 * at the plain input price. `noCacheCostMicros − costMicros` is the cache saving (negative when cache writes cost more
 * than the reads saved, e.g. a single cold request).
 */
export function noCacheCostMicros(model: string, u: TokenUsage): number {
  const p = priceFor(model);
  return Math.ceil((u.input + u.cacheRead + u.cacheWrite) * p.input + u.output * p.output);
}

/** All input tokens of a request (uncached + cache reads + cache writes), as `ai_usage_events.input_tokens` stores them. */
export function totalInputTokens(u: TokenUsage): number {
  return u.input + u.cacheRead + u.cacheWrite;
}

/** Sum of several provider calls' usage (one chat turn is several rounds). */
export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const longWrites = (a.cacheWrite1h ?? 0) + (b.cacheWrite1h ?? 0);
  return { input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite, ...(longWrites ? { cacheWrite1h: longWrites } : {}), cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output };
}

export const ZERO_USAGE: TokenUsage = Object.freeze({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });

/**
 * Output tokens one chat round may use so the request stays within its ceiling: what is left of the ceiling, minus what
 * this round's input is expected to cost (the previous round's input, since the conversation only grows), at the
 * model's output price, capped at the normal per-round maximum. When less than `minTokens` would be left, the round must
 * be the final answer (no more tool calls) with `minTokens`, so the member still gets an answer: the most a request can
 * then go over its ceiling is that one short final round.
 */
export function roundOutputBudget(opts: { model: string; ceilingMicros: number; spentMicros: number; expectedInputMicros: number; maxTokens: number; minTokens: number }): { maxTokens: number; finalRound: boolean } {
  const p = priceFor(opts.model);
  const left = opts.ceilingMicros - opts.spentMicros - Math.max(0, opts.expectedInputMicros);
  const affordable = p.output > 0 ? Math.floor(left / p.output) : opts.maxTokens;
  if (affordable < opts.minTokens) return { maxTokens: opts.minTokens, finalRound: true };
  return { maxTokens: Math.min(opts.maxTokens, affordable), finalRound: false };
}

export interface ProviderUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  /** The cache writes split by time-to-live, where the provider reports it. */
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
}

/**
 * The provider's usage block as token counts. `ttl` is the longest cache time-to-live the request asked for: when the
 * provider gives no split of the cache writes, a request that asked for the 1-hour cache has all its writes priced as
 * 1-hour writes (the dearer price, so an unknown split is never under-counted).
 */
export function tokenUsage(u: ProviderUsage | null | undefined, ttl: CacheTtl = "5m"): TokenUsage {
  const cacheWrite = u?.cache_creation_input_tokens ?? 0;
  const reported = u?.cache_creation?.ephemeral_1h_input_tokens;
  const longWrites = Math.min(cacheWrite, typeof reported === "number" ? reported : ttl === "1h" ? cacheWrite : 0);
  return { input: u?.input_tokens ?? 0, cacheWrite, ...(longWrites ? { cacheWrite1h: longWrites } : {}), cacheRead: u?.cache_read_input_tokens ?? 0, output: u?.output_tokens ?? 0 };
}

/**
 * What a streamed response that failed part-way is known to have used (audit finding S-2): its input exactly as the
 * provider reported it when the response started, and at least the output received before the failure. The provider's
 * final output count never arrived, so the output is estimated from what was received at three characters a token (the
 * high end for tool-input JSON and English, so the estimate errs towards counting more). `partial` is the stream's
 * message so far: text, thinking and raw tool-input JSON (the SDK keeps it in `__json_buf`) are counted.
 */
export function receivedUsage(partial: { usage?: ProviderUsage | null; content?: readonly unknown[] | null } | null | undefined, ttl: CacheTtl = "5m"): TokenUsage {
  if (!partial) return ZERO_USAGE;
  const start = tokenUsage(partial.usage, ttl);
  let chars = 0;
  for (const b of partial.content ?? []) {
    const block = (b ?? {}) as { text?: unknown; thinking?: unknown; __json_buf?: unknown };
    if (typeof block.text === "string") chars += block.text.length;
    else if (typeof block.thinking === "string") chars += block.thinking.length;
    else if (typeof block.__json_buf === "string") chars += block.__json_buf.length;
  }
  return { ...start, output: Math.max(start.output, Math.ceil(chars / 3)) };
}

// --------------------------------------------------------------------------------------------- What a member pays us

/**
 * The fees between the price and what reaches us, per provider (checked 2026-11-13; re-check before launch):
 * - Stripe (web): 2.9% + 30¢ per US card payment, plus Stripe Billing at 0.7% of recurring volume (pay-as-you-go).
 * - Apple App Store: 30% in a subscriber's first year, 15% after a year of paid service or for every subscription
 *   under the App Store Small Business Program (under $1M a year, on application).
 * - Google Play: 15% on subscriptions from the first day.
 * - RevenueCat (store purchases only): free up to $2,500 of monthly tracked revenue, then 1% of tracked revenue.
 *   Counted at 1% throughout, the conservative case.
 */
export const FEES = {
  stripePercent: 0.029,
  stripeFixedCents: 30,
  stripeBillingPercent: 0.007,
  appleStandard: 0.3,
  appleReduced: 0.15,
  google: 0.15,
  revenueCatPercent: 0.01,
} as const;

export interface Channel {
  key: string;
  label: string;
  /** What a member is charged per month on this channel (yearly ÷ 12: a yearly member pays once a year). */
  grossMonthlyCents: number;
  /** What reaches us per member-month after the store or payment fees. */
  netMonthlyCents: number;
}

/**
 * Net revenue per member-month for every way of buying Pro. A yearly member pays up front but uses AI all year, so
 * the yearly price is spread over 12 months and budgets are enforced month by month: a yearly member can't spend
 * the year's AI in the first month, and a refund in month 2 doesn't leave a year's AI already spent.
 */
export function revenueChannels(prices: { monthCents: number; yearCents: number } = { monthCents: APPROVED_PRO_PRICE_CENTS.month, yearCents: APPROVED_PRO_PRICE_CENTS.year }): Channel[] {
  const m = prices.monthCents;
  const y = prices.yearCents;
  const stripe = (cents: number) => cents - (cents * (FEES.stripePercent + FEES.stripeBillingPercent) + FEES.stripeFixedCents);
  const store = (cents: number, commission: number) => cents * (1 - commission - FEES.revenueCatPercent);
  return [
    { key: "web_month", label: "Web, monthly (Stripe + Stripe Billing)", grossMonthlyCents: m, netMonthlyCents: stripe(m) },
    { key: "web_year", label: "Web, yearly (Stripe + Stripe Billing)", grossMonthlyCents: y / 12, netMonthlyCents: stripe(y) / 12 },
    { key: "google_month", label: "Google Play, monthly (15%)", grossMonthlyCents: m, netMonthlyCents: store(m, FEES.google) },
    { key: "google_year", label: "Google Play, yearly (15%)", grossMonthlyCents: y / 12, netMonthlyCents: store(y, FEES.google) / 12 },
    { key: "apple_month_15", label: "App Store, monthly at 15% (Small Business Program, or after year one)", grossMonthlyCents: m, netMonthlyCents: store(m, FEES.appleReduced) },
    { key: "apple_year_15", label: "App Store, yearly at 15% (Small Business Program, or after year one)", grossMonthlyCents: y / 12, netMonthlyCents: store(y, FEES.appleReduced) / 12 },
    { key: "apple_month_30", label: "App Store, monthly at 30% (first year, no Small Business Program)", grossMonthlyCents: m, netMonthlyCents: store(m, FEES.appleStandard) },
    { key: "apple_year_30", label: "App Store, yearly at 30% (first year, no Small Business Program)", grossMonthlyCents: y / 12, netMonthlyCents: store(y, FEES.appleStandard) / 12 },
  ].map((c) => ({ ...c, grossMonthlyCents: Math.round(c.grossMonthlyCents * 100) / 100, netMonthlyCents: Math.round(c.netMonthlyCents * 100) / 100 }));
}

/**
 * Everything that isn't AI, per Pro member-month (estimates, not measured bills; owner to confirm, overridable):
 * hosting $0.35, database $0.30, storage $0.10, email and monitoring $0.10, support and other tools $0.15 = $1.00,
 * plus 2% of the price set aside for refunds and chargebacks. AI should use at most 20% of the lowest net.
 */
export const OPERATING_COST_CENTS = { hosting: 35, database: 30, storage: 10, emailAndMonitoring: 10, supportAndOther: 15 } as const;
export const ECONOMICS_DEFAULTS = {
  opsCostPerMemberCents: Object.values(OPERATING_COST_CENTS).reduce((a, b) => a + b, 0),
  refundShareOfGross: 0.02,
  aiShareOfNet: 0.2,
  /**
   * The owner's AI spending target per Pro member-month: the enforced member budget. $1.40 from the brief of 2026-11-13;
   * $1.90 approved by the founder on 2026-12-09 (with the $0.30 deep-study hold). It is a ceiling per member, not an
   * app-wide limit: the app-wide budget (ai-budget.ts) and every other limit are unchanged.
   */
  aiTargetMicros: 1_900_000,
} as const;

export interface AiBudget {
  /** The channel that leaves us least. */
  worstChannel: Channel;
  /** The enforced budget per Pro member per calendar month, micro-USD (the owner's target). */
  perMemberMonthlyMicros: number;
  /** What the guideline (20% of the lowest net, after other costs and refunds) would allow, for comparison. */
  derivedMicros: number;
}

/** The monthly AI budget per Pro member: the owner's target, with what the lowest-net channel would sustain. */
export function sustainableAiBudget(opts: { prices?: { monthCents: number; yearCents: number }; opsCostPerMemberCents?: number; aiShareOfNet?: number; targetMicros?: number } = {}): AiBudget {
  const channels = revenueChannels(opts.prices);
  const worst = channels.reduce((a, b) => (b.netMonthlyCents < a.netMonthlyCents ? b : a));
  const ops = opts.opsCostPerMemberCents ?? ECONOMICS_DEFAULTS.opsCostPerMemberCents;
  const share = opts.aiShareOfNet ?? ECONOMICS_DEFAULTS.aiShareOfNet;
  const refunds = worst.grossMonthlyCents * ECONOMICS_DEFAULTS.refundShareOfGross;
  const afterCosts = Math.max(0, worst.netMonthlyCents - ops - refunds);
  const derivedMicros = Math.floor(Math.min(afterCosts, worst.netMonthlyCents * share) * 10_000);
  const target = opts.targetMicros ?? ECONOMICS_DEFAULTS.aiTargetMicros;
  // Never more than the channel can pay for after its other costs.
  return { worstChannel: worst, perMemberMonthlyMicros: Math.min(target, Math.floor(afterCosts * 10_000)), derivedMicros };
}

export interface ChannelEconomics extends Channel {
  refundsCents: number;
  opsCents: number;
  /** AI at the given monthly cost, and what's left. */
  aiCents: number;
  marginCents: number;
  aiShareOfNetPct: number;
  /** AI above 20% of net, or a margin under $1: worth the owner's attention. */
  flagged: boolean;
}

/** Per-channel monthly economics for a member who spends `aiMicros` on AI (e.g. the full $1.90 target). */
export function channelEconomics(aiMicros: number, prices?: { monthCents: number; yearCents: number }): ChannelEconomics[] {
  return revenueChannels(prices).map((c) => {
    const refundsCents = Math.round(c.grossMonthlyCents * ECONOMICS_DEFAULTS.refundShareOfGross * 100) / 100;
    const opsCents = ECONOMICS_DEFAULTS.opsCostPerMemberCents;
    const aiCents = aiMicros / 10_000;
    const marginCents = Math.round((c.netMonthlyCents - refundsCents - opsCents - aiCents) * 100) / 100;
    const aiShareOfNetPct = Math.round((aiCents / c.netMonthlyCents) * 1000) / 10;
    return { ...c, refundsCents, opsCents, aiCents, marginCents, aiShareOfNetPct, flagged: aiShareOfNetPct > ECONOMICS_DEFAULTS.aiShareOfNet * 100 || marginCents < 100 };
  });
}

// ------------------------------------------------------------------------------------- Expected cost of each request

/**
 * Expected (not worst-case) cost of one request, used to hold budget while a request is running and to size the
 * allowance. Chat figures are the cold-cache costs from docs/ai-eval/COST_MODEL.md (1.5 rounds, 900/1,600 output
 * tokens per round); the rest are sized from each feature's max_tokens. The real cost replaces the hold afterwards.
 * Phase 4's larger requests are estimated higher (docs/phase-4/COST-ESTIMATES.md: $0.0044 / $0.099 / $0.145 cold).
 * These figures were left as they are: they also size the allowance check, so changing them is the founder's decision,
 * best taken on measured costs. The larger-model Biblical AI hold was raised to its measured cost on 9 December 2026
 * (BIBLE_STUDY_LARGER_HOLD_MICROS).
 */
export const EXPECTED_COST_MICROS = {
  chat_fast: 3_400,
  chat_smart: 80_000,
  plan: 100_000,
  meal_plan: 6_000,
  food_photo: 4_000,
  food_explain: 2_500,
  weekly_report: 1_500,
  // Biblical AI on the everyday model, measured live (2026-11-30, passage planner and corrective requests included):
  // $0.0038 an answer (Phase 5 measured $0.0028 cold, p90 $0.0031). The larger model has its own hold, below.
  bible_study: 4_500,
} as const;

export type ExpectedCostKey = keyof typeof EXPECTED_COST_MICROS;

/**
 * What is held while a Biblical AI request runs on the larger model: a deep study, or a quick or standard crisis
 * question the route sends to the larger model (src/lib/biblical-ai/model-route.ts). $0.30.
 *
 * Until 9 December 2026 this was the everyday figure × 20 ($0.090, from 8 answers measured on 30 November). Phase 5
 * measured 35 deep studies on the larger model (docs/phase-5/ECONOMICS.md section 10.1; the development result files
 * in docs/phase-5/results/): as run, mean $0.1444, p90 $0.1882, max $0.2488; re-priced with a cold cache (the first
 * request writes the shared instructions, as a quiet app pays), mean $0.1650, p90 $0.1995, max $0.2713. 31 of the 35
 * needed a corrective second request, and the most expensive one (two requests, about 72,000 input and 10,300 output
 * tokens) is the $0.2488 / $0.2713. With the 1-hour cache setting (AI_CACHE_LARGER_MODEL_TTL=1h, off by default) its
 * cold write costs about $0.014 more: $0.285. The hold is $0.30, the next round figure above both: one corrective
 * retry and a cold cache are inside it, because the largest measured study had both. It is about 1.8× the cold mean,
 * so most studies hand money back when they finish (the real cost replaces the hold).
 *
 * Holding about half the real cost (finding E-3) let the larger-model rule in reserve_ai_usage (spending + this hold
 * + a standard hold for every request left must fit the member's budget) grant more deep studies than the budget could
 * carry, and refuse later everyday requests. The hold is an estimate, not a limit: the member's monthly budget, the
 * app-wide budgets and every other limit are unchanged. One Biblical AI question is bounded by its output limits and its
 * two attempts (estimated worst case $0.37 with the 5-minute cache, $0.49 with the 1-hour cache; ECONOMICS.md section
 * 2.3) and, since 11 December 2026 (KI-07), by REQUEST_CEILING_MICROS below: once the question has spent the tier's
 * ceiling, no further answer request (corrective, re-ask or fallback) is sent, so it costs at most the ceiling plus the
 * one request that crossed it. Replayed over 58 recorded live answers the ceiling stopped none.
 */
export const BIBLE_STUDY_LARGER_HOLD_MICROS = 300_000;

export function expectedCostMicros(kind: string, tier: "fast" | "smart"): number {
  if (kind === "chat") return tier === "smart" ? EXPECTED_COST_MICROS.chat_smart : EXPECTED_COST_MICROS.chat_fast;
  if (kind === "plan") return EXPECTED_COST_MICROS.plan;
  if (kind === "bible_study" && tier === "smart") return BIBLE_STUDY_LARGER_HOLD_MICROS;
  const base = EXPECTED_COST_MICROS[kind as ExpectedCostKey] ?? EXPECTED_COST_MICROS.chat_fast;
  // Any other feature on the larger model: roughly 20× its everyday-model figure (the two models' price ratio).
  return tier === "smart" ? base * 20 : base;
}

/**
 * The most one chat request may spend before the coach must answer with what it has (no further tool rounds).
 * Fast: about 4× the expected cost (room for a multi-tool question; a runaway loop is cut off, so a long request
 * can't eat many standard requests' worth of budget). Larger: 5×.
 */
export const REQUEST_CEILING_MICROS = { fast: 15_000, smart: 400_000 } as const;

/**
 * Request allowance that fits the budget: the larger-model share first (plans and complex questions), the rest on
 * the fast model, sized with cold-cache costs so a member who uses all of it still stays within budget.
 */
export function sustainableAllowance(budgetMicros: number, opts: { smartRequests?: number } = {}) {
  const smart = opts.smartRequests ?? 10;
  const smartCost = smart * EXPECTED_COST_MICROS.chat_smart;
  const fast = Math.max(0, Math.floor((budgetMicros - smartCost) / EXPECTED_COST_MICROS.chat_fast));
  return { smart, total: smart + fast, expectedMaxMicros: smartCost + fast * EXPECTED_COST_MICROS.chat_fast };
}

// --------------------------------------------------------------------------------------- Budget thresholds and alerts

/** Share of a budget at which operators are alerted (each once per month). */
export const ALERT_THRESHOLDS = [50, 75, 90, 100] as const;

/**
 * From this share of the global monthly budget (and of today's), every request runs on the fast model only. The rule
 * itself runs in the database (reserve_ai_usage, migration 081), which holds the same figure; this constant is for
 * documents and reports.
 *
 * There is no such percentage for a member's own budget. A larger-model request is granted only while the member's
 * spending, plus what is held for that request, plus a standard hold for every request left in their allowance, fits
 * their budget (migrations 068 and 081). A constant here once said "75%", which was migration 066's rule and has not
 * applied since migration 068; it was removed on 3 December 2026 because documents kept quoting it.
 */
export const GLOBAL_DOWNGRADE_PERCENT = 90;

export function percentOf(spent: number, budget: number): number {
  if (budget <= 0) return 100;
  return Math.floor((spent / budget) * 100);
}

/** Headroom kept above the members' combined allowance when suggesting an app-wide monthly budget. */
export const GLOBAL_BUDGET_HEADROOM = 1.2;

export interface GlobalBudgetCoverage {
  /** How many members could spend their full monthly allowance before the app-wide budget runs out. */
  coversMembers: number;
  /** What every current Pro member's full allowance adds up to. */
  fullAllowanceMicros: number;
  /** A suggested app-wide budget: the full allowance plus headroom, rounded up to whole dollars. */
  suggestedMicros: number;
  /** True when the app-wide budget is below the current members' full allowance, so it could stop the AI for everyone. */
  short: boolean;
}

/**
 * Whether the app-wide monthly AI budget (AI_GLOBAL_MONTHLY_BUDGET_USD) can cover every current Pro member using their
 * whole monthly allowance. When it can't, the budget may run out before the month ends and the AI then stops for every
 * member, so the admin AI page warns and suggests a figure. Most members use far less than their allowance; this is
 * the worst case, which is what the limit has to survive.
 */
export function globalBudgetCoverage(opts: { globalMonthlyMicros: number; memberMonthlyMicros: number; proMembers: number }): GlobalBudgetCoverage {
  const member = Math.max(0, opts.memberMonthlyMicros);
  const members = Math.max(0, Math.floor(opts.proMembers));
  const global = Math.max(0, opts.globalMonthlyMicros);
  const fullAllowanceMicros = member * members;
  const suggestedMicros = Math.ceil((fullAllowanceMicros * GLOBAL_BUDGET_HEADROOM) / MICROS_PER_USD) * MICROS_PER_USD;
  return {
    coversMembers: member > 0 ? Math.floor(global / member) : Number.POSITIVE_INFINITY,
    fullAllowanceMicros,
    suggestedMicros,
    short: members > 0 && global < fullAllowanceMicros,
  };
}

export interface ScaledGlobalBudgetInput {
  /** The app-wide monthly budget never goes below this (AI_GLOBAL_MONTHLY_BUDGET_USD). */
  floorMicros: number;
  /** Nor above this, whatever the member count (AI_GLOBAL_HARD_CAP_USD): the owner's absolute ceiling. */
  hardCapMicros: number;
  /** Each member's monthly money budget (AI_MEMBER_MONTHLY_BUDGET_USD). */
  memberMonthlyMicros: number;
  /** Members whose plan includes AI (Pro, and Plus with kept AI terms): the month's highest count. */
  aiPlanMembers: number;
  /** A Free member's own monthly money budget for Biblical AI. */
  freeMemberMonthlyMicros: number;
  /** Other members who used AI this month: the month's highest count. */
  freeAiMembers: number;
  /** Multiplier kept above the members' combined budgets (AI_GLOBAL_BUDGET_HEADROOM, default 1.2). */
  headroom: number;
}

export interface ScaledGlobalBudget {
  /** The app-wide monthly budget to enforce. */
  micros: number;
  /** What the members' combined budgets plus headroom come to, rounded up to whole dollars. */
  neededMicros: number;
  /** True when the hard cap is below what the members need: the AI could stop for everyone before the month ends. */
  capped: boolean;
}

/**
 * The app-wide monthly budget in scaled mode (AI_GLOBAL_BUDGET_MODE=scaled): every member it covers spending their whole
 * monthly budget, plus headroom, never below the fixed floor and never above the hard cap. Sized to the worst case
 * (most members use far less), so it does not stop legitimate members while the cap still bounds what the app can
 * spend. A hard cap of 0 stops AI for everyone (an emergency control).
 */
export function scaledGlobalBudget(i: ScaledGlobalBudgetInput): ScaledGlobalBudget {
  const nonNeg = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const headroom = Number.isFinite(i.headroom) && i.headroom >= 1 ? i.headroom : GLOBAL_BUDGET_HEADROOM;
  const combined = nonNeg(i.memberMonthlyMicros) * Math.floor(nonNeg(i.aiPlanMembers)) + nonNeg(i.freeMemberMonthlyMicros) * Math.floor(nonNeg(i.freeAiMembers));
  const neededMicros = Math.ceil((combined * headroom) / MICROS_PER_USD) * MICROS_PER_USD;
  const cap = nonNeg(i.hardCapMicros);
  return { micros: Math.min(cap, Math.max(nonNeg(i.floorMicros), neededMicros)), neededMicros, capped: neededMicros > cap };
}

export interface AppWideBudgetInput {
  /** F: the app-wide monthly budget never goes below this (AI_GLOBAL_MONTHLY_BUDGET_USD). */
  floorMicros: number;
  /** C: nor above this, whatever the counts (the founder's absolute ceiling, itself bounded by the deployment). */
  hardCapMicros: number;
  /** A: each Pro member's monthly money budget (AI_MEMBER_MONTHLY_BUDGET_USD). */
  memberMonthlyMicros: number;
  /** P: members whose AI comes from a payment (the month's highest count). */
  paidMembers: number;
  /** u: the authorised utilisation factor, applied to paying members only (at least 1). */
  utilisation: number;
  /** A_free: a Free member's own monthly money budget for Biblical AI. */
  freeMemberMonthlyMicros: number;
  /** N_free: other members who used AI this month (the month's highest count). */
  freeAiMembers: number;
  /** N_free_cap: at most this many of them are budgeted for. */
  freeCap: number;
  /** T: members given AI without a payment (admin grants, trials, testers; the month's highest count). */
  grantedMembers: number;
  /** T_cap: at most this many of them are budgeted for. */
  grantedCap: number;
}

export interface AppWideBudget {
  /** The app-wide monthly budget to enforce. */
  micros: number;
  /** ⌈u × A × P + A_free × min(N_free, N_free_cap) + A × min(T, T_cap)⌉, in whole dollars. */
  neededMicros: number;
  /** True when C is below what the members need: the AI could stop for everyone before the month ends. */
  capped: boolean;
  /** The three terms, before rounding. */
  paidMicros: number;
  freeMicros: number;
  grantedMicros: number;
  /** min(N_free, N_free_cap) and min(T, T_cap). */
  freeCounted: number;
  grantedCounted: number;
}

/**
 * The app-wide monthly budget in scaled mode (docs/phase-5/APP-WIDE-AI-BUDGET.md):
 *
 *   min(C, max(F, ⌈u × A × P + A_free × min(N_free, N_free_cap) + A × min(T, T_cap)⌉))
 *
 * Paying members get their whole allowance times the authorised utilisation factor; members given AI without a payment
 * and Free members who used AI are budgeted at their own allowance, each only up to a cap, so many new free accounts or
 * grants cannot raise it far; and C bounds it whatever the counts say. C = 0 stops AI for everyone. Negative or
 * non-finite counts and caps count as none; a factor below 1 (or not a number) is the default 1.2.
 */
export function appWideMonthlyBudget(i: AppWideBudgetInput): AppWideBudget {
  const nonNeg = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const whole = (v: number) => Math.floor(nonNeg(v));
  const u = Number.isFinite(i.utilisation) && i.utilisation >= 1 ? i.utilisation : GLOBAL_BUDGET_HEADROOM;
  const member = nonNeg(i.memberMonthlyMicros);
  const freeCounted = Math.min(whole(i.freeAiMembers), whole(i.freeCap));
  const grantedCounted = Math.min(whole(i.grantedMembers), whole(i.grantedCap));
  // Rounded to whole micros first, so floating-point noise (1.2 × 1,900,000 × 1,000) never adds a dollar.
  const paidMicros = Math.round(u * member * whole(i.paidMembers));
  const freeMicros = Math.round(nonNeg(i.freeMemberMonthlyMicros) * freeCounted);
  const grantedMicros = Math.round(member * grantedCounted);
  const neededMicros = Math.ceil((paidMicros + freeMicros + grantedMicros) / MICROS_PER_USD) * MICROS_PER_USD;
  const cap = nonNeg(i.hardCapMicros);
  return { micros: Math.min(cap, Math.max(nonNeg(i.floorMicros), neededMicros)), neededMicros, capped: neededMicros > cap, paidMicros, freeMicros, grantedMicros, freeCounted, grantedCounted };
}

/** Thresholds newly crossed when spend moves from `before` to `after`. */
export function crossedThresholds(beforeMicros: number, afterMicros: number, budgetMicros: number): number[] {
  const b = percentOf(beforeMicros, budgetMicros);
  const a = percentOf(afterMicros, budgetMicros);
  return ALERT_THRESHOLDS.filter((t) => b < t && a >= t);
}

export function usd(micros: number, digits = 2): string {
  return `$${(micros / MICROS_PER_USD).toFixed(digits)}`;
}
