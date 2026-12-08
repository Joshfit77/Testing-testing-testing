import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { stem } from "@/lib/biblical-ai/retrieval-text";
import { ownEntry } from "@/lib/own-entry";
import { entriesForGlossName, lexiconEntry } from "./original-languages";

/**
 * Original-language words named in a question, resolved to verified lexical entries (data/original-languages/
 * terms.json.gz, built from STEPBible-Data by scripts/build-original-language-terms.mjs). "tetelestai" → G5055,
 * "hesed"/"chesed" → H2617, "paraclete" → G3875 (a near spelling), "the Greek word for repentance" → G3341.
 *
 * Every table here is read with a word a member typed, so each lookup goes through ownEntry (own-entry.ts): a word
 * such as "constructor" is an entry of no table, though a plain `table[word]` would return something for it.
 */

interface Terms {
  forms: Record<string, [string, number][]>;
  gloss: Record<string, [string, number][]>;
}
let terms: Terms | null = null;
let sortedForms: string[] | null = null;

function load(): Terms {
  terms ??= JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data", "original-languages", "terms.json.gz"))).toString("utf8")) as Terms;
  return terms;
}

/** The same folding the build script uses (ch/kh → h, ph → f, k/q → c, doubled letters single). */
export function foldTransliteration(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ch|kh/g, "h")
    .replace(/ph/g, "f")
    .replace(/[kq]/g, "c")
    .replace(/w/g, "v")
    .replace(/(.)\1+/g, "$1");
}

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]!);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * English loanwords from the original languages that are spelled closer to another word's forms than to their own
 * headword ("paraclete" is the noun paraklētos, not the verb parakaleō). Lexical, not theological.
 */
const LOANWORDS: Record<string, string> = {
  paraclete: "G3875",
  paraklete: "G3875",
  kenosis: "G2758",
  koinonia: "G2842",
  hallelujah: "G0239",
  alleluia: "G0239",
  // The divine name, in the spellings members use for it (the lexicon's own is "ye.ho.vah").
  yhwh: "H3068",
  yahweh: "H3068",
  jehovah: "H3068",
  tetragrammaton: "H3068",
};

/** Whether a word is one of the known loanwords (looked up whatever its frequency in the BSB's English). */
export function isLoanword(word: string): boolean {
  return ownEntry(LOANWORDS, word.toLowerCase()) !== undefined;
}

/**
 * Lexical entries for a typed word: an exact (folded) form first; otherwise, for words of six letters or more, a form
 * within two edits that shares the first four letters ("parakletos" ~ "paraklētos"); known loanwords first.
 */
export function entriesForWord(word: string): { strong: string; count: number }[] {
  const t = load();
  const loan = ownEntry(LOANWORDS, word.toLowerCase());
  if (loan) return [{ strong: loan, count: 0 }];
  const f = foldTransliteration(word);
  if (f.length < 3) return [];
  const exact = ownEntry(t.forms, f);
  if (exact) return byOwnSpelling(word, exact.map(([strong, count]) => ({ strong, count })));
  const named = entriesForGlossName(word);
  if (named.length) return named.map((strong) => ({ strong, count: 0 }));
  if (f.length < 6) return [];
  sortedForms ??= Object.keys(t.forms).sort();
  const prefix = f.slice(0, 4);
  let lo = 0;
  let hi = sortedForms.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedForms[mid]! < prefix) lo = mid + 1;
    else hi = mid;
  }
  let best: { key: string; d: number } | null = null;
  for (let i = lo; i < sortedForms.length && sortedForms[i]!.startsWith(prefix); i++) {
    const d = editDistance(f, sortedForms[i]!, 2);
    if (d <= 2 && (!best || d < best.d)) best = { key: sortedForms[i]!, d };
  }
  return best ? t.forms[best.key]!.map(([strong, count]) => ({ strong, count })) : [];
}

/** Lexical entries for a word typed exactly as a known transliteration (folded), with no near-spelling guess. */
export function exactEntriesForWord(word: string): { strong: string; count: number }[] {
  const loan = ownEntry(LOANWORDS, word.toLowerCase());
  if (loan) return [{ strong: loan, count: 0 }];
  const e = ownEntry(load().forms, foldTransliteration(word));
  if (e) return byOwnSpelling(word, e.map(([strong, count]) => ({ strong, count })));
  return entriesForGlossName(word).map((strong) => ({ strong, count: 0 }));
}

/**
 * Entries whose own transliteration is the typed word come first ("selah" is se.lah, H5542, before an inflected form of
 * sa.lach, to forgive); otherwise the order is kept (most frequent first).
 */
function byOwnSpelling(word: string, list: { strong: string; count: number }[]): { strong: string; count: number }[] {
  const f = foldTransliteration(word);
  const own = (s: string) => foldTransliteration(lexiconEntry(s)?.transliteration ?? "") === f;
  return [...list.filter((e) => own(e.strong)), ...list.filter((e) => !own(e.strong))];
}

/**
 * Whether the BSB keeps this original word in its English ("Sheol", "Selah", "Hades", "ephod"): an entry is spelled so
 * and the BSB renders that entry with this word (its gloss names the word, or it is among the entries the BSB's English
 * word most consistently translates). Being spelled like an entry is not enough: "Peter" is spelled like peter
 * (firstborn), "time" like timē (honour), "door" like dor (generation), and the BSB renders none of them so (Phase 5).
 */
export function keptInEnglish(word: string): boolean {
  const f = foldTransliteration(word);
  const lower = word.toLowerCase();
  const rendered = entriesForEnglish(lower).slice(0, 2);
  return exactEntriesForWord(word).some((e) => foldTransliteration(lexiconEntry(e.strong)?.transliteration ?? "") === f && (glossNames(e.strong, lower) || rendered.includes(e.strong)));
}

/** Whether an entry's short English gloss names the word ("archangel" for archangelos, "Purim" for pur). */
export function glossNames(strong: string, word: string): boolean {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  return Boolean(w) && new RegExp(`(?:^|[^a-z])${w}(?:[^a-z]|$)`).test((lexiconEntry(strong)?.gloss ?? "").toLowerCase());
}

/** Whether a typed word is an entry's own spelling (its lexical form), not only an inflected or prefixed form of one. */
export function isOwnSpelling(word: string): boolean {
  return exactEntriesForWord(word).some((e) => isOwnSpellingOf(word, e.strong));
}

/** Whether a typed word is this entry's own spelling. */
export function isOwnSpellingOf(word: string, strong: string): boolean {
  return foldTransliteration(lexiconEntry(strong)?.transliteration ?? "") === foldTransliteration(word);
}

/** Lexical entries whose short English gloss contains the word ("repentance" → G3341), most frequent first. */
export function entriesForGloss(word: string): { strong: string; count: number }[] {
  const g = ownEntry(load().gloss, word.toLowerCase());
  return g ? g.map(([strong, count]) => ({ strong, count })) : [];
}

let englishMap: Record<string, [string, number][]> | null = null;
/**
 * The original-language entries that occur most consistently in the verses where the BSB uses an English word
 * (data/original-languages/english-map.json.gz, built from the BSB and the tagged original text by
 * scripts/build-english-original-map.ts): "repent" → metanoeō, "atonement" → kaphar. Optionally one language ("H"/"G").
 */
function loadEnglishMap(): Record<string, [string, number][]> {
  englishMap ??= JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data", "original-languages", "english-map.json.gz"))).toString("utf8")) as Record<string, [string, number][]>;
  return englishMap;
}

export function entriesForEnglish(word: string, lang: "" | "H" | "G" = ""): string[] {
  const map = loadEnglishMap();
  const w = word.toLowerCase();
  const list = ownEntry(map, stem(w)) ?? ownEntry(map, w) ?? [];
  return list.filter(([s]) => !lang || s.startsWith(lang)).map(([s]) => s);
}

let byEntry: Map<string, [string, number][]> | null = null;
/** The BSB English stems an entry is rendered by (from the same map), strongest first. */
export function englishStemsFor(strong: string): [string, number][] {
  if (!byEntry) {
    byEntry = new Map();
    for (const [st, list] of Object.entries(loadEnglishMap())) for (const [e, d] of list) byEntry.set(e, [...(byEntry.get(e) ?? []), [st, d]]);
    for (const l of byEntry.values()) l.sort((a, b) => b[1] - a[1]);
  }
  return byEntry.get(strong.replace(/^([GH]\d{4})[A-Za-z]$/, "$1")) ?? [];
}

/**
 * The word in the other Testament's language that the BSB renders with the same English ("meek": anav ↔ praus;
 * "assembly": qahal ↔ ekklēsia; "virgin": bethulah ↔ parthenos). A shared English rendering, from the app's own data:
 * not a Septuagint alignment, which the app doesn't have. Strongest shared renderings first.
 */
function candidates(strong: string): Map<string, number> {
  const map = loadEnglishMap();
  const other = strong.startsWith("H") ? "G" : "H";
  const score = new Map<string, number>();
  // The entry's two strongest English renderings, each linking to the other language's entry it is rendered by.
  for (const [st, d] of englishStemsFor(strong).filter(([, d]) => d >= 0.15).slice(0, 2)) {
    for (const [e, d2] of map[st] ?? []) if (e.startsWith(other) && d2 >= 0.15) score.set(e, Math.max(score.get(e) ?? 0, d * d2));
  }
  return score;
}

export function equivalentsAcrossLanguages(strong: string, max = 2): string[] {
  const base = strong.replace(/^([GH]\d{4})[A-Za-z]$/, "$1");
  // Both ways: each must be among the other's candidates, and the link strong enough.
  return [...candidates(base).entries()]
    .filter(([e, sc]) => sc >= 0.04 && candidates(e).has(base))
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([e]) => e);
}

/** Whether two entries share meaning: a gloss word, or an English word the BSB renders both with. */
export function shareMeaning(a: string, b: string): boolean {
  const words = (s: string) => new Set((lexiconEntry(s)?.gloss ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !/^(?:the|and|for|with|one|who|that|this|from|into|have|make|cause)$/.test(w)).map((w) => stem(w)));
  const wa = words(a);
  if ([...words(b)].some((w) => wa.has(w))) return true;
  const sa = new Set(englishStemsFor(a).filter(([, d]) => d >= 0.05).map(([st]) => st));
  return englishStemsFor(b).some(([st, d]) => d >= 0.05 && sa.has(st));
}
