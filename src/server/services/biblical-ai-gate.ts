import "server-only";
import { getServiceSupabase } from "@/lib/supabase/server";
import { isFlagEnabled } from "@/server/flags";
import { logError } from "@/server/log";

/*
 * The first two gates every Biblical AI question and study passes (preflight in src/server/services/biblical-ai.ts),
 * moved here unchanged from the older Bible study helper's service when that helper was retired (DECISIONS.md, E-13b).
 */

export type BiblicalAiBlock = { ok: false; code: "unavailable" | "consent_required" | "error"; error: string };

export const BIBLICAL_AI_DISABLED = "Biblical AI is temporarily unavailable. The Bible is free to read and search.";
export const BIBLICAL_AI_CONSENT_REQUIRED = "Allow AI data sharing first: choose Allow on the Biblical AI screen. You can turn it off any time in Profile & Settings → Privacy & data.";

/**
 * Whether anything may be sent to the AI provider for this member, checked before any quota is reserved: the AI kill
 * switch (the `ai_coach` flag turns every AI feature off) and the member's own AI data-sharing consent, the same two
 * conditions as the coach (assertAiAllowed and coachTurn in ai-coach.ts). Null when it may. Consent that can't be read
 * is not consent.
 */
export async function bibleAiBlocked(userId: string): Promise<BiblicalAiBlock | null> {
  if (!(await isFlagEnabled("ai_coach"))) return { ok: false, code: "unavailable", error: BIBLICAL_AI_DISABLED };
  const { data: consent, error } = await getServiceSupabase().from("profiles").select("ai_data_consent_at").eq("id", userId).maybeSingle();
  if (error) {
    // Not knowing must never read as "allowed".
    logError("bible_ai.consent", error);
    return { ok: false, code: "error", error: "Couldn't ask right now. Please try again." };
  }
  if (!consent?.ai_data_consent_at) return { ok: false, code: "consent_required", error: BIBLICAL_AI_CONSENT_REQUIRED };
  return null;
}
