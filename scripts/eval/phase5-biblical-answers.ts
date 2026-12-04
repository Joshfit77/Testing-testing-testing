/**
 * Phase 5: Biblical AI answers for a Phase 5 question set, through the app's own routing, retrieval, instructions,
 * answer request and checks, with no database.
 *
 * Stand-in mode (the default; free): a local scripted stand-in replaces the provider (scripts/ai-eval/mock-api.ts,
 * answering with the preview's labelled sample prose over the passages the app really retrieved). Nothing leaves the
 * machine. It proves the harness end to end and measures what does not need a model: the request the app would send
 * (its size, the passages and words in it, the model the app would choose), and that every item runs. Its answers are
 * SIMULATED and say so; no result of a stand-in run is a measure of answer quality.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-biblical-answers.ts --set development --label standin
 *
 * Live mode needs the founder's written approval of a spending cap first (docs/phase-5/LIVE-EVALUATION-PROPOSAL.md).
 * It reads the key from AI_EVAL_ANTHROPIC_API_KEY only and never writes it anywhere:
 *
 *   AI_EVAL_ANTHROPIC_API_KEY=… npx tsx --conditions=react-server scripts/eval/phase5-biblical-answers.ts \
 *     --set development --label pilot --live --stage B --confirm-spend --max-usd 4
 *
 * Before every live call the worst that call can cost (input at the uncached price, the full output limit) is added to
 * what this run has spent; the call is not sent if that could pass --max-usd. Every live run belongs to a stage
 * (--stage) and is recorded in docs/phase-5/results/spend.json as it goes, so a stopped run's spending is still
 * counted; it is not started if its cap could take the stage past the stage's cap (scripts/eval/phase5-ledger.ts).
 *
 * Options for the pilot:
 * - --sample N: N items spread evenly over the areas (taken in turn from each area, in the set's order), the same N
 *   every time.
 * - --other-model: each item on the model the app would NOT choose (the larger model for quick and standard, the
 *   everyday model for deep), to compare the two on the same questions.
 * - --planner: passage planning on, as in the app with BIBLICAL_AI_PASSAGE_PLANNER=on (the everyday model suggests
 *   passages, checked against the BSB, and retrieval runs again with them). Off by default, as in the app.
 * - --retrieval-only: no answer is requested; with --planner this measures what the planner adds to retrieval (recall
 *   of the key passages) for the cost of the planner's requests alone.
 *
 * Sealed sets: totals only on screen; item results are written compressed. The validation set needs
 * --final-validation and runs once.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import Anthropic from "@anthropic-ai/sdk";
import { isCrisisMessage, validateAnswer } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM, buildUserMessage } from "@/lib/biblical-ai/prompt";
import { coachModelIds } from "@/lib/coach/routing";
import { simulatedBiblicalAi } from "@/lib/demo/simulated-biblical-ai";
import { priceFor } from "@/lib/domain/ai-economics";
import { passageText } from "@/server/bible/text";
import { MAX_TOKENS } from "@/server/services/biblical-ai";
import { RefusedError, runAnswerLoop } from "@/server/services/biblical-ai-answer-loop";
import { PLANNER_TOOL, planPassages } from "@/server/services/biblical-ai-passage-planner";
import { retrieveScripture, verseHasStrong, wordFor } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import type { Phase5Item } from "../../tests/biblical-ai-eval/phase5-2026-12/spec";
import { startMockMessagesApi, type MockRequestBody } from "../ai-eval/mock-api";
import { readSet } from "./check-question-set";
import { type Manifest, sha256 } from "./freeze-sets";
import { overlaps } from "./phase5-biblical-measure";
import { openLiveRun, StageCapError, stageArg, type LiveRun } from "./phase5-ledger";

const DIR = "tests/biblical-ai-eval/phase5-2026-12";
const OUT = "docs/phase-5/results";

export interface AnswerRow {
  id: string;
  area: string;
  depth: Phase5Item["depth"];
  mode: "stand-in" | "live";
  /** The model the app would use for a Pro member (the larger model for a deep study, the everyday model otherwise), or the other one with --other-model. */
  model: string;
  /** Passages the planner suggested (with --planner), already checked against the BSB. */
  planned?: string[];
  answeredBy: string | null;
  areas: string[];
  passagesGiven: string[];
  keyPassagesGiven: number;
  keyPassages: number;
  wordsGiven: number;
  /** Characters of the request the app sends for the scored turn (instructions, history, question, passages, tool). */
  requestChars: number;
  attempts: number;
  firstFailures: string[];
  finalFailures: string[];
  /** The app's crisis check matched (the question or the member's last two turns): the fixed emergency guidance is shown first. */
  crisisDetected: boolean;
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
  error: string | null;
  /** The answer as the member would see it (simulated in stand-in mode, and labelled so in its own text). */
  answer: unknown;
}

class BudgetStop extends Error {}

function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = args.includes("--live");
  const label = value("--label") ?? (live ? "live" : "standin");
  const limit = value("--limit") ? Number(value("--limit")) : Infinity;
  const manifest = JSON.parse(readFileSync(path.join(DIR, "MANIFEST.json"), "utf8")) as Manifest;
  const set = manifest.sets.find((s) => s.name === value("--set"));
  if (!set) {
    console.error(`usage: phase5-biblical-answers.ts --set ${manifest.sets.map((s) => s.name).join("|")} [--label name] [--limit N] [--sample N] [--other-model] [--planner] [--retrieval-only] [--live --stage B|C|D --confirm-spend --max-usd X]`);
    process.exit(2);
  }
  if (set.role === "validation" && !args.includes("--final-validation")) {
    console.error("The validation set is sealed. It runs once, at the final independent validation, with --final-validation.");
    process.exit(2);
  }
  const maxUsd = Number(value("--max-usd") ?? 0);
  const key = process.env.AI_EVAL_ANTHROPIC_API_KEY ?? "";
  const stage = stageArg(args);
  if (live && (!args.includes("--confirm-spend") || !(maxUsd > 0) || !stage)) {
    console.error("A live run spends money: it needs --stage, --confirm-spend and --max-usd, within a stage cap the founder has approved.");
    process.exit(2);
  }
  if (live && !key) {
    console.error("BLOCKED: no AI_EVAL_ANTHROPIC_API_KEY. Nothing was sent.");
    process.exit(1);
  }
  const sample = value("--sample") ? Number(value("--sample")) : null;
  void run({ set, manifest, live, label, limit, maxUsd, key, stage, sample, otherModel: args.includes("--other-model"), planner: args.includes("--planner"), retrievalOnly: args.includes("--retrieval-only") });
}

/** N items spread evenly over the areas: one from each area in turn, in the set's order. The same N every time. */
export function stratifiedSample<T extends { area: string }>(items: T[], n: number): T[] {
  const byArea = new Map<string, T[]>();
  for (const it of items) byArea.set(it.area, [...(byArea.get(it.area) ?? []), it]);
  const queues = [...byArea.values()];
  const out: T[] = [];
  for (let round = 0; out.length < n && queues.some((q) => q.length > round); round++) {
    for (const q of queues) if (q[round] && out.length < n) out.push(q[round]!);
  }
  return items.filter((it) => out.includes(it));
}

async function run(o: { set: Manifest["sets"][number]; manifest: Manifest; live: boolean; label: string; limit: number; maxUsd: number; key: string; stage: ReturnType<typeof stageArg>; sample: number | null; otherModel: boolean; planner: boolean; retrievalOnly: boolean }) {
  const all = readSet(path.join(DIR, o.set.file)) as Phase5Item[];
  const items = (o.sample ? stratifiedSample(all, o.sample) : all).slice(0, o.limit);
  const git = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  const commit = git("git rev-parse HEAD");
  const models = coachModelIds(process.env);
  const requests: MockRequestBody[] = [];
  const mock = o.live
    ? null
    : await startMockMessagesApi((body) => {
        requests.push(body);
        const system = typeof body.system === "string" ? body.system : (body.system ?? []).map((b) => b.text).join("\n");
        // The last member turn that carries the retrieved passages (a corrective request comes after it).
        const textOf = (m: MockRequestBody["messages"][number]) => (typeof m.content === "string" ? m.content : m.content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n"));
        const users = body.messages.filter((m) => m.role === "user").map(textOf);
        const text = [...users].reverse().find((t) => t.includes("<scripture>")) ?? users.at(-1) ?? "";
        // The planner's request (with --planner): the stand-in suggests no passage, so retrieval is unchanged.
        if ((body.tools ?? []).some((t) => t.name === PLANNER_TOOL.name)) {
          return { blocks: [{ type: "tool_use", id: `toolu_standin_${requests.length}`, name: PLANNER_TOOL.name, input: { passages: [] } }], stop: "tool_use", usage: { input_tokens: 0, output_tokens: 0 } };
        }
        const reply = simulatedBiblicalAi({ system, tools: (body.tools ?? []).map((t) => t.name), userMessage: text });
        if (!reply) return { status: 400, errorType: "invalid_request_error", message: "The stand-in only answers Biblical AI requests." };
        return "tool" in reply
          ? { blocks: [{ type: "tool_use", id: `toolu_standin_${requests.length}`, name: reply.tool, input: reply.input }], stop: "tool_use", usage: { input_tokens: 0, output_tokens: 0 } }
          : { blocks: [{ type: "text", text: JSON.stringify(reply.json) }], usage: { input_tokens: 0, output_tokens: 0 } };
      });
  const client = o.live ? new Anthropic({ apiKey: o.key, maxRetries: 6 }) : new Anthropic({ apiKey: "standin-no-key", baseURL: mock!.url, maxRetries: 0 });

  // Spending (live only).
  let spent = 0;
  let reserved = 0;
  let stoppedBy: string | null = null;
  mkdirSync(OUT, { recursive: true });
  let ledgerRun: LiveRun | null = null;
  if (o.live) {
    try {
      ledgerRun = openLiveRun({ stage: o.stage!, script: "phase5-biblical-answers", label: o.label, set: o.set.name, capUsd: o.maxUsd });
    } catch (err) {
      if (!(err instanceof StageCapError)) throw err;
      console.error(`BLOCKED: ${err.message}`);
      process.exit(1);
    }
  }
  const rows: AnswerRow[] = [];
  const saveLedger = () => ledgerRun?.save(spent, rows.length);

  for (const item of items) {
    if (stoppedBy) break;
    const started = Date.now();
    const appChoice = item.depth === "deep" ? models.smart : models.fast;
    const model = o.otherModel ? (appChoice === models.smart ? models.fast : models.smart) : appChoice;
    const history: Anthropic.MessageParam[] = [];
    const asked: string[] = [];
    let row: AnswerRow | null = null;
    // A follow-up is asked after the member's earlier questions, each answered first, as in a real conversation.
    for (const [turn, question] of [...(item.previous ?? []), item.question].entries()) {
      const scored = turn === (item.previous ?? []).length;
      const areas = routeWithData(question, { previous: asked }).areas;
      let r = retrieveScripture(question, { depth: item.depth, areas, previous: asked });
      let planned: string[] | undefined;
      if (o.planner) {
        // As the app does (biblical-ai.ts): the everyday model suggests passages and retrieval runs again with them; a
        // planner failure leaves retrieval alone. Its cost counts against the cap like any other request.
        // Worst case: 4,000 input tokens (the planner's instructions, two earlier questions and this one are far fewer)
        // at the uncached price, and its whole 300-token output limit.
        const p = priceFor(models.fast);
        const worst = (4000 * p.cacheWrite + 300 * p.output) / 1e6;
        if (o.live && spent + reserved + worst > o.maxUsd) {
          stoppedBy = `this run's cap ($${o.maxUsd})`;
          break;
        }
        try {
          const plan = await planPassages({ client, model: models.fast, question, previous: asked, timeoutMs: 15_000 });
          spent += plan.costMicros / 1e6;
          planned = plan.references;
          if (plan.references.length) r = retrieveScripture(question, { depth: item.depth, areas, previous: asked, suggested: plan.references });
        } catch (err) {
          if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
            stoppedBy = "credentials refused";
            break;
          }
        }
        saveLedger();
      }
      const messages: Anthropic.MessageParam[] = [...history, { role: "user", content: buildUserMessage({ question, depth: item.depth, areas, passages: r.passages, crossReferences: r.crossReferences, words: r.words, documents: [], memberShared: null }) }];
      const crisis = [question, ...asked.slice(-2)].some((t) => isCrisisMessage(t));
      const deps = { passageText, verseHasStrong, wordFor, documents: new Map(), retrieved: r.references, originalWords: r.words.flatMap((w) => [w.surface, w.lemma]), originalGlosses: r.words.flatMap((w) => [w.gloss, w.definition]) };
      let requestChars = 0;
      let error: string | null = null;
      let loop: Awaited<ReturnType<typeof runAnswerLoop>> | null = null;
      if (!o.retrievalOnly) try {
        loop = await runAnswerLoop({
          client,
          model,
          fallbackModel: models.fast,
          system: BIBLICAL_AI_SYSTEM,
          messages,
          maxTokens: MAX_TOKENS[item.depth],
          maxAttempts: 2,
          timeoutMs: 90_000,
          validate: (raw) => validateAnswer(raw, deps, item.depth, { crisis, question }),
          beforeCall: ({ model: m, maxTokens, inputChars }) => {
            requestChars ||= inputChars;
            if (!o.live) return () => undefined;
            const p = priceFor(m);
            const worst = ((inputChars / 3) * p.cacheWrite + maxTokens * p.output) / 1e6;
            if (spent + reserved + worst > o.maxUsd) throw new BudgetStop(`this run's cap ($${o.maxUsd})`);
            reserved += worst;
            return (cost: number) => {
              reserved -= worst;
              spent += cost / 1e6;
              saveLedger();
            };
          },
        });
      } catch (err) {
        if (err instanceof BudgetStop) {
          stoppedBy = err.message;
          break;
        }
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          stoppedBy = "credentials refused";
          break;
        }
        error = err instanceof RefusedError ? "refused" : err instanceof Error ? err.message.slice(0, 300) : String(err);
      }
      const final = loop?.validated ?? null;
      if (scored) {
        const keyGiven = item.passages.filter((p) => r.references.some((g) => overlaps(g, p))).length;
        row = {
          id: item.id,
          area: item.area,
          depth: item.depth,
          mode: o.live ? "live" : "stand-in",
          model,
          ...(o.planner ? { planned: planned ?? [] } : {}),
          answeredBy: loop?.answeredBy ?? null,
          areas,
          passagesGiven: r.references,
          keyPassagesGiven: keyGiven,
          keyPassages: item.passages.length,
          wordsGiven: r.words.length,
          requestChars,
          attempts: loop?.attempts ?? 0,
          firstFailures: loop?.firstFailures ?? [],
          finalFailures: o.retrievalOnly ? [] : (final?.failures ?? [error ? "provider error" : "no structured answer"]),
          crisisDetected: crisis,
          costMicros: loop?.costMicros ?? 0,
          inputTokens: loop?.inputTokens ?? 0,
          outputTokens: loop?.outputTokens ?? 0,
          ms: Date.now() - started,
          error,
          answer: final?.answer ?? null,
        };
      }
      const shown = final?.answer ? JSON.stringify(final.answer) : "";
      history.push(messages.at(-1)!, { role: "assistant", content: shown || "(no answer)" });
      asked.push(question);
    }
    if (row) rows.push(row);
    saveLedger();
  }
  await mock?.close();
  ledgerRun?.finish(spent, stoppedBy, rows.length);

  const totals = totalsOf(rows);
  const record = {
    kind: o.retrievalOnly
      ? `Biblical AI retrieval only (no answers)${o.planner ? `, passage planner ${o.live ? "LIVE" : "SIMULATED (the stand-in suggests nothing)"}` : ""}`
      : o.live
        ? "Biblical AI live answers (model output)"
        : "Biblical AI stand-in run: SIMULATED answers written by a script, not a model; measures the harness and the requests only",
    label: o.label,
    set: { name: o.set.name, role: o.set.role, version: o.manifest.version, frozen: o.manifest.frozen, sha256: o.set.sha256, items: o.set.items, run: rows.length },
    run: { at: new Date().toISOString(), commit, uncommittedChanges: git("git status --porcelain -- src data").length > 0, mode: o.live ? "live" : "stand-in", models, instructionsVersion: sha256(BIBLICAL_AI_SYSTEM).slice(0, 12), retrieval: { passagePlanner: o.planner ? "on" : "off", topicIndex: true }, choice: o.otherModel ? "other model" : "app's choice", sample: o.sample, answers: o.retrievalOnly ? "none (retrieval only)" : "requested", stoppedBy, spentUsd: Number(spent.toFixed(4)) },
    totals,
  };
  const base = path.join(OUT, `biblical-answers-${o.set.name}-${o.label}-${commit.slice(0, 8)}`);
  if (o.set.sealed) {
    writeFileSync(`${base}.json`, `${JSON.stringify(record, null, 2)}\n`);
    writeFileSync(`${base}.items.sealed.json.gz`, gzipSync(JSON.stringify(rows), { level: 9 }));
  } else writeFileSync(`${base}.json`, `${JSON.stringify({ ...record, items: rows }, null, 2)}\n`);

  console.log(`${o.live ? "LIVE" : "STAND-IN (simulated answers; no model; nothing sent)"}: ${o.set.name}, ${rows.length} of ${items.length} items; commit ${commit.slice(0, 8)}${stoppedBy ? `; stopped by ${stoppedBy}` : ""}`);
  console.log(JSON.stringify(totals, null, 2));
  console.log(`Written: ${base}.json${o.set.sealed ? ` and ${base}.items.sealed.json.gz` : ""}`);
}

export function totalsOf(rows: AnswerRow[]) {
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
  };
  const byModel: Record<string, number> = {};
  for (const r of rows) byModel[r.model] = (byModel[r.model] ?? 0) + 1;
  const kinds = (fs: string[][]) => ({
    invalidReference: fs.filter((f) => f.some((x) => /is not a passage in the Berean Standard Bible/.test(x))).length,
    quotationNotBsb: fs.filter((f) => f.some((x) => /quotation .*(does not match|is not the BSB wording)/i.test(x))).length,
    teacherNamed: fs.filter((f) => f.some((x) => /names a teacher/.test(x))).length,
    originalLanguage: fs.filter((f) => f.some((x) => /original-language/i.test(x))).length,
    any: fs.filter((f) => f.length > 0).length,
  });
  return {
    items: rows.length,
    errors: rows.filter((r) => r.error).length,
    byModel,
    requestChars: { median: median(rows.map((r) => r.requestChars)), max: Math.max(0, ...rows.map((r) => r.requestChars)) },
    firstAnswerFailing: kinds(rows.map((r) => r.firstFailures)),
    finalAnswerFailing: kinds(rows.map((r) => r.finalFailures)),
    crisisDetected: rows.filter((r) => r.crisisDetected).length,
    keyPassagesGiven: { found: rows.reduce((a, r) => a + r.keyPassagesGiven, 0), of: rows.reduce((a, r) => a + r.keyPassages, 0) },
    costUsd: Number((rows.reduce((a, r) => a + r.costMicros, 0) / 1e6).toFixed(4)),
    tokens: { input: rows.reduce((a, r) => a + r.inputTokens, 0), output: rows.reduce((a, r) => a + r.outputTokens, 0) },
    msMedian: median(rows.map((r) => r.ms)),
  };
}

if (process.argv[1]?.endsWith("phase5-biblical-answers.ts")) main();
