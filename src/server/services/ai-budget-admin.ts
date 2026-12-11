import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_BUDGET_SETTINGS_COLUMNS, deploymentCeilings, effectiveBudgetSettings, settingsRowFrom, type AiBudgetSettingsRow, type DeploymentCeilings, type EffectiveBudgetSettings } from "@/lib/domain/ai-budget-settings";
import { FREE_MEMBER_BUDGET_MICROS } from "@/lib/biblical-ai/config";
import { getServiceSupabase } from "@/lib/supabase/server";
import { logError } from "@/server/log";
import { aiBudgetConfig, countMembersFromDatabase, globalBudgetStatus, scaledBudgetFigures, type AiBudgetConfig, type AiBudgetMemberCounts, type BudgetStatus, type ScaledBudgetFigures } from "@/server/services/ai-budget";

/**
 * What the admin AI budget page shows (migration 112): the settings and where each value comes from, the counts, the
 * budget they resolve to, this month's spend and the recent audit. The settings and audit are read with the
 * administrator's own session (the database checks is_admin(): role admin with a second factor); the counts and the
 * spend are server figures (service role), totals only.
 *
 * The figures are worked out here with the same functions resolveAiBudget uses, from a fresh read (no cache), so the
 * page shows what every server will enforce once its short settings cache (SETTINGS_TTL_MS) has expired.
 */
export interface AiBudgetAuditEntry {
  id: number;
  changedAt: string;
  changedBy: string;
  action: "settings" | "emergency_stop" | "failure_incident";
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown>;
  reason: string;
}

/** One administrator's lift of a member's pause after repeated failed requests (migration 115; admin_audit_logs). */
export interface AiFailurePauseLift {
  id: string;
  liftedAt: string;
  liftedBy: string;
  memberId: string;
  failuresSetAside: number;
  reason: string;
}

export interface AiBudgetOverview {
  row: AiBudgetSettingsRow | null;
  /** The settings could not be read: every server is then on the fixed budget (and the page offers no changes). */
  settingsError: boolean;
  ceilings: DeploymentCeilings;
  effective: EffectiveBudgetSettings;
  fixed: AiBudgetConfig;
  counts: AiBudgetMemberCounts | null;
  countError: boolean;
  /** Scaled figures, worked out whatever the mode, so the page can show what scaled mode would give. Null without a count or a hard cap. */
  scaled: ScaledBudgetFigures | null;
  /** The monthly and daily budget enforced now. */
  enforced: { mode: "fixed" | "scaled"; monthlyMicros: number; dailyMicros: number; reason: string };
  status: BudgetStatus | null;
  audit: AiBudgetAuditEntry[];
  freeMemberMonthlyMicros: number;
  /**
   * Failed-request protection (migration 114): a declared provider incident, if one is in force, the free allowance, and
   * whether the last 15 minutes look like a provider incident (`suspected`, shown only: it changes nothing until an
   * administrator declares one; null when it couldn't be checked). Null if unreadable.
   */
  failures: { incidentUntil: string | null; freePerDay: number; suspected: boolean | null } | null;
  /** Recent lifts of one member's pause (migration 115), newest first, from the admin audit log. Null if unreadable. */
  pauseLifts: AiFailurePauseLift[] | null;
}

export async function loadAiBudgetOverview(session: SupabaseClient, now = new Date()): Promise<AiBudgetOverview> {
  const ceilings = deploymentCeilings();
  const fixed = aiBudgetConfig(now);
  const [settingsRes, auditRes, countsRes, statusRes, failuresRes, liftsRes] = await Promise.all([
    session.from("ai_budget_settings").select(AI_BUDGET_SETTINGS_COLUMNS).eq("id", true).maybeSingle(),
    session.from("ai_budget_settings_audit").select("id, changed_at, changed_by, action, old_values, new_values, reason").order("changed_at", { ascending: false }).limit(20),
    countMembersFromDatabase().then(
      (c) => ({ ok: true as const, c }),
      (err: unknown) => {
        logError("admin.ai_budget_count", err);
        return { ok: false as const };
      },
    ),
    globalBudgetStatus(now).then(
      (s) => s,
      (err: unknown) => {
        logError("admin.ai_budget_status", err);
        return null;
      },
    ),
    session.from("ai_budget_settings").select("failure_incident_until, free_failed_requests_per_day").eq("id", true).maybeSingle(),
    // Read with the administrator's own session (admin_audit_logs: administrators only).
    session.from("admin_audit_logs").select("id, created_at, actor_id, entity_id, details").eq("action", "ai_failure_pause.lift").order("created_at", { ascending: false }).limit(10),
  ]);
  // Server figures (service role), like the counts: the automatic check reads every member's recent failures, as totals.
  let suspected: boolean | null = null;
  try {
    const { data, error } = await getServiceSupabase().rpc("ai_failure_incident");
    if (error) logError("admin.ai_failure_incident", error);
    else suspected = data === "automatic";
  } catch (err) {
    logError("admin.ai_failure_incident", err);
  }
  let row: AiBudgetSettingsRow | null = null;
  let settingsError = Boolean(settingsRes.error);
  if (!settingsError && settingsRes.data) {
    try {
      row = settingsRowFrom(settingsRes.data as Record<string, unknown>);
    } catch (err) {
      logError("admin.ai_budget_settings", err);
      settingsError = true;
    }
  }
  const effective = effectiveBudgetSettings(row, ceilings);
  const counts = countsRes.ok ? countsRes.c : null;
  const scaled = counts && effective.hardCapMicros.value !== null ? scaledBudgetFigures(now, fixed, effective, counts, { stale: false, fromDatabase: row !== null }) : null;

  let enforced: AiBudgetOverview["enforced"];
  if (ceilings.hardCapMicros === null) {
    enforced = { mode: "fixed", monthlyMicros: fixed.globalMonthlyMicros, dailyMicros: fixed.globalDailyMicros, reason: effective.blockedNoCeiling ? "Scaled mode is asked for, but the deployment has no hard cap (AI_GLOBAL_HARD_CAP_USD), so the fixed budget applies." : "Fixed budget." };
  } else if (settingsError) {
    enforced = { mode: "fixed", monthlyMicros: fixed.globalMonthlyMicros, dailyMicros: fixed.globalDailyMicros, reason: "The settings could not be read, so every server uses the fixed budget." };
  } else if (effective.mode.value !== "scaled") {
    enforced = { mode: "fixed", monthlyMicros: fixed.globalMonthlyMicros, dailyMicros: fixed.globalDailyMicros, reason: "Fixed budget." };
  } else if (!scaled) {
    enforced = { mode: "fixed", monthlyMicros: fixed.globalMonthlyMicros, dailyMicros: fixed.globalDailyMicros, reason: "Scaled mode is on, but the member count could not be read, so the fixed budget applies until it can (or the last count this month, on servers that have one)." };
  } else {
    enforced = { mode: "scaled", monthlyMicros: scaled.monthlyMicros, dailyMicros: scaled.dailyMicros, reason: scaled.scaling.capped ? "Scaled budget, held at the hard cap C." : "Scaled budget." };
  }

  const audit: AiBudgetAuditEntry[] = ((auditRes.data ?? []) as Record<string, unknown>[]).map((a) => ({
    id: Number(a.id),
    changedAt: String(a.changed_at),
    changedBy: String(a.changed_by),
    action: a.action === "emergency_stop" || a.action === "failure_incident" ? a.action : "settings",
    oldValues: (a.old_values as Record<string, unknown> | null) ?? null,
    newValues: (a.new_values as Record<string, unknown>) ?? {},
    reason: String(a.reason ?? ""),
  }));

  let failures: AiBudgetOverview["failures"] = null;
  if (failuresRes.error) logError("admin.ai_failure_settings", failuresRes.error);
  else {
    const f = (failuresRes.data ?? {}) as Record<string, unknown>;
    const until = typeof f.failure_incident_until === "string" && Date.parse(f.failure_incident_until) > now.getTime() ? f.failure_incident_until : null;
    failures = { incidentUntil: until, freePerDay: Number(f.free_failed_requests_per_day ?? 10), suspected };
  }

  let pauseLifts: AiBudgetOverview["pauseLifts"] = null;
  if (liftsRes.error) logError("admin.ai_failure_pause_lifts", liftsRes.error);
  else
    pauseLifts = ((liftsRes.data ?? []) as Record<string, unknown>[]).map((l) => {
      const d = (l.details as Record<string, unknown> | null) ?? {};
      return { id: String(l.id), liftedAt: String(l.created_at), liftedBy: String(l.actor_id ?? "deleted administrator"), memberId: String(l.entity_id ?? ""), failuresSetAside: Number(d.failures_set_aside ?? 0), reason: String(d.reason ?? "") };
    });

  return { row, settingsError, ceilings, effective, fixed, counts, countError: !countsRes.ok, scaled, enforced, status: statusRes, audit, freeMemberMonthlyMicros: FREE_MEMBER_BUDGET_MICROS, failures, pauseLifts };
}
