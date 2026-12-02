#!/usr/bin/env node
/**
 * Rebuilds src/data/bsb-passages.json from the Bible bundled with the app (public/bible/bsb), for every
 * reference in scripts/bsb-references.json.
 *
 *   node scripts/extract-bsb-from-bundle.mjs            write the file
 *   node scripts/extract-bsb-from-bundle.mjs --check    exit 1 if the file is out of step, write nothing
 *
 * The bundle and the passages file were both made from the same official bsb.txt, and each records that file's
 * SHA-256. This script refuses to run unless the two fingerprints match, so a passage it adds is the wording of
 * the same published file that scripts/extract-bsb.mjs reads. It exists so a reference can be added or changed
 * without downloading bsb.txt again. A passage already in the file must come out word for word the same, or the
 * script stops: that is the proof the two routes agree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const outPath = path.join(root, "src/data/bsb-passages.json");
const refs = JSON.parse(readFileSync(path.join(root, "scripts/bsb-references.json"), "utf8"));
const meta = JSON.parse(readFileSync(path.join(root, "public/bible/bsb/meta.json"), "utf8"));
const current = JSON.parse(readFileSync(outPath, "utf8"));

if (meta.fileSha256 !== current.fileSha256) {
  throw new Error(`The bundled Bible (${meta.fileSha256}) and the passages file (${current.fileSha256}) come from different BSB files.`);
}

const books = new Map();
function book(name) {
  // The app writes "Psalm 23:1"; the Bible's book is "Psalms".
  const entry = meta.books.find((b) => b.name === name || (name === "Psalm" && b.name === "Psalms"));
  if (!entry) return null;
  if (!books.has(entry.id)) books.set(entry.id, JSON.parse(readFileSync(path.join(root, "public/bible/bsb/books", `${entry.id}.json`), "utf8")));
  return books.get(entry.id);
}

const passages = {};
const problems = [];
for (const ref of refs) {
  const m = ref.match(/^((?:[1-3] )?[A-Za-z ]+?) (\d+):(\d+)(?:[–-](\d+))?$/);
  const data = m ? book(m[1]) : null;
  if (!m || !data) {
    problems.push(`${ref}: not understood`);
    continue;
  }
  const chapter = data.chapters[Number(m[2]) - 1] ?? [];
  const parts = [];
  for (let v = Number(m[3]); v <= Number(m[4] ?? m[3]); v++) {
    const verse = chapter.find(([n]) => n === v);
    if (!verse || !verse[1]) problems.push(`${ref}: verse ${v} has no text`);
    else parts.push(verse[1]);
  }
  passages[ref] = parts.join(" ");
  if (current.passages[ref] !== undefined && current.passages[ref] !== passages[ref]) problems.push(`${ref}: differs from the passage already in the file`);
}
if (problems.length) throw new Error(`Cannot build the passages file:\n  ${problems.join("\n  ")}`);

const next = JSON.stringify({ ...current, passages }, null, 2) + "\n";
const same = next === readFileSync(outPath, "utf8");
if (check) {
  if (!same) {
    console.error("src/data/bsb-passages.json is out of step with scripts/bsb-references.json. Run: node scripts/extract-bsb-from-bundle.mjs");
    process.exit(1);
  }
  console.log(`${refs.length} passages are in step with the bundled Bible.`);
} else {
  if (!same) writeFileSync(outPath, next);
  const added = refs.filter((r) => current.passages[r] === undefined);
  const removed = Object.keys(current.passages).filter((r) => !refs.includes(r));
  console.log(`${refs.length} passages. Added: ${added.join(", ") || "none"}. Removed: ${removed.join(", ") || "none"}.`);
}
