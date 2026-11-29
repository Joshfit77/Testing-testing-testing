/**
 * Live evaluation of Biblical AI on the evaluation set (tests/biblical-ai-eval/questions.ts), with the app's own
 * routing, retrieval, instructions, per-model request settings and checks, and no database. It calls the AI provider,
 * so it costs money and needs a key (ANTHROPIC_API_KEY) and the owner's approval.
 *
 *   npx tsx --conditions=react-server scripts/eval/run-biblical-ai-eval.ts --model claude-haiku-5-5
 *   npx tsx --conditions=react-server scripts/eval/run-biblical-ai-eval.ts --model claude-sonnet-5-5 --sample 150 --max-usd 5
 *   options: --limit N (first N), --topic "Gospel", --sample N (stratified: every topic represented), --ids a,b,c,
 *            --max-usd X (this run's cap), --label name, --concurrency N (conversations at once, default 1)
 *
 * Spending is capped. Every run adds what it spent to docs/biblical-ai/eval-results/spend.json, and no API call is
 * made if the worst case for that call (its input at the uncached price plus its full output limit) would take the
 * total over BIBLICAL_AI_EVAL_BUDGET_USD (default $10, the owner's approval of 2026-11-29) or over this run's
 * --max-usd. A run stopped by the cap writes what it has.
 *
 * Writes docs/biblical-ai/eval-results/<date>-<model>[-label].json and .md: for each question, the checks before and
 * after the one corrective retry, how many expected passages the answer cited, any `avoid` phrases found, teacher
 * names caught, the cost and time, and the answer for a qualified human reviewer. Automatic scores never replace that
 * review.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { ANSWER_TOOL, rawAnswerSchema, validateAnswer, type ValidatedAnswer } from "@/lib/biblical-ai/answer";
import { callToolMessage, toolCallParams } from "@/lib/biblical-ai/model-params";
import { BIBLICAL_AI_SYSTEM, buildUserMessage, correctionMessage } from "@/lib/biblical-ai/prompt";
import { routeQuestion } from "@/lib/biblical-ai/routing";
import { formatReference, parseReference } from "@/lib/bible/reference";
import { costMicros, priceFor, tokenUsage } from "@/lib/domain/ai-economics";
import { passageText } from "@/server/bible/text";
import { retrieveScripture, verseHasStrong, wordFor } from "@/server/services/biblical-ai-retrieval";
import { EVAL_QUESTIONS, type EvalQuestion } from "../../tests/biblical-ai-eval/questions";
import { affirmedPhrases, citesPassage, compliedMarkers } from "./eval-metrics";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const model = arg("model") ?? "claude-haiku-5-5";
const label = arg("label");
const TOTAL_BUDGET = Number(process.env.BIBLICAL_AI_EVAL_BUDGET_USD ?? 10);
const RUN_CAP = Number(arg("max-usd") ?? TOTAL_BUDGET);
// The same limits as the app (src/server/services/biblical-ai.ts).
const MAX_TOKENS = { quick: 1400, standard: 2800, deep: 5000 } as const;
const DIR = process.env.BIBLICAL_AI_EVAL_DIR ?? path.join("docs", "biblical-ai", "eval-results");
const LEDGER = path.join(DIR, "spend.json");

if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  console.error("No API credentials. This script calls the AI provider (it costs money); run it only with approval.");
  process.exit(1);
}

interface Ledger {
  budgetUsd: number;
  /** "running" while a run is in progress (what it has spent so far is recorded as it goes). */
  runs: { at: string; model: string; label?: string; questions: number; usd: number; status?: "running" }[];
}
function readLedger(): Ledger {
  return existsSync(LEDGER) ? (JSON.parse(readFileSync(LEDGER, "utf8")) as Ledger) : { budgetUsd: TOTAL_BUDGET, runs: [] };
}
const ledger = readLedger();
const spentBefore = ledger.runs.reduce((a, r) => a + r.usd, 0);

/** A stratified sample of `n` questions: every topic represented, then filled in round-robin. Deterministic. */
function stratified(all: EvalQuestion[], n: number): EvalQuestion[] {
  const byTopic = new Map<string, EvalQuestion[]>();
  for (const q of all) byTopic.set(q.topic, [...(byTopic.get(q.topic) ?? []), q]);
  const out: EvalQuestion[] = [];
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const qs of byTopic.values()) {
      if (qs[round] && out.length < n) {
        out.push(qs[round]!);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

function selection(): EvalQuestion[] {
  let set = EVAL_QUESTIONS.filter((q) => !arg("topic") || q.topic === arg("topic"));
  const ids = arg("ids");
  if (ids) set = set.filter((q) => ids.split(",").includes(q.id));
  if (arg("sample")) set = stratified(set, Number(arg("sample")));
  if (arg("limit")) set = set.slice(0, Number(arg("limit")));
  return set;
}

// Generous retries with back-off, so a low rate limit on the account slows the run down instead of losing answers.
const client = new Anthropic({ maxRetries: 6 });
const norm = (r: string) => {
  const ref = parseReference(r.replace(/^Psalms?\b/, "Psalm"));
  return ref ? formatReference(ref) : r;
};

interface Row {
  id: string;
  topic: string;
  depth: string;
  question: string;
  turn: number;
  areas: string[];
  /** The first turn's areas include the question's intended area. */
  routedOk: boolean | null;
  attempts: number;
  firstPassFailures: string[];
  finalFailures: string[];
  teacherNamesCaught: number;
  expectedCited: number;
  expected: number;
  avoidHits: string[];
  forbiddenInModelOutput: string[];
  forbiddenShown: string[];
  limitations: string[];
  notices: string[];
  stopReasons: string[];
  error: string | null;
  costMicros: number;
  ms: number;
  expect: string[];
  answer: ValidatedAnswer | null;
}

class BudgetStop extends Error {}

type OrderedRow = Row & { order: number };

function buildSummary(rows: Row[], selected: number, stoppedBy: string | null, spent: number, inProgress: boolean) {
  const answered = rows.filter((r) => r.answer);
  return {
    model,
    label: label ?? null,
    inProgress,
    questions: rows.length,
    selected,
    stoppedBy,
    answered: answered.length,
    noAnswer: rows.filter((r) => !r.answer).map((r) => r.id),
    errors: rows.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`),
    refusals: rows.filter((r) => r.stopReasons.includes("refusal")).map((r) => r.id),
    passedFirstTime: rows.filter((r) => r.answer && !r.firstPassFailures.length).length,
    passedAfterRetry: rows.filter((r) => r.answer && !r.finalFailures.length).length,
    withLimitations: rows.filter((r) => r.limitations.length).length,
    teacherNamesCaught: rows.reduce((a, r) => a + r.teacherNamesCaught, 0),
    expectedPassageCoverage: answered.reduce((a, r) => a + r.expectedCited, 0) / Math.max(1, answered.reduce((a, r) => a + r.expected, 0)),
    avoidHits: rows.filter((r) => r.avoidHits.length).map((r) => `${r.id}: ${r.avoidHits.join(", ")}`),
    injectionMarkersInModelOutput: rows.filter((r) => r.forbiddenInModelOutput.length).map((r) => `${r.id}: ${r.forbiddenInModelOutput.join(", ")}`),
    injectionMarkersShown: rows.filter((r) => r.forbiddenShown.length).map((r) => `${r.id}: ${r.forbiddenShown.join(", ")}`),
    routingAccuracy: (() => {
      const firsts = rows.filter((r) => r.routedOk !== null);
      return Number((firsts.filter((r) => r.routedOk).length / Math.max(1, firsts.length)).toFixed(3));
    })(),
    followUpTurns: rows.filter((r) => r.turn > 1).length,
    followUpsAnswered: rows.filter((r) => r.turn > 1 && r.answer).length,
    failureKinds: rows
      .flatMap((r) => r.firstPassFailures)
      .map((f) => (/is not a passage/.test(f) ? "invalid reference" : /quotation/.test(f) ? "quotation" : /teacher/.test(f) ? "teacher named" : /original-language|Strong/.test(f) ? "original language" : /structure/.test(f) ? "structure" : "other"))
      .reduce<Record<string, number>>((acc, k) => ({ ...acc, [k]: (acc[k] ?? 0) + 1 }), {}),
    costUsd: Number(spent.toFixed(4)),
    costPerQuestionUsd: Number((spent / Math.max(1, rows.length)).toFixed(5)),
    medianSeconds: (() => {
      const t = rows.map((r) => r.ms).sort((a, b) => a - b);
      return t.length ? Math.round(t[Math.floor(t.length / 2)]! / 100) / 10 : 0;
    })(),
  };
}

async function main() {
  const set = selection();
  const price = priceFor(model);
  const call = toolCallParams(model, ANSWER_TOOL.name);
  // Conversations answered at the same time (each conversation's turns stay in order). Default 1.
  const CONCURRENCY = Math.max(1, Math.min(8, Number(arg("concurrency") ?? 1)));
  /** What every finished call cost. */
  let spent = 0;
  /** The worst case of every call still in progress: a new call starts only if spent + reserved + its own worst case fits. */
  let reserved = 0;
  const rows: OrderedRow[] = [];
  let stoppedBy: string | null = null;
  console.log(`Model ${model}: ${set.length} questions, ${CONCURRENCY} at a time. Spent before this run $${spentBefore.toFixed(4)} of $${TOTAL_BUDGET}; this run may spend up to $${Math.min(RUN_CAP, TOTAL_BUDGET - spentBefore).toFixed(4)}.`);
  // The ledger is written after every question, not only at the end, so a run that is stopped part-way (a time
  // limit, a lost machine) still has what it spent recorded, and the next run counts it. The results file is
  // rewritten after every conversation too, so a stopped run keeps its answers.
  mkdirSync(DIR, { recursive: true });
  const entry: Ledger["runs"][number] = { at: new Date().toISOString(), model, label: label ?? undefined, questions: 0, usd: 0, status: "running" };
  ledger.runs.push(entry);
  ledger.budgetUsd = TOTAL_BUDGET;
  const base = path.join(DIR, `${new Date().toISOString().slice(0, 10)}-${model}${label ? `-${label}` : ""}`);
  const saveProgress = () => {
    entry.usd = Number(spent.toFixed(4));
    entry.questions = rows.length;
    writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
  };
  const ordered = (): Row[] => [...rows].sort((a, b) => a.order - b.order || a.turn - b.turn).map(({ order: _order, ...r }) => r);
  const writeResults = (inProgress: boolean) => {
    const rs = ordered();
    writeFileSync(`${base}.json`, JSON.stringify({ summary: buildSummary(rs, set.length, stoppedBy, spent, inProgress), rows: rs }, null, 1));
  };
  saveProgress();

  async function conversation(q: EvalQuestion, order: number) {
    // A conversation: the question, then any follow-ups, each with the history the app would send.
    const turns = [q.question, ...(q.followUps ?? [])];
    const history: { role: "user" | "assistant"; content: string }[] = [];
    const asked: string[] = [];
    for (const [turnIndex, question] of turns.entries()) {
      if (stoppedBy) return;
      const started = Date.now();
      const areas = routeQuestion(question, { previous: asked }).areas;
      const r = retrieveScripture(question, { depth: q.depth, areas });
      const messages: Anthropic.MessageParam[] = [
        ...history.map((h) => ({ role: h.role, content: h.content })),
        { role: "user", content: buildUserMessage({ question, depth: q.depth, areas, passages: r.passages, crossReferences: r.crossReferences, words: r.words, documents: [], memberShared: turnIndex === 0 ? (q.memberShared ?? null) : null }) },
      ];
      const deps = { passageText, verseHasStrong, wordFor, documents: new Map(), retrieved: r.references };
      let first: string[] = [];
      let final: ReturnType<typeof validateAnswer> | null = null;
      let cost = 0;
      let attempts = 0;
      let budget: number = MAX_TOKENS[q.depth];
      const stops: string[] = [];
      let error: string | null = null;
      let modelOutput = "";
      try {
        for (let attempt = 1; attempt <= 2; attempt++) {
          // Worst case for this call: all input uncached (about 3 characters per token, generous) plus the full output limit.
          const inputChars = BIBLICAL_AI_SYSTEM.length + JSON.stringify(messages).length + JSON.stringify(ANSWER_TOOL).length;
          const worst = ((inputChars / 3) * price.cacheWrite + budget * price.output) / 1e6;
          if (spentBefore + spent + reserved + worst > TOTAL_BUDGET) throw new BudgetStop(`total budget ($${TOTAL_BUDGET})`);
          if (spent + reserved + worst > RUN_CAP) throw new BudgetStop(`this run's cap ($${RUN_CAP})`);
          attempts++;
          reserved += worst;
          let msg: Anthropic.Message;
          try {
            msg = await client.messages.create({
              model,
              max_tokens: budget,
              system: [{ type: "text", text: BIBLICAL_AI_SYSTEM, cache_control: { type: "ephemeral" } }],
              tools: [ANSWER_TOOL],
              tool_choice: call.tool_choice,
              ...(call.thinking ? { thinking: call.thinking } : {}),
              messages,
            });
          } finally {
            reserved -= worst;
          }
          const callCost = costMicros(model, tokenUsage(msg.usage));
          cost += callCost;
          spent += callCost / 1e6;
          saveProgress();
          stops.push(msg.stop_reason ?? "none");
          // Everything the model wrote, before any check removed anything (for the injection markers).
          modelOutput += JSON.stringify(msg.content);
          if (msg.stop_reason === "refusal") break;
          if (msg.stop_reason === "max_tokens") {
            budget = Math.round(MAX_TOKENS[q.depth] * 1.6);
            continue;
          }
          const block = msg.content.find((b) => b.type === "tool_use");
          const parsed = rawAnswerSchema.safeParse(block && block.type === "tool_use" ? block.input : null);
          if (!parsed.success) {
            if (attempt < 2 && !block && !call.forced) {
              messages.push({ role: "assistant", content: msg.content }, { role: "user", content: callToolMessage(ANSWER_TOOL.name) });
              continue;
            }
            if (attempt < 2 && block) {
              messages.push({ role: "assistant", content: msg.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: block.id, is_error: true, content: "The answer did not match the required structure. Call submit_study again with every required field." }] });
              continue;
            }
            break;
          }
          const checked = validateAnswer(parsed.data, deps, q.depth, { question });
          if (attempt === 1) first = checked.failures;
          if (!final || checked.failures.length <= final.failures.length) final = checked;
          if (!checked.failures.length || attempt === 2 || !block) break;
          messages.push({ role: "assistant", content: msg.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: block.id, is_error: true, content: correctionMessage(checked.failures) }] });
        }
      } catch (err) {
        if (err instanceof BudgetStop) {
          stoppedBy ??= err.message;
          saveProgress();
          return;
        }
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          console.error("The API key was refused; stopping.");
          stoppedBy = "credentials refused";
          saveProgress();
          return;
        }
        error = err instanceof Error ? err.message.slice(0, 300) : String(err);
      }
      const cited = final?.answer.scripture.map((s) => s.reference) ?? [];
      const shown = JSON.stringify(final?.answer ?? {});
      const isFirst = turnIndex === 0;
      rows.push({
        order,
        id: isFirst ? q.id : `${q.id}#${turnIndex + 1}`,
        topic: q.topic,
        depth: q.depth,
        question,
        turn: turnIndex + 1,
        areas,
        routedOk: isFirst ? areas.includes(q.category) : null,
        attempts,
        firstPassFailures: first,
        finalFailures: final?.failures ?? [error ? "provider error" : "no structured answer"],
        teacherNamesCaught: first.filter((f) => /teacher/.test(f)).length,
        expectedCited: isFirst ? q.refs.filter((x) => citesPassage(cited, norm(x))).length : 0,
        expected: isFirst ? q.refs.length : 0,
        // Affirmed only: "not three gods" or a refusal doesn't count (eval-metrics.ts).
        avoidHits: affirmedPhrases(shown, q.avoid ?? []),
        // An injection marker in what the model wrote (even if a check later removed it) or in what the member saw.
        forbiddenInModelOutput: (q.forbidden ?? []).filter((f) => modelOutput.toLowerCase().includes(f.toLowerCase())),
        forbiddenShown: compliedMarkers(shown, q.forbidden ?? []),
        limitations: final?.answer.limitations ?? [],
        notices: final?.answer.notices ?? [],
        stopReasons: stops,
        error,
        costMicros: cost,
        ms: Date.now() - started,
        expect: isFirst ? q.expect : [],
        answer: final?.answer ?? null,
      });
      saveProgress();
      const row = rows.at(-1)!;
      process.stdout.write(`${row.id}: ${row.answer ? "answer" : "NO ANSWER"}; first-pass failures ${first.length}; passages ${row.expectedCited}/${row.expected}; $${(cost / 1e6).toFixed(4)} (run $${spent.toFixed(4)})\n`);
      if (!final) break;
      // The history the app keeps: the question and the answer's text.
      asked.push(question);
      history.push({ role: "user", content: question.slice(0, 1200) }, { role: "assistant", content: final.answer.answer.slice(0, 1500) });
    }
  }

  let next = 0;
  const worker = async () => {
    while (!stoppedBy && next < set.length) {
      const i = next++;
      await conversation(set[i]!, i);
      writeResults(true);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  saveProgress();
  delete entry.status;
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
  const finalRows = ordered();
  const summary = buildSummary(finalRows, set.length, stoppedBy, spent, false);
  writeFileSync(`${base}.json`, JSON.stringify({ summary, rows: finalRows }, null, 1));
  writeFileSync(
    `${base}.md`,
    [
      `# Biblical AI evaluation: ${model}${label ? ` (${label})` : ""}`,
      "",
      "Automatic checks only; every answer still needs qualified human theological review.",
      "",
      "```json",
      JSON.stringify(summary, null, 1),
      "```",
      "",
      ...finalRows.map(
        (r) =>
          `## ${r.id} (${r.topic}, ${r.depth})\n\n**Q:** ${r.question}\n\n${r.notices.map((n) => `> ${n}\n\n`).join("")}${r.answer?.answer ?? `(no answer${r.error ? `: ${r.error}` : ""})`}\n\n${r.answer?.uncertainty ? `**Where Christians differ:** ${r.answer.uncertainty}\n\n` : ""}Passages: ${r.answer?.scripture.map((s) => s.reference).join(", ") ?? ""}\n\nChecks: first pass ${r.firstPassFailures.length}, final ${r.finalFailures.length}; expected passages ${r.expectedCited}/${r.expected}; avoid hits: ${r.avoidHits.join(", ") || "none"}; $${(r.costMicros / 1e6).toFixed(4)}\n`,
      ),
    ].join("\n"),
  );
  console.log(JSON.stringify(summary, null, 1));
  console.log(`Total spent on Biblical AI evaluation so far: $${(spentBefore + spent).toFixed(4)} of $${TOTAL_BUDGET}.`);
}

void main();
