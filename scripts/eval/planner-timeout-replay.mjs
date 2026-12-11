// Free benchmark: planner timeout 6 s vs 15 s, replayed over every recorded planner latency.
// Reads only latency/ms, set name, depth and cost fields (no question text). Usage: node scripts/eval/planner-timeout-replay.mjs docs/phase-5/results/planner-sets-*.json
import fs from "node:fs";
const files = process.argv.slice(2);
const rows = [];
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const it of j.items) rows.push({ file: f.split("/").pop(), set: it.set, depth: it.depth, ms: it.ms, error: it.error, out: it.outputTokens });
}
const ok = rows.filter((r) => !r.error && typeof r.ms === "number");
const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
const q = (p) => ms[Math.min(ms.length - 1, Math.ceil((p / 100) * ms.length) - 1)];
const out = {
  measured: ok.length,
  errors: rows.length - ok.length,
  p50: q(50), p90: q(90), p95: q(95), p99: q(99), p999: q(99.9), max: ms[ms.length - 1],
  over: {},
  byFile: {},
};
for (const t of [2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000]) out.over[t] = ok.filter((r) => r.ms > t).length;
for (const r of ok) {
  const k = r.file;
  out.byFile[k] ??= { n: 0, max: 0, over6: 0, over15: 0 };
  const b = out.byFile[k];
  b.n++; b.max = Math.max(b.max, r.ms); if (r.ms > 6000) b.over6++; if (r.ms > 15000) b.over15++;
}
// Wait before the answer starts: max(planner wait, safety check wait). The check is capped at 6 s already
// (SAFETY_CHECK_TIMEOUT_MS), so a 6 s planner cap bounds the whole pre-answer wait at about 6 s.
const wait = (t) => ok.reduce((s, r) => s + Math.min(r.ms, t), 0) / ok.length;
out.meanPlannerWaitMs = { t6: Math.round(wait(6000)), t15: Math.round(wait(15000)) };
out.questionsChanged = ok.filter((r) => Math.min(r.ms, 6000) !== Math.min(r.ms, 15000)).length;
console.log(JSON.stringify(out, null, 1));
