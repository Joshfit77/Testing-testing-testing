import "server-only";
import { FREE_MEMBER_BUDGET_MICROS } from "@/lib/biblical-ai/config";
import { GLOBAL_BUDGET_HEADROOM, MICROS_PER_USD, scaledGlobalBudget, sustainableAiBudget, usd } from "@/lib/domain/ai-economics";
import { getServiceSupabase } from "@/lib/supabase/server";
import { logError, logInfo } from "@/server/log";

/**
 * Server-side AI spending limits (migration 066). Every value has a safe default derived from the subscription
 * economics (src/lib/domain/ai-economics.ts) and can be changed by environment variable without a deploy:
 *
 *   AI_MEMBER_MONTHLY_BUDGET_USD   per member per calendar month (default: the sustainable budget, about $1.40)
 *   AI_GLOBAL_MONTHLY_BUDGET_USD   for the whole app per calendar month (default $100: an owner decision; see AI_COST.md)
 *   AI_GLOBAL_DAILY_BUDGET_USD     for the whole app per UTC day (migration 081; default twice the month's average
 *                                  day, e.g. $100 x 2 / 30 = $6.67), so one bad day can't use up the month
 *   AI_GLOBAL_DAILY_MULTIPLIER     the default daily budget is this many times the month's average day (default 2)
 *   AI_MAX_CONCURRENT              AI requests running at once across the app (default 20)
 *   AI_BUDGET_ALERT_WEBHOOK_URL    optional: monthly alerts at 50/75/90/100% and daily alerts at 80/100% are POSTed
 *                                  here (Slack-compatible {text}) as well as written to the server log
 *
 * Scaled mode (resolveAiBudget; off unless both of the first two are set):
 *
 *   AI_GLOBAL_BUDGET_MODE          "scaled": the monthly budget follows the number of members it has to cover (migration
 *                                  110): headroom x (each member's budget x members with AI in their plan + the Free
 *                                  budget x other members who used AI this month), at least AI_GLOBAL_MONTHLY_BUDGET_USD
 *                                  and at most AI_GLOBAL_HARD_CAP_USD. Anything else, or no hard cap: the fixed budget.
 *   AI_GLOBAL_HARD_CAP_USD         required for scaled mode: the most the app may spend on AI in a month, whatever the
 *                                  member count. 0 stops AI for everyone (an emergency control, like the kill switches).
 *   AI_GLOBAL_BUDGET_HEADROOM      multiplier above the members' combined budgets (default 1.2, at least 1)
 *   AI_MAX_CONCURRENT_CAP          optional: lets the concurrency limit grow with members (AI_CONCURRENT_PER_1000,
 *                                  default 3, per thousand members) up to this figure; unset, AI_MAX_CONCURRENT stays
 *                                  as it is. Set it no higher than the AI provider account's own rate limits allow.
 *
 * In either mode an explicit AI_GLOBAL_DAILY_BUDGET_USD is used as given (an owner's figure always wins).
 *
 * The member budget is a ceiling, not what members cost: most members use far less. Actual spend per member is in the
 * AI cost report (admin_ai_cost_report, migration 081).
 */
export interface AiBudgetConfig {
  memberMonthlyMicros: number;
  globalMonthlyMicros: number;
  /** For the whole app per UTC day. Never more than the monthly budget. */
  globalDailyMicros: number;
  maxInflightPerMember: number;
  maxInflightGlobal: number;
  /** A request that hasn't finished after this long no longer counts as running (the coach's own deadline is 165 s). */
  inflightSeconds: number;
}

const DEFAULT_GLOBAL_MONTHLY_USD = 100;

function usdEnv(name: string, fallbackMicros: number): number {
  const raw = process.env[name];
  if (!raw) return fallbackMicros;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * MICROS_PER_USD) : fallbackMicros;
}

function intEnv(name: string, fallback: number, min = 1): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

function numberEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

/**
 * `multiplier` times the month's average day: by default twice (the same default the database applies when no daily
 * budget is passed).
 */
export function defaultDailyBudgetMicros(monthlyMicros: number, now = new Date(), multiplier = 2): number {
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return Math.ceil((Math.max(0, monthlyMicros) * multiplier) / days);
}

function dailyMultiplier(): number {
  return numberEnv("AI_GLOBAL_DAILY_MULTIPLIER", 2, 1, 31);
}

function dailyBudgetFor(monthlyMicros: number, now: Date): number {
  return Math.min(monthlyMicros, usdEnv("AI_GLOBAL_DAILY_BUDGET_USD", defaultDailyBudgetMicros(monthlyMicros, now, dailyMultiplier())));
}

export function aiBudgetConfig(now = new Date()): AiBudgetConfig {
  const globalMonthlyMicros = usdEnv("AI_GLOBAL_MONTHLY_BUDGET_USD", DEFAULT_GLOBAL_MONTHLY_USD * MICROS_PER_USD);
  return {
    memberMonthlyMicros: usdEnv("AI_MEMBER_MONTHLY_BUDGET_USD", sustainableAiBudget().perMemberMonthlyMicros),
    globalMonthlyMicros,
    globalDailyMicros: dailyBudgetFor(globalMonthlyMicros, now),
    maxInflightPerMember: 2,
    maxInflightGlobal: intEnv("AI_MAX_CONCURRENT", 20),
    inflightSeconds: 180,
  };
}

export interface AiBudgetMemberCounts {
  /** Members whose plan includes AI (Pro, or Plus with kept AI terms): the month's highest count. */
  aiPlanMembers: number;
  /** Other members who used AI this month (Free members' Biblical AI): the month's highest count. */
  freeAiMembers: number;
}

export interface ResolvedAiBudget extends AiBudgetConfig {
  mode: "fixed" | "scaled";
  /** Why scaled mode was asked for but the fixed budget applies. */
  fallback?: "no_hard_cap" | "count_unavailable";
  /** Scaled mode only: what the budget was worked out from. */
  scaling?: AiBudgetMemberCounts & {
    floorMicros: number;
    hardCapMicros: number;
    headroom: number;
    /** What the members' combined budgets plus headroom come to. */
    neededMicros: number;
    /** The hard cap is below what the members need: the AI could stop for everyone before the month ends. */
    capped: boolean;
    /** The count could not be refreshed, so the last one this month was used. */
    stale: boolean;
  };
}

/** How long a member count is reused before it is read again (per server instance). */
export const MEMBER_COUNT_TTL_MS = 5 * 60_000;

let lastCount: { month: string; at: number; counts: AiBudgetMemberCounts } | null = null;
let countInFlight: Promise<AiBudgetMemberCounts> | null = null;
let warnedNoHardCap = false;

/** For tests: forget the cached member count. */
export function resetAiBudgetCountCache() {
  lastCount = null;
  countInFlight = null;
  warnedNoHardCap = false;
}

async function countMembersFromDatabase(): Promise<AiBudgetMemberCounts> {
  const { data, error } = await getServiceSupabase().rpc("count_ai_budget_members");
  const row = (data as { ai_plan_members: number; free_ai_members: number }[] | null)?.[0];
  if (error || !row) throw error ?? new Error("No member count returned");
  return { aiPlanMembers: Number(row.ai_plan_members), freeAiMembers: Number(row.free_ai_members) };
}

/** The month's member counts: cached for MEMBER_COUNT_TTL_MS, one read at a time, the last good count if a read fails. */
async function memberCounts(now: Date, count: () => Promise<AiBudgetMemberCounts>): Promise<{ counts: AiBudgetMemberCounts; stale: boolean } | null> {
  const month = now.toISOString().slice(0, 7);
  if (lastCount && lastCount.month === month && now.getTime() - lastCount.at < MEMBER_COUNT_TTL_MS) return { counts: lastCount.counts, stale: false };
  try {
    countInFlight ??= count().finally(() => {
      countInFlight = null;
    });
    const counts = await countInFlight;
    lastCount = { month, at: now.getTime(), counts };
    return { counts, stale: false };
  } catch (err) {
    logError("ai.budget_member_count", err);
    if (lastCount && lastCount.month === month) return { counts: lastCount.counts, stale: true };
    return null;
  }
}

/**
 * The limits to enforce for this request. In fixed mode (the default) exactly aiBudgetConfig(). In scaled mode
 * (AI_GLOBAL_BUDGET_MODE=scaled with AI_GLOBAL_HARD_CAP_USD set) the app-wide monthly budget follows the number of
 * members it has to cover (scaledGlobalBudget), so subscriber growth does not stop the AI for everyone part-way through
 * a month, and never exceeds the hard cap; the daily budget follows the monthly one; the concurrency limit may grow too
 * (AI_MAX_CONCURRENT_CAP). If the member count can't be read and none was read this month, the fixed budget applies.
 * The member's own limits are the same in both modes.
 */
export async function resolveAiBudget(now = new Date(), count: () => Promise<AiBudgetMemberCounts> = countMembersFromDatabase): Promise<ResolvedAiBudget> {
  const fixed = aiBudgetConfig(now);
  if ((process.env.AI_GLOBAL_BUDGET_MODE ?? "").trim().toLowerCase() !== "scaled") return { ...fixed, mode: "fixed" };
  const capRaw = process.env.AI_GLOBAL_HARD_CAP_USD;
  const cap = capRaw === undefined || capRaw.trim() === "" ? Number.NaN : Number(capRaw);
  if (!Number.isFinite(cap) || cap < 0) {
    if (!warnedNoHardCap) logError("ai.budget_scaled_config", new Error("AI_GLOBAL_BUDGET_MODE=scaled needs AI_GLOBAL_HARD_CAP_USD; the fixed budget applies"));
    warnedNoHardCap = true;
    return { ...fixed, mode: "fixed", fallback: "no_hard_cap" };
  }
  const read = await memberCounts(now, count);
  if (!read) return { ...fixed, mode: "fixed", fallback: "count_unavailable" };
  const hardCapMicros = Math.round(cap * MICROS_PER_USD);
  const headroom = numberEnv("AI_GLOBAL_BUDGET_HEADROOM", GLOBAL_BUDGET_HEADROOM, 1, 10);
  const scaled = scaledGlobalBudget({
    floorMicros: fixed.globalMonthlyMicros,
    hardCapMicros,
    memberMonthlyMicros: fixed.memberMonthlyMicros,
    aiPlanMembers: read.counts.aiPlanMembers,
    freeMemberMonthlyMicros: FREE_MEMBER_BUDGET_MICROS,
    freeAiMembers: read.counts.freeAiMembers,
    headroom,
  });
  if (scaled.capped) {
    logInfo("ai.budget_scaled_capped", { needed_usd: Number((scaled.neededMicros / MICROS_PER_USD).toFixed(2)), hard_cap_usd: Number(cap.toFixed(2)), ai_plan_members: read.counts.aiPlanMembers, free_ai_members: read.counts.freeAiMembers });
  }
  const members = read.counts.aiPlanMembers + read.counts.freeAiMembers;
  const concurrencyCap = intEnv("AI_MAX_CONCURRENT_CAP", fixed.maxInflightGlobal);
  const perThousand = numberEnv("AI_CONCURRENT_PER_1000", 3, 0, 1000);
  const maxInflightGlobal = Math.max(fixed.maxInflightGlobal, Math.min(concurrencyCap, Math.ceil((members * perThousand) / 1000)));
  return {
    ...fixed,
    globalMonthlyMicros: scaled.micros,
    globalDailyMicros: dailyBudgetFor(scaled.micros, now),
    maxInflightGlobal,
    mode: "scaled",
    scaling: { ...read.counts, floorMicros: fixed.globalMonthlyMicros, hardCapMicros, headroom, neededMicros: scaled.neededMicros, capped: scaled.capped, stale: read.stale },
  };
}

export interface BudgetAlert {
  /** Which budget crossed the threshold (older rows and callers: the month). */
  period?: "month" | "day";
  threshold: number;
  spent_micros: number;
  budget_micros: number;
}

/** The alert text: totals only, never anything about a member. */
export function budgetAlertText(a: BudgetAlert): string {
  if (a.period === "day") {
    const what = a.threshold >= 100 ? "is used up: AI features are paused for everyone until midnight UTC or until it is raised" : `has reached ${a.threshold}%`;
    return `Narrow Gate Fitness: today's AI budget ${what} (${usd(a.spent_micros)} of ${usd(a.budget_micros)}). Non-AI features are unaffected.`;
  }
  const what = a.threshold >= 100 ? "is used up: AI features are paused for everyone until it is raised or the month ends" : `has reached ${a.threshold}%`;
  return `Narrow Gate Fitness: this month's AI budget ${what} (${usd(a.spent_micros)} of ${usd(a.budget_micros)}). Non-AI features are unaffected.`;
}

/** Tell the operators. Never throws: an alert that can't be delivered must not break the member's request. */
export async function notifyBudgetAlerts(alerts: BudgetAlert[], fetchImpl: typeof fetch = fetch): Promise<void> {
  for (const a of alerts) {
    logInfo("ai.budget_alert", { period: a.period ?? "month", threshold: a.threshold, spent_usd: Number((a.spent_micros / MICROS_PER_USD).toFixed(2)), budget_usd: Number((a.budget_micros / MICROS_PER_USD).toFixed(2)) });
    const url = process.env.AI_BUDGET_ALERT_WEBHOOK_URL;
    if (!url) continue;
    try {
      const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: budgetAlertText(a) }), signal: AbortSignal.timeout(5_000) });
      if (!res.ok) logError("ai.budget_alert_webhook", new Error(`HTTP ${res.status}`));
    } catch (err) {
      logError("ai.budget_alert_webhook", err);
    }
  }
}

export interface BudgetStatus {
  month: string;
  budgetMicros: number;
  spentMicros: number;
  reservedMicros: number;
  alerts: number[];
  /** Today's (UTC) global figures (migration 081). */
  day: { day: string; budgetMicros: number; spentMicros: number; reservedMicros: number };
}

/** This month's global spend, for operators (scripts/ai-budget-status.ts). */
export async function globalBudgetStatus(now = new Date()): Promise<BudgetStatus> {
  const month = `${now.toISOString().slice(0, 7)}-01`;
  const day = now.toISOString().slice(0, 10);
  const admin = getServiceSupabase();
  const [{ data: row, error }, { data: alerts }, { data: dayRow, error: dayError }] = await Promise.all([
    admin.from("ai_budget_months").select("budget_micros, spent_micros, reserved_micros").eq("month", month).maybeSingle(),
    admin.from("ai_budget_alerts").select("threshold").eq("month", month).order("threshold"),
    admin.from("ai_budget_days").select("budget_micros, spent_micros, reserved_micros").eq("day", day).maybeSingle(),
  ]);
  if (error) throw error;
  if (dayError) throw dayError;
  return {
    month,
    budgetMicros: Number(row?.budget_micros ?? aiBudgetConfig().globalMonthlyMicros),
    spentMicros: Number(row?.spent_micros ?? 0),
    reservedMicros: Number(row?.reserved_micros ?? 0),
    alerts: (alerts ?? []).map((a) => a.threshold as number),
    day: {
      day,
      budgetMicros: Number(dayRow?.budget_micros ?? aiBudgetConfig(now).globalDailyMicros),
      spentMicros: Number(dayRow?.spent_micros ?? 0),
      reservedMicros: Number(dayRow?.reserved_micros ?? 0),
    },
  };
}
