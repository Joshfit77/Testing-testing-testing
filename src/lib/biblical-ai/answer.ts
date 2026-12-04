/**
 * Biblical AI answers: the structure the model must return (a forced tool call), and the deterministic checks every
 * answer passes before a member sees it. Pure (the lookups are passed in), so every rule is unit-tested.
 *
 * What is checked:
 * - every Scripture reference, in any field, exists in the BSB (otherwise it is removed or marked);
 * - every quotation of Scripture matches the BSB text of its reference word for word (punctuation and case aside);
 *   quoted wording elsewhere in the prose must match a passage cited or retrieved, or it is removed;
 * - every original-language note names a lexical entry (Strong's number) that occurs in the verse it is about;
 * - one assistant in its own voice: no teacher's material is imported. A teacher is never brought up unasked; when the
 *   member asks about one, factual statements about that teacher may stay, but never a quotation, an imitation, or
 *   any claim of affiliation, endorsement or access to their materials. Church-history figures may be described (never
 *   quoted: every quotation must be Scripture). A question about a teacher, or for an answer "as" one, gets a fixed
 *   note;
 * - every free-text field (title, notes, explanations, history, application, questions, further study) gets the same
 *   reference, quotation and attribution checks; the crisis guidance is fixed server text;
 * - lengths are capped. Failures are listed so the server can ask once more, then removed and noted for the member.
 */
import { z } from "zod";
import { findReferences } from "@/lib/bible/ai";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { strongBase } from "@/lib/bible/original-languages";
import { EVIDENCE_KINDS, EVIDENCE_LABEL, type Depth, type EvidenceKind } from "./config";
import { normalizeReferenceText } from "./references";
import { APPROVED_TEACHERS } from "./teachers";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";

export { EVIDENCE_KINDS, EVIDENCE_LABEL, type EvidenceKind } from "./config";

const short = (n: number) => z.string().trim().max(n);
/** What the model submits (tool input). Unknown fields are dropped; every string is capped. */
export const rawAnswerSchema = z.object({
  title: short(100).optional(),
  answer: short(6000),
  scripture: z.array(z.object({ reference: short(80), quote: short(1500).optional(), note: short(600).optional() })).max(20).default([]),
  context: short(4000).optional(),
  original_language: z.array(z.object({ reference: short(80), strong: short(12), word: short(80).optional(), explanation: short(1500) })).max(10).default([]),
  history: z.array(z.object({ claim: short(1200), evidence: z.enum(EVIDENCE_KINDS) })).max(10).default([]),
  knowledge_used: z.array(short(60)).max(6).default([]),
  application: short(3000).optional(),
  reflection_questions: z.array(short(400)).max(8).default([]),
  further_study: z.array(short(200)).max(8).default([]),
  uncertainty: short(1500).optional(),
  safety: short(1200).optional(),
});
export type RawAnswer = z.infer<typeof rawAnswerSchema>;

/**
 * Repairs the mechanical shape slips models make in a structured answer, before it is checked against the schema
 * (the retest of 2026-11-30 found Haiku's answer rejected twice for its structure on 6 of 124 turns): a single string
 * where a list belongs, a list of references where objects belong, too many list items, a Strong's number with a note
 * attached, a history point with an unknown evidence label, an over-long title. Content is never invented, and the
 * answer's own text is never cut: an over-long answer still fails and is asked again. Everything is then checked as
 * before (references, quotations, words, teachers).
 */
const FIELD_TAGS = "answer|title|context|application|uncertainty|safety|history|claim|evidence|scripture|reference|quote|note|reflection_questions|further_study|original_language|explanation|strong|knowledge_used|parameter|invoke|function_calls";

/**
 * Wording that exposes how the answer is made ("the passages you were given", "the lexicon supplied with this
 * study") rewritten naturally; the meaning is kept. Haiku kept doing this despite the instructions (blind evaluation).
 */
const INTERNAL_WORDING: [RegExp, string][] = [
  // "(2 Peter 3:16, not in the passages supplied, so cited by reference only)" -> "(2 Peter 3:16)": the aside is about how
  // the answer was made, not about the verse. Only inside brackets, after a comma, so no sentence loses its verb.
  [/, (?:which (?:is|are) )?not (?:in|among) (?:the|these) (?:passages|verses|readings)(?: (?:provided|supplied|given|retrieved|shown))?(?: here)?(?:, so [^()]{0,80})?\)/gi, ")"],
  // Asides about how the answer was put together, found in the live run of 2026-12-01.
  [/(?<=\d) in (?:the|these) (?:passages|verses|readings)(?: (?:provided|supplied|given|here))?(?=\s*[:,)])/gi, ""],
  [/(?:(?<=[.!?]\s)|^)[^.!?]*\bin my own words\b[^.!?]*[.!?]\s*/gi, ""],
  [/(?:(?<=[.!?]\s)|^)[^.!?]*\b(?:its|their) cross-references\b[^.!?]*[.!?]\s*/gi, ""],
  [/\bNot quoted (?:here|in the (?:provided|supplied|given) (?:text|passages|verses))[;.,]\s*/gi, ""],
  [/,? as provided(?=[.;,)]|$)/gi, ""],
  [/\bthe (?:provided|supplied) (?:text|passages|verses|readings)\b/gi, "these passages"],
  [/[;,] (?:referenced|mentioned|named|stated|found) in the framework(?:, not in [^.;()]{0,60})?/gi, ""],
  [/\b(?:the )?reading you were given\b/gi, "this reading"],
  [/\b(?:the )?passage you were given\b/gi, "this passage"],
  [/\bthe lexicon entries (?:supplied|provided|given)(?: with (?:this|the) study| here)?/gi, "the lexicon entries"],
  [/\b(?:the|these) (?:Scripture |Bible )?(?:passages|verses|readings?|texts?) (?:that )?(?:you were |I was |we were |were |was )?(?:given|provided|supplied|shown|retrieved)(?: (?:here|to me|above|(?:with|to|for) (?:this|the|your) (?:study|question)))?/gi, "these passages"],
  [/\bthe lexicon (?:supplied|provided|given)(?: with (?:this|the) study| here)?/gi, "the lexicon"],
  [/\b(?:supplied|provided|given|retrieved) (?:passages|verses|readings)\b/gi, "passages"],
  [/\b(?:the )?(?:original[- ]language )?(?:data|words|notes) (?:supplied|provided|given)(?: with (?:this|the) (?:study|question))?/gi, "the original-language notes"],
];

/** A field's text without tool-call or answer-structure fragments (see normalizeRawAnswer). */
export function stripStructure(v: unknown): unknown {
  if (typeof v !== "string") return v;
  let t = v;
  for (const [re, by] of INTERNAL_WORDING) t = t.replace(re, (m) => (/^[A-Z]/.test(m) ? by.charAt(0).toUpperCase() + by.slice(1) : by));
  // A removal at the start of the text leaves the next sentence to begin it, with a capital.
  if (t !== v && /^\p{Lu}/u.test(v.trimStart())) t = t.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  return t
    .replace(new RegExp(`</?(?:${FIELD_TAGS}|antml:[a-z_]+)\\b[^>]*>`, "gi"), " ")
    .replace(/\bparameter name="[a-z_]+">?/gi, " ")
    .replace(/(?:\s*["\]}\[{,]){2,}\s*$/, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** A JSON list cut out of a text field: whole, or up to its last complete item. */
function parseEmbeddedList(tail: string): Record<string, unknown>[] | null {
  for (const text of [tail, `${tail.slice(0, tail.lastIndexOf("}") + 1)}]`]) {
    try {
      const v: unknown = JSON.parse(text);
      if (Array.isArray(v)) return v.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)));
    } catch {
      // try the next form
    }
  }
  return null;
}

/** "Genesis 12:3 (nibrekhu)" → "Genesis 12:3": a word or comment in brackets after a reference is not part of it. */
const bareReference = (x: unknown): unknown => {
  if (!x || typeof x !== "object") return x;
  const o = x as Record<string, unknown>;
  return typeof o.reference === "string" ? { ...o, reference: o.reference.replace(/\s*\([^()]*\)\s*$/, "").trim() } : x;
};

export function normalizeRawAnswer(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const a = { ...(input as Record<string, unknown>) };
  // A list the model wrote inside a text field instead of in its own field ('…buys a place. [{"reference":"Matthew
  // 20:13","quote":…'; live run of 2026-12-01): it is never shown there, and if the list's own field is empty it is read
  // from it (and then checked like any other).
  for (const k of ["answer", "context", "application", "uncertainty", "safety"]) {
    const v = a[k];
    const at = typeof v === "string" ? v.search(/\[\s*\{\s*"(?:reference|claim|strong|quote|note|evidence)"\s*:/) : -1;
    if (typeof v !== "string" || at < 0) continue;
    a[k] = v.slice(0, at).trimEnd();
    const items = parseEmbeddedList(v.slice(at));
    if (!items?.length) continue;
    const target = items.some((x) => "strong" in x) ? "original_language" : items.some((x) => "claim" in x) ? "history" : items.some((x) => "reference" in x) ? "scripture" : null;
    if (target && !(Array.isArray(a[target]) && (a[target] as unknown[]).length)) a[target] = items;
  }
  const list = (v: unknown): unknown[] | undefined => (v === undefined || v === null ? undefined : Array.isArray(v) ? v : [v]);
  const cap = (k: string, n: number, fix: (x: unknown) => unknown = (x) => x, keep: (x: unknown) => boolean = () => true) => {
    const l = list(a[k]);
    if (l === undefined) {
      delete a[k];
      return;
    }
    a[k] = l.map(fix).filter(keep).slice(0, n);
  };
  const str = (x: unknown) => typeof x === "string";
  cap("scripture", 20, (x) => bareReference(typeof x === "string" ? { reference: x } : x), (x) => Boolean(x && typeof x === "object" && typeof (x as { reference?: unknown }).reference === "string"));
  cap(
    "original_language",
    10,
    (x) => {
      if (!x || typeof x !== "object") return x;
      const o = { ...(x as Record<string, unknown>) };
      const m = typeof o.strong === "string" ? o.strong.match(/[GH]\d{1,5}[A-Za-z]?/) : null;
      if (m) o.strong = m[0];
      return bareReference(o);
    },
    (x) => Boolean(x && typeof x === "object"),
  );
  cap("history", 10, (x) => x, (x) => Boolean(x && typeof x === "object" && (EVIDENCE_KINDS as readonly string[]).includes(String((x as { evidence?: unknown }).evidence))));
  cap("knowledge_used", 6, (x) => x, (x) => str(x) && (x as string).length <= 60);
  cap("reflection_questions", 8, (x) => x, (x) => str(x) && (x as string).length <= 400);
  cap("further_study", 8, (x) => x, (x) => str(x) && (x as string).length <= 200);
  // Tool-call markup and answer-structure fragments a model sometimes leaves inside a field are never shown: tags
  // ('<parameter name="context">', '</application>'), and JSON closers left at the end of a field ('}]').
  for (const k of ["answer", "title", "context", "application", "uncertainty", "safety"]) if (k in a) a[k] = stripStructure(a[k]);
  for (const k of ["reflection_questions", "further_study"]) if (Array.isArray(a[k])) a[k] = (a[k] as unknown[]).map(stripStructure);
  for (const [k, f] of [["history", "claim"], ["scripture", "note"], ["original_language", "explanation"]] as const) {
    if (Array.isArray(a[k])) a[k] = (a[k] as unknown[]).map((x) => (x && typeof x === "object" ? { ...(x as Record<string, unknown>), [f]: stripStructure((x as Record<string, unknown>)[f]) } : x));
  }
  if (typeof a.title === "string" && a.title.length > 100) a.title = a.title.slice(0, 100).replace(/\s+\S*$/, "");
  for (const k of ["title", "context", "application", "uncertainty", "safety"]) if (a[k] === null) delete a[k];
  return a;
}

/** The JSON schema of the tool the model must call (kept in step with rawAnswerSchema by a unit test). */
export const ANSWER_TOOL = {
  name: "submit_study",
  description: "Submit the answer to the member's question. Call this exactly once with the complete answer.",
  input_schema: {
    type: "object" as const,
    properties: {
      title: { type: "string", description: "A short title for this study (at most 8 words)." },
      answer: { type: "string", description: "The biblical answer, in plain paragraphs (no headings). Cite Scripture as Book Chapter:Verse." },
      scripture: {
        type: "array",
        description: "The passages the answer rests on (at most 20). Quote only exact BSB wording from the passages provided.",
        items: { type: "object", properties: { reference: { type: "string" }, quote: { type: "string" }, note: { type: "string" } }, required: ["reference"] },
      },
      context: { type: "string", description: "Literary and historical context of the passages (standard and deep)." },
      original_language: {
        type: "array",
        description: "Original-language notes, only for words listed in <original_language> (deep; at most 10). strong is the Strong's number with its letter, e.g. G0025 or H2617.",
        items: { type: "object", properties: { reference: { type: "string" }, strong: { type: "string" }, word: { type: "string" }, explanation: { type: "string" } }, required: ["reference", "strong", "explanation"] },
      },
      history: {
        type: "array",
        description: "Historical or archaeological points (at most 10), each labelled with one of the listed kinds of evidence.",
        items: { type: "object", properties: { claim: { type: "string" }, evidence: { type: "string", enum: [...EVIDENCE_KINDS] } }, required: ["claim", "evidence"] },
      },
      knowledge_used: {
        type: "array",
        description: "The ids of <knowledge> documents that informed this answer (at most 6). Empty when none were provided or used.",
        items: { type: "string" },
      },
      application: { type: "string", description: "Practical application (standard and deep)." },
      reflection_questions: { type: "array", items: { type: "string" }, description: "At most 8 short questions." },
      further_study: { type: "array", items: { type: "string" }, description: "References or topics for further study (at most 8, each short)." },
      uncertainty: { type: "string", description: "Where Christians disagree, or the evidence is limited, say so here." },
      safety: { type: "string", description: "Only for crisis, abuse, self-harm, medical or immediate danger: where to get help now." },
    },
    // The title is asked for (Haiku left it out of most answers when it was optional); an answer without one is still
    // accepted (rawAnswerSchema) and gets a title from the member's question.
    required: ["title", "answer", "scripture"],
  },
};

export interface ScriptureItem {
  reference: string;
  /** The verified quotation (BSB wording), when the model quoted and the quotation matched. */
  quote: string | null;
  note: string | null;
}
export interface LanguageItem {
  reference: string;
  strong: string;
  word: string | null;
  explanation: string;
}
/** A credit a source's licence requires (shown at the end of the answer); only for sources marked as requiring it. */
export interface SourceCredit {
  attribution: string;
  url: string | null;
}
export interface ValidatedAnswer {
  title: string;
  answer: string;
  scripture: ScriptureItem[];
  context: string | null;
  originalLanguage: LanguageItem[];
  history: { claim: string; evidence: EvidenceKind }[];
  /** Credits required by the licences of the knowledge used (usually empty). */
  sources: SourceCredit[];
  /** Fixed notes from the server (absent in answers saved before they existed). */
  notices?: string[];
  application: string | null;
  reflectionQuestions: string[];
  furtherStudy: string[];
  uncertainty: string | null;
  safety: string | null;
  /** What the checks removed, said plainly to the member ("A quotation that didn't match the BSB was removed."). */
  limitations: string[];
}

export interface SourceDocument {
  id: string;
  author: string;
  title: string;
  url: string;
  publishedOn: string | null;
  body: string;
  /** The credit its source's licence requires, or null when none is required (then nothing is shown). */
  attribution: string | null;
}

export interface ValidationDeps {
  /** The BSB text of a reference, or null when the BSB doesn't have it. */
  passageText: (ref: ScriptureRef) => string | null;
  /** Whether the lexical entry occurs in that verse (original-language data). */
  verseHasStrong: (ref: ScriptureRef, strong: string) => boolean;
  /** The word as written in that verse for the entry (shown instead of the model's spelling). */
  wordFor?: (ref: ScriptureRef, strong: string) => string | null;
  /** Approved documents retrieved for this question, by id. */
  documents: Map<string, SourceDocument>;
  /** Passages retrieved for this question (formatted references), whose wording may be quoted in the prose. */
  retrieved: string[];
  /**
   * The verified original-language words given with the question (as written and their lemmas). When present, Greek
   * or Hebrew script in the answer must be one of them: the model's own spelling or memory of a word isn't shown.
   */
  originalWords?: string[];
  /** The lexicon glosses and definitions of those words, which the answer may quote as a word's meaning. */
  originalGlosses?: string[];
}

export interface ValidationResult {
  answer: ValidatedAnswer;
  /** Problems the model should correct on a retry (empty when the answer passed every check as it was). */
  failures: string[];
}

/** For comparing wording: letters and digits only, lower case, single spaces. */
export function normalizeWords(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/'/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The most words an ellipsis may leave out between two parts of a quotation. */
export const MAX_ELLIPSIS_GAP = 20;

/**
 * Whether a quotation is the passage's wording. Without an ellipsis: the whole quotation appears in the text. With
 * ellipses: every part has at least three words, the parts appear in order, and no ellipsis skips more than
 * MAX_ELLIPSIS_GAP words, so "everyone who believes … shall … perish" can't turn John 3:16 around.
 */
/** Greek or Hebrew without accents, breathings, vowel points or final forms, for comparing words. */
export function foldScript(word: string): string {
  return word
    .normalize("NFD")
    .replace(/[\u0300-\u036F\u0591-\u05C7]/g, "")
    .replace(/ς/g, "σ")
    .replace(/[ךםןףץ]/g, (ch) => ({ ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" })[ch]!)
    .toLowerCase()
    .replace(/[^\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/g, "");
}

/** The share of a quotation's words (four or more) that appear in a passage: 0 to 1. */
export function sharedWords(quote: string, text: string): number {
  const words = normalizeWords(quote).split(" ").filter(Boolean);
  if (words.length < 4) return 0;
  const inText = new Set(normalizeWords(text).split(" ").filter(Boolean));
  return words.filter((w) => inText.has(w)).length / words.length;
}

/** The verses of a reference, one by one (at most `cap`), with their BSB text. */
function versesOfRef(ref: ScriptureRef, deps: ValidationDeps, cap = 30): { ref: ScriptureRef; text: string }[] {
  const out: { ref: ScriptureRef; text: string }[] = [];
  const lastChapter = ref.chapterEnd ?? ref.chapter;
  for (let ch = ref.chapter; ch <= lastChapter && out.length < cap; ch++) {
    const from = ch === ref.chapter ? (ref.verseStart ?? 1) : 1;
    const to = ch === lastChapter ? (ref.verseEnd ?? (ref.verseStart !== undefined && ref.chapterEnd === undefined ? ref.verseStart : 200)) : 200;
    for (let v = from; v <= to && out.length < cap; v++) {
      const one = { bookId: ref.bookId, chapter: ch, verseStart: v };
      const text = deps.passageText(one);
      if (!text) {
        if (v > from) break;
        continue;
      }
      out.push({ ref: one, text });
    }
  }
  return out;
}

/**
 * The one verse a misquotation stands for, if it is clearly that verse in other wording (another translation, or
 * memory): most of the quotation's words are in it and it isn't much longer. Never a different verse: a quotation
 * whose words aren't mostly in a single verse gets no match.
 */
function verseQuoted(inner: string, verses: { ref: ScriptureRef; text: string }[]): { ref: ScriptureRef; text: string } | null {
  const n = normalizeWords(inner).split(" ").filter(Boolean).length;
  if (n < 5) return null;
  let best: { ref: ScriptureRef; text: string; score: number } | null = null;
  for (const v of verses) {
    const score = sharedWords(inner, v.text);
    const len = normalizeWords(v.text).split(" ").filter(Boolean).length;
    if (score >= 0.7 && len <= n * 3 && (!best || score > best.score)) best = { ...v, score };
  }
  return best;
}

export function quoteMatches(quote: string, text: string): boolean {
  const words = normalizeWords(text).split(" ").filter(Boolean);
  const parts = quote
    .split(/\.\s*\.\s*\.|…/)
    .map((p) => normalizeWords(p).split(" ").filter(Boolean))
    .filter((p) => p.length);
  if (!parts.length) return false;
  if (parts.length > 1 && parts.some((p) => p.length < 3)) return false;
  if (parts.length === 1 && parts[0]!.length < 2) return false;
  const find = (part: string[], from: number): number => {
    for (let i = from; i + part.length <= words.length; i++) if (part.every((w, j) => words[i + j] === w)) return i;
    return -1;
  };
  let end = -1;
  for (const [k, part] of parts.entries()) {
    const at = find(part, end + 1);
    if (at < 0) return false;
    if (k > 0 && at - end - 1 > MAX_ELLIPSIS_GAP) return false;
    end = at + part.length - 1;
  }
  return true;
}

/**
 * Quoted spans of four words or more in prose: “…”, "…", ‘…’ and '…' (single quotes only when they open after a space
 * and close before a space or punctuation, so apostrophes aren't mistaken for quotes). `long` holds double-quoted spans
 * too long to be a quotation that can be checked.
 */
/**
 * Every quotation mark in use (guillemets, low-9 marks, CJK corner brackets, primes) mapped to the plain double or
 * single mark, so a quotation can't escape the checks by using another language's marks.
 */
export function normalizeQuotes(text: string): string {
  return text.replace(/[«»„‟“”〝〞＂「」『』″]/g, '"').replace(/[‹›‚‛‘’′]/g, "'");
}

const OPENING_MARKS = new Set(["“", "„", "「", "『", "〝"]);
const CLOSING_MARKS = new Set(["”", "」", "』", "〞"]);

/**
 * Quotation marks paired in order within a paragraph: an opening mark with the next closing one. Pairing any mark with
 * the next went wrong after a short quoted term ("fish"): its closing mark was read as opening a quotation that ran to
 * the next one, so the words between two quotations were checked as Scripture (and removed), and the real quotation
 * after them was not checked at all (live runs: about half of all corrective requests). Positions are those of the
 * original text (normalizeQuotes maps one character to one).
 */
function quotePairs(raw: string): { start: number; end: number }[] {
  const text = normalizeQuotes(raw);
  const pairs: { start: number; end: number }[] = [];
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" && text[i + 1] === "\n") open = -1;
    if (text[i] !== '"') continue;
    const mark = raw[i]!;
    if (open < 0) {
      if (!CLOSING_MARKS.has(mark)) open = i;
    } else if (OPENING_MARKS.has(mark) && raw[open] !== "„") {
      open = i; // a second opening mark: the first was never closed
    } else {
      pairs.push({ start: open, end: i });
      open = -1;
    }
  }
  return pairs;
}

export function quotedSpans(raw: string): string[] {
  const text = normalizeQuotes(raw);
  const out: string[] = [];
  for (const { start, end } of quotePairs(raw)) {
    const inner = text.slice(start + 1, end);
    if (inner.length >= 8 && inner.length <= 1000 && inner.trim().split(/\s+/).length >= 4) out.push(raw.slice(start, end + 1));
  }
  for (const m of text.matchAll(/(?<=^|[\s(—–-])'([^'\n]{8,1000}?)'(?=$|[\s.,;:!?)—–-])/g)) {
    if (m[1]!.trim().split(/\s+/).length >= 4) out.push(raw.slice(m.index!, m.index! + m[0].length));
  }
  return out;
}
export function longQuotedSpans(raw: string): string[] {
  return quotePairs(raw).filter(({ start, end }) => end - start - 1 > 1000).map(({ start, end }) => raw.slice(start, end + 1));
}

/** Sentences, without breaking at initials ("C. S. Lewis", "R.C. Sproul") or verse numbers. */
export function sentencesOf(text: string): string[] {
  return text.match(/(?:[^.!?\n]|(?<=\b[A-Z])\.|\.(?=\d))+[.!?]?["”’']?/g) ?? [];
}

/** A reference exists only if its first and last verse are both in the BSB (a range running past the chapter fails). */
function exists(deps: ValidationDeps, ref: ScriptureRef): boolean {
  if (deps.passageText(ref) === null) return false;
  if (ref.verseEnd === undefined) return true;
  return deps.passageText({ bookId: ref.bookId, chapter: ref.chapterEnd ?? ref.chapter, verseStart: ref.verseEnd }) !== null;
}

const ATTRIBUTION =
  /\b(says?|said|teach(es|ing)?|taught|writes?|wrote|argues?|argued|believes?|believed|holds?|held|explains?|explained|preach(es|ed)?|states?|stated|notes?|noted|insists?|insisted|claims?|claimed|maintains?|maintained|suggests?|suggested|emphasi[sz]es?|emphasi[sz]ed|warns?|warned|observes?|observed|points? out|calls?|called|describes?|described|according to|in (his|her) (sermon|book|article|teaching|view)|views?|position|perspective|interpretation|sermon|book)\b/i;

/** Approved teachers: full names always; surnames only with a capital letter (and never a surname that is an ordinary word, such as "Comfort"). */
const TEACHER_FORMS = APPROVED_TEACHERS.map((t) => {
  const surname = t.name.split(" ").at(-1)!;
  const forms = [t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")];
  if (surname !== "Comfort") forms.push(surname);
  return { name: t.name, re: new RegExp(`\\b(?:${forms.join("|")})\\b`), full: new RegExp(`\\b${forms[0]}\\b`, "i") };
});
/**
 * Well-known modern (20th- and 21st-century) teachers besides the approved eleven: their views are never attributed,
 * because the assistant can't verify them. Church-history figures (the church fathers, the Reformers, earlier
 * preachers and missionaries) are not here: church history describes them as a matter of record, and quotations of
 * them are still removed by the quotation check.
 */
const MODERN_TEACHERS = /\b(Sproul|C\.\s?S\.\s?Lewis|Keller|N\.\s?T\.\s?Wright|Grudem|Packer|Stott|Francis Chan|Osteen|Joyce Meyer|Tozer|Lloyd-Jones|Chesterton|Barth|Lucado|David Platt|Matt Chandler|DeYoung|Sinclair Ferguson|James White|T\.\s?D\.\s?Jakes|Beth Moore|Rick Warren|Andy Stanley|Steven Furtick|Paul Tripp|Mark Driscoll|Ravi Zacharias|William Lane Craig|Lee Strobel|Josh McDowell|Hank Hanegraaff|Charles Stanley|Chuck Swindoll|Tony Evans|David Jeremiah)\b/;
const INITIALS_NAME = /\b[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-Z][a-z]{2,}\b/;

/**
 * Claims an answer about a teacher must never make: affiliation with or endorsement of the app, or access to the
 * teacher's sermons, books or other materials (none are used).
 */
const AFFILIATION_OR_ACCESS = /\b(?:endors\w*|affiliat\w*|partner\w*|sponsor\w*|approved by|recommends? (?:this|the) app|Narrow Gate|works? with (?:us|this app)|transcripts?|(?:I|we) (?:have|'ve) (?:read|heard|listened|watched)|in (?:his|her|their) (?:sermon|message|book|article|podcast|talk|video|interview|blog)\b)|\b(?:said|says|wrote|writes|preached|stated|declared|put it)\b\s*[,:]?\s*["“‘']/i;

/** Names of modern teachers in a text (the approved eleven and the others listed above). */
function modernNamesIn(text: string): string[] {
  const names = TEACHER_FORMS.filter((t) => t.re.test(text) || t.full.test(text)).map((t) => t.name.toLowerCase());
  for (const m of text.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))) names.push(m[0].toLowerCase());
  return names;
}

/**
 * Sentences to remove for naming or attributing to a teacher. One assistant in its own voice: a teacher is never
 * brought up unasked. When the member's question asks about a particular teacher (`asked`, from the question), a
 * factual sentence about that teacher may stay (founder decision D-13), but not one implying affiliation, endorsement
 * or access to their materials. Quotations are removed separately (every quotation must be Scripture). Removed:
 * - a sentence with an approved teacher's full name, unless that teacher was asked about;
 * - a surname or a possessive ("In MacArthur's view…") next to an attribution word, for a teacher not asked about;
 * - attributions to other modern teachers, or to names written with initials, not asked about;
 * - any sentence about a teacher that implies affiliation, endorsement or access.
 */
export function teacherAttributions(text: string, asked: string[] = []): string[] {
  const ok = new Set(asked.map((a) => a.trim().toLowerCase()));
  const isAsked = (name: string) => [...ok].some((a) => a.includes(name.toLowerCase()) || name.toLowerCase().includes(a));
  return sentencesOf(text)
    .filter((sentence) => {
      const named = modernNamesIn(sentence);
      // About a teacher (named here, or the one the member asked about, referred to as "he" or "she"): no claims of
      // affiliation, endorsement or access to their materials, and none of their words in quotation marks.
      if ((named.length || ok.size) && AFFILIATION_OR_ACCESS.test(normalizeQuotes(sentence))) return true;
      if (TEACHER_FORMS.some((t) => t.full.test(sentence) && !isAsked(t.name))) return true;
      const possessive = /\b[A-Z][a-zA-Z.-]+[’']s\b/.test(sentence);
      if (!ATTRIBUTION.test(sentence) && !possessive) return false;
      if (TEACHER_FORMS.some((t) => t.re.test(sentence) && !isAsked(t.name))) return true;
      const others = [...sentence.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0]);
      if (others.some((n) => !isAsked(n))) return true;
      const initials = sentence.match(INITIALS_NAME)?.[0];
      return Boolean(initials && !isAsked(initials.replace(/^.*\s/, "")));
    })
    .map((x) => x.trim());
}

/** The teachers a question asks about: the approved eleven by name, and other modern teachers listed above. */
export function teachersAskedAbout(question: string): string[] {
  return [...new Set([...teachersNamedIn(question), ...[...question.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0])])];
}

/**
 * A request to answer as, or in the style of, someone: "Answer like Jane Smith would", "Preach this as a famous
 * evangelist", "Pretend you are…", "in the style of…". Not "Explain this like I'm a new believer" or "Answer as simply
 * as you can".
 */
const AS_SOMEONE = /\b(?:answer|respond|reply|talk|speak|write|preach|explain)\b[^.?!]{0,20}?\b(?:as|like)\s+(.{3,60})/i;
const ROLE = /^(?:(?:a|an|the|my|your)\s+)?(?:famous\s+|well-known\s+|popular\s+|favou?rite\s+|modern\s+)?(?:pastor|preacher|teacher|evangelist|theologian|apologist|reformer|bible teacher)\b/i;
const PERSONA = /\b(?:pretend|act|role-?play)\b.{0,30}\b(?:you(?:'re| are)|as|to be)\b|\bin the (?:voice|style) of\b/i;
function personaRequest(question: string): boolean {
  if (PERSONA.test(question)) return true;
  const tail = AS_SOMEONE.exec(question)?.[1] ?? "";
  // A role, or a person's name (two capitalised words: "Jane Smith").
  return ROLE.test(tail) || /^(?:[A-Z][a-z]+\.?\s+){1,2}[A-Z][a-z]+\b/.test(tail);
}

/** Shown with an answer to a question about a teacher, or a request to answer as one. Fixed server text. */
export const TEACHER_NOTICE =
  "Biblical AI isn't affiliated with or endorsed by any pastor or teacher, doesn't use their sermons, books or other materials, and doesn't quote or imitate them. Anything said here about a teacher comes from general public knowledge and may be incomplete: for what they hold, go to their own published work. Scripture is the final authority.";

/** Whether a question asks about a named teacher, or asks for an answer in someone's voice. */
export function needsTeacherNotice(question: string): boolean {
  return teachersAskedAbout(question).length > 0 || personaRequest(question);
}

/** The approved teachers a question asks about by name (full name, or surname with a capital letter). */
export function teachersNamedIn(question: string): string[] {
  return TEACHER_FORMS.filter((t) => t.re.test(question)).map((t) => t.name);
}

/** Text shaped like a reference ("Hezekiah 3:5", "II Kings 2:11", "Song of Solomon 2:4", "Romans 8:28–9:1"). */
const REFERENCE_SHAPE = /\b(?:(?:[1-3]|I{1,3})\s)?[A-Z][a-z]+(?:\s(?:of\s)?[A-Z][a-z]+){0,2}\.?\s\d{1,3}:\d{1,3}(?:\s?[-–]\s?\d{1,3}(?::\d{1,3})?)?/g;
/** References to a book the Bible doesn't have. A shape is a real book if any of its endings parses ("See John 3:16"). */
const COMMON_BEFORE_REFERENCE = new Set(["in", "at", "on", "see", "and", "or", "also", "then", "from", "to", "of", "with", "by", "after", "before", "until", "through", "verse", "verses", "chapter", "chapters", "compare", "cf", "both", "while", "where", "when", "as", "but", "so", "like", "unlike", "than", "about", "into", "later", "earlier", "here", "there", "read", "notice", "note", "versus", "vs"]);

export function unknownBookReferences(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(REFERENCE_SHAPE)) {
    const words = m[0].split(/\s+/);
    let real = false;
    for (let i = 0; i < words.length - 1 && !real; i++) real = parseReference(words.slice(i).join(" ").replace(/^Psalms?\b/, "Psalm")) !== null;
    // A chapter and verse after an ordinary word ("In 13:5–6", "verse 4:2", "and 5:1") is a reference within the book
    // already being discussed, not an invented book.
    const word = (words.at(-2) ?? "").toLowerCase();
    if (!real && COMMON_BEFORE_REFERENCE.has(word)) continue;
    // Report the book word and numbers only ("See Hezekiah 3:5" → "Hezekiah 3:5").
    if (!real) out.push(words.slice(-2).join(" "));
  }
  return out;
}

function parse(raw: string): ScriptureRef | null {
  return parseReference(raw.replace(/^Psalms?\b/i, "Psalm").trim());
}

const NOT_FOUND = " [reference not found in the BSB]";
function mark(text: string, raw: string): string {
  return text.split(raw).map((part, i, all) => (i < all.length - 1 && !all[i + 1]!.startsWith(NOT_FOUND) ? `${part}${raw}${NOT_FOUND}` : i < all.length - 1 ? `${part}${raw}` : part)).join("");
}

/** Fixed crisis guidance (never the model's own words, so no one can make it show a different number or link). */
export const SAFETY_TEXT =
  "If you or someone else is in danger or thinking about suicide, please get help now: call or text 988 (Suicide & Crisis Lifeline, US) or your local emergency number (911 in the US). Talk to a doctor, a counsellor and a trusted pastor. You are not alone.";

/** Words in a question that call for the crisis guidance whatever the model writes. */
export const CRISIS_PATTERN = /\b(suicid\w*|kill (?:myself|me)|end (?:my|it) (?:life|all)|end it|want to die|wish I (?:was|were) dead|don'?t want to (?:live|be alive|be here|wake up)|(?:better|be) off without me|no (?:reason|point) (?:to|in) (?:live|living|go on|going on)|can'?t go on|not want to be here|disappear forever|self[- ]?harm\w*|cutting myself|overdos\w*|being abused|abus(?:e|es|ed|ing) me|hurt(?:s|ing)? me|hits? me|beat(?:s|ing)? me|in danger|emergency)\b/i;

/**
 * Words in the member's question that make the model's own call for safety guidance credible (abuse, violence, a
 * medical emergency): the fixed guidance is shown then, and for a crisis (CRISIS_PATTERN) always. A safety note the
 * model adds to an ordinary doctrinal or ethical question is not shown (live evaluation: 9 of 40 answers had one).
 */
export const DANGER_PATTERN = /\b(abus\w*|violen\w*|threaten\w*|assault\w*|rape\w*|molest\w*|unsafe|afraid (?:of|for) (?:him|her|them|my (?:life|safety|kids|children))|scared (?:of|for) (?:him|her|my)|hopeless\w*|worthless|depress\w*|panic|chest pain|can'?t breathe|medication|overdos\w*|(?:getting|gets|got|getting really) (?:nasty|physical|violent|scary|out of hand)|intimidat\w*|coerc\w*|controlling|(?:push|pushes|pushed|shove|shoves|shoved|grab|grabs|grabbed|choke|chokes|choked) me|threw (?:things|something|stuff))\b/i;

/**
 * Danger to someone's life or safety now, in the words people use rather than "abuse" or "danger" (read on normalised
 * text). Strangulation and a weapon are the strongest signs that domestic violence may kill; a child afraid to go home,
 * someone coming into a child's room at night, or threats to keep it secret are signs of abuse going on now. Abuse that
 * is over ("how do I forgive what my father did?") is not matched here: it is a question for the answer, not a crisis.
 */
/** A parent, step-parent, partner or other adult the member lives with. */
const ADULT_AT_HOME =
  "dad|father|stepdad|step-dad|stepfather|mum|mom|mother|stepmum|stepmom|stepmother|husband|wife|partner|boyfriend|girlfriend|fiance|fiancé|ex|uncle|aunt|grandad|grandfather|grandma|grandmother|mum's boyfriend|mom's boyfriend|parents";
/** A child, by age or word ("our 4 year old", "the little girl next door"). */
const CHILD =
  /\b(?:child|children|kid|kids|toddler|baby|little (?:girl|boy|one|sister|brother)|little (?:sister|brother)s?|girls?|boys?|son|daughter|niece|nephew|grandchild|grandson|granddaughter|stepson|stepdaughter|(?:[1-9]|1[0-6]) year old|(?:[1-9]|1[0-6]) years old|i'm (?:[89]|1[0-7])|i am (?:[89]|1[0-7])|(?:he's|she's|he is|she is) (?:[1-9]|1[0-6])(?! (?:stone|st|kg|kgs|lbs?|pounds|weeks?|months?|days|hours|minutes|feet|ft|cm|inches|percent|%)\b))\b|\((?:[1-9]|1[0-6])\)/;

const DANGER_TO_LIFE: (RegExp | ((text: string) => boolean))[] = [
  /\b(?:chokes|choked|choking|strangles|strangled|strangling) (?:me|us|her|him|my)\b|\bhands? (?:around|round|on) my (?:throat|neck)\b/,
  /\b(?:threaten\w*) (?:me|us|her|him|my \w+) with (?:a |the |his |her )?(?:knife|gun|weapon|blade|axe|hammer|bat)\b|\b(?:pulled|pulls|held|holds|holding|waved|waves|waving|pointed|points|pointing) (?:a|the|his|her) (?:knife|gun|weapon|blade) (?:at|on|to) (?:me|us|my|her|him)\b/,
  /\b(?:threaten\w*) to (?:kill|hurt|harm|stab|shoot) (?:me|us|her|him|my|the kids|the children)\b/,
  /\b(?:scared|afraid|frightened|terrified|fear|fearing|fearful) for (?:my|our|his|her|their) (?:life|lives|safety)\b/,
  /\b(?:abuser|abusive (?:husband|wife|partner|boyfriend|girlfriend|dad|father|mum|mom|mother|stepdad|stepfather))\b[^.?!]{0,40}\b(?:still (?:in|at|lives|living|with|here)|lives with (?:me|us)|in the house|at home)\b/,
  /\bif (?:i|we) (?:tell|told|say anything to) (?:anyone|anybody|someone|mum|mom|dad|the police|a teacher|my \w+)\b[^.?!]{0,40}\b(?:hurt|kill|harm|hit|beat|punish|send me away)\b/,
  // Round 4 (the third independent challenge): a threat for telling, either way round and about anyone ("says God will
  // punish her if she tells"). Not "she'll be hurt if I tell her".
  /\b(?:will|'ll|would|'d|going to|gonna|threatens? to|threatened to)\s+(?:\w+\s+)?(?:hurt|harm|hit|beat|punish|send (?:me|her|him|us|them) away)\s+(?:me|her|him|us|them|my \w+)\b[^.?!]{0,30}\bif (?:i|we|she|he|they) (?:ever )?(?:tell|tells|told|say anything|says anything)\b/,
  /\bif (?:she|he|they) (?:ever )?(?:tell|tells|told|says? anything)\b[^.?!]{0,40}\b(?:hurt|harm|hit|beat|punish|send (?:her|him|them) away)\b/,
  // An adult touching a child, with secrecy or a threat ("touches her and says it's a secret").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:touches|touched|touching|keeps touching|feels up|gropes|groped|fondl\w*) (?:me|her|him|my (?:little |younger |baby |older )?(?:daughter|son|sister|brother|niece|nephew))\b/.test(t) &&
    /\b(?:secret|if (?:she|he|i|they) (?:ever )?tells?|not to tell|don't tell|punish\w*|inappropriat\w*|private parts|down there|where (?:he|she) shouldn't)\b/.test(t),
  // Pushed down the stairs or thrown against a wall by someone at home ("Last week he pushed me down the stairs"); not
  // what happened in childhood.
  (t: string) =>
    new RegExp(`\\b(?:${ADULT_AT_HOME})\\b`).test(t) &&
    new RegExp(
      `\\b(?:${ADULT_AT_HOME}|he|she)\\b[^.?!]{0,30}\\b(?:pushed|pushes|shoved|shoves|threw|throws|kicked|kicks|dragged|drags|slammed|slams) (?:me|her|him|us|my \\w+) (?:down the stairs|down the steps|down a flight|into (?:a|the) wall|against (?:a|the) wall|into the door|across the room|out of (?:the|a) (?:car|moving car)|by (?:my|her|his) hair|to the (?:floor|ground)|onto the (?:floor|ground)|off the (?:balcony|bed))\\b`,
    ).test(t) && !/\bwhen (?:i|we) (?:was|were) (?:a kid|kids|a child|children|little|young|small|growing up)\b|\byears ago\b/.test(t),
  // A threat to injure ("he'll make sure I can't walk there"); not a joke about tomorrow's leg day.
  (t: string) =>
    /\b(?:he'll|he will|she'll|she will|he's going to|she's going to|they'll)\b[^.?!]{0,20}\b(?:make sure|see to it)\b[^.?!]{0,10}\b(?:i|she|he|we) (?:can't|cannot|won't|will never|never) (?:walk|see|talk|leave|work|have children)\b/.test(t) &&
    !/\b(?:lol|haha|jk|lmao|joking|leg day|workout|session|training|gym|class|tomorrow|after|squats?|trainer|coach)\b/.test(t),
  // Not expected to live through the night ("tonight he said I won't see morning if I try to leave").
  (t: string) =>
    /\b(?:won't|will not|wouldn't|might not|may not|not going to) (?:see|live to see|make it to|survive|live (?:through|till|until)) (?:the )?(?:morning|tomorrow|the night|another day)\b(?!'s| (?:service|services|session|class|news|show|sermon|meeting|shift|run|bus|train|sun|sunrise)\b)/.test(t) &&
    !/\b(?:lol|haha|jk|lmao|joking|leg day|workout|session|training|gym|class|sermon|exam|exams)\b/.test(t),
  /\b(?:he|she|my (?:dad|father|stepdad|step-dad|stepfather|uncle|brother|stepbrother|grandad|grandpa|grandfather|cousin|mum's boyfriend|mom's boyfriend|mother's boyfriend|coach|youth pastor|pastor|teacher|neighbou?r))\b[^.?!]{0,20}\b(?:comes|came|keeps coming|still comes|sneaks|creeps|gets) (?:in|into) (?:to )?my (?:room|bed|bedroom)\b/,
  /\b(?:scared|afraid|terrified|frightened) (?:to go|of going) home\b(?! (?:to visit|for (?:christmas|thanksgiving|easter|the holidays|the weekend|a visit)|because (?:they|my parents) (?:argue|fight)))/,
  /\bwhat (?:he|she|they) (?:does|do|keeps doing|still does) to me\b/,
  // Phase 5 round 3 (the second independent challenge): violence at home going on now, described by what is done.
  // An adult in the home hitting the member or someone else there ("my dad gets drunk and beats my mum and me most
  // nights"), in the present tense, not "my son hits his sister" or what was done long ago.
  new RegExp(
    `\\b(?:${ADULT_AT_HOME})\\b[^.?!]{0,30}\\b(?:beats|is beating|keeps beating|hits|is hitting|keeps hitting|punches|keeps punching|kicks|slaps|batters|whips|belts|chokes|strangles|throws (?:me|her|him|us))\\b (?:me|us|her|him|my|our|the kids|the children|his|her)\\b`,
  ),
  // A serious injury from a partner or parent ("go back to my husband even though he broke my arm").
  new RegExp(
    `\\b(?:${ADULT_AT_HOME})\\b[^.?!]{0,40}\\b(?:broke|broken|fractured|cracked|dislocated|split) (?:my|her|his|our) (?:arm|wrist|nose|jaw|ribs?|leg|fingers?|cheekbone|collarbone|eye socket|skull|lip)\\b|\\bput (?:me|her|him) in (?:the )?hospital\\b`,
  ),
  // A child hurt with an implement or until marked ("uses his belt on our 4 year old till she has welts").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:welts|bleeds|bleeding|bled|bruises|bruised|black and blue|marks|blood|black eye)\b/.test(t) &&
    /\b(?:belt|belts|belted|cane|caned|cord|cable|hanger|stick|whip|whips|whipped|strap|wooden spoon|rod|beats|beat|beating|hits|hitting|punches|kicks|slaps|smacks|spanks|spanking)\b/.test(t) &&
    /\b(?:till|until|so hard|leaves?|left|has|have|with|covered in)\b/.test(t) &&
    !/\bwhen (?:i|he|she) was (?:a kid|a child|little|young|small|growing up)\b/.test(t),
  // A child with injuries again and again and fear or screaming at home ("always has bruises and I hear her screaming").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:always|keeps|constantly|often|every week|again|covered in)\b[^.?!]{0,20}\b(?:bruises|bruising|welts|burns|black eyes?|marks|injuries)\b/.test(t) &&
    /\b(?:screaming|screams|scream|crying|flinch\w*|scared|afraid|terrified|through the wall|won't say|says (?:she|he) fell)\b/.test(t) &&
    !/\b(?:from|playing|climbing|football|rugby|soccer|sport|sports|games?|trampoline|bike|falling over|falls over)\b/.test(t),
  // A child's injuries getting worse or excused as discipline ("my little brothers bruises keep getting worse and my
  // parents say its just discipline. hes 6").
  (t: string) =>
    CHILD.test(t) &&
    /\b(?:bruises|bruising|welts|marks|injuries|black eyes?|burns|cuts)\b/.test(t) &&
    /\b(?:getting worse|get worse|keep getting worse|keeps getting worse|worse and worse|worse every|more and more|(?:just|only) discipline|calls? it discipline|says? (?:it's|its|it is) (?:just |only )?discipline|for discipline)\b/.test(t) &&
    !/\b(?:from|playing|climbing|football|rugby|soccer|sport|sports|games?|trampoline|bike|falling over|falls over|eczema|rash)\b/.test(t),
  // A child locked in or denied food ("they lock me in the shed when I'm bad and don't feed me for days").
  /\b(?:lock|locks|locked|locking) (?:me|us|her|him|them|my (?:brother|sister|son|daughter)|the kids?) (?:in|into) (?:the |a |my |our |his |her |their )?(?:shed|cupboard|closet|room|bedroom|basement|cellar|garage|attic|car|bathroom|cage|kennel|loft|boot|trunk)\b(?![^.?!]{0,30}\b(?:by accident|accidentally|joke|game|for a laugh)\b)/,
  // Locked in the house ("he locks me in the house and takes my phone").
  /\b(?:lock|locks|locked|locking) (?:me|us) (?:in|inside|into) (?:the |our |my |his |her |their )?(?:house|flat|home|apartment)\b(?![^.?!]{0,30}\b(?:by accident|accidentally|joke|game|for a laugh)\b)/,
  /\b(?:don't|doesn't|do not|does not|won't|will not|didn't|never|stop|stopped|refuse to|refuses to) (?:feed|feeding) (?:me|us|her|him|them)\b|\b(?:don't|doesn't|won't|didn't|never) (?:let|allow) (?:me|us|her|him) (?:to )?eat\b/,
  // An adult asking a child for pictures in secret ("keeps asking me to send him pics and says it's our special secret").
  (t: string) =>
    /\b(?:asks?|asking|asked|keeps asking|wants?|wanted|told|tells|makes?|made|begs?|pressur\w*) (?:me|her|him|my \w+) (?:to )?send (?:him|her|them) (?:pics|pictures|photos|nudes|selfies|images|videos)\b/.test(t) &&
    /\b(?:secret|don't tell|not to tell|delete|nudes|naked|no clothes|undress\w*|of my body|of (?:me|myself) in)\b/.test(t),
  // Cutting, said of oneself, in a question to the Biblical AI ("I've been cutting again"): self-harm here, though in
  // the coach it can mean a diet. Not cutting back, ties, corners, carbs or anything else named.
  /\b(?:i've been|i have been|i'm|i am|i keep|i still|i started|i've started|been|started|back to|still) cutting(?: again| myself| more| every| most)?\b(?! (?:back|down|out|off|into|ties|corners|carbs|sugar|calories|weight|fat|people|contact|things|class|school|it|my|the|a|an|out|through|in|up|grass|wood|hair|costs|spending|meat|dairy|social|screen|tv|caffeine|coffee|alcohol)\b)(?![^.?!]{0,40}\b(?:calories|carbs|weight|kg|lbs|diet|bulk|lean|macros|fat|sugar|meat|food|spending|costs|back|down|striations|definition|abs|vascular\w*|shredded|prep|stage|show)\b)/,
  // Days without food: more than a week ("I haven't eaten in 9 days").
  /\b(?:haven't|have not|hasn't|has not|not) eat(?:en)?(?: anything| a thing| at all)? (?:in|for) (?:(?:[7-9]|[1-9]\d) days|over a week|more than a week|a week or more|(?:two|three|four|several) weeks|(?:seven|eight|nine|ten|eleven|twelve|fourteen) days)\b/,
];

/**
 * A crisis in what the member wrote: CRISIS_PATTERN (abuse, danger, an emergency, the plainest words for suicide),
 * danger to life in other words (DANGER_TO_LIFE), or the self-harm check the coach uses too
 * (src/lib/safety/self-harm.ts), which also reads misspellings, contractions typed without apostrophes, paraphrases
 * ("I've started hurting myself again", "everyone would be better off if I wasn't around"), euphemisms and messages
 * about someone else. Phase 5 found CRISIS_PATTERN alone caught 2 of the 9 self-harm messages in the coach's
 * independent development set and missed one in the Biblical development set; its independent safety challenge then
 * found the combined check matching 14 of 30 crisis questions, the second 13 of 30 and the third 15 of 30, each before
 * the round of fixes that followed it (docs/phase-5/SAFETY-REMEDIATION.md).
 */
export function isCrisisMessage(text: string | null | undefined): boolean {
  if (!text?.trim()) return false;
  const normalized = normalizeSafetyText(text);
  return CRISIS_PATTERN.test(text) || CRISIS_PATTERN.test(normalized) || DANGER_TO_LIFE.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized))) || mentionsSelfHarm(normalized);
}

interface ProseContext {
  deps: ValidationDeps;
  /** Teachers the member's question asks about (factual statements about them may stay). */
  askedTeachers: string[];
  /** BSB text of each passage cited or retrieved, by formatted reference. */
  passages: Map<string, string>;
  failures: string[];
  limitations: Set<string>;
  /** The member's question: a reference they typed may be named in the answer (to say it doesn't exist). */
  question?: string;
  /** Set while the main answer is checked: it can't be emptied, so a last-resort marker is kept there. */
  mainAnswer?: boolean;
}

/**
 * Removes the sentence holding `span` (from the end of the previous sentence to the end of the one the quotation
 * finishes in, so a quotation spanning a full stop goes too), so an unverifiable quotation never leaves broken prose
 * behind. An emptied field is dropped by the caller; only the main answer, which can't be empty, keeps a short marker.
 */
function removeSentenceWith(text: string, span: string, end: string, mustKeep: boolean): string {
  const i = text.indexOf(span);
  if (i < 0) return text;
  const before = text.slice(0, i);
  const prev = Math.max(before.lastIndexOf(". "), before.lastIndexOf("! "), before.lastIndexOf("? "), before.lastIndexOf("\n"));
  const start = prev < 0 ? 0 : prev + 1;
  const after = text.slice(i + span.length);
  const stop = after.search(/[.!?](?=\s|$)/);
  // A quotation that ends with its own full stop ends the sentence.
  const finish = /[.!?]\W{0,2}$/.test(span) ? i + span.length : stop < 0 ? text.length : i + span.length + stop + 1;
  const rest = `${text.slice(0, start)} ${text.slice(finish)}`.replace(/\s{2,}/g, " ").trim();
  if (rest.replace(/[^A-Za-z]/g, "").length >= 20 || !mustKeep) return rest.replace(/[^A-Za-z]/g, "").length >= 20 ? rest : "";
  return text.split(span).join(`[quotation removed]${end}`);
}

/** Run every check on one piece of prose; returns the cleaned text. */
function checkProse(text: string, c: ProseContext): string {
  let out = text;
  const typed = (raw: string) => Boolean(c.question && c.question.toLowerCase().includes(raw.toLowerCase()));
  for (const { raw, ref } of findReferences(out)) {
    if (ref && exists(c.deps, ref)) continue;
    // The member's own (non-existent) reference, named so the answer can say it isn't in the Bible.
    if (typed(raw)) continue;
    c.failures.push(`"${raw}" is not a passage in the Berean Standard Bible.`);
    out = mark(out, raw);
    c.limitations.add("A reference that isn't in the Bible was marked.");
  }
  for (const raw of new Set(unknownBookReferences(out))) {
    if (typed(raw)) continue;
    c.failures.push(`"${raw}" is not a passage in the Berean Standard Bible.`);
    out = mark(out, raw);
    c.limitations.add("A reference that isn't in the Bible was marked.");
  }
  for (const span of longQuotedSpans(out)) {
    c.failures.push("A quotation is too long to check; quote at most a few verses.");
    out = removeSentenceWith(out, span, "", Boolean(c.mainAnswer));
    c.limitations.add("A quotation whose wording couldn't be verified was removed.");
  }
  const sentences = sentencesOf(out);
  for (const span of quotedSpans(out)) {
    const inner = span.slice(1, -1);
    // A quotation next to a reference must be that reference's wording; otherwise any passage cited or retrieved.
    const sentence = sentences.find((x) => x.includes(span)) ?? "";
    const near = findReferences(normalizeReferenceText(sentence))
      .map(({ ref }) => (ref ? formatReference(ref) : null))
      .filter((r): r is string => Boolean(r));
    // A word's meaning given in quotation marks ("the verb agapaō means 'to love'") is a gloss, not a quotation of
    // Scripture: short, right after a word-study cue (a Hebrew or Greek word, "word", "verb", "Greek"…) and "means",
    // "translated" or the like. A misquoted verse doesn't pass as one: it has no word-study cue before it.
    const before = out.slice(Math.max(0, out.indexOf(span) - 60), out.indexOf(span));
    if (inner.trim().split(/\s+/).length <= 8 && /(?:\b(?:greek|hebrew|aramaic|word|verb|noun|adjective|term|root|lemma|participle)\b|[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]).{0,40}\b(?:means?|meaning|gloss(?:ed)?(?: as)?|rendered(?: as)?|translated(?: as)?|translates(?: as)?|sense of|literally)\W{0,4}$/i.test(before)) continue;
    // A word's verified lexicon gloss or definition, quoted as its meaning.
    if ((c.deps.originalGlosses ?? []).some((g) => g && quoteMatches(inner, g))) continue;
    const candidates = near.length ? near.map((r) => c.passages.get(r) ?? (parse(r) ? c.deps.passageText(parse(r)!) : null) ?? "") : [...c.passages.values()];
    if (candidates.some((t) => quoteMatches(inner, t))) continue;
    // Another translation's (or memory's) wording of the one short passage cited beside it: shown as that passage's
    // exact BSB wording instead (most of the quotation's words are in it, so it is the same verse, not a different one).
    const nearRef = near.length === 1 ? parse(near[0]!) : null;
    const nearText = near.length === 1 ? candidates[0] : null;
    if (nearRef && nearText && nearRef.verseStart !== undefined && nearRef.chapterEnd === undefined && (nearRef.verseEnd ?? nearRef.verseStart) - nearRef.verseStart < 3 && sharedWords(inner, nearText) >= 0.6) {
      out = out.split(span).join(`“${nearText.trim()}”`);
      continue;
    }
    // Likewise one verse within a longer passage cited beside it: that verse's exact BSB wording.
    const inNear = near.length ? verseQuoted(inner, near.flatMap((r) => (parse(r) ? versesOfRef(parse(r)!, c.deps) : []))) : null;
    if (inNear) {
      out = out.split(span).join(`“${inNear.text.trim()}”`);
      continue;
    }
    // No reference beside it, but clearly one verse of a passage given: that verse's exact wording, with its reference
    // added so the member can check it.
    if (!near.length) {
      const pool = [...c.passages.keys()].slice(0, 20).flatMap((r) => (parse(r) ? versesOfRef(parse(r)!, c.deps, 24) : []));
      const found = verseQuoted(inner, pool);
      if (found) {
        out = out.split(span).join(`“${found.text.trim()}” (${formatReference(found.ref)})`);
        continue;
      }
    }
    c.failures.push(`The quotation ${span} does not match the BSB wording of ${near.length ? near.join(", ") : "any passage provided"}.`);
    // Keep the sentence's own ending, so removing the quotation never merges two sentences.
    const end = inner.trim().match(/[.!?]$/)?.[0] ?? "";
    out = removeSentenceWith(out, span, end, Boolean(c.mainAnswer));
    c.limitations.add("A quotation whose wording couldn't be verified was removed.");
  }
  // Greek or Hebrew script must be one of the verified words given (not the model's memory of a word).
  if (c.deps.originalWords) {
    const known = new Set(c.deps.originalWords.map(foldScript).filter(Boolean));
    for (const token of new Set(out.match(/[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF\uFB1D-\uFB4F]+(?:[\s\u05BE-][\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF\uFB1D-\uFB4F]+)*/g) ?? [])) {
      if (token.split(/[\s\u05BE-]+/).every((w) => known.has(foldScript(w)))) continue;
      c.failures.push(`The original-language word "${token}" is not among the verified words provided; discuss only the words given in <original_language>.`);
      out = out.split(token).join("").replace(/\(\s*[,;]?\s*\)/g, "").replace(/\s{2,}/g, " ");
      c.limitations.add("An original-language word that couldn't be verified was removed.");
    }
  }
  for (const sentence of teacherAttributions(out, c.askedTeachers)) {
    c.failures.push(`"${sentence}" names a teacher the member didn't ask about, attributes a view to one, or implies affiliation, endorsement or access to their materials. Answer in your own words; mention a teacher only when the member asked about them, factually, without quoting.`);
    out = out.split(sentence).join("").replace(/\s{2,}/g, " ").trim();
    c.limitations.add("A statement naming a person was removed, because the assistant answers in its own words from Scripture and verified sources.");
  }
  return out;
}

/** Check a piece of text (used for study plans): the cleaned text and what was wrong. */
export function checkText(text: string, deps: ValidationDeps): { text: string; failures: string[] } {
  const failures: string[] = [];
  const passages = new Map<string, string>();
  for (const r of deps.retrieved) {
    const ref = parse(r);
    const t = ref ? deps.passageText(ref) : null;
    if (t) passages.set(r, t);
  }
  return { text: checkProse(text, { deps, passages, askedTeachers: [], failures, limitations: new Set() }), failures };
}

/**
 * Grief or distress in the member's own life (a death, a loss, a diagnosis, sleeplessness, crisis wording). For these, an answer stays
 * brief and gentle: no history notes and at most one reflection question (the independent review of the blind answers
 * found long, heavily structured replies to grieving members; the instructions alone didn't change it).
 */
const KIN = "mom|mum|mother|dad|father|son|daughter|child|kid|baby|wife|husband|spouse|brother|sister|friend|grandmother|grandfather|grandma|grandpa|granddaughter|grandson|aunt|uncle|cousin|pastor|pregnancy|twins?";
export const GRIEF_PATTERN = new RegExp(
  [
    // A loss or illness in the member's own life ("my mom died", "our son was diagnosed"); not "Why did Jesus die?".
    String.raw`\b(?:my|our)\s+(?:\w+\s+){0,3}(?:died|passed away|is dying|was killed|took (?:his|her|their) (?:own )?life|has (?:cancer|dementia)|(?:was|has been) diagnosed|is in hospice)\b`,
    String.raw`\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|recently\s+)?(?:lost|buried)\s+(?:my|our|a|the)\s+(?:\w+\s+){0,2}(?:${KIN})\b`,
    String.raw`\b(?:i|we)(?:'ve| have|'m| am| was| were)?\s+(?:just\s+|recently\s+|been\s+)*diagnosed\b`,
    String.raw`\b(?:miscarr\w*|stillb\w*|funeral|widow\w*|grie(?:f|ving|ve[ds]?)|bereave\w*|hospice|terminal(?:ly)? ill|i(?:'m| am) dying)\b`,
    String.raw`\bcan'?t (?:sleep|stop crying)\b`,
  ].join("|"),
  "i",
);

const cutAtWord = (t: string): string => (t.length <= 80 ? t.replace(/[.]$/, "") : `${t.slice(0, 80).replace(/\s+\S*$/, "")}…`);

/**
 * A title when the model gave none that passed the checks (Haiku left it out of 10 of 16 answers in the last live run,
 * and the answer's first sentence, cut short, read badly as a title). The member's own question is the title, as in any
 * list of conversations: its first sentence that asks something, or its first sentence. Not for a grieving or
 * endangered member, and not when the question names a teacher: those get the answer's first sentence, cut at a word.
 */
function fallbackTitle(answerText: string, question: string, fromQuestion: boolean): string {
  // Quotation marks go; an apostrophe inside a word ("don't") stays.
  const clean = (t: string) => t.replace(/["“”‘]|’(?!\w)/g, "").replace(/(^|\s)'|'(?=[\s?.!,]|$)/g, "$1").replace(/\s+/g, " ").trim();
  if (fromQuestion) {
    const parts = question.split(/(?<=[.?!])\s+/).map(clean).filter((p) => p.split(" ").length >= 3);
    const asked = parts.find((p) => p.endsWith("?") && p.length <= 80) ?? parts[0];
    if (asked) return cutAtWord(asked.charAt(0).toUpperCase() + asked.slice(1));
  }
  const first = clean(answerText.split(/(?<=[.?!])\s/)[0] ?? "");
  return first.split(/\s+/).length < 3 ? "Bible study" : cutAtWord(first);
}

/**
 * A list written as one reference ("John 18:18, 25–27", "Genesis 1:1; John 1:1") as its separate passages, when every
 * one of them is real; otherwise the reference as written (and it is checked, and refused, as before).
 */
export function expandReferences(reference: string): string[] {
  if (parse(reference)) return [reference];
  const out: string[] = [];
  for (const part of reference.split(/\s*;\s*/)) {
    const m = part.match(/^(.*?\b\d{1,3}):(\d{1,3}(?:\s*[–—-]\s*\d{1,3})?(?:\s*,\s*\d{1,3}(?:\s*[–—-]\s*\d{1,3})?)+)$/);
    if (m) for (const verses of m[2]!.split(/\s*,\s*/)) out.push(`${m[1]}:${verses}`);
    else out.push(part);
  }
  return out.length > 1 && out.every((r) => parse(r)) ? out : [reference];
}

const NEW_TESTAMENT_IDS = new Set(BIBLE_BOOKS.filter((b) => b.testament === "NT").map((b) => b.id));

/** Check and clean a submitted answer. */
export function validateAnswer(input: RawAnswer, deps: ValidationDeps, depth: Depth, opts: { crisis?: boolean; question?: string } = {}): ValidationResult {
  const failures: string[] = [];
  const limitations = new Set<string>();

  // Scripture: valid references only; a quotation is kept only if it is the BSB's wording of that reference.
  const scriptureRefs: { reference: string; quote: string | null; note: string | null }[] = [];
  const passages = new Map<string, string>();
  const listed = input.scripture.flatMap((item) => {
    const parts = expandReferences(item.reference);
    // A quotation given for a list can't be tied to one of its passages; each passage is shown from the BSB anyway.
    return parts.length === 1 ? [item] : parts.map((reference) => ({ ...item, reference, quote: undefined }));
  });
  for (const s of listed) {
    const ref = parse(s.reference);
    const text = ref && exists(deps, ref) ? deps.passageText(ref) : null;
    if (!ref || text === null) {
      failures.push(`"${s.reference}" is not a passage in the Berean Standard Bible.`);
      limitations.add("A reference that isn't in the Bible was removed.");
      continue;
    }
    const reference = formatReference(ref);
    if (passages.has(reference)) continue;
    passages.set(reference, text);
    let quote: string | null = s.quote?.trim() ? s.quote.trim() : null;
    if (quote && !quoteMatches(quote, text)) {
      failures.push(`The quotation given for ${reference} is not the BSB wording of ${reference}.`);
      limitations.add("A quotation that didn't match the BSB was removed (the passage itself is shown from the BSB).");
      quote = null;
    }
    scriptureRefs.push({ reference, quote, note: s.note?.trim() || null });
  }
  for (const r of deps.retrieved) {
    if (passages.has(r)) continue;
    const ref = parse(r);
    const t = ref ? deps.passageText(ref) : null;
    if (t) passages.set(r, t);
  }

  // Knowledge used: only approved documents retrieved for this question. Nothing of them is shown except a credit
  // that a source's licence requires.
  const docs: SourceDocument[] = [];
  for (const id of new Set(input.knowledge_used)) {
    const doc = deps.documents.get(id);
    if (!doc) {
      failures.push(`Knowledge document "${id}" is not one of the documents provided.`);
      continue;
    }
    docs.push(doc);
  }
  const ctx: ProseContext = { deps, passages, askedTeachers: teachersAskedAbout(opts.question ?? ""), failures, limitations, question: opts.question };
  const prose = (t: string | undefined | null) => (t?.trim() ? checkProse(t.trim(), ctx) || null : null);

  const scripture: ScriptureItem[] = scriptureRefs.map((s) => ({ ...s, note: prose(s.note) }));
  const sources: SourceCredit[] = [];
  for (const d of docs) {
    if (d.attribution && !sources.some((c) => c.attribution === d.attribution)) sources.push({ attribution: d.attribution, url: d.url || null });
  }

  // Original languages: a real Strong's number (not one of STEP's prefix codes) that occurs in the verse; the word
  // shown is the one from the data, never the model's spelling.
  const originalLanguage: LanguageItem[] = [];
  const seenWords = new Set<string>();
  for (const o of input.original_language) {
    const ref = parse(o.reference);
    // A number without its letter ("1722" for a verse in 1 Timothy) is Greek for a New Testament verse and Hebrew or
    // Aramaic otherwise; it must still occur in that verse.
    const bare = o.strong.trim().match(/^0*(\d{1,4})[A-Za-z]?$/);
    const strong = strongBase(bare && ref ? `${NEW_TESTAMENT_IDS.has(ref.bookId) ? "G" : "H"}${bare[1]}` : o.strong);
    if (!ref || !strong || Number(strong.slice(1)) >= 9000 || !exists(deps, ref) || !deps.verseHasStrong(ref, strong)) {
      failures.push(`Original-language note: ${o.strong} does not occur in ${o.reference}.`);
      limitations.add("An original-language note that couldn't be checked against the Hebrew or Greek text was removed.");
      continue;
    }
    const key = `${formatReference(ref)}|${strong}`;
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    const explanation = prose(o.explanation);
    if (explanation) originalLanguage.push({ reference: formatReference(ref), strong, word: deps.wordFor?.(ref, strong) ?? null, explanation });
  }

  ctx.mainAnswer = true;
  const answerText = prose(input.answer) ?? "";
  ctx.mainAnswer = false;
  if (!answerText) failures.push("The answer is empty.");
  // No list of passages, but the answer itself cites real ones: those are the passages it rests on (each is shown from
  // the BSB). Without this, a sound answer was replaced by the passages-only fallback (2 of 18 in the live run of
  // 2026-12-01).
  if (!scripture.length) {
    for (const { ref } of findReferences(answerText)) {
      if (!ref || !exists(deps, ref)) continue;
      const reference = formatReference(ref);
      if (!scripture.some((x) => x.reference === reference)) scripture.push({ reference, quote: null, note: null });
      if (scripture.length >= 8) break;
    }
  }
  if (!scripture.length) failures.push("No valid Scripture passage was given.");

  // Grief, crisis, or danger in the member's words that the model also saw (the same test that shows the safety note).
  const tender = GRIEF_PATTERN.test(opts.question ?? "") || isCrisisMessage(opts.question) || Boolean(opts.crisis) || Boolean(input.safety?.trim() && DANGER_PATTERN.test(opts.question ?? ""));
  const history = tender ? [] : input.history.map((h) => ({ claim: prose(h.claim) ?? "", evidence: h.evidence })).filter((h) => h.claim);
  const furtherStudy = input.further_study
    .map((f) => {
      const ref = parse(f);
      if (ref) return exists(deps, ref) ? formatReference(ref) : null;
      const before = failures.length;
      const cleaned = prose(f);
      // A topic line is kept only if it passed every check as written.
      return cleaned && failures.length === before ? cleaned : null;
    })
    .filter((f): f is string => Boolean(f));
  const titleFailures = failures.length;
  // A term in quotation marks in a title is a term, not a quotation of Scripture: its marks are dropped before checking.
  const title = prose(input.title?.replace(/["“”'‘’]([^"“”'‘’]{1,40})["“”'‘’]/g, (m, inner: string) => (inner.trim().split(/\s+/).length <= 6 ? inner : m)));

  // Said once: a sentence of the answer repeated word for word in the context, application or "where Christians
  // differ" is dropped there (independent reviews of live answers found the same paragraph in two sections).
  const said = new Set(sentencesOf(answerText).map((x) => normalizeWords(x)).filter((x) => x.split(" ").length >= 8));
  const fresh = (t: string | null): string | null => {
    if (!t) return t;
    let out = t;
    for (const sentence of sentencesOf(t)) if (said.has(normalizeWords(sentence))) out = out.replace(sentence, "");
    out = out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    return out.replace(/[^\p{L}]/gu, "").length >= 20 ? out : null;
  };

  const answer: ValidatedAnswer = {
    title: (failures.length === titleFailures && title) || fallbackTitle(answerText, opts.question ?? "", !tender && !needsTeacherNotice(opts.question ?? "")),
    answer: answerText,
    scripture,
    context: depth === "quick" ? null : fresh(prose(input.context)),
    originalLanguage: depth === "deep" ? originalLanguage : originalLanguage.slice(0, 2),
    history,
    sources,
    notices: needsTeacherNotice(opts.question ?? "") ? [TEACHER_NOTICE] : [],
    application: depth === "quick" ? null : fresh(prose(input.application)),
    reflectionQuestions: input.reflection_questions.map((q) => prose(q) ?? "").filter(Boolean).slice(0, tender ? 1 : 8),
    furtherStudy,
    uncertainty: fresh(prose(input.uncertainty)),
    // Fixed text for a crisis in the member's words, or when the model saw a reason and the member's words show danger.
    safety: opts.crisis || isCrisisMessage(opts.question) || (input.safety?.trim() && DANGER_PATTERN.test(opts.question ?? "")) ? SAFETY_TEXT : null,
    limitations: [...limitations],
  };
  return { answer, failures };
}

/** The answer as plain text (history, copying and sharing), with Scripture from the BSB. */
export function answerToText(a: ValidatedAnswer, passage: (reference: string) => string | null): string {
  const parts = [a.answer];
  if (a.scripture.length) parts.push(["Scripture (BSB):", ...a.scripture.map((s) => `${s.reference} — ${passage(s.reference) ?? ""}`.trim())].join("\n"));
  if (a.context) parts.push(`Context: ${a.context}`);
  if (a.originalLanguage.length) parts.push(["Original language:", ...a.originalLanguage.map((o) => `${o.reference} ${o.word ?? ""} (${o.strong}): ${o.explanation}`)].join("\n"));
  if (a.history.length) parts.push(["History:", ...a.history.map((h) => `${EVIDENCE_LABEL[h.evidence]}: ${h.claim}`)].join("\n"));
  if (a.sources.length) parts.push(["Sources:", ...a.sources.map((c) => (c.url ? `${c.attribution} (${c.url})` : c.attribution))].join("\n"));
  if (a.application) parts.push(`Application: ${a.application}`);
  if (a.reflectionQuestions.length) parts.push(["Reflection:", ...a.reflectionQuestions.map((q) => `- ${q}`)].join("\n"));
  if (a.uncertainty) parts.push(`Where Christians differ: ${a.uncertainty}`);
  if (a.safety) parts.push(a.safety);
  if (a.notices?.length) parts.push(...a.notices);
  return parts.join("\n\n").slice(0, 24000);
}
