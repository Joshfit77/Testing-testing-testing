// Free replay of the KI-07 per-request ceiling over recorded live development answers (costs only, no text).
// Usage: node scripts/eval/biblical-ceiling-replay.mjs docs/phase-5/results/biblical-answers-development-<live runs>.json
// Rule replayed: a further answer request is not sent once the question has spent >= the ceiling (planner + safety
// check + earlier answer requests). Reports, per tier, how many questions the rule would have changed.
import fs from "node:fs";
const CEIL = { fast: 15_000, smart: 400_000 };
const files = process.argv.slice(2);
const byTier = { fast: [], smart: [] };
let sample;
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const it of j.items) {
    if (it.error) continue;
    const log = it.requestLog || it.requests;
    if (!Array.isArray(log) || !log.length) continue;
    sample ??= Object.keys(log[0]);
    const tier = /sonnet/.test(it.model || "") ? "smart" : "fast";
    // itemCostMicros also holds the evaluation judge; members pay only the answer requests, the planner and the check
    // (measured worst case about 720 micros together), counted here as a fixed 1,000.
    const before = 1_000;
    let spent = before;
    let blocked = 0;
    for (let i = 0; i < log.length; i++) {
      if (i > 0 && spent >= CEIL[tier]) blocked++;
      spent += log[i].costMicros ?? 0;
    }
    byTier[tier].push({ total: spent, requests: log.length, blocked, file: f.split("/").pop() });
  }
}
const out = { requestLogFields: sample };
for (const [tier, rows] of Object.entries(byTier)) {
  if (!rows.length) continue;
  const tot = rows.map((r) => r.total).sort((a, b) => a - b);
  out[tier] = {
    questions: rows.length,
    ceilingMicros: CEIL[tier],
    maxMicros: tot.at(-1),
    p95Micros: tot[Math.ceil(0.95 * tot.length) - 1],
    medianMicros: tot[Math.floor(tot.length / 2)],
    maxRequests: Math.max(...rows.map((r) => r.requests)),
    questionsChanged: rows.filter((r) => r.blocked).length,
    headroomX: +(CEIL[tier] / tot.at(-1)).toFixed(2),
    files: [...new Set(rows.map((r) => r.file))].length,
  };
}
console.log(JSON.stringify(out, null, 1));
