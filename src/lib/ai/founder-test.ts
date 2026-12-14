/**
 * Founder-only live AI testing (migration 134; docs/phase-5/FOUNDER-TEST-GUIDE.md).
 *
 * Pure rules, unit-tested; the server reads the inputs (src/server/services/founder-ai-test.ts) and the database holds
 * the money (founder_ai_test_*). The pathway ships inert:
 *   - the deployment's own ceiling, FOUNDER_AI_TEST_MAX_USD, is $0 unless set to a plain amount from 0 to 25;
 *   - nothing is approved until an administrator with two-step sign-in approves a total and a daily cap;
 *   - only an administrator (two-step sign-in) on the live AI tester list, and never a demo account, is eligible, and the
 *     database decides that from the caller's own sign-in, never from anything the browser sends.
 * While the live gate applies (a real provider, or AI_LIVE_GATE=enforce) and live AI isn't open to members, a request to
 * the provider must hold a founder reservation; anything else gets the usual "not open" answer. In the demo (the private
 * preview), the founder's own account gets live answers only when every condition holds; otherwise the script answers.
 * Only the AI Coach (chat and program drafts) and Biblical AI questions use it: every other AI feature stays closed
 * outside the demo and simulated in it.
 */

import type { AiAssistant } from "@/lib/ai/live-gate";
import { coachModelIds, DEFAULT_COACH_MODELS } from "@/lib/coach/routing";

/** The deployment's ceiling on founder testing, in US dollars (server environment). Unset means $0: off. */
export const FOUNDER_TEST_MAX_ENV = "FOUNDER_AI_TEST_MAX_USD";
/** Highest ceiling a deployment may set, in US dollars. */
export const FOUNDER_TEST_MAX_USD = 25;
/** In the preview, "1" keeps every answer simulated whatever else is set. */
export const PREVIEW_SIMULATED_ONLY_ENV = "PREVIEW_AI_SIMULATED_ONLY";

type Env = Record<string, string | undefined>;

/**
 * The deployment's ceiling in micro-USD: a plain decimal from 0 to 25 with at most two decimal places ("10", "2.50").
 * Anything else (missing, negative, a sign, an exponent, words, more than 25) is 0, which keeps the pathway off.
 */
export function founderCeilingMicros(env: Env = process.env): number {
  const raw = (env[FOUNDER_TEST_MAX_ENV] ?? "").trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(raw)) return 0;
  const [whole, frac = ""] = raw.split(".");
  const micros = Number(whole) * 1_000_000 + Number(frac.padEnd(2, "0")) * 10_000;
  return micros <= FOUNDER_TEST_MAX_USD * 1_000_000 ? micros : 0;
}

/** Is the preview told to keep every answer simulated? */
export function previewSimulatedOnly(env: Env = process.env): boolean {
  return (env[PREVIEW_SIMULATED_ONLY_ENV] ?? "").trim() === "1";
}

/**
 * What one founder test request holds while it runs, in micro-USD: the same figures the database uses
 * (founder_ai_test_hold). Each is at or above the measured worst case of its route (tests/unit/founder-ai-test.test.ts).
 */
export function founderHoldMicros(kind: string, tier: "fast" | "smart"): number {
  if (kind === "plan") return 300_000;
  return tier === "fast" ? 30_000 : 650_000;
}

/**
 * Are the coach's models (which Biblical AI uses too) the standard ones the holds above are priced for? A deployment that
 * names another model (COACH_MODEL_FAST, COACH_MODEL_SMART) could spend more on one request than its hold, so founder
 * testing stays off there until the holds are re-priced for it.
 */
export function founderModelsPriced(env: Env = process.env): boolean {
  const m = coachModelIds(env);
  return m.fast === DEFAULT_COACH_MODELS.fast && m.smart === DEFAULT_COACH_MODELS.smart;
}

export const FOUNDER_MODELS_SIMULATED = "Founder live testing runs only on the app's standard AI models, which its spending holds are priced for; replies are simulated.";
export const FOUNDER_MODELS_CLOSED = "Founder live testing runs only on the app's standard AI models, which its spending holds are priced for, so live answers are off.";

/** A founder route on a deployment whose models the holds aren't priced for: simulated in the demo, refused outside it. */
export function founderModelsGate(decision: FounderDecision, i: { demo: boolean; modelsPriced: boolean }): FounderDecision {
  if (decision.kind !== "founder" || i.modelsPriced) return decision;
  return i.demo ? { kind: "simulated", notice: FOUNDER_MODELS_SIMULATED } : { kind: "refused", notice: FOUNDER_MODELS_CLOSED };
}

/** The assistants and request kinds founder testing covers. */
export type FounderAssistant = Extract<AiAssistant, "coach" | "biblical">;

export function founderSupports(assistant: AiAssistant | null | undefined, kind: string): assistant is FounderAssistant {
  return (assistant === "coach" && (kind === "chat" || kind === "plan")) || (assistant === "biblical" && kind === "bible_study");
}

/** The database's answer for the signed-in caller (founder_ai_test_status), or null when it couldn't be read. */
export interface FounderStatus {
  eligible: boolean;
  /** signed_out | not_admin | not_tester | demo_account (not eligible), or not_approved | ready. */
  reason: string;
  totalCapMicros: number | null;
  dailyCapMicros: number | null;
  totalMicros: number | null;
  dayMicros: number | null;
}

export interface FounderDecisionInputs {
  demo: boolean;
  /** Would this request reach the real provider (or is AI_LIVE_GATE=enforce)? Outside the demo only. */
  gateApplies: boolean;
  /** ai_coach_public: live AI open to every entitled member. */
  publicOn: boolean;
  /** Does founder testing cover this assistant and kind? */
  supported: boolean;
  /** founderCeilingMicros. */
  ceilingMicros: number;
  /** In the demo: the preview's switch, key and account are set (previewLiveAccount), or null. */
  previewAccount: string | null;
  previewSimulatedOnly: boolean;
  userId: string;
  /** Read only when the decision depends on it (founderStatusNeeded); null when unread or unreadable. */
  status: FounderStatus | null;
}

export type FounderDecision =
  /** Founder testing has nothing to do with this request: every other rule decides, as before. */
  | { kind: "none" }
  /** The founder pathway: the request holds a founder reservation and goes to the provider. */
  | { kind: "founder" }
  /** In the demo: answered by the script. `notice` is for the founder's own account only. */
  | { kind: "simulated"; notice: string | null }
  /** Outside the demo: not open. `notice` is for an eligible founder only; everyone else gets the usual text. */
  | { kind: "refused"; notice: string | null };

export const FOUNDER_NOT_APPROVED_SIMULATED = "Founder live testing isn't approved yet; replies are simulated.";
export const FOUNDER_NOT_APPROVED_CLOSED = "Founder live testing isn't approved yet, so live answers are off.";
export const FOUNDER_NEEDS_MFA = "Founder live testing needs your administrator two-step sign-in (Admin › Two-step sign-in); replies are simulated until then.";

/** US dollars, two decimal places ("$2.00"). */
export function usd(micros: number): string {
  return `$${(Math.max(0, micros) / 1_000_000).toFixed(2)}`;
}

/** Said when a founder reservation was refused because a cap is reached (the founder's own account only). */
export function founderCapNotice(i: { cap: "total" | "daily" | "count"; capMicros: number | null; demo: boolean }): string {
  const amount = i.capMicros === null ? "" : ` ${usd(i.capMicros)}`;
  const lead =
    i.cap === "total" ? `Founder live testing has reached its approved${amount}` : i.cap === "daily" ? `Founder live testing has reached today's approved${amount}` : "Founder live testing has reached today's request limit";
  if (i.demo) return `${lead}; replies are simulated now.`;
  return `${lead}; live answers are off until ${i.cap === "total" ? "a new approval" : "midnight UTC"}.`;
}

/** Does the decision need the database's answer for this caller? (Members outside the pathway are never asked.) */
export function founderStatusNeeded(i: Omit<FounderDecisionInputs, "status">): boolean {
  if (!i.supported || i.ceilingMicros <= 0) return false;
  if (i.demo) return i.previewAccount !== null && !i.previewSimulatedOnly && i.userId.toLowerCase() === i.previewAccount;
  return i.gateApplies && !i.publicOn;
}

export function founderDecision(i: FounderDecisionInputs): FounderDecision {
  if (!i.demo) {
    if (!i.gateApplies || i.publicOn) return { kind: "none" };
    if (!i.supported || i.ceilingMicros <= 0 || !i.status?.eligible) return { kind: "refused", notice: null };
    if (i.status.reason !== "ready") return { kind: "refused", notice: FOUNDER_NOT_APPROVED_CLOSED };
    return { kind: "founder" };
  }
  const founderAccount = i.previewAccount !== null && i.userId.toLowerCase() === i.previewAccount;
  if (!i.supported || !founderAccount || i.previewSimulatedOnly) return { kind: "simulated", notice: null };
  if (i.ceilingMicros <= 0) return { kind: "simulated", notice: FOUNDER_NOT_APPROVED_SIMULATED };
  if (!i.status) return { kind: "simulated", notice: null };
  if (!i.status.eligible) return { kind: "simulated", notice: i.status.reason === "not_admin" ? FOUNDER_NEEDS_MFA : null };
  if (i.status.reason !== "ready") return { kind: "simulated", notice: FOUNDER_NOT_APPROVED_SIMULATED };
  return { kind: "founder" };
}

/** The cost readout carried with every founder answer (live or simulated), in micro-USD. */
export interface FounderTestReadout {
  source: "live" | "simulated" | "stand_in";
  /** What this answer cost (0 when simulated). */
  answerMicros: number;
  totalMicros: number | null;
  totalCapMicros: number | null;
  dayMicros: number | null;
  dayCapMicros: number | null;
  /** Said above the answer when founder testing couldn't answer live (a cap, no approval). */
  notice?: string | null;
}
