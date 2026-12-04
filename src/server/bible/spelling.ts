import "server-only";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { findBook } from "@/lib/bible/books";
import { normalizeText } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { lexiconEntry } from "./original-languages";
import { exactEntriesForWord } from "./original-terms";
import { verseIndex } from "./verse-index";

/**
 * Spelling correction for retrieval and routing (never shown to the member, never sent to the model in place of their
 * words): "is the trinty in the bible" → "trinity", "devorce" → "divorce". The vocabulary is the app's own: every word of
 * the BSB, the curated topics' names and aliases, the routing training questions, and a short list of the vocabulary of
 * Bible study (grammar, theology, denominations) that none of those contain. A word is corrected only when it
 * is in none of them, is at least five letters, is not a known original-language word (proper names aside), and has one
 * clear closest word (one edit for five letters, two from six; a swap of adjacent letters is one edit; the more frequent
 * word wins a tie).
 */

/**
 * Words members use about studying the Bible that neither the BSB nor the topics contain, so they are never
 * "corrected" into a Bible word (Phase 5: "grammar" had become "gammad", from Ezekiel 27:11).
 */
const STUDY_VOCABULARY = [
  "grammar grammatical syntax tense tenses aorist perfect imperfect pluperfect participle participles imperative imperatives",
  "subjunctive optative infinitive infinitives indicative genitive genitives accusative nominative dative vocative middle passive",
  "lexicon lexicons lexical lemma lemmas interlinear septuagint transliteration transliterations transliterate transliterated",
  "translation translations translator translators manuscript manuscripts textual variant variants etymology etymologies",
  "pentecostal pentecostals charismatic charismatics evangelical evangelicals denomination denominations denominational",
  "theology theological theologian theologians doctrinal hermeneutics hermeneutic exegesis exegetical eisegesis apologetics",
  "eschatology soteriology christology pneumatology ecclesiology trinitarian complementarian egalitarian cessationist continuationist",
].join(" ");

let vocab: Map<string, number> | null = null;
let byFirst: Map<string, string[]> | null = null;

function load(): Map<string, number> {
  if (vocab) return vocab;
  vocab = new Map();
  const add = (text: string, n = 1) => {
    for (const w of normalizeText(text).split(" ")) if (w.length >= 2 && /^[a-z']+$/.test(w)) vocab!.set(w, (vocab!.get(w) ?? 0) + n);
  };
  for (const t of verseIndex().norm) add(t);
  for (const t of TOPICS) add([t.title, ...t.aliases].join(" "), 5);
  add(STUDY_VOCABULARY, 5);
  const dir = path.join(process.cwd(), "data", "routing");
  for (const f of readdirSync(dir).filter((x) => /^training.*\.json$/.test(x))) for (const row of JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { q: string }[]) add(row.q, 2);
  byFirst = new Map();
  for (const w of vocab.keys()) {
    if (w.length < 4) continue;
    const k = w[0]!;
    let l = byFirst.get(k);
    if (!l) byFirst.set(k, (l = []));
    l.push(w);
  }
  return vocab;
}

/** Edit distance where swapping two adjacent letters ("Pharoah") counts as one edit (Damerau–Levenshtein, restricted). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      cur[j] = d;
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length]!;
}

/** The closest known word to an unknown one, or null when there is no single clear candidate. */
export function correctWord(word: string): string | null {
  const v = load();
  const w = word.toLowerCase();
  if (w.length < 5 || v.has(w) || !/^[a-z]+$/.test(w)) return null;
  // Book names and their abbreviations ("Thess", "Philem") are never "corrected".
  if (findBook(w)) return null;
  // A typed original-language word stays as typed, unless it is only a proper name (then the BSB's spelling is wanted).
  if (exactEntriesForWord(w).some((e) => !(lexiconEntry(e.strong)?.partOfSpeech ?? "N:").startsWith("N:"))) return null;
  const max = w.length >= 6 ? 2 : 1;
  let best: { word: string; d: number; n: number } | null = null;
  let tie = false;
  for (const c of byFirst!.get(w[0]!) ?? []) {
    if (Math.abs(c.length - w.length) > max) continue;
    const d = distance(w, c, max);
    if (d > max) continue;
    const n = v.get(c)!;
    if (!best || d < best.d || (d === best.d && n > best.n)) {
      tie = Boolean(best && d === best.d && n === best.n);
      best = { word: c, d, n };
    }
  }
  return best && !tie ? best.word : null;
}

/** The text with unknown words replaced by their clear corrections (for retrieval and routing only). */
export function correctSpelling(text: string): string {
  return text.replace(/[A-Za-z]{5,}/g, (m, offset: number) => {
    // A word next to a number is part of a reference ("1 Thess 4:13", "Habak 2:4"): left as typed.
    if (/\d\s*$/.test(text.slice(Math.max(0, offset - 3), offset)) || /^\.?\s*\d/.test(text.slice(offset + m.length, offset + m.length + 3))) return m;
    const c = correctWord(m);
    return c ? (m[0] === m[0]!.toUpperCase() ? c[0]!.toUpperCase() + c.slice(1) : c) : m;
  });
}
