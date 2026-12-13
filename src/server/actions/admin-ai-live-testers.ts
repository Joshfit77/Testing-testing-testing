"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServiceSupabase } from "@/lib/supabase/server";
import { actionError, actionOk, type ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/server/auth";
import { isServiceRoleConfigured } from "@/server/env";
import { logError } from "@/server/log";
import { addAiLiveTester, removeAiLiveTester } from "@/server/services/ai-live-testers";
import { resolveAccount } from "@/server/services/sandbox-testers";

/**
 * Live AI tester list (admin Live AI page, migration 107). Only accounts on it get answers from the real, paid AI
 * provider until the founder turns on `ai_coach_public`. Every change is written to the admin audit log.
 */

const addSchema = z.object({
  account: z.string().trim().min(3).max(320),
  note: z.string().trim().min(1, "Say who this is and why (e.g. Founder, isolated test account).").max(200),
  expiresOn: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("")),
});

async function audit(actorId: string, action: string, userId: string, details: Record<string, unknown>) {
  const { error } = await getServiceSupabase().from("admin_audit_logs").insert({ actor_id: actorId, action, entity_type: "ai_live_tester", entity_id: userId, details });
  if (error) logError("admin.audit", error);
}

export async function addAiLiveTesterAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  if (!isServiceRoleConfigured()) return actionError("SUPABASE_SERVICE_ROLE_KEY is required.");
  const parsed = addSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the form.");
  const userId = await resolveAccount(parsed.data.account);
  if (!userId) return actionError("No account with that email or user id.");
  // End of the chosen day, UTC.
  const expiresAt = parsed.data.expiresOn ? new Date(`${parsed.data.expiresOn}T23:59:59Z`).toISOString() : null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) return actionError("The end date is in the past.");
  await addAiLiveTester({ userId, note: parsed.data.note, expiresAt, addedBy: user.id });
  await audit(user.id, "ai_live_tester.add", userId, { note: parsed.data.note, expires_at: expiresAt });
  revalidatePath("/admin/ai-live");
  return actionOk("Added. On its own the list opens nothing: live answers also need founder live testing approved for an administrator account (below).");
}

export async function removeAiLiveTesterAction(formData: FormData): Promise<void> {
  const { user } = await requireAdmin();
  const userId = z.string().uuid().safeParse(formData.get("userId"));
  if (!userId.success || !isServiceRoleConfigured()) return;
  await removeAiLiveTester(userId.data);
  await audit(user.id, "ai_live_tester.remove", userId.data, {});
  revalidatePath("/admin/ai-live");
}
