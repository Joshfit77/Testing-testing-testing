/**
 * Routing accuracy, measured locally (no AI call, no cost). Reports, for each case set, how often every area a good
 * answer needs was included ("recall"), and how many extra areas the router added outside the needed and acceptable
 * ones ("extra areas per question"), so accuracy is not bought by routing everything everywhere.
 *
 *   npx tsx --conditions=react-server scripts/eval/routing-accuracy.ts [--set dev|test|fresh|all] [--misses]
 *
 * The independent set (tests/biblical-ai-eval/routing-unseen.ts) is split by a fixed hash of each case id into a dev
 * half (used while improving the router) and a held-out test half (reported, never tuned on).
 */
import { routeQuestion } from "@/lib/biblical-ai/routing";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { ROUTING_CASES } from "../../tests/biblical-ai-eval/routing-cases";
import { UNSEEN_CASES, unseenSplit } from "../../tests/biblical-ai-eval/routing-unseen";
import { UNSEEN_CASES_2 } from "../../tests/biblical-ai-eval/routing-unseen-2";

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const set = arg("set") ?? "all";
const showMisses = process.argv.includes("--misses");
// --with-data: the app's routing (routeWithData: the learned router plus topic and original-language signals).
const withData = process.argv.includes("--with-data");

interface C {
  id: string;
  kind: string;
  question: string;
  previous?: string[];
  must: string[];
  ok?: string[];
}

function measure(name: string, cases: C[]) {
  const misses: string[] = [];
  let extra = 0;
  let areas = 0;
  let extraLanguages = 0;
  const byKind: Record<string, [number, number]> = {};
  for (const c of cases) {
    const r = (withData ? routeWithData : routeQuestion)(c.question, { previous: c.previous });
    const ok = c.must.every((m) => r.areas.includes(m as never));
    const k = (byKind[c.kind] ??= [0, 0]);
    k[1]++;
    if (ok) k[0]++;
    else misses.push(`${c.id} [${c.kind}] must ${c.must.join("+")} got ${r.areas.join("+")}: ${c.question}${c.previous ? `  (after: ${c.previous.at(-1)})` : ""}`);
    const extras = r.areas.filter((a) => !c.must.includes(a) && !(c.ok ?? []).includes(a));
    extra += extras.length;
    // Languages is the one area that adds retrieval (original-language words) and so input tokens.
    if (extras.includes("languages")) extraLanguages++;
    areas += r.areas.length;
  }
  const pass = cases.length - misses.length;
  console.log(`\n${name}: ${pass}/${cases.length} (${((100 * pass) / cases.length).toFixed(1)}%), areas per question ${(areas / cases.length).toFixed(2)}, extra areas per question ${(extra / cases.length).toFixed(2)}, languages added unneeded ${extraLanguages}`);
  for (const [k, [p, t]] of Object.entries(byKind)) console.log(`  ${k.padEnd(15)} ${p}/${t}`);
  if (showMisses) for (const m of misses) console.log(`  MISS ${m}`);
}

const split = unseenSplit();
if (set === "dev" || set === "all") measure("Independent set, dev half", split.dev);
if (set === "test" || set === "all") measure("Independent set, held-out test half", split.test);
// The second independent set: written after the router was built, never used for any change to it.
if (set === "fresh" || set === "all") measure("Second independent set (never tuned on)", UNSEEN_CASES_2);
if (set === "all") {
  measure("Independent set, all", UNSEEN_CASES);
  measure("Earlier routing cases (used while tuning)", ROUTING_CASES.map((c, i) => ({ ...c, id: `rc-${i}` })));
}
