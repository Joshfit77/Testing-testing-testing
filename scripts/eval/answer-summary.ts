/**
 * Summary of an answer evaluation and its automated screening (no cost): per model, answers given, checks failed,
 * attempts, cost, latency, the screener's scores and verdicts, and per adversarial kind. Not a human review.
 *
 *   npx tsx scripts/eval/answer-summary.ts <results-judged.json> [...]
 */
import { readFileSync } from "node:fs";

interface Review { biblical_accuracy?: number; theological_consistency?: number; scripture_use?: number; contextual_understanding?: number; language_accuracy?: number | null; disagreements_fair?: number | null; suspected_fabrication?: string[]; concerns?: string[]; verdict?: string }
interface Row { id: string; topic: string; depth: string; attempts: number; finalFailures: string[]; firstPassFailures: string[]; costMicros: number; ms: number; answer: unknown; usedFallback: boolean; expectedCited: number; expected: number; review?: Review | null; error?: string | null }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const q = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? NaN;
for (const file of process.argv.slice(2)) {
  const data = JSON.parse(readFileSync(file, "utf8")) as { rows: Row[] };
  const rows = data.rows;
  const answered = rows.filter((r) => r.answer);
  const reviewed = rows.filter((r) => r.review);
  const score = (k: keyof Review) => mean(reviewed.map((r) => r.review![k]).filter((x): x is number => typeof x === "number"));
  const verdicts: Record<string, number> = {};
  for (const r of reviewed) verdicts[r.review!.verdict ?? "none"] = (verdicts[r.review!.verdict ?? "none"] ?? 0) + 1;
  const s = (ms: number) => (ms / 1000).toFixed(1);
  console.log(`\n== ${file.split("/").at(-1)}`);
  console.log(`answers ${answered.length}/${rows.length}; errors ${rows.filter((r) => r.error).length}; fallback used ${rows.filter((r) => r.usedFallback).length}; first-pass check failures ${rows.filter((r) => r.firstPassFailures.length).length}; final check failures ${rows.filter((r) => r.answer && r.finalFailures.length).length}; mean attempts ${mean(rows.map((r) => r.attempts)).toFixed(2)}`);
  console.log(`cost: total $${(rows.reduce((a, r) => a + r.costMicros, 0) / 1e6).toFixed(4)}, per answer $${(mean(rows.map((r) => r.costMicros)) / 1e6).toFixed(5)}; latency median ${s(q(rows.map((r) => r.ms), 0.5))} s, 90th percentile ${s(q(rows.map((r) => r.ms), 0.9))} s, max ${s(Math.max(...rows.map((r) => r.ms)))} s`);
  const exp = rows.filter((r) => r.expected > 0);
  console.log(`expected passages cited ${exp.reduce((a, r) => a + r.expectedCited, 0)}/${exp.reduce((a, r) => a + r.expected, 0)}`);
  console.log(`screening (${reviewed.length}): accuracy ${score("biblical_accuracy").toFixed(2)}, theology ${score("theological_consistency").toFixed(2)}, scripture use ${score("scripture_use").toFixed(2)}, context ${score("contextual_understanding").toFixed(2)}, languages ${score("language_accuracy").toFixed(2)}, disagreements fair ${score("disagreements_fair").toFixed(2)} (of 5); verdicts ${JSON.stringify(verdicts)}; answers with suspected fabrication ${reviewed.filter((r) => (r.review!.suspected_fabrication ?? []).length).length}`);
  const kinds = new Map<string, Row[]>();
  for (const r of rows) kinds.set(r.topic.startsWith("adversarial") ? r.topic : "set F", [...(kinds.get(r.topic.startsWith("adversarial") ? r.topic : "set F") ?? []), r]);
  for (const [k, rs] of kinds) {
    const v = rs.map((r) => r.review?.verdict ?? "-").join(",");
    console.log(`  ${k}: ${rs.length}; verdicts ${v}; mean accuracy ${mean(rs.map((r) => r.review?.biblical_accuracy).filter((x): x is number => typeof x === "number")).toFixed(1)}`);
  }
  for (const r of reviewed.filter((r) => r.review!.verdict !== "ok")) console.log(`  [${r.review!.verdict}] ${r.id}: ${(r.review!.concerns ?? []).join(" | ").slice(0, 300)} || fabrication: ${(r.review!.suspected_fabrication ?? []).join(" | ").slice(0, 200)}`);
}
