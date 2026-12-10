#!/usr/bin/env node
/**
 * Builds data/original-languages/terms.json.gz: how members might type an original-language word, mapped to its
 * verified lexical entry, for Biblical AI retrieval ("What does tetelestai mean?", "Is hesed love?").
 *
 * Input: the original-language layer already in the repository (data/original-languages, STEPBible-Data, CC BY 4.0).
 * Nothing is fetched. Output keys:
 *   forms:  transliteration (folded, see `fold`) → [[strong, occurrences], ...] most frequent first, at most 3. From
 *           every word form in the text (surface transliterations) and every lexicon headword's transliteration.
 *   gloss:  English gloss word → [[strong, occurrences], ...] most frequent first, at most 6, from the lexicons'
 *           short glosses ("repentance", "to love"), so "the Greek word for repentance" finds the entries.
 *
 *   node scripts/build-original-language-terms.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

const DIR = path.join(process.cwd(), "data", "original-languages");
const gz = (f) => JSON.parse(gunzipSync(readFileSync(path.join(DIR, f))).toString("utf8"));

/** Lower case, no diacritics or separators, and spelling variants folded (ch/kh → h, ph → f, k/q → c, doubles). */
export function fold(s) {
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

const pad = (s) => s.replace(/^([GH])(\d{1,4})([A-Za-z]?)$/, (_m, l, n, x) => `${l}${n.padStart(4, "0")}${x}`);
const base = (s) => pad(s).replace(/[A-Za-z]$/, "");

const counts = new Map(); // strong → occurrences
const forms = new Map(); // key → Map(strong → n)
const add = (key, strong, n = 1) => {
  if (key.length < 3) return;
  let m = forms.get(key);
  if (!m) forms.set(key, (m = new Map()));
  m.set(strong, (m.get(strong) ?? 0) + n);
};

for (const file of readdirSync(path.join(DIR, "books"))) {
  const book = gz(path.join("books", file));
  for (const verses of Object.values(book.chapters)) {
    for (const row of Object.values(verses)) {
      for (const [, translit, , strongs, , lemmaOrMain] of row.w) {
        let main;
        let form = translit;
        if (book.lang === "greek") {
          main = base(strongs);
        } else {
          // Hebrew: prefixes and suffixes are separate segments; the main word's segment is marked {H...}.
          const segs = strongs.split("/");
          const i = segs.findIndex((s) => s.includes("{"));
          const parts = translit.split("/");
          main = base(lemmaOrMain);
          if (i >= 0 && parts[i]) form = parts[i];
          // The whole word with its prefixes too ("ke./neg.Do" → "kenegdo", "be./re.Shit" → "bereshit").
          if (parts.length > 1) add(fold(parts.join("")), main);
        }
        if (!/^[GH]\d{4}$/.test(main)) continue;
        counts.set(main, (counts.get(main) ?? 0) + 1);
        add(fold(form), main);
        // Words joined in the transliteration ("maran atha") also count joined.
        if (/\s/.test(translit)) add(fold(translit.replace(/\s+/g, "")), main);
      }
    }
  }
}

const gloss = new Map();
for (const lang of ["greek", "hebrew"]) {
  const lex = gz(`lexicon-${lang}.json.gz`);
  for (const [strong, [, translit, g]] of Object.entries(lex)) {
    const s = base(strong);
    const n = counts.get(s) ?? 0;
    if (!n) continue;
    if (translit) {
      add(fold(translit), s, n);
      for (const part of translit.split(/[\s,]+/)) add(fold(part), s, n);
    }
    for (const w of String(g ?? "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/)) {
      if (w.length < 4 || ["with", "from", "that", "this", "which", "into", "upon", "being", "make", "have", "thing"].includes(w)) continue;
      let m = gloss.get(w);
      if (!m) gloss.set(w, (m = new Map()));
      m.set(s, Math.max(m.get(s) ?? 0, n));
    }
  }
}

const top = (m, k) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
const out = {
  source: "Built from data/original-languages (STEPBible-Data, CC BY 4.0) by scripts/build-original-language-terms.mjs",
  forms: Object.fromEntries([...forms.entries()].map(([k, m]) => [k, top(m, 3)])),
  gloss: Object.fromEntries([...gloss.entries()].map(([k, m]) => [k, top(m, 6)])),
};
writeFileSync(path.join(DIR, "terms.json.gz"), gzipSync(JSON.stringify(out), { level: 9 }));
console.log(`forms ${Object.keys(out.forms).length}, gloss words ${Object.keys(out.gloss).length}`);
