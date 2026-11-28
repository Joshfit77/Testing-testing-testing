import "server-only";
import { findReferences, searchTerms } from "@/lib/bible/ai";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { parseCompactReference, strongsIn } from "@/lib/bible/original-languages";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import type { PromptDocument, PromptPassage, PromptWord } from "@/lib/biblical-ai/prompt";
import type { SourceDocument } from "@/lib/biblical-ai/answer";
import { getPassage, passageText, searchBible } from "@/server/bible/text";
import { crossReferences, originalVerse } from "@/server/bible/original-languages";

/*
 * Retrieval for Biblical AI: the BSB passages a question names (or the passage being studied), the most relevant
 * cross references of those passages, verses found by the question's distinctive words, the original-language words
 * of the key verses, and approved knowledge documents. Everything comes from the app's own verified data; nothing
 * is fetched from the web. Sizes are capped per depth so the cost of a question stays bounded.
 */

export const RETRIEVAL_LIMITS: Record<Depth, { verses: number; perPassage: number; crossRefs: number; searchHits: number; wordVerses: number; words: number; documents: number }> = {
  quick: { verses: 40, perPassage: 20, crossRefs: 0, searchHits: 6, wordVerses: 0, words: 0, documents: 2 },
  standard: { verses: 70, perPassage: 30, crossRefs: 6, searchHits: 10, wordVerses: 2, words: 30, documents: 3 },
  deep: { verses: 110, perPassage: 40, crossRefs: 10, searchHits: 12, wordVerses: 4, words: 70, documents: 5 },
};

export interface Retrieved {
  passages: PromptPassage[];
  crossReferences: PromptPassage[];
  words: PromptWord[];
  documents: SourceDocument[];
  /** Every passage given to the model (formatted references). */
  references: string[];
}

function firstVerses(ref: ScriptureRef, n: number): { bookId: string; chapter: number; verse: number }[] {
  return getPassage(ref)
    .slice(0, n)
    .map((v) => ({ bookId: ref.bookId, chapter: v.chapter, verse: v.verse }));
}

/** Retrieval without knowledge documents (those need the database; see biblical-ai.ts). Pure over the app's data. */
/**
 * `areas` are the knowledge areas the question touches (routeQuestion): Scripture and cross references are always
 * retrieved; a language question adds the original-language words at any depth, with more verses.
 */
export function retrieveScripture(question: string, opts: { depth: Depth; areas: CategoryId[]; passage?: string | null }): Omit<Retrieved, "documents"> {
  const languages = opts.areas.includes("languages");
  const lim = RETRIEVAL_LIMITS[opts.depth];
  const passages: PromptPassage[] = [];
  const seen = new Set<string>();
  let verses = 0;
  const focus: ScriptureRef[] = [];

  const add = (ref: ScriptureRef, cap: number, list: PromptPassage[]): boolean => {
    const all = getPassage(ref);
    const vs = all.slice(0, cap);
    if (!vs.length || verses + vs.length > lim.verses) return false;
    // A passage cut to the cap is labelled with the verses actually sent, so the model never cites text it didn't see.
    const last = vs[vs.length - 1]!;
    const reference =
      vs.length < all.length
        ? formatReference({ bookId: ref.bookId, chapter: vs[0]!.chapter, verseStart: vs[0]!.verse, ...(last.chapter !== vs[0]!.chapter ? { chapterEnd: last.chapter } : {}), verseEnd: last.verse })
        : formatReference(ref);
    if (seen.has(reference)) return false;
    seen.add(reference);
    verses += vs.length;
    list.push({ reference, text: vs.map((v) => v.text).join(" ") });
    return true;
  };

  const named = [
    ...(opts.passage ? [parseReference(opts.passage)] : []),
    ...findReferences(question).map((r) => r.ref),
  ].filter((r): r is ScriptureRef => Boolean(r));
  for (const ref of named) {
    if (add(ref, lim.perPassage, passages)) focus.push(ref);
  }

  // Verses with the question's distinctive words (all of them first; if that's too narrow, the two most distinctive).
  const terms = searchTerms(question);
  if (terms.length && lim.searchHits && (opts.depth !== "quick" || !focus.length)) {
    const all = searchBible(terms.join(" "), { limit: lim.searchHits });
    const hits = all.total ? all.hits : searchBible(terms.slice(0, 2).join(" "), { limit: lim.searchHits }).hits;
    for (const h of hits) {
      const ref = parseReference(h.reference);
      if (ref) add(ref, 1, passages);
    }
  }

  // Cross references of the passages the question is about.
  const crossRefs: PromptPassage[] = [];
  if (lim.crossRefs) {
    const targets = focus.length ? focus : passages.slice(0, 2).map((p) => parseReference(p.reference)).filter((r): r is ScriptureRef => Boolean(r));
    outer: for (const ref of targets) {
      for (const v of firstVerses(ref, 2)) {
        for (const x of crossReferences(v.bookId, v.chapter, v.verse)) {
          if (crossRefs.length >= lim.crossRefs) break outer;
          const r = parseCompactReference(x);
          if (r) add(r, 6, crossRefs);
        }
      }
    }
  }

  // Original-language words of the key verses (deep studies and language questions).
  const words: PromptWord[] = [];
  const wantWords = lim.wordVerses > 0 && (opts.depth === "deep" || languages);
  if (wantWords) {
    const targets = focus.length ? focus : passages.slice(0, 1).map((p) => parseReference(p.reference)).filter((r): r is ScriptureRef => Boolean(r));
    for (const ref of targets) {
      for (const v of firstVerses(ref, languages ? lim.wordVerses + 2 : lim.wordVerses)) {
        const ov = originalVerse(v.bookId, v.chapter, v.verse);
        if (!ov) continue;
        const reference = formatReference({ bookId: v.bookId, chapter: v.chapter, verseStart: v.verse });
        for (const w of ov.words) {
          if (words.length >= lim.words) break;
          words.push({ reference, surface: w.surface, transliteration: w.transliteration, strong: w.strong, lemma: w.lemma, parsing: w.parsing, gloss: w.gloss, definition: w.lexicon?.definition ?? "", language: w.language });
        }
      }
    }
  }

  return { passages, crossReferences: crossRefs, words, references: [...passages, ...crossRefs].map((p) => p.reference) };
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
    if (w) return `${w.surface.replace(/\//g, "")} (${w.transliteration.replace(/\//g, "")})`;
  }
  return null;
}

export { passageText };

export function toPromptDocuments(docs: SourceDocument[]): PromptDocument[] {
  return docs.map((d) => ({ id: d.id, author: d.author, title: d.title, body: d.body.slice(0, 1500) }));
}
