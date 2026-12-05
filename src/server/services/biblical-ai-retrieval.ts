import "server-only";
import { findBook } from "@/lib/bible/books";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { parseCompactReference, strongsIn } from "@/lib/bible/original-languages";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import type { PromptDocument, PromptPassage, PromptWord } from "@/lib/biblical-ai/prompt";
import type { SourceDocument } from "@/lib/biblical-ai/answer";
import { findScriptureReferences, normalizeReferenceText } from "@/lib/biblical-ai/references";
import { EATING_CARE_WITHHELD, needsEatingCare } from "@/lib/biblical-ai/care";
import { findReferences } from "@/lib/bible/ai";
import { expandStem, normalizeText, stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { AFTER, BEFORE, CHAPTER_N, NEXT, PARALLEL, pointsBack, VERSE_N } from "@/lib/biblical-ai/follow-up";
import { matchTopics, rankTopics } from "@/lib/biblical-ai/topic-match";
import { centrality, spread } from "@/server/bible/cross-reference-graph";
import { annotatedPassages } from "@/server/bible/annotated-passages";
import { correctSpelling } from "@/server/bible/spelling";
import { getPassage, passageText } from "@/server/bible/text";
import { aramaicEntries, crossReferences, isPersonOrPlaceName, occurrencesOfBase, originalVerse, wordFamily } from "@/server/bible/original-languages";
import { entriesForEnglish, entriesForGloss, entriesForWord, equivalentsAcrossLanguages, foldTransliteration, glossNames, isLoanword, isOwnSpelling, isOwnSpellingOf, keptInEnglish, shareMeaning } from "@/server/bible/original-terms";
import { questionDistinctiveness, termWeight } from "@/server/bible/question-vocabulary";
import { bestPassages, chapterLength, documentFrequency, refOf, scoreVerses, verseIds, verseIndex } from "@/server/bible/verse-index";

/*
 * Hybrid Scripture retrieval for Biblical AI, over all 66 books of the BSB. A question's passages come from, in order
 * of trust:
 *   1. references it names ("Jn 3:16", "First Peter 5:7", "Romans chapter 12") or the passage being studied (a whole
 *      chapter longer than the limit: the part that best matches the question, and its opening verses);
 *   2. in a conversation, what a follow-up points back to ("verse 28", "the next verse", "what happened after that",
 *      "where else is it told"), and the passages the member named earlier in the conversation, given again;
 *   3. the curated topic and doctrine index (topic-index.ts, pending theological review): key passages for named
 *      doctrines, passages, events and pastoral needs;
 *   4. original-language words it names (verified lexical data): verses where the word occurs;
 *   5. ranked full-text search (BM25 over stems, with modern wording mapped to the BSB's vocabulary and the earlier
 *      question's words in a follow-up), gathered into passages with surrounding verses;
 *   6. cross references (OpenBible.info) of the passages it is about.
 * Passages are whole units with context, never isolated words, and sizes are capped per depth so cost stays bounded.
 * Everything comes from the app's own verified data; nothing is fetched from the web.
 */

export const RETRIEVAL_LIMITS: Record<Depth, { verses: number; passages: number; perPassage: number; crossRefs: number; searchChapters: number; window: number; context: number; wordVerses: number; words: number; documents: number }> = {
  quick: { verses: 30, passages: 5, perPassage: 16, crossRefs: 0, searchChapters: 3, window: 6, context: 1, wordVerses: 1, words: 20, documents: 2 },
  standard: { verses: 60, passages: 10, perPassage: 16, crossRefs: 4, searchChapters: 4, window: 8, context: 2, wordVerses: 3, words: 40, documents: 3 },
  deep: { verses: 100, passages: 14, perPassage: 24, crossRefs: 8, searchChapters: 6, window: 10, context: 3, wordVerses: 5, words: 80, documents: 5 },
};

export interface Retrieved {
  passages: PromptPassage[];
  crossReferences: PromptPassage[];
  words: PromptWord[];
  documents: SourceDocument[];
  /** Every passage given to the model (formatted references). */
  references: string[];
  /** Where each of `passages` came from (same order), for measurement and diagnosis; never shown to members. */
  sources?: string[];
}

export interface RetrieveOptions {
  depth: Depth;
  areas: CategoryId[];
  passage?: string | null;
  /** The conversation's earlier questions, oldest first. */
  previous?: string[];
  /** What the member chose to share with this question; read only for care signs (care.ts), never searched. */
  shared?: string | null;
  /** Off only for measurement (how much comes from the curated index). */
  useTopics?: boolean;
  /** Off only for measurement: cross-reference graph ranking, and topic ranking by similarity. */
  useGraph?: boolean;
  useTopicRanking?: boolean;
  useAnnotated?: boolean;
  /** Passages suggested by the passage planner (biblical-ai-passage-planner.ts), already checked against the BSB. */
  suggested?: string[];
}

/** The words of a topic's first key passages, so topic ranking can match a question's wording to their content. */
function topicPassageWords(t: { passages: string[] }): string {
  return t.passages
    .slice(0, 2)
    .map((p) => {
      const r = parseReference(p);
      return r ? getPassage(r).slice(0, 8).map((v) => v.text).join(" ") : "";
    })
    .join(" ");
}

type Source = "named" | "follow-up" | "suggested" | "topic" | "language" | "search" | "cross-reference";
interface Candidate {
  ref: ScriptureRef;
  priority: number;
  source: Source;
}

function firstVerses(ref: ScriptureRef, n: number): { bookId: string; chapter: number; verse: number }[] {
  return getPassage(ref)
    .slice(0, n)
    .map((v) => ({ bookId: ref.bookId, chapter: v.chapter, verse: v.verse }));
}

const LANGUAGE_CUE = /\b(?:greek|hebrew|aramaic|septuagint|original language|original word|in the original|word for|lexicon|strong'?s|transliterat\w*|literally means?|root word)\b/i;

// ── Follow-ups ─────────────────────────────────────────────────────────────────────────────────────────────────────

function shiftRef(focus: ScriptureRef, from: number, count: number): ScriptureRef | null {
  const ids = verseIds(focus);
  if (!ids.length) return null;
  const start = from >= 0 ? ids[ids.length - 1]! + 1 + from : ids[0]! + from;
  const ix = verseIndex();
  const a = Math.max(0, start);
  const b = Math.min(ix.size - 1, a + count - 1);
  if (b < a) return null;
  const ra = refOf(a);
  const rb = refOf(b);
  if (ra.bookId !== rb.bookId) return ra;
  return { bookId: ra.bookId, chapter: ra.chapter, verseStart: ra.verseStart, ...(rb.chapter !== ra.chapter ? { chapterEnd: rb.chapter } : {}), ...(b !== a ? { verseEnd: rb.verseStart } : {}) };
}

/**
 * What a follow-up question points back to, from the passages the earlier question was about. A verse or chapter
 * number with no book ("verse 12") always; the verses after or before the passage and its parallels elsewhere only when
 * the question points back, since those cues also come up in questions that stand alone ("Should I keep reading…",
 * "people keep quoting…").
 */
function followUpRefs(question: string, focus: ScriptureRef[], back: boolean): ScriptureRef[] {
  const f = focus[0];
  if (!f) return [];
  const out: ScriptureRef[] = [];
  const v = question.match(VERSE_N);
  const c = question.match(CHAPTER_N);
  if (v && !findScriptureReferences(question).length) {
    const start = Number(v[1]);
    const end = v[2] ? Number(v[2]) : start;
    if (start <= chapterLength(f.bookId, f.chapter)) out.push({ bookId: f.bookId, chapter: f.chapter, verseStart: start, ...(end > start ? { verseEnd: end } : {}) });
  } else if (c && !findScriptureReferences(question).length) {
    const ch = Number(c[1]);
    if (chapterLength(f.bookId, ch)) out.push({ bookId: f.bookId, chapter: ch });
  }
  if (!back) return out;
  if (NEXT.test(question)) {
    const r = shiftRef(f, 0, 2);
    if (r) out.push(r);
  }
  if (AFTER.test(question)) {
    const r = shiftRef(f, 0, 18);
    if (r) out.push(r);
  }
  if (BEFORE.test(question)) {
    const r = shiftRef(f, -8, 8);
    if (r) out.push(r);
  }
  if (PARALLEL.test(question)) {
    for (const x of focus.slice(0, 2)) {
      const seen = new Set<string>();
      for (const fv of firstVerses(x, 3)) {
        for (const cr of crossReferences(fv.bookId, fv.chapter, fv.verse)) {
          const r = parseCompactReference(cr);
          if (!r || r.bookId === x.bookId || seen.has(r.bookId)) continue;
          seen.add(r.bookId);
          out.push(r);
          if (seen.size >= 3) break;
        }
        if (seen.size >= 3) break;
      }
    }
  }
  return out;
}

/** The question with the Scripture references it names taken out (for the search words). */
function withoutReferences(text: string): string {
  let t = normalizeReferenceText(text);
  for (const r of findReferences(t)) t = t.split(r.raw).join(" ");
  return t;
}

// ── Full-text query ────────────────────────────────────────────────────────────────────────────────────────────────

function buildQuery(question: string, previous: string | null): { query: Map<string, number>; phrases: string[] } {
  const query = new Map<string, number>();
  const addText = (text: string, scale: number) => {
    const raw = normalizeText(text).split(" ").filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
    for (const w of raw) {
      const s = stem(w);
      for (const [t, wt] of expandStem(s, w)) {
        // Very common words carry little; a word that never occurs in the BSB carries nothing.
        if (!documentFrequency(t)) continue;
        // A word common in questions ("christian", "bible-believing") narrows little, whatever its rarity in the BSB.
        const q = Math.max(0.3, questionDistinctiveness(s));
        query.set(t, Math.max(query.get(t) ?? 0, wt * scale * q));
      }
    }
  };
  addText(question, 1);
  if (previous) addText(previous, 0.45);
  // Two-word phrases from the question ("burning bush", "golden calf") count when a verse has them verbatim.
  const words = normalizeText(question).split(" ").filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const phrases: string[] = [];
  for (let i = 0; i + 1 < words.length; i++) phrases.push(`${words[i]} ${words[i + 1]}`);
  return { query, phrases };
}

// ── Original-language words named in the question ──────────────────────────────────────────────────────────────────

/** Words the question quotes ("what tense is 'was' (en)?"): quoted words and single words in brackets. */
function quotedWords(question: string, maxWords = 3): string[] {
  const out: string[] = [];
  for (const m of question.matchAll(/["“'‘]([^"”'’]{2,60})["”'’]|\(([A-Za-zÀ-žͰ-Ͽἀ-῿֐-׿]{2,20})\)/g)) {
    const t = (m[1] ?? m[2] ?? "").trim();
    if (t && t.split(/\s+/).length <= maxWords) out.push(t);
  }
  return out;
}

/** Entries an English word translates (from the BSB and the tagged text), names of people and places left out. */
function englishEntries(word: string, lang: "" | "H" | "G", max: number): string[] {
  return entriesForEnglish(word, lang)
    .filter((s) => !isPersonOrPlaceName(s) && !/^(?:G2316|G2424|G5547|G1722|H0430)$/.test(s))
    .slice(0, max);
}

/** The vocabulary of a word study itself ("the Greek grammar", "what tense"): never a word to look up. */
const STUDY_WORDS = /^(?:grammar|grammatical|syntax|tenses?|verbs?|nouns?|participles?|imperatives?|subjunctive|infinitive|genitive|aorist|imperfect|lexicons?|lemmas?|translations?|transliterations?|interlinear|septuagint|manuscripts?|greek|hebrew|aramaic)$/;
/** English endings no transliteration has. */
const ENGLISH_ENDING = /(?:tion|sion|ness|ment|ism|ist|ity|ical|ous|ive|ize|ise|able|ible|ful|less|ally|tal|cal)s?$/;

export function namedLexicalEntries(question: string, languages: boolean, depth: Depth = "standard"): string[] {
  const cue = languages || LANGUAGE_CUE.test(question);
  if (!cue) return [];
  const found: string[] = [];
  const asksName = /\bname\b/i.test(question);
  // "LORD" in capitals is the divine name (the BSB's rendering of YHWH).
  if (/\bLORD\b/.test(question)) found.push("H3068");
  // Book names in references ("Romans 3:25") are not words to look up; nor are contractions ("don't" is not 'adon),
  // possessive endings, or the name of a group ("Jehovah's Witnesses" is not a question about the divine name).
  const raw = withoutReferences(question)
    .replace(/\bjehovah['’]?s\s+witness(?:es)?\b/gi, " ")
    .replace(/\b[A-Za-z]+['’](?:t|re|ve|ll|m|d)\b/gi, " ")
    .replace(/['’]s\b/gi, " ")
    .replace(/[“”"‘’']/g, " ")
    .split(/[^A-Za-zÀ-žͰ-Ͽἀ-῿֐-׿.-]+/)
    .filter(Boolean);
  for (const w of raw) {
    const lower = w.toLowerCase().replace(/[.-]/g, "");
    if (lower.length < 3 || STOP_WORDS.has(lower) || STUDY_WORDS.test(lower)) continue;
    // An English word built with an English ending ("Pentecostal", "grammatical") is only ever an exact form, never
    // a near spelling of one ("pentēkonta").
    if (ENGLISH_ENDING.test(lower) && !isOwnSpelling(lower) && !keptInEnglish(lower) && !isLoanword(lower)) continue;
    // An English word that is common in the BSB is English, not a transliteration ("love", "word"); a rare one
    // ("logos", "shalom", "abba") may be either and is looked up.
    // The BSB's own transliterations ("Sheol", "Selah", "Hades") are looked up however common they are.
    const df = documentFrequency(stem(lower));
    const script = /[Ͱ-Ͽἀ-῿֐-׿]/.test(w);
    if (df > 25 && !script && !keptInEnglish(lower) && !isLoanword(lower)) continue;
    // A word the BSB's English uses ("level", "archangel") matches an entry only as that entry's own spelling, or when
    // the BSB renders that entry with this very word ("archangel" → archangelos, "Purim" → pur), never as an inflected
    // or prefixed form that happens to read the same ("level" is also le-'evel, "to mourning").
    const english = df > 0 && !script && !isLoanword(lower) && !keptInEnglish(lower);
    const rendered = english ? entriesForEnglish(lower).slice(0, 3) : [];
    // Names of people and places ("Jushab-hesed") only when the question asks about a name.
    const entries = entriesForWord(w).filter((e) => (asksName || !isPersonOrPlaceName(e.strong)) && (!english || isOwnSpellingOf(lower, e.strong) || glossNames(e.strong, lower) || rendered.includes(e.strong)));
    for (const e of entries.slice(0, 2)) if (!found.includes(e.strong)) found.push(e.strong);
  }
  // "the Greek word for repentance", "repentance in Greek", "what Hebrew word is translated 'helper'".
  // A few words may come between ("What Aramaic word did Jesus use for father?").
  const gloss = question.match(/\b(?:greek|hebrew|aramaic)\b(?:\s+[a-z']+){0,5}?\s+(?:for|behind|translated(?: as)?)\s+["“']?([a-z]+)/i) ?? question.match(/\b([a-z]{4,})["”']?\s+(?:in|from the)\s+(?:greek|hebrew|aramaic)\b/i);
  // Every English word the question asks the original of: the first as above, then any further "the word for X".
  const glossWords = [gloss?.[1], ...[...question.matchAll(/\bword (?:for|translated(?: as)?)\s+["“']?([a-z]{4,})/gi)].map((m) => m[1])]
    .map((x) => (x ?? "").toLowerCase())
    .filter((x, i, a) => x && a.indexOf(x) === i)
    .slice(0, 3);
  for (const w of glossWords) {
    if (STOP_WORDS.has(w) || findBook(w) || /^(?:mean|means|meaning|word|words)$/.test(w)) continue;
    // Entries in the language the question names ("Greek word for repentance" → Greek entries only).
    const lang = /\bgreek\b/i.test(question) ? "G" : /\bhebrew\b/i.test(question) ? "H" : "";
    // Aramaic: entries tagged Aramaic, and New Testament Aramaic words whose definition gives the English word.
    const glossEntries = /\baramaic\b/i.test(question)
      ? aramaicEntries()
          .filter((e) => new RegExp(`\\b${w}\\b`).test(e.definition))
          .map((e) => ({ strong: e.strong.replace(/[A-Za-z]$/, ""), count: 0 }))
      : [...entriesForGloss(w), ...entriesForGloss(stem(w))].filter((e) => !lang || e.strong.startsWith(lang));
    // Also the entries the BSB's own English word translates in the tagged text ("grace" in the Old Testament → chen).
    const english = /\baramaic\b/i.test(question) ? [] : englishEntries(w, lang as "" | "H" | "G", 2);
    const merged: string[] = [];
    for (let i = 0; i < 2; i++) for (const s of [glossEntries[i]?.strong, english[i]]) if (s && !merged.includes(s)) merged.push(s);
    for (const s of merged.slice(0, 3)) if (!found.includes(s)) found.push(s);
  }
  // Quoted English words in a language question ("is the Hebrew for 'helper' demeaning?"): what they translate.
  const lang = /\bgreek\b/i.test(question) ? "G" : /\bhebrew\b/i.test(question) ? "H" : "";
  // A word the BSB's English uses, however rarely ("Advocate", "the Comforter"); an article before it is left out.
  for (const q of quotedWords(question)) {
    const t = q.toLowerCase().replace(/^(?:the|a|an)\s+/, "");
    if (t.split(/\s+/).length > 1 || t.length < 4 || STOP_WORDS.has(t) || isOwnSpelling(t) || isLoanword(t) || documentFrequency(stem(t)) === 0) continue;
    for (const s of englishEntries(t, lang, lang ? 1 : 2)) if (!found.includes(s)) found.push(s);
  }
  // Related words (the same root or the same Hebrew consonants) when the question asks about roots or relationships,
  // or in a deep study of a word.
  // Family members must share meaning with the word (a gloss word or a BSB rendering), except the Greek root and the
  // Hebrew origins the lexicon itself states: same-consonant Hebrew words with unrelated meanings are left out here
  // rather than left for the answer to sort out.
  const compares = /\b(?:root|roots|related|family|cognate|derived?|same (?:word|one|root)|connected|origin|comes? from|etymology|different|difference|vs\.?|versus|other (?:greek|hebrew) words?)\b/i.test(question);
  if (found.length && (depth === "deep" || compares)) {
    for (const s of found.slice(0, 2)) for (const f of wordFamily(s, 3).filter((f) => !f.startsWith("H") || !s.startsWith("H") || shareMeaning(s, f)).slice(0, 2)) if (!found.includes(f)) found.push(f);
  }
  // The other Testament's word with the same English rendering, when the question links the languages ("the Hebrew
  // behind Jesus' Greek", "what did the Septuagint use", "the same idea as the Hebrew in Psalm 37").
  const linksLanguages = (/\bgreek\b/i.test(question) && /\bhebrew\b/i.test(question)) || /\b(?:septuagint|lxx|equivalent)\b/i.test(question);
  if (found.length && linksLanguages) for (const s of found.slice(0, 2)) for (const e of equivalentsAcrossLanguages(s, 1)) if (!found.includes(e)) found.push(e);
  return found.slice(0, 6);
}

const sameStrong = (a: string, b: string) => strongsIn(a).some((x) => strongsIn(b).includes(x));

function verseHasEntry(bookId: string, chapter: number, verse: number, strong: string): boolean {
  return Boolean(originalVerse(bookId, chapter, verse)?.words.some((w) => sameStrong(w.strongs, strong) || sameStrong(w.strong, strong)));
}

// ── Retrieval ──────────────────────────────────────────────────────────────────────────────────────────────────────

let withheldIds: Set<number> | null = null;
/** The verses of the passages held back for a careful reply (care.ts). */
function withheldVerses(): Set<number> {
  withheldIds ??= new Set(EATING_CARE_WITHHELD.flatMap((r) => {
    const ref = parseReference(r);
    return ref ? verseIds(ref) : [];
  }));
  return withheldIds;
}

/** Retrieval without knowledge documents (those need the database; see biblical-ai.ts). Pure over the app's data. */
export function retrieveScripture(asked: string, opts: RetrieveOptions): Omit<Retrieved, "documents"> {
  // Misspellings corrected for retrieval only ("trinty" → "trinity"); the model always sees the member's own words.
  const question = correctSpelling(asked);
  const lim = RETRIEVAL_LIMITS[opts.depth];
  const languages = opts.areas.includes("languages") || LANGUAGE_CUE.test(question);
  const previous = (opts.previous ?? []).filter(Boolean).map(correctSpelling);
  const lastPrevious = previous.at(-1) ?? null;
  // Possible eating-disorder signs in the question, a shared entry or the member's last two turns (the coach's rule):
  // the passages care.ts lists (the body disciplined, gluttony, eating that brings judgment) are held back unless the
  // member names them or they are the subject of the conversation (Phase 5 concerns-N1).
  const withheld = needsEatingCare([asked, opts.shared, ...(opts.previous ?? []).slice(-2)]) ? withheldVerses() : null;
  const candidates: Candidate[] = [];
  const push = (ref: ScriptureRef | null, priority: number, source: Source) => {
    if (ref && getPassage(ref).length) candidates.push({ ref, priority, source });
  };

  // 1. Named references (the passage being studied first).
  const named = [...(opts.passage ? [parseReference(opts.passage)] : []), ...findScriptureReferences(question)].filter((r): r is ScriptureRef => Boolean(r));
  named.forEach((r, i) => push(r, 1000 - i, "named"));

  // 2. Follow-ups: what the earlier question was about, and what this one points to in it.
  // Only a question that points back gets anything from the earlier one (QC-1); "Verse 12?" and the like still get the
  // verses they point to in the earlier passage.
  const isFollowUp = Boolean(lastPrevious) && pointsBack(question);
  if (lastPrevious && !named.length) {
    // The passage the earlier question named, as named (not as cut to a budget); otherwise what it retrieved.
    const earlierNamed = findScriptureReferences(lastPrevious);
    const focus = earlierNamed.length
      ? earlierNamed
      : retrieveScripture(lastPrevious, { depth: "quick", areas: opts.areas, previous: previous.slice(0, -1), useTopics: opts.useTopics })
          .references.map((r) => parseReference(r))
          .filter((r): r is ScriptureRef => Boolean(r));
    followUpRefs(question, focus, isFollowUp).forEach((r, i) => push(r, 900 - i, "follow-up"));
    // The passages the member named in the conversation, given again (an earlier answer is kept only as text): those of
    // the last question, or of the one before it when the last question pointed back to it. At most two, after the
    // verses this question points to, and only when this question points back (Phase 5, Stage B C16: "Does that apply
    // to non-Christians too?" after "What does Romans 8:28 mean?" was answered without Romans 8:28). A question that
    // changes the subject doesn't get them (QC-1).
    const subject = !pointsBack(question) ? [] : earlierNamed.length ? earlierNamed : previous.length > 1 && pointsBack(lastPrevious) ? findScriptureReferences(previous.at(-2)!) : [];
    subject.slice(0, 2).forEach((r, i) => push(r, 890 - i, "follow-up"));
  }

  // 2b. Passages the planner suggested (checked against the BSB; text always from the BSB).
  (opts.suggested ?? []).forEach((r, i) => push(parseReference(r), 850 - i, "suggested"));

  // 3. Curated topics (pending theological review). In a follow-up with no topics of its own, the earlier question's.
  if (opts.useTopics !== false) {
    const maxTopics = opts.depth === "deep" ? 3 : 2;
    // Topics the question names (an alias whole), then topics whose name and passages cover most of its wording.
    const named = matchTopics(question, maxTopics, termWeight);
    const ranked = opts.useTopicRanking === false ? [] : rankTopics(question, termWeight, topicPassageWords, maxTopics);
    const own = [...named, ...ranked.filter((r) => !named.some((n) => n.topic.id === r.topic.id))].slice(0, maxTopics);
    const carried = own.length || !isFollowUp || !lastPrevious ? [] : matchTopics(lastPrevious, 1, termWeight);
    const per = opts.depth === "quick" ? 2 : opts.depth === "standard" ? 5 : 7;
    const lists = [...own, ...carried].map((m) => m.topic.passages.slice(0, per));
    // Interleave: each topic's first passage, then each one's second, and so on.
    for (let k = 0; k < per; k++) lists.forEach((l, ti) => push(l[k] ? parseReference(l[k]!) : null, 800 - k * 10 - ti, "topic"));
    // Curated passages matched one by one through their descriptions (document expansion).
    if (opts.useAnnotated !== false) {
      const ann = annotatedPassages(question, termWeight, per);
      ann.forEach((a, i) => push(a.ref, 795 - 10 * i, "topic"));
    }
  }

  // 5. Full-text search (computed before 4: the language verses prefer passages it finds relevant).
  // The search words leave out the references themselves ("Psalm 119", "Isaiah 40–55"): a book's name isn't its subject.
  const { query, phrases } = buildQuery(withoutReferences(question), isFollowUp && lastPrevious ? withoutReferences(lastPrevious) : null);
  const sv = query.size ? scoreVerses(query, phrases) : null;
  // Direct word matches only (before the graph adds its spread), for choosing the window within a long passage.
  let direct: Float32Array | null = null;
  // Cross-reference graph: scores flow from the verses that match the question to the verses they point to, and the
  // verses readers point to most rank a little higher among those that match (general-purpose, no curation).
  if (sv) direct = Float32Array.from(sv.scores);
  if (sv && opts.useGraph !== false) {
    const sp = spread(sv.scores, sv.touched);
    for (const n of sp.reached) {
      if (sv.scores[n] === 0) sv.touched.push(n);
      sv.scores[n] = sv.scores[n]! + 0.4 * sp.spread[n]!;
    }
    for (const n of sv.touched) sv.scores[n] = sv.scores[n]! * (1 + 0.15 * Math.log1p(centrality(n)));
  }
  const searched = sv ? bestPassages(sv, { chapters: lim.searchChapters, width: lim.window, context: lim.context }) : [];

  // 4. Original-language words named in the question: verses where they occur (in a named or found passage first).
  // A follow-up ("is it used anywhere else?") keeps the words the earlier question asked about.
  const own = namedLexicalEntries(question, languages, opts.depth);
  const entries = own.length || !isFollowUp || !lastPrevious ? own : namedLexicalEntries(lastPrevious, languages, opts.depth);
  const entryVerses: { bookId: string; chapter: number; verse: number }[] = [];
  /** The lexical entry each entry verse was chosen for. */
  const entryOf = new Map<string, string>();
  // Deep studies get two occurrences of a named word (a word study needs more than one use), others one.
  const perEntry = opts.depth === "deep" ? 2 : 1;
  for (const strong of entries) {
    const pool = [...named, ...candidates.filter((c) => c.source !== "named").map((c) => c.ref), ...searched.map((s) => s.ref)];
    const hits: { bookId: string; chapter: number; verse: number }[] = [];
    const has = (v: { bookId: string; chapter: number; verse: number }) => hits.some((h) => h.bookId === v.bookId && h.chapter === v.chapter && Math.abs(h.verse - v.verse) <= 2);
    for (const r of pool) {
      const v = firstVerses(r, 40).find((x) => verseHasEntry(x.bookId, x.chapter, x.verse, strong) && !has(x));
      if (v) hits.push(v);
      if (hits.length >= perEntry) break;
    }
    if (hits.length < perEntry) {
      // Then the occurrences the full-text search ranks highest; with nothing to go on, the most cross-referenced.
      const list = occurrencesOfBase(strong).verses;
      const scored: { v: { bookId: string; chapter: number; verse: number }; sc: number }[] = [];
      for (const o of list.slice(0, 300)) {
        const r = parseCompactReference(o);
        const id = r && r.verseStart !== undefined ? verseIndex().id.get(`${r.bookId} ${r.chapter}:${r.verseStart}`) : undefined;
        if (!r || id === undefined) continue;
        scored.push({ v: { bookId: r.bookId, chapter: r.chapter, verse: r.verseStart! }, sc: (sv?.scores[id] ?? 0) * 100 + crossReferences(r.bookId, r.chapter, r.verseStart!).length });
      }
      scored.sort((a, b) => b.sc - a.sc);
      for (const { v } of scored) {
        if (hits.length >= perEntry) break;
        if (!has(v)) hits.push(v);
      }
    }
    hits.forEach((hit, i) => {
      entryVerses.push(hit);
      entryOf.set(`${hit.bookId} ${hit.chapter}:${hit.verse}`, strong);
      // The verse with a verse either side, stretched to take in the same word nearby (John 19:28 and 19:30).
      const len = chapterLength(hit.bookId, hit.chapter);
      let lo = Math.max(1, hit.verse - 1);
      let hi = Math.min(len, hit.verse + 1);
      for (let v = hit.verse + 2; v <= Math.min(len, hit.verse + 3); v++) if (verseHasEntry(hit.bookId, hit.chapter, v, strong)) hi = Math.min(len, v + 1);
      for (let v = hit.verse - 2; v >= Math.max(1, hit.verse - 3); v--) if (verseHasEntry(hit.bookId, hit.chapter, v, strong)) lo = Math.max(1, v - 1);
      push({ bookId: hit.bookId, chapter: hit.chapter, verseStart: lo, verseEnd: hi }, (named.length ? 700 : 950) - i * 5, "language");
    });
  }

  // Search results: the best passages (chapters with several matching verses), interleaved with the best single
  // verses elsewhere (a doctrine's key verse often stands alone in its chapter), each with a verse of context.
  const singles: ScriptureRef[] = [];
  if (sv) {
    const inPassages = new Set(searched.flatMap((s) => verseIds(s.ref)));
    const top = sv.touched.filter((n) => !inPassages.has(n)).sort((a, b) => sv.scores[b]! - sv.scores[a]!);
    const want = opts.depth === "quick" ? 2 : opts.depth === "standard" ? 4 : 6;
    const peak = searched.length ? Math.max(...searched.map((s) => sv.scores[s.peak]!)) : sv.scores[top[0] ?? 0]!;
    for (const n of top) {
      if (singles.length >= want || sv.scores[n]! < peak * 0.5) break;
      const r = refOf(n);
      const len = chapterLength(r.bookId, r.chapter);
      singles.push({ bookId: r.bookId, chapter: r.chapter, verseStart: Math.max(1, r.verseStart! - 1), verseEnd: Math.min(len, r.verseStart! + 1) });
    }
  }
  for (let i = 0; i < Math.max(searched.length, singles.length); i++) {
    if (searched[i]) push(searched[i]!.ref, 600 - 2 * i, "search");
    if (singles[i]) push(singles[i]!, 599 - 2 * i, "search");
  }

  // Assemble within the budget: most trusted first; a passage mostly covered by one already chosen is skipped.
  candidates.sort((a, b) => b.priority - a.priority);
  const passages: PromptPassage[] = [];
  const chosen: { ref: ScriptureRef; source: Source }[] = [];
  // Where each passage sent came from (same order as `passages`; a chapter's opening has its chapter's source).
  const passageSources: Source[] = [];
  const covered = new Set<number>();
  let verses = 0;
  // `exempt`: a passage the member named, or the subject of the conversation, which is never held back.
  const add = (ref: ScriptureRef, cap: number, list: PromptPassage[], exempt = false): boolean => {
    const allIds = verseIds(ref);
    if (!allIds.length) return false;
    // A passage longer than the cap: the window of `cap` verses that best matches the question ("How did David beat
    // Goliath?" gets the fight in 1 Samuel 17, not its first verses); with nothing to go on, its opening.
    let ids = allIds.slice(0, cap);
    if (allIds.length > cap && direct) {
      let best = 0;
      let bestSum = 0;
      let sum = 0;
      for (let i = 0; i < allIds.length; i++) {
        sum += direct[allIds[i]!]!;
        if (i >= cap) sum -= direct[allIds[i - cap]!]!;
        if (i >= cap - 1 && sum > bestSum) {
          bestSum = sum;
          best = i - cap + 1;
        }
      }
      ids = allIds.slice(best, best + cap);
    }
    // Overlap with passages already chosen, or with verses held back: only the other verses, as one contiguous run of
    // at least two.
    const taken = (n: number) => covered.has(n) || (!exempt && withheld !== null && withheld.has(n));
    if (ids.some(taken)) {
      let run: number[] = [];
      let bestRun: number[] = [];
      for (const n of ids) {
        if (taken(n)) run = [];
        else {
          run.push(n);
          if (run.length > bestRun.length) bestRun = [...run];
        }
      }
      if (bestRun.length < 2 && !(bestRun.length === 1 && ids.length === 1)) return false;
      ids = bestRun;
    }
    if (!ids.length || verses + ids.length > lim.verses) return false;
    const first = refOf(ids[0]!);
    const last = refOf(ids[ids.length - 1]!);
    if (first.bookId !== last.bookId) return false;
    const sent: ScriptureRef = { bookId: first.bookId, chapter: first.chapter, verseStart: first.verseStart, ...(last.chapter !== first.chapter ? { chapterEnd: last.chapter } : {}), ...(ids.length > 1 ? { verseEnd: last.verseStart } : {}) };
    // Labelled with the verses actually sent, so the model never cites text it didn't see.
    const reference = ids.length === allIds.length ? formatReference(ref) : formatReference(sent);
    const vs = getPassage(sent);
    if (!vs.length) return false;
    for (const n of ids) covered.add(n);
    verses += ids.length;
    list.push({ reference, text: vs.map((v) => v.text).join(" ") });
    return true;
  };
  // With the planner's suggestions (three or more), curated-topic and search passages are capped at two: judged
  // independently, most of the rest were unrelated (62–67%), while the suggestions were 63% directly relevant
  // (RETRIEVAL.md, fifth round). Fewer verses are sent; key-passage recall changes by about one point.
  const nSuggested = new Set(candidates.filter((c) => c.source === "suggested").map((c) => formatReference(c.ref))).size;
  const capOther = nSuggested >= 3 ? 2 : Infinity;
  let other = 0;
  for (const c of candidates) {
    if (passages.length >= lim.passages) break;
    const isOther = c.source === "topic" || c.source === "search";
    if (isOther && other >= capOther) continue;
    const theirs = c.source === "named" || c.source === "follow-up";
    if (add(c.ref, lim.perPassage, passages, theirs)) {
      chosen.push({ ref: c.ref, source: c.source });
      passageSources.push(c.source);
      if (isOther) other++;
      // A whole chapter the member named, longer than the limit: its opening verses as well, when the part sent leaves
      // them out (Phase 5, Stage B C16: Psalm 136 was sent as 136:10–25, and the answer quoted 136:1 from memory).
      const opening = verseIds(c.ref)[0];
      if (theirs && c.ref.verseStart == null && c.ref.chapterEnd == null && opening !== undefined && !covered.has(opening) && passages.length < lim.passages) {
        if (add({ bookId: c.ref.bookId, chapter: c.ref.chapter, verseStart: 1, verseEnd: Math.min(3, chapterLength(c.ref.bookId, c.ref.chapter)) }, 3, passages, true)) passageSources.push(c.source);
      }
    }
  }

  // 6. Cross references of the passages the question is about.
  const crossRefs: PromptPassage[] = [];
  if (lim.crossRefs) {
    const targets = chosen.filter((c) => c.source === "named" || c.source === "follow-up").map((c) => c.ref);
    const from = targets.length ? targets : chosen.slice(0, 1).map((c) => c.ref);
    outer: for (const ref of from) {
      for (const v of firstVerses(ref, 2)) {
        for (const x of crossReferences(v.bookId, v.chapter, v.verse)) {
          if (crossRefs.length >= lim.crossRefs) break outer;
          const r = parseCompactReference(x);
          if (r) add(r, 6, crossRefs);
        }
      }
    }
  }

  // Original-language words: the verses with the named words first, then the key verses of the passages the question
  // is about (deep studies and language questions).
  const words: PromptWord[] = [];
  const wantWords = lim.wordVerses > 0 && (opts.depth === "deep" || languages);
  if (wantWords) {
    const targets: { bookId: string; chapter: number; verse: number }[] = [...entryVerses];
    const focusRefs = chosen.filter((c) => c.source === "named" || c.source === "follow-up").map((c) => c.ref);
    // The verses of each passage that best match the question's wording ("Son of Man" in Daniel 7 is 7:13), in order;
    // with nothing to go on, its opening verses (Phase 5: the opening verses alone missed the verse asked about).
    const keyVerses = (ref: ScriptureRef, n: number): { bookId: string; chapter: number; verse: number }[] => {
      const ids = verseIds(ref);
      if (!direct || ids.length <= n) return firstVerses(ref, n);
      const scored = ids.map((id, i) => ({ id, i, sc: direct![id]! })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, n);
      const picked = new Set(scored.map((x) => x.i));
      for (let i = 0; picked.size < n && i < ids.length; i++) picked.add(i);
      return [...picked].sort((a, b) => a - b).map((i) => {
        const r = refOf(ids[i]!);
        return { bookId: r.bookId, chapter: r.chapter, verse: r.verseStart! };
      });
    };
    for (const ref of focusRefs.length ? focusRefs : chosen.slice(0, 1).map((c) => c.ref)) targets.push(...keyVerses(ref, languages ? lim.wordVerses : Math.min(2, lim.wordVerses)));
    // A word the question quotes from a passage it names ("what tense is 'was' (en) in John 1:1?"): that word's
    // parsing in the verse comes first.
    // A quoted phrase ("one like a son of man") is found where all its content words occur in one verse.
    const asked = quotedWords(question, 6).map((t) => t.toLowerCase());
    const contentOf = (t: string) => t.split(/\s+/).filter((x) => x.length >= 2 && !STOP_WORDS.has(x));
    const glossHas = (gloss: string, word: string) => new RegExp(`(^|[^a-z])${word.replace(/[^a-z]/g, "")}([^a-z]|$)`, "i").test(gloss);
    // In the passages the question names, or else the first passages found ("'go' in the Great Commission").
    const askedIn = focusRefs.length ? focusRefs : chosen.slice(0, 3).map((c) => c.ref);
    if (asked.length && askedIn.length) {
      for (const ref of askedIn) {
        for (const v of firstVerses(ref, 40)) {
          const ov = originalVerse(v.bookId, v.chapter, v.verse);
          if (!ov) continue;
          const reference = formatReference({ bookId: v.bookId, chapter: v.chapter, verseStart: v.verse });
          const inVerse = asked.filter((t) => {
            const c = contentOf(t);
            return c.length > 1 ? c.every((x) => ov.words.some((w) => glossHas(w.gloss, x))) : true;
          });
          if (!inVerse.length) continue;
          for (const w of ov.words) {
            const hit = inVerse.some((t) => foldTransliteration(w.transliteration) === foldTransliteration(t) || (contentOf(t).length ? contentOf(t) : [t]).some((x) => glossHas(w.gloss, x)));
            if (!hit || words.length >= lim.words || words.some((x) => x.reference === reference && x.surface === w.surface)) continue;
            words.push({ reference, surface: w.surface, transliteration: w.transliteration, strong: w.strong, lemma: w.lemma, parsing: w.parsing, gloss: w.gloss, definition: w.lexicon?.definition ?? "", language: w.language });
          }
        }
      }
    }
    // The word the question asks about, in each verse chosen for it, comes first (never cut by the word limit).
    for (const v of entryVerses) {
      const strong = entryOf.get(`${v.bookId} ${v.chapter}:${v.verse}`);
      const ov = originalVerse(v.bookId, v.chapter, v.verse);
      if (!strong || !ov) continue;
      const reference = formatReference({ bookId: v.bookId, chapter: v.chapter, verseStart: v.verse });
      for (const w of ov.words.filter((x) => sameStrong(x.strongs, strong) || sameStrong(x.strong, strong))) {
        if (words.length >= lim.words) break;
        words.push({ reference, surface: w.surface, transliteration: w.transliteration, strong: w.strong, lemma: w.lemma, parsing: w.parsing, gloss: w.gloss, definition: w.lexicon?.definition ?? "", language: w.language });
      }
    }
    const given = new Set(words.map((w) => `${w.reference}|${w.surface}|${w.strong}`));
    const seenVerse = new Set<string>();
    for (const v of targets) {
      const key = `${v.bookId} ${v.chapter}:${v.verse}`;
      if (seenVerse.has(key)) continue;
      seenVerse.add(key);
      const ov = originalVerse(v.bookId, v.chapter, v.verse);
      if (!ov) continue;
      const reference = formatReference({ bookId: v.bookId, chapter: v.chapter, verseStart: v.verse });
      for (const w of ov.words) {
        if (words.length >= lim.words) break;
        if (given.has(`${reference}|${w.surface}|${w.strong}`)) continue;
        words.push({ reference, surface: w.surface, transliteration: w.transliteration, strong: w.strong, lemma: w.lemma, parsing: w.parsing, gloss: w.gloss, definition: w.lexicon?.definition ?? "", language: w.language });
      }
    }
  }

  return { passages, crossReferences: crossRefs, words, references: [...passages, ...crossRefs].map((p) => p.reference), sources: passageSources };
}

/** Whether a lexical entry occurs in the verse (or, for a range, in its first 20 verses). */
export function verseHasStrong(ref: ScriptureRef, strong: string): boolean {
  for (const v of firstVerses(ref, 20)) {
    const ov = originalVerse(v.bookId, v.chapter, v.verse);
    if (ov?.words.some((w) => strongsIn(w.strongs).includes(strong) || strongsIn(w.strong).includes(strong))) return true;
  }
  return false;
}

/** The word as written in the verse for a lexical entry (shown in answers instead of the model's spelling). */
export function wordFor(ref: ScriptureRef, strong: string): string | null {
  for (const v of firstVerses(ref, 20)) {
    const w = originalVerse(v.bookId, v.chapter, v.verse)?.words.find((x) => strongsIn(x.strongs).includes(strong) || strongsIn(x.strong).includes(strong));
    // Without the source's markers: the slash between a word's parts, the paragraph mark and closing punctuation.
    if (w) {
      const surface = w.surface.replace(/[/¶]/g, "").replace(/[.,;·:]+$/u, "").trim();
      const translit = w.transliteration.replace(/[/¶]/g, "").trim();
      return surface ? `${surface} (${translit})` : translit || null;
    }
  }
  return null;
}

export { passageText };

export function toPromptDocuments(docs: SourceDocument[]): PromptDocument[] {
  return docs.map((d) => ({ id: d.id, author: d.author, title: d.title, body: d.body.slice(0, 1500) }));
}
