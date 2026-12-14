/**
 * Automatic knowledge routing for the one Biblical AI assistant: which knowledge areas a question touches (often
 * several), so retrieval and guidance combine them. Members never choose a category and never see one.
 * Deterministic and local (no AI call, no cost; well under a millisecond), measured in tests/unit/biblical-ai-routing
 * and scripts/eval/routing-accuracy.ts against an independent test set:
 *
 * - a learned model (one logistic regression per area, routing-model.json, trained by scripts/routing/train-router.ts
 *   on an independent corpus) reads word stems, pairs of words, and the scores of the hand-written vocabulary in
 *   routing-lexicon.ts, so paraphrases, misspellings and context words count, not only exact keywords;
 * - every area whose probability reaches the threshold is included, the most likely first, so a question about
 *   several subjects gets all of them;
 * - a follow-up ("And in Greek?", "Has anyone found proof it happened?") carries over the areas of the conversation's
 *   earlier questions; a question on a new subject keeps none of them and is routed as if it were asked alone;
 * - with nothing recognised, the question goes to Scripture.
 *
 * Scripture is always retrieved whatever the areas; the areas add guidance and, for languages, original-language data.
 */
import { findReferences } from "@/lib/bible/find-references";
import type { CategoryId } from "./config";
import MODEL from "./routing-model.json";
import { AREAS, routingFeatures } from "./routing-features";
import { DUMMY_IT, RELATED_TO, pointsBack } from "./follow-up";
import { POINTING_PRONOUN, lexiconScores, words } from "./routing-lexicon";

export interface Route {
  /** Every area the question touches, most specific first. Never empty. */
  areas: CategoryId[];
  /** The main area (stored with a new conversation and in logs). */
  primary: CategoryId;
}

/**
 * An area is part of the question from this probability; a question with a single clear area also gets its second
 * most likely area from SECOND_AREA (a missing area loses its guidance, an extra one costs a few lines of it).
 * Chosen on the dev half of the independent test set only (scripts/eval/routing-accuracy.ts).
 */
export const AREA_THRESHOLD = 0.4;
const SECOND_AREA = 0.3;
/** Below this, no area is clear and the question goes to Scripture. */
const WEAK = 0.45;
/** How much of the last question's areas a follow-up keeps. A question on a new subject keeps none of them. */
const FOLLOW_UP_CARRY = 0.9;

const WEIGHTS = MODEL.weights as Record<CategoryId, Record<string, number>>;

/** The probability of each area for one question on its own, and for each part of a question with several. */
export function areaProbabilities(question: string): Record<CategoryId, number> {
  const p = partProbabilities(question);
  // "What's the backstory of the KJV, and is it more faithful to the Greek?": each part is read on its own too, so the
  // second subject isn't drowned out by the first.
  for (const part of questionParts(question)) {
    const q = partProbabilities(part);
    for (const a of AREAS) p[a] = Math.max(p[a], q[a]);
  }
  return p;
}

const PART_BREAK = /(?<=[?.!;])\s+|,?\s+(?:and|but|also|plus)\s+(?=(?:what|how|why|where|when|who|which|is|are|was|were|does|do|did|should|can|could|would|will)\b)/i;

/** The parts of a question that asks several things (only when there are several, each of three words or more). */
export function questionParts(question: string): string[] {
  const parts = question.split(PART_BREAK).map((s) => s.trim()).filter((s) => words(s).length >= 3);
  return parts.length > 1 ? parts : [];
}

function partProbabilities(question: string): Record<CategoryId, number> {
  const f = routingFeatures(question);
  const out = {} as Record<CategoryId, number>;
  for (const a of AREAS) {
    const w = WEIGHTS[a];
    let z = 0;
    for (const [k, v] of f) z += (w[k] ?? 0) * v;
    out[a] = 1 / (1 + Math.exp(-z));
  }
  return out;
}

function languageSignal(question: string): boolean {
  return lexiconScores(question).languages > 0 || /["“'‘][a-z]+["”'’]/i.test(question) || /\b(?:word|words|translat\w*|version\w*|kjv|niv|esv|nasb|bsb|literally)\b/i.test(question);
}

/**
 * Whether a question in a conversation follows up the one before it, for routing: it points back by follow-up.ts's
 * test (the one retrieval uses), or it is short (twelve words or fewer) and has a personal or demonstrative pronoun
 * ("Has anyone found proof it happened?", which that test misses) other than "it" as a dummy subject ("Is it wrong to
 * be cremated?").
 *
 * Phase 5, QC-1 (6 December 2026), measured on development data only (scripts/eval/routing-accuracy.ts --set dev, set
 * K, the retrieval development questions and phrases written for QC-1, each standalone question asked after seven
 * unrelated earlier questions). The rule before, "an opening such as why, is it or what if; twelve words or fewer with
 * any pronoun, possessives and "there" included; or four words or fewer", plus a small carry (0.3) of the earlier areas
 * for every other question, changed the areas of a question on its own subject in 28.6% of the pairs of the routing
 * development set's standalone questions, 37.7% of the retrieval development questions' and 4.7% of set K's, and gave
 * 27, 82 and 7 of those pairs original-language data ("What is grace?" after a question on chesed). This rule: 7.3%,
 * 2.9% and 0.8%, and 9, 11 and 0. Follow-ups keep their subject as before: 24 of the routing development set's 24, 9 of
 * K's 10, 11 of the earlier routing cases' 11. follow-up.ts's test alone would bring the changed pairs under 1%, but
 * loses 2 of those 24 follow-ups (below the 93% floor for follow-ups); the small carry kept no follow-up on any set.
 */
function followsUp(question: string): boolean {
  if (pointsBack(question)) return true;
  if (words(question).length > 12) return false;
  // A dummy "it" stands for nothing said before; "is it related to…" compares the earlier word with something.
  const own = question.replace(new RegExp(DUMMY_IT.source, "gi"), (m) => (RELATED_TO.test(m) ? m : " "));
  return POINTING_PRONOUN.test(own);
}

/**
 * The knowledge areas a question touches. `hint` (an optional area from a link or an older client) is included;
 * `previous` holds the conversation's earlier questions, oldest first, used to understand follow-ups.
 */
export function routeQuestion(question: string, opts: { passage?: string | null; hint?: CategoryId | null; previous?: string[] } = {}): Route {
  const p = areaProbabilities(question);
  const carried = new Set<CategoryId>();
  // A follow-up ("And in Greek?", "Why did he say that to the Pharisees when…") keeps the earlier question's areas.
  const followUp = Boolean(opts.previous?.length) && followsUp(question);
  if (followUp) {
    // The last earlier question's areas, that question itself read in its own context.
    const prev = opts.previous!.slice(-3);
    const last = routeQuestion(prev.at(-1)!, { previous: prev.slice(0, -1) }).areas;
    for (const a of last) {
      p[a] = Math.max(p[a], FOLLOW_UP_CARRY);
      carried.add(a);
    }
  }
  // Original-language data is retrieved only for a question that mentions a language, a word study, a quoted word or
  // a known original-language term (or is a follow-up in a conversation about one): "What does John 3:16 mean?" is about
  // the verse, not its Greek, however often "mean" appears in word-study questions. A longer question after a word study
  // that isn't a follow-up doesn't get original-language data (Phase 5, QC-1: "What does born again mean? My coworker
  // asked…" after a question on chesed did, and lost a key passage to it).
  if (!languageSignal(question) && !(followUp && carried.has("languages"))) p.languages = Math.min(p.languages, 0.1);
  const ranked = [...AREAS].sort((a, b) => p[b] - p[a]);
  let areas = ranked.filter((a) => p[a] >= AREA_THRESHOLD);
  // Nothing clear ("Tell me something"): Scripture.
  if (p[ranked[0]!] < WEAK) areas = ["scripture"];
  // A second area only for a real question, not a bare reference ("Romans 8:28") or a word or two.
  else if (areas.length === 1 && p[ranked[1]!] >= SECOND_AREA && words(question).length >= 4) areas.push(ranked[1]!);
  if (opts.hint && !areas.includes(opts.hint)) areas.unshift(opts.hint);
  // A named passage always brings its Scripture (retrieved regardless; this adds the reading guidance).
  if ((opts.passage || findReferences(question).length) && !areas.includes("scripture")) areas.push("scripture");
  return { areas, primary: areas[0]! };
}
