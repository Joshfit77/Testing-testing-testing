import "server-only";
import { FREE_MEMBER_BUDGET_MICROS } from "@/lib/biblical-ai/config";
import { AI_BUDGET_SETTINGS_COLUMNS, deploymentCeilings, effectiveBudgetSettings, settingsRowFrom, type AiBudgetSettingsRow, type EffectiveBudgetSettings } from "@/lib/domain/ai-budget-settings";
import { appWideMonthlyBudget, MICROS_PER_USD, sustainableAiBudget, usd } from "@/lib/domain/ai-economics";
import { getServiceSupabase } from "@/lib/supabase/server";
import { logError, logInfo } from "@/server/log";

/**
 * Server-side AI spending limits (migration 066). Every value has a safe default derived from the subscription
 * economics (src/lib/domain/ai-economics.ts) and can be changed by environment variable without a deploy:
 *
 *   AI_MEMBER_MONTHLY_BUDGET_USD   per member per calendar month (default: the owner's target, $1.90)
 *   AI_GLOBAL_MONTHLY_BUDGET_USD   for the whole app per calendar month (default $100: an owner decision; see AI_COST.md)
 *   AI_GLOBAL_DAILY_BUDGET_USD     for the whole app per UTC day (migration 081; default twice the month's average
 *                                  day, e.g. $100 x 2 / 30 = $6.67), so one bad day can't use up the month
 *   AI_GLOBAL_DAILY_MULTIPLIER     the default daily budget is this many times the month's average day (default 2)
 *   AI_MAX_CONCURRENT              AI requests running at once across the app (default 20)
 *   AI_BUDGET_ALERT_WEBHOOK_URL    optional: monthly alerts at 50/75/90/100% and daily alerts at 80/100% are POSTed
 *                                  here (Slack-compatible {text}) as well as written to the server log
 *
 * Scaled mode (resolveAiBudget; docs/phase-5/APP-WIDE-AI-BUDGET.md). Off unless BOTH keys are turned: the deployment's
 * hard cap below, set by the owner, and scaled mode asked for on the admin AI budget page (migration 112) or, with no
 * settings saved there, by AI_GLOBAL_BUDGET_MODE=scaled:
 *
 *   budget = min(C, max(F, ceil(u x A x P + A_free x min(N_free, N_free_cap) + A x min(T, T_cap))))
 *
 *   P paying members, T members given AI without a payment (admin grants, trials, testers), N_free other members who
 *   used AI this month (each the month's highest count); A the member budget, A_free the Free budget, F the fixed
 *   budget (floor), C the hard cap, u the utilisation factor, T_cap and N_free_cap the founder's caps.
 *
 *   AI_GLOBAL_BUDGET_MODE          "scaled" asks for scaled mode when no administrator settings are saved.
 *   AI_GLOBAL_HARD_CAP_USD         required for scaled mode: the deployment's ceiling on C, the most the app may spend
 *                                  on AI in a month, whatever the count or the administrator settings. 0 stops AI for
 *                                  everyone (an emergency control, like the kill switches).
 *   AI_GLOBAL_BUDGET_HEADROOM      u when no administrator value is saved (default 1.2, at least 1)
 *   AI_GLOBAL_BUDGET_MAX_UTILISATION, AI_GLOBAL_BUDGET_MAX_GRANTED_CAP, AI_GLOBAL_BUDGET_MAX_FREE_CAP
 *                                  ceilings on u (default 2), T_cap (default 100) and N_free_cap (default 2,000)
 *                                  (src/lib/domain/ai-budget-settings.ts)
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
  /** P: members whose AI comes from a payment (migration 112): the month's highest count. */
  aiPlanMembers: number;
  /** N_free: other members who used AI this month (Free members' Biblical AI): the month's highest count. */
  freeAiMembers: number;
  /** T: members given AI without a payment (admin grants, trials, testers): the month's highest count. */
  grantedMembers?: number;
}

export interface ResolvedAiBudget extends AiBudgetConfig {
  mode: "fixed" | "scaled";
  /**
   * Why scaled mode was asked for but the fixed budget applies: no deployment hard cap, the member count could not be
   * read (none this month), or the administrator settings could not be read.
   */
  fallback?: "no_hard_cap" | "count_unavailable" | "settings_unavailable";
  /** Scaled mode only: what the budget was worked out from. */
  scaling?: AiBudgetMemberCounts & {
    floorMicros: number;
    hardCapMicros: number;
    /** u: the utilisation factor applied to paying members. */
    headroom: number;
    grantedMembers: number;
    grantedCap: number;
    freeCap: number;
    /** min(T, T_cap) and min(N_free, N_free_cap). */
    grantedCounted: number;
    freeCounted: number;
    /** What the members' budgets come to (⌈u × A × P + A_free × min(N_free, N_free_cap) + A × min(T, T_cap)⌉). */
    neededMicros: number;
    /** The hard cap is below what the members need: the AI could stop for everyone before the month ends. */
    capped: boolean;
    /** The count could not be refreshed, so the last one this month was used. */
    stale: boolean;
    /** Where the settings came from: the administrator settings row, or the environment alone (no row). */
    settings: "database" | "environment";
  };
}

/** How long a member count is reused before it is read again (per server instance). */
export const MEMBER_COUNT_TTL_MS = 5 * 60_000;
/**
 * How long the administrator settings are reused before they are read again (per server instance): a change to the
 * mode, C, u or the caps reaches every server within this time. The emergency stop does not wait for it: it is
 * enforced in the database on every reservation (migration 112).
 */
export const SETTINGS_TTL_MS = 15_000;

let lastCount: { month: string; at: number; counts: AiBudgetMemberCounts } | null = null;
let countInFlight: Promise<AiBudgetMemberCounts> | null = null;
let warnedNoHardCap = false;
let lastSettings: { at: number; row: AiBudgetSettingsRow | null } | null = null;
let settingsInFlight: Promise<AiBudgetSettingsRow | null> | null = null;
let warnedSettings = false;

/** For tests: forget the cached member count and settings. */
export function resetAiBudgetCountCache() {
  lastCount = null;
  countInFlight = null;
  warnedNoHardCap = false;
  resetAiBudgetSettingsCache();
}

/** Forget the cached administrator settings (after an administrator changes them on this server, and for tests). */
export function resetAiBudgetSettingsCache() {
  lastSettings = null;
  settingsInFlight = null;
  warnedSettings = false;
}

/** Paid-only counts (migration 112): P, T and N_free, each the month's highest. */
export async function countMembersFromDatabase(): Promise<AiBudgetMemberCounts> {
  const { data, error } = await getServiceSupabase().rpc("count_ai_budget_members_by_source");
  const row = (data as { paid_members: number; granted_members: number; free_ai_members: number }[] | null)?.[0];
  if (error || !row) throw error ?? new Error("No member count returned");
  const counts = { aiPlanMembers: Number(row.paid_members), grantedMembers: Number(row.granted_members), freeAiMembers: Number(row.free_ai_members) };
  if (!Object.values(counts).every((n) => Number.isInteger(n) && n >= 0)) throw new Error("Member count out of range");
  return counts;
}

/** The administrator settings row (null: none), read with the service role. Throws when it can't be read. */
export async function settingsFromDatabase(): Promise<AiBudgetSettingsRow | null> {
  const { data, error } = await getServiceSupabase().from("ai_budget_settings").select(AI_BUDGET_SETTINGS_COLUMNS).eq("id", true).maybeSingle();
  if (error) throw error;
  return data ? settingsRowFrom(data as Record<string, unknown>) : null;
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

/** The settings: cached for SETTINGS_TTL_MS, one read at a time. A failed read is never covered by an older one. */
async function budgetSettings(now: Date, read: () => Promise<AiBudgetSettingsRow | null>): Promise<{ row: AiBudgetSettingsRow | null } | null> {
  if (lastSettings && now.getTime() - lastSettings.at < SETTINGS_TTL_MS && now.getTime() >= lastSettings.at) return { row: lastSettings.row };
  try {
    settingsInFlight ??= read().finally(() => {
      settingsInFlight = null;
    });
    const row = await settingsInFlight;
    lastSettings = { at: now.getTime(), row };
    warnedSettings = false;
    return { row };
  } catch (err) {
    lastSettings = null;
    // Said once until a read works again, not on every request.
    if (!warnedSettings) logError("ai.budget_settings", err);
    warnedSettings = true;
    return null;
  }
}

export interface ScaledBudgetFigures {
  monthlyMicros: number;
  dailyMicros: number;
  maxInflightGlobal: number;
  scaling: NonNullable<ResolvedAiBudget["scaling"]>;
}

/** The scaled figures from settings and counts (shared by resolveAiBudget and the admin AI budget page). */
export function scaledBudgetFigures(now: Date, fixed: AiBudgetConfig, settings: EffectiveBudgetSettings, counts: AiBudgetMemberCounts, opts: { stale: boolean; fromDatabase: boolean }): ScaledBudgetFigures {
  const hardCapMicros = settings.hardCapMicros.value ?? 0;
  const grantedMembers = counts.grantedMembers ?? 0;
  const b = appWideMonthlyBudget({
    floorMicros: fixed.globalMonthlyMicros,
    hardCapMicros,
    memberMonthlyMicros: fixed.memberMonthlyMicros,
    paidMembers: counts.aiPlanMembers,
    utilisation: settings.utilisation.value,
    freeMemberMonthlyMicros: FREE_MEMBER_BUDGET_MICROS,
    freeAiMembers: counts.freeAiMembers,
    freeCap: settings.freeCap.value,
    grantedMembers,
    grantedCap: settings.grantedCap.value,
  });
  const members = Math.max(0, counts.aiPlanMembers) + b.freeCounted + b.grantedCounted;
  const concurrencyCap = intEnv("AI_MAX_CONCURRENT_CAP", fixed.maxInflightGlobal);
  const perThousand = numberEnv("AI_CONCURRENT_PER_1000", 3, 0, 1000);
  return {
    monthlyMicros: b.micros,
    dailyMicros: dailyBudgetFor(b.micros, now),
    maxInflightGlobal: Math.max(fixed.maxInflightGlobal, Math.min(concurrencyCap, Math.ceil((members * perThousand) / 1000))),
    scaling: {
      ...counts,
      grantedMembers,
      floorMicros: fixed.globalMonthlyMicros,
      hardCapMicros,
      headroom: settings.utilisation.value,
      grantedCap: settings.grantedCap.value,
      freeCap: settings.freeCap.value,
      grantedCounted: b.grantedCounted,
      freeCounted: b.freeCounted,
      neededMicros: b.neededMicros,
      capped: b.capped,
      stale: opts.stale,
      settings: opts.fromDatabase ? "database" : "environment",
    },
  };
}

/**
 * The limits to enforce for this request. In fixed mode (the default) exactly aiBudgetConfig(). Scaled mode needs two
 * keys: the deployment's hard cap (AI_GLOBAL_HARD_CAP_USD, set by the owner) and a request for scaled mode, from the
 * administrator settings (migration 112, admin AI budget page) or, with no settings row, AI_GLOBAL_BUDGET_MODE=scaled.
 * Then the app-wide monthly budget follows the members it has to cover (appWideMonthlyBudget: paying members at u times
 * their allowance, members given AI without a payment and Free members who used AI each up to a cap), never below the
 * fixed budget and never above C, itself never above the deployment's hard cap; the daily budget follows the monthly
 * one; the concurrency limit may grow too (AI_MAX_CONCURRENT_CAP). The member's own limits are the same in both modes.
 *
 * Fail-safe: settings that can't be read, or no member count this month, give the fixed budget. Without the deployment
 * hard cap the settings are not even read: nothing in the database can turn scaled mode on. The emergency stop is
 * enforced by the database itself on every reservation, so it never depends on this function or its caches.
 */
export async function resolveAiBudget(
  now = new Date(),
  count: () => Promise<AiBudgetMemberCounts> = countMembersFromDatabase,
  readSettings: () => Promise<AiBudgetSettingsRow | null> = settingsFromDatabase,
): Promise<ResolvedAiBudget> {
  const fixed = aiBudgetConfig(now);
  const ceilings = deploymentCeilings();
  if (ceilings.hardCapMicros === null) {
    if (ceilings.envMode !== "scaled") return { ...fixed, mode: "fixed" };
    if (!warnedNoHardCap) logError("ai.budget_scaled_config", new Error("AI_GLOBAL_BUDGET_MODE=scaled needs AI_GLOBAL_HARD_CAP_USD; the fixed budget applies"));
    warnedNoHardCap = true;
    return { ...fixed, mode: "fixed", fallback: "no_hard_cap" };
  }
  const read = await budgetSettings(now, readSettings);
  if (!read) return { ...fixed, mode: "fixed", fallback: "settings_unavailable" };
  const settings = effectiveBudgetSettings(read.row, ceilings);
  if (settings.mode.value !== "scaled") return { ...fixed, mode: "fixed" };
  const counted = await memberCounts(now, count);
  if (!counted) return { ...fixed, mode: "fixed", fallback: "count_unavailable" };
  const s = scaledBudgetFigures(now, fixed, settings, counted.counts, { stale: counted.stale, fromDatabase: read.row !== null });
  if (s.scaling.capped) {
    logInfo("ai.budget_scaled_capped", {
      needed_usd: Number((s.scaling.neededMicros / MICROS_PER_USD).toFixed(2)),
      hard_cap_usd: Number((s.scaling.hardCapMicros / MICROS_PER_USD).toFixed(2)),
      ai_plan_members: s.scaling.aiPlanMembers,
      granted_members: s.scaling.grantedMembers,
      free_ai_members: s.scaling.freeAiMembers,
    });
  }
  return { ...fixed, globalMonthlyMicros: s.monthlyMicros, globalDailyMicros: s.dailyMicros, maxInflightGlobal: s.maxInflightGlobal, mode: "scaled", scaling: s.scaling };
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

/** How often one server logs the automatic incident signal at most: the signal's own window (migration 114). */
export const FAILURE_INCIDENT_SIGNAL_WINDOW_MS = 15 * 60_000;
let lastFailureIncidentSignalAt: number | null = null;

/**
 * The automatic provider-incident signal (migration 115: release_ai_usage reports it when a billed failure of the
 * system's kind finds ai_failure_incident() = 'automatic'). Logged as `ai.failure_incident_signal`, at most once per
 * FAILURE_INCIDENT_SIGNAL_WINDOW_MS on this server, so an alert rule can ask an operator to check the provider and
 * declare an incident on /admin/ai-budget. It changes no limit: only an administrator's declaration does (the review
 * of 11 December found a few accounts working together could raise the signal). Totals only, nothing about a member.
 * Returns whether it logged. Never throws.
 */
export function noteFailureIncidentSignal(now = Date.now()): boolean {
  if (lastFailureIncidentSignalAt !== null && now - lastFailureIncidentSignalAt < FAILURE_INCIDENT_SIGNAL_WINDOW_MS && now >= lastFailureIncidentSignalAt) return false;
  lastFailureIncidentSignalAt = now;
  logError("ai.failure_incident_signal", new Error("The last 15 minutes of AI requests look like a provider incident. Check the provider's status page and declare an incident on /admin/ai-budget if it is one; nothing changes until then."), {
    window_minutes: 15,
    changes_limits: false,
  });
  return true;
}

/** Tests only: forget when the signal was last logged. */
export function resetFailureIncidentSignal(): void {
  lastFailureIncidentSignalAt = null;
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
