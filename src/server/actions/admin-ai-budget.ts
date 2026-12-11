"use server";

import { revalidatePath } from "next/cache";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { deploymentCeilings, parseBudgetSettingsInput, parseEmergencyStopInput, parseFailureIncidentInput, parseFailurePauseLiftInput } from "@/lib/domain/ai-budget-settings";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import { requireAdmin } from "@/server/auth";
import { isServiceRoleConfigured } from "@/server/env";
import { logError } from "@/server/log";
import { resetAiBudgetSettingsCache } from "@/server/services/ai-budget";

/**
 * The admin AI budget page's two changes (migration 112). Both are checked here (admin with a second factor, every
 * value against the bounds and the deployment's ceilings, a reason and a ticked confirmation), then made through a
 * database function with the administrator's own session, which checks is_admin() again, applies the change under a
 * row lock and writes the audit record in the same transaction.
 */

const NO_ACCOUNT = "No account with that email address or user id. Nothing was changed.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refusal(message: string): string {
  if (message.includes("ai_budget_settings_stale")) return "The settings were changed by someone else since this page was loaded. Reload the page, check them, and try again.";
  if (message.includes("ai_budget_not_admin")) return "Only an administrator signed in with their authenticator can change this.";
  if (message.includes("ai_budget_reason_required")) return "Say why (5 to 500 characters).";
  if (message.includes("ai_budget_invalid_incident")) return "Enter a whole number of hours from 1 to 72, or 0 to end the incident.";
  if (message.includes("ai_budget_unknown_member")) return NO_ACCOUNT;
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

/**
 * Lift one member's pause after repeated failed requests (migration 115, founder decision of 11 December 2026: provider
 * outages must not unfairly lock members out). The member's failures of the system's kind recorded so far stop counting
 * toward the slow-down, so they can use AI again at once; failures after the lift count as usual, the hourly bound
 * included. Nothing is charged or given back, and the app's spend is unchanged. Checked here (admin with a second
 * factor, the account, a reason and a ticked confirmation) and again in admin_lift_ai_failure_pause, which writes the
 * admin audit log entry in the same transaction. Never done automatically.
 */
export async function liftAiFailurePauseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = parseFailurePauseLiftInput(Object.fromEntries(formData));
  if (!parsed.ok) return actionError("Please fix the highlighted fields. Nothing was changed.", parsed.errors);
  // A user id is passed straight on (admin_lift_ai_failure_pause refuses an unknown one). An email address is looked up
  // in the database (admin_find_member_by_email, migration 115, server only), so every account can be found however
  // many there are; the auth admin API's paged list stops after a fixed number of pages.
  let userId: string | null = parsed.value.account;
  if (!UUID.test(userId)) {
    if (!isServiceRoleConfigured()) return actionError("SUPABASE_SERVICE_ROLE_KEY is required to find the account by email. Enter the member's user id instead.");
    const found = await getServiceSupabase().rpc("admin_find_member_by_email", { p_email: parsed.value.account });
    if (found.error) {
      logError("admin.ai_failure_pause_lookup", found.error);
      return actionError("The account could not be looked up. Nothing was changed.");
    }
    userId = typeof found.data === "string" && UUID.test(found.data) ? found.data : null;
  }
  if (!userId) return actionError(NO_ACCOUNT, { account: "No account with that email address or user id." });
  // The lift itself is made with the administrator's own session: the database checks is_admin() again.
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("admin_lift_ai_failure_pause", { p_user: userId, p_reason: parsed.value.reason });
  if (error) {
    logError("admin.ai_failure_pause_lift", error);
    return actionError(refusal(error.message ?? ""));
  }
  revalidatePath("/admin/ai-budget");
  const n = Number(data ?? 0);
  return actionOk(
    n > 0
      ? `Lifted. ${n} earlier failed request${n === 1 ? "" : "s"} no longer count toward this member's pause, so they can use AI again now. New failures count as usual. The change is in the admin audit log.`
      : "No failed requests were counting toward a pause for this member, so nothing needed lifting. The check is in the admin audit log.",
  );
}
