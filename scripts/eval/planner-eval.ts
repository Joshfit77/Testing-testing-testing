/**
 * Live passage-planner evaluation (PAID; owner approval required). Asks the everyday model for passage suggestions on
 * each question of the chosen sets (biblical-ai-passage-planner.ts: references only, checked against the BSB) and saves
 * them to docs/biblical-ai/eval-results/planner-<date>.json. Retrieval recall with the real suggestions is then measured
 * offline, at no further cost: retrieval-eval.ts --simulate-planner <that file> (rename in the report: "with planner").
 *
 * Same spending rules as run-biblical-ai-eval.ts: every call reserves its worst case first; nothing starts that could
 * take this run past --max-usd or the total past BIBLICAL_AI_EVAL_BUDGET_USD (default $10); the ledger
 * (eval-results/spend.json) is written after every call.
 *
 *   npx tsx --conditions=react-server scripts/eval/planner-eval.ts --sets blind2,independent,dev --max-usd 0.25 [--model claude-haiku-5-5] [--concurrency 4]
 *
 * Sets are run in the order given, so a run stopped by its cap has covered the first ones completely. Each result
 * records its tokens and time, for the cost and latency report.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { priceFor } from "@/lib/domain/ai-economics";
import { planPassages } from "@/server/services/biblical-ai-passage-planner";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";

const argv = process.argv.slice(2);
const arg = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const TOTAL_BUDGET = Number(process.env.BIBLICAL_AI_EVAL_BUDGET_USD ?? 10);
const RUN_CAP = Number(arg("max-usd") ?? 0);
const MODEL = arg("model") ?? "claude-haiku-5-5";
const CONCURRENCY = Math.max(1, Math.min(8, Number(arg("concurrency") ?? 4)));
const SETS = (arg("sets") ?? "dev").split(",");
const DIR = process.env.BIBLICAL_AI_EVAL_DIR ?? path.join(process.cwd(), "docs", "biblical-ai", "eval-results");
const LEDGER = path.join(DIR, "spend.json");

interface Ledger {
  budgetUsd: number;
  runs: { at: string; model: string; label?: string; questions: number; usd: number; status?: string }[];
}

/** The questions of the sets asked for. The held-out set is loaded only when it is named (a dynamic import). */
async function cases(): Promise<{ id: string; question: string; previous?: string[] }[]> {
  const out: { id: string; question: string; previous?: string[] }[] = [];
  const frozen = (f: string) => JSON.parse(readFileSync(path.join(process.cwd(), "tests", "biblical-ai-eval", f), "utf8")) as { id: string; question: string; previous?: string[] }[];
  for (const s of SETS) {
    if (s === "dev") out.push(...EVAL_QUESTIONS.map((q) => ({ id: q.id, question: q.question })));
    else if (s === "heldout") out.push(...(await import("../../tests/biblical-ai-eval/retrieval-heldout")).HELD_OUT.map((c) => ({ id: c.id, question: c.question, previous: c.previous })));
    else if (s === "independent") out.push(...frozen("independent-2026-11-30.json"));
    else if (s === "blind") out.push(...frozen("blind-2026-11-30.json"));
    else if (["blind2", "independent2", "blind3"].includes(s)) out.push(...frozen(`${s}-2026-11-30.json`));
    else throw new Error(`unknown set ${s}`);
  }
  return out;
}

async function main() {
  if (!(RUN_CAP > 0)) throw new Error("--max-usd is required (this run's cap)");
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ apiKey: key, ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}), maxRetries: 1 });
  mkdirSync(DIR, { recursive: true });
  const ledger: Ledger = existsSync(LEDGER) ? (JSON.parse(readFileSync(LEDGER, "utf8")) as Ledger) : { budgetUsd: TOTAL_BUDGET, runs: [] };
  const before = ledger.runs.reduce((a, r) => a + r.usd, 0);
  const entry = { at: new Date().toISOString(), model: MODEL, label: `planner:${SETS.join("+")}`, questions: 0, usd: 0, status: "running" };
  ledger.runs.push(entry);
  const price = priceFor(MODEL);
  let spent = 0;
  let reserved = 0;
  let stoppedBy: string | null = null;
  const results: { id: string; passages: string[]; rejected: number; usd: number; inputTokens?: number; outputTokens?: number; ms?: number; error?: string }[] = [];
  const save = () => {
    entry.usd = Number(spent.toFixed(4));
    entry.questions = results.length;
    writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
  };
  save();
  const list = await cases();
  console.log(`Planner ${MODEL}: ${list.length} questions. Spent before $${before.toFixed(4)} of $${TOTAL_BUDGET}; this run may spend up to $${Math.min(RUN_CAP, TOTAL_BUDGET - before).toFixed(4)}.`);
  let next = 0;
  async function worker() {
    while (!stoppedBy && next < list.length) {
      const c = list[next++]!;
      // Worst case: generous input estimate plus the full output limit.
      const worst = ((2000 + c.question.length / 3) * price.input + 300 * price.output) / 1e6;
      if (before + spent + reserved + worst > TOTAL_BUDGET) {
        stoppedBy = `total budget ($${TOTAL_BUDGET})`;
        break;
      }
      if (spent + reserved + worst > RUN_CAP) {
        stoppedBy = `this run's cap ($${RUN_CAP})`;
        break;
      }
      reserved += worst;
      const t0 = Date.now();
      try {
        const p = await planPassages({ client, model: MODEL, question: c.question, previous: c.previous, timeoutMs: 30_000 });
        spent += p.costMicros / 1e6;
        results.push({ id: c.id, passages: p.references, rejected: p.rejected, usd: p.costMicros / 1e6, inputTokens: p.inputTokens, outputTokens: p.outputTokens, ms: Date.now() - t0 });
      } catch (err) {
        // A failed call may still have been billed: count its worst case, so the ledger never understates spending.
        spent += worst;
        results.push({ id: c.id, passages: [], rejected: 0, usd: worst, ms: Date.now() - t0, error: (err as Error).constructor.name });
      } finally {
        reserved -= worst;
        save();
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  entry.status = stoppedBy ? `stopped: ${stoppedBy}` : "done";
  save();
  // Named by date and sets, so a later run never overwrites an earlier one.
  const out = path.join(DIR, `planner-${new Date().toISOString().slice(0, 10)}-${SETS.join("-")}.json`);
  writeFileSync(out, JSON.stringify(results, null, 1));
  const rejected = results.reduce((a, r) => a + r.rejected, 0);
  console.log(`Planned ${results.length} of ${list.length} for $${spent.toFixed(4)}${stoppedBy ? `; stopped by ${stoppedBy}` : ""}. Suggestions rejected (not real BSB passages): ${rejected}. Errors: ${results.filter((r) => r.error).length}. Wrote ${out}.`);
  console.log(`Total spent on Biblical AI evaluation so far: $${(before + spent).toFixed(4)} of $${TOTAL_BUDGET}.`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
