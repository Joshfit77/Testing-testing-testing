/**
 * One coach, no category to choose (Phase 4, section 3). The member types anything; the server decides whether the
 * message asks for a new training program to be drafted (then, if their plan includes it, the coach drafts a
 * structured program for them to review before anything is saved) or is anything else (the coach answers in chat,
 * where it can still read their data and suggest changes for them to confirm).
 *
 * Pure and deterministic (no model call). Measured against labelled sets written before it
 * (tests/fixtures/coach-intent): the development set it was tuned on and a held-out set it never saw
 * (tests/unit/coach-intent.test.ts, docs/phase-4/COACH-INTENT-SETS.md). When it says no to a real program request, the
 * chat coach still helps and can point to drafting; when it wrongly says yes, the member gets a draft to review, never
 * a change to their training.
 */

/** Something to train with over several sessions. */
const PROGRAM_NOUN = /\b(program|programme|programs|plan|split|routine|block|cycle|mesocycle|regimen)\b/;
/** "16 week marathon build", "half marathon build". */
const BUILD_NOUN = /\b(marathon|race|\d+[- ]?(?:week|wk)s?) build\b/;
/** Asking for something to be made: the verb comes before the program noun, within a few words ("build me a 4 day
 * split"), so "is a 3 day split enough to build muscle?" is not a request. */
const DRAFT_VERB = "(?:design|build|make|create|write|draft|generate|devise|put together|come up with|map out|set me up|give me|plan out)";
const NOUN_WORDS = "(?:program|programme|plan|split|routine|block|cycle|mesocycle|regimen|build)";
const DRAFT_REQUEST = new RegExp(`\\b${DRAFT_VERB}\\b(?:\\s+[\\w'/-]+){0,8}?\\s+${NOUN_WORDS}\\b`);
/** Asking for a new one in so many words. */
const WANT_NEW = /\b(?:i need|i want|i'd like|i would like|need|want)\s+(?:a|an)\s+(?:new\s+)?(?:[\w-]+\s+){0,4}(program|programme|plan|split|routine|block)\b|\bnew (program|programme|plan|split|routine|training plan|block)\b/;
/** Replacing the whole current program counts as a new draft (it is reviewed before anything changes). */
const REDO_VERB = /\b(redo|rebuild|overhaul|restructure|rework|rewrite)\b/;
/** "plan my training", "plan out my next 8 weeks". */
const PLAN_MY_TRAINING = /\bplan (?:out )?my (?:training|next \d+ weeks|week of training|weeks)\b/;
const PROGRAM_VERB = /\b(?:can you |could you |please )?program (?:me|a|an|my next|something)\b/;
/** Food, not training. */
const NUTRITION = /\b(meal|meals|dinner|lunch|breakfast|snack|snacks|grocery|groceries|recipe|recipes|macros|diet|eat|eating)\b/;
const TRAINING_NOUN = /\b(program|programme|split|routine|training|workout|lifting|running)\b/;
/** A change to the member's current program (a proposal the coach can suggest in chat). */
const MY_PROGRAM = /\bmy (?:current |existing |\w+ )?(program|programme|plan|split|routine)\b/;
const ADJUST = /\b(harder|easier|shorter|longer|lighter|heavier|less|more|swap|add|remove|change|adjust|tweak|edit|update|modify|lower|reduce|increase|deload)\b/;

/** Does this message ask the coach to draft a new training program? */
export function detectProgramRequest(message: string): boolean {
  const text = message.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  if (!text) return false;
  if (NUTRITION.test(text) && !TRAINING_NOUN.test(text)) return false;
  // "program" used as a verb: "program me something", "can you program a 6 week cut".
  if (PLAN_MY_TRAINING.test(text) || PROGRAM_VERB.test(text)) return true;
  if (!PROGRAM_NOUN.test(text) && !BUILD_NOUN.test(text)) return false;
  if (REDO_VERB.test(text)) return true;
  // "make my bench program harder", "add a deload week to my program": a change, not a new program.
  if (MY_PROGRAM.test(text) && ADJUST.test(text) && !/\bnew\b|\bfrom scratch\b/.test(text)) return false;
  return DRAFT_REQUEST.test(text) || WANT_NEW.test(text);
}
