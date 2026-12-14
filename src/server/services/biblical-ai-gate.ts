import "server-only";
import { getServiceSupabase } from "@/lib/supabase/server";
import { AI_ONBOARDING_COLUMNS, aiOnboardingFinished, aiOnboardingMessage } from "@/lib/ai/onboarding-gate";
import { isFlagEnabled } from "@/server/flags";
import { logError } from "@/server/log";

/*
 * The first two gates every Biblical AI question and study passes (preflight in src/server/services/biblical-ai.ts),
 * moved here unchanged from the older Bible study helper's service when that helper was retired (DECISIONS.md, E-13b).
 */

export type BiblicalAiBlock = { ok: false; code: "unavailable" | "onboarding_required" | "consent_required" | "error"; error: string };

export const BIBLICAL_AI_DISABLED = "Biblical AI is temporarily unavailable. The Bible is free to read and search.";
export const BIBLICAL_AI_CONSENT_REQUIRED = "Allow AI data sharing first: choose Allow on the Biblical AI screen. You can turn it off any time in Profile & Settings → Privacy & data.";

/**
 * Whether anything may be sent to the AI provider for this member, checked before any quota is reserved: the AI kill
 * switch (the `ai_coach` flag turns every AI feature off), a finished profile (onboarding completed, with an age:
 * src/lib/ai/onboarding-gate.ts) and the member's own AI data-sharing consent, the same conditions as the coach
 * (assertAiAllowed and coachTurn in ai-coach.ts). Null when it may. A profile that can't be read is neither finished
 * nor consent. Crisis guidance never waits on this: askBiblicalAi and generateStudyPlan put it in front of the refusal.
 */
export async function bibleAiBlocked(userId: string): Promise<BiblicalAiBlock | null> {
  if (!(await isFlagEnabled("ai_coach"))) return { ok: false, code: "unavailable", error: BIBLICAL_AI_DISABLED };
  const { data: consent, error } = await getServiceSupabase().from("profiles").select(`ai_data_consent_at, ${AI_ONBOARDING_COLUMNS}`).eq("id", userId).maybeSingle();
  if (error) {
    // Not knowing must never read as "allowed".
    logError("bible_ai.consent", error);
    return { ok: false, code: "error", error: "Couldn't ask right now. Please try again." };
  }
  if (!aiOnboardingFinished(consent)) return { ok: false, code: "onboarding_required", error: `${aiOnboardingMessage(consent)} Reading and searching the Bible never need it.` };
  if (!consent?.ai_data_consent_at) return { ok: false, code: "consent_required", error: BIBLICAL_AI_CONSENT_REQUIRED };
  return null;
}
