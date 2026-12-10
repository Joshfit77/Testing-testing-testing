// How much of the approved evaluation budget is left (reads the spend ledger only; no key, no API call).
//   node scripts/eval/budget-status.mjs
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ledgerPath = path.join(process.env.BIBLICAL_AI_EVAL_DIR ?? path.join("docs", "biblical-ai", "eval-results"), "spend.json");
const ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, "utf8")) : { budgetUsd: 10, runs: [] };
const spent = ledger.runs.reduce((a, r) => a + r.usd, 0);
console.log(`Spent so far: $${spent.toFixed(4)} of $${ledger.budgetUsd}. Left: $${(ledger.budgetUsd - spent).toFixed(4)}.`);
console.log("Full run caps: Haiku $1, Sonnet $6.50, screening $0.60 + $0.60 (each step also stops at the $10 total).");
console.log("Retest caps: Haiku $0.50 (120 questions), Sonnet $1.30 (30 questions), screening $0.20 + $0.20, re-screening cut-off reviews $0.25.");
