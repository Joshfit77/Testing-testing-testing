import "server-only";
import { notFound } from "next/navigation";
import { getUserPlan, requireOnboardedUser } from "@/server/auth";
import { memberAiAvailability, memberAiRelease } from "@/server/ai-release";
import { biblicalAiFlagOn, biblicalAiRemaining } from "@/server/services/biblical-ai";

/**
 * Whether the Biblical AI pages exist for this member: the `biblical_ai` flag is on, or Biblical AI is released to this
 * account (the founder during an approved live test, migration 134). Whether a question can be asked is a separate
 * matter (canAsk below): with the pages open but live AI closed, the pages show their unavailable state.
 */
export async function biblicalAiPagesOpen(userId: string): Promise<boolean> {
  return (await biblicalAiFlagOn()) || (await memberAiRelease(userId)).biblical;
}

/**
 * What a Biblical AI page needs: the member, their plan and limits, and whether questions can be asked now. When the
 * `biblical_ai` flag is off every Biblical AI page is "not found", so nothing of it shows until the owner turns it on,
 * except to the founder during an approved live test (migration 134).
 */
export async function loadBiblicalAiAccess() {
  const { user, profile } = await requireOnboardedUser();
  if (!(await biblicalAiPagesOpen(user.id))) notFound();
  const plan = await getUserPlan(user.id);
  // Released to this member: the AI kill switch and the founder-only live-AI rule (the tester list, or live AI opened to
  // members), the same switches every question's request passes (assertAiAllowed). Before, the kill switch alone was
  // read, so with `biblical_ai` on for testers any member got a question box whose every question was refused.
  // The one shared rule (memberAiAvailability) also used by the coach screens.
  const [remaining, availability] = await Promise.all([biblicalAiRemaining(user.id, plan), memberAiAvailability(user.id)]);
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
     * studies work regardless). When it is not, every Biblical AI screen shows the shared unavailable state (AiUnavailable)
     * for every plan, with no offer of Pro, and keeps the rest.
     */
    canAsk: availability.biblical,
    consented: Boolean(profile.ai_data_consent_at),
  };
}
