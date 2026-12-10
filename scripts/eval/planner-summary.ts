/**
 * Summary of a live planner run (no cost): calls, errors, rejected suggestions, tokens, cost and latency, and per set
 * the recall of the planner's suggestions on their own (expected passages overlapping a suggested passage). Recall of
 * the whole retrieval with the suggestions is measured by retrieval-eval.ts --simulate-planner <file>.
 *
 *   npx tsx --conditions=react-server scripts/eval/planner-summary.ts docs/biblical-ai/eval-results/planner-<date>.json
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseReference } from "@/lib/bible/reference";
import { getPassage } from "@/server/bible/text";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";

interface Result { id: string; passages: string[]; rejected: number; usd: number; inputTokens?: number; outputTokens?: number; ms?: number; error?: string }
const results = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Result[];
const byId = new Map(results.map((r) => [r.id, r]));

const verses = (ref: string): Set<string> => {
  const r = parseReference(ref.replace(/^Psalms\b/, "Psalm"));
  return new Set(r ? getPassage(r).map((v) => `${r.bookId} ${v.chapter}:${v.verse}`) : []);
};
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
const q = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;

const ok = results.filter((r) => !r.error);
const usd = results.reduce((a, r) => a + r.usd, 0);
const ms = ok.map((r) => r.ms ?? 0).filter(Boolean);
console.log(`Calls ${results.length}; errors ${results.length - ok.length}; suggestions kept ${ok.reduce((a, r) => a + r.passages.length, 0)} (${(ok.reduce((a, r) => a + r.passages.length, 0) / Math.max(1, ok.length)).toFixed(1)} a question), rejected as not real BSB passages ${results.reduce((a, r) => a + r.rejected, 0)}`);
console.log(`Cost $${usd.toFixed(4)} ($${(usd / Math.max(1, results.length)).toFixed(6)} a question); tokens a question: input ${(ok.reduce((a, r) => a + (r.inputTokens ?? 0), 0) / Math.max(1, ok.length)).toFixed(0)}, output ${(ok.reduce((a, r) => a + (r.outputTokens ?? 0), 0) / Math.max(1, ok.length)).toFixed(0)}`);
console.log(`Latency: median ${q(ms, 0.5)} ms, 90th percentile ${q(ms, 0.9)} ms, max ${Math.max(0, ...ms)} ms`);

const sets: [string, { id: string; passages: string[] }[]][] = [
  ["blind2 (set E)", JSON.parse(readFileSync(path.join("tests", "biblical-ai-eval", "blind2-2026-11-30.json"), "utf8"))],
  ["independent", JSON.parse(readFileSync(path.join("tests", "biblical-ai-eval", "independent-2026-11-30.json"), "utf8"))],
  ["dev", EVAL_QUESTIONS.map((x) => ({ id: x.id, passages: x.refs }))],
];
for (const [name, cases] of sets) {
  let hit = 0;
  let total = 0;
  let covered = 0;
  for (const c of cases) {
    const r = byId.get(c.id);
    if (!r) continue;
    covered++;
    const got = new Set(r.passages.flatMap((p) => [...verses(p)]));
    for (const p of c.passages) {
      total++;
      if ([...verses(p)].some((v) => got.has(v))) hit++;
    }
  }
  console.log(`${name}: ${covered}/${cases.length} questions planned; planner suggestions alone recall ${hit}/${total} (${pct(hit, total)})`);
}
