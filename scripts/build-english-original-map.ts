/**
 * Builds data/original-languages/english-map.json.gz: for each English word stem of the BSB, the Hebrew, Aramaic and
 * Greek lexical entries that occur in the same verses most consistently ("grace" in the Old Testament → chen H2580,
 * "repent" → metanoeō G3340). Computed from the app's own verified data only: the BSB text (verse index) and the
 * STEPBible-tagged original text of the same verses (English versification). No model, no download.
 *
 * Score: Dice coefficient over verses, 2·both / (verses with the English stem + verses with the entry), kept when the
 * two occur together in at least 3 verses. Function words are left out (prefixes and particles H9xxx, the Greek
 * article G3588), as are entries in more than 4,000 verses. Up to 4 entries per stem and language.
 *
 *   npx tsx --conditions=react-server scripts/build-english-original-map.ts
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { originalVerse } from "@/server/bible/original-languages";
import { refOf, verseIndex } from "@/server/bible/verse-index";

const base = (s: string) => s.replace(/^([GH]\d{4})[A-Za-z]$/, "$1");
const ix = verseIndex();
const stemVerses = new Map<string, number>();
const entryVerses = new Map<string, number>();
const pair = new Map<string, Map<string, number>>();

for (let n = 0; n < ix.size; n++) {
  const r = refOf(n);
  const ov = originalVerse(r.bookId, r.chapter, r.verseStart!);
  if (!ov) continue;
  const entries = new Set<string>();
  for (const w of ov.words) {
    const s = base(w.strong);
    if (!/^[GH]\d{4}$/.test(s) || /^H9\d{3}$/.test(s) || s === "G3588") continue;
    entries.add(s);
  }
  const stems = new Set<string>();
  for (const w of ix.norm[n]!.trim().split(" ")) if (w.length >= 3 && !STOP_WORDS.has(w)) stems.add(stem(w));
  for (const e of entries) entryVerses.set(e, (entryVerses.get(e) ?? 0) + 1);
  for (const st of stems) {
    stemVerses.set(st, (stemVerses.get(st) ?? 0) + 1);
    let m = pair.get(st);
    if (!m) pair.set(st, (m = new Map()));
    for (const e of entries) m.set(e, (m.get(e) ?? 0) + 1);
  }
}

const out: Record<string, [string, number][]> = {};
for (const [st, m] of pair) {
  const cw = stemVerses.get(st)!;
  if (cw < 2 || cw > 3000) continue;
  const scored: [string, number][] = [];
  for (const [e, both] of m) {
    const ce = entryVerses.get(e)!;
    if (both < 3 || ce > 4000) continue;
    scored.push([e, Number(((2 * both) / (cw + ce)).toFixed(3))]);
  }
  const keep: [string, number][] = [];
  for (const lang of ["H", "G"]) keep.push(...scored.filter(([e, d]) => e.startsWith(lang) && d >= 0.05).sort((a, b) => b[1] - a[1]).slice(0, 4));
  if (keep.length) out[st] = keep;
}
const file = path.join(process.cwd(), "data", "original-languages", "english-map.json.gz");
writeFileSync(file, gzipSync(JSON.stringify(out)));
console.log(`${Object.keys(out).length} English stems mapped; wrote ${file}`);
