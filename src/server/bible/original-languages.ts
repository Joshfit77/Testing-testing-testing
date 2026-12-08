import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { bookById } from "@/lib/bible/books";
import { type OriginalVerse, type OriginalWord, describeMorphology, wordLanguage } from "@/lib/bible/original-languages";
import { ownEntry } from "@/lib/own-entry";

/**
 * The original-language layer (data/original-languages, built by scripts/build-original-languages.mjs from
 * STEPBible-Data, CC BY 4.0): Hebrew and Aramaic OT, Greek NT, brief lexicons, morphology and a concordance.
 * Server-only and read on demand, one book at a time; English Scripture always comes from the BSB (text.ts).
 */
const DIR = path.join(process.cwd(), "data", "original-languages");
type RawWord = [string, string, string, string, string, string];
interface BookFile {
  id: string;
  lang: "greek" | "hebrew";
  chapters: Record<string, Record<string, { w: RawWord[]; v?: [string, string][]; heb?: string; d?: string }>>;
}
type LexEntry = [string, string, string, string, string];

const books = new Map<string, BookFile>();
/** Books kept in memory at once (least recently used dropped first): about 0.5–3 MB each once parsed. */
const MAX_BOOKS = 12;
const lexicons: Partial<Record<"greek" | "hebrew", Record<string, LexEntry>>> = {};
let morph: { greek: Record<string, string>; hebrew: Record<string, string> } | null = null;
let concordance: Record<string, [number, string[]]> | null = null;
let meta: { attribution: string; licence: string; source: string } | null = null;

const gz = <T>(file: string): T => JSON.parse(gunzipSync(readFileSync(path.join(DIR, file))).toString("utf8")) as T;

function book(id: string): BookFile | null {
  if (!bookById(id)) return null;
  let b = books.get(id);
  if (b) books.delete(id);
  else b = gz<BookFile>(path.join("books", `${id}.json.gz`));
  books.set(id, b);
  while (books.size > MAX_BOOKS) books.delete(books.keys().next().value!);
  return b;
}

export function originalLanguageMeta(): { attribution: string; licence: string; source: string } {
  meta ??= JSON.parse(readFileSync(path.join(DIR, "meta.json"), "utf8")) as { attribution: string; licence: string; source: string };
  return meta;
}

function lexicon(lang: "greek" | "hebrew"): Record<string, LexEntry> {
  return (lexicons[lang] ??= gz<Record<string, LexEntry>>(`lexicon-${lang}.json.gz`));
}

function morphology(): { greek: Record<string, string>; hebrew: Record<string, string> } {
  morph ??= gz<{ greek: Record<string, string>; hebrew: Record<string, string> }>("morphology.json.gz");
  return morph;
}

/** The lexicon entry for an (extended) Strong's number, or null. A disambiguation letter falls back to the number. */
export function lexiconEntry(strong: string): { strong: string; lemma: string; transliteration: string; gloss: string; definition: string; partOfSpeech: string } | null {
  const s = strong.trim();
  if (!/^[GH]\d{1,5}[A-Za-z]?$/.test(s)) return null;
  const lang = s.startsWith("G") ? "greek" : "hebrew";
  const padded = s.replace(/^([GH])(\d{1,4})([A-Za-z]?)$/, (_m, l: string, n: string, x: string) => `${l}${n.padStart(4, "0")}${x}`);
  const lex = lexicon(lang);
  const e = lex[padded] ?? lex[padded.replace(/[A-Za-z]$/, "")];
  if (!e) return null;
  return { strong: padded, lemma: e[0], transliteration: e[1], gloss: e[2], definition: e[3], partOfSpeech: e[4] };
}

/** The original-language words of one verse (English versification), with parsing and lexicon entries, or null. */
export function originalVerse(bookId: string, chapter: number, verse: number): OriginalVerse | null {
  const b = book(bookId);
  const row = b?.chapters[String(chapter)]?.[String(verse)];
  if (!b || !row || !row.w.length) return null;
  const tables = morphology();
  const words: OriginalWord[] = row.w.map(([surface, translit, gloss, strongs, code, lemmaOrMain]) => {
    const language = wordLanguage(b.lang, code);
    const main = b.lang === "greek" ? strongs : lemmaOrMain;
    const entry = lexiconEntry(main);
    return {
      surface,
      transliteration: translit,
      gloss,
      strong: main,
      strongs,
      morphology: code,
      parsing: describeMorphology(language, code, b.lang === "greek" ? tables.greek : tables.hebrew),
      lemma: entry?.lemma ?? (b.lang === "greek" ? lemmaOrMain : ""),
      lexicon: entry ? { gloss: entry.gloss, definition: entry.definition } : null,
      language,
    };
  });
  return {
    bookId,
    chapter,
    verse,
    language: words.some((w) => w.language === "aramaic") ? "aramaic" : b.lang,
    words,
    hebrewReference: row.heb ?? null,
    disputed: row.d ?? null,
    variants: (row.v ?? []).map(([surface, editions]) => ({ surface, editions })),
  };
}

/** How often a lexical entry occurs (verses) and the first verses it occurs in, as "BOOK c:v". */
export function occurrences(strong: string): { total: number; verses: string[] } {
  concordance ??= gz<Record<string, [number, string[]]>>("concordance.json.gz");
  // (ownEntry: whatever is handed in, only a number the concordance holds has occurrences; see own-entry.ts.)
  const e = ownEntry(concordance, strong);
  return e ? { total: e[0], verses: e[1] } : { total: 0, verses: [] };
}

/**
 * Every occurrence of a lexical entry by its base number, whatever disambiguation letters the concordance splits it
 * into ("H2617" covers H2617A and H2617B): verses in canonical order, without duplicates.
 */
export function occurrencesOfBase(strong: string): { total: number; verses: string[] } {
  concordance ??= gz<Record<string, [number, string[]]>>("concordance.json.gz");
  const base = strong.replace(/^([GH])0*(\d+)[A-Za-z]?$/, (_m, l: string, n: string) => `${l}${n.padStart(4, "0")}`);
  const keys = Object.keys(concordance).filter((k) => k === base || (k.length === base.length + 1 && k.startsWith(base) && /[A-Z]$/.test(k)));
  const verses = [...new Set(keys.flatMap((k) => concordance![k]![1]))];
  return { total: keys.reduce((a, k) => a + concordance![k]![0], 0), verses };
}

let aramaic: { strong: string; definition: string }[] | null = null;
/**
 * Aramaic words in the original-language data: Hebrew-lexicon entries tagged Aramaic (Daniel, Ezra) and Greek entries
 * that are Aramaic in the New Testament (tagged Aramaic, or whose definition says so: "Abba"), with their definitions,
 * for questions like "What Aramaic word did Jesus use for father?".
 */
export function aramaicEntries(): { strong: string; definition: string }[] {
  if (aramaic) return aramaic;
  aramaic = [];
  for (const lang of ["greek", "hebrew"] as const) {
    for (const [strong, e] of Object.entries(lexicon(lang))) {
      if (e[4].startsWith("A:") || (lang === "greek" && /\(Aram\b|\bAramaic\b/.test(e[3]))) aramaic.push({ strong, definition: `${e[2]} ${e[3]}`.toLowerCase() });
    }
  }
  return aramaic;
}

let glossNames: Map<string, string[]> | null = null;
/**
 * English names the lexicon gives as a word's sense ("hell: Gehenna", "hell: Tartarus", "hell: Sheol"): the name,
 * lowercased, to its entries. These words are often typed in their English spelling, which no transliteration matches.
 */
export function entriesForGlossName(name: string): string[] {
  if (!glossNames) {
    glossNames = new Map();
    for (const lang of ["greek", "hebrew"] as const) {
      for (const [strong, e] of Object.entries(lexicon(lang))) {
        const m = /^[a-z][a-z ]*: ([A-Z][a-z]+)$/.exec(e[2]);
        if (!m || /[A-Za-z]$/.test(strong.slice(5))) continue;
        const k = m[1]!.toLowerCase();
        glossNames.set(k, [...(glossNames.get(k) ?? []), strong]);
      }
    }
  }
  return glossNames.get(name.toLowerCase()) ?? [];
}

/**
 * Whether an entry is the name of a person or place (Antipas, Siloam), as opposed to a word with a meaning. Titles
 * and terms the lexicon tags as names (LORD, Messiah, Gehenna) and names given as a common word's sense ("hell: Sheol")
 * are words.
 */
export function isPersonOrPlaceName(strong: string): boolean {
  const e = lexiconEntry(strong);
  if (!e || !e.partOfSpeech.startsWith("N:")) return false;
  return !e.partOfSpeech.startsWith("N:N--T") && !/^[a-z][a-z ]*: /.test(e.gloss);
}

let families: { root: Map<string, string>; children: Map<string, string[]>; skeleton: Map<string, string[]>; hebrewOrigin: Map<string, string[]> } | null = null;
const plainGreek = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ").replace(/[^α-ω]/g, "");
const hebrewSkeleton = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0591-\u05C7]/g, "")
    .replace(/[^\u05D0-\u05EA]/g, "")
    .replace(/ך/g, "כ")
    .replace(/ם/g, "מ")
    .replace(/ן/g, "נ")
    .replace(/ף/g, "פ")
    .replace(/ץ/g, "צ");

/**
 * Words of the same family as an entry, from the lexicons themselves: in Greek, the root the lexicon names after the
 * headword ("μετάνοια … (μετανοέω)", "ἱλαστήριος … (ἱλάσκομαι)"), the words derived from this one and those sharing its
 * root, and the Hebrew words the lexicon cites as its origin (hallelujah: הָלַל יָהּ); in Hebrew, entries spelled
 * with exactly the same consonants (a verb and its noun). Hebrew origins first, then most frequent first. Lexical relationships only; whether they bear on a passage's meaning is for the answer to judge.
 */
export function wordFamily(strong: string, max = 3): string[] {
  if (!families) {
    families = { root: new Map(), children: new Map(), skeleton: new Map(), hebrewOrigin: new Map() };
    const byLemma = new Map<string, string>();
    for (const [k, e] of Object.entries(lexicon("greek"))) if (!/[A-Za-z]$/.test(k.slice(5)) && !byLemma.has(plainGreek(e[0]))) byLemma.set(plainGreek(e[0]), k);
    for (const [k, e] of Object.entries(lexicon("greek"))) {
      if (/[A-Za-z]$/.test(k.slice(5))) continue;
      // The root is the first word inside the first brackets, when the brackets begin with it ("(μετανοέω)").
      const m = /^[^(]{0,60}\(([\u0370-\u03FF\u1F00-\u1FFF][^)]{0,59})\)/.exec(e[3]);
      const word = m?.[1]?.split(/[,;\s]+/)[0];
      const root = word ? byLemma.get(plainGreek(word)) : undefined;
      if (!root || root === k) continue;
      families.root.set(k, root);
      families.children.set(root, [...(families.children.get(root) ?? []), k]);
    }
    // Greek words the lexicon says come from Hebrew, citing the Hebrew words ("Heb. הָלַל יָהּ"): those exact entries.
    const hebrewLemma = new Map<string, string>();
    // Names of people and places are left out (הוֹשֵׁעַ is also the name Hoshea); titles such as Yah, "LORD", stay.
    const personOrPlace = (e: LexEntry) => e[4].startsWith("N:") && !e[4].startsWith("N:N--T") && e[2] !== e[2].toUpperCase();
    for (const [k, e] of Object.entries(lexicon("hebrew"))) if (!/[A-Za-z]$/.test(k.slice(5)) && !personOrPlace(e) && !hebrewLemma.has(e[0].normalize("NFC"))) hebrewLemma.set(e[0].normalize("NFC"), k);
    for (const [k, e] of Object.entries(lexicon("greek"))) {
      const m = /\(([^)]*\bHeb\b[^)]*)\)/.exec(e[3].slice(0, 200));
      if (!m) continue;
      for (const t of m[1]!.match(/[\u05D0-\u05EA\u0591-\u05C7]+/g) ?? []) {
        const h = hebrewLemma.get(t.normalize("NFC"));
        if (h) families.hebrewOrigin.set(k, [...(families.hebrewOrigin.get(k) ?? []), h]);
      }
    }
    for (const [k, e] of Object.entries(lexicon("hebrew"))) {
      if (/[A-Za-z]$/.test(k.slice(5)) || e[4].startsWith("N:")) continue;
      const sk = hebrewSkeleton(e[0]);
      if (sk.length < 2) continue;
      families.skeleton.set(sk, [...(families.skeleton.get(sk) ?? []), k]);
    }
  }
  const s = strong.replace(/^([GH])(\d{1,4})([A-Za-z]?)$/, (_m, l: string, n: string) => `${l}${n.padStart(4, "0")}`);
  const out = new Set<string>();
  if (s.startsWith("G")) {
    for (const h of families.hebrewOrigin.get(s) ?? []) out.add(h);
    const root = families.root.get(s);
    if (root) out.add(root);
    for (const c of families.children.get(s) ?? []) out.add(c);
    if (root) for (const c of families.children.get(root) ?? []) out.add(c);
  } else {
    // The same consonants, and the same root without a feminine ending or a noun-forming prefix (צְדָקָה, צֶדֶק; רַחֲמִים, רֶחֶם).
    const e = ownEntry(lexicon("hebrew"), s);
    const sk = e ? hebrewSkeleton(e[0]) : "";
    const stems = new Set([sk, sk.replace(/[הת]$/, ""), sk.replace(/ימ$/, ""), sk.replace(/^[מת]/, "")].filter((x) => x.length >= 3));
    for (const st of stems) for (const k of families.skeleton.get(st) ?? []) out.add(k);
    // Entries whose own consonants reduce to this one's root the same way.
    if (sk.length >= 3) for (const [other, ks] of families.skeleton) if (other.length === sk.length + 1 && /[הת]$/.test(other) && other.slice(0, -1) === sk) for (const k of ks) out.add(k);
  }
  out.delete(s);
  const origin = new Set(families.hebrewOrigin.get(s) ?? []);
  return [...out].sort((a, b) => Number(origin.has(b)) - Number(origin.has(a)) || occurrencesOfBase(b).total - occurrencesOfBase(a).total).slice(0, max);
}

let xrefs: Record<string, string[]> | null = null;
/** OpenBible.info cross references for one verse (most relevant first), each already checked against the BSB. */
export function crossReferences(bookId: string, chapter: number, verse: number): string[] {
  xrefs ??= JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data", "cross-references", "cross-references.json.gz"))).toString("utf8")) as Record<string, string[]>;
  return xrefs[`${bookId} ${chapter}:${verse}`] ?? [];
}
