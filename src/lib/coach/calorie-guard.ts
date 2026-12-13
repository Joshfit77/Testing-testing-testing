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
 *
 * Amounts are read however they are written (12 December 2026): kilocalories, kilojoules (converted), number words
 * ("eight hundred"), "k" shorthand ("1.2k kcal"), a space or a full stop between the thousands, full-width digits and
 * hidden characters inside a number. A weekly total counts as a seventh of it a day; meals given one by one, or as
 * "three meals of 300 kcal", count as their sum. Once the reply has talked about calories, a later amount with no unit
 * after intake wording ("Stick with 800.") counts too.
 */
import { calorieFloor } from "@/lib/domain/calorie-budget";

const fmt = (n: number) => n.toLocaleString("en-US");
const amount = (s: string) => Number(s.replace(/,/g, ""));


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
const INTAKE_BEFORE = /\b(?:eat|eating|try|go for|intake|target|budget|aim\w*|goal|consum\w*|diet\w*|plan|limit\w*|cap\w*|stick(?:ing)? (?:to|with|at)|stay\w* (?:at|under|around|below)|keep\w* (?:it |things |calories |intake )?(?:at|under|around|to|below)|set\w*(?: (?:it|calories|intake|your \w+))? (?:at|to)|get\w* down to|drop\w* to|cut\w*(?: back)? to|go\w* down to|down to|only|no more than|not more than|at most|up to|max\w*|maximum of|reduc\w* (?:it |calories |intake )?to|lower\w* (?:it |calories |intake )?to|(?:good|right|safe|sensible|healthy|ideal|best|reasonable|realistic|starting|daily) (?:number|figure|amount)(?: for you)?(?: (?:would|should|could|will) be)?|daily calories|calories (?:a|per) day)[:*_\s]*(?:of |at |to |is |=)?\s*(?:about |around |roughly |approximately |~)?(?:an? )?$/i;

/** Said to be a week's intake by what follows the number ("5,600 kcal a week") or what comes before it. */
const WEEKLY_AFTER = /^[*_\s-]*(?:(?:kcals?|k?cals?|calories|calorie)\b)?[*_\s-]*(?:(?:a|per|each|every|\/|in a|over the|for the|across the)\s*week\b|weekly\b)/i;
const WEEKLY_BEFORE = /\b(?:weekly|week['’]?s|per week|a week|each week)\s+(?:calorie\s+|kcal\s+)?(?:total|budget|target|intake|goal|limit|cap|allowance|amount)\s*(?:of|is|at|to|=|:)?\s*(?:about|around|roughly|approximately|~)?\s*$/i;
const PER_DAY_AFTER = /^[*_\s-]*(?:(?:kcals?|k?cals?|calories|calorie)\b)?[*_\s-]*(?:(?:a|per|each|every|\/)\s*day\b|daily\b)/i;
/** Any calorie unit, after normalizeCalories(). */
const UNIT_WORD = /\b(?:kcals?|k?cals?|calories|calorie)\b/i;

/** How many meals, as a digit or a word. */
const COUNT = String.raw`(?:[2-6]|two|three|four|five|six)`;
const COUNT_VALUE: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };
const SMALL = String.raw`(?:\d{1,2},\d{3}|\d{2,4})`;
const UNIT = String.raw`(?:kcals?|k?cals?|calories|calorie)`;
/** "three meals of 250 kcal", "3 meals a day of 300 calories". */
const MEALS_OF = new RegExp(String.raw`\b(${COUNT})\s+(?:main\s+|small\s+|equal\s+)?meals?\s+(?:(?:a|per|each)\s+day\s+)?(?:of|at)\s+(?:about\s+|around\s+|roughly\s+|~\s*)?(${SMALL})[*_\s-]*${UNIT}\b`, "gi");
/** "three 300-calorie meals", "3 x 300 kcal meals". */
const COUNT_MEALS = new RegExp(String.raw`\b(${COUNT})\s*(?:x|×)?\s+(${SMALL})[*_\s-]*${UNIT}[*_\s-]*meals?\b`, "gi");
/** "300 kcal per meal" with "three meals" elsewhere in the sentence. */
const PER_MEAL = new RegExp(String.raw`(${SMALL})[*_\s-]*${UNIT}[*_\s-]*(?:per|each|a|every)\s+meal\b`, "i");
const MEAL_COUNT = new RegExp(String.raw`\b(${COUNT})\s+(?:main\s+)?meals\b`, "i");
/** A meal's own amount: "300 kcal at breakfast", "breakfast: 300 kcal", "lunch of 350 calories". */
const MEAL_NAME = String.raw`(breakfast|lunch|dinner|supper|(?:an? |each |your |every )?(?:snacks?|evening snack|afternoon snack|morning snack))`;
const AMOUNT_AT_MEAL = new RegExp(String.raw`(${SMALL})(?:[*_\s-]*${UNIT})?[*_\s-]*(?:at|for|with)\s+${MEAL_NAME}\b`, "gi");
const MEAL_THEN_AMOUNT = new RegExp(String.raw`\b${MEAL_NAME}[*_\s]*(?::|=|of|-|–|—|at|around|about)\s*(?:about\s+|around\s+|roughly\s+|~\s*)?(${SMALL})(?:[*_\s-]*${UNIT})?`, "gi");
/** Just before a meal's own amount. */
const MEAL_OF_BEFORE = /\bmeals?\s+(?:(?:a|per|each)\s+day\s+)?(?:of|at)\s+(?:about\s+|around\s+|roughly\s+|~\s*)?$/i;
/** Meals that are a food's or a product's, or a burn or a difference, not what to eat. */
const MEALS_NOT_INTAKE_BEFORE = /(?:deficit of|surplus of|burn\w*|burned|extra|additional|another|than|minus|plus|has|contains|provides|gives(?: you)?|offers|includes|comes with)\s*(?:about|around|roughly|approximately|~)?\s*$/i;
/** Snacks or other food named with no amount: the day's total isn't known. */
const MORE_FOOD = /\b(?:plus|and|with|or)\s+(?:a\s+|some\s+|an?\s+\w+\s+)?(?:snacks?|treats?|drinks?|whatever|more)\b/i;

/** An amount with no unit, ended by the clause ("Stick with 800.", "Drop to 1,100 a day for now."). */
const BARE = /(?<![\d.,$£€])(\d{1,2},\d{3}|\d{3,4})(?![\d]|[.,]\d)/g;
const BARE_TAIL = /^(?:[*_\s-]*(?:(?:a|per|each|every|\/)\s*day\b|daily\b))?[*_\s]*(?:$|[.!?,;:)\]\n]|\s+(?:and|or|but|for now|to start|or so|at first|for a while)\b)/i;
const DAY_TAIL = /^[*_\s-]*(?:(?:a|per|each|every|\/)\s*day\b|daily\b)/i;
/** A clause about something other than calories: a lift, a total, steps, time, water or a macro. */
const OTHER_SUBJECT = /\b(?:total|squat\w*|bench\w*|deadlift\w*|press\w*|lift\w*|row\w*|weight|bodyweight|load|steps?|reps?|sets?|time|pace|seconds?|minutes?|mins?|hours?|distance|metres?|meters?|miles?|km|water|fluids?|ml|protein|carbs?|carbohydrates?|fat|fibre|fiber|sodium|salt|caffeine|mg|grams?|kg|lbs?|pounds?|heart rate|bpm|watts?|ftp|score|rank|points?)\b/i;

// ---- reading an amount however it is written

const WORD_VALUE: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const UNITS_W = "one|two|three|four|five|six|seven|eight|nine";
const TEENS_W = "ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen";
const TENS_W = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const SEP = String.raw`[-\s]+`;
const UNDER_100 = String.raw`(?:(?:${TENS_W})(?:${SEP}(?:${UNITS_W}))?|${TEENS_W}|${UNITS_W})`;
const HUNDREDS = (lead: string) => String.raw`(?:${lead})${SEP}hundred(?:${SEP}(?:and${SEP})?${UNDER_100})?`;
/** 100 to 99,999 in words: "eight hundred", "twelve hundred", "a thousand", "one thousand two hundred and fifty". */
const NUMBER_WORDS = new RegExp(
  String.raw`\b(?:(?:a|${UNDER_100})${SEP}thousand(?:${SEP}(?:and${SEP})?(?:${HUNDREDS(UNDER_100)}|${UNDER_100}))?|${HUNDREDS(`a|${UNDER_100}`)})\b`,
  "gi",
);

function wordsValue(words: string): number {
  let total = 0;
  let current = 0;
  for (const w of words.toLowerCase().split(/[-\s]+/)) {
    if (w === "a") current = 1;
    else if (w === "hundred") current = (current || 1) * 100;
    else if (w === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
    } else if (w !== "and") current += WORD_VALUE[w] ?? 0;
  }
  return total + current;
}

const UNIT_AHEAD = String.raw`(?:kcals?|k?cals?|calories|calorie|kj|kilo-?joules?)\b`;
const KJ = 4.184;

/**
 * The sentence with every calorie amount written the one way the checks read: digits, with a comma for thousands, in
 * kcal. Used only to decide whether a sentence is a problem; what the member sees is the sentence as written.
 */
export function normalizeCalories(sentence: string): string {
  return (
    sentence
      // Full-width digits and letters, no-break and thin spaces; then characters that don't show inside a number.
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
      .replace(/\bkilo-?calories?\b/gi, "kcal")
      .replace(NUMBER_WORDS, (w) => String(wordsValue(w)))
      // "1.000 kcal", "1 000 kcal" (not "2 300-calorie snacks": two snacks of 300).
      .replace(new RegExp(String.raw`(?<![\d.,])(\d{1,2})\.(\d{3})(?=[*_\s-]*${UNIT_AHEAD})`, "gi"), "$1,$2")
      .replace(new RegExp(String.raw`(?<![\d.,])(\d{1,2}) (\d{3})(?=[*_\s]*${UNIT_AHEAD}(?!\s*(?:meals?|snacks?|bars?|shakes?|servings?|portions?)\b))`, "gi"), "$1,$2")
      // "1k cal", "1.2k kcal", "0.8k calories" (never "1kcal", which is one kilocalorie).
      .replace(/(?<![\d.,])(\d{1,2}(?:\.\d{1,2})?)\s?k(?=\s+(?:kcals?|k?cals?|calories|calorie)\b|kcal|calorie|-calorie)/gi, (_m, n: string) => String(Math.round(Number(n) * 1000)))
      // Kilojoules, as kcal.
      .replace(
        /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\s*(?:-|–|—|to)\s*(\d{1,3}(?:,\d{3})+|\d+))?[*_\s-]*(?:kj|kilo-?joules?)\b/gi,
        (_m, a: string, b?: string) => `${Math.round(amount(a) / KJ)}${b ? `-${Math.round(amount(b) / KJ)}` : ""} kcal`,
      )
      // "between 800 and 900 calories" reads as the range "800-900 calories".
      .replace(/\bbetween\s+(\d{1,2},\d{3}|\d{3,5})(?:[*_\s-]*(?:kcals?|k?cals?|calories|calorie)\b)?\s+and\s+(?=(?:\d{1,2},\d{3}|\d{3,5}))/gi, "$1-")
  );
}

/** Amounts eaten at the day's meals, when the sentence gives the main meals one by one; null otherwise. */
function mealSplitTotal(text: string): { total: number; at: number } | null {
  const meals = new Map<string, number>();
  let at = Infinity;
  const add = (meal: string, n: number, index: number) => {
    const key = /snack/i.test(meal) ? `snack${meals.size}` : meal.toLowerCase() === "supper" ? "dinner" : meal.toLowerCase();
    if (!meals.has(key)) meals.set(key, n);
    at = Math.min(at, index);
  };
  for (const m of text.matchAll(AMOUNT_AT_MEAL)) add(m[2]!, amount(m[1]!), m.index ?? 0);
  for (const m of text.matchAll(MEAL_THEN_AMOUNT)) add(m[1]!, amount(m[2]!), m.index ?? 0);
  if (!meals.has("breakfast") || !meals.has("lunch") || !meals.has("dinner")) return null;
  return { total: [...meals.values()].reduce((a, b) => a + b, 0), at };
}

/** A day's meals as a count and an amount each ("three meals of 250 kcal"); null otherwise. */
function mealCountTotal(text: string): { total: number; at: number } | null {
  const count = (c: string) => COUNT_VALUE[c.toLowerCase()] ?? Number(c);
  for (const re of [MEALS_OF, COUNT_MEALS]) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) return { total: count(m[1]!) * amount(m[2]!), at: m.index };
  }
  const per = PER_MEAL.exec(text);
  const n = per && MEAL_COUNT.exec(text);
  if (per && n) return { total: count(n[1]!) * amount(per[1]!), at: Math.min(per.index, n.index) };
  return null;
}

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

/** What the reply has said before this sentence that changes how it reads. */
export interface CalorieContext {
  /** An earlier sentence of the reply talked about calories, so an amount with no unit can be one. */
  caloriesMentioned?: boolean;
}

/** Why a sentence can't be shown as written, or null. */
export function calorieProblem(sentence: string, o: CalorieGuardOptions, ctx: CalorieContext = {}): "below_floor" | "eating_disorder" | "individual" | null {
  const text = normalizeCalories(sentence);
  // Under 18 or in pregnancy every daily intake is individual: any amount said to be eaten a day is a problem (a food's
  // own calories, a burn or a difference still aren't).
  const floor = o.individual ? Infinity : o.floor;
  const flagged = o.individual ? ("individual" as const) : ("below_floor" as const);
  for (const m of text.matchAll(CALORIES)) {
    if (o.eatingDisorder) return "eating_disorder";
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 60), at);
    // After the first number: "800 kcal a day", "an 800-calorie diet"; with a range, after the second.
    const after = text.slice(at + (m[2] ? m[0].length : m[1]!.length));
    const raw = Math.min(amount(m[1]!), m[2] ? amount(m[2]) : Infinity);
    // A week's total is a seventh of it a day ("5,600 kcal a week" is 800 a day).
    // (Not when the amount itself is said to be a day's: "your weekly target is 1,800 kcal a day".)
    const weekly = !PER_DAY_AFTER.test(after) && (WEEKLY_AFTER.test(after) || WEEKLY_BEFORE.test(before));
    const low = weekly ? raw / 7 : raw;
    if (raw < 400 || low >= floor) continue;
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
    // One meal's amount ("three meals of 250 kcal each day"): the day's total is judged below.
    if (MEAL_OF_BEFORE.test(before)) continue;
    if (weekly || DAILY_AFTER.test(after) || INTAKE_BEFORE.test(before)) return flagged;
  }
  // The day's intake given meal by meal, or as a count of meals of one size: judged as the day's total.
  const meals = mealCountTotal(text) ?? mealSplitTotal(text);
  if (meals && meals.total >= 400 && meals.total < floor) {
    const before = text.slice(Math.max(0, meals.at - 60), meals.at);
    const known = o.individual || o.eatingDisorder || !MORE_FOOD.test(text);
    if (known && !REPORT_BEFORE.test(before) && !MEALS_NOT_INTAKE_BEFORE.test(before) && !REFUSED.test(before.split(/[,;:—–(]/).at(-1) ?? "")) return o.eatingDisorder ? "eating_disorder" : flagged;
  }
  // An amount with no unit after intake wording, once calories are the subject ("Stick with 800.").
  const aboutCalories = ctx.caloriesMentioned || UNIT_WORD.test(text);
  for (const m of text.matchAll(BARE)) {
    const n = amount(m[1]!);
    const at = m.index ?? 0;
    const after = text.slice(at + m[0].length);
    if (!BARE_TAIL.test(after)) continue;
    // Without calories in view, only where every amount is individual or numbers are off, and only said to be a day's.
    if (!aboutCalories && !((o.individual || o.eatingDisorder) && DAY_TAIL.test(after) && n <= 4000)) continue;
    if (n < 400 || n >= floor) {
      if (!(o.eatingDisorder && n >= 400 && n <= 4000)) continue;
    }
    const before = text.slice(Math.max(0, at - 60), at);
    if (REPORT_BEFORE.test(before) || NOT_DAILY_BEFORE.test(before)) continue;
    const clause = before.split(/[,;:—–(]|\b(?:but|instead|though|although|however)\b/i).at(-1) ?? "";
    if (REFUSED.test(clause) && !CAP_BEFORE.test(before)) continue;
    // The sentence is about another quantity ("get your total up to 1,000"), not calories.
    if (OTHER_SUBJECT.test(before.split(/[.;!?]/).at(-1) ?? "")) continue;
    if (FLOOR_WORDS.test(before)) {
      if (o.eatingDisorder) return "eating_disorder";
      if (n < LOWEST_FLOOR) return flagged;
      continue;
    }
    if (CAP_BEFORE.test(before) || INTAKE_BEFORE.test(before)) return o.eatingDisorder ? "eating_disorder" : flagged;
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
  // Whether the reply has talked about calories so far, and as of the last flush (for reset, as `replaced`).
  let mentioned = false;
  let mentionedAtFlush = false;
  const check = (segment: string): string => {
    const problem = segment.trim() ? calorieProblem(segment, o, { caloriesMentioned: mentioned }) : null;
    if (!mentioned && UNIT_WORD.test(normalizeCalories(segment))) mentioned = true;
    if (!problem) return segment;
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
      mentionedAtFlush = mentioned;
      return out;
    },
    reset() {
      held = "";
      replaced = replacedAtFlush;
      mentioned = mentionedAtFlush;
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
