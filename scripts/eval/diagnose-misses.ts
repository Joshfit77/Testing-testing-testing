/**
 * Why a retrieval set misses its expected passages (no model, no cost). For every expected passage not given to the
 * model, records: the rank of its best verse in full-text search; whether a curated topic lists it, and whether that
 * topic was matched; whether it is a cross reference of a passage given. Prints counts by cause and the cases.
 *
 *   npx tsx --conditions=react-server scripts/eval/diagnose-misses.ts --set dev [--cases]
 */
import { parseReference, formatReference } from "@/lib/bible/reference";
import { normalizeText, stem, expandStem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { matchTopics, rankTopics } from "@/lib/biblical-ai/topic-match";
import { crossReferences } from "@/server/bible/original-languages";
import { termWeight } from "@/server/bible/question-vocabulary";
import { scoreVerses, verseIds, documentFrequency } from "@/server/bible/verse-index";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { readFileSync } from "node:fs";
import path from "node:path";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";

// --set dev (default) | independent | blind: the frozen sets are diagnosed only for the final report.
const setName = process.argv.includes("--set") ? process.argv[process.argv.indexOf("--set") + 1]! : "dev";
type DCase = { id: string; category: string; question: string; depth: "quick" | "standard" | "deep"; refs: string[]; previous?: string[]; must?: string[] };
const SET: DCase[] =
  setName === "dev"
    ? EVAL_QUESTIONS.map((q) => ({ id: q.id, category: q.category, question: q.question, depth: q.depth, refs: q.refs }))
    : (JSON.parse(readFileSync(path.join(process.cwd(), "tests", "biblical-ai-eval", `${["blind", "blind2", "independent2", "blind3"].includes(setName) ? setName : "independent"}-2026-11-30.json`), "utf8")) as { id: string; area: string; question: string; depth: "quick" | "standard" | "deep"; passages: string[]; previous?: string[]; must: string[] }[]).map((c) => ({ id: c.id, category: c.area, question: c.question, depth: c.depth, refs: c.passages, previous: c.previous, must: c.must }));
const routingMisses: string[] = [];

const showCases = process.argv.includes("--cases");
const overlaps = (a: string, b: string) => {
  const ra = parseReference(a);
  const rb = parseReference(b);
  if (!ra || !rb) return false;
  const A = new Set(verseIds(ra));
  return verseIds(rb).some((n) => A.has(n));
};

const causes: Record<string, number> = {};
const lines: string[] = [];
let missedTotal = 0;
for (const q of SET) {
  const route = routeWithData(q.question, { previous: q.previous ?? [] });
  if (q.must && !q.must.every((m) => route.areas.includes(m as never))) routingMisses.push(`${q.id} must ${q.must.join("+")} got ${route.areas.join("+")}: ${q.question}`);
  const r = retrieveScripture(q.question, { depth: q.depth, areas: route.areas, previous: q.previous ?? [] });
  const given = r.references;
  const missed = q.refs.map((x) => x.replace(/^Psalms\b/, "Psalm")).filter((p) => !given.some((g) => overlaps(g, p)));
  if (!missed.length) continue;
  const matched = [...matchTopics(q.question, 3, termWeight), ...rankTopics(q.question, termWeight, () => "", 3)].map((m) => m.topic.id);
  // Plain BM25 ranking of all verses for the question (as the engine builds it, without follow-up context).
  const query = new Map<string, number>();
  for (const w of normalizeText(q.question).split(" ")) {
    if (w.length < 2 || STOP_WORDS.has(w)) continue;
    for (const [t, wt] of expandStem(stem(w), w)) if (documentFrequency(t)) query.set(t, Math.max(query.get(t) ?? 0, wt));
  }
  const sv = scoreVerses(query);
  const ranked = sv.touched.slice().sort((a, b) => sv.scores[b]! - sv.scores[a]!);
  const rankOf = new Map(ranked.map((n, i) => [n, i + 1]));
  for (const p of missed) {
    missedTotal++;
    const ids = verseIds(parseReference(p)!);
    const bestRank = Math.min(...ids.map((n) => rankOf.get(n) ?? Infinity));
    const inTopics = TOPICS.filter((t) => t.passages.some((tp) => overlaps(tp, p))).map((t) => t.id);
    const inMatched = inTopics.filter((t) => matched.includes(t));
    const xref = given.some((g) => {
      const gr = parseReference(g);
      return gr ? verseIds(gr).slice(0, 3).some((n) => crossReferencesOf(n).some((x) => overlaps(x, p))) : false;
    });
    const cause = inMatched.length
      ? "listed by a matched topic, cut by budget/ranking"
      : bestRank <= 30
        ? "search ranks it high (<=30), lost in assembly"
        : bestRank <= 300
          ? "search ranks it 31-300"
          : inTopics.length
            ? "listed by an unmatched topic; search misses it"
            : xref
              ? "cross reference of a given passage only"
              : Number.isFinite(bestRank)
                ? "search ranks it >300 (vocabulary gap)"
                : "no shared words at all (vocabulary gap)";
    causes[cause] = (causes[cause] ?? 0) + 1;
    lines.push(`${q.id} [${q.category}] ${p} — ${cause}; search rank ${Number.isFinite(bestRank) ? bestRank : "none"}; topics listing it: ${inTopics.slice(0, 3).join(",") || "-"}; matched: ${matched.join(",") || "-"}\n   Q: ${q.question}`);
  }
}

function crossReferencesOf(n: number): string[] {
  const r = verseIdsToRef(n);
  return crossReferences(r.bookId, r.chapter, r.verseStart!).map((x) => {
    const m = x.match(/^([1-3A-Z]{3}) (\d+):(\d+)(?:-(\d+):(\d+))?$/);
    return m ? formatReference({ bookId: m[1]!, chapter: Number(m[2]), verseStart: Number(m[3]), ...(m[4] && m[4] !== m[2] ? { chapterEnd: Number(m[4]) } : {}), ...(m[5] ? { verseEnd: Number(m[5]) } : {}) }) : "";
  });
}
import { refOf } from "@/server/bible/verse-index";
function verseIdsToRef(n: number) {
  return refOf(n);
}

console.log(`Missed passages: ${missedTotal}`);
for (const [c, n] of Object.entries(causes).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${c}`);
if (showCases) console.log(`\n${lines.join("\n")}`);
if (routingMisses.length) console.log(`\nRouting misses (${routingMisses.length}):\n${routingMisses.join("\n")}`);
