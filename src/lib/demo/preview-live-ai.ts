import { demoModeOn } from "@/lib/demo/mode";

/**
 * Live AI in the private preview, for the founder's own account only (docs/phase-5/FOUNDER-TEST-GUIDE.md).
 *
 * The preview (docs/PREVIEW.md) runs the app as the demo: every AI reply comes from a script and says so. When the
 * founder adds an AI provider key as a GitHub Codespaces secret named PREVIEW_ANTHROPIC_API_KEY, the preview's start-up
 * (scripts/preview/lib.sh, preview_live_ai) puts the preview's sample member, the account the founder is signed in as,
 * on the test database's live AI tester list and starts the app with:
 *   PREVIEW_LIVE_AI=founder          the switch (only this exact word turns it on);
 *   PREVIEW_LIVE_AI_USER_ID=<uuid>   the one account that may get live answers;
 * and, whether or not a key was added, the preview's small spending limits (PREVIEW_AI_BUDGET_USD below).
 * The key itself is never written to a file in the codespace: the app inherits it from the codespace's environment,
 * reads it on the server only (src/server/env.ts), and never sends it to the browser. The app is built without it.
 *
 * Rules (pure, unit-tested; the server reads the inputs in src/server/services/ai-live-testers.ts, answerSourceFor):
 *   - only in the demo, which is itself refused on a production or live-payments deployment (src/lib/demo/mode.ts);
 *   - the switch, a key and a well-formed account id are all needed: anything missing means simulated, never an error;
 *   - a request is answered live only for that one account, and only while it is on the live AI tester list; not
 *     knowing whether it is (the list couldn't be read) means simulated;
 *   - every other account in the preview keeps the script's replies, labelled as simulated.
 * Every other limit still applies to a live request: plan, consent, allowances, rate limits and the money budgets.
 */

/** The GitHub Codespaces secret the founder adds (Settings › Codespaces on github.com). */
export const PREVIEW_KEY_SECRET = "PREVIEW_ANTHROPIC_API_KEY";
/** The value of PREVIEW_LIVE_AI that switches live AI on for the founder's account. */
export const PREVIEW_LIVE_AI_SWITCH = "founder";

/**
 * The preview's own money limits, in US dollars, written into the app's settings by scripts/preview/lib.sh
 * (write_app_env) and checked against it by tests/unit/preview-live-ai.test.ts. They apply in the preview only and are
 * far below production's: the whole preview may spend at most `daily` in one UTC day and `monthly` in a calendar month,
 * the founder's account at most `member` a month, and at most `concurrent` AI requests run at once.
 */
export const PREVIEW_AI_BUDGET_USD = { daily: 3, monthly: 10, member: 10, concurrent: 2 } as const;

const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Env = Record<string, string | undefined>;

/** The key as the founder pasted it (surrounding spaces and line breaks removed), or "" when none was added. */
function keyIn(env: Env): string {
  return (env[PREVIEW_KEY_SECRET] ?? "").trim();
}

/** Is live AI switched on in this preview (for the founder's account only)? */
export function previewLiveAiOn(env: Env = process.env): boolean {
  // PREVIEW_AI_SIMULATED_ONLY=1 (the owner's demo codespace) keeps every reply simulated whatever else is set.
  return demoModeOn(env) && env.PREVIEW_AI_SIMULATED_ONLY !== "1" && env.PREVIEW_LIVE_AI === PREVIEW_LIVE_AI_SWITCH && keyIn(env) !== "" && ACCOUNT_ID.test(env.PREVIEW_LIVE_AI_USER_ID ?? "");
}

/** The preview's provider key: only while live AI is switched on, otherwise "". Server only. */
export function previewLiveAiKey(env: Env = process.env): string {
  return previewLiveAiOn(env) ? keyIn(env) : "";
}

/** The one account that may get live answers in this preview, or null while live AI is off. */
export function previewLiveAccount(env: Env = process.env): string | null {
  return previewLiveAiOn(env) ? (env.PREVIEW_LIVE_AI_USER_ID ?? "").toLowerCase() : null;
}

/**
 * Does this request get a live answer in the preview? Only the founder's account, only while it is on the live AI
 * tester list (`tester` is null when the list couldn't be read, which means no).
 */
export function previewAnswersLive(i: { account: string | null; userId: string; tester: boolean | null }): boolean {
  return i.account !== null && i.userId.toLowerCase() === i.account && i.tester === true;
}
