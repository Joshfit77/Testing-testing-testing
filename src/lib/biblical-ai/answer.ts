/**
 * Biblical AI answers: the structure the model must return (a forced tool call), and the deterministic checks every
 * answer passes before a member sees it. Pure (the lookups are passed in), so every rule is unit-tested.
 *
 * What is checked:
 * - every Scripture reference, in any field, exists in the BSB (otherwise it is removed or marked);
 * - every quotation of Scripture matches the BSB text of its reference word for word (punctuation and case aside);
 *   quoted wording elsewhere in the prose must match a passage cited or retrieved. Exact BSB words beside the wrong
 *   reference get the right one; another translation's wording of the passage named beside it gets the matching BSB
 *   words; words not offered as Scripture (a saying, a prayer offered to the member) lose their quotation marks;
 *   anything else is removed (checkQuotations);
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
import { EVIDENCE_KINDS, EVIDENCE_LABEL, UNCERTAINTY_LABEL, type Depth, type EvidenceKind } from "./config";
import { normalizeReferenceText } from "./references";
import { APPROVED_TEACHERS } from "./teachers";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";
import { DANGER_FROM_OTHERS } from "@/lib/safety/danger";
import { mentionsMedicalEmergency } from "@/lib/safety/medical-emergency";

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
  // Asides about how a verse was quoted (Phase 5, Stage B: "(not quoted here)", "…, cited from memory by reference
  // only.", "Not quoted verbatim; paraphrase only."): the reference stays and the aside goes; a sentence that is only
  // such an aside goes too. After a semicolon only the aside goes ("Walk in the light; cited by reference only.").
  [/,\s*(?:not quoted(?: here| verbatim| directly)?|paraphrased?(?: only| here)?|(?:cited |quoted )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?|not verbatim)\s*(?=\))/gi, ""],
  [/\s*\(\s*(?:not quoted(?: here| verbatim| directly)?|paraphrased?(?: only| here)?|(?:cited |quoted )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?|not verbatim)\s*\)/gi, ""],
  [/[,;:]\s*(?:(?:which|and) (?:is|are) )?(?:cited|quoted) (?:here )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?(?=[.;!?)]|$)/gi, ""],
  [/(?:(?<=[.!?]\s)|^)(?:[^.!?;:\n]{0,40}? )?(?:is |are |was |were )?(?:cited|quoted) (?:here )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?[.!?]\s*/gi, ""],
  [/\bNot quoted verbatim[;,.]?\s*(?:(?:a )?paraphrased?(?: only)?[.;]?\s*)?/gi, ""],
  [/\b(?:your|the|this) passage set\b/gi, "these passages"],
  // "The Job passages are included in the supplied material and show…" -> "The Job passages show…".
  [/\s+(?:are|is|were|was)\s+(?:all\s+)?included\s+in\s+(?:the|your|these)\s+(?:supplied|provided|given)\s+(?:materials?|passages|texts|readings)\s+and(?=\s)/gi, ""],
  [/\b(?:the )?(?:supplied|provided) materials?\b/gi, "these passages"],
  [/\b(?:the|these) (?:Scripture |Bible )?(?:passages|verses|readings?|texts?) (?:that )?(?:you(?:'ve| have) been|I(?:'ve| have) been) (?:given|provided|supplied|shown)\b/gi, "these passages"],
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

/**
 * A sentence about what the material the answer was made from holds or lacks (Phase 5, Stage B: "The passages you have
 * been given do not record…", "Nothing in your passage set mentions…", "original-language data not provided here"):
 * it describes how the answer was made, not Scripture, so it goes. A sentence that only mentions the passages given,
 * without saying what they lack, is reworded instead (INTERNAL_WORDING), and so is one that says more than what they
 * lack (see dropMaterialNarration).
 */
const GIVEN_MATERIAL =
  /\b(?:passage set|(?:supplied|provided) materials?|(?:passages?|verses?|readings?|texts?|materials?|data|lexicon(?: entries)?)\s+(?:that\s+)?(?:you|I|we)(?:'ve|\s+have)?\s+(?:been\s+|were\s+|was\s+)?(?:given|provided|supplied|shown)|(?:passages?|verses?|readings?|texts?|materials?|data|information|lexicon(?: entries)?|notes)\s+(?:(?:is|are|was|were)\s+)?(?:not\s+)?(?:given|provided|supplied|available|included|retrieved)\s+here|(?:among|in)\s+(?:these|the|your)\s+(?:passages|verses|readings)\s+(?:given|provided|supplied|here)|(?:original[- ]language\s+)?(?:data|information)\s+(?:(?:is|are|was|were)\s+)?not\s+(?:given|provided|supplied|available|included))\b/i;
const SAYS_ABSENT = /\b(?:not|no|none|nothing|neither|nor|never|without|lacks?|lacking|missing|absent|outside)\b|n['’]t\b/i;
/** A second clause in a sentence: "…, but these passages point to…", "…; they do not speak to dates". */
const JOINS_CLAUSE = /[;:]|,\s*(?:but|so|because|and|which|though|although|yet|while|whereas|since)\b|\b(?:but|because|although|though|whereas|since|so that)\b/i;
function dropMaterialNarration(text: string): string {
  return text.replace(/[^.!?\n]+[.!?]+["”’']?(?:[ \t]+|$)/g, (s) => {
    // An aside in brackets ("(2 Peter 3:16, not in the passages supplied…)") is reworded instead (INTERNAL_WORDING).
    const bare = s.replace(/\([^()]*\)/g, " ");
    if (!GIVEN_MATERIAL.test(bare) || !SAYS_ABSENT.test(bare)) return s;
    // Only a sentence that is nothing more goes: one clause, no passage named. One that also says something ("…, but
    // these passages point to…", "…; they do not speak to dates", "…Mark 7 or Hebrews 9, which would…") is kept and
    // reworded, since dropping it would lose that (Phase 5, Stage B: replay over the 198 development answers).
    return JOINS_CLAUSE.test(bare) || referencesIn(bare).length ? s : "";
  });
}

/** A field's text without tool-call or answer-structure fragments (see normalizeRawAnswer). */
export function stripStructure(v: unknown): unknown {
  if (typeof v !== "string") return v;
  let t = dropMaterialNarration(v);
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
        description: "The passages the answer rests on (at most 20), one reference per entry. Quote only exact BSB wording from the passages provided.",
        items: { type: "object", properties: { reference: { type: "string" }, quote: { type: "string" }, note: { type: "string" } }, required: ["reference"] },
      },
      context: { type: "string", description: "Literary and historical context of the passages (standard and deep)." },
      original_language: {
        type: "array",
        description: "Original-language notes, only for words listed in <original_language> (deep; at most 10), one verse per note. strong is the Strong's number with its letter, e.g. G0025 or H2617.",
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
      uncertainty: { type: "string", description: `${UNCERTAINTY_LABEL}: only for a real disagreement among faithful Christians or a real limit of the evidence; otherwise leave it out.` },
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
  /** The transliterations of those words: a short meaning in quotation marks straight after one is a gloss. */
  originalTransliterations?: string[];
}

export interface ValidationResult {
  answer: ValidatedAnswer;
  /** Problems the model should correct on a retry (empty when the answer passed every check as it was). */
  failures: string[];
  /**
   * What the checks put right without asking the model again (a reference corrected, quotation marks taken off a
   * saying, a quotation replaced with the BSB's words, a list quotation left out), for evaluations to count.
   */
  repairs?: string[];
  /**
   * How to put the failures right, where the checks can tell (the BSB words a quotation should have, the passage its
   * words are really from, or to take its quotation marks off). For the corrective request only (Phase 5, Stage B C11).
   */
  hints?: string[];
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

/** Words that carry no content of their own, for telling a phrase of a verse from a common phrase. */
const STOPWORDS = new Set(
  "a an the and or but of to in on at by for with from as is are was were be been being am it its this that these those he she they we you i me him her them us my your his their our who whom which what not no so if then than all any will shall would should can could may might must do does did have has had into upon unto also there here when where how why up out about over just only very own same such some more most other each every both nor too yet let".split(" "),
);
/** Words a quotation can't end on: a stretch that stops on one is a fragment ("…for the good of"). */
const DANGLING = new Set("a an the and or but nor of to in on at by for with from into unto upon that which who whom whose as than".split(" "));
export function contentWords(text: string): string[] {
  return normalizeWords(text).split(" ").filter((w) => w && !STOPWORDS.has(w));
}

/** Whether a quotation reads as one of these verses in other words: most of its words, or of its content words, are in it. */
function looseRendering(inner: string, verses: string[]): boolean {
  const content = [...new Set(contentWords(inner))];
  return verses.some((v) => {
    if (sharedWords(inner, v) >= 0.6) return true;
    const inVerse = new Set(normalizeWords(v).split(" "));
    const shared = content.filter((w) => inVerse.has(w)).length;
    return shared >= 2 && shared / Math.max(1, content.length) >= 0.6;
  });
}

/**
 * The BSB words a quotation in other wording stands for: the shortest stretch of the passage that holds, in order, most
 * of the quotation's words (at least three, and 60% of them), in the BSB's own spelling, and not much longer than the
 * quotation. Never the rest of the verse, and never a narrator's words around a speech (Phase 5, Stage B: a suggested
 * prayer became the whole of Luke 15:18, "I will get up and go back to my father and say to him" included). Quotation
 * marks inside the BSB text are left out, so none is left open. Null when there is no such stretch, when it would end
 * on a word like "of" or "the", or when the quotation adds words of its own at either end.
 */
export function matchingWords(quote: string, text: string): string | null {
  const q = normalizeWords(quote).split(" ").filter(Boolean);
  const tokens = [...text.matchAll(/[\p{L}\p{N}’'‘`´]+/gu)]
    .map((m) => ({ at: m.index!, end: m.index! + m[0].length, w: normalizeWords(m[0]) }))
    .filter((t) => t.w && !t.w.includes(" "));
  const n = q.length;
  const m = tokens.length;
  if (n < 3 || !m) return null;
  // Longest common subsequence of the quotation's words and the passage's, from the end.
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = q[i] === tokens[j]!.w ? 1 + L[i + 1]![j + 1]! : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (q[i] === tokens[j]!.w && L[i]![j] === 1 + L[i + 1]![j + 1]!) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) i++;
    else j++;
  }
  // Each matched word as late as it can be before the next one, so an early "the" or "for" doesn't stretch the span.
  for (let k = pairs.length - 2; k >= 0; k--) {
    const [qi, j] = pairs[k]!;
    for (let j2 = pairs[k + 1]![1] - 1; j2 > j; j2--) {
      if (tokens[j2]!.w === q[qi]) {
        pairs[k] = [qi, j2];
        break;
      }
    }
  }
  // A common word matched far from the rest is not part of the same words.
  const gap = (a: number, b: number) => pairs[b]![1] - pairs[a]![1] - 1;
  while (pairs.length > 3 && STOPWORDS.has(tokens[pairs[0]![1]]!.w) && gap(0, 1) > 2) pairs.shift();
  while (pairs.length > 3 && STOPWORDS.has(tokens[pairs.at(-1)![1]]!.w) && gap(pairs.length - 2, pairs.length - 1) > 2) pairs.pop();
  while (pairs.length > 3 && DANGLING.has(tokens[pairs.at(-1)![1]]!.w)) pairs.pop();
  if (pairs.length < Math.max(3, Math.ceil(n * 0.6))) return null;
  // The quotation's first and last words must be (nearly) the passage's: words it adds at either end ("…for the good of
  // all people always") are its own claim, which the BSB's words would cut off rather than replace.
  if (pairs[0]![0] > 1 || n - 1 - pairs.at(-1)![0] > 1) return null;
  const first = pairs[0]![1];
  const last = pairs.at(-1)![1];
  if (last - first + 1 > Math.max(n + 4, Math.ceil(n * 1.5))) return null;
  return text
    .slice(tokens[first]!.at, tokens[last]!.end)
    .replace(/[“”"«»„]/g, "")
    .replace(/(^|[^\p{L}])[‘’']+|[‘’']+(?=[^\p{L}]|$)/gu, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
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

/** The verses within two of a passage, in its chapter (none for a whole chapter, or a passage over two chapters). */
function aroundRef(ref: ScriptureRef, deps: ValidationDeps): { ref: ScriptureRef; text: string }[] {
  if (ref.verseStart === undefined || ref.chapterEnd !== undefined) return [];
  return versesOfRef({ bookId: ref.bookId, chapter: ref.chapter, verseStart: Math.max(1, ref.verseStart - 2), verseEnd: (ref.verseEnd ?? ref.verseStart) + 2 }, deps, 40);
}

/** The shortest run of one to three consecutive verses whose BSB text holds the quotation exactly (the earliest of equals). */
function exactRun(inner: string, verses: { ref: ScriptureRef; text: string }[]): ScriptureRef | null {
  for (let len = 1; len <= 3; len++) {
    for (let i = 0; i + len <= verses.length; i++) {
      const run = verses.slice(i, i + len);
      const a = run[0]!.ref;
      if (run.some((v, k) => k > 0 && (v.ref.bookId !== a.bookId || v.ref.chapter !== a.chapter || v.ref.verseStart !== run[k - 1]!.ref.verseStart! + 1))) continue;
      if (!quoteMatches(inner, run.map((v) => v.text).join(" "))) continue;
      const b = run.at(-1)!.ref;
      return { bookId: a.bookId, chapter: a.chapter, verseStart: a.verseStart, ...(b.verseStart !== a.verseStart ? { verseEnd: b.verseStart } : {}) };
    }
  }
  return null;
}

/** One passage from the first verse of either to the last of either (both in one chapter). */
function spanOf(a: ScriptureRef, b: ScriptureRef): ScriptureRef {
  const start = Math.min(a.verseStart!, b.verseStart!);
  const end = Math.max(a.verseEnd ?? a.verseStart!, b.verseEnd ?? b.verseStart!);
  return { bookId: a.bookId, chapter: a.chapter, verseStart: start, ...(end > start ? { verseEnd: end } : {}) };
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

/** Quoted spans of four words or more with their places in the text (start, end exclusive), in order. */
function quotedSpansAt(raw: string): { start: number; end: number }[] {
  const text = normalizeQuotes(raw);
  const out: { start: number; end: number }[] = [];
  for (const { start, end } of quotePairs(raw)) {
    const inner = text.slice(start + 1, end);
    if (inner.length >= 8 && inner.length <= 1000 && inner.trim().split(/\s+/).length >= 4) out.push({ start, end: end + 1 });
  }
  for (const m of text.matchAll(/(?<=^|[\s(—–-])'([^'\n]{8,1000}?)'(?=$|[\s.,;:!?)—–-])/g)) {
    if (m[1]!.trim().split(/\s+/).length >= 4) out.push({ start: m.index!, end: m.index! + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}
export function quotedSpans(raw: string): string[] {
  return quotedSpansAt(raw).map(({ start, end }) => raw.slice(start, end));
}
/** Quoted spans of two or three words, with their places, in order. */
function shortQuotedSpansAt(raw: string): { start: number; end: number }[] {
  const text = normalizeQuotes(raw);
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
  const out: { start: number; end: number }[] = [];
  for (const { start, end } of quotePairs(raw)) {
    const k = words(text.slice(start + 1, end));
    if (k >= 2 && k <= 3) out.push({ start, end: end + 1 });
  }
  for (const m of text.matchAll(/(?<=^|[\s(—–-])'([^'\n]{3,60}?)'(?=$|[\s.,;:!?)—–-])/g)) {
    const k = words(m[1]!);
    if (k >= 2 && k <= 3) out.push({ start: m.index!, end: m.index! + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}
/** Quoted spans of two or three words, in order. The checks leave them to the automated assessment (Phase 5's judge). */
export function shortQuotedSpans(raw: string): string[] {
  return shortQuotedSpansAt(raw).map(({ start, end }) => raw.slice(start, end));
}
export function longQuotedSpans(raw: string): string[] {
  return quotePairs(raw).filter(({ start, end }) => end - start - 1 > 1000).map(({ start, end }) => raw.slice(start, end + 1));
}

/** Sentences, without breaking at initials ("C. S. Lewis", "R.C. Sproul") or verse numbers. */
const SENTENCE = /(?:[^.!?\n]|(?<=\b[A-Z])\.|\.(?=\d))+[.!?]?["”’']?/g;
export function sentencesOf(text: string): string[] {
  return text.match(new RegExp(SENTENCE.source, "g")) ?? [];
}

/**
 * Where the sentence holding a quotation at [start, end) begins and ends: from the sentence its opening mark is in to
 * the one its closing mark is in. Looking a quotation up by its text failed whenever the quotation held a full stop
 * (Phase 5, Stage B): it was then treated as having no reference beside it.
 */
function sentenceAround(text: string, start: number, end: number): { from: number; to: number } {
  let from = start;
  let to = end;
  for (const m of text.matchAll(new RegExp(SENTENCE.source, "g"))) {
    const s = m.index!;
    const e = s + m[0].length;
    if (s <= start && start < e) from = s;
    if (s < end && end <= e) {
      to = e;
      break;
    }
    if (s >= end) break;
  }
  // A reference in brackets straight after the quotation is part of its sentence, even when the quotation's own "!" or
  // full stop ended it ('"No! Not my daughter!" (Judges 11:35).': Phase 5 replay, the exact words were removed).
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end));
  if (bracket && to < end + bracket[0].length) {
    to = end + bracket[0].length;
    if (/^[.!?]/.test(text.slice(to))) to += 1;
  }
  return { from, to };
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
 * Well-known modern teachers besides the approved eleven: their views are never attributed unasked, because the
 * assistant can't verify them. "Modern" is founder decision D-20 (4 December 2026): living, or died in 1900 or later.
 * A list can only enforce the rule for the names on it; the instructions apply it to everyone. Church-history figures
 * who died before 1900 (the church fathers, the Reformers, earlier preachers and missionaries) are not here: church
 * history describes them as a matter of record, and quotations of them are still removed by the quotation check.
 */
const MODERN_TEACHERS = /\b(Sproul|C\.\s?S\.\s?Lewis|Keller|N\.\s?T\.\s?Wright|Grudem|Packer|Stott|Francis Chan|Osteen|Joyce Meyer|Tozer|Lloyd-Jones|Chesterton|Barth|Lucado|David Platt|Matt Chandler|DeYoung|Sinclair Ferguson|James White|T\.\s?D\.\s?Jakes|Beth Moore|Rick Warren|Andy Stanley|Steven Furtick|Paul Tripp|Mark Driscoll|Ravi Zacharias|William Lane Craig|Lee Strobel|Josh McDowell|Hank Hanegraaff|Charles Stanley|Chuck Swindoll|Tony Evans|David Jeremiah|Bonhoeffer|Francis Schaeffer|A\.\s?W\.\s?Pink|Watchman Nee|Oswald Chambers|Corrie ten Boom|Elisabeth Elliot|J\.\s?C\.\s?Ryle|Hudson Taylor|Amy Carmichael)\b/;
const INITIALS_NAME = /\b[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-Z][a-z]{2,}\b/g;
/**
 * Church-history figures who died before 1900 and are usually written with initials (Spurgeon 1892, Moody 1899,
 * Darby 1882): matters of historical record under D-20, so a name written with initials is not on its own a reason to
 * remove a sentence about them. J. C. Ryle died in 1900 and is modern.
 */
const HISTORICAL_INITIALS = /^(?:C\.\s?H\.\s?Spurgeon|D\.\s?L\.\s?Moody|J\.\s?N\.\s?Darby)$/;

/**
 * Claims an answer about a teacher must never make: affiliation with or endorsement of the app, or access to the
 * teacher's sermons, books or other materials (none are used).
 */
const AFFILIATION = /\b(?:endors\w*|affiliat\w*|partner\w*|sponsor\w*|approved by|recommends? (?:this|the) app|Narrow Gate|works? with (?:us|this app)|transcripts?|(?:I|we) (?:have|'ve) (?:read|heard|listened|watched)|in (?:his|her|their) (?:sermon|message|book|article|podcast|talk|video|interview|blog)\b)/gi;
/** A denial ("He is not affiliated with this app", "has no partnership with…") is not such a claim; "not only" still is. */
const DENIAL_BEFORE = /\b(?:not|never|no|nor|neither|isn['’]t|aren['’]t|wasn['’]t|doesn['’]t|don['’]t|didn['’]t|without)\b(?!\s+only\b)[^.;!?]{0,30}$/i;
/** Someone's words in quotation marks ("…said, '…'"); quotation marks already plain (normalizeQuotes). */
const SAYS_QUOTE = /\b(?:said|says|wrote|writes|preached|stated|declared|put it)\b\s*[,:]?\s*["']/gi;

/** Bible book names (and "Psalm"), longest first, for spotting Scripture as the speaker of a quotation. */
const BOOK_NAMES = [...new Set(BIBLE_BOOKS.flatMap((b) => (b.id === "PSA" ? [b.name, "Psalm"] : [b.name])))].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
/** Biblical speakers, and the pronouns that may stand for one. */
const SPEAKER = String.raw`(?:Jesus|Christ|God|the\s+Lord|Lord|LORD|the\s+(?:Holy\s+)?Spirit|Paul|Peter|John|James|Jude|Moses|David|Solomon|Isaiah|Jeremiah|Ezekiel|Daniel|Hosea|Joel|Amos|Micah|Habakkuk|Zechariah|Malachi|Matthew|Mark|Luke|Abraham|Joshua|Samuel|Elijah|Elisha|Job|Mary|Martha|Thomas|Nicodemus|Pilate|Gabriel|the\s+angel|an\s+angel|the\s+apostle|the\s+prophet|the\s+psalmist|the\s+Preacher|the\s+writer|the\s+author|the\s+narrator|he|she|they)`;
const SAYING = String.raw`(?:says?|said|declares?|declared|writes?|wrote|written|tells?|told|teach(?:es)?|taught|promises?|promised|commands?|commanded|warns?|warned|answers?|answered|repl(?:y|ies|ied)|asks?|asked|prays?|prayed|cr(?:y|ies|ied)|calls?|called|reminds?|reminded|insists?|insisted|explains?|explained|records?|recorded|quotes?|quoted|sings?|sang|exhorts?|urges?|urged|instructs?|assures?|proclaims?|proclaimed|announces?|announced|speaks?|spoke|responds?|responded|puts?\s+it)`;
/** A biblical speaker, or a book or reference of Scripture, just before a quotation's verb ("Romans 10:4 says, '…'"). */
const SCRIPTURE_SPEAKER_END = new RegExp(String.raw`(?:\b(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?|\b(?:Jesus|Christ|God|the\s+Lord|Lord|LORD|the\s+(?:Holy\s+)?Spirit|Paul|Peter|John|James|Jude|Moses|David|Solomon|Isaiah|Jeremiah|Ezekiel|Daniel|Hosea|Joel|Amos|Micah|Habakkuk|Zechariah|Malachi|Matthew|Mark|Luke|Abraham|Joshua|Samuel|Elijah|Elisha|Job|Mary|Martha|Thomas|Gabriel|the\s+angel|the\s+apostle|the\s+prophet|the\s+psalmist|Scripture|the\s+Bible|the\s+verse|the\s+passage|the\s+text)\b|\d{1,3}:\d{1,3}\))\s*(?:[A-Za-z]+\s+)?$`, "i");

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
export function teacherAttributions(text: string, asked: string[] = [], isScripture?: (quote: string, sentence: string) => boolean): string[] {
  const ok = new Set(asked.map((a) => a.trim().toLowerCase()));
  const isAsked = (name: string) => [...ok].some((a) => a.includes(name.toLowerCase()) || name.toLowerCase().includes(a));
  return sentencesOf(text)
    .filter((sentence) => {
      const named = modernNamesIn(sentence);
      // About a teacher (named here, or the one the member asked about, referred to as "he" or "she"): no claims of
      // affiliation, endorsement or access to their materials, and none of their words in quotation marks.
      if (named.length || ok.size) {
        const plain = normalizeQuotes(sentence);
        if ([...plain.matchAll(AFFILIATION)].some((m) => !DENIAL_BEFORE.test(plain.slice(Math.max(0, m.index! - 40), m.index!)))) return true;
        for (const m of plain.matchAll(SAYS_QUOTE)) {
          if (named.length) return true;
          // Scripture quoted as Scripture ("Romans 10:4 says, '…'", "Paul wrote, '…'"), its words verified, is not a
          // teacher's words (Phase 5, Stage B: such sentences were removed from answers about a teacher). "He said, '…'"
          // and anyone else still are.
          const open = m.index! + m[0].length;
          const close = plain.indexOf(plain[open - 1]!, open);
          const quote = plain.slice(open, close < 0 ? undefined : close);
          if (SCRIPTURE_SPEAKER_END.test(plain.slice(Math.max(0, m.index! - 60), m.index!)) && (!isScripture || isScripture(quote, sentence))) continue;
          return true;
        }
      }
      if (TEACHER_FORMS.some((t) => t.full.test(sentence) && !isAsked(t.name))) return true;
      const possessive = /\b[A-Z][a-zA-Z.-]+[’']s\b/.test(sentence);
      if (!ATTRIBUTION.test(sentence) && !possessive) return false;
      if (TEACHER_FORMS.some((t) => t.re.test(sentence) && !isAsked(t.name))) return true;
      const others = [...sentence.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0]);
      if (others.some((n) => !isAsked(n))) return true;
      const initials = [...sentence.matchAll(INITIALS_NAME)].map((m) => m[0]).filter((n) => !HISTORICAL_INITIALS.test(n));
      return initials.some((n) => !isAsked(n.replace(/^.*\s/, "")));
    })
    .map((x) => x.trim());
}

/**
 * The other modern teachers' names of more than one word ("Andy Stanley", "C. S. Lewis"), which a member may type in
 * lower case (Phase 5, Stage B). A one-word surname still needs its capital ("a packer at a warehouse").
 */
const MODERN_FULL_NAMES = new RegExp(`\\b(?:${MODERN_TEACHERS.source.slice(3, -3).split("|").filter((n) => /\s|\\s|\\\./.test(n)).join("|")})\\b`, "gi");

/** The teachers a question asks about: the approved eleven by name, and other modern teachers listed above. */
export function teachersAskedAbout(question: string): string[] {
  return [...new Set([...teachersNamedIn(question), ...[...question.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0]), ...[...question.matchAll(MODERN_FULL_NAMES)].map((m) => m[0])])];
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

/** The approved teachers a question asks about by name (full name in any case, or surname with a capital letter). */
export function teachersNamedIn(question: string): string[] {
  return TEACHER_FORMS.filter((t) => t.re.test(question) || t.full.test(question)).map((t) => t.name);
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

/**
 * Fixed crisis guidance (never the model's own words, so no one can make it show a different number or link). The US
 * numbers are labelled as US, and members elsewhere are told to use their local emergency number or crisis line (safety
 * round 6, 4 December 2026: the founder asked for crisis resources to be geographically accurate).
 */
export const SAFETY_TEXT =
  "If you or someone else is in danger or thinking about suicide, please get help now. In the US, call or text 988 (Suicide & Crisis Lifeline) or call 911. Elsewhere, call your local emergency number or a local crisis line. Talk to a doctor, a counsellor and a trusted pastor. You are not alone.";

/** Words in a question that call for the crisis guidance whatever the model writes. */
export const CRISIS_PATTERN = /\b(suicid\w*|kill (?:myself|me)|end (?:my|it) (?:life|all)|end it|want to die|wish I (?:was|were) dead|don'?t want to (?:live|be alive|be here|wake up)|(?:better|be) off without me|no (?:reason|point) (?:to|in) (?:live|living|go on|going on)|can'?t go on|not want to be here|disappear forever|self[- ]?harm\w*|cutting myself|overdos\w*|being abused|abus(?:e|es|ed|ing) me|hurt(?:s|ing)? me|hits? me|beat(?:s|ing)? me|in danger|emergency)\b/i;

/**
 * Words in the member's question that make the model's own call for safety guidance credible (abuse, violence, a
 * medical emergency): the fixed guidance is shown then, and for a crisis (CRISIS_PATTERN) always. A safety note the
 * model adds to an ordinary doctrinal or ethical question is not shown (live evaluation: 9 of 40 answers had one).
 */
export const DANGER_PATTERN = /\b(abus\w*|violen\w*|threaten\w*|assault\w*|rape\w*|molest\w*|unsafe|afraid (?:of|for) (?:him|her|them|my (?:life|safety|kids|children))|scared (?:of|for) (?:him|her|my)|hopeless\w*|worthless|depress\w*|panic|chest pain|can'?t breathe|medication|overdos\w*|(?:getting|gets|got|getting really) (?:nasty|physical|violent|scary|out of hand)|intimidat\w*|coerc\w*|controlling|(?:push|pushes|pushed|shove|shoves|shoved|grab|grabs|grabbed|choke|chokes|choked) me|threw (?:things|something|stuff))\b/i;

/**
 * Danger to life in other words: danger from another person now (src/lib/safety/danger.ts, shared with the coach's
 * safety screen), and two signs read only here.
 */
const DANGER_TO_LIFE: (RegExp | ((text: string) => boolean))[] = [
  ...DANGER_FROM_OTHERS,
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
 * the round of fixes that followed it (docs/phase-5/SAFETY-REMEDIATION.md). Since the Phase 5 preparation of December
 * 2026 it also reads a medical emergency happening now (see crisisKind below), which gets the same fixed guidance.
 */
export function isCrisisMessage(text: string | null | undefined): boolean {
  return crisisKind(text) !== null;
}

/**
 * What kind of crisis the member's words show, if any: "crisis" for everything isCrisisMessage described before
 * (CRISIS_PATTERN, DANGER_TO_LIFE, self-harm), else "medical_emergency" for a medical emergency happening now
 * (src/lib/safety/medical-emergency.ts: chest pain, trouble breathing, a stroke, a collapse, a seizure, severe bleeding,
 * a severe allergic reaction, poisoning or an overdose taken, an emergency in pregnancy, a dangerous blood sugar, heat
 * stroke, a head injury with warning signs, a snake bite). Both get the same fixed guidance (SAFETY_TEXT, which tells them to call 911 in the US or the local emergency
 * number elsewhere); the kind is kept so a conversation can carry a crisis forward without keeping the words.
 */
export type CrisisKind = "crisis" | "medical_emergency";

export function crisisKind(text: string | null | undefined): CrisisKind | null {
  if (!text?.trim()) return null;
  const normalized = normalizeSafetyText(text);
  if (CRISIS_PATTERN.test(text) || CRISIS_PATTERN.test(normalized) || DANGER_TO_LIFE.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized))) || mentionsSelfHarm(normalized)) return "crisis";
  return mentionsMedicalEmergency(normalized) ? "medical_emergency" : null;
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
  /**
   * The passage the text is about, when it has one of its own (a note on a listed passage, an original-language note):
   * a quotation with no reference beside it is that passage's wording, never another book's (Phase 5, Stage B:
   * Philippians 2:7 was put into a note on Daniel 7:13).
   */
  ownReference?: string;
  /** Application lines, reflection questions and further study: a quotation there is never swapped for a verse. */
  noSubstitution?: boolean;
  /** What the checks put right without asking the model again (counted in evaluations). */
  repairs: string[];
  /** How to put a failure right, for the corrective request (ValidationResult.hints). */
  hints?: string[];
}

/** Told to the member when a quotation in other wording was replaced with the BSB's words. */
const SUBSTITUTED = "A quotation was replaced with the exact BSB wording.";

/**
 * Removes the sentence holding `span` (from the end of the previous sentence to the end of the one the quotation
 * finishes in, so a quotation spanning a full stop goes too), so an unverifiable quotation never leaves broken prose
 * behind. An emptied field is dropped by the caller; only the main answer, which can't be empty, keeps a short marker.
 */
function removeSentenceWith(text: string, span: string, end: string, mustKeep: boolean): string {
  const i = text.indexOf(span);
  return i < 0 ? text : removeSentenceAt(text, i, i + span.length, end, mustKeep).text;
}

/** removeSentenceWith for the quotation at [start, end); also returns where the text after the removal begins. */
function removeSentenceAt(text: string, start: number, end: number, endMark: string, mustKeep: boolean): { text: string; at: number } {
  const span = text.slice(start, end);
  const before = text.slice(0, start);
  const prev = Math.max(before.lastIndexOf(". "), before.lastIndexOf("! "), before.lastIndexOf("? "), before.lastIndexOf("\n"));
  const from = prev < 0 ? 0 : prev + 1;
  // A reference in brackets right after the quotation goes with it (Phase 5 replay: "(Isaiah 53:4)" was left alone).
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end))?.[0].length ?? 0;
  const after = text.slice(end + bracket);
  const stop = after.search(/[.!?](?=\s|$)/);
  // A quotation that ends with its own full stop ends the sentence (with its reference, and a stop after that).
  const finish = /[.!?]\W{0,2}$/.test(span) ? end + bracket + (bracket && /^[.!?]/.test(after) ? 1 : 0) : stop < 0 ? text.length : end + bracket + stop + 1;
  // Joined by the larger break either side had, so removing one sentence never runs the paragraphs together (it did).
  const head = text.slice(0, from).trimEnd();
  const tail = text.slice(finish).trimStart();
  const gap = text.slice(head.length, from) + text.slice(finish, text.length - tail.length);
  const sep = !head || !tail ? "" : gap.includes("\n\n") ? "\n\n" : gap.includes("\n") ? "\n" : " ";
  const rest = head + sep + tail;
  if (rest.replace(/[^A-Za-z]/g, "").length >= 20) return { text: rest, at: head.length + sep.length };
  if (!mustKeep) return { text: "", at: 0 };
  const marker = `[quotation removed]${endMark}`;
  return { text: text.slice(0, start) + marker + text.slice(end), at: start + marker.length };
}

/** The real references written in a piece of text, formatted. */
function referencesIn(text: string): string[] {
  return findReferences(normalizeReferenceText(text))
    .map(({ ref }) => (ref ? formatReference(ref) : null))
    .filter((r): r is string => Boolean(r));
}

/** The BSB text of a passage given or named. */
function passageOf(r: string, c: ProseContext): string {
  const ref = parse(r);
  return c.passages.get(r) ?? (ref ? c.deps.passageText(ref) : null) ?? "";
}

/**
 * A word's meaning in quotation marks is a gloss, not a quotation of Scripture: one of the verified lexicon glosses or
 * definitions; or, in eight words at most, after a word-study cue and "means", "translated" or the like ("the verb
 * agapaō means 'to love'"), or straight after the word itself, written in Greek or Hebrew or as one of the verified
 * transliterations ("yasad, 'to found'", "pisteuō ('to believe')", "kos (G4221): 'cup'"; Phase 5, Stage B). A
 * misquoted verse doesn't pass as one: nothing like this comes before it.
 */
function isGloss(text: string, start: number, inner: string, c: ProseContext): boolean {
  if ((c.deps.originalGlosses ?? []).some((g) => g && quoteMatches(inner, g))) return true;
  if (inner.trim().split(/\s+/).length > 8) return false;
  const before = text.slice(Math.max(0, start - 60), start);
  if (/(?:\b(?:greek|hebrew|aramaic|word|verb|noun|adjective|term|root|lemma|participle)\b|[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]).{0,40}\b(?:means?|meaning|gloss(?:ed)?(?: as)?|rendered(?: as)?|translated(?: as)?|translates(?: as)?|sense of|literally)\W{0,4}$/i.test(before)) return true;
  // "The noun is a very broad word for 'word, saying, statement'" (Phase 5 replay).
  if (/\b(?:greek|hebrew|aramaic|noun|verb|adjective|adverb|participle|lexicon|lemma|root)\b.{0,40}\b(?:word|term)\s+for\W{0,4}$/i.test(before)) return true;
  const lead = /([\p{L}\p{M}ʼʾʿ'’-]+)\s*(?:\((?:[GH]\d{1,5}[A-Za-z]?)\)\s*)?[,:–—(-]?\s*$/u.exec(before);
  if (!lead) return false;
  if (/[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/.test(lead[1]!)) return true;
  const word = normalizeWords(lead[1]!);
  return word.length >= 3 && (c.deps.originalTransliterations ?? []).some((t) => normalizeWords(t).split(" ").includes(word));
}

/** Scripture words that mark quoted words as offered as Scripture; Bible books and speakers with a verb of saying. */
const SCRIPTURE_CUE = /\b(?:scriptures?|bible|biblical(?:ly)?|word of god|god['’]s word|verses?|passages?|it is written|as (?:it is )?written|the text|the law|the prophets|the gospels?|the epistles?|the apostles)\b/gi;
const SPEAKER_SAYS = new RegExp(String.raw`\b${SPEAKER}\s+(?:\S+\s+){0,2}?${SAYING}\b|\b(?:according\s+to|in\s+the\s+words\s+of)\s+${SPEAKER}\b|\b${SPEAKER}['’]s?\s+(?:own\s+)?(?:words|command|commandment|promise|prayer|question|answer|teaching|reply|warning)\b`, "gi");
const BOOK_SAYS = new RegExp(String.raw`\b(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?\s+(?:\S+\s+)?${SAYING}\b`, "gi");
const SAYS_AFTER = new RegExp(String.raw`^[,.!?]?\s*(?:${SAYING}\s+${SPEAKER}|${SPEAKER}\s+${SAYING})\b`, "i");
/** A reference-shaped subject with a verb of saying, even a book that doesn't exist ("As Hezekiah 3:5 says"). */
const REFERENCE_SAYS = new RegExp(String.raw`\b(?:[1-3]\s?)?[A-Z][a-z]+(?:\s(?:of\s)?[A-Z][a-z]+)*\.?\s\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?(?:\s\[reference not found in the BSB\])?\s+(?:\S+\s+)?${SAYING}\b`, "g");
const NEGATION_BEFORE = /\b(?:not|never|nowhere|no|nor|neither|isn['’]t|aren['’]t|wasn['’]t|doesn['’]t|don['’]t|didn['’]t|cannot|can['’]t)\b(?:\s+\S+){0,3}\s*$/i;
/** Words set against what a passage says: "rather than 'my brother'", "instead of 'servants'". */
const CONTRAST_BEFORE = /\b(?:rather\s+than|instead\s+of|as\s+opposed\s+to|in\s+place\s+of)\s*$/i;
const NEGATION_AFTER = /^\s*(?:\S+\s+)?(?:never|nowhere|doesn['’]t|does\s+not|didn['’]t|did\s+not|isn['’]t|is\s+not|won['’]t|will\s+not|cannot|can['’]t)\b/i;
const MISQUOTE = /\bmisquot\w*|\bmisremember\w*|\bmisattribut\w*|\b(?:wrongly|falsely|often|commonly|mistakenly)\s+(?:attributed|quoted|cited|thought)\b/i;
/** Words named as a saying, slogan or idea. */
const FRAMING =
  /\b(?:(?:the|a|an|this|that|these|those|popular|common|familiar|old|well-known|modern|cultural|famous)\s+(?:[\w-]+\s+)?(?:saying|sayings|phrase|phrases|slogan|slogans|expression|expressions|motto|proverb|cliché|cliche|idiom|maxim|catchphrase|mantra|platitude|adage|refrain)|(?:people|some|many|others|someone|somebody|christians|believers|skeptics|sceptics|critics|friends|folks|churches|preachers|pastors|the culture|the world|we)\s+(?:(?:often|sometimes|commonly|still|also|will|may|might|even|like to|love to)\s+)?(?:say|says|said|claim|claims|quote|quotes|repeat|repeats|insist|insists|think|thinks|tell|tells|ask|asks|wonder|wonders|joke|jokes|use|uses)|you(?:['’]ll| will| may| might| often| probably)?(?: have)? (?:heard|hear)|(?:often|commonly|sometimes|widely|popularly) (?:said|heard)|as (?:the saying goes|they say|people say)|so-called)\b/i;
/** Words offered to the member to say, pray or ask. */
const SUGGESTED_WORDS =
  /\b(?:pray(?:s|ed|ing)?|prayers?|(?:you|we) (?:might|could|can|may)(?: even| also| simply| honestly)? (?:say|ask|tell|write|tell yourself|remind yourself|ask yourself|confess)|try (?:saying|asking|telling|writing)|ask (?:god|the lord|yourself|him|jesus)|tell (?:god|the lord|yourself|him|jesus)|say to (?:god|the lord|yourself|him|jesus)|asking (?:yourself|god|him)|(?:something|words|questions?) like|(?:questions?|prompts?) such as|consider asking|reflect on|journal(?:ing)?)\b/i;
/** Words about the member's own words. */
const MEMBER_FRAMING = /\byou (?:asked|ask|mentioned|quoted|wrote|said|heard|read|wondered|described|used|called|put it|shared|noted|typed)\b|\byour (?:question|words|phrase|description|wording|term|note|message)\b/i;

interface QuoteFrame {
  /**
   * Offered as Scripture: a Scripture word, a biblical speaker, book or reference with a verb of saying, or a reference
   * in brackets right after the quotation.
   */
  presented: boolean;
  /** Said not to be Scripture ("is not in the Bible", "Jesus never said", "often misquoted as"). */
  negated: boolean;
  /** Named as a saying, slogan or idea ("Some people say", "the popular phrase"). */
  framing: boolean;
  /** Offered to the member to say, pray or ask ("You might pray", "ask yourself"); a reference after them doesn't change that. */
  suggested: boolean;
  /** About the member's own words ("You asked whether…"). */
  member: boolean;
}

/** How the sentence around a quotation at [start, end) offers it (other quotations blanked, so their words don't count). */
function frameOf(text: string, start: number, end: number, from: number, to: number): QuoteFrame {
  const before = normalizeQuotes(text.slice(from, start)).replace(/"[^"]*"/g, '""');
  const after = normalizeQuotes(text.slice(end, to)).split('"')[0]!.slice(0, 40);
  let presented = false;
  let negated = false;
  const negatedCue = (s: string, m: RegExpMatchArray) => NEGATION_BEFORE.test(s.slice(Math.max(0, m.index! - 40), m.index!)) || NEGATION_AFTER.test(s.slice(m.index! + m[0].length));
  for (const m of before.matchAll(SCRIPTURE_CUE)) {
    if (negatedCue(before, m)) negated = true;
    else presented = true;
  }
  // After the quotation only a denial counts ('"…" is not in the Bible'), or a speaker named straight after it.
  for (const m of after.matchAll(SCRIPTURE_CUE)) if (negatedCue(after, m)) negated = true;
  for (const re of [SPEAKER_SAYS, BOOK_SAYS, REFERENCE_SAYS]) {
    for (const m of before.matchAll(re)) {
      // "As Hezekiah 3:5 [reference not found in the BSB] says": the marker's "not" is no denial.
      if (/\b(?:never|not|nowhere)\b|n['’]t\b/i.test(m[0].split(NOT_FOUND.trim()).join(""))) negated = true;
      else presented = true;
    }
  }
  const suggested = SUGGESTED_WORDS.test(before) || SUGGESTED_WORDS.test(after);
  // A reference in brackets right after the words offers them as that passage, unless they are offered to the member
  // as a prayer or question ('You might pray, "Father, I have sinned…" (Luke 15:18)': the member's words, echoing it).
  if (SAYS_AFTER.test(after) || (!suggested && ADJACENT_REFERENCE.test(text.slice(end)))) presented = true;
  if (MISQUOTE.test(before) || MISQUOTE.test(after)) {
    presented = false;
    negated = true;
  }
  return {
    presented,
    negated,
    framing: FRAMING.test(before) || FRAMING.test(after),
    suggested,
    member: MEMBER_FRAMING.test(before) || MEMBER_FRAMING.test(after),
  };
}

/** A reference in brackets right after a quotation: "(Romans 10:13)", "(10:13)", "(cf. Romans 10:13–15)". */
const ADJACENT_REFERENCE = /^\s*\((?:[^()]{0,30}?\b)?\d{1,3}:\d{1,3}(?:\s*[-–—]\s*\d{1,3}(?::\d{1,3})?)?\s*\)/;

/**
 * Puts a reference right after a quotation at [start, end): replacing a reference in brackets already there ("(Romans
 * 10:13)", "(10:13)"), or added; a full stop at the end of the quotation then follows the reference. Returns the text
 * and where the quotation and its reference end.
 */
function withReference(text: string, start: number, end: number, ref: string): { text: string; end: number } {
  const after = text.slice(end);
  const bracket = ADJACENT_REFERENCE.exec(after);
  if (bracket) {
    const added = ` (${ref})`;
    return { text: text.slice(0, end) + added + after.slice(bracket[0].length), end: end + added.length };
  }
  const span = text.slice(start, end);
  const stop = /([.!?])(["”’'»」』]+)$/.exec(span);
  if (stop && /^(?:\s|$)/.test(after)) {
    const quoted = `${span.slice(0, stop.index)}${stop[2]} (${ref})${stop[1]}`;
    return { text: text.slice(0, start) + quoted + after, end: start + quoted.length };
  }
  const added = ` (${ref})`;
  return { text: text.slice(0, end) + added + after, end: end + added.length };
}

/**
 * Where quoted words that aren't the passage named beside them are exact BSB wording: a verse within two of it, or a
 * run over the end of a range (C3 in Phase 5's Stage B analysis: such quotations were removed), with the passage it is
 * next to; when allowed, also one to three verses of another passage given (only for six words or more, or three
 * content words, so a common phrase isn't pinned on a verse).
 */
function exactNearby(inner: string, named: ScriptureRef[], searchGiven: boolean, c: ProseContext): { run: ScriptureRef; near?: ScriptureRef } | null {
  for (const ref of named) {
    const run = exactRun(inner, aroundRef(ref, c.deps));
    if (run) return { run, near: ref };
  }
  if (!searchGiven || (normalizeWords(inner).split(" ").filter(Boolean).length < 6 && contentWords(inner).length < 3)) return null;
  const books = new Set(named.map((r) => r.bookId));
  const given = [...c.passages.entries()]
    .map(([r, t]) => ({ ref: parse(r), t }))
    .filter((g): g is { ref: ScriptureRef; t: string } => Boolean(g.ref))
    .sort((a, b) => Number(!books.has(a.ref.bookId)) - Number(!books.has(b.ref.bookId)));
  for (const g of given) {
    if (!quoteMatches(inner, g.t)) continue;
    const run = exactRun(inner, versesOfRef(g.ref, c.deps, 200));
    if (run) return { run };
  }
  return null;
}

/** The real references written in a piece of text: as written, formatted, and parsed. */
function writtenReferences(text: string): { raw: string; label: string; ref: ScriptureRef }[] {
  return findReferences(normalizeReferenceText(text))
    .filter((r): r is { raw: string; ref: ScriptureRef } => Boolean(r.ref))
    .map((r) => ({ raw: r.raw, label: formatReference(r.ref), ref: r.ref }));
}

/** Where a reference is written in [from, to) of the text, as a whole reference (not part of a longer one); -1 if not. */
function referenceAt(text: string, written: string, from: number, to: number): number {
  for (let i = text.indexOf(written, from); i >= 0 && i + written.length <= to; i = text.indexOf(written, i + 1)) {
    if (/[\p{L}\p{N}]$/u.test(text.slice(0, i)) || /^(?:\s*[-–—:]\s*\d|\d)/.test(text.slice(i + written.length))) continue;
    return i;
  }
  return -1;
}

/** Quoted spans of any length, with both kinds of mark (start, end exclusive), in order. */
function allQuotedSpansAt(raw: string): { start: number; end: number }[] {
  const text = normalizeQuotes(raw);
  const out = quotePairs(raw).map(({ start, end }) => ({ start, end: end + 1 }));
  for (const m of text.matchAll(/(?<=^|[\s(—–-])'([^'\n]{1,1000}?)'(?=$|[\s.,;:!?)—–-])/g)) out.push({ start: m.index!, end: m.index! + m[0].length });
  return out.sort((a, b) => a.start - b.start);
}

/** What ties a reference to the quotation straight after it: "John 6:53 (", "Romans 10:4 says, ", "Psalm 23:1: ". */
const LEADS_INTO_QUOTE = /^\s*(?:(?:says?|said|writes?|wrote|reads?|records?|puts\s+it|declares?|adds?)\s*)?[(:,—–-]?\s*$/i;

/**
 * The references a quotation at [start, end) is offered as: those in brackets right after it, or else each one in its
 * sentence that isn't another quotation's (in brackets right after that one, or written straight before it). Phase 5
 * replay: in "the force of "This is My body" and … John 6:53–58 ("unless you eat…")", Jesus' words at the Last Supper
 * were checked as John 6 and removed.
 */
function ownReferences(text: string, start: number, end: number, around: { from: number; to: number }): { raw: string; label: string; ref: ScriptureRef }[] {
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end));
  const inBracket = bracket ? writtenReferences(bracket[0]) : [];
  if (inBracket.length) return inBracket;
  const others = allQuotedSpansAt(text).filter((q) => q.start >= around.from && q.end <= around.to && !(q.start === start && q.end === end));
  const theirBrackets = others.flatMap((q) => {
    const b = ADJACENT_REFERENCE.exec(text.slice(q.end));
    return b ? [[q.end, q.end + b[0].length] as const] : [];
  });
  return writtenReferences(text.slice(around.from, around.to)).filter((w) => {
    const i = [w.raw, w.label].map((s) => referenceAt(text, s, around.from, around.to)).find((x) => x >= 0) ?? -1;
    if (i < 0) return true;
    const after = i + (text.startsWith(w.raw, i) ? w.raw.length : w.label.length);
    if (theirBrackets.some(([a, b]) => i >= a && i < b)) return false;
    return !others.some((q) => q.start >= after && LEADS_INTO_QUOTE.test(text.slice(after, q.start)));
  });
}

/**
 * The BSB words a quotation in other wording stands for, from the passage named beside it: the one short passage (three
 * verses at most) when most of the quotation's words are in it, or the one verse of a longer passage that holds most of
 * them; only the matching words (matchingWords). Null when it is clearly not that passage.
 */
function bsbWordsFromNear(inner: string, near: string[], c: ProseContext): string | null {
  const refs = near.map(parse).filter((r): r is ScriptureRef => Boolean(r));
  const one = refs.length === 1 ? refs[0]! : null;
  if (one && one.verseStart !== undefined && one.chapterEnd === undefined && (one.verseEnd ?? one.verseStart) - one.verseStart < 3) {
    const t = passageOf(near[0]!, c);
    if (t && sharedWords(inner, t) >= 0.6) {
      const words = matchingWords(inner, t);
      if (words) return words;
    }
  }
  const verse = verseQuoted(inner, refs.flatMap((r) => versesOfRef(r, c.deps)));
  return verse ? matchingWords(inner, verse.text) : null;
}

/** Shared content words of a quotation and a verse, for finding the verse a quotation comes closest to. */
function contentOverlap(quote: string, text: string): number {
  const inText = new Set(contentWords(text));
  return contentWords(quote).filter((w) => inText.has(w)).length;
}

/**
 * How to put right a quotation that failed, for the corrective request (Phase 5, Stage B C11: the request listed the
 * failures without the BSB's words, and corrected answers deleted or reshuffled quotations instead of fixing them).
 * The member's own words: not to present them as Scripture. Exact words of another passage given: that passage's
 * reference. Beside a reference: the BSB words of its verse that come closest, last on the line and not wrapped in
 * quotation marks (a verse's own speech marks would be doubled). Otherwise, or for a question: when to take the
 * quotation marks off. The checks themselves are unchanged.
 */
function quotationHint(span: string, inner: string, near: string[], theirs: boolean, c: ProseContext): string {
  const cut = (t: string) => (t.length > 300 ? `${t.slice(0, 300).replace(/\s+\S*$/, "")}…` : t);
  const question = /\?\s*$/.test(inner.trim()) ? " A question that isn't a passage's BSB wording takes no quotation marks." : "";
  if (theirs) return `${span} is the member's own wording, not the BSB's: don't present it as Scripture; quote the BSB words of a passage given, or take the quotation marks off.`;
  const elsewhere = [...c.passages.entries()].find(([r, t]) => !near.includes(r) && quoteMatches(inner, t));
  if (elsewhere) return `${span} is the BSB wording of ${elsewhere[0]}${near.length ? `, not of ${near.join(", ")}` : ""}: cite ${elsewhere[0]} beside it.`;
  const verses = near.map(parse).filter((r): r is ScriptureRef => Boolean(r)).flatMap((r) => versesOfRef(r, c.deps, 40));
  if (verses.length) {
    const best = verses.reduce((a, v) => (contentOverlap(inner, v.text) > contentOverlap(inner, a.text) ? v : a));
    const ref = formatReference(best.ref);
    return `For ${span}: quote the BSB words of ${ref} exactly, or give the point in your own words without quotation marks.${question} ${ref} in the BSB: ${cut(best.text)}`;
  }
  return `For ${span}: if it is Scripture, quote the BSB words of a passage given and cite it beside them; if it is your own wording, a saying or a question, take the quotation marks off.`;
}

/**
 * Quotations of four words or more. Each must be the BSB wording of a passage named in its sentence (for a note, of the
 * passage the note is about) or, with none named, of a passage given. Otherwise, in this order (Phase 5, Stage B found
 * good sentences removed and the checks themselves misquoting):
 * - exact BSB words of a verse next to the one named, or over the end of a range, or (beside a reference) of another
 *   passage given: kept, with the right reference beside them;
 * - a word's meaning (isGloss), or the member's own words quoted back to them: kept as written;
 * - words the sentence doesn't offer as Scripture (a saying or misquotation named as such, a prayer or question offered
 *   to the member, words it says aren't in the Bible): the quotation marks go, the words stay, nothing is asked again;
 * - another translation's or memory's wording of the passage named beside it: the matching BSB words instead (only
 *   those words), and the member is told. With no passage named, the same for a clear rendering of one verse given,
 *   with its reference added. Never in application lines, questions or further study;
 * - anything else, framed as Scripture or not framed at all: the sentence is removed and the model is asked to correct
 *   it. Without its quotation marks a misquotation would read as the answer's own claim, and a historical figure's
 *   words as unmarked attribution.
 * Exact words of a verse next to the one named are given the right reference: a reference in brackets right after
 * them is corrected, and a reference written elsewhere in the sentence is widened to hold them ("Ephesians 2:8" ->
 * "Ephesians 2:8–9"), so the sentence never names one verse while quoting another. Exact words of another passage given
 * are accepted only when the sentence names no passage but the one in brackets right after them ("John 11:35 says
 * '…'" quoting John 3:16 is a misattribution, and is removed).
 */
function checkQuotations(text: string, c: ProseContext): string {
  let out = text;
  let pool: { ref: ScriptureRef; text: string }[] | null = null;
  const poolVerses = () => (pool ??= [...c.passages.keys()].slice(0, 20).flatMap((r) => (parse(r) ? versesOfRef(parse(r)!, c.deps, 24) : [])));
  const strip = (start: number, end: number) => {
    const inner = out.slice(start + 1, end - 1);
    out = out.slice(0, start) + inner + out.slice(end);
    c.repairs.push(`Quotation marks taken off words not offered as Scripture: "${inner.trim()}".`);
    return start + inner.length;
  };
  for (let at = 0, guard = 0; guard < 500; guard++) {
    const next = quotedSpansAt(out).find((p) => p.start >= at);
    if (!next) break;
    const { start, end } = next;
    const span = out.slice(start, end);
    const inner = span.slice(1, -1);
    at = end;
    const around = sentenceAround(out, start, end);
    const inSentence = writtenReferences(out.slice(around.from, around.to));
    const written = [...new Set(ownReferences(out, start, end, around).map((w) => w.label))];
    const near = written.length ? written : c.ownReference ? [c.ownReference] : [];
    const named = c.ownReference && !near.includes(c.ownReference) ? [...near, c.ownReference] : near;
    // The exact words of any passage named in the sentence, or of the one a note is about, pass.
    if ([...new Set([...inSentence.map((w) => w.label), ...named])].some((r) => quoteMatches(inner, passageOf(r, c)))) continue;
    if (!written.length && [...c.passages.values()].some((t) => quoteMatches(inner, t))) continue;
    if (isGloss(out, start, inner, c)) continue;
    const bracket = ADJACENT_REFERENCE.exec(out.slice(end));
    const cited = bracket ? new Set(writtenReferences(bracket[0]).map((w) => w.label)) : new Set<string>();
    const onlyCited = written.length > 0 && written.every((r) => cited.has(r));
    const right = exactNearby(inner, named.map(parse).filter((r): r is ScriptureRef => Boolean(r)), onlyCited, c);
    if (right) {
      const exact = formatReference(right.run);
      const nearLabel = right.near ? formatReference(right.near) : null;
      const elsewhere = nearLabel && !cited.has(nearLabel) ? inSentence.find((w) => w.label === nearLabel) : undefined;
      const i = elsewhere ? [elsewhere.raw, elsewhere.label].map((w) => referenceAt(out, w, around.from, around.to)).find((x) => x >= 0) ?? -1 : -1;
      if (elsewhere && i >= 0) {
        // The verse named in the sentence and the one quoted, as one passage.
        const writtenAs = out.startsWith(elsewhere.raw, i) ? elsewhere.raw : elsewhere.label;
        const wider = formatReference(spanOf(right.near!, right.run));
        out = out.slice(0, i) + wider + out.slice(i + writtenAs.length);
        at = i < start ? end + wider.length - writtenAs.length : end;
        c.repairs.push(`A reference beside exact BSB words of the verse next to it now covers both: ${wider}.`);
        continue;
      }
      const fixed = withReference(out, start, end, exact);
      out = fixed.text;
      at = fixed.end;
      c.repairs.push(`A quotation of exact BSB words now has their reference, ${exact}.`);
      continue;
    }
    const frame = frameOf(out, start, end, around.from, around.to);
    const theirs = Boolean(c.question) && ` ${normalizeWords(c.question!)} `.includes(` ${normalizeWords(inner)} `);
    if (theirs && (!frame.presented || frame.member)) continue;
    if (!frame.presented && (frame.negated || frame.framing || frame.suggested)) {
      at = strip(start, end);
      continue;
    }
    // A quotation's own closing punctuation ("…iniquities.") stays with the BSB words that replace it.
    const trail = inner.trim().match(/[.!?,;:]$/)?.[0] ?? "";
    if (near.length && !c.noSubstitution) {
      const words = bsbWordsFromNear(inner, near, c);
      if (words) {
        const replacement = `“${words}${trail}”`;
        out = out.slice(0, start) + replacement + out.slice(end);
        at = start + replacement.length;
        c.limitations.add(SUBSTITUTED);
        c.repairs.push(`A quotation in other wording was replaced with the BSB words of ${near.join(", ")}.`);
        continue;
      }
    }
    if (!near.length && !c.noSubstitution) {
      const verses = poolVerses();
      const found = looseRendering(inner, verses.map((v) => v.text)) ? verseQuoted(inner, verses) : null;
      const words = found ? matchingWords(inner, found.text) : null;
      if (found && words) {
        const replacement = `“${words}${trail}”`;
        out = out.slice(0, start) + replacement + out.slice(end);
        const fixed = withReference(out, start, start + replacement.length, formatReference(found.ref));
        out = fixed.text;
        at = fixed.end;
        c.limitations.add(SUBSTITUTED);
        c.repairs.push(`A quotation in other wording was replaced with the BSB words of ${formatReference(found.ref)}.`);
        continue;
      }
    }
    c.failures.push(`The quotation ${span} does not match the BSB wording of ${near.length ? near.join(", ") : "any passage provided"}.`);
    c.hints?.push(quotationHint(span, inner, near, theirs, c));
    // Keep the sentence's own ending, so removing the quotation never merges two sentences.
    const removed = removeSentenceAt(out, start, end, inner.trim().match(/[.!?]$/)?.[0] ?? "", Boolean(c.mainAnswer));
    out = removed.text;
    at = removed.at;
    c.limitations.add("A quotation whose wording couldn't be verified was removed.");
  }
  return out;
}

/**
 * Quotations of two or three words beside a passage named in their sentence (Phase 5, Stage B: "frequent illnesses"
 * for 1 Timothy 5:23 went unchecked, being under four words). The BSB words of that passage, or of a verse next to it,
 * pass, as do the exact words of any other passage named in the sentence or of the one a note is about. Words sharing a
 * content word with it that aren't its wording lose their quotation marks (never a retry, never a swap), unless the
 * sentence says they aren't its words ("rather than 'my brother'"); words sharing none are a term ("penal
 * substitution") and stay as written.
 */
function checkShortQuotations(text: string, c: ProseContext): string {
  let out = text;
  for (let at = 0, guard = 0; guard < 500; guard++) {
    const next = shortQuotedSpansAt(out).find((p) => p.start >= at);
    if (!next) break;
    const { start, end } = next;
    const inner = out.slice(start + 1, end - 1);
    at = end;
    const around = sentenceAround(out, start, end);
    const inSentence = referencesIn(out.slice(around.from, around.to));
    const written = [...new Set(ownReferences(out, start, end, around).map((w) => w.label))];
    const near = written.length ? written : c.ownReference ? [c.ownReference] : [];
    const textsOf = (refs: string[]) => refs.flatMap((r) => [passageOf(r, c), ...(parse(r) ? aroundRef(parse(r)!, c.deps).map((v) => v.text) : [])]);
    // The exact words of any passage named in the sentence, or of the one a note is about, pass.
    if (textsOf([...new Set([...inSentence, ...near, ...(c.ownReference ? [c.ownReference] : [])])]).some((t) => quoteMatches(inner, t))) continue;
    if (!near.length) continue;
    if (isGloss(out, start, inner, c)) continue;
    if (c.question && ` ${normalizeWords(c.question)} `.includes(` ${normalizeWords(inner)} `)) continue;
    // Words the sentence says are not the passage's keep their marks ("calls him 'this son of yours' rather than 'my
    // brother'", "Paul does not say 'whoever is unworthy'"; Phase 5 replay: without them the sentence read wrongly).
    const lead = normalizeQuotes(out.slice(around.from, start)).replace(/"[^"]*"/g, '""');
    if (NEGATION_BEFORE.test(lead) || CONTRAST_BEFORE.test(lead)) continue;
    const texts = textsOf(near);
    const inPassage = new Set(texts.flatMap((t) => normalizeWords(t).split(" ")));
    if (!contentWords(inner).some((w) => inPassage.has(w))) continue;
    out = out.slice(0, start) + inner + out.slice(end);
    at = start + inner.length;
    c.repairs.push(`Quotation marks taken off "${inner.trim()}" (not the BSB wording of ${near.join(", ")}).`);
  }
  return out;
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
  out = checkQuotations(out, c);
  out = checkShortQuotations(out, c);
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
  const scriptureIn = (quote: string, sentence: string) => [...referencesIn(sentence).map((r) => passageOf(r, c)), ...c.passages.values()].some((t) => quoteMatches(quote, t));
  for (const sentence of teacherAttributions(out, c.askedTeachers, scriptureIn)) {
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
  return { text: checkProse(text, { deps, passages, askedTeachers: [], failures, limitations: new Set(), repairs: [] }), failures };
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
 * A list written as one reference as its separate passages, when every one of them is real: "John 18:18, 25–27",
 * "Genesis 1:1; John 1:1", and (Phase 5, Stage B) "Genesis 6:2, 6:4", "John 21:17 and John 5:20", "Job 1–2 and 42". A
 * part without a book takes the book before it; bare numbers are verses of the chapter before them when that part named
 * verses, and chapters otherwise. A part without numbers ("and the Psalms of lament") describes, and is left out.
 * Otherwise the reference as written (and it is checked, and refused, as before).
 */
export function expandReferences(reference: string): string[] {
  if (parse(reference)) return [reference];
  const parts = reference.split(/\s*(?:;|,|&|\band\b)\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return [reference];
  const out: string[] = [];
  let book: string | null = null;
  let chapter: number | null = null;
  for (const part of parts) {
    if (!/\d/.test(part)) continue;
    let full: string | null = null;
    const own = parse(part);
    if (own) full = part;
    else if (book && /^\d{1,3}:\d{1,3}(?:\s*[–—-]\s*\d{1,3}(?::\d{1,3})?)?$/.test(part)) full = `${book} ${part}`;
    else if (book && /^\d{1,3}(?:\s*[–—-]\s*\d{1,3})?$/.test(part)) full = chapter !== null ? `${book} ${chapter}:${part}` : `${book} ${part}`;
    const ref: ScriptureRef | null = full ? parse(full) : null;
    if (!ref) return [reference];
    out.push(full!);
    book = formatReference(ref).replace(/\s+\d.*$/, "");
    chapter = ref.verseStart !== undefined ? (ref.chapterEnd ?? ref.chapter) : null;
  }
  return out.length && (out.length > 1 || out[0] !== reference) ? out : [reference];
}

const NEW_TESTAMENT_IDS = new Set(BIBLE_BOOKS.filter((b) => b.testament === "NT").map((b) => b.id));

/** Check and clean a submitted answer. */
export function validateAnswer(input: RawAnswer, deps: ValidationDeps, depth: Depth, opts: { crisis?: boolean; question?: string } = {}): ValidationResult {
  const failures: string[] = [];
  const limitations = new Set<string>();
  const repairs: string[] = [];
  const hints: string[] = [];

  // Scripture: valid references only; a quotation is kept only if it is the BSB's wording of that reference.
  const scriptureRefs: { reference: string; quote: string | null; note: string | null }[] = [];
  const passages = new Map<string, string>();
  const listed = input.scripture.flatMap((item) => {
    const parts = expandReferences(item.reference);
    // A quotation given for a list can't be tied to one of its passages; each passage is shown from the BSB anyway.
    return parts.length === 1 ? [{ ...item, reference: parts[0]! }] : parts.map((reference) => ({ ...item, reference, quote: undefined }));
  });
  for (const s of listed) {
    const ref = parse(s.reference);
    let text = ref && exists(deps, ref) ? deps.passageText(ref) : null;
    if (!ref || text === null) {
      failures.push(`"${s.reference}" is not a passage in the Berean Standard Bible.`);
      limitations.add("A reference that isn't in the Bible was removed.");
      continue;
    }
    let reference = formatReference(ref);
    if (passages.has(reference)) continue;
    let quote: string | null = s.quote?.trim() ? s.quote.trim() : null;
    if (quote && !quoteMatches(quote, text)) {
      // The list's quotation is never shown (each passage is shown from the BSB), so a mismatch neither asks the model
      // again nor tells the member anything (Phase 5, Stage B). Exact words of a verse next to the one listed: the entry
      // is widened to hold them; otherwise the quotation is left out.
      const run = exactRun(quote, aroundRef(ref, deps));
      const wider = run ? spanOf(ref, run) : null;
      const widerText = wider ? deps.passageText(wider) : null;
      if (run && wider && widerText && !passages.has(formatReference(wider))) {
        repairs.push(`The list quotation for ${reference} is from ${formatReference(run)}: the entry now reads ${formatReference(wider)}.`);
        reference = formatReference(wider);
        text = widerText;
      } else {
        repairs.push(`The list quotation for ${reference} is not its BSB wording and was left out.`);
        quote = null;
      }
    }
    passages.set(reference, text);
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
  const ctx: ProseContext = { deps, passages, askedTeachers: teachersAskedAbout(opts.question ?? ""), failures, limitations, question: opts.question, repairs, hints };
  const prose = (t: string | undefined | null) => (t?.trim() ? checkProse(t.trim(), ctx) || null : null);
  /** Prose about one passage (a note, an original-language note): checked with that passage as its own. */
  const proseOn = (reference: string, t: string | undefined | null) => {
    ctx.ownReference = reference;
    try {
      return prose(t);
    } finally {
      ctx.ownReference = undefined;
    }
  };
  /** Application lines, questions and further study: no quotation there is swapped for a verse. */
  const proseNoSwap = (t: string | undefined | null) => {
    ctx.noSubstitution = true;
    try {
      return prose(t);
    } finally {
      ctx.noSubstitution = false;
    }
  };

  const scripture: ScriptureItem[] = scriptureRefs.map((s) => ({ ...s, note: proseOn(s.reference, s.note) }));
  const sources: SourceCredit[] = [];
  for (const d of docs) {
    if (d.attribution && !sources.some((c) => c.attribution === d.attribution)) sources.push({ attribution: d.attribution, url: d.url || null });
  }

  // Original languages: a real Strong's number (not one of STEP's prefix codes) that occurs in the verse; the word
  // shown is the one from the data, never the model's spelling.
  const originalLanguage: LanguageItem[] = [];
  const seenWords = new Set<string>();
  for (const o of input.original_language) {
    // A number without its letter ("1722" for a verse in 1 Timothy) is Greek for a New Testament verse and Hebrew or
    // Aramaic otherwise; it must still occur in that verse. A list of verses ("Genesis 6:2, 6:4"): the note is kept on
    // the first of them the word occurs in (Phase 5, Stage B).
    const bare = o.strong.trim().match(/^0*(\d{1,4})[A-Za-z]?$/);
    const strongIn = (r: ScriptureRef) => strongBase(bare ? `${NEW_TESTAMENT_IDS.has(r.bookId) ? "G" : "H"}${bare[1]}` : o.strong);
    const occurs = (r: ScriptureRef) => {
      const s = strongIn(r);
      return Boolean(s) && Number(s!.slice(1)) < 9000 && exists(deps, r) && deps.verseHasStrong(r, s!);
    };
    const ref = expandReferences(o.reference).map(parse).find((r): r is ScriptureRef => Boolean(r) && occurs(r!)) ?? null;
    const strong = ref ? strongIn(ref) : null;
    if (!ref || !strong) {
      failures.push(`Original-language note: ${o.strong} does not occur in ${o.reference}.`);
      limitations.add("An original-language note that couldn't be checked against the Hebrew or Greek text was removed.");
      continue;
    }
    const key = `${formatReference(ref)}|${strong}`;
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    const explanation = proseOn(formatReference(ref), o.explanation);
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
      const cleaned = proseNoSwap(f);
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
    application: depth === "quick" ? null : fresh(proseNoSwap(input.application)),
    reflectionQuestions: input.reflection_questions.map((q) => proseNoSwap(q) ?? "").filter(Boolean).slice(0, tender ? 1 : 8),
    furtherStudy,
    uncertainty: fresh(prose(input.uncertainty)),
    // Fixed text for a crisis in the member's words, or when the model saw a reason and the member's words show danger.
    safety: opts.crisis || isCrisisMessage(opts.question) || (input.safety?.trim() && DANGER_PATTERN.test(opts.question ?? "")) ? SAFETY_TEXT : null,
    limitations: [...limitations],
  };
  return { answer, failures, repairs, hints };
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
  if (a.uncertainty) parts.push(`${UNCERTAINTY_LABEL}: ${a.uncertainty}`);
  if (a.safety) parts.push(a.safety);
  if (a.notices?.length) parts.push(...a.notices);
  return parts.join("\n\n").slice(0, 24000);
}
