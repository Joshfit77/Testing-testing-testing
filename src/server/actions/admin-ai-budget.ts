"use server";

import { revalidatePath } from "next/cache";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { deploymentCeilings, parseBudgetSettingsInput, parseEmergencyStopInput, parseFailureIncidentInput } from "@/lib/domain/ai-budget-settings";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdmin } from "@/server/auth";
import { logError } from "@/server/log";
import { resetAiBudgetSettingsCache } from "@/server/services/ai-budget";

/**
 * The admin AI budget page's two changes (migration 112). Both are checked here (admin with a second factor, every
 * value against the bounds and the deployment's ceilings, a reason and a ticked confirmation), then made through a
 * database function with the administrator's own session, which checks is_admin() again, applies the change under a
 * row lock and writes the audit record in the same transaction.
 */

function refusal(message: string): string {
  if (message.includes("ai_budget_settings_stale")) return "The settings were changed by someone else since this page was loaded. Reload the page, check them, and try again.";
  if (message.includes("ai_budget_not_admin")) return "Only an administrator signed in with their authenticator can change this.";
  if (message.includes("ai_budget_reason_required")) return "Say why (5 to 500 characters).";
  if (message.includes("ai_budget_invalid_incident")) return "Enter a whole number of hours from 1 to 72, or 0 to end the incident.";
  if (message.includes("check constraint")) return "A value is outside the allowed range.";
  return "The change could not be saved. Nothing was changed.";
}

export async function saveAiBudgetSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = parseBudgetSettingsInput(Object.fromEntries(formData), deploymentCeilings());
  if (!parsed.ok) return actionError("Please fix the highlighted fields. Nothing was changed.", parsed.errors);
  const v = parsed.value;
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_set_ai_budget_settings", {
    p_mode: v.mode,
    p_hard_cap_usd: v.hardCapUsd,
    p_utilisation: v.utilisation,
    p_granted_cap: v.grantedCap,
    p_free_cap: v.freeCap,
    p_reason: v.reason,
    p_expected_version: v.expectedVersion,
  });
  if (error) {
    if (!error.message?.includes("ai_budget_settings_stale")) logError("admin.ai_budget_settings_save", error);
    return actionError(refusal(error.message ?? ""));
  }
  resetAiBudgetSettingsCache();
  revalidatePath("/admin/ai-budget");
  return actionOk("Saved. This server uses the new settings now; every other server within 15 seconds. The change is in the audit log.");
}

export async function setAiEmergencyStopAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = parseEmergencyStopInput(Object.fromEntries(formData));
  if (!parsed.ok) return actionError("Please fix the highlighted fields. Nothing was changed.", parsed.errors);
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_set_ai_emergency_stop", { p_stop: parsed.value.stop, p_reason: parsed.value.reason });
  if (error) {
    logError("admin.ai_emergency_stop", error);
    return actionError(refusal(error.message ?? ""));
  }
  resetAiBudgetSettingsCache();
  revalidatePath("/admin/ai-budget");
  return actionOk(
    parsed.value.stop
      ? "AI is stopped for everyone. New AI requests are refused from now on; requests already running finish within about three minutes."
      : "AI is running again, within every usual limit.",
  );
}

/**
 * Declare a provider incident (migration 114): for the hours given, no failed AI request is charged to a member, and
 * none counts toward the 10 free failures a day, the 20-photos limit or the daily slow-down (declaring one also lifts a
 * daily pause already in force). The per-minute limit and the hourly slow-down still count them. 0 ends it. Checked here
 * and again in admin_set_ai_failure_incident, which writes the audit record in the same transaction.
 */
export async function setAiFailureIncidentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = parseFailureIncidentInput(Object.fromEntries(formData));
  if (!parsed.ok) return actionError("Please fix the highlighted fields. Nothing was changed.", parsed.errors);
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_set_ai_failure_incident", { p_hours: parsed.value.hours, p_reason: parsed.value.reason });
  if (error) {
    logError("admin.ai_failure_incident", error);
    return actionError(refusal(error.message ?? ""));
  }
  revalidatePath("/admin/ai-budget");
  return actionOk(
    parsed.value.hours === 0
      ? "The incident is over. Failed requests count as usual again (system failures never count)."
      : `Incident declared for ${parsed.value.hours} hour${parsed.value.hours === 1 ? "" : "s"}. No failed AI request counts against any member until it ends. The change is in the audit log.`,
  );
}
