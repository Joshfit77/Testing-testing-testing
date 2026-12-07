/**
 * Suggested follow-up questions under the coach's latest reply (Phase 4, section 17). A fixed rule, not a model call:
 * free, instant and the same every time. Tapping one sends it as the member's next message.
 *
 * None are offered after a message the safety screen flagged (safety-screen.ts): a training nudge under an urgent
 * notice, or a numbers question after eating-disorder signals, would be the wrong prompt. Nor under a reply that
 * carries the server's urgent notice, which the small-model safety check can add when the rules found nothing. Nor
 * when the server treats the turn as careful because of the member's two previous messages (F-3, screenConversation):
 * something this message raises when read with them, or an urgent or hold-draft topic carried from them. The coach's
 * reply still deals with it, even when its notice isn't shown again. None of the suggestions asks for a new program,
 * because drafting one uses an advanced request and should be the member's own choice.
 */
import { SAFETY_NOTICES, screenCoachMessage, screenConversation } from "./safety-screen";

export const MAX_FOLLOW_UPS = 3;

export interface FollowUpInput {
  /** The member's message the reply answers. */
  userMessage: string;
  /** What came with the reply: a drafted program, a suggested change to confirm, or nothing. */
  proposal: "plan" | "change" | null;
  /** The reply itself, when known: a reply carrying the server's urgent safety notice gets no follow-ups either. */
  reply?: string | null;
  /** The member's earlier messages in this conversation before `userMessage`, oldest first: the last two are read, as the server reads them. */
  earlierMessages?: readonly string[];
}

const NOTICE_LEADS = Object.values(SAFETY_NOTICES).map((n) => n!.slice(0, n!.indexOf("**", 2) + 2));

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
  if (input.reply && NOTICE_LEADS.some((lead) => input.reply!.trimStart().startsWith(lead))) return [];
  // F-3: the server's own decision (screenConversation's `careful`), so the two agree: a topic this message raises read
  // with the two previous messages (a pregnancy, then bleeding), or an urgent or hold-draft topic carried from them.
  // Careful-only topics carried from them (an allergy, say) don't stop suggestions.
  const earlier = [...(input.earlierMessages ?? [])].reverse().map((content) => ({ role: "user", content }));
  if (screenConversation(input.userMessage, earlier).careful) return [];
  const text = input.userMessage.toLowerCase();
  const pick = input.proposal === "plan" ? PLAN : input.proposal === "change" ? CHANGE : (SETS.find((s) => s.test.test(text))?.suggestions ?? DEFAULT);
  const asked = text.trim();
  return pick.filter((s) => s.toLowerCase() !== asked).slice(0, MAX_FOLLOW_UPS);
}
