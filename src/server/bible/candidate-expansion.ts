import "server-only";
import { findBook } from "@/lib/bible/books";
import { parseCompactReference } from "@/lib/bible/original-languages";
import { parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { normalizeText, stem } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS, type Topic } from "@/lib/biblical-ai/topic-index";
import { crossReferences } from "./original-languages";
import { questionDistinctiveness } from "./question-vocabulary";
import { chapterLength, documentFrequency, refOf, verseIds, verseIndex } from "./verse-index";

/*
 * Second-stage candidates for Biblical AI retrieval, and how they are ranked together (Phase 5, retrieval round 2).
 *
 * Measured on the development set before this round: of the passages given to the model, the curated topic passages
 * were key passages 19.5% of the time, the full-text search passages 1.5% and the cross references 2.8%, and 205 of the
 * 384 key passages missed came from a book that nothing retrieved. The last places of a question's budget went to the
 * least likely passages. This module puts several independent sources of candidates beside the search, and ranks them
 * together (weighted reciprocal rank fusion), so that a passage several sources point to, or that the most reliable
 * source ranks high, takes those places:
 *
 * - `topicNeighbours`: the passages the curated index lists together with the passages already chosen (co-membership:
 *   a passage that stands with them in several topics is likely on the same subject);
 * - `nameChapters`: for a person, people or place of the Bible the question names ("Herod", "the Samaritans"), the
 *   chapters that speak of them most, so their story is reachable wherever it is told;
 * - the topics' further passages, the curated passages matched one by one and the search, supplied by the caller;
 * - `crossReferenceConsensus`: for a question that names no passage, the cross references the chosen passages point to
 *   together, and those another source also proposes, rather than those of the first passage alone.
 *
 * Everything here is the app's own data (the BSB and the curated index). Nothing is fetched, and nothing is added to
 * the budget: these candidates only compete for places that weaker candidates had.
 */

/** One ranked list of candidates and how much a place in it counts (its source's measured reliability). */
export interface RankedList {
  name: string;
  weight: number;
  refs: ScriptureRef[];
}

export interface FusedCandidate {
  ref: ScriptureRef;
  score: number;
  /** The lists that proposed it (or a passage overlapping it). */
  from: string[];
}

/** Reciprocal rank fusion constant: how quickly a place further down a list counts for less. */
export const FUSION_RANK_CONSTANT = 3;

/**
 * Weighted reciprocal rank fusion: each list adds weight / (rank + FUSION_RANK_CONSTANT) to each of its candidates.
 * Candidates that share a verse are one candidate (the first proposed keeps its verses), so two sources pointing to the
 * same passage in different cuts reinforce each other. Verses in `exclude` (already chosen) are not proposed again. At
 * most `perBook` candidates are kept from one book, so a question with several subjects is not given one book only.
 */
export function fuseCandidates(lists: RankedList[], opts: { exclude?: ReadonlySet<number>; perBook?: number; max?: number; depth?: number } = {}): FusedCandidate[] {
  const owner = new Map<number, number>();
  const out: { ref: ScriptureRef; score: number; from: Set<string> }[] = [];
  const depth = opts.depth ?? 15;
  for (const list of lists) {
    if (list.weight <= 0) continue;
    const seen = new Set<number>();
    let rank = 0;
    for (const ref of list.refs) {
      if (rank >= depth) break;
      const ids = verseIds(ref);
      if (!ids.length || ids.every((n) => opts.exclude?.has(n))) continue;
      let at = -1;
      for (const n of ids) {
        const o = owner.get(n);
        if (o !== undefined) {
          at = o;
          break;
        }
      }
      if (at < 0) {
        at = out.length;
        out.push({ ref, score: 0, from: new Set() });
      }
      for (const n of ids) if (!owner.has(n)) owner.set(n, at);
      if (seen.has(at)) continue;
      seen.add(at);
      out[at]!.score += list.weight / (rank + FUSION_RANK_CONSTANT);
      out[at]!.from.add(list.name);
      rank++;
    }
  }
  const sorted = out.filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  const perBook = new Map<string, number>();
  const kept: FusedCandidate[] = [];
  for (const c of sorted) {
    const n = perBook.get(c.ref.bookId) ?? 0;
    if (opts.perBook !== undefined && n >= opts.perBook) continue;
    perBook.set(c.ref.bookId, n + 1);
    kept.push({ ref: c.ref, score: c.score, from: [...c.from] });
    if (opts.max !== undefined && kept.length >= opts.max) break;
  }
  return kept;
}

// ── Co-membership in the curated index ─────────────────────────────────────────────────────────────────────────────

interface Listed {
  topic: Topic;
  refs: ScriptureRef[];
  ids: number[][];
}
let listed: Listed[] | null = null;
/** Each verse id → the topics (indexes into `listed`) whose passages include it. */
let topicsOfVerse: Map<number, number[]> | null = null;

function index(topics: readonly Topic[]): { listed: Listed[]; topicsOfVerse: Map<number, number[]> } {
  if (listed && topicsOfVerse && topics === TOPICS) return { listed, topicsOfVerse };
  const l: Listed[] = [];
  const byVerse = new Map<number, number[]>();
  topics.forEach((topic, ti) => {
    const refs = topic.passages.map((p) => parseReference(p)).filter((r): r is ScriptureRef => Boolean(r));
    const ids = refs.map((r) => verseIds(r));
    l.push({ topic, refs, ids });
    for (const n of new Set(ids.flat())) {
      const t = byVerse.get(n);
      if (t) t.push(ti);
      else byVerse.set(n, [ti]);
    }
  });
  if (topics === TOPICS) {
    listed = l;
    topicsOfVerse = byVerse;
  }
  return { listed: l, topicsOfVerse: byVerse };
}

/**
 * The curated passages listed together with the `anchors` (verse ids of passages already chosen), best first. A
 * passage scores, for each topic that lists it beside an anchor, the share of that topic's passages that are anchors:
 * a short topic most of whose passages were chosen says more than a long one that shares a single passage with them.
 * Book overviews are left out (they list a book's landmarks, not one subject). Passages that overlap an anchor or a
 * verse in `exclude` are not proposed.
 */
export function topicNeighbours(anchors: ReadonlySet<number>, opts: { exclude?: ReadonlySet<number>; max?: number; topics?: readonly Topic[] } = {}): ScriptureRef[] {
  if (!anchors.size) return [];
  const { listed: l, topicsOfVerse: byVerse } = index(opts.topics ?? TOPICS);
  const topicHits = new Map<number, number>();
  // How many of each topic's passages hold an anchor.
  const touched = new Set<number>();
  for (const n of anchors) for (const ti of byVerse.get(n) ?? []) touched.add(ti);
  for (const ti of touched) {
    const t = l[ti]!;
    if (t.topic.group === "Book overview") continue;
    const hits = t.ids.filter((ids) => ids.some((n) => anchors.has(n))).length;
    if (hits) topicHits.set(ti, hits);
  }
  const score = new Map<string, { ref: ScriptureRef; s: number; first: number }>();
  let order = 0;
  for (const [ti, hits] of [...topicHits.entries()].sort((a, b) => b[1] / l[b[0]]!.refs.length - a[1] / l[a[0]]!.refs.length)) {
    const t = l[ti]!;
    t.refs.forEach((ref, k) => {
      const ids = t.ids[k]!;
      if (ids.some((n) => anchors.has(n) || opts.exclude?.has(n))) return;
      const key = `${ref.bookId} ${ref.chapter}:${ref.verseStart ?? ""}-${ref.chapterEnd ?? ""}:${ref.verseEnd ?? ""}`;
      const e = score.get(key) ?? { ref, s: 0, first: order++ };
      // Earlier passages in a topic's list are its more central ones.
      e.s += (hits / t.refs.length) * (1 / (1 + 0.1 * k));
      score.set(key, e);
    });
  }
  return [...score.values()]
    .sort((a, b) => b.s - a.s || a.first - b.first)
    .slice(0, opts.max ?? 15)
    .map((e) => e.ref);
}

// ── People and places of the Bible named in the question ───────────────────────────────────────────────────────────

/** Names of God, and names too common to point anywhere in particular. */
const NOT_A_SUBJECT = new Set(["god", "lord", "jesus", "christ", "messiah", "spirit", "father", "son", "israel", "bible", "amen", "hallelujah", "sabbath"]);
/** A name in more verses than this is everywhere (Moses, David, Jerusalem): the search and the topics handle it. */
export const MAX_NAME_VERSES = 160;
/**
 * A name common in members' questions is how they speak, not whom they ask about: "Christian", "Greek", "Hebrew" (and
 * "John" as often the Gospel as the man). Below this distinctiveness among the routing training questions it is left out.
 */
const MIN_NAME_DISTINCTIVENESS = 0.6;

/**
 * For each person, people or place of the Bible the question names (a word the BSB writes as a name, in two to
 * MAX_NAME_VERSES verses, not the name of a book and not common in members' questions), the chapters that mention it
 * most, each as the few verses around the mention there that best matches the question (`score`, by verse id; with
 * nothing to go on, the first mention). The names
 * come in the order the question gives them, their chapters interleaved, so a question about two people gets both.
 */
export function nameChapters(question: string, opts: { score?: ArrayLike<number> | null; max?: number; perName?: number } = {}): ScriptureRef[] {
  const ix = verseIndex();
  const names: string[] = [];
  for (const w of normalizeText(question).split(" ")) {
    // Short words are more often something else ("ai", "ish"); the name of a book is usually the book ("Matthew and Luke
    // give different family trees"), which the references, the search and the book overviews handle.
    const s = stem(w);
    // "the Herods", "the Samaritans": the BSB's name in another form.
    if (w.length < 4 || NOT_A_SUBJECT.has(w) || !(ix.proper.has(w) || ix.proper.has(s)) || findBook(w)) continue;
    const df = documentFrequency(s);
    // A name in a single verse is more likely a word of today that happens to be one ("Admin").
    if (df < 2 || df > MAX_NAME_VERSES || names.includes(s) || questionDistinctiveness(s) < MIN_NAME_DISTINCTIVENESS) continue;
    names.push(s);
  }
  const perName = names.map((s) => {
    const p = ix.postings.get(s)!;
    const chapters = new Map<string, number[]>();
    for (const n of p.ids) {
      const r = refOf(n);
      const k = `${r.bookId} ${r.chapter}`;
      const l = chapters.get(k);
      if (l) l.push(n);
      else chapters.set(k, [n]);
    }
    // The chapters that mention them most, wherever they are: Barnabas's story is all in Acts, the Herods' is spread
    // over four books. (One chapter per book, tried first, lost most of a story told in one book.)
    const out: ScriptureRef[] = [];
    for (const [, ids] of [...chapters.entries()].sort((a, b) => b[1].length - a[1].length || a[1][0]! - b[1][0]!)) {
      const best = opts.score ? ids.reduce((a, b) => ((opts.score![b] ?? 0) > (opts.score![a] ?? 0) ? b : a), ids[0]!) : ids[0]!;
      const r = refOf(best);
      const len = chapterLength(r.bookId, r.chapter);
      out.push({ bookId: r.bookId, chapter: r.chapter, verseStart: Math.max(1, r.verseStart! - 1), verseEnd: Math.min(len, r.verseStart! + 2) });
      if (out.length >= (opts.perName ?? 4)) break;
    }
    return out;
  });
  const out: ScriptureRef[] = [];
  for (let k = 0; k < Math.max(0, ...perName.map((l) => l.length)); k++) for (const l of perName) if (l[k]) out.push(l[k]!);
  return out.slice(0, opts.max ?? 8);
}

// ── Cross references the chosen passages agree on ──────────────────────────────────────────────────────────────────

/** How much more a cross reference counts when another source also proposes it. */
export const CROSS_REFERENCE_SUPPORT = 3;

/**
 * The cross references of `from` (the passages chosen for a question), best first: each link adds less the further
 * down its verse's list it stands (the most-voted first), so a passage several chosen passages point to comes first; one
 * that overlaps a verse in `support` (proposed by another source) counts CROSS_REFERENCE_SUPPORT times more. Before
 * this, a question that named no passage was given the cross references of its first passage only, which were key
 * passages 2.2% of the time on the development set.
 */
export function crossReferenceConsensus(from: ScriptureRef[], opts: { support?: ReadonlySet<number>; exclude?: ReadonlySet<number>; versesPer?: number; max?: number } = {}): ScriptureRef[] {
  const scored = new Map<string, { ref: ScriptureRef; s: number; first: number }>();
  let order = 0;
  for (const ref of from) {
    for (const n of verseIds(ref).slice(0, opts.versesPer ?? 6)) {
      const v = refOf(n);
      crossReferences(v.bookId, v.chapter, v.verseStart!).forEach((x, rank) => {
        const t = parseCompactReference(x);
        if (!t) return;
        const ids = verseIds(t);
        if (!ids.length || ids.some((k) => opts.exclude?.has(k))) return;
        const e = scored.get(x) ?? { ref: t, s: 0, first: order++ };
        e.s += 1 / (1 + 0.3 * rank);
        scored.set(x, e);
      });
    }
  }
  const support = opts.support;
  return [...scored.values()]
    .map((e) => ({ ...e, s: e.s * (support && verseIds(e.ref).some((k) => support.has(k)) ? CROSS_REFERENCE_SUPPORT : 1) }))
    .sort((a, b) => b.s - a.s || a.first - b.first)
    .slice(0, opts.max ?? 12)
    .map((e) => e.ref);
}
