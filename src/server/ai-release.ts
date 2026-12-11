import "server-only";
import { cache } from "react";
import { aiReleaseFrom, type AiRelease } from "@/lib/domain/membership";
import { isFlagEnabled } from "@/server/flags";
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
  return aiReleaseFrom({ killSwitch, liveOpen, biblicalFlag });
});

/** Which AI assistants this member can use (report 16, E-13a). Not knowing means not released. */
export async function memberAiRelease(userId: string): Promise<AiRelease> {
  return readRelease(userId);
}
