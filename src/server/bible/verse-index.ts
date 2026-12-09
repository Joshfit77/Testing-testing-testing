import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import type { ScriptureRef } from "@/lib/bible/reference";
import { normalizeText, stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { BIBLE_GIVEN_NAMES } from "./name-lists";

/**
 * A ranked full-text index over every verse of the BSB (66 books, 1,189 chapters), for Biblical AI retrieval. Built in
 * memory on first use (about half a second; a few MB) from the same files the reader uses, so it always matches the
 * text members see. BM25 ranking over stemmed words: rare words (names, places, distinctive terms) count for more than
 * common ones. Verses are then gathered into passages, so the model sees context, not isolated verses.
 */

interface BookFile {
  id: string;
  chapters: [number, string][][];
}

export interface VerseIndex {
  size: number;
  book: Uint8Array;
  chapter: Uint16Array;
  verse: Uint16Array;
  norm: string[];
  length: Uint16Array;
  avgLength: number;
  postings: Map<string, { ids: Int32Array; tf: Uint8Array }>;
  /** Verse id of each (book index, chapter)'s first verse, and its verse count. */
  chapterStart: Map<number, { first: number; count: number }>;
  id: Map<string, number>;
  /** Every word of the BSB, lower-cased. */
  words: Set<string>;
  /**
   * The names in the BSB, lower-cased: words it writes with a capital in the middle of a sentence and (almost) never
   * without one ("Moses", "Nazareth", "Sabbath", "Christ", and "LORD" and "God", which it writes small only for a
   * human master or an idol). A word the BSB writes both ways is not a name ("Your", "First", "King", "Spirit",
   * "Maker"), unless it is a given name people still bear ("Mark"). Known limit: "Lot" and "Ram" are left out.
   */
  proper: Set<string>;
  /**
   * Every word the BSB writes with a capital in the middle of a sentence at least once, lower-cased: the names above and
   * also titles and reverent pronouns ("King", "Spirit", "Rock", "Maker", "Your").
   */
  capitalised: Set<string>;
}

/** A word is a name when at most this share of its uses in the BSB is without a capital ("LORD" 2.3%, "Maker" 3.6%). */
const NAME_LOWER_CASE_SHARE = 0.03;

let built: VerseIndex | null = null;

const key = (b: number, c: number) => b * 1000 + c;

export function verseIndex(): VerseIndex {
  if (built) return built;
  const dir = path.join(process.cwd(), "public", "bible", "bsb", "books");
  const book: number[] = [];
  const chapter: number[] = [];
  const verse: number[] = [];
  const norm: string[] = [];
  const length: number[] = [];
  const lists = new Map<string, { ids: number[]; tf: number[] }>();
  const chapterStart = new Map<number, { first: number; count: number }>();
  const id = new Map<string, number>();
  const words = new Set<string>();
  // How often each word is written with a capital in the middle of a sentence, and how often without one.
  const capitals = new Map<string, number>();
  const smalls = new Map<string, number>();
  const count = (m: Map<string, number>, w: string) => m.set(w, (m.get(w) ?? 0) + 1);
  BIBLE_BOOKS.forEach((b, bi) => {
    const file = JSON.parse(readFileSync(path.join(dir, `${b.id}.json`), "utf8")) as BookFile;
    file.chapters.forEach((verses, ci) => {
      chapterStart.set(key(bi, ci + 1), { first: book.length, count: verses.length });
      for (const [v, text] of verses) {
        const n = book.length;
        const t = normalizeText(text);
        let end = -1;
        let headCapital = false;
        let headCounts = false;
        for (const m of text.matchAll(/[A-Za-z]+/g)) {
          const w = m[0];
          const lower = w.toLowerCase();
          words.add(lower);
          const capital = /^[A-Z]/.test(w);
          const joined = m.index === end + 1 && text[end] === "-";
          end = m.index + w.length;
          if (joined) {
            // A later part of a hyphenated name is as much a name as its first part ("Ben-hadad", "Kiriath-jearim").
            if (capital || headCapital) {
              if (capital || headCounts) count(capitals, lower);
            } else count(smalls, lower);
            continue;
          }
          headCapital = capital;
          // A capital after a word or a comma counts. One after a full stop, a colon, a quotation mark or at the start of
          // a verse or a line proves nothing: any word is written so there.
          headCounts = capital && /[a-z,]\s+$/.test(text.slice(Math.max(0, m.index - 3), m.index));
          if (!capital) count(smalls, lower);
          else if (headCounts) count(capitals, lower);
        }
        book.push(bi);
        chapter.push(ci + 1);
        verse.push(v);
        norm.push(` ${t} `);
        id.set(`${b.id} ${ci + 1}:${v}`, n);
        const counts = new Map<string, number>();
        let len = 0;
        for (const w of t.split(" ")) {
          if (!w || STOP_WORDS.has(w)) continue;
          const s = stem(w);
          if (s.length < 2) continue;
          len++;
          counts.set(s, (counts.get(s) ?? 0) + 1);
        }
        length.push(len);
        for (const [s, c] of counts) {
          let l = lists.get(s);
          if (!l) lists.set(s, (l = { ids: [], tf: [] }));
          l.ids.push(n);
          l.tf.push(Math.min(c, 255));
        }
      }
    });
  });
  const postings = new Map<string, { ids: Int32Array; tf: Uint8Array }>();
  for (const [s, l] of lists) postings.set(s, { ids: Int32Array.from(l.ids), tf: Uint8Array.from(l.tf) });
  const total = length.reduce((a, b) => a + b, 0);
  const proper = new Set<string>();
  for (const [w, n] of capitals) if (BIBLE_GIVEN_NAMES.has(w) || (smalls.get(w) ?? 0) <= NAME_LOWER_CASE_SHARE * (n + (smalls.get(w) ?? 0))) proper.add(w);
  built = {
    size: book.length,
    book: Uint8Array.from(book),
    chapter: Uint16Array.from(chapter),
    verse: Uint16Array.from(verse),
    norm,
    length: Uint16Array.from(length),
    avgLength: total / book.length,
    postings,
    chapterStart,
    id,
    words,
    proper,
    capitalised: new Set(capitals.keys()),
  };
  return built;
}

/** Inverse document frequency of a stem (0 when it never occurs). */
export function idf(s: string): number {
  const ix = verseIndex();
  const df = ix.postings.get(s)?.ids.length ?? 0;
  return df ? Math.log(1 + (ix.size - df + 0.5) / (df + 0.5)) : 0;
}

/**
 * How distinctive a word stem is in the BSB, 0–1: 1 for words in 30 verses or fewer ("melchizedek", "propitiation"),
 * falling toward 0.15 for the commonest ("god", "people"). A word the BSB never uses (modern wording) counts 0.7.
 */
export function distinctiveness(s: string): number {
  const ix = verseIndex();
  const df = ix.postings.get(s)?.ids.length ?? 0;
  if (!df) return 0.7;
  return Math.max(0.15, Math.min(1, Math.log(ix.size / df) / Math.log(ix.size / 30)));
}

/** How many verses a stem occurs in. */
export function documentFrequency(s: string): number {
  return verseIndex().postings.get(s)?.ids.length ?? 0;
}

export interface ScoredVerses {
  scores: Float32Array;
  touched: number[];
  /** Distinct query stems matched per verse (for a coordination bonus). */
  matched: Uint8Array;
}

/**
 * BM25 over a weighted query (stem → weight). Verses matching several distinct query concepts get a bonus, so a verse
 * with "Jacob" and "wrestled" outranks one with "Jacob" alone. `phrases` (normalized, two or more words) found
 * verbatim in a verse add to its score.
 */
export function scoreVerses(query: Map<string, number>, phrases: string[] = []): ScoredVerses {
  const ix = verseIndex();
  const k1 = 1.2;
  const b = 0.4;
  const scores = new Float32Array(ix.size);
  const matched = new Uint8Array(ix.size);
  const touched: number[] = [];
  for (const [s, w] of query) {
    const p = ix.postings.get(s);
    if (!p || w <= 0) continue;
    const df = p.ids.length;
    const weight = w * Math.log(1 + (ix.size - df + 0.5) / (df + 0.5));
    for (let i = 0; i < p.ids.length; i++) {
      const n = p.ids[i]!;
      const tf = p.tf[i]!;
      if (scores[n] === 0) touched.push(n);
      scores[n] = scores[n]! + (weight * (tf * (k1 + 1))) / (tf + k1 * (1 - b + (b * ix.length[n]!) / ix.avgLength));
      if (matched[n]! < 255) matched[n] = matched[n]! + 1;
    }
  }
  for (const n of touched) {
    const m = matched[n]!;
    if (m > 1) scores[n] = scores[n]! * (1 + 0.35 * (m - 1));
    for (const ph of phrases) if (ix.norm[n]!.includes(` ${ph} `)) scores[n] = scores[n]! + 4;
  }
  return { scores, touched, matched };
}

export interface ScoredPassage {
  ref: ScriptureRef;
  score: number;
  /** The highest-scoring verse in the passage. */
  peak: number;
}

/**
 * Gathers scored verses into passages: the best chapters (by their strongest verses), and in each the window of up to
 * `width` verses with the most weight, trimmed to the scoring verses plus `context` verses either side.
 */
export function bestPassages(sv: ScoredVerses, opts: { chapters: number; width: number; context: number; exclude?: Set<number> }): ScoredPassage[] {
  const ix = verseIndex();
  const byChapter = new Map<number, number[]>();
  for (const n of sv.touched) {
    if (opts.exclude?.has(n)) continue;
    const k = key(ix.book[n]!, ix.chapter[n]!);
    let l = byChapter.get(k);
    if (!l) byChapter.set(k, (l = []));
    l.push(n);
  }
  const ranked = [...byChapter.entries()]
    .map(([k, ids]) => {
      const top = ids.map((n) => sv.scores[n]!).sort((a, b) => b - a);
      return { k, ids, score: top[0]! + 0.5 * (top[1] ?? 0) + 0.25 * (top[2] ?? 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.chapters);
  const out: ScoredPassage[] = [];
  for (const ch of ranked) {
    const start = ix.chapterStart.get(ch.k)!;
    const s = (i: number) => sv.scores[start.first + i] ?? 0;
    // Best window of `width` verses by total score.
    let best = 0;
    let bestSum = -1;
    let sum = 0;
    for (let i = 0; i < start.count; i++) {
      sum += s(i);
      if (i >= opts.width) sum -= s(i - opts.width);
      if (sum > bestSum) {
        bestSum = sum;
        best = Math.max(0, i - opts.width + 1);
      }
    }
    let lo = best;
    let hi = Math.min(start.count - 1, best + opts.width - 1);
    while (lo < hi && s(lo) === 0) lo++;
    while (hi > lo && s(hi) === 0) hi--;
    lo = Math.max(0, lo - opts.context);
    hi = Math.min(start.count - 1, hi + opts.context);
    let peak = start.first + lo;
    for (let i = lo; i <= hi; i++) if (s(i) > sv.scores[peak]!) peak = start.first + i;
    const first = start.first + lo;
    const last = start.first + hi;
    out.push({
      ref: { bookId: BIBLE_BOOKS[ix.book[first]!]!.id, chapter: ix.chapter[first]!, verseStart: ix.verse[first]!, ...(last !== first ? { verseEnd: ix.verse[last]! } : {}) },
      score: ch.score,
      peak,
    });
  }
  return out;
}

/** The verse ids a reference covers (empty if it isn't in the BSB). */
export function verseIds(ref: ScriptureRef): number[] {
  const ix = verseIndex();
  const bi = BIBLE_BOOKS.findIndex((b) => b.id === ref.bookId);
  if (bi < 0) return [];
  const out: number[] = [];
  const lastChapter = ref.chapterEnd ?? ref.chapter;
  for (let c = ref.chapter; c <= lastChapter; c++) {
    const st = ix.chapterStart.get(key(bi, c));
    if (!st) continue;
    for (let i = 0; i < st.count; i++) {
      const n = st.first + i;
      const v = ix.verse[n]!;
      if (c === ref.chapter && ref.verseStart !== undefined && v < ref.verseStart) continue;
      if (c === lastChapter && ref.verseEnd !== undefined && v > ref.verseEnd) continue;
      if (c === lastChapter && ref.verseEnd === undefined && ref.chapterEnd === undefined && ref.verseStart !== undefined && v > ref.verseStart) continue;
      out.push(n);
    }
  }
  return out;
}

/** The reference of a verse id. */
export function refOf(n: number): ScriptureRef {
  const ix = verseIndex();
  return { bookId: BIBLE_BOOKS[ix.book[n]!]!.id, chapter: ix.chapter[n]!, verseStart: ix.verse[n]! };
}

/** The verse id of a book/chapter/verse, or null. */
export function idOf(bookId: string, chapter: number, verse: number): number | null {
  return verseIndex().id.get(`${bookId} ${chapter}:${verse}`) ?? null;
}

/** Number of verses in a chapter (0 if none). */
export function chapterLength(bookId: string, chapter: number): number {
  const bi = BIBLE_BOOKS.findIndex((b) => b.id === bookId);
  return verseIndex().chapterStart.get(key(bi, chapter))?.count ?? 0;
}

/**
 * Where a member quotes a verse by its words without naming it ("is it betrayal if I tell? proverbs says a gossip
 * betrays a confidence"): what follows Scripture, a book of the Bible or a speaker in it and "says", "teaches", "tells
 * us" (or "it is written"). Phase 5, Stage V (C-29): that question was answered without Proverbs 11:13, the verse it
 * quotes (from another translation: the BSB has "A gossip reveals a secret, but a trustworthy person keeps a
 * confidence"), so the answer could not show what the verse is about. Members quote many translations, so the match is
 * on words, not wording: the verse holding most of the quotation's words, when few verses hold that many.
 */
const QUOTE_SPEAKERS = ["the bible", "bible", "scripture", "scriptures", "the word", "god's word", "the verse", "a verse", "that verse", "this verse", "the passage", "jesus", "christ", "paul", "peter", "moses", "david", "solomon", "god", "the lord"];
let quoteCue: RegExp | null = null;
function quoteCueRe(): RegExp {
  const books = BIBLE_BOOKS.map((b) => b.name.toLowerCase());
  const speakers = [...QUOTE_SPEAKERS, ...books, "psalm", "proverb"].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return (quoteCue ??= new RegExp(String.raw`(?:\b(${speakers.join("|")})\s+(?:also\s+)?(?:says|said|teaches|tells us|states|commands|warns)\b|\bit is written)[:,]?\s+(?:that\s+)?["“]?([^.?!;\n"“”]+)`, "gi"));
}
/** The fewest words of a quotation, not on the stop list, that can pick out a verse; and the share of them it must hold. */
const MIN_QUOTE_WORDS = 2;
const QUOTE_SHARE = 2 / 3;
/** A quotation whose words more verses than this hold equally is too general to pick one out ("God is love"). */
const MAX_QUOTE_VERSES = 3;
const QUOTE_SPAN_WORDS = 16;

/** The verses a member quotes by their words (see quoteCueRe), at most one per quotation, first quoted first. */
export function versesQuoted(text: string): ScriptureRef[] {
  const ix = verseIndex();
  const found: number[] = [];
  for (const m of text.matchAll(quoteCueRe())) {
    const speaker = m[1]?.toLowerCase().replace(/s$/, "");
    const book = speaker ? BIBLE_BOOKS.findIndex((b) => { const n = b.name.toLowerCase(); return n === speaker || n.replace(/s$/, "") === speaker; }) : -1;
    const stems = [...new Set(normalizeText(m[2]!).split(" ").slice(0, QUOTE_SPAN_WORDS).filter((w) => w && !STOP_WORDS.has(w)).map(stem).filter((s) => s.length >= 2 && ix.postings.has(s)))];
    if (stems.length < MIN_QUOTE_WORDS) continue;
    const held = new Map<number, { n: number; weight: number }>();
    for (const s of stems) {
      const w = idf(s);
      for (const n of ix.postings.get(s)!.ids) {
        if (book >= 0 && ix.book[n] !== book) continue;
        const h = held.get(n) ?? { n: 0, weight: 0 };
        held.set(n, { n: h.n + 1, weight: h.weight + w });
      }
    }
    const most = Math.max(0, ...[...held.values()].map((h) => h.n));
    if (most < Math.max(MIN_QUOTE_WORDS, Math.ceil(QUOTE_SHARE * stems.length))) continue;
    const best = [...held.entries()].filter(([, h]) => h.n === most).sort((a, b) => b[1].weight - a[1].weight);
    // Too general, or two verses hold the same words (a saying given twice, as Deuteronomy 8:3 and Matthew 4:4, or two
    // different sayings, as "hates divorce" in Deuteronomy 24:3 and Malachi 2:16): none is picked out.
    if (best.length > MAX_QUOTE_VERSES || (best.length > 1 && best[1]![1].weight === best[0]![1].weight) || found.includes(best[0]![0])) continue;
    found.push(best[0]![0]);
  }
  return found.map(refOf);
}
