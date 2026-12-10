/**
 * Trains the learned part of question routing: one logistic regression per knowledge area over the features in
 * src/lib/biblical-ai/routing-features.ts, trained only on data/routing/training*.json (written independently of the
 * router and of every test set). Deterministic: full-batch AdaGrad from zero weights, fixed epochs, no randomness, so
 * the same corpus always gives the same model. Writes src/lib/biblical-ai/routing-model.json. No AI call, no cost.
 *
 *   npx tsx --conditions=react-server scripts/routing/train-router.ts
 *
 * The held-out half of tests/biblical-ai-eval/routing-unseen.ts is never used here.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AREAS, routingFeatures } from "@/lib/biblical-ai/routing-features";

const EPOCHS = Number(process.env.ROUTER_EPOCHS ?? 300);
const L2 = () => Number(process.env.ROUTER_L2 ?? 0.001);
const RATE = 0.5;
const MIN_COUNT = 2; // word and pair features seen fewer times are dropped (the lexicon and flags are always kept)

interface Example {
  q: string;
  areas: string[];
}

export function train(examples: Example[]) {
  const feats = examples.map((e) => routingFeatures(e.q));
  const count = new Map<string, number>();
  for (const f of feats) for (const k of f.keys()) count.set(k, (count.get(k) ?? 0) + 1);
  const keep = (k: string) => !/^[wb]:/.test(k) || (count.get(k) ?? 0) >= MIN_COUNT;
  const rows = feats.map((f) => [...f].filter(([k]) => keep(k)));
  const model: Record<string, Record<string, number>> = {};
  for (const area of AREAS) {
    const y = examples.map((e) => (e.areas.includes(area) ? 1 : 0));
    const pos = y.reduce<number>((a, b) => a + b, 0);
    // Balance positives and negatives so rare areas aren't drowned out.
    const wPos = examples.length / (2 * Math.max(1, pos));
    const wNeg = examples.length / (2 * Math.max(1, examples.length - pos));
    const w = new Map<string, number>();
    const g2 = new Map<string, number>();
    for (let epoch = 0; epoch < EPOCHS; epoch++) {
      const grad = new Map<string, number>();
      rows.forEach((row, i) => {
        let z = 0;
        for (const [k, v] of row) z += (w.get(k) ?? 0) * v;
        const p = 1 / (1 + Math.exp(-z));
        const err = (p - y[i]!) * (y[i] ? wPos : wNeg);
        for (const [k, v] of row) grad.set(k, (grad.get(k) ?? 0) + err * v);
      });
      for (const [k, gRaw] of grad) {
        const cur = w.get(k) ?? 0;
        const g = gRaw / examples.length + (k === "bias" ? 0 : L2() * cur);
        const acc = (g2.get(k) ?? 0) + g * g;
        g2.set(k, acc);
        w.set(k, cur - (RATE * g) / (Math.sqrt(acc) + 1e-8));
      }
    }
    model[area] = Object.fromEntries([...w].filter(([, v]) => Math.abs(v) >= 0.01).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
  }
  return model;
}

/**
 * Every corpus file (data/routing/training*.json). A follow-up example (with `previous`) is labelled by its
 * conversation, which the per-question model can't see, so those are kept out of training and used only to check how
 * follow-ups are carried over (scripts/eval/routing-accuracy.ts).
 */
export function loadCorpus(): { train: Example[]; followUps: (Example & { previous: string[] })[]; files: string[] } {
  const dir = path.join("data", "routing");
  const files = readdirSync(dir).filter((f) => /^training.*\.json$/.test(f)).sort();
  const all = files.flatMap((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")) as (Example & { previous?: string[] })[]);
  return { train: all.filter((e) => !e.previous?.length), followUps: all.filter((e): e is Example & { previous: string[] } => Boolean(e.previous?.length)), files: files.map((f) => `data/routing/${f}`) };
}

if (process.argv[1]?.endsWith("train-router.ts")) {
  const { train: corpus, files } = loadCorpus();
  const model = train(corpus);
  const out = path.join("src", "lib", "biblical-ai", "routing-model.json");
  writeFileSync(out, `${JSON.stringify({ trainedOn: files, examples: corpus.length, epochs: EPOCHS, l2: L2(), weights: model })}\n`);
  console.log(`Wrote ${out}: ${corpus.length} examples, ${Object.values(model).reduce((a, m) => a + Object.keys(m).length, 0)} weights.`);
}
