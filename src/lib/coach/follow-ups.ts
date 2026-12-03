/**
 * Suggested follow-up questions under the coach's latest reply (Phase 4, section 17). A fixed rule, not a model call:
 * free, instant and the same every time. Tapping one sends it as the member's next message.
 *
 * None are offered after a message the safety screen flagged (safety-screen.ts): a training nudge under an urgent
 * notice, or a numbers question after eating-disorder signals, would be the wrong prompt. None of the suggestions asks
 * for a new program, because drafting one uses an advanced request and should be the member's own choice.
 */
import { screenCoachMessage } from "./safety-screen";

export const MAX_FOLLOW_UPS = 3;

export interface FollowUpInput {
  /** The member's message the reply answers. */
  userMessage: string;
  /** What came with the reply: a drafted program, a suggested change to confirm, or nothing. */
  proposal: "plan" | "change" | null;
}

const SETS: { test: RegExp; suggestions: string[] }[] = [
  { test: /\b(protein|calorie|calories|macro|macros|food|eat|eating|meal|meals|diet|snack|hydrat\w*|water)\b/, suggestions: ["How has my eating been over the last two weeks?", "Ideas for a high-protein snack", "Am I drinking enough water?"] },
  { test: /\b(run|runs|running|5k|10k|pace|mile|miles|marathon|sprint\w*|jog\w*)\b/, suggestions: ["How should I build my weekly distance?", "Add one speed session to my week", "How did my last run go?"] },
  { test: /\b(sleep|slept|tired|fatigue\w*|sore|soreness|recover\w*|rest day|deload|lighter week)\b/, suggestions: ["Should I take a lighter week?", "How did I sleep this week?", "Review my training"] },
  { test: /\b(bench|squat|squats|deadlift\w*|press|row|pull-?ups?|lift|lifts|stall\w*|plateau\w*|1rm|pr)\b/, suggestions: ["How should I progress this lift next week?", "Show me an alternative exercise", "Review my training"] },
];
const PLAN = ["Make it one day fewer per week", "Make each session shorter", "Explain how the progression works"];
const CHANGE = ["Why this change?", "Is there anything else you'd adjust?"];
const DEFAULT = ["Review my training", "How has my eating been?", "What should I focus on this week?"];

export function followUpSuggestions(input: FollowUpInput): string[] {
  if (screenCoachMessage(input.userMessage).level !== "none") return [];
  const text = input.userMessage.toLowerCase();
  const pick = input.proposal === "plan" ? PLAN : input.proposal === "change" ? CHANGE : (SETS.find((s) => s.test.test(text))?.suggestions ?? DEFAULT);
  const asked = text.trim();
  return pick.filter((s) => s.toLowerCase() !== asked).slice(0, MAX_FOLLOW_UPS);
}
