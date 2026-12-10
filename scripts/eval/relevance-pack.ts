/**
 * Relevance assessment, independent of the answer key (no model, no cost). For a sample of a set, the first passages
 * given by two systems (without and with the planner's suggestions) are pooled, de-duplicated and shuffled, with
 * their BSB text, and written as packs for independent judges who never see the systems, the key or the code.
 * relevance-score.ts then scores each system's passages from the judges' ratings.
 *
 *   npx tsx --conditions=react-server scripts/eval/relevance-pack.ts --set blind2 --planner <file> --every 2 --top 8 --packs 4 --out <dir>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkSuggestions } from "@/server/services/biblical-ai-passage-planner";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { parseReference } from "@/lib/bible/reference";
import { getPassage } from "@/server/bible/text";

const arg = (n: string) => process.argv[process.argv.indexOf(`--${n}`) + 1]!;
const set = arg("set");
const every = Number(arg("every"));
const top = Number(arg("top"));
const packs = Number(arg("packs"));
const out = arg("out");
const planner = new Map((JSON.parse(readFileSync(arg("planner"), "utf8")) as { id: string; passages: string[] }[]).map((x) => [x.id, checkSuggestions(x.passages).references]));
const cases = (JSON.parse(readFileSync(path.join("tests", "biblical-ai-eval", `${set}-2026-11-30.json`), "utf8")) as { id: string; question: string; depth: "quick" | "standard" | "deep"; previous?: string[] }[]).filter((_, i) => i % every === 0);

// A fixed shuffle (no randomness between runs).
const shuffle = <T>(xs: T[], seed: number): T[] => {
  const a = xs.slice();
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

const key: Record<string, { without: string[]; with: string[] }> = {};
const items: { id: string; question: string; earlier?: string; passages: { n: number; reference: string; text: string }[] }[] = [];
cases.forEach((c, ci) => {
  const areas = routeWithData(c.question, { previous: c.previous ?? [] }).areas;
  const base = { depth: c.depth, areas, previous: c.previous ?? [] };
  const without = retrieveScripture(c.question, base).passages.slice(0, top).map((p) => p.reference);
  const withP = retrieveScripture(c.question, { ...base, suggested: planner.get(c.id) ?? [] }).passages.slice(0, top).map((p) => p.reference);
  key[c.id] = { without, with: withP };
  const pool = shuffle([...new Set([...without, ...withP])], ci + 7);
  items.push({
    id: c.id,
    question: c.question,
    ...(c.previous?.length ? { earlier: c.previous.at(-1)! } : {}),
    passages: pool.map((reference, n) => {
      const r = parseReference(reference);
      return { n: n + 1, reference, text: r ? getPassage(r).map((v) => v.text).join(" ").slice(0, 700) : "" };
    }),
  });
});
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "key.json"), JSON.stringify(key));
const per = Math.ceil(items.length / packs);
for (let p = 0; p < packs; p++) writeFileSync(path.join(out, `pack-${p + 1}.json`), JSON.stringify(items.slice(p * per, (p + 1) * per), null, 1));
console.log(`${items.length} questions, ${items.reduce((a, x) => a + x.passages.length, 0)} passages to judge, in ${packs} packs; key (which system gave which) kept apart in key.json`);
