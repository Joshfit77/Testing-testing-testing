import { BIBLE_BOOKS } from "./books";
import { formatReference, parseReference, type ScriptureRef } from "./reference";

/*
 * Finding Scripture references written in ordinary text ("John 3:16", "ps 23", "1 Cor 13:4-7"). Pure; used by Narrow
 * Gate Biblical AI's answer checks, routing, retrieval and reader links, and by the evaluation scripts. Moved here from
 * src/lib/bible/ai.ts when the older Bible study helper was retired (DECISIONS.md, E-13b); the behaviour is unchanged.
 */

const escapeName = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");

/**
 * A lookahead for the first characters of `names`, each in both cases: true wherever one of the names can start, with or
 * without the `i` flag, so it changes no match. With regular expressions compiled unoptimised (tests/support/timing.ts),
 * V8 tries every name of a long list at every position of the text before it fails; this test fails at once where no
 * name can start (40,000 spaces: 34 ms for the book names, 0.2 ms with it).
 */
export const firstCharGuard = (names: readonly string[]): string =>
  `(?=[${[...new Set(names.flatMap((n) => [n[0]!, n[0]!.toLowerCase(), n[0]!.toUpperCase()]))].sort().join("").replace(/[\\\]^-]/g, "\\$&")}])`;

/** Book names and common abbreviations, longest first, for spotting references in free text. */
const BOOK_WORDS = [...new Set(BIBLE_BOOKS.flatMap((b) => [b.name, ...b.abbreviations, b.id === "PSA" ? "Psalm" : b.name]))]
  .filter((n) => n.length >= 2)
  .sort((a, b) => b.length - a.length);
const NAMES = BOOK_WORDS.map(escapeName);
const REF_PATTERN = new RegExp(`\\b${firstCharGuard(BOOK_WORDS)}(?:${NAMES.join("|")})\\.?\\s+\\d{1,3}(?:\\s*[:.]\\s*\\d{1,3})?(?:\\s*[-–—]\\s*\\d{1,3}(?:\\s*[:.]\\s*\\d{1,3})?)?`, "gi");

/**
 * Two-letter abbreviations that are also ordinary words or other abbreviations ("is", "am", "ex", "re", "co", "pp"):
 * a book only when written exactly as listed ("Is 53:5", "Am 5:24", "SS 2:4"). Ps, Jn, Mt, Mk and Lk are not words,
 * and members type them in lower case ("ps 23"), so they count in any case.
 */
const TYPED_IN_ANY_CASE = new Set(["ps", "jn", "mt", "mk", "lk"]);
const WORDLIKE = new Map(
  BIBLE_BOOKS.flatMap((b) => b.abbreviations)
    .filter((a) => /^[A-Za-z]{2}$/.test(a) && !TYPED_IN_ANY_CASE.has(a.toLowerCase()))
    .map((a) => [a.toLowerCase(), a] as const),
);
/** The names of the numbered books without their number ("Timothy", "Tim", "Jn"): "1 Timothy" begins with "1". */
const NUMBERED_TAILS = [...new Set(BIBLE_BOOKS.filter((b) => /^[1-3]\s/.test(b.name)).flatMap((b) => [b.name, ...b.abbreviations]).map((n) => n.replace(/^[1-3]\s*/, "")))]
  .filter((n) => n.length >= 2)
  .sort((a, b) => b.length - a.length)
  .map(escapeName);
const NUMBERED_BOOK_NEXT = new RegExp(`^\\s+(?:${NUMBERED_TAILS.join("|")})\\b`, "i");
const NUMBERED_REFERENCE_NEXT = new RegExp(`^\\s+(?:${NUMBERED_TAILS.join("|")})\\.?\\s+\\d`, "i");

/**
 * Whether a match of REF_PATTERN is a reference where it stands. Phase 5, Stage B: "The key verse is 1 Timothy 4:8"
 * was read as Isaiah 1, so the real reference escaped every check; "the hotline is 1-800-799-7233" as Isaiah 1–800,
 * which was flagged and would have been marked inside the number. Not a reference:
 * - part of a longer run of numbers ("1-800-799-7233", "1234");
 * - a word-like two-letter abbreviation not written as listed ("is 1", "I am 30", "pp 12-15");
 * - a word-like abbreviation whose number begins a numbered book's name ("Is 1 John 4:8?", "Is 2 Peter late?");
 * - any other book whose bare chapter number begins a numbered book followed by its own chapter
 *   ("Revelation 1 John 3:16"); "In Revelation 1 John sees…" is still Revelation 1.
 */
function readsAsReference(match: string, after: string): boolean {
  if (/^[-–—]?\d/.test(after)) return false;
  const book = /^(.*?)\.?\s+\d/.exec(match)?.[1] ?? "";
  const numbers = match.slice(book.length).replace(/^\.?\s*/, "");
  const startsNumberedBook = /^[1-3]$/.test(numbers);
  const listed = WORDLIKE.get(book.toLowerCase());
  if (listed !== undefined) return book === listed && !(startsNumberedBook && NUMBERED_BOOK_NEXT.test(after));
  return !(startsNumberedBook && NUMBERED_REFERENCE_NEXT.test(after));
}

/**
 * Every Scripture reference written in the text, in order of appearance (duplicates removed). `ref` is null for text
 * shaped like a reference that names a chapter or verse the Bible doesn't have (e.g. "Psalm 151"), so it can be flagged.
 */
export function findReferences(text: string): { raw: string; ref: ScriptureRef | null }[] {
  const out: { raw: string; ref: ScriptureRef | null }[] = [];
  const seen = new Set<string>();
  const pattern = new RegExp(REF_PATTERN.source, "gi");
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    if (!readsAsReference(m[0], text.slice(m.index + m[0].length))) {
      // Look again from the next character: "is 1 Timothy 4:8" is then read as 1 Timothy 4:8.
      pattern.lastIndex = m.index + 1;
      continue;
    }
    const raw = m[0].replace(/\s+/g, " ").trim();
    const ref = parseReference(raw);
    const key = ref ? formatReference(ref) : raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ raw, ref });
  }
  return out;
}
