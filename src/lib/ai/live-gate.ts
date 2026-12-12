/**
 * Who may get answers from the real, paid AI provider (Phase 4, founder-only live testing).
 *
 * Pure rules, unit-tested; the server reads the inputs (src/server/services/ai-live-testers.ts):
 *   - The gate applies only when a request would reach the real provider: not in the demo (answers are simulated,
 *     in-process) and not when the provider address is a local test stand-in. AI_LIVE_GATE=enforce applies it anyway
 *     (stricter only), so tests can exercise it without a paid call.
 *   - While it applies, live AI is open to every entitled member only when the `ai_coach_public` flag is on. That flag
 *     is strict: missing or unreadable means closed.
 *   - Otherwise only accounts on the live AI tester list get through. Not knowing whether someone is on it means no.
 * Every other limit (plan, consent, monthly allowance, money budgets, rate limits) still applies after this check.
 */

export const REAL_PROVIDER_URL = "https://api.anthropic.com";

/** The member-facing AI assistants, each with its own unavailable state (src/server/ai-release.ts, memberAiAvailability). */
export type AiAssistant = "coach" | "biblical" | "bible_helper";

const ASSISTANT_NAMES: Record<AiAssistant, string> = {
  coach: "The AI Coach",
  biblical: "Biblical AI",
  bible_helper: "The Bible study helper",
};

/**
 * The one message an AI screen shows, for every plan, while its assistant is unavailable to members (the AI kill switch
 * off, live AI not open to this member, no AI provider configured, or, for Biblical AI, its flag off). The same sentence
 * for each assistant, with no offer of Pro: upgrading would not open it.
 */
export function aiNotOpenText(assistant: AiAssistant): string {
  return `${ASSISTANT_NAMES[assistant]} isn't open to members yet. Everything else in the app works normally.`;
}

export const LIVE_AI_NOT_OPEN = aiNotOpenText("coach");

export interface LiveGateInputs {
  /** The demo answers from a script; nothing reaches a provider. */
  demo: boolean;
  /** The provider address the server would call (a local stand-in in tests, otherwise the real API). */
  providerUrl: string;
  /** AI_LIVE_GATE from the environment. */
  enforce?: string | undefined;
}

/** Would a request reach the real, paid provider? */
export function usesRealProvider(i: Pick<LiveGateInputs, "demo" | "providerUrl">): boolean {
  return !i.demo && i.providerUrl === REAL_PROVIDER_URL;
}

export type AnswerSource = "live" | "simulated" | "stand_in";

/** What answers this server's AI requests: the real provider, the demo's script, or a local test stand-in. */
export function answerSource(i: Pick<LiveGateInputs, "demo" | "providerUrl">): AnswerSource {
  if (i.demo) return "simulated";
  return usesRealProvider(i) ? "live" : "stand_in";
}

/** Does the founder-only rule apply to this server's AI requests? */
export function liveGateApplies(i: LiveGateInputs): boolean {
  return usesRealProvider(i) || i.enforce === "enforce";
}

/** The decision, given what the server read. `tester` is null when the list couldn't be read. */
export function liveAiDecision(i: LiveGateInputs & { publicOn: boolean; tester: boolean | null }): "open" | "tester" | "not_live" | "closed" {
  if (!liveGateApplies(i)) return "not_live";
  if (i.publicOn) return "open";
  return i.tester === true ? "tester" : "closed";
}
