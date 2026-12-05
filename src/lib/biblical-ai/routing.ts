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
 *   earlier questions; a question with its own clear subject keeps only a little of them;
 * - with nothing recognised, the question goes to Scripture.
 *
 * Scripture is always retrieved whatever the areas; the areas add guidance and, for languages, original-language data.
 */
import { findReferences } from "@/lib/bible/ai";
import type { CategoryId } from "./config";
import MODEL from "./routing-model.json";
import { AREAS, routingFeatures } from "./routing-features";
import { pointsBack } from "./follow-up";
import { FOLLOW_UP_START, PRONOUN, lexiconScores, words } from "./routing-lexicon";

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
/** How much of the last question's areas a follow-up keeps: a clear follow-up, and any later question. */
const FOLLOW_UP_CARRY = 0.9;
const CONTEXT_CARRY = 0.3;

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

function isFollowUp(question: string): boolean {
  const n = words(question).length;
  return FOLLOW_UP_START.test(question.trim()) || (n <= 12 && PRONOUN.test(question)) || n <= 4;
}

/**
 * The knowledge areas a question touches. `hint` (an optional area from a link or an older client) is included;
 * `previous` holds the conversation's earlier questions, oldest first, used to understand follow-ups.
 */
export function routeQuestion(question: string, opts: { passage?: string | null; hint?: CategoryId | null; previous?: string[] } = {}): Route {
  const p = areaProbabilities(question);
  const carried = new Set<CategoryId>();
  // A follow-up by the router's own test (short, or opening as follow-ups do) or by follow-up.ts (a longer question
  // that points back: "Why did he say that to the Pharisees when…").
  const followUp = Boolean(opts.previous?.length) && (isFollowUp(question) || pointsBack(question));
  if (opts.previous?.length) {
    const carry = followUp ? FOLLOW_UP_CARRY : CONTEXT_CARRY;
    // The last earlier question counts most; one before it less. Each is itself read in its own context.
    const prev = opts.previous.slice(-3);
    const last = routeQuestion(prev.at(-1)!, { previous: prev.slice(0, -1) }).areas;
    for (const a of last) {
      p[a] = Math.max(p[a], carry);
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
