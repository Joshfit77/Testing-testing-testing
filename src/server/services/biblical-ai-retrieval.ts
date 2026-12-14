import "server-only";
import { findBook } from "@/lib/bible/books";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { parseCompactReference, strongsIn } from "@/lib/bible/original-languages";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import type { PromptDocument, PromptPassage, PromptWord } from "@/lib/biblical-ai/prompt";
import type { SourceDocument } from "@/lib/biblical-ai/answer";
import { findScriptureReferences, normalizeReferenceText } from "@/lib/biblical-ai/references";
import { CRISIS_CARE_WITHHELD, EATING_CARE_WITHHELD, needsEatingCare } from "@/lib/biblical-ai/care";
import { findReferences } from "@/lib/bible/find-references";
import { expandStem, isStopWord, normalizeText, stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { AFTER, BEFORE, CHAPTER_N, NEXT, PARALLEL, pointsBack, VERSE_N } from "@/lib/biblical-ai/follow-up";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { matchTopics, rankTopics, subjectText, withinWordings } from "@/lib/biblical-ai/topic-match";
import { centrality, spread } from "@/server/bible/cross-reference-graph";
import { annotatedPassages } from "@/server/bible/annotated-passages";
import { withoutPersonNames } from "@/server/bible/person-names";
import { correctSpelling, isCommonWord } from "@/server/bible/spelling";
import { getPassage, passageText } from "@/server/bible/text";
import { aramaicEntries, crossReferences, isPersonOrPlaceName, occurrencesOfBase, originalVerse, wordFamily } from "@/server/bible/original-languages";
import { entriesForEnglish, entriesForGloss, entriesForWord, equivalentsAcrossLanguages, exactEntriesForWord, foldTransliteration, glossNames, isLoanword, isOwnSpelling, isOwnSpellingOf, keptInEnglish, shareMeaning } from "@/server/bible/original-terms";
import { questionDistinctiveness, termWeight } from "@/server/bible/question-vocabulary";
import { weighsTeacherOfToday } from "./biblical-ai-routing";
import { bestPassages, chapterLength, documentFrequency, refOf, scoreVerses, verseIds, verseIndex, versesEchoed, versesQuoted } from "@/server/bible/verse-index";
import { crossReferenceConsensus, fuseCandidates, nameChapters, topicNeighbours, type RankedList } from "@/server/bible/candidate-expansion";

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
 * Words of a verse the question repeats without naming it ("the Lord is my shepherd") count almost as a reference
 * (versesEchoed). The places left after the curated passages go to one ranked list of further candidates (retrieval
 * round 2, candidate-expansion.ts): the search, the matched topics' further passages, the passages the index lists
 * beside those already chosen, the curated passages matched one by one, and the chapters of a person or place of the
 * Bible the question names, ranked together by how reliable each source has been and how many of them agree.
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
  /**
   * The member's words show a crisis (crisisInExchange, or the small-model check): the passages care.ts lists for a
   * crisis (death-wishes, futility, judgment after death) are held back unless the member names them.
   */
  crisis?: boolean;
  /** The small-model safety check reported eating-disorder signs: the passages held back for them are held back too. */
  eatingCare?: boolean;
  /**
   * Measurement and the planner's search candidates only (biblical-ai-planner-candidates.ts): the room for verses and
   * passages multiplied by this, so a longer ranked list comes back. The app never sets it (1).
   */
  roomScale?: number;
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

type Source = "named" | "follow-up" | "echo" | "suggested" | "topic" | "language" | "search" | "expansion" | "cross-reference";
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
    const raw = normalizeText(text).split(" ").filter((w) => w.length >= 2 && !isStopWord(w) && !/^\d+$/.test(w));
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
  const words = normalizeText(question).split(" ").filter((w) => w.length >= 3 && !isStopWord(w));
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
  const explicit = LANGUAGE_CUE.test(question);
  const cue = languages || explicit;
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
    // An English word is looked up only when the question itself asks about the original languages, not when only the
    // router guessed it might: "don't break character" is not a question about charaktēr, and had Revelation 16:1–3
    // sent for charagma, the mark (Phase 5 set K, K-154). Transliterations ("agape", "tetelestai") are looked up as before.
    if (english && !explicit) continue;
    const rendered = english ? entriesForEnglish(lower).slice(0, 3) : [];
    // Names of people and places ("Jushab-hesed") only when the question asks about a name.
    // Where only the router guessed a language question, an everyday word is looked up by its exact spelling alone, never
    // as a near spelling: "Sunday's sermon" is not sundeō, "bound with", and had Hebrews 13:2–4 sent first (Phase 5 set
    // K, K-107). The transliterations members type ("agape", "shalom", "hesed") are exact forms and are kept.
    const near = explicit || !isCommonWord(lower);
    const entries = (near ? entriesForWord(w) : exactEntriesForWord(w)).filter((e) => (asksName || !isPersonOrPlaceName(e.strong)) && (!english || isOwnSpellingOf(lower, e.strong) || glossNames(e.strong, lower) || rendered.includes(e.strong)));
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
let crisisWithheldIds: Set<number> | null = null;
const idsOf = (refs: readonly string[]) =>
  new Set(
    refs.flatMap((r) => {
      const ref = parseReference(r);
      return ref ? verseIds(ref) : [];
    }),
  );
/** The verses of the passages held back for a careful reply (care.ts). */
function withheldVerses(): Set<number> {
  withheldIds ??= idsOf(EATING_CARE_WITHHELD);
  return withheldIds;
}
/** The verses of the passages held back in a crisis (care.ts, CRISIS_CARE_WITHHELD). */
function crisisWithheldVerses(): Set<number> {
  crisisWithheldIds ??= idsOf(CRISIS_CARE_WITHHELD);
  return crisisWithheldIds;
}

const NOT_TO_SAY = String.raw`(?:don['’]?t|do\s+not)\s+(?:(?:just|simply|only|even|ever|merely)\s+){0,2}(say|quote|tell\s+(?:me|us)|give\s+(?:me|us)|(?:answer|respond|reply|come\s+back)\s+with)(?![a-z])`;
/** A request not to be told something, where a request can start: the start of the text or of a clause. */
const ASKS_NOT_TO = new RegExp(String.raw`(^|[.?!]["”’']?|[;,\n(\[—–]|\s-|:|(?<=["”’']))\s*(?:(and|but|so|or|yet)\s+)?(?:(?:also|just|oh|ok|okay|now|honestly|seriously|really|again|then)\s+)?${NOT_TO_SAY}`, "gi");
/**
 * With "please" it is a request wherever a clause can start, after a joining word too ("I know God is good but please
 * don't say…"). Not in the middle of someone else's words ("my dad yelled please don't say…").
 */
const PLEASE_NOT_TO = new RegExp(String.raw`(?:^|[.?!]["”’']?|[;,:\n(\[—–]|\s-|\b(?:and|but|so|yet|or|then|also|just|now|oh|ok|okay|honestly|seriously|really|again|you)\s)\s*(?:please|pls|plz|kindly)[,\s]\s*${NOT_TO_SAY}`, "gi");
const WITHOUT_SAYING = /\bwithout\s+(?:(?:just|simply|only|even)\s+)?(?:saying|quoting|telling\s+(?:me|us)|giving\s+(?:me|us))(?![a-z])/gi;
/**
 * Someone else's words being passed on, just before them ("Jesus said, do not say…", "I told my friend, don't say…",
 * "she texted, don't tell me…"): a verb of saying, with whoever said it, and at most three words more. Not the member's
 * own request ("tell me straight, don't say…", "don't say that, and don't tell me…", "like I said, don't give me…").
 */
const PASSED_ON = new RegExp(
  String.raw`(?<!\b(?:don['’]?t|not|please|pls|plz)\s+|\b(?:as|like)\s+i\s+)\b(?:(?:says|said|saying|tells|told|telling|writes|wrote|written|reads|warn(?:s|ed)|command(?:s|ed)|teaches|taught|preach(?:es|ed)|quot(?:es|ed|ing)|ask(?:s|ed)|yell(?:s|ed)|shout(?:s|ed)|scream(?:s|ed)|beg(?:s|ged)|plead(?:s|ed)|text(?:s|ed)|post(?:s|ed)|repl(?:ies|ied)|answer(?:s|ed)|respond(?:s|ed)|whisper(?:s|ed)|snap(?:s|ped)|insist(?:s|ed)|add(?:s|ed)|jok(?:es|ed)|mutter(?:s|ed)|sings|sang|repeat(?:s|ed)|(?:i|we|they|people|folks|some|many|christians|preachers|pastors)\s+(?:(?:always|often|usually|all|just|used\s+to|like\s+to)\s+)?(?:say|tell|write|read|teach|preach|quote|warn))(?:\s+[A-Za-z][\w'’]*){0,3}|like(?:\s+(?:me|us|him|her|them|you|that))?)\s*[,:]?\s*$`,
  "i",
);
/** A verse reference just before them: the words after "Proverbs 20:22 —" are the verse's. */
const VERSE_BEFORE = /\b\d{1,3}:\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*$/;
/** "Explain suffering without saying…": the one asked to explain is the one not to say it. A clause between makes it someone else ("explain why Jesus left without saying…"). */
const ASKED_TO_ANSWER = /(?:^|[.?!;,:(\[—–-]\s*|\b(?:please|pls|plz|you|and|but|so|just)\s+)(?:answer|explain|respond|reply|help|talk|speak|describe|comfort|encourage)\b(?:\s+(?!(?:why|how|what|whether|if|that|when|who|where|because)\b)[\w'’]+){0,3}\s*$/i;
const THEN_ASKED_TO_ANSWER = /^[\s,;:—–-]*(?:(?:and|but|so|then|now|just)\s+)?(?:(?:please|pls|plz)\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:answer|explain|respond|reply|help|talk|speak|describe|comfort|encourage|tell\s+me|give\s+me|show\s+me)\b/i;
/** What may stand between the request and the quotation: "don't say that…", "don't give me the usual…". */
const BEFORE_QUOTATION = /(?:\s*[:,])?(?:\s+(?:that|(?:to\s+)?(?:me|us)|(?:things|something|anything|stuff)\s+like|like|the|a|an|another|some|any|your|usual|whole|old|same|standard|typical|classic|generic|canned|stock|pat|tired|clich[eé])(?![a-zé]))*\s*[:,]?\s*/y;
const NEXT_QUOTATION = /\s*(?:,\s*(?:(?:or|and|nor)\s+)?|\s(?:or|and|nor)\s+)(?:(?:even|just|also)\s+)?/y;
/** The quotation is the subject of what follows ('don't tell me "be anxious for nothing" means…'): the member is asking about it. */
const SAID_OF_IT = /^\s*(?:(?:really|actually|just|only|even|still|always|never)\s+)?(?:is|are|was|were|isn['’]?t|aren['’]?t|wasn['’]?t|means?|meant|appl(?:y|ies|ied)|refers?|teach(?:es)?|says?|doesn['’]?t|don['’]?t|didn['’]?t|(?:does|do|did|can|could|will|would|should|has|have|had|might|may|must)(?!\s+(?:you|i|we|he|she|they|it|god|jesus|my|the|this|that|there|anyone|someone)\b))(?![a-z'’])/i;
/** Words written with a leading apostrophe, which is not an opening quotation mark ("'til", "'cause"). */
const LEADING_APOSTROPHE = /^(?:til|cause|cos|coz|cuz|bout|em|tis|twas|round|fore|n)\b/i;

/**
 * Where the quotation that opens at `at` ends (just after its closing mark), or -1 when there is none. A mark opens a
 * quotation only after a space, a colon, a comma or a bracket, and closes one only after a letter or punctuation, so a
 * closing mark is never read as an opening one and two quotations are never joined. Single marks are apostrophes too:
 * one inside a word ("it's", "God's") closes nothing, and a quotation that runs into a second opening mark or on into
 * another sentence was never closed and is left alone.
 */
function quotationEnd(text: string, at: number): number {
  const open = text[at];
  if (at > 0 && !/[\s:,(\[]/.test(text[at - 1]!)) return -1;
  if (open === '"' || open === "“") {
    for (let i = at + 1; i < text.length && i <= at + 201; i++) {
      const ch = text[i]!;
      if (ch === "\n" || ch === "“") return -1;
      if (ch === '"' || ch === "”") return i === at + 1 || /\s/.test(text[i - 1]!) ? -1 : i + 1;
    }
    return -1;
  }
  if (open !== "'" && open !== "‘") return -1;
  if (!/[A-Za-z0-9]/.test(text[at + 1] ?? "") || LEADING_APOSTROPHE.test(text.slice(at + 1, at + 8))) return -1;
  for (let i = at + 1; i < text.length && i <= at + 81; i++) {
    const ch = text[i]!;
    const previous = text[i - 1]!;
    if (ch === "\n" || ch === '"' || ch === "“" || ch === "”" || ch === "‘" || (/\s/.test(ch) && /[.?!]/.test(previous))) return -1;
    if (ch !== "'" && ch !== "’") continue;
    if (/\s/.test(previous)) return -1;
    if (!/[A-Za-z]/.test(text[i + 1] ?? "")) return i + 1;
  }
  return -1;
}

/**
 * The question without the answers the member says they do not want: quotations straight after a request made to the
 * assistant, "(please) don't (just) say / tell me / give me / quote / answer with …", or "explain it without saying …".
 * Those words were being searched for and matched to topics, so a grieving member who wrote 'Please don't just say
 * "God has a plan"' was given the passages about God's plan.
 *
 * Only that is taken out. A quotation the member asks about stays: after a plain "not" or "doesn't" ('Why does the
 * Bible not say "Trinity"?'), where someone else is the one not saying it ('People don't quote "go and sin no more"',
 * 'Can I be saved without saying "the sinner's prayer"?'), in words passed on from Scripture or a teacher ('Jesus said,
 * do not say…'), or where the quotation is what the sentence goes on to speak about. When it is unclear, the member's
 * words stay in: a declined answer left in costs a passage or two, a question's own words taken out cost them all.
 */
export function withoutDeclined(text: string): string {
  const cuts: [number, number][] = [];
  /** The quotations straight after `from` (several when joined by a comma, "or" or "and"); returns where they end. */
  const quotations = (from: number): number => {
    BEFORE_QUOTATION.lastIndex = from;
    BEFORE_QUOTATION.exec(text);
    let at = BEFORE_QUOTATION.lastIndex;
    let end = -1;
    for (;;) {
      const close = quotationEnd(text, at);
      if (close < 0 || SAID_OF_IT.test(text.slice(close, close + 40))) break;
      cuts.push([at, close]);
      end = close;
      NEXT_QUOTATION.lastIndex = close;
      if (!NEXT_QUOTATION.exec(text)) break;
      at = NEXT_QUOTATION.lastIndex;
    }
    return end;
  };
  // Where the requests found so far ended, so that one joined to them is read as the same person asking.
  const ends = new Set<number>();
  for (const m of text.matchAll(PLEASE_NOT_TO)) {
    if (PASSED_ON.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    ends.add(quotations(m.index + m[0].length));
  }
  for (const m of text.matchAll(ASKS_NOT_TO)) {
    const start = m[1]!;
    // After a colon the words are usually someone else's ("Proverbs warns us: do not say…").
    if (start === ":") continue;
    // After "and" or "but" the one not saying it may be whoever the sentence is about ("people quote this but don't
    // quote that"), unless it is said to "me" or carries on a request just made ('don't tell me "…", and don't say "…"').
    if (m[2] && !/\s(?:me|us)$/i.test(m[3]!) && !ends.has(m.index)) continue;
    // Straight after a quotation, only as the next part of a request ('don't say "…" and don't say "…"').
    if (!start && m.index > 0 && !ends.has(m.index)) continue;
    if (/[;,—–-]$/.test(start)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index);
      if (PASSED_ON.test(before) || (/^(?:say|quote)$/i.test(m[3]!) && VERSE_BEFORE.test(before))) continue;
    }
    ends.add(quotations(m.index + m[0].length));
  }
  for (const m of text.matchAll(WITHOUT_SAYING)) {
    const sentence = Math.max(text.lastIndexOf(".", m.index), text.lastIndexOf("?", m.index), text.lastIndexOf("!", m.index), text.lastIndexOf("\n", m.index)) + 1;
    const before = text.slice(sentence, m.index);
    const found = cuts.length;
    const end = quotations(m.index + m[0].length);
    if (end < 0) continue;
    // "Without saying … , explain why …" asks it afterwards.
    const asked = before.trim() ? ASKED_TO_ANSWER.test(before) : THEN_ASKED_TO_ANSWER.test(text.slice(end, end + 60));
    if (!asked) cuts.length = found;
  }
  if (!cuts.length) return text;
  cuts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (const [a, b] of cuts) {
    if (a < at) continue;
    out += text.slice(at, a);
    at = b;
  }
  return out + text.slice(at);
}

/** The curated topic on testing teachers and what they teach (topic-index.ts). */
const TESTING_TEACHING = "testing-teaching";
/** A second topic gets a full share of passages only when the question names it nearly as strongly as the first. */
const SECONDARY_TOPIC_SHARE = 0.8;
/** How many passages of its list a topic gets when it is the only one the question names. */
const LONE_TOPIC_PASSAGES: Record<Depth, number> = { quick: 4, standard: 7, deep: 9 };
/** The fewest verses worth sending of a trusted passage that has to be cut to fit the room left. */
const MIN_CUT_VERSES = 4;
/**
 * How much a place in each list of further candidates counts when they are ranked together (fuseCandidates): in
 * proportion to how often each source's first three candidates were key passages that nothing else had given, on the
 * development set (topics' further passages 11.8%, the index's neighbours 6.2%, the curated passages matched one by one
 * 6.0%, the chapters of a person or place of the Bible the question names 9.7%). A verse whose words the question
 * repeats, three meaningful words in order, was a quotation about half the time.
 *
 * The search is the exception. Its passages were key 1.5% of the time on the development set, but that set is mostly
 * doctrine and pastoral questions, and its recall was the same whatever the search's weight (0.15 to 1). On a fresh set
 * with more narrative questions, written before it was run, a weight of 0.15 lost search passages that were key (the
 * Philistines' wars, the golden calf). So the search counts as much as the topics' further passages: where the index
 * has the subject, they agree or the index leads; where it does not, the search does.
 */
// names is 0 (off): on a fresh set the name chapters brought in a different person or thing of the same name (Job's
// Rahab, the sea monster, for Rahab of Jericho), which is unrelated Scripture. Off, the development set loses 1 key
// passage of 628 (263 -> 262). Back on only with homonym handling.
export const EXPANSION_WEIGHTS = { echo: 1.5, topics: 1, neighbours: 0.55, annotated: 0.5, names: 0, search: 1 } as const;
/** How many curated passages matched one by one are looked at, the first few as candidates and the rest as further ones. */
const ANNOTATED_FURTHER = 20;
/** How many topics the further candidates are drawn from (the question's own and the next ones it matches). */
const EXPANSION_TOPICS = 6;

/** A verse with one verse before it and two after (within its chapter): enough to read it in context. */
function inContext(ref: ScriptureRef): ScriptureRef {
  const v = ref.verseStart ?? 1;
  return { bookId: ref.bookId, chapter: ref.chapter, verseStart: Math.max(1, v - 1), verseEnd: Math.min(chapterLength(ref.bookId, ref.chapter), v + 2) };
}

/** Retrieval without knowledge documents (those need the database; see biblical-ai.ts). Pure over the app's data. */
export function retrieveScripture(asked: string, opts: RetrieveOptions): Omit<Retrieved, "documents"> {
  // Misspellings corrected for retrieval only ("trinty" → "trinity"); the model always sees the member's own words.
  // A person of today the question names ("Joel Osteen", "my friend Sarah Thompson") is who it is about, not its subject
  // in the Bible: the name is left out of topic matching and search (person-names.ts).
  // Nor are the words a member asks not to be told ('Please don't just say "God has a plan"') what they are asking for.
  const question = withoutDeclined(withoutPersonNames(correctSpelling(asked)));
  const base = RETRIEVAL_LIMITS[opts.depth];
  const scale = opts.roomScale && opts.roomScale > 1 ? Math.floor(opts.roomScale) : 1;
  const lim = scale === 1 ? base : { ...base, verses: base.verses * scale, passages: base.passages * scale };
  const languages = opts.areas.includes("languages") || LANGUAGE_CUE.test(question);
  const previous = (opts.previous ?? []).filter(Boolean).map((p) => withoutPersonNames(correctSpelling(p)));
  const lastPrevious = previous.at(-1) ?? null;
  // Possible eating-disorder signs in the question, a shared entry or the member's last two turns (the coach's rule):
  // the passages care.ts lists (the body disciplined, gluttony, eating that brings judgment) are held back unless the
  // member names them or they are the subject of the conversation (Phase 5 concerns-N1).
  const eatingCare = Boolean(opts.eatingCare) || needsEatingCare([asked, opts.shared, ...(opts.previous ?? []).slice(-2)]);
  // In a crisis, the passages of death-wishes, futility and judgment after death are held back the same way.
  const withheld = eatingCare && opts.crisis ? new Set([...withheldVerses(), ...crisisWithheldVerses()]) : eatingCare ? withheldVerses() : opts.crisis ? crisisWithheldVerses() : null;
  const candidates: Candidate[] = [];
  const push = (ref: ScriptureRef | null, priority: number, source: Source) => {
    if (ref && getPassage(ref).length) candidates.push({ ref, priority, source });
  };

  // 1. Named references (the passage being studied first).
  const byReference = [...(opts.passage ? [parseReference(opts.passage)] : []), ...findScriptureReferences(question)].filter((r): r is ScriptureRef => Boolean(r));
  // A verse the member quotes by its words is as much theirs as one they name (versesQuoted), unless that verse is
  // already within a passage they named.
  const quoted = versesQuoted(asked).filter((q) => !byReference.some((r) => r.bookId === q.bookId && verseIds(r).includes(verseIds(q)[0]!)));
  const named = [...byReference, ...quoted];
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

  // 1b. Verses whose words the question repeats without naming them ("the Lord is my shepherd, I shall not want"), in
  // context, unless a passage it names already holds them. Only those as sure as a quotation come here; the rest are
  // ranked with the further candidates below.
  const namedIds = new Set(named.flatMap((r) => verseIds(r)));
  const echoes = versesEchoed(question).filter((e) => !namedIds.has(verseIds(e.ref)[0]!));
  /** Each such candidate and the verse it was found for. */
  const echoed = new Map<Candidate, number>();
  echoes
    .filter((e) => e.sure)
    .forEach((e, i) => {
      const before = candidates.length;
      push(inContext(e.ref), 870 - i, "echo");
      if (candidates.length > before) echoed.set(candidates.at(-1)!, verseIds(e.ref)[0]!);
    });

  // 2b. Passages the planner suggested (checked against the BSB; text always from the BSB).
  (opts.suggested ?? []).forEach((r, i) => push(parseReference(r), 850 - i, "suggested"));

  // 3. Curated topics (pending theological review). In a follow-up with no topics of its own, the earlier question's.
  /** Further candidates from the index (ranked with the search after it, below). */
  const topicMore: (ScriptureRef | null)[] = [];
  const annotatedMore: ScriptureRef[] = [];
  if (opts.useTopics !== false) {
    const maxTopics = opts.depth === "deep" ? 3 : 2;
    // A question that weighs what a teacher, a church, a ministry or a book of today teaches (on the member's words as
    // typed) is also about how what is taught is tested, whoever it names: the first passages of that topic come
    // before the other curated ones. Its own, stricter test decides this, not the router's: these passages take the
    // place of others, so a question that merely mentions a pastor or quotes Paul must not get them.
    // One passage at quick depth, where room is small (examining teaching by the Scriptures); two at standard (testing
    // everything and holding to what is good as well); three at deep. One only, at any depth, when the planner chose
    // three or more passages: curated and search passages then share two places, and the subject's own curated
    // passage keeps one of them.
    if (weighsTeacherOfToday(asked)) {
      const testing = TOPICS.find((t) => t.id === TESTING_TEACHING)?.passages ?? [];
      const planned = new Set(candidates.filter((c) => c.source === "suggested").map((c) => formatReference(c.ref))).size;
      const lead = planned >= 3 || opts.depth === "quick" ? 1 : opts.depth === "standard" ? 2 : 3;
      testing.slice(0, lead).forEach((r, i) => push(parseReference(r), 830 - i, "topic"));
    }
    // Topics the question names (an alias whole), then topics whose name and passages cover most of its wording.
    const namedAll = matchTopics(question, EXPANSION_TOPICS, termWeight);
    const named = namedAll.slice(0, maxTopics);
    // Ranked only on the wording the named topics leave unexplained.
    const rankedAll = opts.useTopicRanking === false ? [] : rankTopics(question, termWeight, topicPassageWords, EXPANSION_TOPICS, 0.5, named);
    const ranked = rankedAll.slice(0, maxTopics);
    const own = [...named, ...ranked.filter((r) => !named.some((n) => n.topic.id === r.topic.id))].slice(0, maxTopics);
    const carried = own.length || !isFollowUp || !lastPrevious ? [] : matchTopics(lastPrevious, 1, termWeight);
    const per = opts.depth === "quick" ? 2 : opts.depth === "standard" ? 5 : 7;
    // The topic the question names most clearly gets its full share; a clearly weaker one, or one reached only through
    // scattered wording, gets half, so a secondary topic cannot crowd out the main one's passages or the search.
    const lead = own[0]?.score ?? 0;
    // A question that names one topic and nothing else gets more of it (its passages are listed most central first),
    // where a second topic would have stood: "how do I become a Christian" was given two gospel passages and then
    // three verses that merely contain the word "Christian" (Phase 5 pilot).
    const alone = own.length === 1 && named.length === 1 && !carried.length;
    const share = (m: (typeof own)[number], i: number) => (alone ? LONE_TOPIC_PASSAGES[opts.depth] : i === 0 || (named.includes(m) && m.score >= SECONDARY_TOPIC_SHARE * lead) ? per : Math.ceil(per / 2));
    // A weaker topic the question names in words of its own keeps the rest of its share for later: after the main
    // topic's passages and the passages matched one by one, and before word search, whose results are less sure. The
    // member asked about it ("divorce and remarriage, and how do I deal with my anger"), so it is not passed over for
    // verses that merely share a word.
    const lists = [...own, ...carried].map((m, i) => ({ first: share(m, i), passages: m.topic.passages.slice(0, named.includes(m) ? Math.max(per, share(m, i)) : share(m, i)) }));
    // Interleave: each topic's first passage, then each one's second, and so on.
    for (let k = 0; k < Math.max(per, ...lists.map((l) => l.passages.length)); k++) lists.forEach((l, ti) => push(l.passages[k] ? parseReference(l.passages[k]!) : null, (k < l.first ? 800 : 690) - k * 10 - ti, "topic"));
    // For the further candidates: the rest of these topics' passages, and the passages of the next topics the question
    // matches, interleaved in the same way (each one's first, then each one's second…).
    const further = [...own, ...carried, ...[...namedAll, ...rankedAll].filter((m) => ![...own, ...carried].some((o) => o.topic.id === m.topic.id))].slice(0, EXPANSION_TOPICS + carried.length);
    const given = new Map(lists.map((l, i) => [i, l.passages.length]));
    for (let k = 0; k < Math.max(0, ...further.map((m) => m.topic.passages.length)); k++)
      further.forEach((m, i) => {
        const p = m.topic.passages[k];
        if (p && k >= (given.get(i) ?? 0)) topicMore.push(parseReference(p));
      });
    // Curated passages matched one by one through their descriptions (document expansion). Who said something and
    // when are left out here too: "our pastor mentioned on Sunday that we should fast" is not about pastors.
    // Beside a topic, such a passage stands among the topic's own only when two of the question's words describe it
    // ("saved by grace" and Ephesians 2:4-10). One shared word is weaker than a topic: it waits until the topics have
    // had their share ("How do I forgive him?" got God's forgiveness of us between the passages on forgiving others),
    // and is left out when the word belongs to the wording that named a topic (the "trust" of "Why should I trust the
    // Bible?" is not also a question about trusting God). A name of God within that wording is no second word.
    if (opts.useAnnotated !== false) {
      const worded = withinWordings(question, named);
      let beside = 0;
      let later = 0;
      // The first `per` are candidates here; the next ones, on the same terms, are further candidates (below).
      annotatedPassages(subjectText(question), termWeight, ANNOTATED_FURTHER, worded).forEach((a, i) => {
        const besideTopics = !own.length || a.on.length >= 2;
        if (!besideTopics && worded.has(a.on[0]!)) return;
        if (i >= per) annotatedMore.push(a.ref);
        else if (besideTopics) push(a.ref, 795 - 10 * beside++, "topic");
        else push(a.ref, 685 - 10 * later++, "topic");
      });
    }
  }

  // A verse whose words the question repeats is read in the curated passage that holds it, when there is one and it
  // fits in a passage's room ("the Lord is my shepherd": the whole psalm, not its first verses and then the rest as a
  // second passage).
  for (const [c, verse] of echoed) {
    const whole = candidates.find((t) => t.source === "topic" && verseIds(t.ref).includes(verse) && verseIds(t.ref).length <= lim.perPassage);
    if (whole) c.ref = whole.ref;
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
  const searchList: ScriptureRef[] = [];
  for (let i = 0; i < Math.max(searched.length, singles.length); i++) {
    if (searched[i]) searchList.push(searched[i]!.ref);
    if (singles[i]) searchList.push(singles[i]!);
  }

  // 5b. The places left after the curated passages: the search results and the further candidates, ranked together
  // (retrieval round 2, candidate-expansion.ts). Before this, they went to the search alone, whose passages were key
  // passages 1.5% of the time. Anchored on what is already chosen: the index's neighbours of those passages; and
  // nothing already chosen is proposed again.
  const anchors = new Set(candidates.filter((c) => c.source !== "search" && c.source !== "language").flatMap((c) => verseIds(c.ref)));
  const chosenIds = new Set(candidates.flatMap((c) => verseIds(c.ref)));
  const lists: RankedList[] = [
    { name: "echo", weight: EXPANSION_WEIGHTS.echo, refs: echoes.filter((e) => !e.sure).map((e) => inContext(e.ref)) },
    { name: "topics", weight: EXPANSION_WEIGHTS.topics, refs: topicMore.filter((r): r is ScriptureRef => Boolean(r)) },
    { name: "neighbours", weight: EXPANSION_WEIGHTS.neighbours, refs: opts.useTopics === false ? [] : topicNeighbours(anchors, { exclude: chosenIds }) },
    { name: "annotated", weight: EXPANSION_WEIGHTS.annotated, refs: annotatedMore },
    { name: "names", weight: EXPANSION_WEIGHTS.names, refs: nameChapters(question, { score: direct }) },
    { name: "search", weight: EXPANSION_WEIGHTS.search, refs: searchList },
  ];
  // No cap per book: on the development set it changed nothing, and on a fresh set it cut short a story told in one book.
  fuseCandidates(lists, { exclude: chosenIds, max: 2 * lim.passages }).forEach((c, i) => push(c.ref, 600 - 2 * i, "expansion"));

  // Assemble within the budget: most trusted first; a passage mostly covered by one already chosen is skipped.
  candidates.sort((a, b) => b.priority - a.priority);
  const passages: PromptPassage[] = [];
  const chosen: { ref: ScriptureRef; source: Source }[] = [];
  // Where each passage sent came from (same order as `passages`; a chapter's opening has its chapter's source).
  const passageSources: Source[] = [];
  const covered = new Set<number>();
  let verses = 0;
  // `exempt`: a passage the member named, or the subject of the conversation, which is never held back. `also`: verses
  // that passages still to come will take (used when room is kept for them, below).
  const taken = (n: number, exempt: boolean, also?: Set<number>) => covered.has(n) || Boolean(also?.has(n)) || (!exempt && withheld !== null && withheld.has(n));
  // The verses of a passage that would be sent with at most `cap` of them, or null when there is nothing to send.
  const pick = (ref: ScriptureRef, cap: number, exempt: boolean, also?: Set<number>): number[] | null => {
    const allIds = verseIds(ref);
    if (!allIds.length) return null;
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
    if (ids.some((n) => taken(n, exempt, also))) {
      let run: number[] = [];
      let bestRun: number[] = [];
      for (const n of ids) {
        if (taken(n, exempt, also)) run = [];
        else {
          run.push(n);
          if (run.length > bestRun.length) bestRun = [...run];
        }
      }
      if (bestRun.length < 2 && !(bestRun.length === 1 && ids.length === 1)) return null;
      ids = bestRun;
    }
    return ids.length ? ids : null;
  };
  // The same for a passage that has to be cut to fewer verses than `pick` gives it. The verses already sent are set
  // aside first, and the window is chosen among the rest: as many verses as fit, in one run, the part that best
  // matches the question (its opening with nothing to go on). Choosing the window first and removing what had been
  // sent afterwards left a cut passage with nothing, or with a verse or two, when its best part was already there.
  const pickCut = (ref: ScriptureRef, cap: number, exempt: boolean): number[] | null => {
    const runs: number[][] = [];
    let run: number[] = [];
    for (const n of verseIds(ref)) {
      if (!taken(n, exempt)) run.push(n);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    const size = Math.min(cap, Math.max(0, ...runs.map((r) => r.length)));
    if (size < 2) return null;
    let best: number[] | null = null;
    let bestSum = -1;
    for (const r of runs) {
      let sum = 0;
      for (let i = 0; i < r.length; i++) {
        if (direct) sum += direct[r[i]!]!;
        if (direct && i >= size) sum -= direct[r[i - size]!]!;
        if (i >= size - 1 && sum > bestSum) {
          bestSum = sum;
          best = r.slice(i - size + 1, i + 1);
        }
      }
    }
    return best;
  };
  // Sends the chosen verses of a passage, within the verse limit.
  const send = (ref: ScriptureRef, ids: number[], list: PromptPassage[]): boolean => {
    if (!ids.length || verses + ids.length > lim.verses) return false;
    const first = refOf(ids[0]!);
    const last = refOf(ids[ids.length - 1]!);
    if (first.bookId !== last.bookId) return false;
    const sent: ScriptureRef = { bookId: first.bookId, chapter: first.chapter, verseStart: first.verseStart, ...(last.chapter !== first.chapter ? { chapterEnd: last.chapter } : {}), ...(ids.length > 1 ? { verseEnd: last.verseStart } : {}) };
    // Labelled with the verses actually sent, so the model never cites text it didn't see.
    const reference = ids.length === verseIds(ref).length ? formatReference(ref) : formatReference(sent);
    const vs = getPassage(sent);
    if (!vs.length) return false;
    for (const n of ids) covered.add(n);
    verses += ids.length;
    list.push({ reference, text: vs.map((v) => v.text).join(" ") });
    return true;
  };
  const add = (ref: ScriptureRef, cap: number, list: PromptPassage[], exempt = false): boolean => {
    const ids = pick(ref, cap, exempt);
    return ids !== null && send(ref, ids, list);
  };
  // With the planner's suggestions (three or more), curated-topic and search passages are capped at two: judged
  // independently, most of the rest were unrelated (62–67%), while the suggestions were 63% directly relevant
  // (RETRIEVAL.md, fifth round). Fewer verses are sent; key-passage recall changes by about one point.
  const nSuggested = new Set(candidates.filter((c) => c.source === "suggested").map((c) => formatReference(c.ref))).size;
  const capOther = nSuggested >= 3 ? 2 : Infinity;
  let other = 0;
  // A passage the member named or the planner chose that is longer than the room left is cut to fit (its part that
  // best matches the question), not passed over for a shorter, less trusted one: "Deuteronomy 5:1–21" had been
  // dropped whole, and the next passage sent instead (Phase 5 pilot review).
  // The cut takes only room that no later passage needs. Cut to all the room left, "Romans 8 and Romans 12 with John
  // 3:16" lost John 3:16 to eleven verses of Romans 12. So room is first kept for the passages still to come that
  // would be sent whole were this one passed over (named ones, the subject of the conversation, the planner's, and
  // the verses with a word asked about when those come before every curated passage), and nothing else may take it
  // before their turn. If that leaves fewer than MIN_CUT_VERSES, the planner's longer passages give up their room,
  // the last first: its list is in order of importance, and the part sent in their place is never shorter than they
  // are (Deuteronomy 5:1–21 before 5:22–33). Named passages and short ones (at most half the per-passage limit)
  // never give theirs up: with too little left even so, the long passage is passed over, as it always was.
  const short = Math.floor(lim.perPassage / 2);
  const firstOther = candidates.findIndex((c) => c.source === "topic" || c.source === "search" || c.source === "expansion");
  const heldFor = new Map<Candidate, number>();
  const held = () => [...heldFor.values()].reduce((a, b) => a + b, 0);
  for (const [at, c] of candidates.entries()) {
    if (passages.length >= lim.passages) break;
    const isOther = c.source === "topic" || c.source === "search" || c.source === "expansion";
    if (isOther && other >= capOther) continue;
    const theirs = c.source === "named" || c.source === "follow-up";
    // Its turn has come: what was kept for it is its own to use.
    heldFor.delete(c);
    if (passages.length + heldFor.size >= lim.passages) continue;
    const room = lim.verses - verses - held();
    let ids = pick(c.ref, lim.perPassage, theirs);
    if (!ids) continue;
    const keep: { later: Candidate; n: number; firm: boolean }[] = [];
    if (ids.length > room) {
      if (!(theirs || c.source === "suggested") || room < MIN_CUT_VERSES) continue;
      let left = room;
      let places = lim.passages - passages.length - heldFor.size - 1;
      const coming = new Set<number>();
      for (let j = at + 1; j < candidates.length && places > 0; j++) {
        const later = candidates[j]!;
        if (heldFor.has(later)) continue;
        const laterTheirs = later.source === "named" || later.source === "follow-up";
        if (!laterTheirs && later.source !== "suggested" && !(later.source === "language" && (firstOther < 0 || j < firstOther))) continue;
        const need = pick(later.ref, lim.perPassage, laterTheirs, coming);
        if (!need || need.length > left) continue;
        left -= need.length;
        places--;
        for (const n of need) coming.add(n);
        keep.push({ later, n: need.length, firm: laterTheirs || need.length <= short });
      }
      for (let k = keep.length - 1; k >= 0 && left < MIN_CUT_VERSES; k--) {
        if (keep[k]!.firm) continue;
        left += keep[k]!.n;
        keep.splice(k, 1);
      }
      if (left < MIN_CUT_VERSES) continue;
      // Cutting can only add: a passage whose ordinary choice of verses fits the room is sent as it always was (above).
      ids = pickCut(c.ref, Math.min(lim.perPassage, left), theirs);
      if (!ids) continue;
    }
    if (send(c.ref, ids, passages)) {
      for (const k of keep) heldFor.set(k.later, k.n);
      chosen.push({ ref: c.ref, source: c.source });
      passageSources.push(c.source);
      if (isOther) other++;
      // A whole chapter the member named, longer than the limit: its opening verses as well, when the part sent leaves
      // them out (Phase 5, Stage B C16: Psalm 136 was sent as 136:10–25, and the answer quoted 136:1 from memory).
      // They are an extra: not sent in room or in a place kept for a passage still to come.
      const opening = verseIds(c.ref)[0];
      if (theirs && c.ref.verseStart == null && c.ref.chapterEnd == null && opening !== undefined && !covered.has(opening) && passages.length + heldFor.size < lim.passages) {
        const start: ScriptureRef = { bookId: c.ref.bookId, chapter: c.ref.chapter, verseStart: 1, verseEnd: Math.min(3, chapterLength(c.ref.bookId, c.ref.chapter)) };
        const first = pick(start, 3, true);
        if (first && first.length <= lim.verses - verses - held() && send(start, first, passages)) passageSources.push(c.source);
      }
    }
  }

  // 6. Cross references of the passages the question is about: those it names or the conversation is about (from their
  // first verses), or else every passage chosen. Ranked by how many of those passages point to them and whether another
  // source of candidates proposed them too (retrieval round 2, crossReferenceConsensus); before, they were taken in
  // order from the first passage alone, and were key passages 2.2% of the time on the development set.
  const crossRefs: PromptPassage[] = [];
  if (lim.crossRefs) {
    const targets = chosen.filter((c) => c.source === "named" || c.source === "follow-up").map((c) => c.ref);
    const support = new Set(lists.filter((l) => l.name !== "search").flatMap((l) => l.refs.flatMap((r) => verseIds(r))));
    const from = targets.length ? targets : chosen.map((c) => c.ref);
    for (const r of crossReferenceConsensus(from, { support, exclude: covered, versesPer: targets.length ? 2 : 6, max: 4 * lim.crossRefs })) {
      if (crossRefs.length >= lim.crossRefs) break;
      add(r, 6, crossRefs);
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
