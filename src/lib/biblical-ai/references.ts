import { findReferences } from "@/lib/bible/ai";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import type { ScriptureRef } from "@/lib/bible/reference";

/**
 * Scripture references as people type them in a question, for Biblical AI retrieval. Rewrites the forms the shared
 * finder (lib/bible/ai.ts, also used by the Bible helper, left unchanged) doesn't read, then uses it:
 * "1st John 4:8", "First Peter 5:7", "II Timothy 2:15", "Romans chapter 12", "John 3 verse 16", "ecclesiastes 12 13".
 */

const ORDINALS: [RegExp, string][] = [
  [/\b(?:1st|first|i)\s+(?=(?:samuel|sam|kings|kgs|chronicles|chron|chr|corinthians|cor|thessalonians|thess|thes|timothy|tim|peter|pet|john|jn)\b)/gi, "1 "],
  [/\b(?:2nd|second|ii)\s+(?=(?:samuel|sam|kings|kgs|chronicles|chron|chr|corinthians|cor|thessalonians|thess|thes|timothy|tim|peter|pet|john|jn)\b)/gi, "2 "],
  [/\b(?:3rd|third|iii)\s+(?=(?:john|jn)\b)/gi, "3 "],
];

const BOOK_WORDS = [...new Set(BIBLE_BOOKS.flatMap((b) => [b.name, ...b.abbreviations]))]
  .filter((n) => n.length >= 2)
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
const BOOK = `(?:${BOOK_WORDS.join("|")}|Song of Solomon|Psalm)`;

export function normalizeReferenceText(text: string): string {
  let t = text;
  for (const [re, to] of ORDINALS) t = t.replace(re, to);
  t = t.replace(/\bSong of Solomon\b/gi, "Song of Songs");
  // "Romans chapter 12 verse 3", "John 3 verse 16", "Romans chapter 12".
  t = t.replace(new RegExp(`\\b(${BOOK})\\.?\\s+(?:chapter|ch\\.?|chap\\.?)\\s+(\\d{1,3})(?:\\s*,?\\s*(?:verses?|vv?\\.?)\\s+(\\d{1,3}))?`, "gi"), (_m, b: string, c: string, v?: string) => (v ? `${b} ${c}:${v}` : `${b} ${c}`));
  t = t.replace(new RegExp(`\\b(${BOOK})\\.?\\s+(\\d{1,3})\\s*,?\\s*(?:verses?|vv?\\.?)\\s+(\\d{1,3})`, "gi"), "$1 $2:$3");
  // "ecclesiastes 12 13": a book, then two numbers separated only by a space.
  t = t.replace(new RegExp(`\\b(${BOOK})\\.?\\s+(\\d{1,3})\\s+(\\d{1,3})\\b(?!\\s*[:.])`, "gi"), "$1 $2:$3");
  return t;
}

/** Every reference in the text (valid ones only), in order, duplicates removed. */
export function findScriptureReferences(text: string): ScriptureRef[] {
  return findReferences(normalizeReferenceText(text))
    .map((r) => r.ref)
    .filter((r): r is ScriptureRef => Boolean(r))
    .slice(0, MAX_REFERENCES);
}

/** More than any real question names; bounds the work a question stuffed with references can cause. */
export const MAX_REFERENCES = 10;

/**
 * References in the text that name a chapter or verse the Bible doesn't have ("Psalm 151", "Hezekiah 3:5"), so the
 * answer can say so instead of guessing.
 */
export function invalidReferences(text: string): string[] {
  return findReferences(normalizeReferenceText(text))
    .filter((r) => !r.ref)
    .map((r) => r.raw);
}
