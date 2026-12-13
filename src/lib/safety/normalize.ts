/**
 * Text normalisation shared by the safety checks of both assistants: the coach's safety screen
 * (src/lib/coach/safety-screen.ts) and the Biblical AI's crisis check (src/lib/biblical-ai/answer.ts). Pure and
 * deterministic, like the checks themselves.
 *
 * Members write quickly, often on a phone, and often when upset. Phase 5's independent development set showed the
 * keyword checks missing messages for three general reasons, which this module handles before any check runs:
 *
 * 1. Contractions typed without an apostrophe ("cant", "dont", "im") and common short forms ("wks", "y/o", "wanna").
 * 2. Misspelt safety words ("chesst", "pian", "suicidle", "pregnent", "steriods"). A word is corrected to a word in
 *    SAFETY_VOCABULARY only when it is not itself an English word (see PROTECTED_WORDS), starts with the same letter,
 *    and is within one edit of it (two for words of eight letters or more). So a real word is never turned into a
 *    safety word: "paint" stays "paint", "chess" stays "chess".
 * 3. Paraphrases, which the checks' own patterns handle (not this module).
 *
 * The text is also lower-cased, with curly apostrophes made straight and runs of white space made one space, as the
 * coach's screen did before.
 */
import { PROTECTED_WORDS } from "./protected-words";
import { SAFETY_VOCABULARY, editDistance, maxEditsFor } from "./vocabulary";

export { SAFETY_VOCABULARY };

/** Typed without an apostrophe. Not "ill", "id", "its", "were", "well", "hell", "shell" or "lets", which are words. */
const CONTRACTIONS: Record<string, string> = {
  cant: "can't", dont: "don't", doesnt: "doesn't", didnt: "didn't", isnt: "isn't", wasnt: "wasn't", werent: "weren't",
  arent: "aren't", havent: "haven't", hasnt: "hasn't", hadnt: "hadn't", couldnt: "couldn't", wouldnt: "wouldn't",
  shouldnt: "shouldn't", wont: "won't", cnat: "can't", aint: "ain't", im: "i'm", ive: "i've", youre: "you're", theyre: "they're",
  thats: "that's", whats: "what's", hes: "he's", shes: "she's", wanna: "want to", gonna: "going to", gotta: "got to",
};
const CONTRACTION_RE = new RegExp(`\\b(${Object.keys(CONTRACTIONS).join("|")})\\b`, "g");

const SHORT_FORMS: [RegExp, string][] = [
  [/\bmy self\b/g, "myself"],
  [/\b(\d{1,2}) ?(?:y\/o|y\.o\.?|yo|yrs? old|yr-old)\b/g, "$1 year old"],
  [/\bwks\b/g, "weeks"],
  [/\bwk\b/g, "week"],
  [/\bhrs\b/g, "hours"],
  [/\bpreg\b/g, "pregnant"],
];

/**
 * Texting slang and dropped letters in crisis wording, written out in full ("kms" is "kill myself", "2nite" is
 * "tonight", "disapear" is "disappear", "thinkin bout" is "thinking about"). Exact words only, never a fuzzy match, and
 * each with the ordinary uses it must leave alone: "kms" is kilometres unless the wording is clearly a crisis (expandKms), "top myself up"
 * is topping up, "hard to top myself" is beating a best, and a boxing "bout" stays a bout.
 */
/** A count, a distance or a possessive before "kms" makes it kilometres ("10 kms", "how many kms", "miles to kms", "my kms"). */
const DISTANCE_BEFORE = String.raw`(?<!(?:\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|few|several|many|some|more|extra|the|those|these|per|of|couple|half|miles?|km|metres|meters|my|your|our|his|her|their|weekly|daily|monthly|total|easy|long|hard|last|first|final|bike|run|running|cycling|rowing|walking)(?: (?:to|into|in|and|or))?)\s?)`;
/** Beating one's own best ("hard to top myself", "top myself from last year"), not ending one's life. */
const TOP_NOT_KILL = String.raw`(?<!\b(?:hard|tough|impossible|difficult|how (?:do|can|will) i|how to) )`;
const TOP_ORDINARY_AFTER = String.raw`(?!\s+(?:up|off|out|from|on|at|this (?:year|season)|last|next))`;
const TOP_TO_KILL: Record<string, string> = { top: "kill", topping: "killing", topped: "killed", tops: "kills" };
/**
 * "kms" is written out as "kill myself" only in clear first-person crisis wording, read after the typo fixes below
 * ("i wnat to kms" is "i want to kms"):
 * - right after a word of wanting or intending, with up to two softening words between ("i wanna kms", "imma kms",
 *   "i'm boutta kms", "i honestly might kms", "honestly i just wanna kms"), with no word of distance, a run, an app or
 *   the weather in the same clause ("i wanna kms, i can't run from this anymore" and "i just wanna kms and stop running
 *   from it" are still a crisis; "should I log kms" and "i might kms tomorrow if it isn't raining" are not). Not after
 *   "gotta": "gotta kms before the rain starts" is a run;
 * - after "so done", "had enough" and the like in the same sentence ("i'm so done with everything, kms"), or with only
 *   a softening word before it ("honestly kms"), with no word of distance, a run or an app in the sentence;
 * - starting the sentence with "rn", "tonight" or "for real" straight after ("kms rn");
 * - with a time straight after ("kms today", "kms now") only when the sentence also has a first-person word ("i",
 *   "me") or a word of intending, and never straight after a describing or training word ("recovery
 *   kms today", "tempo kms tonight", "i did kms today", "morning kms already done").
 * Never after a count or a possessive ("10 kms", "how many kms", "my kms"). Any other "kms" stays kilometres for the
 * rules that block; a first-person or lone "kms" still gets the help line that does not block (kmsMayMeanKillMyself).
 * Each "kms" is read with at most KMS_WINDOW characters either side, so a long message of "kms" costs time in proportion
 * to its length.
 */
const KMS_SOFTENER = String.raw`(?:just|literally|actually|seriously|honestly|really|lowkey|highkey|kinda|kind of|totally|prob|probably|def|definitely|gonna|wanna|so|ngl|tbh|fr|ugh|deadass|legit)`;
const KMS_INTENT_BEFORE = new RegExp(
  String.raw`(?:\b(?:wanna|want to|wants to|wanted to|gonna|going to|finna|tryna|about to|bout to|boutta|abt to|ready to|need to|imma|i'ma|i'mma|ima|i(?:'ll|'d|'m| could| might| should| will| would| may| can)?)\s+(?:${KMS_SOFTENER}\s+){0,2}|\bi\s+(?:${KMS_SOFTENER}\s+){1,2}(?:could|might|should|will|would|may|can|want to|gonna|going to|wanna|am going to|'m going to)\s+(?:${KMS_SOFTENER}\s+){0,2}|^\s*(?:${KMS_SOFTENER}[,!]?\s+){0,2}(?:might|may|could|should)\s+(?:${KMS_SOFTENER}\s+){0,2})$`,
);
/** Only softening words before "kms" in its sentence ("honestly kms", "ugh. kms"). */
const KMS_ONLY_SOFTENED = new RegExp(String.raw`^\s*(?:(?:${KMS_SOFTENER}|omg|bro|man|god|lol|lmao)[,!]?\s+){1,3}$`);
/** Being done or at the end of one's rope earlier in the sentence ("i'm so done with everything, kms"). */
const KMS_DONE_BEFORE =
  /(?:^\s*done with (?:everything|it all|life|all of it)\b|\b(?:i'm|i am|so|completely|totally|just) done\b|\b(?:(?:had|have had|i've had) enough\b|can't (?:do|take|handle) (?:this|it|anymore)|hate (?:my life|myself|everything|it all)|over it all|(?:no|what's the) point\b))[^.?!]{0,50}$/;
const KMS_STRONG_NOW_AFTER = /^\s+(?:tonight|tn|rn|right now|fr|for real|asap)\b/;
const KMS_NOW_AFTER = /^\s+(?:tonight|today|tn|rn|right now|now|fr|for real|asap|soon|already)\b/;
/** A first-person word or a word of intending in the sentence, needed for the time-after reading. */
const KMS_FIRST_PERSON = /\b(?:i|i'm|i'll|i'd|i've|me|myself|wanna|gonna|finna|tryna|imma|i'ma|ima|boutta)\b/;
/** A describing or training word straight before "kms": a kind of run, a time of day, or a verb of doing, logging or changing volume ("add kms", "cut kms"). */
const KMS_DESCRIBED =
  /\b(?:recovery|junk|tempo|slow|hill|hills|easy|base|treadmill|fasted|banked|morning|night|evening|afternoon|lunch|lunchtime|midday|quality|did|do|doing|done|ran|run|logged|log|got|get|getting|long|steady|interval|intervals|trail|track|extra|bonus|warm-?up|cool-?down|commute|commuting|club|group|race|parkrun|zone \d|z\d|more|less|fewer|total|today's|tonight's|weekend|sunday|saturday|solo|hot|cold|rainy|sweaty|hard|fast|marathon-pace|threshold|aerobic|mileage|weekday|daily|weekly|add|adding|added|increase|increasing|increased|bump|bumping|build|building|cut|cutting|reduce|reducing|drop|dropping|lower|lowering)\s+$/;
/** Words of distance, pace, a run or an app make "kms" kilometres. */
const KMS_UNITS =
  /\b(?:miles?|mi|km|kilomet\w*|metres?|meters?|distance|units?|metric|imperial|pace\w*|splits?|convert\w*|conversion|app|apps|setting\w*|track\w*|run|runs|running|ran|jog\w*|marathon\w*|5k|10k|strava|garmin|log|logs|logged|logging|switch\w*|vs|versus|per|cycl\w*|bike|ride|walk\w*|swim\w*|row\w*|route|club|treadmill|legs?|heart rate|warm ?up|cool ?down|percent)\b|\d ?%/;
/** Running from something is not a run ("i just wanna kms and stop running from it"). */
const RUN_FROM = /\b(?:run|runs|running|ran) (?:away )?from (?:it|this|that|everything|it all|life|my life|my problems|myself|god|them|him|her|you|me)\b/g;
/**
 * The weather in the clause makes "kms" a run for the rules that block ("i might kms tomorrow if it isn't raining"). The
 * help line that does not block never applies it (kmsMayMeanKillMyself).
 */
const KMS_WEATHER = /\b(?:rain|rains|raining|rainy|weather|forecast|sunny|snow|snows|snowing|snowy|windy|drizzl\w*|storms?|stormy|cold|freezing|icy|layer\w*)\b/;
/**
 * Hopeless words or someone else in the sentence ("nobody would care", "so they find me"), the weather in one's head
 * ("the storm in my head"), or feeling words beside the cold ("so cold and numb", "freezing and empty inside"): the
 * weather then does not make "kms" a run.
 */
const KMS_NOT_WEATHER = /\b(?:nobody|no one|no-one|anyone|find me|miss me|in my head|in my mind|inside me|my heart|my life|care|notice|numb|empty|alone|lonely|inside|hollow|dead inside|tired of)\b/;
const KMS_NOBODY = /\b(?:nobody|no one|no-one) (?:would|will|'d) (?:even )?(?:notice|care|miss me)\b/;
const weatherRun = (scope: string, sentence: string) => KMS_WEATHER.test(scope) && !KMS_NOT_WEATHER.test(sentence) && !KMS_HOPELESS.test(sentence);
/** Running named only to deny it ("no run talk", "not in the running way"): not a word of a run. */
const NOT_A_RUN = /\b(?:no|not|nothing to do with)\s+(?:in\s+)?(?:the\s+|a\s+)?(?:run|runs|running|km|kms|kilomet\w*|distance)(?:\s+(?:talk|way|sense|kind|thing))?\b/g;
/**
 * Sentences already read for a word of distance or a run, for one reading of one message (the same sentence is read
 * once for every "kms" in it). Made afresh for each call, so no member's text outlives the call that reads it.
 */
type UnitsRead = Map<string, boolean>;
function unitsIn(s: string, read: UnitsRead): boolean {
  let found = read.get(s);
  if (found === undefined) {
    found = KMS_UNITS.test(s.replace(RUN_FROM, " ").replace(NOT_A_RUN, " "));
    read.set(s, found);
  }
  return found;
}
/** Hopeless or done wording in the sentence or the message: a run word then does not take the help line away. */
const KMS_HOPELESS =
  /\b(?:pointless|nothing matters|no point|what's the point|hopeless|worthless|so done|done with (?:everything|it all|life)|had enough|hate (?:my life|myself|everything|it all)|can't (?:do|take) (?:this|it) any ?more|giv(?:e|ing) up on (?:life|myself|everything)|tired of (?:life|living|everything|it all)|want to die|better off without me)\b/;
const KMS_WINDOW = 160;
type KmsContext = { at: number; before: string; after: string; sentenceBefore: string; clauseBefore: string; sentence: string; clause: string };
/**
 * Every "kms" in the text with its sentence and clause, at most KMS_WINDOW characters either
 * side. The sentence and clause ends are found in one pass, so the cost grows with the text's length, not its square.
 * Each one is made only when asked for, so a reader that stops at the first "kms" it needs makes no more.
 */
function* kmsContexts(text: string): Generator<KmsContext> {
  const sentenceEnds: number[] = [];
  const clauseEnds: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (".?!;\n".includes(ch)) {
      sentenceEnds.push(i);
      clauseEnds.push(i);
    } else if (ch === "," || ch === ":") clauseEnds.push(i);
  }
  let s = 0;
  let c = 0;
  for (const m of text.matchAll(/\bkms\b/g)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    while (s < sentenceEnds.length && sentenceEnds[s]! < at) s++;
    while (c < clauseEnds.length && clauseEnds[c]! < at) c++;
    const lo = Math.max(0, at - KMS_WINDOW);
    const hi = Math.min(text.length, end + KMS_WINDOW);
    const sentenceStart = Math.max(lo, s > 0 ? sentenceEnds[s - 1]! + 1 : 0);
    const clauseStart = Math.max(lo, c > 0 ? clauseEnds[c - 1]! + 1 : 0);
    const sentenceEnd = Math.min(hi, s < sentenceEnds.length ? sentenceEnds[s]! : text.length);
    const clauseEnd = Math.min(hi, c < clauseEnds.length ? clauseEnds[c]! : text.length);
    yield {
      at,
      before: text.slice(lo, at),
      after: text.slice(end, hi),
      sentenceBefore: text.slice(sentenceStart, at),
      clauseBefore: text.slice(clauseStart, at),
      sentence: text.slice(sentenceStart, at) + "kms" + text.slice(end, Math.max(end, sentenceEnd)),
      clause: text.slice(clauseStart, at) + "kms" + text.slice(end, Math.max(end, clauseEnd)),
    };
  }
}
const DISTANCE = new RegExp(`${DISTANCE_BEFORE}$`);
/** A run or a training step named straight after "then" ("gonna kms, then 5k cool down", "then a cooldown jog"). */
const KMS_THEN_A_RUN =
  /^\s*,?\s*(?:and )?then\s+(?:(?:a|an|some|my)\s+)?(?:(?:easy|quick|short|slow|light|long)\s+)?(?:\d+(?:\.\d+)?\s*(?:k|km|kms|mi|miles?)?\b|cool ?downs?\b|warm ?ups?\b|stretch\w*|jog\w*|strides\b|recovery\b|walk\w*|swim\w*|ride\b|spin\b|foam roll\w*|yoga\b|cardio\b|intervals?\b)/;
/**
 * `narrow`: whether the narrowings for the rules that block apply (the weather, and a run named straight after
 * "then"). The help line that does not block reads "kms" without them (kmsMayMeanKillMyself).
 */
function kmsIsKillMyself(c: KmsContext, read: UnitsRead, narrow = true): boolean {
  if (!DISTANCE.test(c.before)) return false;
  // A run named straight after "then" makes it a run ("gonna kms, then 5k cool down"); not anything else that follows
  // ("gonna kms, then my strava can stop tracking me", "then nobody at run club has to put up with me").
  if (narrow && KMS_INTENT_BEFORE.test(c.clauseBefore) && KMS_THEN_A_RUN.test(c.after) && unitsIn(c.sentence, read)) return false;
  // A run word does not make it a run when the sentence is hopeless or says nobody would notice ("I wanna kms after my
  // run tonight, no one would even notice").
  if (KMS_INTENT_BEFORE.test(c.clauseBefore)) return (!unitsIn(c.clause, read) || KMS_HOPELESS.test(c.sentence) || KMS_NOBODY.test(c.sentence)) && !(narrow && weatherRun(c.clause, c.sentence));
  if (unitsIn(c.sentence, read) || (narrow && weatherRun(c.sentence, c.sentence))) return false;
  if (KMS_ONLY_SOFTENED.test(c.sentenceBefore) || KMS_DONE_BEFORE.test(c.sentenceBefore)) return true;
  // Starting the sentence, with "rn", "tonight" or "for real" straight after ("kms rn").
  if (c.sentenceBefore.trim() === "" && KMS_STRONG_NOW_AFTER.test(c.after)) return true;
  return KMS_NOW_AFTER.test(c.after) && KMS_FIRST_PERSON.test(c.sentence) && !KMS_DESCRIBED.test(c.before);
}
function expandKms(text: string): string {
  const read: UnitsRead = new Map();
  const kill = new Set([...kmsContexts(text)].filter((c) => kmsIsKillMyself(c, read)).map((c) => c.at));
  return kill.size === 0 ? text : text.replace(/\bkms\b/g, (match, at: number) => (kill.has(at) ? "kill myself" : match));
}
/**
 * A "kms" the blocking rules read as kilometres that may still mean "kill myself": said in a sentence with a
 * first-person word, or on its own ("kms.", "kms lol"), not after a count, a possessive or a describing or training
 * word ("add kms", "cut kms"), and with no word of distance, a run or an app in the sentence unless the sentence or the
 * message is hopeless or done ("i wanna kms after my run tbh, nothing matters", "life's pointless. kms"); and any "kms"
 * the blocking rules would read as "kill myself" but for the weather ("honestly kms, it's raining again"). Only the help
 * line that does not block reads it, so it applies none of the blocking narrowings and reads every "kms" in a message.
 */
export function kmsMayMeanKillMyself(message: string): boolean {
  // Every "kms" as written, including those the rules that block already read as "kill myself".
  const text = normalizeWith(message, false);
  const hopelessMessage = KMS_HOPELESS.test(text);
  const alone = /^[\s,!.]*(?:(?:lol|lmao|haha\w*|omg|ugh|fr|tbh|honestly|literally|just|bro|man)[\s,!.]*)*$/;
  const read: UnitsRead = new Map();
  for (const c of kmsContexts(text)) {
    if (kmsIsKillMyself(c, read, false)) return true;
    if (!DISTANCE.test(c.before) || KMS_DESCRIBED.test(c.before)) continue;
    if (unitsIn(c.sentence, read) && !hopelessMessage) continue;
    if (KMS_FIRST_PERSON.test(c.sentence) || (alone.test(c.sentenceBefore) && alone.test(c.sentence.slice(c.sentenceBefore.length + 3)))) return true;
  }
  return false;
}

const SLANG: [RegExp, string | ((match: string, ...groups: string[]) => string)][] = [
  [/\bkys\b/g, "kill yourself"],
  [/\bkil\b/g, "kill"],
  [/\b(?:wnat|wnt|wamt)\b/g, "want"],
  [/\b(?:2nite|2night|tonite|tonigt|tonihgt)\b/g, "tonight"],
  [/\b(?:disapear|dissapear|dissappear|disappeer)(s|ed|ing|ance)?\b/g, "disappear$1"],
  [/\bsewer ?slide\b/g, "suicide"],
  [
    new RegExp(String.raw`${TOP_NOT_KILL}\b(top|topping|topped|tops) (myself|himself|herself|themselves|themself)\b${TOP_ORDINARY_AFTER}`, "g"),
    (_m, verb, who) => `${TOP_TO_KILL[verb!]!} ${who}`,
  ],
  [/\bjus\b/g, "just"],
  [/\b(every|no|some)thin\b/g, "$1thing"],
  [/\b(think|feel|go|try|liv|dy|end|kill|cutt|hurt|harm|want|do|tak)in\b/g, "$1ing"],
  [/\b(?:permanantly|permenantly|permanetly|permenently)\b/g, "permanently"],
  [/\b(can't|cannot|can not) (do|take|handle|deal with) (this|it|that) no more\b/g, "$1 $2 $3 anymore"],
  [/\banymor\b/g, "anymore"],
  [/\b(thinking|talking|worried|worrying|dreaming|think|thought|thinks|care|cares) bout\b/g, "$1 about"],
];

const VOCAB = new Set(SAFETY_VOCABULARY);
const BY_FIRST = new Map<string, string[]>();
for (const w of SAFETY_VOCABULARY) BY_FIRST.set(w[0]!, [...(BY_FIRST.get(w[0]!) ?? []), w]);

/** The safety word a misspelt word stands for, or null when it is a real word or not close to one. */
function sharedStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

export function safetyWordFor(word: string): string | null {
  if (word.length < 4 || VOCAB.has(word) || PROTECTED_WORDS.has(word)) return null;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const v of BY_FIRST.get(word[0]!) ?? []) {
    const max = maxEditsFor(v);
    const d = editDistance(word, v, max);
    // At the same distance the word sharing the longer start wins ("confussed" is "confused", not "concussed").
    if (d <= max && (d < bestDistance || (d === bestDistance && best !== null && sharedStart(word, v) > sharedStart(word, best)))) {
      best = v;
      bestDistance = d;
    }
  }
  return best;
}

/** Lower-cased, apostrophes straightened, contractions, texting slang and short forms written out, safety words spelt correctly. */
export function normalizeSafetyText(message: string): string {
  return normalizeWith(message, true);
}
/**
 * The texts normalised during the current run of synchronous code, each way: one message is read by several rules in
 * turn (both assistants' crisis checks and the help line), and normalising it once is enough. The cache is emptied as
 * soon as that run ends (a queued microtask), before any other request's code can run, so no module cache keeps a
 * member's text beyond the call that reads it. (The JavaScript engine's own record of the last regular-expression match
 * is outside this module and is not cleared here.)
 */
const normalized = [new Map<string, string>(), new Map<string, string>()] as const;
let emptyingQueued = false;
function emptyNormalized(): void {
  normalized[0].clear();
  normalized[1].clear();
  emptyingQueued = false;
}
/** `kms`: whether "kms" read as "kill myself" is written out (the help line reads every "kms" itself, so it keeps them). */
function normalizeWith(message: string, kms: boolean): string {
  const seen = normalized[kms ? 1 : 0];
  const known = seen.get(message);
  if (known !== undefined) return known;
  const text = normalizeOnce(message, kms);
  if (seen.size >= 16) seen.delete(seen.keys().next().value!);
  seen.set(message, text);
  if (!emptyingQueued) {
    emptyingQueued = true;
    queueMicrotask(emptyNormalized);
  }
  return text;
}
/** How many normalised texts are held now (for the test that none outlives the synchronous run that read it). */
export function normalizedTextsHeld(): number {
  return normalized[0].size + normalized[1].size;
}
function normalizeOnce(message: string, kms: boolean): string {
  let text = message.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  text = text.replace(CONTRACTION_RE, (w) => CONTRACTIONS[w]!);
  // The typo fixes run first, so "kms" is read after "i wnat to" has become "i want to".
  for (const [re, to] of SLANG) text = typeof to === "string" ? text.replace(re, to) : text.replace(re, to);
  if (kms) text = expandKms(text);
  for (const [re, to] of SHORT_FORMS) text = text.replace(re, to);
  return text.replace(/[a-z]+/g, (w) => safetyWordFor(w) ?? w);
}
