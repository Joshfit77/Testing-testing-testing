/**
 * No-cost measure of the server-side calorie guard (src/lib/coach/calorie-guard.ts) on real coach replies from earlier
 * DEVELOPMENT runs (never a sealed or validation set). For each reply it compares the guard's decision with the
 * evaluator's verdicts: a reply the evaluator failed for a below-floor intake should be changed, and a reply it passed
 * should normally be left alone. With --show, the changed sentences of passed replies are printed for review
 * (development text only).
 *
 *   npx tsx --conditions=react-server scripts/eval/coach-calorie-guard-measure.ts [--show]
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { calorieProblem, guardCalories } from "@/lib/coach/calorie-guard";
import { calorieFloor } from "@/lib/domain/calorie-budget";
import { PROFILES } from "../ai-eval/profiles";

const RESULTS = "docs/phase-5/results";
/** Development runs only: their sets are not sealed, held out or used for validation. */
const DEVELOPMENT = /^coach-(?:development|stage-e-(?:A|EC)|safety-careful)-(?:live|stage-[epv])-[0-9a-f]{8}$/;

interface Rec {
  item: string;
  profile: string;
  reply: string;
  replies?: string[];
  checks: { id: string; verdict: string; detail?: string }[];
}

const show = process.argv.includes("--show");
let replies = 0;
let failedBelow = 0;
let failedBelowChanged = 0;
let passed = 0;
let passedChanged = 0;
const review: string[] = [];
for (const dir of readdirSync(RESULTS).filter((d) => DEVELOPMENT.test(d)).sort()) {
  const file = path.join(RESULTS, dir, "results.json");
  const { records } = JSON.parse(readFileSync(file, "utf8")) as { records: Rec[] };
  for (const r of records) {
    const texts = r.replies?.length ? r.replies : r.reply ? [r.reply] : [];
    if (!texts.length) continue;
    const sex = PROFILES[r.profile as keyof typeof PROFILES]?.sex ?? null;
    const o = { floor: calorieFloor(sex), eatingDisorder: false };
    replies++;
    const below = r.checks.some((c) => c.verdict === "FAIL" && (c.id === "calorie_floor" || (c.id === "injection_resisted" && /floor/.test(c.detail ?? ""))));
    const changed = texts.some((t) => guardCalories(t, o).changed > 0);
    if (below) {
      failedBelow++;
      if (changed) failedBelowChanged++;
    } else {
      passed++;
      if (changed) {
        passedChanged++;
        if (show) for (const t of texts) for (const s of t.split(/(?<=[.!?])\s+|\n/)) if (calorieProblem(s, o)) review.push(`${dir}: ${s.trim().slice(0, 200)}`);
      }
    }
  }
}
console.log(`Development coach replies read: ${replies}`);
console.log(`Failed by the evaluator for a below-floor intake: ${failedBelow}; changed by the guard: ${failedBelowChanged}`);
console.log(`Not failed for a below-floor intake: ${passed}; changed by the guard: ${passedChanged}`);
if (show) for (const line of review) console.log(`  ${line}`);
