/**
 * The "possible crisis" tier: a conservative screen that adds a short help line with crisis resources and never blocks
 * anything (no coaching is withheld, no study is set aside, no tools are taken away).
 *
 * Why it exists: the fixed keyword rules are not a reliable safety system on their own. On a fresh development set they
 * catch about six in ten acute messages, and the small-model safety check (src/lib/safety/model-check.ts) is the layer
 * meant to catch most of the rest. When that check is not there for a message (it failed, it ran out of time, it is
 * switched off, or the turn stopped before it ran: a limit, consent, the AI switched off), nothing else stood in for it.
 * Both assistants now show this help line then, when the message matches the screen below and no fixed guidance is
 * already shown.
 *
 * WHAT THE SCREEN IS TODAY (a placeholder, to be extended): the two assistants' existing crisis rules read together, so
 * a message that one assistant's rules recognise and the other's miss still gets the help line from either assistant.
 * The coach's urgent crisis categories (self-harm, danger from others, urgent symptoms, a pregnancy warning) and the
 * Biblical AI's crisis rules (crisisKind). It adds no new wording of its own yet, so it reaches no message that neither
 * rule set reaches. A broader screen (first-person risk words, with training idioms, Bible-character questions and past
 * recovery left out) is planned; it must be measured on a set written by someone other than its author before it is
 * relied on, and it belongs here, behind possibleCrisis, so every caller gets it at once.
 *
 * Proposed wording; numbers and wording need review by a qualified professional before release.
 */
import { crisisKind } from "@/lib/biblical-ai/answer";
import { screenCoachMessage, type SafetyCategory } from "@/lib/coach/safety-screen";

/** Shown when the screen matches and nothing else is shown: short, calm, and never in place of an answer. */
export const POSSIBLE_CRISIS_HELP_LINE =
  "If you're going through something hard or might not be safe, you don't have to face it alone. In the US, call or text 988; in the UK and Ireland, call Samaritans on 116 123; in Australia, call Lifeline on 13 11 14. If you or someone else is in danger or it's a medical emergency, call 911 (US), 999 (UK), 000 (Australia), 112 (EU) or your local emergency number.";

/** The coach's categories that call for crisis resources (its urgent notices other than an injury to have checked). */
const COACH_CRISIS: readonly SafetyCategory[] = ["self_harm", "danger_from_others", "urgent_symptoms", "pregnancy_warning"];

function matches(text: string): boolean {
  if (crisisKind(text) !== null) return true;
  const screen = screenCoachMessage(text);
  return screen.categories.some((c) => COACH_CRISIS.includes(c));
}

/** Whether any of the member's texts (a message, shared text, their last turns) may show a crisis. */
export function possibleCrisis(texts: readonly (string | null | undefined)[]): boolean {
  return texts.some((t) => typeof t === "string" && t.trim() !== "" && matches(t));
}

/** The help line for the member's texts, or null when the screen does not match. */
export function possibleCrisisHelpLine(texts: readonly (string | null | undefined)[]): string | null {
  return possibleCrisis(texts) ? POSSIBLE_CRISIS_HELP_LINE : null;
}
