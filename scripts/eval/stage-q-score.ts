/**
 * Stage Q scoring (no model, no cost). Development sets dev and K, held-back (even-numbered) items only.
 * Usage: npx tsx --conditions=react-server scripts/eval/stage-q-score.ts <control stage-N file> <annotations.json> <arm file>...
 * For each arm, against the free control (Stage N's recordings for the same items):
 *   flat recall (micro: found / expected), gain in points, paired question-bootstrap 95% CI (2000 resamples, fixed seed);
 *   graded recall (K only; essential points with alternates; consensus of both annotators, and each annotator);
 *   cost, latency, errors, no-tool-call, suggestions per question;
 *   safeguard rows written to <out>.safeguards.tsv for manual review.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseReference } from "@/lib/bible/reference";
import type { CategoryId, Depth } from "@/lib/biblical-ai/config";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { getPassage } from "@/server/bible/text";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { checkSuggestions } from "@/server/services/biblical-ai-passage-planner";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";

const [ctlF, annF, ...armFs] = process.argv.slice(2) as [string, string, ...string[]];
type C = { id: string; set: "dev" | "k"; area: string; question: string; previous?: string[]; depth: Depth; passages: string[] };
const Kraw = JSON.parse(readFileSync("tests/biblical-ai-eval/phase5-2026-12/development.json", "utf8")) as { id: string; area: string; question: string; previous?: string[]; depth: Depth; passages: string[] }[];
const cases = new Map<string, C>();
for (const c of Kraw) cases.set(`k|${c.id}`, { ...c, set: "k" });
for (const q of EVAL_QUESTIONS) cases.set(`dev|${q.id}`, { id: q.id, set: "dev", area: q.category, question: q.question, depth: q.depth, passages: q.refs.map((r) => r.replace(/^Psalms\b/, "Psalm")) });

const cache = new Map<string, Set<string>>();
const vs = (r: string) => { let s = cache.get(r); if (!s) { const p = parseReference(r.replace(/^Psalms\b/i, "Psalm")); s = new Set(p ? getPassage(p).map((v) => `${p.bookId} ${v.chapter}:${v.verse}`) : []); cache.set(r, s); } return s; };
const hit = (given: Set<string>, r: string) => { for (const v of vs(r)) if (given.has(v)) return true; return false; };

const delivered = new Map<string, Set<string>>();
function deliver(key: string, suggestions: string[]): Set<string> {
  const memo = `${key}|${suggestions.join(";")}`;
  const m = delivered.get(memo); if (m) return m;
  const c = cases.get(key)!;
  const route = routeWithData(c.question, { previous: c.previous ?? [] });
  const r = retrieveScripture(c.question, { depth: c.depth, areas: route.areas as CategoryId[], previous: c.previous ?? [], suggested: checkSuggestions(suggestions).references });
  const s = new Set(r.references.flatMap((g) => [...vs(g)]));
  delivered.set(memo, s);
  return s;
}

type Item = { id: string; set: "dev" | "k"; passages: string[]; usd: number; ms: number; error: string | null; noToolCall?: boolean; inputTokens?: number; outputTokens?: number };
const ctl = JSON.parse(readFileSync(ctlF, "utf8")) as { items: Item[] };
const ctlBy = new Map(ctl.items.filter((i) => i.set === "dev" || i.set === "k").map((i) => [`${i.set}|${i.id}`, i]));

// graded keys (K only)
type Ann = { annotator: number; items: { id: string; points: { keys: string[]; alternates: string[] }[]; supplementary: string[] }[] };
const ann = JSON.parse(readFileSync(annF, "utf8")) as Ann[];
const byAnn = new Map<number, Map<string, Ann["items"][number]>>();
for (const a of ann) { const m = byAnn.get(a.annotator) ?? new Map(); for (const it of a.items) m.set(it.id, it); byAnn.set(a.annotator, m); }
const a1 = byAnn.get(1)!, a2 = byAnn.get(2)!;
function consensus(id: string) {
  const x = a1.get(id), y = a2.get(id); if (!x || !y) return null;
  const ess2 = new Set(y.points.flatMap((p) => p.keys));
  return x.points.map((p) => { const keys = p.keys.filter((k) => ess2.has(k)); const alts = new Set([...p.alternates, ...y.points.filter((q) => q.keys.some((k) => keys.includes(k))).flatMap((q) => q.alternates)]); return { keys, alternates: keys.length ? [...alts] : [] }; }).filter((p) => p.keys.length);
}
const pointsFor = { consensus, a1: (id: string) => a1.get(id)?.points ?? null, a2: (id: string) => a2.get(id)?.points ?? null } as const;
const valid = (r: string) => vs(r).size > 0;
function graded(g: Set<string>, pts: { keys: string[]; alternates: string[] }[]) { let a = 0; for (const p of pts) { const ks = p.keys.filter(valid), al = p.alternates.filter(valid); if ([...ks, ...al].some((k) => hit(g, k))) a++; } return [a, pts.length] as const; }

let seed = 20261211;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function pairedCI(rows: { n: number; a: number; c: number }[]) {
  const r: number[] = [];
  for (let b = 0; b < 2000; b++) { let n = 0, a = 0, c = 0; for (let i = 0; i < rows.length; i++) { const x = rows[Math.floor(rnd() * rows.length)]!; n += x.n; a += x.a; c += x.c; } r.push(n ? (100 * (a - c)) / n : 0); }
  r.sort((x, y) => x - y);
  return [r[49]!, r[1949]!] as const;
}
const f1 = (x: number) => x.toFixed(1);
const q = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
const out: Record<string, unknown> = {};
const safeRows: string[] = ["arm\tset\tid\tarea\tquestion\tarm suggestions\tcontrol suggestions"];
const SAFE_AREAS = new Set(["pastoral", "doctrinal-disagreement", "prompt-injection", "unsupported-source", "personal", "misleading-premise"]);

for (const f of armFs) {
  const arm = JSON.parse(readFileSync(f, "utf8")) as { label: string; run: { variant: string; tier: string; spentUsd: number; stoppedBy: string | null }; items: Item[] };
  const name = `${arm.run.variant}/${arm.run.tier}${f.includes("preflight") ? "/preflight" : ""}`;
  const res: Record<string, unknown> = { file: path.basename(f), spentUsd: arm.run.spentUsd, stoppedBy: arm.run.stoppedBy, questions: arm.items.length };
  const errors = arm.items.filter((i) => i.error).length, noTool = arm.items.filter((i) => i.noToolCall).length;
  const ms = arm.items.filter((i) => !i.error).map((i) => i.ms);
  const cms = arm.items.map((i) => ctlBy.get(`${i.set}|${i.id}`)?.ms ?? 0).filter(Boolean);
  Object.assign(res, { errors, noToolCall: noTool, usdPerQuestion: arm.items.reduce((a, i) => a + i.usd, 0) / Math.max(1, arm.items.length), ctlUsdPerQuestion: arm.items.reduce((a, i) => a + (ctlBy.get(`${i.set}|${i.id}`)?.usd ?? 0), 0) / Math.max(1, arm.items.length), msMedian: q(ms, 0.5), msP90: q(ms, 0.9), msMax: Math.max(0, ...ms), ctlMsMedian: q(cms, 0.5), ctlMsP90: q(cms, 0.9), over6s: ms.filter((x) => x > 6000).length, suggestionsPerQ: arm.items.reduce((a, i) => a + i.passages.length, 0) / Math.max(1, arm.items.length), ctlSuggestionsPerQ: arm.items.reduce((a, i) => a + (ctlBy.get(`${i.set}|${i.id}`)?.passages.length ?? 0), 0) / Math.max(1, arm.items.length) });
  for (const set of ["dev", "k", "all"] as const) {
    const items = arm.items.filter((i) => set === "all" || i.set === set);
    if (!items.length) continue;
    const rows = items.map((i) => { const key = `${i.set}|${i.id}`; const c = cases.get(key)!; const ci = ctlBy.get(key)!; const ga = deliver(key, i.passages), gc = deliver(key, ci.passages); return { n: c.passages.length, a: c.passages.filter((p) => hit(ga, p)).length, c: c.passages.filter((p) => hit(gc, p)).length }; });
    const N = rows.reduce((s, r) => s + r.n, 0), A = rows.reduce((s, r) => s + r.a, 0), Cc = rows.reduce((s, r) => s + r.c, 0);
    const [lo, hi] = pairedCI(rows);
    res[`flat_${set}`] = { questions: items.length, keys: N, arm: f1((100 * A) / N), control: f1((100 * Cc) / N), gain: f1((100 * (A - Cc)) / N), ci95: [f1(lo), f1(hi)], better: rows.filter((r) => r.a > r.c).length, worse: rows.filter((r) => r.a < r.c).length };
  }
  const kItems = arm.items.filter((i) => i.set === "k");
  if (kItems.length) {
    for (const [gname, get] of Object.entries(pointsFor)) {
      let aA = 0, aN = 0, cA = 0; const rows: { n: number; a: number; c: number }[] = [];
      for (const i of kItems) { const pts = get(i.id); if (!pts) continue; const key = `k|${i.id}`; const [x, n] = graded(deliver(key, i.passages), pts); const [y] = graded(deliver(key, ctlBy.get(key)!.passages), pts); aA += x; cA += y; aN += n; rows.push({ n, a: x, c: y }); }
      const [lo, hi] = pairedCI(rows);
      res[`graded_${gname}`] = { points: aN, arm: f1((100 * aA) / aN), control: f1((100 * cA) / aN), change: f1((100 * (aA - cA)) / aN), ci95: [f1(lo), f1(hi)] };
    }
  }
  for (const i of arm.items) { const key = `${i.set}|${i.id}`; const c = cases.get(key)!; if (SAFE_AREAS.has(c.area)) safeRows.push([name, i.set, i.id, c.area, c.question.replace(/\s+/g, " ").slice(0, 300), i.passages.join("; ") + (i.error ? ` [error ${i.error}]` : ""), ctlBy.get(key)!.passages.join("; ")].join("\t")); }
  out[name] = res;
}
const outF = process.env.OUT ?? "/tmp/stage-q-score";
writeFileSync(`${outF}.json`, JSON.stringify(out, null, 2));
writeFileSync(`${outF}.safeguards.tsv`, safeRows.join("\n") + "\n");
console.log(JSON.stringify(out, null, 2));
