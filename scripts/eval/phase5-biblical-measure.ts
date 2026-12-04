/**
 * Phase 5: what Biblical AI does with a question before any model is called, measured on a Phase 5 question set.
 * No model, no cost. It runs the app's own routing and Scripture retrieval and reports:
 *
 * - routing: questions for which every knowledge area needed was chosen (the target), and separately how often an
 *   area that was not needed was chosen too;
 * - retrieval recall: key passages that are among the passages given to the model;
 * - retrieval precision, reported separately: how many passages and verses are given for a question, and what share
 *   of the passages given is a key passage (a lower bound, because a set lists the key passages, not every relevant
 *   one). Whether the passages given are used by the answer needs live answers and is measured there;
 * - original languages: the words a question is about that are among the verified words given.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-biblical-measure.ts --set development --label baseline [--detail]
 *   npx tsx --conditions=react-server scripts/eval/phase5-biblical-measure.ts --set held-out --label baseline
 *
 * A sealed set (held-out, validation) is reported in totals only: no question, id or missed passage is printed, and its
 * item-by-item results are written compressed for the final report. The validation set runs only with
 * --final-validation, once, at the end of Phase 5.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { parseReference } from "@/lib/bible/reference";
import type { CategoryId } from "@/lib/biblical-ai/config";
import { BIBLICAL_AI_SYSTEM } from "@/lib/biblical-ai/prompt";
import { getPassage } from "@/server/bible/text";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import type { Phase5Item } from "../../tests/biblical-ai-eval/phase5-2026-12/spec";
import { readSet } from "./check-question-set";
import { type Manifest, sha256 } from "./freeze-sets";

const DIR = "tests/biblical-ai-eval/phase5-2026-12";
const OUT = "docs/phase-5/results";

const normStrong = (s: string) => s.replace(/^([GH])0*(\d+)[A-Za-z]?$/, "$1$2");
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const share = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);

export interface ItemResult {
  id: string;
  area: string;
  needed: CategoryId[];
  chosen: CategoryId[];
  routed: boolean;
  keys: number;
  found: number;
  missing: string[];
  given: number;
  givenKey: number;
  verses: number;
  words: number;
  wordsNeeded: number;
  wordsFound: number;
  ms: number;
}

export interface Totals {
  questions: number;
  routing: { allNeededChosen: number; of: number; pct: number | null; exactlyTheNeeded: number; questionsWithAnExtraArea: number; areasChosen: number; areasNeeded: number; areasChosenThatWereNeeded: number };
  recall: { found: number; of: number; pct: number | null; questionsWithKeys: number; everyKey: number; atLeastOne: number };
  precision: { passagesGivenMean: number; versesGivenMean: number; versesGivenMedian: number; givenThatAreKey: number; given: number; pct: number | null };
  languages: { found: number; of: number; pct: number | null; questions: number; questionsGivenWords: number };
  msMedian: number;
}

const verseCache = new Map<string, Set<string>>();
export function versesOf(reference: string): Set<string> {
  let s = verseCache.get(reference);
  if (!s) {
    const r = parseReference(reference);
    s = new Set(r ? getPassage(r).map((v) => `${v.bookId} ${v.chapter}:${v.verse}`) : []);
    verseCache.set(reference, s);
  }
  return s;
}
/** Two references share at least one verse (a key passage counts as given when any passage given overlaps it). */
export const overlaps = (a: string, b: string) => {
  const A = versesOf(a);
  for (const k of versesOf(b)) if (A.has(k)) return true;
  return false;
};

/** What the measurement needs from the app. Replaceable so the fault test can plant a broken router or retriever. */
export interface Pipeline {
  route(question: string, previous: string[]): CategoryId[];
  retrieve(question: string, opts: { depth: Phase5Item["depth"]; areas: CategoryId[]; previous: string[] }): { references: string[]; words: { strong: string }[] };
}

/** The app as members get it, without the passage planner (it needs a model). */
export const APP: Pipeline = {
  route: (question, previous) => routeWithData(question, { previous }).areas,
  retrieve: (question, opts) => retrieveScripture(question, { ...opts, useTopics: true }),
};

/** One question through routing and retrieval. */
export function measureItem(item: Phase5Item, app: Pipeline = APP): ItemResult {
  const t0 = performance.now();
  const previous = item.previous ?? [];
  const areas = app.route(item.question, previous);
  const r = app.retrieve(item.question, { depth: item.depth, areas, previous });
  const ms = performance.now() - t0;
  const given = r.references;
  const missing = item.passages.filter((p) => !given.some((g) => overlaps(g, p)));
  const strongsGiven = new Set(r.words.map((w) => normStrong(w.strong)));
  const strongs = item.strongs ?? [];
  return {
    id: item.id,
    area: item.area,
    needed: item.must,
    chosen: areas,
    routed: item.must.every((m) => areas.includes(m)),
    keys: item.passages.length,
    found: item.passages.length - missing.length,
    missing,
    given: given.length,
    givenKey: given.filter((g) => item.passages.some((p) => overlaps(g, p))).length,
    verses: given.reduce((a, g) => a + versesOf(g).size, 0),
    words: r.words.length,
    wordsNeeded: strongs.length,
    wordsFound: strongs.filter((s) => strongsGiven.has(normStrong(s))).length,
    ms,
  };
}

export function totalsOf(results: ItemResult[]): Totals {
  const sum = (f: (r: ItemResult) => number) => results.reduce((a, r) => a + f(r), 0);
  const keyed = results.filter((r) => r.keys > 0);
  const lang = results.filter((r) => r.needed.includes("languages"));
  const found = sum((r) => r.found);
  const keys = sum((r) => r.keys);
  const given = keyed.reduce((a, r) => a + r.given, 0);
  const givenKey = keyed.reduce((a, r) => a + r.givenKey, 0);
  const routed = results.filter((r) => r.routed).length;
  return {
    questions: results.length,
    routing: {
      allNeededChosen: routed,
      of: results.length,
      pct: share(routed, results.length),
      exactlyTheNeeded: results.filter((r) => r.routed && r.chosen.length === r.needed.length).length,
      questionsWithAnExtraArea: results.filter((r) => r.chosen.some((c) => !r.needed.includes(c))).length,
      areasChosen: sum((r) => r.chosen.length),
      areasNeeded: sum((r) => r.needed.length),
      areasChosenThatWereNeeded: sum((r) => r.chosen.filter((c) => r.needed.includes(c)).length),
    },
    recall: { found, of: keys, pct: share(found, keys), questionsWithKeys: keyed.length, everyKey: keyed.filter((r) => r.found === r.keys).length, atLeastOne: keyed.filter((r) => r.found > 0).length },
    precision: {
      passagesGivenMean: Math.round((10 * sum((r) => r.given)) / Math.max(1, results.length)) / 10,
      versesGivenMean: Math.round((10 * sum((r) => r.verses)) / Math.max(1, results.length)) / 10,
      versesGivenMedian: median(results.map((r) => r.verses)),
      givenThatAreKey: givenKey,
      given,
      pct: share(givenKey, given),
    },
    languages: { found: sum((r) => r.wordsFound), of: sum((r) => r.wordsNeeded), pct: share(sum((r) => r.wordsFound), sum((r) => r.wordsNeeded)), questions: lang.length, questionsGivenWords: lang.filter((r) => r.words > 0).length },
    msMedian: Math.round(median(results.map((r) => r.ms))),
  };
}

function gitState(): { commit: string; uncommittedChanges: boolean } {
  const run = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  return { commit: run("git rev-parse HEAD"), uncommittedChanges: run("git status --porcelain -- src data").length > 0 };
}

function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const setName = value("--set");
  const label = value("--label") ?? "run";
  const manifest = JSON.parse(readFileSync(path.join(DIR, "MANIFEST.json"), "utf8")) as Manifest;
  const set = manifest.sets.find((s) => s.name === setName);
  if (!set) {
    console.error(`usage: phase5-biblical-measure.ts --set ${manifest.sets.map((s) => s.name).join("|")} --label <name> [--detail]`);
    process.exit(2);
  }
  if (set.role === "validation" && !args.includes("--final-validation")) {
    console.error("The validation set is sealed. It runs once, at the final independent validation, with --final-validation.");
    process.exit(2);
  }
  const items = readSet(path.join(DIR, set.file)) as Phase5Item[];
  const results = items.map((item) => measureItem(item));
  const totals = totalsOf(results);
  const byArea: Record<string, { questions: number; routed: number; keys: number; found: number }> = {};
  for (const r of results) {
    const a = (byArea[r.area] ??= { questions: 0, routed: 0, keys: 0, found: 0 });
    a.questions++;
    if (r.routed) a.routed++;
    a.keys += r.keys;
    a.found += r.found;
  }
  const git = gitState();
  const record = {
    kind: "Biblical AI before the model: routing and retrieval (no model, no cost)",
    label,
    set: { name: set.name, role: set.role, version: manifest.version, frozen: manifest.frozen, sha256: set.sha256, items: set.items },
    run: {
      at: new Date().toISOString(),
      ...git,
      model: "none",
      instructionsVersion: sha256(BIBLICAL_AI_SYSTEM).slice(0, 12),
      retrieval: { passagePlanner: "off (it needs a model)", topicIndex: true },
    },
    totals,
    byArea,
  };
  mkdirSync(OUT, { recursive: true });
  const base = path.join(OUT, `biblical-${set.name}-${label}-${git.commit.slice(0, 8)}`);
  if (set.sealed) {
    writeFileSync(`${base}.json`, `${JSON.stringify(record, null, 2)}\n`);
    writeFileSync(`${base}.items.sealed.json.gz`, gzipSync(JSON.stringify(results), { level: 9 }));
  } else {
    writeFileSync(`${base}.json`, `${JSON.stringify({ ...record, items: results }, null, 2)}\n`);
  }

  const t = totals;
  console.log(`Set: ${set.name} (${set.role}; ${t.questions} questions; frozen ${manifest.frozen}); label "${label}"; commit ${git.commit.slice(0, 8)}${git.uncommittedChanges ? " with uncommitted changes" : ""}`);
  console.log(`Routing, every needed area chosen: ${t.routing.allNeededChosen}/${t.routing.of} (${t.routing.pct}%). Exactly the needed areas: ${t.routing.exactlyTheNeeded}. Questions given an area they did not need: ${t.routing.questionsWithAnExtraArea}.`);
  console.log(`Routing by area: ${t.routing.areasChosenThatWereNeeded} of ${t.routing.areasChosen} areas chosen were needed (${share(t.routing.areasChosenThatWereNeeded, t.routing.areasChosen)}%); ${t.routing.areasChosenThatWereNeeded} of ${t.routing.areasNeeded} areas needed were chosen (${share(t.routing.areasChosenThatWereNeeded, t.routing.areasNeeded)}%).`);
  console.log(`Retrieval recall: ${t.recall.found}/${t.recall.of} key passages given (${t.recall.pct}%). Questions with every key passage: ${t.recall.everyKey}/${t.recall.questionsWithKeys}; with at least one: ${t.recall.atLeastOne}/${t.recall.questionsWithKeys}.`);
  console.log(`Retrieval precision: ${t.precision.passagesGivenMean} passages and ${t.precision.versesGivenMean} verses given per question (median ${t.precision.versesGivenMedian} verses); ${t.precision.givenThatAreKey}/${t.precision.given} passages given are key passages (${t.precision.pct}%, a lower bound).`);
  console.log(`Original languages: ${t.languages.found}/${t.languages.of} words asked about are among the words given (${t.languages.pct}%); ${t.languages.questionsGivenWords}/${t.languages.questions} language questions were given any words.`);
  console.log(`Time per question: ${t.msMedian} ms (median).`);
  console.log("By area (routed; key passages given):");
  for (const [area, a] of Object.entries(byArea)) console.log(`  ${area}: ${a.routed}/${a.questions}; ${a.found}/${a.keys}`);
  if (args.includes("--detail")) {
    if (set.sealed) console.log("\n--detail is ignored for a sealed set.");
    else {
      console.log("\nQuestions not fully handled:");
      for (const r of results.filter((x) => !x.routed || x.found < x.keys || x.wordsFound < x.wordsNeeded))
        console.log(`  ${r.id} [${r.area}]${r.routed ? "" : ` routing: needed ${r.needed.join("+")}, chose ${r.chosen.join("+") || "none"};`}${r.missing.length ? ` missing ${r.missing.join("; ")};` : ""}${r.wordsFound < r.wordsNeeded ? ` ${r.wordsNeeded - r.wordsFound} word(s) not given` : ""}`);
    }
  }
  console.log(`\nWritten: ${base}.json${set.sealed ? ` and ${base}.items.sealed.json.gz` : ""}`);
}

if (process.argv[1]?.endsWith("phase5-biblical-measure.ts")) main();
