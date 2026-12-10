/**
 * Looks things up in the app's Bible data, for people and agents writing evaluation questions: the Berean Standard
 * Bible text and the Hebrew, Aramaic and Greek word data. It reads the data only; it uses none of the assistant's
 * routing, retrieval or instructions, so a question written with it is not shaped by how the assistant works.
 *
 *   npx tsx --conditions=react-server scripts/eval/bible-lookup.ts text "Romans 3:21-26"     the passage, verse by verse
 *   npx tsx --conditions=react-server scripts/eval/bible-lookup.ts words "John 3:16"         each word with its Strong's number
 *   npx tsx --conditions=react-server scripts/eval/bible-lookup.ts strong H2617              the dictionary entry and how often it occurs
 *   npx tsx --conditions=react-server scripts/eval/bible-lookup.ts search "steadfast love"   verses containing all the words (put a phrase in "quotes")
 */
import { strongsIn } from "@/lib/bible/original-languages";
import { parseReference } from "@/lib/bible/reference";
import { lexiconEntry, occurrencesOfBase, originalVerse } from "@/server/bible/original-languages";
import { bookOf, getPassage, searchBible } from "@/server/bible/text";

const [command, ...rest] = process.argv.slice(2);
const arg = rest.join(" ").trim();

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function passage(reference: string) {
  const ref = parseReference(reference);
  if (!ref) fail(`"${reference}" is not a Bible reference this data recognises.`);
  const verses = getPassage(ref);
  if (!verses.length) fail(`"${reference}" matches no verse in the Berean Standard Bible.`);
  return verses;
}

if (command === "text") {
  for (const v of passage(arg)) console.log(`${bookOf(v.bookId)?.name ?? v.bookId} ${v.chapter}:${v.verse}  ${v.text}`);
} else if (command === "words") {
  const verses = passage(arg);
  if (verses.length > 12) fail("At most 12 verses at a time.");
  for (const v of verses) {
    console.log(`\n${bookOf(v.bookId)?.name ?? v.bookId} ${v.chapter}:${v.verse}  ${v.text}`);
    const ov = originalVerse(v.bookId, v.chapter, v.verse);
    if (!ov) {
      console.log("  (no original-language data for this verse)");
      continue;
    }
    for (const w of ov.words) {
      const numbers = [...new Set([...strongsIn(w.strong), ...strongsIn(w.strongs)])].join(" ");
      console.log(`  ${numbers.padEnd(14)} ${w.surface}  [${w.gloss}]  ${w.parsing}`);
    }
  }
} else if (command === "strong") {
  const e = lexiconEntry(arg);
  if (!e) fail(`"${arg}" is not in the dictionary. Use a Strong's number such as H2617 or G0026.`);
  const o = occurrencesOfBase(e.strong);
  console.log(`${e.strong}  ${e.lemma}  (${e.transliteration})  ${e.partOfSpeech}`);
  console.log(`Gloss: ${e.gloss}`);
  console.log(`Definition: ${e.definition}`);
  console.log(`Occurs ${o.total} times in this data. First verses: ${o.verses.slice(0, 12).join(", ")}`);
} else if (command === "search") {
  const r = searchBible(arg, { limit: 25 });
  console.log(`${r.total} verses`);
  for (const h of r.hits) console.log(`${h.reference}  ${h.text}`);
} else {
  fail('Usage: bible-lookup.ts text|words|strong|search "<reference, Strong\'s number or words>"');
}
