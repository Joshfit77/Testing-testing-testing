"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/server/auth";
import { logError } from "@/server/log";

/**
 * Founder live AI testing controls on the admin Live AI page (migration 134). Both act with the administrator's own
 * sign-in: the database itself checks it is an administrator with two-step sign-in, checks the bounds, and writes the
 * audit row. Nothing here uses the service key, so these controls can never do more than the signed-in administrator.
 */

const money = z
  .string()
  .trim()
  .regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter an amount in dollars, like 2 or 2.50.");

const approveSchema = z.object({
  totalUsd: money,
  dailyUsd: money,
  expiresOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose an end date."),
  statement: z.string().trim().min(20, "Write the approval in a sentence that quotes both amounts.").max(500),
});

const BOUNDS = "Allowed: up to $25.00 in all and $10.00 a day, at least $0.65 each, the daily cap no more than the total, ending within 90 days.";

function refusal(message: string | undefined): string {
  const m = message ?? "";
  if (m.includes("founder_test_admin_only")) return "Only an administrator signed in with two-step verification can change founder testing.";
  if (m.includes("founder_test_statement")) return "The approval sentence must quote both amounts exactly as dollars (for example $2.00 and $1.00).";
  if (m.includes("founder_test_amount")) return "Enter each amount in whole cents (for example 2.50).";
  if (m.includes("founder_test_reason")) return "Say why you are stopping it (5 to 500 characters).";
  if (/check constraint|violates/i.test(m)) return `Those amounts or that date are outside the limits. ${BOUNDS}`;
  return "That couldn't be saved. Please try again.";
}

export async function approveFounderAiTestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = approveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the form.");
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_approve_founder_ai_test", {
    p_total_usd: Number(parsed.data.totalUsd),
    p_daily_usd: Number(parsed.data.dailyUsd),
    p_expires_on: parsed.data.expiresOn,
    p_statement: parsed.data.statement,
  });
  if (error) {
    logError("admin.founder_ai_test.approve", error);
    return actionError(refusal(error.message));
  }
  revalidatePath("/admin/ai-live");
  return actionOk("Approved. Founder live testing can spend up to these caps, and only while the deployment's own ceiling is above $0.");
}

export async function stopFounderAiTestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) return actionError("Say why you are stopping it (5 to 500 characters).");
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_revoke_founder_ai_test", { p_reason: reason.slice(0, 500) });
  if (error) {
    logError("admin.founder_ai_test.stop", error);
    return actionError(refusal(error.message));
  }
  revalidatePath("/admin/ai-live");
  return actionOk("Stopped. No founder test request can start until a new approval.");
}
