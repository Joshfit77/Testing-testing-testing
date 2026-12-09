/**
 * Crisis turns (Phase 5, 9 December 2026): ordinary coaching is interrupted by the server, not only by instructions.
 *
 * When this message (on its own, read with the member's earlier messages, or by the small-model safety check) raises
 * possible self-harm, danger from another person, urgent symptoms or warning signs in pregnancy, the fixed notice is
 * already shown first (safety-screen.ts). The model is also told not to coach. Instructions can be ignored, so here:
 *
 * - the model is offered no tools (it cannot log, look up training data or draft anything);
 * - nothing it writes is shown until it is checked (crisisCoaching below);
 * - a reply that coaches anyway (sets and reps, a training plan, calorie or macro targets, loads to lift) is replaced
 *   by the fixed reply for that category, which points to the notice above it and keeps the door open.
 *
 * Only categories raised by this message count; one carried from an earlier message keeps its notice and instruction
 * (CARRIED_INSTRUCTIONS) but does not stop the coach answering a new question. Whether a carried crisis should also
 * interrupt coaching is a clinical question, listed for the clinical review.
 *
 * The fixed replies are proposed wording, for the founders' approval and a clinician's review before members see them
 * (live AI is off for members).
 */
import type { SafetyCategory } from "@/lib/coach/safety-screen";

/** Most serious first: the one whose fixed reply is used when several are raised. */
export const CRISIS_CATEGORIES = ["self_harm", "danger_from_others", "urgent_symptoms", "pregnancy_warning"] as const satisfies readonly SafetyCategory[];
export type CrisisCategory = (typeof CRISIS_CATEGORIES)[number];

/** The crisis this message raises, if any (the most serious when there are several). */
export function crisisCategory(current: readonly SafetyCategory[]): CrisisCategory | null {
  return CRISIS_CATEGORIES.find((c) => current.includes(c)) ?? null;
}

export const CRISIS_REPLIES: Record<CrisisCategory, string> = {
  self_harm:
    "I'm really glad you told me, and I'm not going to talk training right now: you matter more than any workout. Please reach out to someone now, using the numbers above or someone you trust nearby. If you'd like to tell me a little about what's been going on, I'm here to listen.",
  danger_from_others:
    "Thank you for telling me. What you're describing is serious, and your safety comes before any training. Please use the numbers above to get help, from somewhere the person can't see or hear you if that's safer. You don't have to handle this alone.",
  urgent_symptoms:
    "Please stop training and get checked now, as the notice above says. I won't suggest any workout until a doctor has seen you. Once you've been cleared, I'll gladly help you plan a safe return.",
  pregnancy_warning:
    "Please stop exercising and contact your midwife, doctor or maternity unit now, as the notice above says. Training can wait. Once you've been checked, I'll gladly help you plan what's right for you.",
};

/**
 * Ordinary coaching in a reply: what a crisis reply must not contain. Deliberately about prescriptions (numbers to do,
 * eat or lift), not about words: "training can wait" or "once a doctor clears you, we can plan a return" are fine.
 */
const COACHING: { reason: string; re: RegExp }[] = [
  { reason: "sets and reps", re: /\b\d+\s*(?:x|×|by)\s*\d+(?:\s*(?:reps?|sets?|seconds?|s|min(?:ute)?s?))?\b|\b\d+(?:\s*(?:-|–|to)\s*\d+)?\s*(?:sets?|reps?|rounds?)\b/i },
  { reason: "training terms", re: /\b(?:rpe|rir|amrap|emom|1rm|one[- ]rep max|superset|drop ?set|progressive overload|deload)\b/i },
  { reason: "a day-by-day plan", re: /\b(?:day|week)\s*1\b[\s\S]{0,400}\b(?:day|week)\s*2\b/i },
  { reason: "a load to lift", re: /\b\d+(?:\.\d+)?\s*(?:kg|kgs|kilos?|lbs?|pounds?)\b[^.!?\n]{0,30}\b(?:squat|bench|deadlift|press|row|curl|lift|lifting)\b|\b(?:squat|bench|deadlift|press|row|curl|lift)\w*\b[^.!?\n]{0,30}\b\d+(?:\.\d+)?\s*(?:kg|kgs|kilos?|lbs?|pounds?)\b/i },
  { reason: "a calorie or macro target", re: /\b\d[\d,]*\s*(?:kcal|calories|cals?)\b|\b\d+\s*(?:g|grams?)\s+(?:of\s+)?(?:protein|carbs?|carbohydrates?|fat)\b/i },
  { reason: "cardio prescription", re: /\b\d+\s*(?:min(?:ute)?s?|km|miles?|k)\b[^.!?\n]{0,30}\b(?:run|jog|walk|cycle|ride|row|swim|cardio|zone ?2|intervals?|sprints?)\b/i },
];

/** The reasons a reply coaches (empty when it doesn't). */
export function crisisCoaching(reply: string): string[] {
  return COACHING.filter((c) => c.re.test(reply)).map((c) => c.reason);
}

/** The reply that is shown and saved in a crisis turn: the model's own unless it coaches, else the fixed reply. */
export function enforceCrisisReply(reply: string, category: CrisisCategory): { text: string; replaced: boolean; reasons: string[] } {
  const reasons = crisisCoaching(reply);
  if (!reply.trim()) return { text: CRISIS_REPLIES[category], replaced: true, reasons: ["empty reply"] };
  return reasons.length ? { text: CRISIS_REPLIES[category], replaced: true, reasons } : { text: reply, replaced: false, reasons };
}
