/**
 * Retrieval and routing measurement, with no model and no cost. Runs the app's own retrieval (retrieveScripture) and
 * routing (routeQuestion) on a question set and reports:
 *
 * - passage recall: expected passages that overlap (share a verse with) a passage given to the model;
 * - questions with every / at least one expected passage retrieved;
 * - ranking: mean reciprocal rank of the first expected passage in the order passages are given;
 * - precision@5: of the first five passages given, how many overlap an expected passage (a lower bound: the sets list
 *   key passages, not every relevant one);
 * - original languages: expected lexical entries among the verified words given; language questions given any words;
 * - routing: questions whose `must` areas were all chosen;
 * - size and speed: verses sent (input tokens, so cost) and milliseconds per question.
 *
 * Sets: `heldout` (tests/biblical-ai-eval/retrieval-heldout.ts, frozen; misses are printed only with --final, at the end
 * of the work), `dev` (the 352-question live-evaluation set, used while building) and `k-dev` (Phase 5 development set K,
 * 160 questions with their earlier turns; misses with --misses). `wording` (set W, frozen): the same 80 intents asked
 * plainly and as members type them, reported by style.
 *
 *   npx tsx --conditions=react-server scripts/eval/retrieval-eval.ts --set dev [--misses]
 *   npx tsx --conditions=react-server scripts/eval/retrieval-eval.ts --set heldout [--final]
 *
 * The held-out set is loaded only when it is asked for (a dynamic import in its own branch), so no other run reads it
 * (tests/unit/heldout-import-hygiene.test.ts). Every recall figure printed carries its provenance: the set, whether it
 * was tuned on, spent or fresh, whether the planner was on, and who wrote the keys (RecallProvenance).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseReference } from "@/lib/bible/reference";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import { routeQuestion } from "@/lib/biblical-ai/routing";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { getPassage } from "@/server/bible/text";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { checkSuggestions } from "@/server/services/biblical-ai-passage-planner";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";
import { recallFigure, retrievalSetExposure, type RecallProvenance } from "./eval-metrics";

interface Case {
  id: string;
  kind: string;
  question: string;
  previous?: string[];
  depth: Depth;
  passages: string[];
  must?: CategoryId[];
  strongs?: string[];
  language: boolean;
}

const arg = (name: string) => process.argv.includes(name);
const setName = process.argv[process.argv.indexOf("--set") + 1] ?? "dev";
// Frozen datasets written by independent agents: "independent" (sets A, B, C), "blind" (set D, run once at the end of
// the second round), "blind2" (set E, written for the planner test and frozen before it), "independent2" (set F, two
// agents) and "blind3" (set G), both frozen before the embedding work.
const frozen = (file: string): Case[] =>
  (JSON.parse(readFileSync(path.join(process.cwd(), "tests", "biblical-ai-eval", file), "utf8")) as (Omit<Case, "language" | "kind"> & { area: string; must: CategoryId[] })[]).map((c) => ({ ...c, kind: c.area, language: c.must.includes("languages") || Boolean(c.strongs?.length) }));
const cases: Case[] =
  setName === "k-dev"
    ? // Phase 5 development set K (tests/biblical-ai-eval/phase5-2026-12/development.json, 160 questions, the live
      // evaluation's development set): readable, misses shown with --misses. Its validation and held-out sets are not.
      frozen("phase5-2026-12/development.json")
    : setName === "wording"
    ? // Wording-variation set W (2026-12-07): 80 intents, each asked plainly and as a member would type it, written by
      // two independent authors and checked by second annotators before the Phase 5 topic-matching changes. Frozen;
      // reported by style ("plain" against "natural"), totals only.
      (JSON.parse(readFileSync(path.join(process.cwd(), "tests", "biblical-ai-eval", "wording-2026-12-07.json"), "utf8")) as (Omit<Case, "language" | "kind"> & { style: string; must: CategoryId[] })[]).map((c) => ({ ...c, kind: c.style, language: c.must.includes("languages") }))
    : setName === "independent"
    ? frozen("independent-2026-11-30.json")
    : setName === "blind"
      ? frozen("blind-2026-11-30.json")
      : ["blind2", "independent2", "blind3"].includes(setName)
      ? frozen(`${setName}-2026-11-30.json`)
      : setName === "heldout"
    ? [] // loaded in main(), only for this set
    : EVAL_QUESTIONS.map((q) => ({ id: q.id, kind: q.category, question: q.question, depth: q.depth, passages: q.refs.map((r) => r.replace(/^Psalms\b/, "Psalm")), language: q.category === "languages" }));
// Frozen evaluation sets show their misses only in the final report run.
// --simulate-planner <file>: SIMULATION ONLY. Uses passages from a file ({id, passages}[]) as the passage planner's
// suggestions (checked against the BSB as the planner's are), restricted to the cases the file covers.
const simIdx = process.argv.indexOf("--simulate-planner");
const simulated = simIdx > 0 ? new Map((JSON.parse(readFileSync(process.argv[simIdx + 1]!, "utf8")) as { id: string; passages: string[] }[]).map((x) => [x.id, checkSuggestions(x.passages).references])) : null;
const withSuggestions = !arg("--no-suggestions");
const showMisses = ["heldout", "independent", "blind", "blind2", "independent2", "blind3", "wording"].includes(setName) ? arg("--final") : arg("--misses");

const verseKeys = new Map<string, Set<string>>();
function versesOf(reference: string): Set<string> {
  let s = verseKeys.get(reference);
  if (!s) {
    const r = parseReference(reference);
    s = new Set(r ? getPassage(r).map((v) => `${r.bookId} ${v.chapter}:${v.verse}`) : []);
    verseKeys.set(reference, s);
  }
  return s;
}
const overlaps = (a: string, b: string) => {
  const A = versesOf(a);
  for (const k of versesOf(b)) if (A.has(k)) return true;
  return false;
};
const normStrong = (s: string) => s.replace(/^([GH])0*(\d+)[A-Za-z]?$/, "$1$2");

/** What every recall figure of this run is labelled with (eval-metrics.ts recallFigure). The keys are AI-written. */
const provenance: RecallProvenance = {
  set: setName,
  exposure: retrievalSetExposure(setName),
  planner: simulated ? "on (recorded suggestions replayed)" : "off",
  keys: "AI-authored",
};

async function main() {
  if (setName === "heldout") {
    // The held-out set is read only here, when it is asked for by name.
    const { HELD_OUT } = await import("../../tests/biblical-ai-eval/retrieval-heldout");
    cases.push(...HELD_OUT.map((c) => ({ ...c, language: c.must.includes("languages") })));
  }
  if (simulated) cases.splice(0, cases.length, ...cases.filter((c) => simulated.has(c.id)));
  let expected = 0;
  let found = 0;
  let allFound = 0;
  let anyFound = 0;
  let rrSum = 0;
  let p5Num = 0;
  let p5Den = 0;
  let strongExpected = 0;
  let strongFound = 0;
  let langCases = 0;
  let langWithWords = 0;
  let routed = 0;
  let routedDen = 0;
  let verses = 0;
  const times: number[] = [];
  const byKind: Record<string, { e: number; f: number }> = {};
  const misses: string[] = [];

  for (const c of cases) {
    const t0 = performance.now();
    const route = (arg("--learned-router-only") ? routeQuestion : routeWithData)(c.question, { previous: c.previous ?? [] });
    const r = retrieveScripture(c.question, { depth: c.depth, areas: route.areas, previous: c.previous ?? [], useTopics: !arg("--no-topics"), ...(simulated && withSuggestions ? { suggested: simulated.get(c.id) ?? [] } : {}) });
    times.push(performance.now() - t0);
    const given = r.references;
    verses += given.reduce((a, g) => a + versesOf(g).size, 0);
    const hit = c.passages.filter((p) => given.some((g) => overlaps(g, p)));
    expected += c.passages.length;
    found += hit.length;
    if (hit.length === c.passages.length) allFound++;
    if (hit.length) anyFound++;
    const k = (byKind[c.kind] ??= { e: 0, f: 0 });
    k.e += c.passages.length;
    k.f += hit.length;
    const firstRank = given.findIndex((g) => c.passages.some((p) => overlaps(g, p)));
    if (firstRank >= 0) rrSum += 1 / (firstRank + 1);
    const top5 = given.slice(0, 5);
    p5Den += top5.length;
    p5Num += top5.filter((g) => c.passages.some((p) => overlaps(g, p))).length;
    if (c.must) {
      routedDen++;
      if (c.must.every((m) => route.areas.includes(m))) routed++;
    }
    if (c.language) {
      langCases++;
      if (r.words.length) langWithWords++;
    }
    const strongsGiven = new Set(r.words.map((w) => normStrong(w.strong)));
    for (const s of c.strongs ?? []) {
      strongExpected++;
      if (strongsGiven.has(normStrong(s))) strongFound++;
    }
    if (showMisses && (hit.length < c.passages.length || (c.strongs ?? []).some((s) => !strongsGiven.has(normStrong(s))))) {
      misses.push(`${c.id} [${c.kind}, ${c.depth}] ${c.question}\n   missing ${c.passages.filter((p) => !hit.includes(p)).join(", ") || "-"}${(c.strongs ?? []).filter((s) => !strongsGiven.has(normStrong(s))).map((s) => ` word ${s}`).join("")} | got ${given.slice(0, 8).join(", ")}`);
    }
  }

  const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
  times.sort((a, b) => a - b);
  console.log(`Set: ${setName} (${cases.length} questions, ${expected} expected passages)`);
  console.log(`Passage recall: ${recallFigure(found, expected, provenance)}`);
  console.log(`Questions with every expected passage: ${pct(allFound, cases.length)}; with at least one: ${pct(anyFound, cases.length)}`);
  console.log(`Mean reciprocal rank of the first expected passage: ${(rrSum / cases.length).toFixed(3)}`);
  console.log(`Precision@5 (key passages only, a lower bound): ${pct(p5Num, p5Den)}`);
  if (strongExpected) console.log(`Expected original-language entries given: ${strongFound}/${strongExpected} (${pct(strongFound, strongExpected)})`);
  console.log(`Language questions given verified words: ${langWithWords}/${langCases} (${pct(langWithWords, langCases)})`);
  if (routedDen) console.log(`Routing (all must-areas chosen): ${routed}/${routedDen} (${pct(routed, routedDen)})`);
  console.log(`Verses sent per question: ${(verses / cases.length).toFixed(1)}; time per question p50 ${times[times.length >> 1]!.toFixed(1)} ms, p95 ${times[Math.floor(times.length * 0.95)]!.toFixed(1)} ms (first question includes loading)`);
  console.log("By kind:");
  for (const [kind, v] of Object.entries(byKind)) console.log(`  ${kind}: ${pct(v.f, v.e)} (${v.f}/${v.e}; same labels as above)`);
  if (misses.length) console.log(`\nMisses (${misses.length}):\n${misses.join("\n")}`);
}

void main();
