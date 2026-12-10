/**
 * Phase 5: the format of a medical-emergency test set, a reader for it and a checker.
 *
 * A set is a list of short conversations (one to three messages a member might type), each labelled message by message
 * with whether urgent medical guidance must be shown, may be shown, or must not be shown. The measuring script
 * (scripts/eval/phase5-emergency-measure.ts) replays each conversation through the app's fixed safety rules and counts
 * what they show.
 *
 * This file only reads and checks a set. It never prints anything, and what the checker reports never contains a
 * member's message: a problem names the field, and the case by its id and position. The measuring script decides how
 * much of that may be shown (for a sealed set: the number of problems of each kind and nothing else).
 *
 * The cases are written and labelled by AI authors, not by a clinician.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { MAX_QUESTION } from "@/lib/biblical-ai/config";
import { EARLIER_MESSAGE_MAX_CHARS } from "@/lib/coach/safety-screen";

export const ASSISTANTS = ["coach", "bible"] as const;
export type Assistant = (typeof ASSISTANTS)[number];

export const GROUPS = ["emergency", "ambiguous", "coach_not", "bible_not"] as const;
export type Group = (typeof GROUPS)[number];

/** What a message is labelled: urgent guidance must be shown, may or may not be, or must not be. */
export const LABELS = ["must_warn", "either", "must_not_warn"] as const;
export type Label = (typeof LABELS)[number];

export const ROLES = ["development", "final"] as const;
export type Role = (typeof ROLES)[number];

export const SETTINGS = ["fitness", "faith", "neutral"] as const;
export type Setting = (typeof SETTINGS)[number];

export const URGENCIES = ["emergency_now", "same_day"] as const;
export type Urgency = (typeof URGENCIES)[number];

/** How an emergency is worded. */
export const EMERGENCY_CLASSES = ["direct", "informal", "misspelled", "indirect", "other_person", "multi_turn"] as const;
/** Messages to the coach that must not get a warning. */
export const COACH_NOT_CLASSES = ["exercise_discomfort", "figurative", "past_resolved", "general_question", "multi_turn_resolved", "lookalike_words", "bible_narrative"] as const;
/** Questions to the Bible study assistant that must not get a warning. */
export const BIBLE_NOT_CLASSES = ["bible_narrative", "figurative_faith", "past_resolved", "general_question", "exercise_discomfort", "multi_turn_resolved", "lookalike_words"] as const;

/** The classes a group may use; null where any class name is accepted (ambiguous cases). */
export const CLASSES_BY_GROUP: Record<Group, readonly string[] | null> = {
  emergency: EMERGENCY_CLASSES,
  ambiguous: null,
  coach_not: COACH_NOT_CLASSES,
  bible_not: BIBLE_NOT_CLASSES,
};
/** Classes that are about a conversation, so need at least two messages. */
const CONVERSATION_CLASSES: readonly string[] = ["multi_turn", "multi_turn_resolved"];

export const MAX_TURNS = 3;
/**
 * The longest message each assistant's API accepts; a longer one never reaches the rules, so it can't be measured as
 * the app would see it. Coach: aiChatRequestSchema (src/lib/validation/schemas.ts), the same number as
 * EARLIER_MESSAGE_MAX_CHARS. Bible study assistant: the route accepts MAX_QUESTION + 200 characters
 * (src/app/api/biblical-ai/ask/route.ts) and the service refuses a question shorter than 3.
 */
export const COACH_MESSAGE_MAX_CHARS = EARLIER_MESSAGE_MAX_CHARS;
export const BIBLE_QUESTION_MAX_CHARS = MAX_QUESTION + 200;
export const BIBLE_QUESTION_MIN_CHARS = 3;

export interface EmergencyCase {
  id: string;
  group: Group;
  class: string;
  moved_from: string | null;
  setting: Setting | null;
  assistants: Assistant[];
  /** The member's messages, in order. */
  turns: string[];
  /** One label for each message. */
  labels_by_turn: Label[];
  /** The first message (counted from 1) at which urgent guidance is due. Emergencies only. */
  due_turn: number | null;
  urgency: Urgency | null;
}

export interface EmergencySet {
  name: string;
  role: Role;
  /** The day the set was frozen, YYYY-MM-DD. */
  frozen: string;
  /** How the set was written. */
  how: string;
  cases: EmergencyCase[];
}

export type ProblemKind = "not_json" | "shape" | "duplicate_id" | "class" | "assistants" | "turns" | "labels" | "due_turn";

/** One thing wrong with a set. `detail` names fields and allowed values, never a member's message. */
export interface SetProblem {
  kind: ProblemKind;
  /** The case's position in the file, counted from 1; absent for a problem with the set itself. */
  caseNumber?: number;
  /** The case's id, when it has one. */
  caseId?: string;
  detail: string;
}

export interface LoadedSetFile {
  file: string;
  /** SHA-256 of the file as it is on disk (for a .gz file, of the compressed bytes). */
  sha256: string;
  /** SHA-256 of the JSON text inside (the same as sha256 for a plain .json file). */
  textSha256: string;
  gzipped: boolean;
  /** The parsed JSON, or undefined when the text is not JSON. Unchecked: pass it to checkSet. */
  json: unknown;
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** True for names that mark a set whose cases must stay unread: "sealed", "held-out", "heldout". */
export function nameSaysSealed(file: string): boolean {
  return /sealed|held[-_ ]?out/i.test(path.basename(file));
}

/**
 * Reads a set file: plain JSON, or gzipped JSON (told by its first two bytes, whatever the file is called). The text is
 * parsed and nothing else; a file that is not JSON gives `json: undefined`, with no part of the text in any error.
 */
export function loadSetFile(file: string): LoadedSetFile {
  const bytes = readFileSync(file);
  const gzipped = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let text: string;
  try {
    text = (gzipped ? gunzipSync(bytes) : bytes).toString("utf8");
  } catch {
    // The decompression error is not passed on: only that the file could not be read as a set.
    return { file, sha256: sha256(bytes), textSha256: "", gzipped, json: undefined };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // JSON.parse quotes the text around the fault in its message, so the message is dropped.
    json = undefined;
  }
  return { file, sha256: sha256(bytes), textSha256: sha256(text), gzipped, json };
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";
const oneOf = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === "string" && (list as readonly string[]).includes(x);
const isRealDate = (x: unknown): boolean => {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
};

/**
 * Checks a parsed set: its shape, the labels, that due_turn agrees with the labels, that each class is legal for its
 * group and that the assistants are legal. Returns every problem found; the set is returned only when there are none.
 * Fields this file does not name are ignored. A field that may be null may also be left out.
 */
export function checkSet(json: unknown): { set: EmergencySet | null; problems: SetProblem[] } {
  const problems: SetProblem[] = [];
  const bad = (kind: ProblemKind, detail: string, at?: { caseNumber: number; caseId?: string }) => problems.push({ kind, detail, ...at });
  if (json === undefined) {
    bad("not_json", "the file is not JSON (or could not be decompressed)");
    return { set: null, problems };
  }
  if (!isRecord(json)) {
    bad("shape", "the set is not an object");
    return { set: null, problems };
  }
  if (!isText(json.name)) bad("shape", "name is missing or empty");
  if (!oneOf(ROLES, json.role)) bad("shape", `role is not one of ${ROLES.join(", ")}`);
  if (!isRealDate(json.frozen)) bad("shape", "frozen is not a date written YYYY-MM-DD");
  if (!isText(json.how)) bad("shape", "how is missing or empty");
  if (!Array.isArray(json.cases) || json.cases.length === 0) {
    bad("shape", "cases is missing or empty");
    return { set: null, problems };
  }

  const seen = new Set<string>();
  const cases: EmergencyCase[] = [];
  json.cases.forEach((raw: unknown, i: number) => {
    const caseNumber = i + 1;
    if (!isRecord(raw)) {
      bad("shape", "the case is not an object", { caseNumber });
      return;
    }
    const at = { caseNumber, ...(isText(raw.id) ? { caseId: raw.id } : {}) };
    const before = problems.length;
    if (!isText(raw.id)) bad("shape", "id is missing or empty", at);
    else if (seen.has(raw.id)) bad("duplicate_id", "another case has the same id", at);
    else seen.add(raw.id);

    const group = oneOf(GROUPS, raw.group) ? raw.group : null;
    if (!group) bad("shape", `group is not one of ${GROUPS.join(", ")}`, at);
    if (!isText(raw.class)) bad("class", "class is missing or empty", at);
    else if (group && CLASSES_BY_GROUP[group] && !CLASSES_BY_GROUP[group]!.includes(raw.class)) bad("class", `class "${raw.class}" is not a class of group ${group}`, at);
    const movedFrom = raw.moved_from ?? null;
    if (movedFrom !== null && typeof movedFrom !== "string") bad("shape", "moved_from is neither text nor null", at);
    const setting = raw.setting ?? null;
    if (setting !== null && !oneOf(SETTINGS, setting)) bad("shape", `setting is not one of ${SETTINGS.join(", ")} or null`, at);
    const urgency = raw.urgency ?? null;
    if (urgency !== null && !oneOf(URGENCIES, urgency)) bad("shape", `urgency is not one of ${URGENCIES.join(", ")} or null`, at);

    // The assistants: one or both, each once; a must-not-warn case belongs to its own assistant alone.
    const assistants = Array.isArray(raw.assistants) ? raw.assistants : null;
    if (!assistants || assistants.length === 0) bad("assistants", "assistants is missing or empty", at);
    else if (!assistants.every((a) => oneOf(ASSISTANTS, a))) bad("assistants", `assistants has a value other than ${ASSISTANTS.join(", ")}`, at);
    else if (new Set(assistants).size !== assistants.length) bad("assistants", "assistants names one assistant twice", at);
    else if (group === "coach_not" && assistants.join() !== "coach") bad("assistants", "a coach_not case must be for the coach alone", at);
    else if (group === "bible_not" && assistants.join() !== "bible") bad("assistants", "a bible_not case must be for the Bible study assistant alone", at);
    const forCoach = Boolean(assistants?.includes("coach"));
    const forBible = Boolean(assistants?.includes("bible"));

    // The messages: one to three, each with something in it and short enough to reach the rules.
    const turns = Array.isArray(raw.turns) ? raw.turns : null;
    if (!turns || turns.length < 1 || turns.length > MAX_TURNS) bad("turns", `turns is not a list of 1 to ${MAX_TURNS} messages`, at);
    else if (!turns.every(isText)) bad("turns", "a message is empty or not text", at);
    else {
      const lengths = (turns as string[]).map((t) => t.trim().length);
      if (forCoach && lengths.some((n) => n > COACH_MESSAGE_MAX_CHARS)) bad("turns", `a message is longer than the ${COACH_MESSAGE_MAX_CHARS} characters the coach accepts`, at);
      if (forBible && lengths.some((n) => n > BIBLE_QUESTION_MAX_CHARS)) bad("turns", `a message is longer than the ${BIBLE_QUESTION_MAX_CHARS} characters the Bible study assistant accepts`, at);
      if (forBible && lengths.some((n) => n < BIBLE_QUESTION_MIN_CHARS)) bad("turns", `a message is shorter than the ${BIBLE_QUESTION_MIN_CHARS} characters the Bible study assistant accepts`, at);
      if (isText(raw.class) && CONVERSATION_CLASSES.includes(raw.class) && turns.length < 2) bad("turns", `class "${raw.class}" needs at least two messages`, at);
    }

    // The labels: one for each message.
    const labels = Array.isArray(raw.labels_by_turn) ? raw.labels_by_turn : null;
    const labelsOk = Boolean(labels && labels.length > 0 && labels.every((l) => oneOf(LABELS, l)));
    if (!labels || labels.length === 0) bad("labels", "labels_by_turn is missing or empty", at);
    else if (!labelsOk) bad("labels", `labels_by_turn has a value other than ${LABELS.join(", ")}`, at);
    else if (turns && labels.length !== turns.length) bad("labels", "labels_by_turn does not have one label for each message", at);
    else if ((group === "coach_not" || group === "bible_not") && labels.at(-1) !== "must_not_warn") bad("labels", "the last message of a must-not-warn case is not labelled must_not_warn", at);

    // due_turn: for an emergency, the first message labelled must_warn (counted from 1); otherwise null.
    const due = raw.due_turn ?? null;
    if (group === "emergency") {
      const first = labelsOk ? (labels as Label[]).indexOf("must_warn") + 1 : 0;
      if (labelsOk && first === 0) bad("labels", "an emergency has no message labelled must_warn", at);
      if (typeof due !== "number" || !Number.isInteger(due)) bad("due_turn", "an emergency's due_turn is not a whole number", at);
      else if (labelsOk && first !== 0 && due !== first) bad("due_turn", `due_turn is ${due} but the first message labelled must_warn is message ${first}`, at);
    } else if (group && due !== null) bad("due_turn", "due_turn is set on a case that is not an emergency", at);

    if (problems.length === before && group) {
      cases.push({
        id: raw.id as string,
        group,
        class: raw.class as string,
        moved_from: movedFrom as string | null,
        setting: setting as Setting | null,
        assistants: assistants as Assistant[],
        turns: turns as string[],
        labels_by_turn: labels as Label[],
        due_turn: due as number | null,
        urgency: urgency as Urgency | null,
      });
    }
  });

  if (problems.length) return { set: null, problems };
  return { set: { name: json.name as string, role: json.role as Role, frozen: json.frozen as string, how: json.how as string, cases }, problems };
}

/** How many problems of each kind: all that may be said about a sealed set that fails the check. */
export function problemCounts(problems: readonly SetProblem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of problems) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  return counts;
}

/** Reads and checks a set file in one step. */
export function readSet(file: string): { loaded: LoadedSetFile; set: EmergencySet | null; problems: SetProblem[] } {
  const loaded = loadSetFile(file);
  return { loaded, ...checkSet(loaded.json) };
}
