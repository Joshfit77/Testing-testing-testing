import "server-only";
import { cache } from "react";
import { aiAvailabilityFrom, aiReleaseFrom, type AiAvailability, type AiRelease } from "@/lib/domain/membership";
import { demoModeOn } from "@/lib/demo/mode";
import { isAiConfigured } from "@/server/env";
import { isFlagEnabled } from "@/server/flags";
import { getServerSupabase } from "@/lib/supabase/server";
import { founderRoute } from "@/server/services/founder-ai-test";
import { liveAiAllowed } from "@/server/services/ai-live-testers";
import { biblicalAiFlagOn } from "@/server/services/biblical-ai";

/**
 * Read once per request: the (app) layout and the page it wraps both ask, and on a server that uses the real provider
 * the live-AI rule may look the member up on the tester list.
 */
const readRelease = cache(async (userId: string): Promise<AiRelease> => {
  const [killSwitch, liveOpen, biblicalFlag] = await Promise.all([
    isFlagEnabled("ai_coach").catch(() => false),
    liveAiAllowed(userId).catch(() => false),
    biblicalAiFlagOn().catch(() => false),
  ]);
  // Founder live testing (migration 134), read from the member's own sign-in and only when nothing else opens AI.
  const founderTest = killSwitch && !liveOpen ? await founderOpen(userId) : false;
  return aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag, founderTest });
});

async function founderOpen(userId: string): Promise<boolean> {
  try {
    const route = await founderRoute({ session: await getServerSupabase(), userId, assistant: "coach", kind: "chat" });
    return route.kind === "founder";
  } catch {
    return false;
  }
}

/** Which AI assistants this member can use (report 16, E-13a). Not knowing means not released. */
export async function memberAiRelease(userId: string): Promise<AiRelease> {
  return readRelease(userId);
}

/**
 * Which AI assistants this member can use on the AI screens themselves (/coach, /faith/biblical-ai, /faith/ask): the
 * release above, the server's AI provider, and for the older Bible study helper not the demo. The one rule every AI
 * screen uses to decide between its assistant and the shared unavailable state (no Pro offer while unavailable).
 */
export async function memberAiAvailability(userId: string): Promise<AiAvailability> {
  return aiAvailabilityFrom({ release: await readRelease(userId), configured: isAiConfigured(), demo: demoModeOn() });
}
