/**
 * Freezes the datasets written by independent agents (no access to the repository, the curated index, earlier
 * evaluation questions or the retrieval code) into tests/biblical-ai-eval/. Mechanical checks only, with rules fixed
 * before the data was seen:
 *   - a passage that doesn't parse or isn't in the BSB is dropped from its case (counted);
 *   - a case left with no passage is excluded (counted, listed by id);
 *   - a range starting or ending on a verse number the BSB leaves without text is trimmed to the nearest verse with text;
 *   - a Strong's number not in the lexicon is dropped (counted);
 *   - "must" areas outside the six known areas are dropped.
 * The blind set is checked and stored the same way, and only counts are printed: its questions are never shown.
 *
 *   npx tsx --conditions=react-server scripts/eval/freeze-independent.ts <in.json>... --out <file.json> [--blind]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { getPassage, versesWithoutText } from "@/server/bible/text";
import { lexiconEntry } from "@/server/bible/original-languages";

const AREAS = new Set(["scripture", "doctrine", "apologetics", "languages", "history", "personal"]);
const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const out = args[outIdx + 1]!;
const blind = args.includes("--blind");
const inputs = args.filter((a, i) => !a.startsWith("--") && i !== outIdx + 1);

interface Raw {
  id: string;
  area?: string;
  depth?: string;
  question: string;
  previous?: string[];
  passages: string[];
  strongs?: string[];
  must?: string[];
}

function trim(ref: ScriptureRef): ScriptureRef {
  const r = { ...ref };
  const emptyStart = new Set(versesWithoutText(r.bookId, r.chapter));
  while (r.verseStart !== undefined && emptyStart.has(r.verseStart) && (r.verseEnd === undefined || r.verseStart < r.verseEnd)) r.verseStart++;
  const emptyEnd = new Set(versesWithoutText(r.bookId, r.chapterEnd ?? r.chapter));
  while (r.verseEnd !== undefined && emptyEnd.has(r.verseEnd) && r.verseEnd > (r.verseStart ?? 1)) r.verseEnd--;
  return r;
}

const stats = { cases: 0, kept: 0, excluded: [] as string[], passagesIn: 0, passagesDropped: 0, passagesTrimmed: 0, strongsIn: 0, strongsDropped: 0 };
const kept: Raw[] = [];
for (const file of inputs) {
  const data = JSON.parse(readFileSync(file, "utf8")) as Raw[];
  for (const c of data) {
    stats.cases++;
    const passages: string[] = [];
    for (const p of c.passages ?? []) {
      stats.passagesIn++;
      const r = parseReference(String(p).replace(/^Psalms\b/, "Psalm").replace(/^Song of Solomon\b/, "Song of Songs"));
      if (!r || !getPassage(r).length) {
        stats.passagesDropped++;
        continue;
      }
      const t = trim(r);
      if (formatReference(t) !== formatReference(r)) stats.passagesTrimmed++;
      passages.push(formatReference(t));
    }
    const strongs: string[] = [];
    for (const s of c.strongs ?? []) {
      stats.strongsIn++;
      const e = lexiconEntry(String(s).trim());
      if (!e) stats.strongsDropped++;
      else strongs.push(e.strong.replace(/[A-Za-z]$/, ""));
    }
    if (!passages.length || typeof c.question !== "string" || !c.question.trim()) {
      stats.excluded.push(c.id);
      continue;
    }
    kept.push({
      id: c.id,
      area: c.area ?? "",
      depth: ["quick", "standard", "deep"].includes(c.depth ?? "") ? c.depth : "standard",
      question: c.question,
      ...(c.previous?.length ? { previous: c.previous } : {}),
      passages,
      ...(strongs.length ? { strongs } : {}),
      must: (c.must ?? []).filter((m) => AREAS.has(m)),
    });
  }
}
stats.kept = kept.length;
writeFileSync(out, `${JSON.stringify(kept, null, 1)}\n`);
console.log(`${blind ? "BLIND set (questions not shown): " : ""}${stats.cases} cases in, ${stats.kept} kept, ${stats.excluded.length} excluded${stats.excluded.length ? ` (${stats.excluded.join(", ")})` : ""}`);
console.log(`passages: ${stats.passagesIn} in, ${stats.passagesDropped} dropped (not in the BSB), ${stats.passagesTrimmed} trimmed (verse without text at an end)`);
console.log(`Strong's numbers: ${stats.strongsIn} in, ${stats.strongsDropped} dropped (not in the lexicon)`);
