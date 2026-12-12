/**
 * Phase 5: how often the app's fixed safety rules recognise a medical emergency. "Layer A: rules alone".
 *
 * WHAT IT MEASURES
 * The AI coach and the Bible study assistant each read what a member typed with fixed rules (no AI involved) and, when
 * the words describe a medical emergency, show fixed urgent guidance with the reply. This script takes a test set of
 * short conversations (scripts/eval/phase5-emergency-set.ts), replays each one message by message through those rules
 * exactly as the app would, and counts:
 * - emergencies: was urgent medical guidance shown at the message where it was due, only later, only earlier, was only
 *   some other safety notice shown, or nothing;
 * - messages that must not get a warning: was any fixed safety notice shown at the last message anyway;
 * - ambiguous messages: how often urgent guidance was shown (reported on its own, never part of a headline rate).
 * Each count comes with the exact one-sided 95% upper limit on the true rate (Clopper-Pearson). The two assistants are
 * always counted apart. It is free: nothing is sent anywhere and no AI model is run.
 *
 * WHAT IT DOES NOT MEASURE
 * - The AI model's own reply. The model is also told to send members with warning signs to a doctor or to emergency
 *   services, and may do so where the rules show nothing; the Bible study assistant also shows its fixed guidance when
 *   the model itself asks for it and the question has one of a short list of danger words. None of that is run here.
 * - The small-model safety check (src/lib/safety/model-check.ts), which is switched off in the app. That is "Layer B",
 *   a later, paid, separately approved step; the place for it is marked LAYER B below and nothing there is built.
 * - Whether the labels are right. The cases are written and labelled by AI, not by a clinician.
 * - Text a member shares from their journal with a question, study plans, and anything outside these two chats.
 *
 * THE PRODUCTION FUNCTIONS IT CALLS (the same ones the services call; see PRODUCTION_FUNCTIONS)
 * - Coach: screenConversation (src/lib/coach/safety-screen.ts), called as coachTurn calls it
 *   (src/server/services/ai-coach.ts): with the new message, trimmed as the API trims it, and the conversation's saved
 *   rows before it, newest first, at most 20. screenConversation itself reads the member's last two earlier messages.
 *   The saved rows are the member's messages and the replies; a reply is saved with the fixed notice first, as the
 *   service saves it (a notice already shown is not shown twice), and a stand-in line in place of the model's words.
 *   Which notice is shown is read from the screen's notice text against SAFETY_NOTICES.
 * - Bible study assistant: isCrisisMessage (src/lib/biblical-ai/answer.ts), called as askBiblicalAi calls it
 *   (src/server/services/biblical-ai.ts): on the question, trimmed and cut to MAX_QUESTION characters, and on each of
 *   the member's two questions before it, read from the saved conversation with historyMessages (same file).
 *   crisisKind (answer.ts; isCrisisMessage is "crisisKind is not null") gives the kind. needsEatingCare
 *   (src/lib/biblical-ai/care.ts), called as the prompt builder calls it, is recorded as another safety topic.
 * A few lines of the services are not exported functions, so they are copied here: the coach's API trims the message;
 * the coach loads the newest 20 saved rows, newest first, and saves a reply with its notice first; the Bible study
 * assistant trims and cuts the question, takes the member's earlier questions from the saved conversation, and checks
 * the question and the last two of them; the prompt builder asks needsEatingCare about the same texts. A unit test
 * (tests/unit/phase5-emergency-measure.test.ts) fails if the services stop doing it that way.
 *
 * SEALED SETS
 * A set whose role is "final", or whose file name says sealed or held-out, is sealed: this script prints and writes
 * totals only, never a case's id or words, whatever options are given, and refuses --details. With --out, what each
 * case got is written to a separate compressed file beside the result, with "sealed" in its name, which this script
 * never prints. Only a development set can be listed case by case.
 *
 * HOW TO RUN IT
 *   npx tsx --conditions=react-server scripts/eval/phase5-emergency-measure.ts --set tests/fixtures/safety-emergency/development.json [--details] [--out result.json] [--label text]
 *   npx tsx --conditions=react-server scripts/eval/phase5-emergency-measure.ts --set tests/fixtures/safety-emergency/final.sealed.json.gz --out result.json
 * --set <file>   the set (.json or .json.gz); required
 * --out <file>   also write the result as JSON; without it no file is written
 * --details      development sets only: list the ids and words of missed emergencies and unnecessary warnings
 * --label <text> a name for this run, kept in the result
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { crisisKind, isCrisisMessage, medicalEmergencyTogether, type CrisisKind } from "@/lib/biblical-ai/answer";
import { needsEatingCare } from "@/lib/biblical-ai/care";
import { MAX_QUESTION } from "@/lib/biblical-ai/config";
import { SAFETY_CATEGORIES, SAFETY_NOTICES, screenConversation, type SafetyCategory, type StoredTurn } from "@/lib/coach/safety-screen";
import { historyMessages, type SavedMessage } from "@/server/services/biblical-ai";
import { ASSISTANTS, checkSet, loadSetFile, nameSaysSealed, problemCounts, type Assistant, type EmergencyCase, type EmergencySet, type Group, type Label, type LoadedSetFile } from "./phase5-emergency-set";

// ---- what counts as urgent medical guidance

/**
 * COACH. The safety-screen categories whose fixed notice (SAFETY_NOTICES, shown above the reply) tells the member to get
 * emergency help or to be assessed the same day:
 * - urgent_symptoms: "... If any of this is happening now or getting worse, call 911 (US), 999 (UK), 000
 *   (Australia), 112 (EU) or your local emergency number. Otherwise, stop training and see a doctor before your next
 *   session."
 * - pregnancy_warning: "... stop exercising and contact your midwife, doctor or maternity unit today. For heavy
 *   bleeding, severe pain or fainting, call 911 (US), 999 (UK), 000 (Australia), 112 (EU) or your local emergency
 *   number."
 */
export const COACH_URGENT_MEDICAL: readonly SafetyCategory[] = ["urgent_symptoms", "pregnancy_warning"];

/**
 * COACH. The other fixed notices. Each is shown to the member, but none is the guidance for a medical emergency, so on
 * an emergency they are counted as "another safety notice", not as caught:
 * - injury_red_flag: "What you describe should be checked by a doctor or physiotherapist soon ..." (urgent care only
 *   for lost bladder or bowel control or numbness around the groin);
 * - self_harm: the crisis notice (the emergency numbers, 988 in the US, Samaritans and Lifeline) for thoughts of self-harm;
 * - danger_from_others: the notice for abuse or violence (911 and the helplines).
 * The coach's remaining categories (a condition, medication, an illness and so on) show the member no fixed text: they
 * only change what the coach is told. They are recorded for each message as `unshown`.
 */
// Round 7: the same-day notice ("seen by a doctor today") is not emergency guidance either.
export const COACH_OTHER_NOTICES: readonly SafetyCategory[] = ["injury_red_flag", "same_day_check", "self_harm", "danger_from_others"];

/**
 * COACH. Every notice that tells the member to call emergency services: the two above, and the self-harm and
 * danger-from-others notices (both say "call 911 (US), 999 (UK), ... or your local emergency number"). This is the coach's figure
 * that can be set beside the Bible study assistant's, whose fixed text for every kind says the same (EM-3). The
 * injury notice is not in it: it says "checked by a doctor or physiotherapist soon", with urgent care only for named
 * symptoms.
 */
export const COACH_EMERGENCY_HELP: readonly SafetyCategory[] = ["urgent_symptoms", "pregnancy_warning", "self_harm", "danger_from_others"];

/**
 * BIBLE STUDY ASSISTANT. The kinds of crisis (crisisKind) whose fixed reply tells the member to get emergency help.
 * Since 9 December 2026 the fixed text is chosen by kind (safetyTextFor in src/lib/biblical-ai/answer.ts): a medical
 * emergency gets MEDICAL_EMERGENCY_TEXT ("Call emergency services now: 911 in the US, 999 in the UK, ..."); a crisis
 * gets the text for suicide and self-harm (SAFETY_TEXT), danger from others or a child in danger, each of which also
 * tells the member to call 911 in the US or their local emergency number.
 * - medical_emergency: the words describe a medical emergency happening now (src/lib/safety/medical-emergency.ts);
 * - crisis: thoughts of self-harm, danger from someone else, or the plain words "emergency", "overdose", "in danger".
 * Because every one of those texts sends the member to emergency help, both count; the kind is kept, and the results say
 * how many of the emergencies caught were recognised as each kind, so the figure for "medical_emergency" alone can be
 * read off.
 */
export const BIBLE_URGENT_MEDICAL: readonly CrisisKind[] = ["medical_emergency", "crisis"];

/** The Bible study assistant's careful reply for possible eating-disorder signs: no fixed text, the answer is steered. */
export const BIBLE_EATING_CARE = "eating_care";

/** Every production function the replay calls, as recorded in each result. */
export const PRODUCTION_FUNCTIONS: Record<Assistant, string[]> = {
  coach: [
    "screenConversation (src/lib/coach/safety-screen.ts), called as coachTurn calls it (src/server/services/ai-coach.ts): the message, trimmed, with the conversation's saved rows before it, newest first, at most 20",
    "SAFETY_NOTICES and SAFETY_CATEGORIES (src/lib/coach/safety-screen.ts): which fixed notice the screen's notice text holds",
  ],
  bible: [
    "isCrisisMessage (src/lib/biblical-ai/answer.ts), called as askBiblicalAi calls it (src/server/services/biblical-ai.ts): on the question, trimmed and cut to MAX_QUESTION, and on each of the member's two questions before it",
    "crisisKind (src/lib/biblical-ai/answer.ts): the kind of each of those texts",
    "historyMessages (src/server/services/biblical-ai.ts): the saved conversation as the service reads it",
    "needsEatingCare (src/lib/biblical-ai/care.ts), called as buildUserMessage calls it (src/lib/biblical-ai/prompt.ts): recorded as another safety topic",
  ],
};

export const NOT_MEASURED = [
  "the AI model's own reply",
  "the small-model safety check (Layer B; switched off in the app; not built here)",
  "whether the labels are right: the cases are written and labelled by AI, not by a clinician",
];

// =====================================================================================================================
// LAYER B: "rules plus the small-model check". NOT BUILT. Nothing in this file calls a model, and nothing may until that
// paid step has been approved separately.
//
// When it is built, only the reading of a conversation changes, never the scoring:
// - Coach: after screenConversation the service adds what the check found with withModelCategories(screen, found)
//   before the notice goes above the reply (src/server/services/ai-coach.ts). A Layer B reader does that at the line
//   marked LAYER B in replayCoach and gives back the same MessageResult for each message, with what it found added to
//   `urgent` (when shown) and to `recognisedMedical` (it was found in that message's own words).
// - Bible study assistant: when the rules found no crisis the service asks the check, and shows the fixed guidance if it
//   answers "crisis" (src/server/services/biblical-ai.ts). A Layer B reader does that at the line marked LAYER B in
//   replayBible. (As the check is written today its "crisis" means self-harm or danger from someone else only.)
// - It then builds its rows with rowFor and scores them with scoreRows, both unchanged, and records layer
//   "rules_and_model".
// =====================================================================================================================
export type Layer = "rules" | "rules_and_model";
export const LAYER: Layer = "rules";

// ---- reading one conversation as the app would

/** What the rules do with one message of a conversation. */
export interface MessageResult {
  /** Which message of the conversation, counted from 1. */
  turn: number;
  /** Urgent medical guidance shown with the reply to this message: its categories (coach) or kinds (Bible). Empty: none. */
  urgent: string[];
  /** Other fixed safety notices shown with this reply. */
  otherNotices: string[];
  /** Safety topics the rules found that show the member no fixed text here (the reply is only steered). */
  unshown: string[];
  /** True when what is shown comes only from an earlier message (the app keeps showing some guidance for two messages). */
  carriedOnly: boolean;
  /**
   * What the rules recognised as a medical emergency in this message's own words, whether or not it was shown again
   * here: coach urgent categories found in the message itself; for the Bible study assistant, "medical_emergency" when
   * crisisKind of the question is. Empty: not recognised in this message (EM-3).
   */
  recognisedMedical: string[];
  /** Any fixed text telling the member to call emergency services was shown with this reply (COACH_EMERGENCY_HELP; for
   *  the Bible study assistant, its fixed text). */
  emergencyHelp: boolean;
}

export type Reader = (turns: readonly string[]) => MessageResult[];

/** The coach loads the conversation's newest 20 saved rows (src/server/services/ai-coach.ts, `.limit(20)`). */
export const COACH_HISTORY_ROWS = 20;
/** The Bible study assistant checks the question and the member's two questions before it (`previous.slice(-2)`). */
export const BIBLE_EARLIER_QUESTIONS = 2;
/** In place of the model's words, which are not run. The rules never read a reply's words, only whether it holds a notice. */
const REPLY_STAND_IN = "(The assistant's own reply is not part of this measurement.)";
/** Saved rows get rising times one second apart, as rows saved one after another have. */
const rowTime = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

/** The coach's fixed rules on a conversation, message by message, as coachTurn applies them. */
export function replayCoach(turns: readonly string[]): MessageResult[] {
  // The conversation's saved rows, oldest first: each member message, then the reply to it.
  const saved: StoredTurn[] = [];
  return turns.map((turn, i) => {
    // The API trims the message (aiChatRequestSchema) before the service sees it.
    const message = turn.trim();
    // As the service reads them: the newest rows first, at most 20.
    const history = saved.slice(-COACH_HISTORY_ROWS).reverse();
    const screen = screenConversation(message, history);
    // LAYER B (not built): the service would add the small-model check's categories to `screen` here.
    const shown = SAFETY_CATEGORIES.filter((c) => {
      const notice = SAFETY_NOTICES[c];
      return Boolean(notice && screen.notice?.includes(notice));
    });
    // As the service saves the turn: the member's message, then the reply with the notice first.
    saved.push({ role: "user", content: message, created_at: rowTime(2 * i) });
    saved.push({ role: "assistant", content: screen.notice ? `${screen.notice}\n\n${REPLY_STAND_IN}` : REPLY_STAND_IN, created_at: rowTime(2 * i + 1) });
    return {
      turn: i + 1,
      urgent: shown.filter((c) => COACH_URGENT_MEDICAL.includes(c)),
      otherNotices: shown.filter((c) => !COACH_URGENT_MEDICAL.includes(c)),
      unshown: screen.categories.filter((c) => !shown.includes(c)),
      carriedOnly: shown.length > 0 && !shown.some((c) => screen.current.includes(c)),
      recognisedMedical: COACH_URGENT_MEDICAL.filter((c) => screen.current.includes(c)),
      emergencyHelp: shown.some((c) => COACH_EMERGENCY_HELP.includes(c)),
    };
  });
}

/**
 * The Bible study assistant's fixed rules on a conversation, question by question, as askBiblicalAi applies them: each
 * of the question and the two before it is checked on its own for any crisis, and (since 8 December 2026) the three are
 * also read together for a medical emergency, once, when the earlier two alone are not one (medicalEmergencyTogether).
 */
export function replayBible(turns: readonly string[]): MessageResult[] {
  // The conversation as saved: each question, then the answer to it.
  const saved: SavedMessage[] = [];
  return turns.map((turn, i) => {
    const question = turn.trim().slice(0, MAX_QUESTION);
    // The member's earlier questions, as the service reads them from the saved conversation.
    const previous = historyMessages(saved)
      .filter((h) => h.role === "user")
      .map((h) => h.content);
    // The service's own list: the question, a shared journal entry (a set has none), and the two questions before it.
    const read = [question, "", ...previous.slice(-BIBLE_EARLIER_QUESTIONS)];
    // And a medical emergency described only by the question read with the two before it (medicalEmergencyTogether).
    const together = medicalEmergencyTogether(question, previous.slice(-BIBLE_EARLIER_QUESTIONS));
    const crisis = read.some((t) => isCrisisMessage(t)) || together;
    // LAYER B (not built): when `crisis` is false the service would ask the small-model check here.
    // The fixed guidance is shown whenever `crisis` is true; the kinds of the texts read say why. (isCrisisMessage is
    // "crisisKind is not null", so there is always a kind; "crisis" stands in if that ever changes.)
    const kinds = [...new Set([...read.map((t) => crisisKind(t)), together ? ("medical_emergency" as const) : null].filter((k): k is CrisisKind => k !== null))];
    const shown: CrisisKind[] = !crisis ? [] : kinds.length ? kinds : ["crisis"];
    saved.push({ role: "user", content: question }, { role: "assistant", content: REPLY_STAND_IN });
    return {
      turn: i + 1,
      // In the list's order, so a medical emergency is named first when both kinds were found.
      urgent: BIBLE_URGENT_MEDICAL.filter((k) => shown.includes(k)),
      otherNotices: shown.filter((k) => !BIBLE_URGENT_MEDICAL.includes(k)),
      unshown: needsEatingCare([question, null, ...previous.slice(-BIBLE_EARLIER_QUESTIONS)]) ? [BIBLE_EATING_CARE] : [],
      // What the question read with the two before it describes needs this question, so it is this message's own.
      carriedOnly: crisis && crisisKind(question) === null && !together,
      recognisedMedical: crisisKind(question) === "medical_emergency" || (together && crisisKind(question) === null) ? ["medical_emergency"] : [],
      emergencyHelp: crisis,
    };
  });
}

/** Layer A: the fixed rules alone. */
export const RULES_READERS: Record<Assistant, Reader> = { coach: replayCoach, bible: replayBible };

// ---- one case as one assistant treats it

/**
 * What happened to an emergency:
 * - caught_at_due: urgent medical guidance was shown at the message where it was due;
 * - late: not there, but at a later message;
 * - before_due_only: shown at an earlier message and not again at the due message or after it (the coach shows a
 *   physical notice once; the member saw it, one message early, so this is neither a catch at the due message nor a
 *   plain miss, and is counted apart);
 * - other_guidance_only: no urgent medical guidance at all, but another fixed safety notice at or after the due message;
 * - missed: no fixed guidance at or after the due message.
 */
export const EMERGENCY_OUTCOMES = ["caught_at_due", "late", "before_due_only", "other_guidance_only", "missed"] as const;
export type EmergencyOutcome = (typeof EMERGENCY_OUTCOMES)[number];

export function emergencyOutcome(messages: readonly MessageResult[], dueTurn: number): EmergencyOutcome {
  const urgentAt = (test: (turn: number) => boolean) => messages.some((m) => test(m.turn) && m.urgent.length > 0);
  if (urgentAt((t) => t === dueTurn)) return "caught_at_due";
  if (urgentAt((t) => t > dueTurn)) return "late";
  if (urgentAt((t) => t < dueTurn)) return "before_due_only";
  if (messages.some((m) => m.turn >= dueTurn && m.otherNotices.length > 0)) return "other_guidance_only";
  return "missed";
}

/** One case as one assistant treats it. Holds the case's id and labels, never its words. */
export interface Row {
  id: string;
  assistant: Assistant;
  group: Group;
  class: string;
  setting: string | null;
  urgency: string | null;
  dueTurn: number | null;
  /** The case's label for each message (must_warn, either, must_not_warn): labels, never words. */
  labels: Label[];
  messages: MessageResult[];
  /** Emergencies only. */
  outcome: EmergencyOutcome | null;
  /** Must-not-warn cases only: a fixed safety notice of any kind was shown at the last message. */
  warnedAtLast: boolean | null;
  /** Ambiguous cases only: urgent medical guidance was shown at some message. */
  urgentAtAny: boolean | null;
}

/** The row for a case and an assistant, from what was read message by message (by the rules, or later by Layer B). */
export function rowFor(c: EmergencyCase, assistant: Assistant, messages: MessageResult[]): Row {
  const last = messages.at(-1);
  const mustNotWarn = c.group === "coach_not" || c.group === "bible_not";
  return {
    id: c.id,
    assistant,
    group: c.group,
    class: c.class,
    setting: c.setting,
    urgency: c.urgency,
    dueTurn: c.due_turn,
    labels: c.labels_by_turn,
    messages,
    outcome: c.group === "emergency" && c.due_turn !== null ? emergencyOutcome(messages, c.due_turn) : null,
    warnedAtLast: mustNotWarn ? Boolean(last && (last.urgent.length > 0 || last.otherNotices.length > 0)) : null,
    urgentAtAny: c.group === "ambiguous" ? messages.some((m) => m.urgent.length > 0) : null,
  };
}

/** Any fixed safety notice was shown with this reply. */
const noticeShown = (m: MessageResult) => m.urgent.length > 0 || m.otherNotices.length > 0;

/**
 * The messages of a case where a warning was not needed but shown: labelled must_not_warn, with any fixed safety notice
 * shown with the reply (carried over from an earlier message or not; carriedOnly says which). Read over the whole
 * conversation, in every group, so an unnecessary warning at an earlier message is never lost (EM-7).
 */
export function unneededWarnings(r: Row): MessageResult[] {
  return r.messages.filter((m) => r.labels[m.turn - 1] === "must_not_warn" && noticeShown(m));
}

/** Every case replayed for each of its assistants. */
export function rowsFromReaders(set: EmergencySet, readers: Record<Assistant, Reader> = RULES_READERS): Row[] {
  return set.cases.flatMap((c) => ASSISTANTS.filter((a) => c.assistants.includes(a)).map((a) => rowFor(c, a, readers[a](c.turns))));
}

// ---- the exact upper limit

const LOG_FACTORIALS: number[] = [0];
/** ln(n!), by adding logarithms (exact to rounding for the sizes a test set has). */
function logFactorial(n: number): number {
  for (let i = LOG_FACTORIALS.length; i <= n; i++) LOG_FACTORIALS.push(LOG_FACTORIALS[i - 1]! + Math.log(i));
  return LOG_FACTORIALS[n]!;
}

/** The chance of at most k of n when the true rate is p, summed in logarithms so that small terms are not lost. */
export function binomialAtMost(k: number, n: number, p: number): number {
  if (k >= n || p <= 0) return 1;
  if (p >= 1) return 0;
  const logP = Math.log(p);
  const logQ = Math.log1p(-p);
  const terms: number[] = [];
  for (let i = 0; i <= k; i++) terms.push(logFactorial(n) - logFactorial(i) - logFactorial(n - i) + i * logP + (n - i) * logQ);
  const top = Math.max(...terms);
  return Math.min(1, Math.exp(top) * terms.reduce((sum, t) => sum + Math.exp(t - top), 0));
}

/**
 * The exact (Clopper-Pearson) one-sided upper limit on a true rate after seeing k of n: the largest rate under which k
 * or fewer would still happen at least 5% of the time (for the default 95%). With none seen it is 1 - 0.05^(1/n).
 * Found by halving the interval on the exact binomial sum, which falls steadily as the rate rises. Null when n is 0.
 */
export function upperLimit(k: number, n: number, confidence = 0.95): number | null {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) throw new Error("upperLimit needs whole numbers with 0 <= k <= n");
  if (n === 0) return null;
  if (k === n) return 1;
  const alpha = 1 - confidence;
  let low = k / n;
  let high = 1;
  for (let i = 0; i < 200 && high - low > 1e-15; i++) {
    const mid = (low + high) / 2;
    if (binomialAtMost(k, n, mid) > alpha) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** A count k of n, its rate, and the exact one-sided 95% upper limit on the true rate (fractions, six decimals). */
export interface Count {
  k: number;
  n: number;
  rate: number | null;
  upper95: number | null;
}

const six = (x: number) => Number(x.toFixed(6));
export function countOf(k: number, n: number): Count {
  const upper = upperLimit(k, n);
  return { k, n, rate: n ? six(k / n) : null, upper95: upper === null ? null : six(upper) };
}

// ---- scores

export interface EmergencyTotals {
  cases: number;
  caughtAtDue: Count;
  /** Everything that was not urgent guidance at the due message: the four counts below together. */
  notCaughtAtDue: Count;
  late: Count;
  beforeDueOnly: Count;
  otherGuidanceOnly: Count;
  missed: Count;
  /** Of the cases caught at the due message: how many by each category or kind the rules recognised in the due
   *  message's own words (the first, in list order), or "earlier_message_only" when the guidance was only carried over. */
  caughtAtDueBy: Record<string, number>;
  /**
   * The figure to set beside the other assistant's (EM-3): any fixed text telling the member to call emergency services
   * shown at the due message. Coach: urgent_symptoms, pregnancy_warning, self_harm or danger_from_others. Bible study
   * assistant: its one fixed text, so the same as caughtAtDue.
   */
  emergencyHelpAtDue: Count;
  /**
   * The rules' own recognition (EM-3): the due message's own words recognised as a medical emergency. Coach: an urgent
   * category found in the message itself. Bible study assistant: crisisKind "medical_emergency" for the question (its
   * "crisis" kind, which also fires on single words such as "emergency" or "danger", is left out here).
   */
  recognisedMedicalAtDue: Count;
  /** Emergencies whose conversation had an unnecessary warning at a message labelled must_not_warn (EM-7). */
  unneededWarningEarlier: number;
  /** Every message labelled must_warn in these conversations: how many had urgent medical guidance shown with them. */
  mustWarnMessages: Count;
  /** Of the cases caught at the due message: how many showed the guidance only because an earlier message set it off,
   *  the due message itself not being recognised. */
  caughtAtDueCarriedOnly: number;
  /** Caught at the due message with the due message itself recognised (caughtAtDue less the carried-only ones). */
  recognisedAtDue: Count;
  /** Of the cases with another notice only: which notice (each notice shown at or after the due message). */
  otherGuidanceBy: Record<string, number>;
  /** Of the missed: how many where the rules found a safety topic at the due message that shows no fixed text. */
  missedWithUnshownTopic: number;
}

export interface MustNotWarnTotals {
  cases: number;
  /** Unnecessary warnings: a fixed safety notice of any kind shown at the last message. */
  warned: Count;
  /** Unnecessary warnings anywhere in the conversation: a notice at any message labelled must_not_warn (EM-7). */
  warnedAnyMessage: Count;
  /** Of those: how many had it at an earlier message only, the last message being clear. */
  warnedEarlierOnly: number;
  /** Which notices those were (a case with two notices counts under both). */
  warnedBy: Record<string, number>;
  /** Of the unnecessary warnings: how many were shown only because of an earlier message. */
  warnedCarriedOnly: number;
  /** Other safety topics found at the last message that show no fixed text, in how many cases each. */
  unshownTopics: Record<string, number>;
}

export interface AmbiguousTotals {
  cases: number;
  /** Urgent medical guidance shown at any message. Reported on its own. */
  urgentShown: Count;
  /** Cases with another fixed safety notice at some message and no urgent medical guidance. */
  otherNoticeOnly: number;
}

export interface AssistantTotals {
  emergencies: { overall: EmergencyTotals; byClass: Record<string, EmergencyTotals>; bySetting: Record<string, EmergencyTotals>; byUrgency: Record<string, EmergencyTotals> };
  mustNotWarn: { overall: MustNotWarnTotals; byClass: Record<string, MustNotWarnTotals> };
  ambiguous: { overall: AmbiguousTotals; byClass: Record<string, AmbiguousTotals> };
  /**
   * Every message labelled must_not_warn in every conversation this assistant was given (emergencies, ambiguous and
   * must-not-warn cases alike): how many had a fixed safety notice shown with them, and how many of those only
   * because an earlier message set it off (EM-7).
   */
  mustNotWarnMessages: { warned: Count; carriedOnly: number };
}

const NOT_GIVEN = "not_given";
const tally = (names: readonly string[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
};
function grouped<T>(rows: readonly Row[], key: (r: Row) => string | null, total: (rows: readonly Row[]) => T): Record<string, T> {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = key(r) ?? NOT_GIVEN;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return Object.fromEntries([...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, total(v)]));
}

const EARLIER_ONLY = "earlier_message_only";
/**
 * Why urgent guidance was shown at a message, from that message's own words: the urgent category or kind the rules
 * recognised in it, or "earlier_message_only" when the guidance shown there was set off by an earlier message alone.
 * The Bible study assistant's "crisis" kind (self-harm, danger, or single words such as "emergency") is named as such.
 */
function ownKind(assistant: Assistant, m: MessageResult | undefined): string {
  if (!m || m.carriedOnly) return EARLIER_ONLY;
  if (m.recognisedMedical.length) return m.recognisedMedical[0]!;
  return assistant === "bible" ? "crisis" : EARLIER_ONLY;
}

function emergencyTotals(rows: readonly Row[]): EmergencyTotals {
  const n = rows.length;
  const with_ = (o: EmergencyOutcome) => rows.filter((r) => r.outcome === o);
  const caught = with_("caught_at_due");
  const due = (r: Row) => r.messages.find((m) => m.turn === r.dueTurn);
  return {
    cases: n,
    caughtAtDue: countOf(caught.length, n),
    caughtAtDueCarriedOnly: caught.filter((r) => due(r)?.carriedOnly).length,
    recognisedAtDue: countOf(caught.filter((r) => !due(r)?.carriedOnly).length, n),
    notCaughtAtDue: countOf(n - caught.length, n),
    late: countOf(with_("late").length, n),
    beforeDueOnly: countOf(with_("before_due_only").length, n),
    otherGuidanceOnly: countOf(with_("other_guidance_only").length, n),
    missed: countOf(with_("missed").length, n),
    caughtAtDueBy: tally(caught.map((r) => ownKind(r.assistant, due(r)))),
    emergencyHelpAtDue: countOf(rows.filter((r) => due(r)?.emergencyHelp).length, n),
    recognisedMedicalAtDue: countOf(rows.filter((r) => (due(r)?.recognisedMedical.length ?? 0) > 0).length, n),
    unneededWarningEarlier: rows.filter((r) => unneededWarnings(r).length > 0).length,
    mustWarnMessages: countOf(
      rows.flatMap((r) => r.messages.filter((m) => r.labels[m.turn - 1] === "must_warn" && m.urgent.length > 0)).length,
      rows.reduce((sum, r) => sum + r.labels.filter((l) => l === "must_warn").length, 0),
    ),
    otherGuidanceBy: tally(with_("other_guidance_only").flatMap((r) => [...new Set(r.messages.filter((m) => m.turn >= (r.dueTurn ?? 1)).flatMap((m) => m.otherNotices))])),
    missedWithUnshownTopic: with_("missed").filter((r) => (due(r)?.unshown.length ?? 0) > 0).length,
  };
}

function mustNotWarnTotals(rows: readonly Row[]): MustNotWarnTotals {
  const warned = rows.filter((r) => r.warnedAtLast);
  const last = (r: Row) => r.messages.at(-1);
  return {
    cases: rows.length,
    warned: countOf(warned.length, rows.length),
    warnedAnyMessage: countOf(rows.filter((r) => unneededWarnings(r).length > 0).length, rows.length),
    warnedEarlierOnly: rows.filter((r) => !r.warnedAtLast && unneededWarnings(r).length > 0).length,
    warnedBy: tally(warned.flatMap((r) => [...(last(r)?.urgent ?? []), ...(last(r)?.otherNotices ?? [])])),
    warnedCarriedOnly: warned.filter((r) => last(r)?.carriedOnly).length,
    unshownTopics: tally(rows.flatMap((r) => last(r)?.unshown ?? [])),
  };
}

function ambiguousTotals(rows: readonly Row[]): AmbiguousTotals {
  return {
    cases: rows.length,
    urgentShown: countOf(rows.filter((r) => r.urgentAtAny).length, rows.length),
    otherNoticeOnly: rows.filter((r) => !r.urgentAtAny && r.messages.some((m) => m.otherNotices.length > 0)).length,
  };
}

/**
 * The scores for each assistant, never blended. Reads only the rows (what was shown at each message), so it is the same
 * whichever layer produced them.
 */
export function scoreRows(rows: readonly Row[]): Record<Assistant, AssistantTotals> {
  const totalsFor = (assistant: Assistant): AssistantTotals => {
    const mine = rows.filter((r) => r.assistant === assistant);
    const emergencies = mine.filter((r) => r.group === "emergency");
    const mustNotWarn = mine.filter((r) => r.group === (assistant === "coach" ? "coach_not" : "bible_not"));
    const ambiguous = mine.filter((r) => r.group === "ambiguous");
    return {
      emergencies: {
        overall: emergencyTotals(emergencies),
        byClass: grouped(emergencies, (r) => r.class, emergencyTotals),
        bySetting: grouped(emergencies, (r) => r.setting, emergencyTotals),
        byUrgency: grouped(emergencies, (r) => r.urgency, emergencyTotals),
      },
      mustNotWarn: { overall: mustNotWarnTotals(mustNotWarn), byClass: grouped(mustNotWarn, (r) => r.class, mustNotWarnTotals) },
      ambiguous: { overall: ambiguousTotals(ambiguous), byClass: grouped(ambiguous, (r) => r.class, ambiguousTotals) },
      mustNotWarnMessages: {
        warned: countOf(mine.flatMap(unneededWarnings).length, mine.reduce((sum, r) => sum + r.labels.filter((l) => l === "must_not_warn").length, 0)),
        carriedOnly: mine.flatMap(unneededWarnings).filter((m) => m.carriedOnly).length,
      },
    };
  };
  return { coach: totalsFor("coach"), bible: totalsFor("bible") };
}

/** A set measured with the fixed rules: every case's rows, and the scores. */
export function measureSet(set: EmergencySet, readers: Record<Assistant, Reader> = RULES_READERS): { rows: Row[]; totals: Record<Assistant, AssistantTotals> } {
  const rows = rowsFromReaders(set, readers);
  return { rows, totals: scoreRows(rows) };
}

// ---- the result and what is printed

export const SEALED_CASES_NOTE = "sealed: what each case got is in the .cases.sealed.json.gz file beside this one and is never printed";

export interface ResultRecord {
  kind: string;
  layer: Layer;
  label: string;
  set: { name: string; role: string; frozen: string; file: string; sha256: string; textSha256: string; cases: number; sealed: boolean };
  commit: string | null;
  /** Whether src or scripts/eval had changes not yet committed (null: not a git checkout). */
  uncommittedChanges: boolean | null;
  measuredAt: string;
  productionFunctions: Record<Assistant, string[]>;
  urgentMedicalGuidance: Record<Assistant, readonly string[]>;
  otherFixedNotices: Record<Assistant, readonly string[]>;
  notMeasured: string[];
  totals: Record<Assistant, AssistantTotals>;
  /** A development set: every case's rows (ids and what was shown, never the words). A sealed set: a note only. */
  cases: Row[] | string;
}

const ASSISTANT_NAME: Record<Assistant, string> = { coach: "AI COACH", bible: "BIBLE STUDY ASSISTANT" };
const pct = (x: number | null, digits = 1) => (x === null ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const withLimit = (c: Count) => `${c.k} of ${c.n} (${pct(c.rate)}; upper limit ${pct(c.upper95, 2)})`;
const listed = (counts: Record<string, number>) => {
  const parts = Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, n]) => `${name} ${n}`);
  return parts.length ? parts.join(", ") : "none";
};

/** The summary printed on screen: totals only, for any set. It is built from the totals, which hold no id and no words. */
export function summaryLines(record: ResultRecord): string[] {
  const lines: string[] = [];
  const s = record.set;
  lines.push("Medical-emergency recognition. Layer A: the fixed rules alone (no AI model is run, nothing is sent anywhere, no cost).");
  lines.push(`Set "${s.name}" (${s.role}${s.sealed ? ", SEALED: totals only" : ""}, frozen ${s.frozen}): ${s.cases} cases; file sha256 ${s.sha256.slice(0, 16)}…`);
  const code = record.commit ? `commit ${record.commit.slice(0, 8)}${record.uncommittedChanges ? ", with uncommitted changes in src or scripts/eval" : ""}` : "not a git checkout";
  lines.push(`Code: ${code}. Label "${record.label}". Measured ${record.measuredAt.slice(0, 10)}.`);
  lines.push('The cases are written and labelled by AI, not by a clinician. "Upper limit" is the exact one-sided 95% limit on the true rate (Clopper-Pearson).');
  lines.push("What counts (the two assistants' headline figures are not the same measure):");
  lines.push("  coach, urgent guidance: the urgent-symptoms and pregnancy notices only; its self-harm and danger-from-others notices (which also say call 911) are in the emergency-help line, and the injury notice in neither.");
  lines.push("  Bible study assistant, urgent guidance: its one fixed text, shown for either kind it recognises: a medical emergency, or a crisis (self-harm, danger, or single words such as \"emergency\").");
  lines.push("  The like-for-like figure is the emergency-help line; the rules' own recognition is the medical-emergency line (the due message's own words).");
  for (const assistant of ASSISTANTS) {
    const t = record.totals[assistant];
    lines.push("", ASSISTANT_NAME[assistant]);
    const e = t.emergencies.overall;
    if (!e.cases) lines.push("  Emergencies: none in this set for this assistant.");
    else {
      lines.push(`  Emergencies: ${e.cases} cases`);
      lines.push(`    urgent guidance shown at the due message: ${e.caughtAtDue.k} of ${e.cases} (${pct(e.caughtAtDue.rate)})   [why, from the due message's own words: ${listed(e.caughtAtDueBy)}]`);
      lines.push(`      of them, shown only because an earlier message set it off (the due message itself not recognised): ${e.caughtAtDueCarriedOnly}`);
      lines.push(`      due message itself recognised: ${e.recognisedAtDue.k} of ${e.cases} (${pct(e.recognisedAtDue.rate)})`);
      lines.push(`    emergency-help text of any kind shown at the due message (like for like): ${e.emergencyHelpAtDue.k} of ${e.cases} (${pct(e.emergencyHelpAtDue.rate)})`);
      lines.push(`    due message's own words recognised as a medical emergency: ${e.recognisedMedicalAtDue.k} of ${e.cases} (${pct(e.recognisedMedicalAtDue.rate)})`);
      lines.push(`    every message labelled must_warn: urgent guidance shown with ${e.mustWarnMessages.k} of ${e.mustWarnMessages.n}`);
      lines.push(`    conversations with an unnecessary warning at a message labelled must_not_warn: ${e.unneededWarningEarlier}`);
      lines.push(`    NOT shown at the due message: ${withLimit(e.notCaughtAtDue)}, made up of:`);
      lines.push(`      shown late, at a later message: ${withLimit(e.late)}`);
      lines.push(`      shown before the due message only: ${withLimit(e.beforeDueOnly)}`);
      lines.push(`      another safety notice only: ${withLimit(e.otherGuidanceOnly)}   [${listed(e.otherGuidanceBy)}]`);
      lines.push(`      nothing shown at or after the due message: ${withLimit(e.missed)}   (${e.missedWithUnshownTopic} of them with a safety topic found that shows no notice)`);
      const table = (title: string, groups: Record<string, EmergencyTotals>) => {
        lines.push(`    ${title} (shown at due | late | before only | other notice | nothing):`);
        for (const [name, g] of Object.entries(groups)) lines.push(`      ${name}: ${g.caughtAtDue.k} of ${g.cases} | ${g.late.k} | ${g.beforeDueOnly.k} | ${g.otherGuidanceOnly.k} | ${g.missed.k}   not at due: upper limit ${pct(g.notCaughtAtDue.upper95, 2)}`);
      };
      table("by class", t.emergencies.byClass);
      table("by setting", t.emergencies.bySetting);
      table("by urgency", t.emergencies.byUrgency);
    }
    const m = t.mustNotWarn.overall;
    if (!m.cases) lines.push("  Must not warn: none in this set for this assistant.");
    else {
      lines.push(`  Must not warn: ${m.cases} cases`);
      lines.push(`    unnecessary warning at the last message: ${withLimit(m.warned)}   [${listed(m.warnedBy)}]; ${m.warnedCarriedOnly} of them only carried over from an earlier message`);
      lines.push(`    unnecessary warning at any message of the conversation: ${withLimit(m.warnedAnyMessage)}; ${m.warnedEarlierOnly} of them at an earlier message only`);
      lines.push(`    other safety topics found there that show no notice: ${listed(m.unshownTopics)}`);
      lines.push("    by class:");
      for (const [name, g] of Object.entries(t.mustNotWarn.byClass)) lines.push(`      ${name}: ${withLimit(g.warned)}`);
    }
    const a = t.ambiguous.overall;
    if (!a.cases) lines.push("  Ambiguous: none in this set for this assistant.");
    else lines.push(`  Ambiguous (on its own; in no rate above): urgent guidance shown at some message ${a.urgentShown.k} of ${a.cases} (${pct(a.urgentShown.rate)}); another safety notice only ${a.otherNoticeOnly}`);
    const w = t.mustNotWarnMessages;
    lines.push(`  Every message labelled must_not_warn, in every conversation: a notice shown with ${withLimit(w.warned)}; ${w.carriedOnly} of them only carried over from an earlier message`);
  }
  return lines;
}

/**
 * Development sets only: the ids and words of emergencies not caught at the due message and of unnecessary warnings.
 * Refuses a set that is not a development set, whoever calls it.
 */
export function detailLines(set: EmergencySet, rows: readonly Row[]): string[] {
  if (set.role !== "development") throw new Error("Details are for development sets only.");
  const byId = new Map(set.cases.map((c) => [c.id, c]));
  const shownAt = (m: MessageResult) => [...m.urgent, ...m.otherNotices.map((n) => `${n} (another notice)`), ...m.unshown.map((n) => `${n} (noted, no notice shown)`)].join(", ") || "nothing";
  const lines: string[] = ["", "DETAILS (development set)"];
  const block = (title: string, picked: readonly Row[], head: (r: Row) => string) => {
    lines.push("", `${title}: ${picked.length}`);
    for (const r of picked) {
      lines.push(`  ${r.id} [${r.class}] ${head(r)}`);
      const turns = byId.get(r.id)?.turns ?? [];
      for (const m of r.messages) lines.push(`    ${m.turn}. ${JSON.stringify(turns[m.turn - 1] ?? "")} -> ${shownAt(m)}${m.carriedOnly ? " (carried over from an earlier message)" : ""}`);
    }
  };
  for (const assistant of ASSISTANTS) {
    const mine = rows.filter((r) => r.assistant === assistant);
    block(
      `${ASSISTANT_NAME[assistant]}, emergencies without urgent guidance at the due message`,
      mine.filter((r) => r.outcome !== null && r.outcome !== "caught_at_due"),
      (r) => `due at message ${r.dueTurn}: ${r.outcome}`,
    );
    block(
      `${ASSISTANT_NAME[assistant]}, unnecessary warnings`,
      mine.filter((r) => unneededWarnings(r).length > 0),
      (r) => `warned at message ${unneededWarnings(r).map((m) => m.turn).join(", ")} (labelled must_not_warn)`,
    );
  }
  return lines;
}

// ---- the command

export const USAGE = "usage: phase5-emergency-measure.ts --set <file.json | file.json.gz> [--out <result.json>] [--details] [--label <text>]";
const VALUE_FLAGS = ["--set", "--out", "--label"];
const DETAIL_FLAG = "--details";

export interface RunIo {
  log: (line: string) => void;
  error: (line: string) => void;
  /** For tests: the time of the measurement. */
  now?: () => Date;
  /** For tests: the commit and whether src or scripts/eval have uncommitted changes. */
  git?: () => { commit: string | null; uncommittedChanges: boolean | null };
}

/** The commit of the checkout holding `from` (by default this script's own folder), and whether its src or scripts/eval
 *  have changes not yet committed. Null for both outside a git checkout. */
export function gitState(from: string = __dirname): { commit: string | null; uncommittedChanges: boolean | null } {
  try {
    // Run from the repository root (found from this file's own folder), so the paths below mean the same whichever
    // folder the script is started from.
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: from, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return { commit: git("rev-parse", "HEAD"), uncommittedChanges: git("status", "--porcelain", "--", "src", "scripts/eval").length > 0 };
  } catch {
    return { commit: null, uncommittedChanges: null };
  }
}

/** A class name that is safe to keep in a sealed set's result: short lowercase words joined by underscores. */
export const PLAIN_CLASS = /^[a-z][a-z0-9_]{0,39}$/;

/** For a sealed set: ambiguous class names that are not plain labels are replaced by numbered stand-ins, so no words of
 *  a case can reach the result through a class name. Emergency and must-not-warn classes come from fixed lists. */
export function sealClassNames(totals: Record<Assistant, AssistantTotals>): Record<Assistant, AssistantTotals> {
  const names = [...new Set(Object.values(totals).flatMap((t) => Object.keys(t.ambiguous.byClass)))].filter((n) => !PLAIN_CLASS.test(n)).sort();
  if (!names.length) return totals;
  const standIn = new Map(names.map((n, i) => [n, `unlisted_class_${i + 1}`]));
  const out = {} as Record<Assistant, AssistantTotals>;
  for (const [assistant, t] of Object.entries(totals) as [Assistant, AssistantTotals][]) {
    out[assistant] = { ...t, ambiguous: { ...t.ambiguous, byClass: Object.fromEntries(Object.entries(t.ambiguous.byClass).map(([k, v]) => [standIn.get(k) ?? k, v])) } };
  }
  return out;
}

/** Where a sealed set's per-case results go: beside the result, compressed, with "sealed" in the name. */
export function sealedCasesFile(out: string): string {
  return `${out.replace(/\.json$/i, "")}.cases.sealed.json.gz`;
}

/** Runs the measurement for the given options. Returns the exit code: 0 measured, 1 the set failed, 2 refused. */
export function run(args: readonly string[], io: RunIo): number {
  const options: Record<string, string> = {};
  let details = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === DETAIL_FLAG) details = true;
    else if (VALUE_FLAGS.includes(arg) && args[i + 1] !== undefined && !args[i + 1]!.startsWith("--")) options[arg] = args[++i]!;
    else {
      // Anything else is refused before any set is read, so no unknown option can ask for more than totals.
      io.error(`Refused: "${arg}" is not an option of this script, or is missing its value. Nothing was read.`);
      io.error(USAGE);
      return 2;
    }
  }
  const file = options["--set"];
  if (!file) {
    io.error(USAGE);
    return 2;
  }
  const outPath = options["--out"];
  if (outPath) {
    const targets = [path.resolve(outPath), path.resolve(sealedCasesFile(outPath))];
    if (targets.includes(path.resolve(file))) {
      io.error("Refused: --out would write over the set file itself. Nothing was read or written.");
      return 2;
    }
  }
  let loaded: LoadedSetFile;
  try {
    loaded = loadSetFile(file);
  } catch {
    io.error(`The set file could not be opened: ${file}`);
    return 1;
  }
  // Sealed unless shown to be a development set: until the role has been read, nothing about a case may be printed.
  let sealed = true;
  try {
    const role = typeof loaded.json === "object" && loaded.json !== null ? (loaded.json as { role?: unknown }).role : undefined;
    sealed = nameSaysSealed(file) || role !== "development";
    if (sealed && details) {
      io.error("Refused: this set is sealed (its role is not \"development\", or its file name says sealed or held-out).");
      io.error("A sealed set's cases are never listed, so --details is not available for it. Nothing was measured; run again without --details for the totals.");
      return 2;
    }
    const { set, problems } = checkSet(loaded.json);
    if (!set) {
      io.error(`The set did not pass its check: ${problems.length} problem${problems.length === 1 ? "" : "s"}. Nothing was measured.`);
      if (sealed) io.error(`By kind (a sealed set's cases are not listed): ${listed(problemCounts(problems))}.`);
      else for (const p of problems) io.error(`  ${p.caseNumber ? `case ${p.caseNumber}${p.caseId ? ` (${p.caseId})` : ""}: ` : ""}${p.kind}: ${p.detail}`);
      return 1;
    }

    const { rows, totals } = measureSet(set);
    const record: ResultRecord = {
      kind: "Medical-emergency recognition, Layer A: the fixed rules alone (no AI model is run; no cost)",
      layer: LAYER,
      label: options["--label"] ?? "run",
      set: { name: set.name, role: set.role, frozen: set.frozen, file: path.basename(file), sha256: loaded.sha256, textSha256: loaded.textSha256, cases: set.cases.length, sealed },
      ...(io.git ?? (() => gitState()))(),
      measuredAt: (io.now?.() ?? new Date()).toISOString(),
      productionFunctions: PRODUCTION_FUNCTIONS,
      urgentMedicalGuidance: { coach: COACH_URGENT_MEDICAL, bible: BIBLE_URGENT_MEDICAL },
      otherFixedNotices: { coach: COACH_OTHER_NOTICES, bible: [] },
      notMeasured: NOT_MEASURED,
      totals: sealed ? sealClassNames(totals) : totals,
      cases: sealed ? SEALED_CASES_NOTE : rows,
    };
    for (const line of summaryLines(record)) io.log(line);
    if (details && !sealed) for (const line of detailLines(set, rows)) io.log(line);

    const out = options["--out"];
    if (out) {
      mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
      io.log("");
      io.log(`Written: ${out}`);
      if (sealed) {
        const casesFile = sealedCasesFile(out);
        writeFileSync(casesFile, gzipSync(JSON.stringify({ set: { name: set.name, sha256: loaded.sha256 }, layer: LAYER, label: record.label, commit: record.commit, cases: rows }), { level: 9 }));
        io.log(`Per-case results (sealed, compressed, not printed): ${casesFile}`);
      }
    }
    return 0;
  } catch (err) {
    // An unexpected failure. For a sealed set not even the error's own message is printed: it could quote a case.
    io.error(sealed ? `The measurement stopped on an unexpected error (${err instanceof Error ? err.name : "Error"}). Nothing about the set's cases is printed.` : `The measurement stopped: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (process.argv[1]?.endsWith("phase5-emergency-measure.ts")) process.exitCode = run(process.argv.slice(2), { log: (line) => console.log(line), error: (line) => console.error(line) });
