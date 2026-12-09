import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_BUDGET_SETTINGS_COLUMNS, deploymentCeilings, effectiveBudgetSettings, settingsRowFrom, type AiBudgetSettingsRow, type DeploymentCeilings, type EffectiveBudgetSettings } from "@/lib/domain/ai-budget-settings";
import { FREE_MEMBER_BUDGET_MICROS } from "@/lib/biblical-ai/config";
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
  action: "settings" | "emergency_stop";
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown>;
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
}

export async function loadAiBudgetOverview(session: SupabaseClient, now = new Date()): Promise<AiBudgetOverview> {
  const ceilings = deploymentCeilings();
  const fixed = aiBudgetConfig(now);
  const [settingsRes, auditRes, countsRes, statusRes] = await Promise.all([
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
  ]);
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
    action: a.action === "emergency_stop" ? "emergency_stop" : "settings",
    oldValues: (a.old_values as Record<string, unknown> | null) ?? null,
    newValues: (a.new_values as Record<string, unknown>) ?? {},
    reason: String(a.reason ?? ""),
  }));

  return { row, settingsError, ceilings, effective, fixed, counts, countError: !countsRes.ok, scaled, enforced, status: statusRes, audit, freeMemberMonthlyMicros: FREE_MEMBER_BUDGET_MICROS };
}
