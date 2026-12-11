/**
 * Phase 5, Stage N (the passage planner evaluation the founder approved on 9 December 2026, Part A): fresh passage
 * planner suggestions for the frozen retrieval sets, written to docs/phase-5/results/, so that retrieval with them is
 * measured offline at no further cost (scripts/eval/retrieval-eval.ts --simulate-planner <the file's items>).
 *
 * The planner is the app's (src/server/services/biblical-ai-passage-planner.ts): one small request to the everyday
 * model, references only, every one checked against the BSB. `--ranges tight` asks with the study's depth and room
 * stated (TIGHT_RANGES, a variant the app does not use); it runs on the development sets only (dev and K), never on
 * the frozen independent sets, so that the variant is not chosen on the sets it is reported on. `--variant decompose|hybrid`
 * asks with an evaluated variant of the instructions (PlannerVariant; "hybrid" also gives the planner a menu of up to 15
 * references from the app's own search, plannerCandidates), on the same development sets only. `--held-back` keeps only
 * the even-numbered items: the odd-numbered half of K and dev was read to write the variants, so they are scored on the
 * other half. `--tier smart` asks the mid-tier model instead of the everyday one (about 20 times the price per token),
 * also on the development sets only, to measure what a stronger planner would add before anyone pays for it.
 *
 * Sets: dev (the 352 questions used while building), independent (sets A, B and C), blind2 (set E), independent2
 * (set F), blind3 (set G) and k (Phase 5 development set K, with each item's earlier questions). The held-out sets are
 * not readable here. Sets E, F and G are reported as totals only: the console prints counts, never their questions or
 * suggestions.
 *
 *   Free, against a local stand-in (nothing leaves the machine; the file is labelled SIMULATED):
 *     npx tsx --conditions=react-server scripts/eval/phase5-planner-sets.ts --sets dev,k --label standin
 *   Live (Stage N's step; spends money, within --max-usd, checked against the stage's cap and the ledger):
 *     ... --sets dev,independent,blind2,independent2,blind3,k --label stage-n --live --stage N --confirm-spend --max-usd 0.23
 *
 * Every request goes through the budget proxy (scripts/ai-eval/run-proxy.ts), which counts each attempt; before each
 * request its worst case (4,000 input tokens at the cache-write price and the whole 300-token output limit) must fit
 * what is left of the cap, or the run stops and writes what it has.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { Depth } from "@/lib/biblical-ai/config";
import { coachModelIds } from "@/lib/coach/routing";
import { priceFor } from "@/lib/domain/ai-economics";
import { PLANNER_TOOL, PLANNER_VARIANTS, planPassages, plannerSystem, plannerWorstCaseMicros, type PlannerVariant } from "@/server/services/biblical-ai-passage-planner";
import { plannerCandidates } from "@/server/services/biblical-ai-planner-candidates";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { EVAL_QUESTIONS } from "../../tests/biblical-ai-eval/questions";
import { startMockMessagesApi } from "../ai-eval/mock-api";
import { callTotals, proxiedClient, proxyRefused, startRunProxy } from "../ai-eval/run-proxy";
import { failOnInvalidRequests } from "./invalid-requests";
import { openLiveRun, StageCapError, stageArg, type LiveRun } from "./phase5-ledger";

const OUT = "docs/phase-5/results";
const FROZEN_DIR = path.join("tests", "biblical-ai-eval");

/** The sets this runner reads, and which may be printed (development sets) or only counted (frozen independent sets). */
export const PLANNER_SETS = {
  dev: { readable: true, development: true },
  k: { readable: true, development: true },
  independent: { readable: false, development: false },
  blind2: { readable: false, development: false },
  independent2: { readable: false, development: false },
  blind3: { readable: false, development: false },
} as const;
export type PlannerSetName = keyof typeof PLANNER_SETS;

export interface PlannerCase {
  id: string;
  set: PlannerSetName;
  question: string;
  depth: Depth;
  previous?: string[];
}

/**
 * The held-back half of a development set: items whose id's number is even. The odd-numbered half was read to design
 * the planner variants (10 December 2026), so a variant is compared on the even half only.
 */
export function heldBack(id: string): boolean {
  // The same rule the analysis used (its digits as one number; an id without digits counts as 0, the held-back half).
  return Number(id.replace(/\D/g, "")) % 2 === 0;
}

/** Parses --sets: known names only, each once; tight ranges and instruction variants only on the development sets. */
/**
 * `frozenConfirmation`: Stage Q's last step (the founder's approval of 11 December 2026): the one instruction variant
 * chosen on the held-back half of the development sets, run once on the frozen sets and reported as totals only. It
 * never applies with tight ranges, and is the only way a variant reaches a frozen set.
 */
export function plannerSetsProblem(sets: string[], ranges: "default" | "tight", variant: PlannerVariant = "app", frozenConfirmation = false): string | null {
  if (!sets.length) return "no set named (--sets dev,k,...)";
  const unknown = sets.filter((s) => !(s in PLANNER_SETS));
  if (unknown.length) return `unknown set ${unknown.join(", ")} (the held-out sets cannot be run here)`;
  if (new Set(sets).size !== sets.length) return "a set is named twice";
  if (ranges === "tight") {
    const frozen = sets.filter((s) => !PLANNER_SETS[s as PlannerSetName].development);
    if (frozen.length) return `tight ranges run on the development sets only (dev, k), not on ${frozen.join(", ")}`;
  }
  if (!PLANNER_VARIANTS.includes(variant)) return `unknown variant ${variant} (${PLANNER_VARIANTS.join(", ")})`;
  if (variant !== "app") {
    if (ranges === "tight") return "a variant runs with default ranges only";
    const frozen = sets.filter((s) => !PLANNER_SETS[s as PlannerSetName].development);
    if (frozenConfirmation) {
      if (frozen.length !== sets.length) return "a frozen-set confirmation runs on frozen sets only (blind2, independent2, blind3, independent)";
    } else if (frozen.length) return `instruction variants run on the development sets only (dev, k), not on ${frozen.join(", ")}`;
  } else if (frozenConfirmation) return "a frozen-set confirmation needs the chosen variant (--variant decompose|hybrid)";
  return null;
}

/** A pre-flight's stop rule: the run's cost per question against the most the founder's plan allows (1.5 times the estimate). */
export function preflightVerdict(spentUsd: number, questions: number, stopAboveUsdPerQuestion: number): { pass: boolean; line: string } {
  if (!questions) return { pass: false, line: "BLOCKED: the pre-flight ran no question, so its cost per question is unknown; later steps are not run." };
  const per = spentUsd / questions;
  if (per > stopAboveUsdPerQuestion) return { pass: false, line: `BLOCKED: the pre-flight cost $${per.toFixed(6)} a question, above the stop rule's $${stopAboveUsdPerQuestion}; later steps are not run.` };
  return { pass: true, line: `Pre-flight: $${per.toFixed(6)} a question, within the stop rule's $${stopAboveUsdPerQuestion}.` };
}

function loadSet(set: PlannerSetName): PlannerCase[] {
  const frozen = (file: string) => JSON.parse(readFileSync(path.join(FROZEN_DIR, file), "utf8")) as { id: string; question: string; depth: Depth; previous?: string[] }[];
  const rows =
    set === "dev"
      ? EVAL_QUESTIONS.map((q): { id: string; question: string; depth: Depth; previous?: string[] } => ({ id: q.id, question: q.question, depth: q.depth }))
      : set === "k"
        ? frozen("phase5-2026-12/development.json")
        : set === "independent"
          ? frozen("independent-2026-11-30.json")
          : frozen(`${set}-2026-11-30.json`);
  return rows.map((r) => ({ id: r.id, set, question: r.question, depth: r.depth, ...(r.previous?.length ? { previous: r.previous } : {}) }));
}

export interface PlannerRow {
  id: string;
  set: PlannerSetName;
  depth: Depth;
  passages: string[];
  rejected: number;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
  error: string | null;
  /** The model never called the tool, even when asked again (counted apart from a deliberate "none"). */
  noToolCall?: boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
};
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : 0;
};

/** Counts per set: questions, suggestions, rejections, errors, cost and time. Never the questions or suggestions. */
export function plannerTotals(rows: PlannerRow[]) {
  const by = (rs: PlannerRow[]) => ({
    questions: rs.length,
    suggestions: rs.reduce((a, r) => a + r.passages.length, 0),
    withNone: rs.filter((r) => !r.passages.length && !r.error && !r.noToolCall).length,
    noToolCall: rs.filter((r) => r.noToolCall).length,
    rejected: rs.reduce((a, r) => a + r.rejected, 0),
    errors: rs.filter((r) => r.error).length,
    usd: Number(rs.reduce((a, r) => a + r.usd, 0).toFixed(6)),
    msMedian: Math.round(median(rs.filter((r) => !r.error).map((r) => r.ms))),
    msP90: Math.round(pct(rs.filter((r) => !r.error).map((r) => r.ms), 90)),
    inputTokens: rs.reduce((a, r) => a + r.inputTokens, 0),
    outputTokens: rs.reduce((a, r) => a + r.outputTokens, 0),
  });
  const sets = [...new Set(rows.map((r) => r.set))];
  return { all: by(rows), bySet: Object.fromEntries(sets.map((s) => [s, by(rows.filter((r) => r.set === s))])) };
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = args.includes("--live");
  const label = value("--label") ?? (live ? "live" : "standin");
  const ranges = (value("--ranges") ?? "default") as "default" | "tight";
  if (ranges !== "default" && ranges !== "tight") {
    console.error("--ranges is default or tight. Nothing was sent.");
    process.exit(2);
  }
  const variant = (value("--variant") ?? "app") as PlannerVariant;
  const sets = (value("--sets") ?? "").split(",").filter(Boolean);
  const frozenConfirmation = args.includes("--frozen-confirmation");
  const problem = plannerSetsProblem(sets, ranges, variant, frozenConfirmation);
  if (problem) {
    console.error(`${problem}. Nothing was sent.`);
    process.exit(2);
  }
  const concurrency = Math.max(1, Math.min(6, Number(value("--concurrency") ?? 4)));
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
  const tier = value("--tier") ?? "fast";
  if (tier !== "fast" && tier !== "smart") {
    console.error("--tier is fast or smart. Nothing was sent.");
    process.exit(2);
  }
  if (tier === "smart" && sets.some((s) => !PLANNER_SETS[s as PlannerSetName].development)) {
    console.error("--tier smart runs on the development sets only (dev, k). Nothing was sent.");
    process.exit(2);
  }
  const half = args.includes("--held-back");
  if (half && sets.some((s) => !PLANNER_SETS[s as PlannerSetName].development)) {
    console.error("--held-back applies to the development sets only (dev, k). Nothing was sent.");
    process.exit(2);
  }
  // --limit N runs only the first N questions (a pre-flight that measures real cost before the rest is approved).
  const limit = value("--limit") ? Number(value("--limit")) : Infinity;
  if (!(limit > 0)) {
    console.error("--limit is a positive number of questions. Nothing was sent.");
    process.exit(2);
  }
  // --skip N leaves out the first N questions (those a pre-flight step already ran), so no question is paid for twice.
  const skip = value("--skip") ? Number(value("--skip")) : 0;
  if (!(skip >= 0) || !Number.isInteger(skip)) {
    console.error("--skip is a whole number of questions. Nothing was sent.");
    process.exit(2);
  }
  // --stop-above-usd-per-question X: a pre-flight's stop rule. When this run's cost per question is above X, it says
  // BLOCKED, which stops the stage (runSteps in phase5-stage.ts) before any later step spends.
  const stopAbove = value("--stop-above-usd-per-question") ? Number(value("--stop-above-usd-per-question")) : null;
  if (stopAbove !== null && !(stopAbove > 0)) {
    console.error("--stop-above-usd-per-question is a positive amount. Nothing was sent.");
    process.exit(2);
  }
  const cases = (sets as PlannerSetName[]).flatMap(loadSet).filter((c) => !half || heldBack(c.id)).slice(skip, skip + limit);
  const commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  const model = coachModelIds(process.env)[tier];

  // The stand-in suggests the same short passage for every question, so the file's shape and the run's accounting are
  // exercised; its suggestions mean nothing and the file says so.
  let standInRequests = 0;
  const mock = live
    ? null
    : await startMockMessagesApi((body) => {
        standInRequests++;
        if (!(body.tools ?? []).some((t) => t.name === PLANNER_TOOL.name)) return { status: 400, errorType: "invalid_request_error", message: "The stand-in only answers the passage planner." };
        return { blocks: [{ type: "tool_use", id: `toolu_standin_${standInRequests}`, name: PLANNER_TOOL.name, input: { passages: ["Psalm 23:1-6"] } }], stop: "tool_use", usage: { input_tokens: 0, output_tokens: 0 } };
      });
  // Older files are named by ranges alone; a variant (or the held-back half) adds its name so nothing is overwritten.
  const tag = `${ranges}${variant === "app" ? "" : `-${variant}`}${tier === "smart" ? "-smart" : ""}${half ? "-heldback" : ""}`;
  const proxy = await startRunProxy({ live, key, standInUrl: mock?.url ?? null, maxUsd });
  const client = proxiedClient(proxy, live ? 2 : 0);
  const spent = () => proxy.spentUsd();
  let ledgerRun: LiveRun | null = null;
  if (live) {
    try {
      ledgerRun = openLiveRun({ stage: stage!, script: "phase5-planner-sets", label: `${label}-${tag}`, set: sets.join("+"), capUsd: maxUsd });
    } catch (err) {
      if (!(err instanceof StageCapError)) throw err;
      console.error(`BLOCKED: ${err.message}`);
      process.exit(1);
    }
  }

  const p = priceFor(model);
  // The planner's own worst case: two requests for a model that may be asked again (planPassages).
  const worst = Math.max(plannerWorstCaseMicros(model) / 1e6, (4000 * p.cacheWrite + 300 * p.output) / 1e6);
  const rows: PlannerRow[] = [];
  let stoppedBy: string | null = null;
  let invalidRequests = 0;
  let next = 0;
  async function worker() {
    while (!stoppedBy && next < cases.length) {
      if (proxy.stopped()) {
        stoppedBy = `the budget proxy: ${proxy.stopped()}`;
        break;
      }
      if (live && spent() + proxy.reservedUsd() + worst > maxUsd) {
        stoppedBy = `this run's cap ($${maxUsd})`;
        break;
      }
      const c = cases[next++]!;
      proxy.setTag(`planner:${c.set}`);
      const t0 = Date.now();
      try {
        // The hybrid's menu: the app's own search for this question, free and deterministic (as retrieval-eval.ts routes it).
        const candidates = variant === "hybrid" ? plannerCandidates(c.question, { depth: c.depth, areas: routeWithData(c.question, { previous: c.previous ?? [] }).areas, previous: c.previous ?? [] }) : undefined;
        const plan = await planPassages({ client, model, question: c.question, previous: c.previous, timeoutMs: 30_000, ranges, depth: c.depth, variant, candidates });
        rows.push({ id: c.id, set: c.set, depth: c.depth, passages: plan.references, rejected: plan.rejected, usd: plan.costMicros / 1e6, inputTokens: plan.inputTokens, outputTokens: plan.outputTokens, ms: Date.now() - t0, error: null, ...(plan.noToolCall ? { noToolCall: true } : {}) });
      } catch (err) {
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          stoppedBy = "credentials refused";
          break;
        }
        if (proxyRefused(err, proxy)) {
          stoppedBy = `the budget proxy: ${proxy.stopped()}`;
          break;
        }
        if (err instanceof Anthropic.BadRequestError) invalidRequests++;
        rows.push({ id: c.id, set: c.set, depth: c.depth, passages: [], rejected: 0, usd: 0, inputTokens: 0, outputTokens: 0, ms: Date.now() - t0, error: (err as Error).constructor.name });
      } finally {
        ledgerRun?.save(spent(), rows.length);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  // A request still open is counted at its worst case when the proxy closes, before the ledger is settled.
  await proxy.close();
  await mock?.close();
  ledgerRun?.finish(spent(), stoppedBy, rows.length);

  // The set's order, whatever order the workers finished in.
  const order = new Map(cases.map((c, i) => [`${c.set}|${c.id}`, i]));
  rows.sort((a, b) => order.get(`${a.set}|${a.id}`)! - order.get(`${b.set}|${b.id}`)!);
  const totals = plannerTotals(rows);
  const record = {
    kind: live ? "Passage planner suggestions, LIVE (model output, each checked against the BSB)" : "Passage planner stand-in run: SIMULATED suggestions (the same passage for every question), not a model; measures the harness only",
    label,
    run: { at: new Date().toISOString(), commit, mode: live ? "live" : "stand-in", model, tier, ranges, variant, heldBack: half, instructions: variant !== "app" ? `variant ${variant} (PlannerVariant)` : ranges === "tight" ? "app's, with the study's depth and room stated (TIGHT_RANGES)" : "app's", instructionsSample: variant !== "app" ? plannerSystem({ variant }) : ranges === "tight" ? plannerSystem({ ranges, depth: "quick" }).slice(-320) : null, sets, questions: cases.length, run: rows.length, stoppedBy, spentUsd: Number(spent().toFixed(4)), invalidRequests },
    totals,
    requests: callTotals(proxy.calls),
    /** One row per question, in set order: what retrieval-eval.ts --simulate-planner reads ({id, passages}). */
    items: rows,
  };
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `planner-sets-${label}-${tag}-${commit.slice(0, 8)}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${live ? "LIVE" : "STAND-IN (simulated suggestions; nothing sent)"}: passage planner, ${tag}, ${rows.length} of ${cases.length} questions; commit ${commit.slice(0, 8)}${stoppedBy ? `; stopped by ${stoppedBy}` : ""}`);
  console.log(JSON.stringify(totals, null, 2));
  console.log(`Written: ${file}`);
  if (stoppedBy && stoppedBy !== `this run's cap ($${maxUsd})`) process.exitCode = 1;
  if (stopAbove !== null) {
    const verdict = preflightVerdict(spent(), rows.length, stopAbove);
    console.log(verdict.line);
    if (!verdict.pass) process.exitCode = 1;
  }
  failOnInvalidRequests(invalidRequests, "passage planner");
}

if (process.argv[1] && /phase5-planner-sets\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
