import "server-only";
import { notFound } from "next/navigation";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { isAiConfigured } from "@/server/env";
import { memberAiRelease } from "@/server/ai-release";
import { biblicalAiFlagOn, biblicalAiRemaining } from "@/server/services/biblical-ai";

/**
 * What a Biblical AI page needs: the member, their plan and limits, and whether questions can be asked now. When the
 * `biblical_ai` flag is off every Biblical AI page is "not found", so nothing of it shows until the owner turns it on.
 */
export async function loadBiblicalAiAccess() {
  const { user, profile } = await requireOnboardedUser();
  if (!(await biblicalAiFlagOn())) notFound();
  const plan = await getUserPlan(user.id);
  // Released to this member: the AI kill switch and the founder-only live-AI rule (the tester list, or live AI opened to
  // members), the same switches every question's request passes (assertAiAllowed). Before, the kill switch alone was
  // read, so with `biblical_ai` on for testers any member got a question box whose every question was refused.
  const [remaining, release] = await Promise.all([biblicalAiRemaining(user.id, plan), memberAiRelease(user.id)]);
  return {
    user,
    profile,
    plan,
    limits: remaining.limits,
    remainingToday: Math.min(remaining.today, remaining.month),
    /** The month's questions are used (the footer then says when they come back, not "the next 24 hours"). */
    monthUsedUp: remaining.month <= 0,
    renewsOn: remaining.renewsOn,
    /**
     * The AI kill switch is on, live AI is open to this member, and the server can call the provider (reading and word
     * studies work regardless). When it is not, the screens say Biblical AI is unavailable and keep the rest.
     */
    canAsk: release.coach && isAiConfigured(),
    consented: Boolean(profile.ai_data_consent_at),
  };
}
