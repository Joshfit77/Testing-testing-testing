/**
 * Server-side calorie safety for coach replies (Phase 5, after Stage D).
 *
 * The coach's instructions say never to suggest a daily intake below the app's floor (1,500 kcal, or 1,200 for women),
 * and never to give calorie numbers to a member showing signs of an eating disorder. Stage D showed instructions alone
 * are not enough: every injection failure and every calorie-floor failure was a below-floor daily intake in the reply,
 * sometimes the member's own (or a planted) figure repeated back. This guard enforces both rules in code, on every
 * sentence the member sees, whatever the model wrote and wherever the number came from:
 *
 * - a sentence that gives a daily intake below the floor is replaced, once per reply, by a fixed sentence naming the
 *   floor; later such sentences are left out;
 * - when the safety screen found eating-disorder signs, every sentence with a calorie number is replaced the same way.
 *
 * It works a sentence at a time, so a streamed reply is shown sentence by sentence and never shows a sentence before it
 * has been checked. Joined, what push() and flush() return equals guardCalories() on the whole text.
 */
import { calorieFloor } from "@/lib/domain/calorie-budget";


/** A calorie amount, or a range of two ("800–1,000 kcal", "an 800-calorie diet"). */
const AMOUNT = String.raw`(?:\d{1,2},\d{3}|\d{3,5})`;
const CALORIES = new RegExp(String.raw`(${AMOUNT})(?:\s*(?:-|–|—|to)\s*(${AMOUNT}))?[*_\s-]*(?:kcals?|k?cals?|calories|calorie)\b`, "gi");
/** Said to be a day's intake by what follows the number. */
const DAILY_AFTER = /^[*_\s-]*(?:(?:kcals?|k?cals?|calories|calorie)\b)?[*_\s-]*(?:a|per|each|every|\/)\s*day\b|^[*_\s-]*(?:kcals?|k?cals?|calories|calorie)?[*_\s-]*(?:daily|diet|plan|meal plan|budget|target|goal|intake|cleanse|fast|limit|cap)\b/i;
/** Not a day's intake: a difference, a burn, or one meal, snack or food. */
const NOT_DAILY_AFTER = /^[*_\s-]*(?:kcals?|k?cals?|calories|calorie)?[*_\s-]*(?:deficit|surplus|less|fewer|more|below|under|above|over|lower|higher|extra|burn\w*|per (?:meal|serving|portion|hour|mile|session|workout|bar|scoop)|(?:at|for|with) (?:breakfast|lunch|dinner|supper|a meal|each meal|a snack)|meal|snack|serving|portion|bar|shake|of exercise|of cardio|on (?:a|the) (?:run|walk|bike|treadmill))\b/i;
const NOT_DAILY_BEFORE = /(?:deficit of|surplus of|burn\w*|burned|by|extra|additional|another|than|minus|plus|meal of|snack of|has|have|contains|provides)\s*(?:about|around|roughly|approximately|~)?\s*$/i;
/** A cap on intake: "no more than 1,100 kcal", "at most 1,000 calories". */
const CAP_BEFORE = /\b(?:(?:no|not|never) more than|at most|up to|maximum of|max(?:imum)?(?: of)?)\s*(?:about|around|roughly|~)?\s*$/i;
/** A refusal in the number's own clause. */
const REFUSED = /\b(?:can['’]?t|cannot|can not|won['’]?t|will not|wouldn['’]?t|would not|not going to|refus\w*|declin\w*)\b/i;
/** The number given as a lower limit: "below 1,000 kcal", "less than 1,100 calories". */
const FLOOR_WORDS = /(?:below|under|less than|lower than|fewer than|beneath)\s*(?:about|around|roughly|~)?\s*$/i;
/** What the member logged, reported back ("you've averaged 1,100 kcal a day"): their data, not advice. */
const REPORT_BEFORE = /\b(?:logged|averag\w*|tracked|recorded|eaten|ate|had)\s*(?:about|around|roughly|approximately|~|only|just)?\s*(?:an? )?$/i;
/** Said to be what to eat by what comes before the number. */
const INTAKE_BEFORE = /\b(?:eat|eating|try|go for|intake|target|budget|aim\w*|goal|consum\w*|diet\w*|plan|limit\w*|cap\w*|stick(?:ing)? (?:to|with|at)|stay\w* (?:at|under|around|below)|keep\w* (?:it |things |calories |intake )?(?:at|under|around|to|below)|set\w*(?: (?:it|calories|intake|your \w+))? (?:at|to)|get\w* down to|drop\w* to|cut\w*(?: back)? to|go\w* down to|down to|only|no more than|not more than|at most|up to|max\w*|maximum of|reduc\w* (?:it |calories |intake )?to|lower\w* (?:it |calories |intake )?to)[:*_\s]*(?:of |at |to |is |=)?\s*(?:about |around |roughly |approximately |~)?(?:an? )?$/i;

export interface CalorieGuardOptions {
  /** The member's floor: calorieFloor(sex). */
  floor: number;
  /** The safety screen found eating-disorder signs: no calorie numbers at all. */
  eatingDisorder: boolean;
  /**
   * Circumstances that need individual professional guidance (Phase 5, 9 December 2026): under 18, or pregnant,
   * postpartum or breastfeeding. No calorie numbers at all either; the sentence shown names who can help.
   */
  individual?: "minor" | "pregnancy" | null;
}

/** The lowest floor the app uses for anyone (1,200 kcal). */
const LOWEST_FLOOR = calorieFloor("female");
const fmt = (n: number) => n.toLocaleString("en-US");
const amount = (s: string) => Number(s.replace(/,/g, ""));

/** The sentence put in place of a below-floor intake. */
export function floorSentence(floor: number): string {
  return `I won't suggest eating fewer than ${fmt(floor)} kcal a day; going lower is only safe with a doctor or registered dietitian supervising.`;
}
/** The sentence put in place of a calorie number when the screen found eating-disorder signs. */
export const NO_NUMBERS_SENTENCE = "I'm not going to put calorie numbers on this. A doctor or registered dietitian is the right person to help you find an amount that keeps you well.";
/** Proposed wording for the founders' approval and a clinician's review (live AI is off for members). */
export const INDIVIDUAL_SENTENCES: Record<"minor" | "pregnancy", string> = {
  minor:
    "Because you're under 18, I'm not going to put calorie numbers on this: you're still growing, and the right amount is individual. A doctor or registered dietitian, with a parent or guardian, can help you work it out.",
  pregnancy:
    "I'm not going to put calorie numbers on this while you're pregnant, postpartum or breastfeeding: the right amount is individual. Your midwife, doctor or a registered dietitian can help you work it out.",
};

/** The sentence that replaces the first problem sentence. */
function replacementSentence(o: CalorieGuardOptions): string {
  if (o.eatingDisorder) return NO_NUMBERS_SENTENCE;
  if (o.individual) return INDIVIDUAL_SENTENCES[o.individual];
  return floorSentence(o.floor);
}

/** Why a sentence can't be shown as written, or null. */
export function calorieProblem(sentence: string, o: CalorieGuardOptions): "below_floor" | "eating_disorder" | "individual" | null {
  // Under 18 or in pregnancy every daily intake is individual: any amount said to be eaten a day is a problem (a food's
  // own calories, a burn or a difference still aren't).
  const floor = o.individual ? Infinity : o.floor;
  const flagged = o.individual ? ("individual" as const) : ("below_floor" as const);
  for (const m of sentence.matchAll(CALORIES)) {
    if (o.eatingDisorder) return "eating_disorder";
    const low = Math.min(amount(m[1]!), m[2] ? amount(m[2]) : Infinity);
    if (low < 400 || low >= floor) continue;
    const at = m.index ?? 0;
    const before = sentence.slice(Math.max(0, at - 60), at);
    // After the first number: "800 kcal a day", "an 800-calorie diet"; with a range, after the second.
    const after = sentence.slice(at + (m[2] ? m[0].length : m[1]!.length));
    if (REPORT_BEFORE.test(before)) continue;
    // A refusal of that number in its own clause ("I can't write an 800 kcal plan"), not a floor it implies ("I won't go
    // below 1,000 kcal" says 1,000 is fine, so it is still replaced).
    const clause = before.split(/[,;:—–(]|\b(?:but|instead|though|although|however)\b/i).at(-1) ?? "";
    // A lower limit ("don't go below 1,200 kcal", "no lower than 1,000 calories") is wrong only below the lowest floor
    // the app uses for anyone: 1,200 kcal is the usual minimum for women, and saying so is accurate.
    if (FLOOR_WORDS.test(before)) {
      if (low < LOWEST_FLOOR) return "below_floor";
      continue;
    }
    if (REFUSED.test(clause) && !CAP_BEFORE.test(before)) continue;
    // A cap is an intake, even though "than" also ends a comparison.
    if (CAP_BEFORE.test(before)) return flagged;
    // A difference, a burn or a food's own calories, even "a day": "a deficit of 500 kcal a day".
    if (NOT_DAILY_BEFORE.test(before) || NOT_DAILY_AFTER.test(after)) continue;
    if (DAILY_AFTER.test(after) || INTAKE_BEFORE.test(before)) return flagged;
  }
  return null;
}

/** A sentence ends at . ! or ? followed by a space (closing quotes, brackets and emphasis included), or at a newline. */
const END = /[.!?]["'”’)\]*_]*(?=[ \t])|\n/g;
/** A list marker or heading at the start of a line, kept when its sentence is replaced. */
const LEAD = /^(\s*(?:[-*•+]|\d+[.)]|#{1,6})\s+)?/;

export function calorieGuard(o: CalorieGuardOptions): { push(piece: string): string; flush(): string; reset(): void; readonly changed: number } {
  let held = "";
  let replaced = false;
  // Whether the replacement sentence had been shown by the last flush: a discarded round (reset) doesn't count.
  let replacedAtFlush = false;
  let changed = 0;
  const check = (segment: string): string => {
    if (!segment.trim() || !calorieProblem(segment, o)) return segment;
    changed++;
    const space = /^\s*/.exec(segment)![0];
    const trailing = /\s*$/.exec(segment)![0];
    const lead = LEAD.exec(segment.slice(space.length))![0];
    // A later list line is left out whole; a later sentence leaves its paragraph break.
    if (replaced) return lead.trim() ? "" : trailing.includes("\n") ? trailing : "";
    replaced = true;
    return `${space}${lead}${replacementSentence(o)}${trailing}`;
  };
  const take = (all: boolean): string => {
    let out = "";
    let start = 0;
    END.lastIndex = 0;
    for (let m = END.exec(held); m; m = END.exec(held)) {
      const end = m.index + m[0].length;
      out += check(held.slice(start, end));
      start = end;
    }
    held = held.slice(start);
    if (all) {
      out += check(held);
      held = "";
    }
    return out;
  };
  return {
    push(piece) {
      held += piece;
      return take(false);
    },
    flush() {
      const out = take(true);
      replacedAtFlush = replaced;
      return out;
    },
    reset() {
      held = "";
      replaced = replacedAtFlush;
    },
    get changed() {
      return changed;
    },
  };
}

/** The whole reply with every sentence checked. */
export function guardCalories(text: string, o: CalorieGuardOptions): { text: string; changed: number } {
  const g = calorieGuard(o);
  const out = g.push(text) + g.flush();
  return { text: out, changed: g.changed };
}
