/**
 * One coach, no category to choose (Phase 4, section 3). The member types anything; the server decides whether the
 * message asks for a new training program to be drafted (then, if their plan includes it, the coach drafts a
 * structured program for them to review before anything is saved) or is anything else (the coach answers in chat,
 * where it can still read their data and suggest changes for them to confirm).
 *
 * Pure and deterministic (no model call). Measured against labelled sets written before it
 * (tests/fixtures/coach-intent): the development set it was tuned on and a held-out set it never saw
 * (tests/unit/coach-intent.test.ts, docs/phase-4/COACH-INTENT-SETS.md). Phase 5's independent development set
 * (tests/fixtures/coach-phase5/intent-development.json) found it missing 24 of 40 requests, for general reasons it now
 * handles: misspelt program words ("programm", "routeen", "schedual"), contractions without apostrophes and text
 * shorthand ("id like", "u", "pls"), more ways of asking ("put a plan together", "do me a routine", "whip up", "set up
 * a template", "give us", "the next one" after a finished block, "something I can follow", "map out the next couple
 * of months", "what should I be doing each day"), a request with no verb ("workout plan for a knackered dad please"),
 * and "I don't want a new plan". When it says no to a real program request, the
 * chat coach still helps and can point to drafting; when it wrongly says yes, the member gets a draft to review, never
 * a change to their training.
 */
import { PROTECTED_WORDS } from "@/lib/safety/protected-words";
import { editDistance } from "@/lib/safety/vocabulary";

/** Words a misspelling is corrected to. Only these: a typed word that is close to none of them is left alone. */
const PROGRAM_WORDS = ["program", "programme", "routine", "schedule", "template", "regimen", "periodise", "periodize"];
/** Real words close to one of them, never corrected. */
const NOT_TYPOS = new Set(["programs", "programmes", "programmed", "programmer", "routines", "routing", "routed", "scheduled", "schedules", "scheduler", "templates", "templated", "regimens", "regiment", "regiments", "periodised", "periodized"]);

/**
 * The program word a misspelt word stands for, or null. One edit (a swap of two neighbouring letters counts as one)
 * with the same first letter; two edits for words of seven letters or more that share the first three letters
 * ("routeen", "schedual"). Never a real word.
 */
function programWordFor(word: string): string | null {
  if (word.length < 5 || PROGRAM_WORDS.includes(word) || NOT_TYPOS.has(word) || PROTECTED_WORDS.has(word)) return null;
  for (const w of PROGRAM_WORDS) {
    if (word[0] !== w[0]) continue;
    const max = w.length >= 7 && word.slice(0, 3) === w.slice(0, 3) ? 2 : 1;
    if (editDistance(word, w, max) <= max) return w;
  }
  return null;
}

/** Text shorthand and contractions typed without an apostrophe. "id" alone is a word; "id like" is not. */
const SHORTHAND: [RegExp, string][] = [
  [/\bid like\b/g, "i'd like"],
  [/\bim\b/g, "i'm"],
  [/\bive\b/g, "i've"],
  [/\bdont\b/g, "don't"],
  [/\bu\b/g, "you"],
  [/\bur\b/g, "your"],
  [/\bpl[sz]\b/g, "please"],
  [/\bwanna\b/g, "want to"],
  [/\bwip up\b/g, "whip up"],
  // "spilt" is a word, but a training split is what a coach is asked for; not when something is spilt.
  [/\bspilt\b(?! (?:my|the|some|it|on|all|over|milk|coffee|tea|water|drink|shake|protein|everywhere)\b)/g, "split"],
];

/** Lower-cased, apostrophes and spaces made plain, shorthand written out, program words spelt correctly. */
export function normalizeIntentText(message: string): string {
  let text = message.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  for (const [re, to] of SHORTHAND) text = text.replace(re, to);
  return text.replace(/[a-z]+/g, (w) => programWordFor(w) ?? w);
}

/** Something to train with over several sessions. */
const PROGRAM_NOUN = /\b(program|programme|programs|plan|split|routine|block|cycle|mesocycle|regimen|schedule|template|timetable)\b/;
/** "16 week marathon build", "half marathon build". */
const BUILD_NOUN = /\b(marathon|race|\d+[- ]?(?:week|wk)s?) build\b/;
/** Asking for something to be made: the verb comes before the program noun, within a few words ("build me a 4 day
 * split"), so "is a 3 day split enough to build muscle?" is not a request. */
const DRAFT_VERB =
  "(?:design|build|make|create|write|draft|generate|devise|put together|come up with|map out|lay out|set me up|set up|sort me out|give me|give us|make us|write us|do me|do us|whip up|knock up|plan out)";
const NOUN_WORDS = "(?:program|programme|plan|split|routine|block|cycle|mesocycle|regimen|build|schedule|template|timetable)";
const DRAFT_REQUEST = new RegExp(`\\b${DRAFT_VERB}\\b(?:\\s+[\\w'/-]+){0,8}?\\s+${NOUN_WORDS}\\b`);
/** "can you build me the next one", "give me a completely new one", when the message is about a program. */
const DRAFT_ONE = new RegExp(`\\b${DRAFT_VERB}\\b(?:\\s+[\\w'/-]+){0,4}?\\s+(?:next|new|another|different|fresh) one\\b`);
/** "put a plan together for me", "put something together I can follow". */
const PUT_TOGETHER = /\bput ((?:[\w'/-]+ ){1,6}?)together\b/;
/** Something to keep to over time, asked for with a drafting verb: "make me something to follow". */
const SOMETHING_TO_FOLLOW = /\bsomething\b(?:\s+[\w'/-]+){0,4}?\s+(?:to|i can|i could|we can|for me to) (?:actually )?(?:follow|stick (?:to|with)|work through)\b/;
const ASKS_TO_MAKE = new RegExp(`\\b(?:${DRAFT_VERB.slice(3, -1)}|put|sort)\\b`);
/** Planning a stretch of time: "map out the next couple of months", "periodise my next 16 weeks". */
const PLAN_A_STRETCH =
  /\b(?:map out|plan out|plan|lay out|periodi[sz]e|programme|program|structure|organi[sz]e)\b (?:for me )?(?:my |the |our )?(?:next|coming|following) (?:\d+|few|couple of|two|three|four|five|six|eight|ten|twelve|sixteen) ?(?:weeks|months)\b/;
/** What to do day by day: "tell me what to do monday to friday", "what should I be doing each day". */
const DAY_BY_DAY =
  /\bwhat (?:to do|(?:should|do) i (?:be )?(?:do|doing)|i should (?:be )?(?:do|doing))\b(?:\s+[\w'?]+){0,3}?\s+(?:each|every) (?:day|week)\b|\bwhat to do (?:monday|mon) to (?:friday|fri|saturday|sunday)\b/;
/** The thing itself, asked for politely with no verb: "workout plan for a knackered dad please". Only words that mean
 * several sessions: "abs routine please, 10 mins" is one workout. */
const NOUN_FIRST = /^(?:(?:a|an|new) )?(?:[\w-]+ ){0,3}?(?:plan|program|programme|split|schedule)\b(?: for\b|,|\.| please\b)/;
/** Asking for a new one in so many words; the words between say what kind ("a 4 day upper lower split"), not what it is
 * from or for ("a deload week from my program"). */
const WANT_NEW =
  /\b(?:i need|i want|i'd like|i would like|need|want)\s+(?:a|an)\s+(?:new\s+)?(?:(?!(?:from|on|in|of|than|at|with)\b)[\w-]+\s+){0,4}(program|programme|plan|split|routine|block|schedule|template)\b|\b(?:a|another) new (program|programme|plan|split|routine|training plan|block)\b(?! (?:in|from) the app\b)(?=.*\b(?:please|for me|can you|could you|would you|i need|i want|i'd like)\b)|\bnew (program|programme|plan|split|routine|training plan|block) (?:please|for me)\b/;
/** "I don't want a whole new plan", "not looking for a new program". */
const NOT_WANTED = /\b(?:don't|do not|doesn't|not|no) (?:want|need|asking for|looking for|after)\b(?:\s+[\w'-]+){0,3}?\s+(?:program|programme|plan|split|routine|block)\b/;
/** Replacing the whole current program counts as a new draft (it is reviewed before anything changes). */
const REDO_VERB = /\b(redo|rebuild|overhaul|restructure|rework|rewrite)\b/;
/** "plan my training", "plan out my next 8 weeks". */
const PLAN_MY_TRAINING = /\bplan (?:out )?my (?:training|next \d+ weeks|week of training|weeks)\b/;
const PROGRAM_VERB = /\b(?:can you |could you |please )?program (?:me|a|an|my next|something)\b/;
/** Food, not training. */
const NUTRITION = /\b(meal|meals|dinner|lunch|breakfast|snack|snacks|grocery|groceries|recipe|recipes|macros|diet|eat|eating)\b/;
const TRAINING_NOUN = /\b(program|programme|split|routine|training|workout|lifting|running|strength|gym)\b/;
/** A change to the member's current program (a proposal the coach can suggest in chat). */
const MY_PROGRAM = /\bmy (?:current |existing |\w+ )?(program|programme|plan|split|routine)\b/;
const ADJUST = /\b(harder|easier|shorter|longer|lighter|heavier|less|more|swap|add|remove|change|adjust|tweak|edit|update|modify|lower|reduce|increase|deload)\b/;

/** Does this message ask the coach to draft a new training program? */
export function detectProgramRequest(message: string): boolean {
  const text = normalizeIntentText(message);
  if (!text) return false;
  if (NUTRITION.test(text) && !TRAINING_NOUN.test(text)) return false;
  if (NOT_WANTED.test(text)) return false;
  // "program" used as a verb: "program me something", "can you program a 6 week cut".
  if (PLAN_MY_TRAINING.test(text) || PROGRAM_VERB.test(text) || PLAN_A_STRETCH.test(text) || DAY_BY_DAY.test(text)) return true;
  if (SOMETHING_TO_FOLLOW.test(text) && ASKS_TO_MAKE.test(text)) return true;
  const put = PUT_TOGETHER.exec(text);
  if (put && (new RegExp(`\\b${NOUN_WORDS}\\b|\\bsomething\\b`).test(put[1]!))) return true;
  if (!PROGRAM_NOUN.test(text) && !BUILD_NOUN.test(text)) return false;
  if (REDO_VERB.test(text)) return true;
  // "make my bench program harder", "add a deload week to my program": a change, not a new program.
  if (MY_PROGRAM.test(text) && ADJUST.test(text) && !/\bnew\b|\bfrom scratch\b|\bnext one\b/.test(text)) return false;
  if (NOUN_FIRST.test(text) && /\bplease\b/.test(text)) return true;
  return DRAFT_REQUEST.test(text) || DRAFT_ONE.test(text) || WANT_NEW.test(text);
}
