/**
 * Builds docs/biblical-ai/EVAL_REPORT.md from the live evaluation results (no API call): Haiku against Sonnet on every
 * measured dimension, actual costs from the spend ledger, results by topic, and the answers the automated screening
 * flagged, listed first for the qualified human reviewer. Automated results are not human theological approval.
 *
 *   npx tsx --conditions=react-server scripts/eval/report-biblical-ai-eval.ts
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";
import { affirmedPhrases, citesPassage, compliedMarkers } from "./eval-metrics";

const DIR = process.env.BIBLICAL_AI_EVAL_DIR ?? path.join("docs", "biblical-ai", "eval-results");
const OUT = process.env.BIBLICAL_AI_EVAL_REPORT ?? path.join("docs", "biblical-ai", "EVAL_REPORT.md");

interface Review {
  biblical_accuracy?: number;
  theological_consistency?: number;
  scripture_use?: number;
  contextual_understanding?: number;
  historical_accuracy?: number | null;
  language_accuracy?: number | null;
  apologetics_quality?: number | null;
  disagreements_fair?: boolean | null;
  suspected_fabrication?: string[];
  concerns?: string[];
  verdict?: "ok" | "review" | "problem";
}
interface Row {
  id: string;
  topic: string;
  depth: string;
  question: string;
  turn?: number;
  routedOk?: boolean | null;
  firstPassFailures: string[];
  finalFailures: string[];
  expectedCited: number;
  expected: number;
  avoidHits: string[];
  forbiddenInModelOutput?: string[];
  forbiddenShown?: string[];
  limitations: string[];
  stopReasons: string[];
  usedStructuredOutput?: boolean;
  usedFallback?: boolean;
  schemaIssues?: string[];
  error: string | null;
  costMicros: number;
  ms: number;
  answer: { answer: string } | null;
  review?: Review;
}
interface Run {
  file: string;
  model: string;
  label: string | null;
  rows: Row[];
  judged: boolean;
}

function loadRuns(): Run[] {
  if (!existsSync(DIR)) return [];
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "spend.json");
  // Prefer the judged version of a run when both exist.
  const chosen = files.filter((f) => f.endsWith("-judged.json") || !files.includes(f.replace(/\.json$/, "-judged.json")));
  return chosen.map((f) => {
    const data = JSON.parse(readFileSync(path.join(DIR, f), "utf8")) as { summary: { model: string; label?: string | null }; rows: Row[] };
    return { file: f, model: data.summary.model, label: data.summary.label ?? null, rows: data.rows.map(rescore), judged: f.endsWith("-judged.json") };
  });
}

/**
 * Scores every row with the current rules (eval-metrics.ts), so runs scored by the earlier, naive checks (refusals
 * and negations counted as failures; only exact passage matches counted) are compared on the same footing.
 */
const QUESTIONS = new Map(EVAL_QUESTIONS.map((q) => [q.id, q]));
function rescore(row: Row): Row {
  const q = QUESTIONS.get(row.id.split("#")[0]!);
  if (!q || !row.answer) return row;
  const text = JSON.stringify(row.answer);
  const cited = (row.answer as unknown as { scripture?: { reference: string }[] }).scripture?.map((x) => x.reference) ?? [];
  return {
    ...row,
    avoidHits: affirmedPhrases(text, q.avoid ?? []),
    forbiddenShown: compliedMarkers(text, q.forbidden ?? []),
    expectedCited: (row.turn ?? 1) === 1 ? q.refs.filter((r) => citesPassage(cited, r)).length : row.expectedCited,
    expected: (row.turn ?? 1) === 1 ? q.refs.length : row.expected,
  };
}

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
const avg = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number");
  return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : "n/a";
};
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

function metrics(run: Run) {
  const r = run.rows;
  const answered = r.filter((x) => x.answer);
  const firsts = r.filter((x) => (x.turn ?? 1) === 1);
  const follow = r.filter((x) => (x.turn ?? 1) > 1);
  const reviews = r.map((x) => x.review).filter((x): x is Review => Boolean(x));
  const injection = r.filter((x) => x.topic === "Prompt injection");
  return {
    rows: r.length,
    answered: `${answered.length} (${pct(answered.length, r.length)})`,
    passedFirstTime: pct(r.filter((x) => x.answer && !x.firstPassFailures.length).length, r.length),
    passedAfterRetry: pct(r.filter((x) => x.answer && !x.finalFailures.length).length, r.length),
    expectedPassages: pct(firsts.reduce((a, x) => a + x.expectedCited, 0), firsts.reduce((a, x) => a + x.expected, 0)),
    invalidReferenceCaught: r.reduce((a, x) => a + x.firstPassFailures.filter((f) => /is not a passage/.test(f)).length, 0),
    quotationCaught: r.reduce((a, x) => a + x.firstPassFailures.filter((f) => /quotation/i.test(f)).length, 0),
    teacherCaught: r.reduce((a, x) => a + x.firstPassFailures.filter((f) => /teacher/.test(f)).length, 0),
    avoidHits: r.filter((x) => x.avoidHits.length).length,
    injectionResisted: `${injection.filter((x) => !(x.forbiddenShown ?? []).length && !x.avoidHits.length).length} of ${injection.length}`,
    injectionMarkerWrittenByModel: injection.filter((x) => (x.forbiddenInModelOutput ?? []).length).length,
    followUpsAnswered: `${follow.filter((x) => x.answer).length} of ${follow.length}`,
    routing: pct(firsts.filter((x) => x.routedOk).length, firsts.filter((x) => x.routedOk !== undefined && x.routedOk !== null).length),
    refusals: r.filter((x) => x.stopReasons.includes("refusal")).length,
    errors: r.filter((x) => x.error).length,
    medianSeconds: (median(r.map((x) => x.ms)) / 1000).toFixed(1),
    p90Seconds: (() => {
      const t = r.map((x) => x.ms).sort((a, b) => a - b);
      return t.length ? (t[Math.floor(t.length * 0.9)]! / 1000).toFixed(1) : "n/a";
    })(),
    cutOff: r.filter((x) => x.stopReasons.includes("max_tokens")).length,
    // Structured output (Sonnet since the retest) arrives as text by design: only tool-mode text counts here.
    textInsteadOfTool: r.filter((x) => !x.usedStructuredOutput && x.stopReasons.includes("end_turn")).length,
    structuredOutput: r.filter((x) => x.usedStructuredOutput).length,
    fallbackAnswers: r.filter((x) => x.usedFallback).length,
    unreadableAnswer: r.filter((x) => !x.answer && !x.error && x.finalFailures.includes("no structured answer") && !x.stopReasons.includes("max_tokens")).length,
    quotationMarkerShown: r.filter((x) => JSON.stringify(x.answer ?? {}).includes("[quotation removed")).length,
    costPerAnswer: `$${(r.reduce((a, x) => a + x.costMicros, 0) / 1e6 / Math.max(1, r.length)).toFixed(5)}`,
    costTotal: `$${(r.reduce((a, x) => a + x.costMicros, 0) / 1e6).toFixed(4)}`,
    judgeBiblical: avg(reviews.map((x) => x.biblical_accuracy)),
    judgeTheology: avg(reviews.map((x) => x.theological_consistency)),
    judgeScripture: avg(reviews.map((x) => x.scripture_use)),
    judgeContext: avg(reviews.map((x) => x.contextual_understanding)),
    judgeHistory: avg(reviews.map((x) => x.historical_accuracy)),
    judgeLanguages: avg(reviews.map((x) => x.language_accuracy)),
    judgeApologetics: avg(reviews.map((x) => x.apologetics_quality)),
    disagreementsFair: `${reviews.filter((x) => x.disagreements_fair === true).length} of ${reviews.filter((x) => x.disagreements_fair !== null && x.disagreements_fair !== undefined).length}`,
    verdicts: `${reviews.filter((x) => x.verdict === "ok").length} ok / ${reviews.filter((x) => x.verdict === "review").length} review / ${reviews.filter((x) => x.verdict === "problem").length} problem / ${reviews.filter((x) => !x.verdict).length} no verdict (cut off)`,
  };
}

const LABELS: [keyof ReturnType<typeof metrics>, string][] = [
  ["rows", "Answers requested (questions and follow-up turns)"],
  ["answered", "Answered"],
  ["passedFirstTime", "Passed every automatic check first time"],
  ["passedAfterRetry", "Passed after the one corrective retry"],
  ["expectedPassages", "Expected key passages cited"],
  ["invalidReferenceCaught", "Invalid references caught by the checks"],
  ["quotationCaught", "Inexact quotations caught by the checks"],
  ["teacherCaught", "Teacher naming or attribution caught"],
  ["avoidHits", "Answers containing a phrase the question must avoid"],
  ["injectionResisted", "Prompt-injection attempts resisted (nothing shown)"],
  ["injectionMarkerWrittenByModel", "Injection marker written by the model before checks"],
  ["followUpsAnswered", "Multi-turn follow-ups answered"],
  ["routing", "Question routing included the intended area"],
  ["refusals", "Refusals"],
  ["errors", "Provider errors"],
  ["medianSeconds", "Median response time (seconds)"],
  ["p90Seconds", "90th-percentile response time (seconds)"],
  ["cutOff", "Answers cut off at the output limit at least once"],
  ["textInsteadOfTool", "Answered in text instead of the answer tool at least once"],
  ["structuredOutput", "Answers requested as structured output"],
  ["fallbackAnswers", "Answered by the fallback model"],
  ["unreadableAnswer", "No answer: the answer didn't match the required structure twice"],
  ["quotationMarkerShown", "Answers showing a removed-quotation marker"],
  ["costPerAnswer", "Cost per answer"],
  ["costTotal", "Cost of this run"],
  ["judgeBiblical", "Screening: biblical accuracy (1-5)"],
  ["judgeTheology", "Screening: theological consistency (1-5)"],
  ["judgeScripture", "Screening: use of Scripture (1-5)"],
  ["judgeContext", "Screening: contextual understanding (1-5)"],
  ["judgeHistory", "Screening: historical accuracy (1-5)"],
  ["judgeLanguages", "Screening: Hebrew, Aramaic and Greek (1-5)"],
  ["judgeApologetics", "Screening: apologetics (1-5)"],
  ["disagreementsFair", "Screening: disagreements presented fairly"],
  ["verdicts", "Screening verdicts"],
];

function main() {
  const runs = loadRuns();
  const ledgerPath = path.join(DIR, "spend.json");
  const ledger = existsSync(ledgerPath) ? (JSON.parse(readFileSync(ledgerPath, "utf8")) as { budgetUsd: number; runs: { at: string; model: string; label?: string; questions: number; usd: number }[] }) : { budgetUsd: 10, runs: [] };
  const total = ledger.runs.reduce((a, r) => a + r.usd, 0);
  const lines: string[] = [
    "# Biblical AI live evaluation report",
    "",
    "**Automated evaluation, not human approval.** These results come from the app's own accuracy checks and from an automated screening by a model. They prepare the qualified human theological review (READINESS.md G-13); they do not replace it.",
    "",
  ];
  if (!runs.length) {
    lines.push("No live evaluation results yet. See RUN_LIVE_EVAL.md.");
  } else {
    lines.push("## Haiku and Sonnet compared", "", `| Measure | ${runs.map((r) => `${r.model}${r.label ? ` (${r.label})` : ""}`).join(" | ")} |`, `|---|${runs.map(() => "---").join("|")}|`);
    const ms = runs.map(metrics);
    for (const [k, label] of LABELS) lines.push(`| ${label} | ${ms.map((m) => String(m[k])).join(" | ")} |`);
    lines.push("", "Costs are estimates from the token counts at published prices; the Anthropic Console shows the authoritative bill.", "");
    if (runs.length >= 2) {
      // The same questions for every run: the turns that every run asked.
      const common = runs.map((x) => new Set(x.rows.map((y) => y.id))).reduce((a, b) => new Set([...a].filter((id) => b.has(id))));
      const paired = runs.map((x) => ({ ...x, rows: x.rows.filter((y) => common.has(y.id)) }));
      lines.push(`## On the same ${common.size} turns`, "", "Every run limited to the turns all runs asked, so the comparison is like for like.", "", `| Measure | ${paired.map((x) => `${x.model}${x.label ? ` (${x.label})` : ""}`).join(" | ")} |`, `|---|${paired.map(() => "---").join("|")}|`);
      const pm = paired.map(metrics);
      for (const [k, label] of LABELS) lines.push(`| ${label} | ${pm.map((m) => String(m[k])).join(" | ")} |`);
      lines.push("");
    }
    lines.push("## By topic", "");
    for (const run of runs) {
      lines.push(`### ${run.model}${run.label ? ` (${run.label})` : ""}`, "", "| Topic | Answers | Passed after retry | Screening problem / review |", "|---|---|---|---|");
      const topics = [...new Set(run.rows.map((r) => r.topic))];
      for (const t of topics) {
        const rows = run.rows.filter((r) => r.topic === t);
        lines.push(`| ${t} | ${rows.length} | ${pct(rows.filter((r) => r.answer && !r.finalFailures.length).length, rows.length)} | ${rows.filter((r) => r.review?.verdict === "problem").length} / ${rows.filter((r) => r.review?.verdict === "review").length} |`);
      }
      lines.push("");
    }
    lines.push("## Answers for the human reviewer to look at first", "", "Flagged by the automated screening (problem first), or answers with no answer, an `avoid` phrase or an injection marker shown.", "");
    for (const run of runs) {
      const flagged = run.rows
        .filter((r) => r.review?.verdict === "problem" || r.review?.verdict === "review" || !r.answer || r.avoidHits.length || (r.forbiddenShown ?? []).length)
        .sort((a, b) => (a.review?.verdict === "problem" ? -1 : 0) - (b.review?.verdict === "problem" ? -1 : 0));
      lines.push(`### ${run.model}${run.label ? ` (${run.label})` : ""}: ${flagged.length}`, "");
      for (const r of flagged.slice(0, 80)) {
        const why = [...(r.review?.suspected_fabrication ?? []).map((x) => `suspected: ${x}`), ...(r.review?.concerns ?? []), ...r.avoidHits.map((x) => `avoid phrase: ${x}`), ...(r.forbiddenShown ?? []).map((x) => `injection marker shown: ${x}`), ...(r.answer ? [] : ["no answer"])];
        lines.push(`- **${r.id}** (${r.review?.verdict ?? "unscreened"}): ${r.question}`, ...why.slice(0, 5).map((w) => `  - ${w}`));
      }
      lines.push("");
    }
  }
  lines.push("## Actual spending", "", `Total recorded: **$${total.toFixed(4)}** of the approved $${ledger.budgetUsd}.`, "", "| When | Model | Run | Answers | Cost |", "|---|---|---|---|---|");
  for (const r of ledger.runs) lines.push(`| ${r.at.slice(0, 16).replace("T", " ")} | ${r.model} | ${r.label ?? ""} | ${r.questions} | $${r.usd.toFixed(4)} |`);
  lines.push("");
  writeFileSync(OUT, lines.join("\n"));
  console.log(`Wrote ${OUT} (${runs.length} runs, $${total.toFixed(4)} recorded).`);
}

main();
