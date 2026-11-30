/**
 * Scores the systems from the independent judges' ratings (relevance-pack.ts): for each system, the share of its
 * passages rated directly relevant (2), related (1) and unrelated (0), mean rating, precision@5 by the judges, and
 * questions with at least one directly relevant passage. No model, no cost.
 *
 *   npx tsx scripts/eval/relevance-score.ts <dir>
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2]!;
const key = JSON.parse(readFileSync(path.join(dir, "key.json"), "utf8")) as Record<string, Record<string, string[]>>;
const rating = new Map<string, number>(); // `${id}|${reference}` → 0..2
for (let p = 1; existsSync(path.join(dir, `pack-${p}.json`)); p++) {
  const pack = JSON.parse(readFileSync(path.join(dir, `pack-${p}.json`), "utf8")) as { id: string; passages: { n: number; reference: string }[] }[];
  const file = path.join(dir, `ratings-${p}.json`);
  if (!existsSync(file)) {
    console.log(`pack ${p}: no ratings`);
    continue;
  }
  const ratings = new Map((JSON.parse(readFileSync(file, "utf8")) as { id: string; ratings: Record<string, number> }[]).map((r) => [r.id, r.ratings]));
  for (const q of pack) for (const ps of q.passages) {
    const r = ratings.get(q.id)?.[String(ps.n)];
    if (typeof r === "number") rating.set(`${q.id}|${ps.reference}`, r);
  }
}
const systems = Object.keys(Object.values(key)[0] ?? {});
for (const sys of systems) {
  const counts = [0, 0, 0];
  let rated = 0;
  let p5 = 0;
  let p5n = 0;
  let anyTwo = 0;
  let questions = 0;
  for (const [id, by] of Object.entries(key)) {
    const refs = by[sys] ?? [];
    const rs = refs.map((r) => rating.get(`${id}|${r}`)).filter((x): x is number => typeof x === "number");
    if (!rs.length) continue;
    questions++;
    for (const r of rs) counts[r]!++;
    rated += rs.length;
    for (const r of rs.slice(0, 5)) {
      p5n++;
      if (r === 2) p5++;
    }
    if (rs.includes(2)) anyTwo++;
  }
  const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
  console.log(
    `${sys}: ${questions} questions, ${rated} passages rated. Directly relevant ${pct(counts[2]!, rated)}, related ${pct(counts[1]!, rated)}, unrelated ${pct(counts[0]!, rated)}; mean ${((counts[1]! + 2 * counts[2]!) / Math.max(1, rated)).toFixed(2)} of 2; judges' precision@5 ${pct(p5, p5n)}; questions with a directly relevant passage ${pct(anyTwo, questions)}`,
  );
}
