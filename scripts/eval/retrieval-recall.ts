/**
 * Retrieval recall on the evaluation set, with no model and no cost: for each question, how many of its expected
 * passages are among the passages the app gives the model (retrieveScripture, the same call the app and the live
 * evaluation make), and whether a language question gets verified original-language words.
 *
 * The live evaluation (2026-11-29/30) found answers missing key passages (John 1:1 for "Does the Bible teach that
 * Jesus is God?", Galatians 5 for "How does the Holy Spirit help me grow?"): a model can only quote what it is given.
 *
 *   npx tsx --conditions=react-server scripts/eval/retrieval-recall.ts [--misses]
 */
import { formatReference, parseReference } from "@/lib/bible/reference";
import { routeQuestion } from "@/lib/biblical-ai/routing";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";
import { citesPassage, recallFigure } from "./eval-metrics";

const norm = (r: string) => {
  const ref = parseReference(r.replace(/^Psalms?\b/, "Psalm"));
  return ref ? formatReference(ref) : r;
};

const showMisses = process.argv.includes("--misses");
const byDepth: Record<string, { expected: number; found: number; questions: number; allFound: number }> = {};
const byCategory: Record<string, { expected: number; found: number }> = {};
let langQuestions = 0;
let langWithWords = 0;
for (const q of EVAL_QUESTIONS) {
  const areas = routeQuestion(q.question).areas;
  const r = retrieveScripture(q.question, { depth: q.depth, areas });
  const found = q.refs.filter((x) => citesPassage(r.references, norm(x)));
  const d = (byDepth[q.depth] ??= { expected: 0, found: 0, questions: 0, allFound: 0 });
  d.expected += q.refs.length;
  d.found += found.length;
  d.questions++;
  if (found.length === q.refs.length) d.allFound++;
  const c = (byCategory[q.category] ??= { expected: 0, found: 0 });
  c.expected += q.refs.length;
  c.found += found.length;
  if (q.category === "languages") {
    langQuestions++;
    if (r.words.length) langWithWords++;
  }
  if (showMisses && found.length < q.refs.length) console.log(`${q.id}: missing ${q.refs.filter((x) => !found.includes(x)).join(", ")} | got ${r.references.slice(0, 6).join(", ")}`);
}
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
const total = Object.values(byDepth).reduce((a, d) => ({ expected: a.expected + d.expected, found: a.found + d.found }), { expected: 0, found: 0 });
// The live-evaluation set (dev): tuned on, retrieval only with the planner off, keys written by an AI.
console.log(`Expected passages retrieved: ${recallFigure(total.found, total.expected, { set: "dev", exposure: "development (tuned on)", planner: "off", keys: "AI-authored" })}`);
for (const [k, d] of Object.entries(byDepth)) console.log(`  ${k}: ${pct(d.found, d.expected)} of passages; every expected passage retrieved for ${d.allFound} of ${d.questions} questions`);
for (const [k, c] of Object.entries(byCategory)) console.log(`  ${k}: ${pct(c.found, c.expected)}`);
console.log(`Language questions given verified original-language words: ${langWithWords} of ${langQuestions}`);
