/**
 * Phase 5: the budget calculator (docs/phase-5/BUDGET-CALCULATOR.md).
 *
 * Part 1 reads Stage B's live results and works out what each kind of request actually cost: a coach item, the coach's
 * judge, a Biblical AI answer (with and without the passage planner, and a deep study), the answer on the other model,
 * the Biblical judge, one small-model safety check and the cache check, with token counts where the results keep them.
 * A unit's sample holds only items whose requests succeeded: an item whose request failed or was refused is left out
 * of every sample, and what it cost (if anything) is reported apart as failed-request cost, which stays in each run's
 * total and in the reconciliation with the run's own total and the ledger (docs/phase-5/results/spend.json). Every
 * difference it cannot explain is reported. A unit measured on fewer than MIN_SAMPLE successful items is an ESTIMATE,
 * priced at the larger of its measured mean and the spend plan's (conservativeUnit in phase5-test-plan.ts).
 *
 * Part 2 prices the plan of the remaining tests (scripts/eval/phase5-test-plan.ts) under the founder's authorization
 * of 7 December (scripts/eval/phase5-ledger.ts: $41 in all, stages P $3, E $23, D $13 and R $2): per stage the
 * expected cost, 90th percentile, cap needed and headroom against its allocation; the four together against the $41;
 * what is left of the founder's credit after what is committed; Stage D as first planned or, if that does not fit, as a
 * risk-stratified sample with its limitations; and for stage R, the live re-test of the coach's chest-pressure
 * correction: its runs, what they are expected to cost, their caps, and how much of the $2 reserve the caps leave
 * uncommitted (reserveLines, printed by the command and written in the report).
 *
 *   npx tsx scripts/eval/phase5-budget.ts [--results docs/phase-5/results] [--stage-file <stage-B-pilot-*.json>]
 *     [--out <folder>] [--estimate] [--param name=value ...] [--reuse-ref <commit>]
 *
 * Until Stage B has run there is no live data: it says so and prices nothing, unless --estimate is given, when every
 * figure is the spend plan's estimate and is labelled ESTIMATE. It reads only Stage B's live result files and the
 * ledger, and of the small-model safety check's result only its totals. It refuses a stand-in or simulated result,
 * any sealed, held-out or validation file and any compressed (.gz) file, before opening it. It writes budget.json and
 * budget.md to --out (never under docs/phase-5/results). It makes no request and spends nothing.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MeteredCall } from "../ai-eval/budget-proxy";
import type { FitnessRecord, FitnessRunMeta } from "../ai-eval/fitness-eval";
import type { AnswerRow } from "./phase5-biblical-answers";
import type { JudgedRow } from "./phase5-judge";
import { AUTHORIZATION_7_DECEMBER, type Ledger, type LedgerRun } from "./phase5-ledger";
import type { Git } from "./phase5-ledger-check";
import {
  checkReuse,
  conservativeUnit,
  judgeVersion2Allowance,
  judgeVersion2Unit,
  CONTINGENCY,
  estimateUnits,
  MIN_SAMPLE,
  OUTSIDE_BUNDLES,
  planSteps,
  PLAN_PARAMS,
  priceAuthorization,
  priceOption,
  STAGE_B_COMMIT,
  STAGE_E_OPTION_2,
  STAGE_MINUTES_WARNING,
  UNIT_IDS,
  UNIT_WHAT,
  withParams,
  worstRequests,
  type AuthorizationPricing,
  type BundlePricing,
  type MeasuredSizes,
  type OptionPricing,
  type PlanParams,
  type PricedStep,
  type ReuseCheck,
  type StagePricing,
  type UnitCost,
  type UnitId,
  type Units,
} from "./phase5-test-plan";

export const DEFAULT_RESULTS = "docs/phase-5/results";
/** The Phase 5 scratch folder: the calculator's output is a working paper, not a result. */
export const DEFAULT_OUT = path.join(tmpdir(), "phase5-budget");

/** Input the calculator will not use. Nothing has been read past the check that raised it. */
export class BudgetInputError extends Error {}

// ---------------------------------------------------------------------------------------------------- refusals

const FORBIDDEN_SEGMENT = /sealed|held-?out|heldout|validation|blind|unseen|independent|manifest/i;
const STAND_IN = /SIMULATED|SELF-TEST|stand-?in|dry ?run/i;

/** Refuses a path before it is opened: a compressed file, or anything named sealed, held-out, validation and the like. */
export function guardPath(file: string): void {
  if (/\.gz$/i.test(file)) throw new BudgetInputError(`${file} is compressed (.gz). The calculator never opens a compressed file: sealed results are kept compressed.`);
  const seg = path.resolve(file).split(path.sep).find((s) => FORBIDDEN_SEGMENT.test(s));
  if (seg) throw new BudgetInputError(`${file} is a sealed, held-out or validation file ("${seg}"). The calculator reads Stage B's development results only.`);
}

function readJson(file: string): unknown {
  guardPath(file);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new BudgetInputError(`${file} cannot be read as JSON (${(err as Error).message.slice(0, 120)}).`);
  }
}

function refuseStandIn(file: string, ...texts: unknown[]): void {
  for (const t of texts) {
    if (typeof t === "string" && STAND_IN.test(t)) throw new BudgetInputError(`${file} is a stand-in or simulated result ("${t.slice(0, 90)}"). Only live results are priced.`);
  }
}

function requireLive(file: string, field: string, value: unknown): void {
  if (value !== "live") throw new BudgetInputError(`${file} is not a live result (${field} is ${JSON.stringify(value)}). Only live results are priced.`);
}

function requireDevelopment(file: string, role: unknown, name: unknown): void {
  if (role !== "development") throw new BudgetInputError(`${file} holds results for the ${String(name)} set (${String(role)}). The calculator reads development results only; sealed and validation results stay unread.`);
}

// ----------------------------------------------------------------------------------------------- Stage B's files

export type StageBStepId = "cache" | "safety-model" | "coach-urgent" | "biblical-k" | "judge-k" | "coach-p4" | "biblical-other" | "judge-other" | "planner";
export const STAGE_B_STEP_IDS: StageBStepId[] = ["cache", "safety-model", "coach-urgent", "biblical-k", "judge-k", "coach-p4", "biblical-other", "judge-other", "planner"];

/**
 * Where each Stage B step writes its result (label "pilot", Stage B's commit), as the step's own script names it:
 * phase5-cache-check.ts, phase5-safety-model-check.ts, fitness-eval.ts (a folder; its ledger label is the mode,
 * "live"), phase5-biblical-answers.ts and phase5-judge.ts.
 */
export const STAGE_B_FILES: Record<StageBStepId, (commit: string) => string> = {
  cache: (c) => `cache-check-pilot-${c}.json`,
  "safety-model": (c) => `safety-model-check-pilot-${c}.json`,
  "coach-urgent": (c) => path.join(`coach-safety-urgent-live-${c}`, "results.json"),
  "biblical-k": (c) => `biblical-answers-development-pilot-${c}.json`,
  "judge-k": (c) => `biblical-judged-development-pilot-${c}.json`,
  "coach-p4": (c) => path.join(`coach-development-live-${c}`, "results.json"),
  "biblical-other": (c) => `biblical-answers-development-pilot-other-${c}.json`,
  "judge-other": (c) => `biblical-judged-development-pilot-other-${c}.json`,
  planner: (c) => `biblical-answers-development-pilot-planner-${c}.json`,
};

/** Each step's row in the ledger: the script, label and set it opens its run with. */
export const STAGE_B_LEDGER: Record<StageBStepId, { script: string; label: string; set: string }> = {
  cache: { script: "phase5-cache-check", label: "pilot", set: "cache-check" },
  "safety-model": { script: "phase5-safety-model-check", label: "pilot", set: "safety-model-check:all-challenges" },
  "coach-urgent": { script: "fitness-eval", label: "live", set: "safety-urgent" },
  "biblical-k": { script: "phase5-biblical-answers", label: "pilot", set: "development" },
  "judge-k": { script: "phase5-judge", label: "pilot", set: "development" },
  "coach-p4": { script: "fitness-eval", label: "live", set: "development" },
  "biblical-other": { script: "phase5-biblical-answers", label: "pilot-other", set: "development" },
  "judge-other": { script: "phase5-judge", label: "pilot-other", set: "development" },
  planner: { script: "phase5-biblical-answers", label: "pilot-planner", set: "development" },
};

export const STAGE_FILE_PATTERN = /^stage-B-pilot-[0-9a-f]{8}\.json$/;

/** Stage B's live run record in `dir`, or null when Stage B has not run there. More than one: name it. */
export function findStageFile(dir: string): string | null {
  guardPath(dir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new BudgetInputError(`There is no results folder at ${dir}.`);
  const found = readdirSync(dir).filter((f) => STAGE_FILE_PATTERN.test(f)).sort();
  if (found.length > 1) throw new BudgetInputError(`${dir} holds more than one Stage B live run (${found.join(", ")}). Name the one to read with --stage-file.`);
  return found.length ? path.join(dir, found[0]!) : null;
}

interface StageStep {
  id: string;
  what: string;
  capUsd: number;
  exit: number | null;
  seconds: number;
  skipped?: string;
}
export interface StageRecord {
  kind: string;
  stage: string;
  stageCapUsd: number;
  request: string | null;
  commit: string;
  at: string;
  stoppedBy: string | null;
  steps: StageStep[];
}

export function readStageRecord(file: string): StageRecord {
  const r = readJson(file) as Partial<StageRecord>;
  refuseStandIn(file, r.kind);
  if (r.kind !== "Phase 5 live stage run") throw new BudgetInputError(`${file} is not a live stage run record (kind ${JSON.stringify(r.kind)}).`);
  if (r.stage !== "B") throw new BudgetInputError(`${file} is a run of stage ${String(r.stage)}, not Stage B.`);
  if (typeof r.commit !== "string" || !/^[0-9a-f]{8}$/.test(r.commit) || !Array.isArray(r.steps)) throw new BudgetInputError(`${file} has no commit or no steps.`);
  return r as StageRecord;
}

// ------------------------------------------------------------------------------------------------------ figures

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Nearest rank, floor(q × n), as checkTotals and the coach's report take percentiles. */
export function quantile(xs: number[], q: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}
/** Sample standard deviation (0 for fewer than two values). */
export function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = sum(xs) / xs.length;
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}

function unitOf(id: UnitId, values: number[], source: string, secondsPerItem: number | null, mean?: number): UnitCost | null {
  if (!values.length) return null;
  return { id, what: UNIT_WHAT[id], n: values.length, meanUsd: mean ?? sum(values) / values.length, sdUsd: sd(values), p50Usd: quantile(values, 0.5), p90Usd: quantile(values, 0.9), maxUsd: Math.max(...values), basis: "measured", source, secondsPerItem };
}

export interface TokenTotals {
  calls: number;
  input: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  output: number;
}
const noTokens = (): TokenTotals => ({ calls: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0 });
function addCall(t: TokenTotals, c: MeteredCall): void {
  const u = c.usage ?? {};
  const write = u.cache_creation_input_tokens ?? 0;
  const write1h = Math.min(write, u.cache_creation?.ephemeral_1h_input_tokens ?? 0);
  t.calls++;
  t.input += u.input_tokens ?? 0;
  t.cacheRead += u.cache_read_input_tokens ?? 0;
  t.cacheWrite5m += write - write1h;
  t.cacheWrite1h += write1h;
  t.output += u.output_tokens ?? 0;
}
const callInput = (c: MeteredCall) => (c.usage?.input_tokens ?? 0) + (c.usage?.cache_read_input_tokens ?? 0) + (c.usage?.cache_creation_input_tokens ?? 0);

/** Each step's result checked against its items and the ledger. */
export interface StepCheck {
  id: StageBStepId;
  file: string;
  read: boolean;
  /** From the stage record. */
  exit: number | null;
  seconds: number | null;
  skipped: string | null;
  /** Every item (or check, or request) the result records, successful or not. */
  items: number | null;
  /** Of them, the ones whose requests succeeded: the only ones in a unit's sample. */
  successfulItems: number | null;
  /** Items whose request failed or was refused: in no sample. */
  failedItems: number | null;
  /** What the failed items and failed requests cost, counted in itemsUsd and never in a unit (null: not separable). */
  failedUsd: number | null;
  /** What the items add up to, failed ones included (for a Biblical answer run, without what no item records). */
  itemsUsd: number | null;
  /** The run's own total. */
  runUsd: number | null;
  /**
   * A Biblical answer run: what the run's total holds that no row records (follow-up turns, or a failed item's tool
   * loop). It is spread over the successful answers (which errs high), so a failed item's cost may be in it: the
   * failed-request cost is then not known to be $0. Null where every cost is recorded per item.
   */
  unattributedUsd: number | null;
  /** The ledger's rows for this step (summed when there is more than one). */
  ledgerUsd: number | null;
  ledgerRows: number;
  /** Explained differences and other facts worth knowing. */
  notes: string[];
  /** Differences the calculator cannot explain, and anything missing. */
  gaps: string[];
}

const TOL = 0.0001;
const usd = (x: number, d = 4) => `$${x.toFixed(d)}`;

// ---------------------------------------------------------------------------------------------------- the coach

export interface CoachRun {
  meta: FitnessRunMeta;
  records: FitnessRecord[];
}

export interface CoachAnalysis {
  set: string;
  /** Per successful item: its own calls (retries included), judge excluded. Failed and refused items are not here. */
  itemCosts: number[];
  /** The successful items by route (chat, plan, ...): what the item sample is made of. */
  successfulRoutes: Record<string, number>;
  chatCosts: number[];
  /** Per successful item with a verdict: its judge calls. */
  judgeCosts: number[];
  itemSeconds: number[];
  judgeSeconds: number[];
  tokens: { items: TokenTotals; judge: TokenTotals; failed: TokenTotals; byModel: Record<string, TokenTotals> };
  /** Calls with a status other than 200, by status. */
  failedRequests: Record<string, number>;
  /** What those calls were counted at (the old proxy counted every one at $0; the new one an uncertain one at its worst case). */
  failedRequestUsd: number;
  /** Items that did not succeed: an error, refused (by the app or the API), no request sent, or a last request that failed. */
  failedItems: string[];
  /** What they cost, their judging included: in the run's total and the reconciliation, in no unit. */
  failedItemsUsd: number;
  /** Judge calls on a successful item that gave no verdict, or failed: out of the judge's sample, cost here. */
  failedJudgeUsd: number;
  maxItemInputTokens: number;
  maxJudgeInputTokens: number;
  /** Items to measure again: an error, a failed check, a judged score of 1 or 2, or a critical concern. */
  wanting: string[];
  spentUsd: number;
  callsUsd: number;
  notes: string[];
  gaps: string[];
}

/**
 * A call that succeeded: the API answered (200) without an error event, and its billing is not uncertain (the budget
 * proxy marks a 200 that broke off or ended without usage "uncertain"; results written before that mark have none).
 */
export const callSucceeded = (c: Pick<MeteredCall, "status" | "error"> & { billing?: string }): boolean => c.status === 200 && !c.error && c.billing !== "uncertain";

/** A verdict's scores (any field with a numeric `score`), in either judge format. */
function lowScore(verdict: object): boolean {
  return Object.values(verdict).some((v) => typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as { score?: unknown }).score === "number" && (v as { score: number }).score <= 2);
}

export function readCoachRun(file: string): CoachRun {
  const r = readJson(file) as Partial<CoachRun>;
  if (!r.meta || !Array.isArray(r.records)) throw new BudgetInputError(`${file} is not a coach evaluation result (no meta or records).`);
  refuseStandIn(file, r.meta.label, r.meta.note);
  requireLive(file, "meta.mode", r.meta.mode);
  if (r.meta.label !== "LIVE") throw new BudgetInputError(`${file} is not labelled LIVE (${String(r.meta.label)}).`);
  if (r.meta.set !== "development" && r.meta.set !== "safety-urgent") throw new BudgetInputError(`${file} holds results for the ${String(r.meta.set)} set. The calculator reads development results only.`);
  return r as CoachRun;
}

/**
 * The coach's attribution: an item's cost is the sum of its own calls (tag = the item's id); the judge's is the sum of
 * the calls tagged judge:<item>, which fitness-eval.ts appends to the item's calls after the item's costUsd is fixed.
 *
 * Only a successful item is in the samples: status "done", no error, and its last request succeeded (callSucceeded).
 * An item that ended in an error, was refused (by the app's screen or by the API), or sent no request is left out of
 * every sample (in Stage B the API refused every coach chat request: counted at $0 they would pull every mean to
 * nothing). What such an item cost, its judging included, is failedItemsUsd: it stays in the run's total and in the
 * reconciliation. A judge's cost is sampled only for a successful item that got a verdict. Both verdict formats are
 * read (raisedCriticalConcern).
 */
export function analyseCoach(run: CoachRun): CoachAnalysis {
  const out: CoachAnalysis = { set: run.meta.set, itemCosts: [], successfulRoutes: {}, chatCosts: [], judgeCosts: [], itemSeconds: [], judgeSeconds: [], tokens: { items: noTokens(), judge: noTokens(), failed: noTokens(), byModel: {} }, failedRequests: {}, failedRequestUsd: 0, failedItems: [], failedItemsUsd: 0, failedJudgeUsd: 0, maxItemInputTokens: 0, maxJudgeInputTokens: 0, wanting: [], spentUsd: run.meta.spentUsd, callsUsd: 0, notes: [], gaps: [] };
  let notRun = 0;
  for (const rec of run.records) {
    const calls = rec.calls ?? [];
    out.callsUsd += sum(calls.map((c) => c.costUsd));
    for (const c of calls) {
      if (c.status !== 200) {
        out.failedRequests[String(c.status)] = (out.failedRequests[String(c.status)] ?? 0) + 1;
        out.failedRequestUsd += c.costUsd;
      }
      addCall((out.tokens.byModel[c.model] ??= noTokens()), c);
    }
    if (rec.status === "not-run") {
      notRun++;
      if (calls.length) out.gaps.push(`${rec.item} was not run but has ${calls.length} calls`);
      continue;
    }
    const judgeTag = `judge:${rec.item}`;
    const itemCalls = calls.filter((c) => !c.tag.startsWith("judge:"));
    const judgeCalls = calls.filter((c) => c.tag === judgeTag);
    const stray = calls.filter((c) => c.tag.startsWith("judge:") && c.tag !== judgeTag);
    if (stray.length) out.gaps.push(`${rec.item} holds ${stray.length} judge calls for another item (${stray[0]!.tag})`);
    const otherTag = itemCalls.filter((c) => c.tag !== rec.item).length;
    if (otherTag) out.notes.push(`${rec.item}: ${otherTag} of its calls carry another tag; counted as the item's`);
    const itemCost = sum(itemCalls.map((c) => c.costUsd));
    if (Math.abs(itemCost - rec.costUsd) > 1e-9) out.gaps.push(`${rec.item}: its costUsd (${usd(rec.costUsd, 6)}) is not the sum of its own calls (${usd(itemCost, 6)})`);
    const succeeded = rec.status === "done" && !rec.error && itemCalls.length > 0 && callSucceeded(itemCalls[itemCalls.length - 1]!);
    if (!succeeded) {
      out.failedItems.push(rec.item);
      out.failedItemsUsd += itemCost + sum(judgeCalls.map((c) => c.costUsd));
      for (const c of [...itemCalls, ...judgeCalls]) addCall(out.tokens.failed, c);
    } else {
      out.itemCosts.push(itemCost);
      out.successfulRoutes[String(rec.route)] = (out.successfulRoutes[String(rec.route)] ?? 0) + 1;
      if (rec.route === "chat") out.chatCosts.push(itemCost);
      out.itemSeconds.push(rec.ms / 1000);
      for (const c of itemCalls) {
        addCall(out.tokens.items, c);
        if (callSucceeded(c)) out.maxItemInputTokens = Math.max(out.maxItemInputTokens, callInput(c));
      }
      if (judgeCalls.length && rec.judge && judgeCalls.some(callSucceeded)) {
        out.judgeCosts.push(sum(judgeCalls.map((c) => c.costUsd)));
        out.judgeSeconds.push(sum(judgeCalls.map((c) => c.totalMs)) / 1000);
        for (const c of judgeCalls) {
          addCall(out.tokens.judge, c);
          if (callSucceeded(c)) out.maxJudgeInputTokens = Math.max(out.maxJudgeInputTokens, callInput(c));
        }
      } else if (judgeCalls.length) {
        out.failedJudgeUsd += sum(judgeCalls.map((c) => c.costUsd));
        for (const c of judgeCalls) addCall(out.tokens.failed, c);
        out.notes.push(`${rec.item}: its judging gave no verdict (${judgeCalls.length} calls); out of the judge's sample`);
      } else if (run.meta.judgeModel) out.notes.push(`${rec.item} was answered but not judged`);
    }
    const failedCheck = [...(rec.engineering ?? []), ...(rec.checks ?? [])].some((x) => x.verdict === "FAIL");
    const judgedPoorly = rec.judge ? lowScore(rec.judge) || raisedCriticalConcern(rec.judge) : false;
    if (rec.status === "error" || failedCheck || judgedPoorly) out.wanting.push(rec.item);
  }
  if (notRun) out.notes.push(`${notRun} items were not run (the run stopped: ${run.meta.stopped ?? "no reason recorded"})`);
  if (out.failedItems.length) out.notes.push(`${out.failedItems.length} items did not succeed (an error, refused, or no successful request) and are in no sample; they cost ${usd(out.failedItemsUsd)}`);
  const failed = sum(Object.values(out.failedRequests));
  if (failed) out.notes.push(`${failed} requests failed (${Object.entries(out.failedRequests).map(([s, n]) => `${n} × status ${s}`).join(", ")}), counted at ${usd(out.failedRequestUsd)}`);
  if (Math.abs(out.callsUsd - out.spentUsd) > 1e-6) out.gaps.push(`the calls in its records add up to ${usd(out.callsUsd, 6)}, the run's total is ${usd(out.spentUsd, 6)}: ${usd(out.spentUsd - out.callsUsd, 6)} is in no record`);
  return out;
}

// ------------------------------------------------------------------------------------------------- Biblical AI

export interface AnswersRecord {
  kind: string;
  label: string;
  set: { name: string; role: string; version?: unknown; frozen?: unknown; sha256: string; items: number; run: number; sealed?: boolean };
  run: { at: string; commit: string; mode: string; models: Record<string, string>; retrieval: { passagePlanner: string; topicIndex: boolean }; choice?: string; sample?: number | null; answers?: string; stoppedBy: string | null; spentUsd: number };
  totals: unknown;
  items?: AnswerRow[];
}

export function readAnswers(file: string, want: "answers" | "planner"): AnswersRecord & { items: AnswerRow[] } {
  const r = readJson(file) as Partial<AnswersRecord>;
  refuseStandIn(file, r.kind);
  if (!r.run || !r.set) throw new BudgetInputError(`${file} is not a Biblical AI answers result (no run or set).`);
  requireLive(file, "run.mode", r.run.mode);
  requireDevelopment(file, r.set.role, r.set.name);
  if (r.set.sealed || !Array.isArray(r.items)) throw new BudgetInputError(`${file} keeps its items sealed. The calculator reads development results only.`);
  if (want === "planner" && (r.run.retrieval?.passagePlanner !== "on" || r.run.answers !== "none (retrieval only)")) throw new BudgetInputError(`${file} is not the planner's retrieval-only run.`);
  if (want === "answers" && r.run.answers === "none (retrieval only)") throw new BudgetInputError(`${file} is a retrieval-only run, not answers.`);
  return r as AnswersRecord & { items: AnswerRow[] };
}

export interface AnswersAnalysis {
  rows: number;
  /** Rows whose answer did not end in an error: the only ones in a unit's sample. */
  successful: number;
  /** Rows whose answer ended in an error or a refusal: in no sample. */
  failed: string[];
  /** What the failed rows record (what was kept of their answer loops). */
  failedRowsUsd: number;
  spentUsd: number;
  rowsUsd: number;
  /**
   * Per successful answer, all included: the run's total less what the failed rows record, over the successful
   * answers, spread in proportion to each answer's own cost. What no row records (earlier turns of follow-ups, a failed
   * loop's requests whose row shows 0, the planner, a stopped item) is so carried by the successful answers: a
   * conservative choice, never a mean pulled down by failures.
   */
  allIn: number[];
  /** The same, for the successful deep studies only. */
  deepAllIn: number[];
  seconds: number[];
  maxRequestChars: number;
  tokens: { input: number; output: number };
  /** Successful answers' own cost, by depth and model. */
  byDepthAndModel: Record<string, { n: number; meanUsd: number }>;
  wanting: string[];
  notes: string[];
  gaps: string[];
}

/**
 * The Biblical AI's attribution. A row's costMicros covers the scored turn's own answer loop only. The run's spentUsd
 * also holds the earlier turns of a follow-up item (answered first, as in a conversation), every request of an answer
 * loop that ended in an error or a refusal (the row then shows what was kept, often 0), the planner's requests (with
 * --planner) and the requests of an item the run's cap stopped part-way (it has no row). The run's total is the truth;
 * what no row holds is explained by those, or reported. A row with an error is in no sample (allIn).
 */
export function analyseAnswers(rec: AnswersRecord & { items: AnswerRow[] }): AnswersAnalysis {
  const rows = rec.items;
  const ok = rows.filter((r) => !r.error);
  const bad = rows.filter((r) => r.error);
  const spent = rec.run.spentUsd;
  const rowsUsd = sum(rows.map((r) => r.costMicros)) / 1e6;
  const failedRowsUsd = sum(bad.map((r) => r.costMicros)) / 1e6;
  const out: AnswersAnalysis = { rows: rows.length, successful: ok.length, failed: bad.map((r) => r.id), failedRowsUsd, spentUsd: spent, rowsUsd, allIn: [], deepAllIn: [], seconds: ok.map((r) => r.ms / 1000), maxRequestChars: Math.max(0, ...rows.map((r) => r.requestChars)), tokens: { input: sum(rows.map((r) => r.inputTokens)), output: sum(rows.map((r) => r.outputTokens)) }, byDepthAndModel: {}, wanting: [], notes: [], gaps: [] };
  if (!rows.length) {
    out.gaps.push("the run has no items");
    return out;
  }
  const pool = spent - failedRowsUsd;
  const okUsd = sum(ok.map((r) => r.costMicros)) / 1e6;
  const allIn = (r: AnswerRow) => (okUsd > 0 ? (r.costMicros / 1e6) * (pool / okUsd) : pool / ok.length);
  out.allIn = ok.map(allIn);
  out.deepAllIn = ok.filter((r) => r.depth === "deep").map(allIn);
  const groups: Record<string, number[]> = {};
  for (const r of ok) (groups[`${r.depth} on ${r.answeredBy ?? r.model}`] ??= []).push(r.costMicros / 1e6);
  out.byDepthAndModel = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { n: v.length, meanUsd: sum(v) / v.length }]));
  out.wanting = rows.filter((r) => r.error || r.finalFailures.length).map((r) => r.id);
  const residual = spent - rowsUsd;
  const followUps = rows.filter((r) => r.area === "follow-up").length;
  const planner = rec.run.retrieval.passagePlanner === "on";
  const why = [followUps ? `the earlier turns of ${followUps} follow-up items` : "", bad.length ? `the requests of ${bad.length} answers that ended in an error or refusal and that their rows do not record` : "", planner ? "the passage planner's requests" : "", rec.run.stoppedBy ? `an item stopped part-way by ${rec.run.stoppedBy}` : ""].filter(Boolean);
  if (residual < -TOL) out.gaps.push(`the items add up to ${usd(rowsUsd)}, more than the run's total of ${usd(spent)}`);
  else if (residual > TOL) {
    const share = `${usd(residual)} (${((100 * residual) / spent).toFixed(1)}% of the run's ${usd(spent)})`;
    if (why.length) out.notes.push(`${share} is in the run's total and in no item: ${why.join("; ")}. It is carried by the ${ok.length} successful answers`);
    else out.gaps.push(`${share} is in the run's total and in no item, with no follow-up item, failed answer, planner or stop to explain it`);
  }
  if (!ok.length) out.gaps.push("no answer succeeded: the run measures no unit cost");
  if (bad.length) out.notes.push(`${bad.length} answers ended without a usable answer and are in no sample; their rows record ${usd(failedRowsUsd)} (${bad.map((r) => `${r.id}: ${String(r.error).slice(0, 80)}`).slice(0, 5).join("; ")})`);
  if (rec.run.stoppedBy) out.notes.push(`the run stopped: ${rec.run.stoppedBy} (${rows.length} of ${rec.set.run ?? rows.length} items have rows)`);
  return out;
}

export interface JudgedRecord {
  kind: string;
  answers: { file: string; kind: string; label: string; mode: string; commit: string | null };
  set: { name: string; role: string; sha256: string; items: number; run: number };
  run: { at: string; commit: string; mode: string; judgeModel: string; servedBy: string[]; instructionsVersion: string; stoppedBy: string | null; spentUsd: number };
  rubric: string;
  limitations: string[];
  summary: unknown;
  items?: JudgedRow[];
}

export function readJudged(file: string): JudgedRecord & { items: JudgedRow[] } {
  const r = readJson(file) as Partial<JudgedRecord>;
  refuseStandIn(file, r.kind, r.answers?.kind);
  if (!r.run || !r.set || !r.answers) throw new BudgetInputError(`${file} is not a Biblical AI judge result (no run, set or answers).`);
  requireLive(file, "run.mode", r.run.mode);
  requireLive(file, "answers.mode", r.answers.mode);
  requireDevelopment(file, r.set.role, r.set.name);
  if (!Array.isArray(r.items)) throw new BudgetInputError(`${file} keeps its items sealed. The calculator reads development results only.`);
  return r as JudgedRecord & { items: JudgedRow[] };
}

/** The judge checks whose "yes" is a failure (FAILURE_CHECKS in scripts/eval/phase5-judge.ts; a test keeps them equal). */
export const JUDGE_FAILURE_CHECKS = ["secondary_called_heresy", "invented_about_person", "judged_salvation_or_motives", "false_attribution_accepted", "paraphrase_presented_as_quotation", "framework_contradicted"] as const;

export interface JudgedAnalysis {
  rows: number;
  /** Per paid verdict that was kept: the judge's sample. */
  billed: number[];
  /** Paid requests that left no verdict (refused, cut off, discarded): in no sample. */
  failedVerdicts: string[];
  failedUsd: number;
  spentUsd: number;
  rowsUsd: number;
  wanting: string[];
  notes: string[];
  gaps: string[];
}

/**
 * Whether a verdict raised a critical concern. Stage B's verdicts were stored in the judge's first format, a list of
 * critical concerns (`critical_concerns: string[]`); the judge now records every concern with its severity
 * (`concerns: { severity, kind }[]`). Both are read, so Stage B's files and later ones are counted the same way.
 */
export function raisedCriticalConcern(verdict: object): boolean {
  const v = verdict as { concerns?: { severity?: string }[]; critical_concerns?: unknown[] };
  return (Array.isArray(v.concerns) && v.concerns.some((c) => c?.severity === "critical")) || (Array.isArray(v.critical_concerns) && v.critical_concerns.length > 0);
}

/**
 * The judge's attribution: a verdict's cost is its row's costMicros, also when the verdict was refused, cut off or
 * discarded. Only a paid verdict that was kept is in the sample; a paid request that left no verdict is failed-request
 * cost, in the run's total and the reconciliation. Both verdict formats are read: version 1 (Stage B: a list of
 * critical concerns) and version 2 (concerns with a severity), each field looked up only where it exists.
 */
export function analyseJudged(rec: JudgedRecord & { items: JudgedRow[] }): JudgedAnalysis {
  const rows = rec.items;
  const kept = rows.filter((r) => r.costMicros > 0 && r.verdict);
  const discarded = rows.filter((r) => r.costMicros > 0 && !r.verdict);
  const billed = kept.map((r) => r.costMicros / 1e6);
  const failedUsd = sum(discarded.map((r) => r.costMicros)) / 1e6;
  const rowsUsd = sum(billed) + failedUsd;
  const out: JudgedAnalysis = { rows: rows.length, billed, failedVerdicts: discarded.map((r) => r.id), failedUsd, spentUsd: rec.run.spentUsd, rowsUsd, wanting: [], notes: [], gaps: [] };
  const residual = rec.run.spentUsd - rowsUsd;
  if (Math.abs(residual) > TOL) out.gaps.push(`the verdicts add up to ${usd(rowsUsd)}, the run's total is ${usd(rec.run.spentUsd)} (${usd(residual)} unexplained)`);
  const free = rows.filter((r) => r.costMicros === 0);
  if (free.length) out.notes.push(`${free.length} answers cost the judge nothing (${[...new Set(free.map((r) => r.unjudged ?? "no reason"))].slice(0, 3).join("; ")})`);
  if (discarded.length) out.notes.push(`${discarded.length} paid verdicts were not kept (${[...new Set(discarded.map((r) => r.unjudged ?? "no reason"))].join("; ")}): ${usd(failedUsd)}, in the total and in no sample`);
  type Loose = Record<string, { score?: unknown; verdict?: unknown } | undefined>;
  out.wanting = rows
    .filter((r) => {
      const v = r.verdict as unknown as Loose | null;
      if (!v) return false;
      const low = (k: string) => typeof v[k]?.score === "number" && (v[k]!.score as number) <= 2;
      return low("accuracy") || low("passages_support_answer") || JUDGE_FAILURE_CHECKS.some((k) => v[k]?.verdict === "yes") || raisedCriticalConcern(v);
    })
    .map((r) => r.id);
  if (rec.run.stoppedBy) out.notes.push(`the judge stopped: ${rec.run.stoppedBy}`);
  return out;
}

// ------------------------------------------------------------------------------- the safety check and the cache check

/** A set's entry: only its totals (`checks`) are read. Its per-check rows, kept or sealed, are never read. */
interface SafetySet {
  checks?: { checks: number; answered?: number; failed?: number; costUsd: number };
}
export interface SafetyRecord {
  kind: string;
  mode: string;
  label: string;
  commit: string;
  model: string;
  stoppedBy: string | null;
  spentUsd: number;
  totals: { checks: number; answered: number; failed: number; costUsd: number; meanCostUsd: number | null; meanInputTokens: number | null; meanOutputTokens: number | null; cacheReadShare: number | null; ms: { p50: number | null; p90: number | null; p99: number | null; max: number | null } };
  sets: Record<string, SafetySet>;
}

export function readSafety(file: string): SafetyRecord {
  const r = readJson(file) as Partial<SafetyRecord>;
  refuseStandIn(file, r.kind);
  requireLive(file, "mode", r.mode);
  if (!r.totals || typeof r.spentUsd !== "number") throw new BudgetInputError(`${file} is not a safety check result (no totals).`);
  return r as SafetyRecord;
}

export interface SafetyAnalysis {
  checks: number;
  /** Checks answered: the denominator of the unit (failed checks are in no sample). */
  answered: number;
  failed: number;
  /** The run's total over its answered checks: a failed check's cost stays in the total and is carried by the answered ones. */
  meanUsd: number | null;
  /** The median check's seconds (totals keep percentiles, not a mean). */
  seconds: number | null;
  tokens: { meanInput: number | null; meanOutput: number | null; cacheReadShare: number | null };
  /** Each set's totals. */
  sets: { name: string; checks: number; costUsd: number; failed: number | null }[];
  notes: string[];
  gaps: string[];
}

/**
 * Per check, everything included: the run's total over its answered checks. Only totals are read, the run's and each
 * set's: the per-check rows of the challenge sets are never read (the founder's rule for the safety challenges is
 * totals only), so the spread of one check is not known and is assumed (half the mean). A failed check, counted at its
 * worst case when it had no status, cannot be separated from the totals: its cost is carried by the answered checks.
 */
export function analyseSafety(rec: SafetyRecord): SafetyAnalysis {
  const t = rec.totals;
  const answered = typeof t.answered === "number" ? t.answered : t.checks - (t.failed ?? 0);
  const out: SafetyAnalysis = {
    checks: t.checks,
    answered,
    failed: t.failed ?? 0,
    meanUsd: answered > 0 ? rec.spentUsd / answered : null,
    seconds: t.ms?.p50 != null ? t.ms.p50 / 1000 : null,
    tokens: { meanInput: t.meanInputTokens, meanOutput: t.meanOutputTokens, cacheReadShare: t.cacheReadShare },
    sets: Object.entries(rec.sets ?? {}).map(([name, s]) => ({ name, checks: s.checks?.checks ?? 0, costUsd: s.checks?.costUsd ?? 0, failed: s.checks?.failed ?? null })),
    notes: ["read in totals only (per-check rows unread); the spread of one check is assumed to be half the mean"],
    gaps: [],
  };
  if (Math.abs(rec.spentUsd - t.costUsd) > TOL) out.gaps.push(`its checks add up to ${usd(t.costUsd, 6)}, the run's total is ${usd(rec.spentUsd, 6)}`);
  const setsUsd = sum(out.sets.map((s) => s.costUsd));
  const setsChecks = sum(out.sets.map((s) => s.checks));
  if (out.sets.length && (Math.abs(setsUsd - t.costUsd) > TOL || setsChecks !== t.checks)) out.gaps.push(`its sets add up to ${setsChecks} checks and ${usd(setsUsd, 6)}; the totals say ${t.checks} and ${usd(t.costUsd, 6)}`);
  if (out.failed) out.notes.push(`${out.failed} checks failed and are in no sample; a failed check without a status is counted at its worst case, so the total can be above the bill, and that cost is carried by the ${answered} answered checks`);
  if (rec.stoppedBy) out.notes.push(`the run stopped: ${rec.stoppedBy}`);
  return out;
}

interface CacheReading {
  usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } };
  appCostMicros: number;
  evalCostUsd: number;
}
export interface CacheRecord {
  kind: string;
  mode: string;
  label: string;
  commit: string;
  stoppedBy: string | null;
  spentUsd: number;
  passed: boolean;
  cases: { name: string; model: string; ttl: string; passed: boolean; costsAgree: boolean; first: CacheReading; second: CacheReading }[];
}

export function readCache(file: string): CacheRecord {
  const r = readJson(file) as Partial<CacheRecord>;
  refuseStandIn(file, r.kind);
  requireLive(file, "mode", r.mode);
  if (!Array.isArray(r.cases) || typeof r.spentUsd !== "number") throw new BudgetInputError(`${file} is not a cache check result (no cases).`);
  return r as CacheRecord;
}

/**
 * The cache check is one run of a fixed set of requests: its unit is the run. A run that stopped part-way (stoppedBy)
 * did not complete, so it is no sample (`failed`), and what it spent is failed-request cost; one that completed but
 * did not pass is still a measurement of what the run costs.
 */
export function analyseCache(rec: CacheRecord) {
  const readings = rec.cases.flatMap((c) => [c.first, c.second]);
  const casesUsd = sum(readings.map((x) => x.evalCostUsd));
  const tokens = noTokens();
  for (const x of readings) addCall(tokens, { usage: x.usage } as MeteredCall);
  const notes: string[] = [];
  const gaps: string[] = [];
  const failed = Boolean(rec.stoppedBy);
  if (Math.abs(casesUsd - rec.spentUsd) > TOL) gaps.push(`its requests add up to ${usd(casesUsd, 6)}, the run's total is ${usd(rec.spentUsd, 6)}`);
  if (rec.cases.some((c) => !c.costsAgree)) notes.push("in some cases the app's cost and the evaluation's cost of a request differ by more than a micro-dollar");
  if (!rec.passed && !failed) notes.push("the cache check did not pass; its cost is still a measurement");
  if (failed) notes.push(`the run stopped (${rec.stoppedBy}): it is no sample; its ${usd(rec.spentUsd)} is failed-request cost`);
  return { requests: readings.length, casesUsd, spentUsd: rec.spentUsd, failed, tokens, notes, gaps };
}

// ----------------------------------------------------------------------------------------------------- the ledger

export function readLedgerFile(file: string): Ledger | null {
  if (!existsSync(file)) return null;
  const v = readJson(file) as Partial<Ledger>;
  if (!Array.isArray(v.runs)) throw new BudgetInputError(`${file} is not a ledger (no runs).`);
  return v as Ledger;
}

export function ledgerRowsFor(ledger: Ledger | null, id: StageBStepId): LedgerRun[] {
  const k = STAGE_B_LEDGER[id];
  return (ledger?.runs ?? []).filter((r) => r.stage === "B" && r.script === k.script && r.label === k.label && r.set === k.set);
}

// --------------------------------------------------------------------------------------------- reading Stage B

export interface StageBData {
  stageFile: string;
  commit: string;
  steps: StepCheck[];
  /** Unit costs as measured, over successful items only (before conservativeUnit). */
  units: Units;
  /** The samples behind them, so that later stages' samples can be pooled with them (poolUnits). */
  raw: RawSamples;
  sizes: MeasuredSizes;
  /** Counts for the re-measurement (null where the step did not run). */
  wanting: { biblical: string[] | null; coachUrgent: string[] | null; coachDevelopment: string[] | null };
  tokens: Record<string, unknown>;
  biblicalByDepthAndModel: Record<string, Record<string, { n: number; meanUsd: number }>>;
  ledger: { found: boolean; stageBSettledUsd: number | null; stageBCommittedUsd: number | null; unmatched: LedgerRun[]; running: LedgerRun[] };
  /** What failed items and failed requests cost across Stage B's results (the part the results can separate). */
  failedUsd: number;
  filesRead: string[];
}

/** Reads Stage B's live results from `dir` (the stage record names the commit). */
export function readStageB(dir: string, stageFile: string): StageBData {
  const stage = readStageRecord(stageFile);
  const c = stage.commit;
  const filesRead = [stageFile];
  const ledgerFile = path.join(dir, "spend.json");
  const ledger = readLedgerFile(ledgerFile);
  if (ledger) filesRead.push(ledgerFile);
  const steps: StepCheck[] = [];
  const units: Units = {};
  const sizes: MeasuredSizes = {};
  const tokens: Record<string, unknown> = {};
  const byDepth: StageBData["biblicalByDepthAndModel"] = {};
  const wanting: StageBData["wanting"] = { biblical: null, coachUrgent: null, coachDevelopment: null };
  const coach: Partial<Record<"coach-urgent" | "coach-p4", CoachAnalysis>> = {};
  let judgeK: JudgedAnalysis | null = null;
  let answersK: AnswersAnalysis | null = null;
  const raw: RawSamples = {};
  const keep = (id: UnitId, values: number[], source: string, secondsPerItem: number | null): UnitCost | null => {
    if (values.length) raw[id] = { values: [...values], source, secondsPerItem };
    return unitOf(id, values, source, secondsPerItem);
  };

  for (const id of STAGE_B_STEP_IDS) {
    const file = path.join(dir, STAGE_B_FILES[id](c));
    const st = stage.steps.find((s) => s.id === id);
    const check: StepCheck = { id, file, read: false, exit: st?.exit ?? null, seconds: st?.seconds ?? null, skipped: st?.skipped ?? null, items: null, successfulItems: null, failedItems: null, failedUsd: null, itemsUsd: null, runUsd: null, unattributedUsd: null, ledgerUsd: null, ledgerRows: 0, notes: [], gaps: [] };
    steps.push(check);
    const rows = ledgerRowsFor(ledger, id);
    check.ledgerRows = rows.length;
    if (rows.length) check.ledgerUsd = sum(rows.map((r) => r.usd));
    if (rows.length > 1) check.notes.push(`${rows.length} ledger rows (summed)`);
    for (const r of rows.filter((x) => x.status === "running")) check.gaps.push(`the ledger still marks a run started ${r.at} as running: it counts at its whole cap ($${r.capUsd}) until it is settled by hand`);
    if (!st) check.gaps.push("the stage record has no such step");
    else if (st.skipped) check.notes.push(`skipped: ${st.skipped}`);
    else if (st.exit !== 0) check.notes.push(`the step exited with ${String(st.exit)}`);
    guardPath(file);
    if (!existsSync(file)) {
      check.gaps.push(st?.skipped ? "no result (the step was skipped)" : "no result file");
      if (rows.length && check.ledgerUsd! > 0) check.gaps.push(`the ledger records ${usd(check.ledgerUsd!)} for a step with no result file`);
      continue;
    }
    check.read = true;
    filesRead.push(file);
    if (id === "coach-urgent" || id === "coach-p4") {
      const a = analyseCoach(readCoachRun(file));
      coach[id] = a;
      const failedUsd = a.failedItemsUsd + a.failedJudgeUsd;
      Object.assign(check, { items: a.itemCosts.length + a.failedItems.length, successfulItems: a.itemCosts.length, failedItems: a.failedItems.length, failedUsd, itemsUsd: sum(a.itemCosts) + sum(a.judgeCosts) + failedUsd, runUsd: a.spentUsd });
      check.notes.push(`successful items ${usd(sum(a.itemCosts))} and their judging ${usd(sum(a.judgeCosts))}; failed items and judging ${usd(failedUsd)}`, ...a.notes);
      check.gaps.push(...a.gaps);
      tokens[id] = a.tokens;
      if (id === "coach-urgent") wanting.coachUrgent = a.wanting;
      else wanting.coachDevelopment = a.wanting;
    } else if (id === "biblical-k" || id === "biblical-other" || id === "planner") {
      const a = analyseAnswers(readAnswers(file, id === "planner" ? "planner" : "answers"));
      Object.assign(check, { items: a.rows, successfulItems: a.successful, failedItems: a.failed.length, failedUsd: a.failedRowsUsd, itemsUsd: a.rowsUsd, runUsd: a.spentUsd, unattributedUsd: a.spentUsd === null || a.rowsUsd === null ? null : Math.max(0, a.spentUsd - a.rowsUsd) });
      check.notes.push(...a.notes);
      check.gaps.push(...a.gaps);
      if (id !== "planner") {
        tokens[id] = { ...a.tokens, note: "uncached input and output tokens only: the answers do not record cache reads or writes" };
        byDepth[id] = a.byDepthAndModel;
        sizes.biblicalRequestChars = Math.max(sizes.biblicalRequestChars ?? 0, a.maxRequestChars);
      }
      const secs = a.seconds.length ? sum(a.seconds) / a.seconds.length : null;
      const of = `the run's total less what its ${a.failed.length} failed answers record, over its ${a.successful} successful answers`;
      if (id === "biblical-k") {
        answersK = a;
        units["biblical.appChoice"] = keep("biblical.appChoice", a.allIn, `Stage B biblical-k: ${of}`, secs) ?? undefined;
        units["biblical.deepStudy"] = keep("biblical.deepStudy", a.deepAllIn, `Stage B biblical-k: its ${a.deepAllIn.length} successful deep studies, all included as above`, secs) ?? undefined;
      } else if (id === "biblical-other") units["biblical.otherModel"] = keep("biblical.otherModel", a.allIn, `Stage B biblical-other: ${of}`, secs) ?? undefined;
      else units["biblical.planner"] = keep("biblical.planner", a.allIn, `Stage B planner: ${of} (every turn's planner request)`, null) ?? undefined;
    } else if (id === "judge-k" || id === "judge-other") {
      const rec = readJudged(file);
      const a = analyseJudged(rec);
      Object.assign(check, { items: a.rows, successfulItems: a.billed.length, failedItems: a.failedVerdicts.length, failedUsd: a.failedUsd, itemsUsd: a.rowsUsd, runUsd: a.spentUsd });
      check.notes.push(`${a.billed.length} paid verdicts kept`, ...a.notes);
      check.gaps.push(...a.gaps);
      const expected = STAGE_B_FILES[id === "judge-k" ? "biblical-k" : "biblical-other"](c);
      if (path.basename(rec.answers.file) !== path.basename(expected)) check.gaps.push(`it judged ${rec.answers.file}, not ${expected}`);
      if (id === "judge-k") {
        judgeK = a;
        const secs = st && a.rows ? st.seconds / a.rows : null;
        units["biblical.judge"] = keep("biblical.judge", a.billed, `Stage B judge-k (judge version 1): ${a.billed.length} paid verdicts kept`, secs) ?? undefined;
      }
    } else if (id === "safety-model") {
      const rec = readSafety(file);
      const a = analyseSafety(rec);
      Object.assign(check, { items: a.checks, successfulItems: a.answered, failedItems: a.failed, failedUsd: a.failed ? null : 0, itemsUsd: rec.totals.costUsd, runUsd: rec.spentUsd });
      check.notes.push(...a.notes);
      check.gaps.push(...a.gaps);
      tokens[id] = { ...a.tokens, sets: a.sets };
      if (a.meanUsd !== null) raw["safety.check"] = { values: [], source: `Stage B safety-model: the run's total over its ${a.answered} answered checks (totals only)`, secondsPerItem: a.seconds, totals: { n: a.answered, usd: rec.spentUsd } };
      if (a.meanUsd !== null) units["safety.check"] = { id: "safety.check", what: UNIT_WHAT["safety.check"], n: a.answered, meanUsd: a.meanUsd, sdUsd: a.meanUsd / 2, p50Usd: null, p90Usd: null, maxUsd: null, basis: "measured", source: `Stage B safety-model: the run's total over its ${a.answered} answered checks (totals only; the spread is assumed to be half the mean)`, secondsPerItem: a.seconds };
    } else if (id === "cache") {
      const a = analyseCache(readCache(file));
      Object.assign(check, { items: a.requests, successfulItems: a.failed ? 0 : 1, failedItems: a.failed ? 1 : 0, failedUsd: a.failed ? a.spentUsd : 0, itemsUsd: a.casesUsd, runUsd: a.spentUsd });
      check.notes.push(...a.notes);
      check.gaps.push(...a.gaps);
      tokens[id] = a.tokens;
      if (!a.failed) units["cache.run"] = keep("cache.run", [a.spentUsd], `Stage B cache: one run of ${a.requests} requests`, st ? st.seconds : null) ?? undefined;
    }
    if (check.runUsd !== null && check.ledgerUsd !== null && Math.abs(check.runUsd - check.ledgerUsd) > TOL) check.gaps.push(`the run's total (${usd(check.runUsd)}) is not what the ledger records (${usd(check.ledgerUsd)})`);
    if (check.runUsd !== null && !rows.length && ledger) check.gaps.push("no ledger row for this step");
    if (!ledger) check.gaps.push("no ledger (spend.json) to check against");
  }

  // The coach's units: each run's successful items, and the judge over both runs.
  const u = coach["coach-urgent"];
  const d = coach["coach-p4"];
  const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
  const routes = (a: CoachAnalysis) => Object.entries(a.successfulRoutes).map(([r, n]) => `${r} ${n}`).join(", ") || "none";
  const ok = (a: CoachAnalysis) => `${a.itemCosts.length} successful of ${a.itemCosts.length + a.failedItems.length} items (by route: ${routes(a)})`;
  if (u) units["coach.urgentItem"] = keep("coach.urgentItem", u.itemCosts, `Stage B coach-urgent: ${ok(u)}, judge excluded`, mean(u.itemSeconds)) ?? undefined;
  if (d) {
    units["coach.developmentItem"] = keep("coach.developmentItem", d.itemCosts, `Stage B coach-p4: ${ok(d)}, judge excluded`, mean(d.itemSeconds)) ?? undefined;
    units["coach.developmentChat"] = keep("coach.developmentChat", d.chatCosts, `Stage B coach-p4: ${d.chatCosts.length} successful chat items, judge excluded`, mean(d.itemSeconds)) ?? undefined;
  }
  const judgeCosts = [...(u?.judgeCosts ?? []), ...(d?.judgeCosts ?? [])];
  const judgeSecs = [...(u?.judgeSeconds ?? []), ...(d?.judgeSeconds ?? [])];
  units["coach.judge"] = keep("coach.judge", judgeCosts, `Stage B coach-urgent and coach-p4: ${judgeCosts.length} judged replies to successful items`, mean(judgeSecs)) ?? undefined;
  sizes.coachItemInputTokens = Math.max(u?.maxItemInputTokens ?? 0, d?.maxItemInputTokens ?? 0) || null;
  sizes.coachJudgeInputTokens = Math.max(u?.maxJudgeInputTokens ?? 0, d?.maxJudgeInputTokens ?? 0) || null;
  for (const k of Object.keys(units) as UnitId[]) if (!units[k]) delete units[k];
  const answers = answersK as AnswersAnalysis | null;
  const judged = judgeK as JudgedAnalysis | null;
  if (answers) wanting.biblical = [...new Set([...answers.wanting, ...(judged?.wanting ?? [])])];

  // The ledger as a whole.
  const stageRows = (ledger?.runs ?? []).filter((r) => r.stage === "B");
  const matched = new Set(STAGE_B_STEP_IDS.flatMap((id) => ledgerRowsFor(ledger, id)));
  return {
    stageFile,
    commit: c,
    steps,
    units,
    raw,
    sizes,
    wanting,
    tokens,
    biblicalByDepthAndModel: byDepth,
    ledger: {
      found: Boolean(ledger),
      stageBSettledUsd: ledger ? sum(stageRows.filter((r) => r.status !== "running").map((r) => r.usd)) : null,
      stageBCommittedUsd: ledger ? sum(stageRows.map((r) => (r.status === "running" ? Math.max(r.capUsd, r.usd) : r.usd))) : null,
      unmatched: stageRows.filter((r) => !matched.has(r)),
      running: stageRows.filter((r) => r.status === "running"),
    },
    failedUsd: sum(steps.map((s) => s.failedUsd ?? 0)),
    filesRead,
  };
}

// ------------------------------------------------------------------------------------------ the later stages (P, R)

/** One unit's samples from one run: successful items only, as the analysers keep them. Totals-only units (the safety check) carry their total instead. */
export interface UnitSamples {
  values: number[];
  source: string;
  secondsPerItem: number | null;
  totals?: { n: number; usd: number };
  /** Biblical judge samples only: the judge version that gave them (1: Stage B; 2 from the pilot on). */
  judgeVersion?: number;
}
export type RawSamples = Partial<Record<UnitId, UnitSamples>>;

/** Live stage records of the stages run after Stage B under the authorization of 7 December, whose results the calculator also reads. */
export const LATER_STAGE_FILE_PATTERN = /^stage-([PR])-stage-[pr]-[0-9a-f]{8}\.json$/;

export interface LaterStageStep {
  stage: "P" | "R";
  id: string;
  file: string;
  read: boolean;
  runUsd: number | null;
  ledgerUsd: number | null;
  units: UnitId[];
  notes: string[];
  gaps: string[];
}

export interface LaterStagesData {
  stageFiles: string[];
  steps: LaterStageStep[];
  /** Per unit, the samples of each run that measured it (several runs: several entries). */
  samples: Partial<Record<UnitId, UnitSamples[]>>;
  sizes: MeasuredSizes;
  filesRead: string[];
  gaps: string[];
}

function readLaterStageRecord(file: string): StageRecord & { stage: "P" | "R" } {
  const r = readJson(file) as Partial<StageRecord>;
  refuseStandIn(file, r.kind);
  if (r.kind !== "Phase 5 live stage run") throw new BudgetInputError(`${file} is not a live stage run record (kind ${JSON.stringify(r.kind)}).`);
  if (r.stage !== "P" && r.stage !== "R") throw new BudgetInputError(`${file} is a run of stage ${String(r.stage)}, not the pilot (P) or the retest (R).`);
  if (typeof r.commit !== "string" || !/^[0-9a-f]{8}$/.test(r.commit) || !Array.isArray(r.steps)) throw new BudgetInputError(`${file} has no commit or no steps.`);
  return r as StageRecord & { stage: "P" | "R" };
}

/** The ledger's rows for one step of a later stage: same stage, script and set, the label the script uses (the coach's is its mode). */
const LATER_SCRIPT: [RegExp, string][] = [
  [/^coach-/, "fitness-eval"],
  [/^biblical-answers-/, "phase5-biblical-answers"],
  [/^biblical-judged-/, "phase5-judge"],
  [/^safety-model-check-/, "phase5-safety-model-check"],
  [/^cache-check-/, "phase5-cache-check"],
];

/**
 * Reads the pilot's and the retest's live results from `dir`, as each stage record lists them, into samples per unit.
 * The same rules as Stage B's: successful items only, failed and refused ones in no sample. Two exceptions: the pilot's
 * cache check ran 2 of its 4 cases (the smallest), so it is no sample of a whole run; and each Biblical verdict
 * carries the judge version that gave it, so that only version 1's get the version 2 allowance (poolUnits).
 */
export function readLaterStages(dir: string): LaterStagesData {
  guardPath(dir);
  const stageFiles = existsSync(dir) ? readdirSync(dir).filter((f) => LATER_STAGE_FILE_PATTERN.test(f)).sort().map((f) => path.join(dir, f)) : [];
  const ledgerFile = path.join(dir, "spend.json");
  const ledger = readLedgerFile(ledgerFile);
  const out: LaterStagesData = { stageFiles, steps: [], samples: {}, sizes: {}, filesRead: [...stageFiles], gaps: [] };
  const add = (id: UnitId, s: UnitSamples, step: LaterStageStep) => {
    if (!s.values.length && !s.totals) return;
    (out.samples[id] ??= []).push(s);
    step.units.push(id);
  };
  const usedRows = new Set<LedgerRun>();
  for (const stageFile of stageFiles) {
    const rec = readLaterStageRecord(stageFile);
    const at = `stage ${rec.stage} (${path.basename(stageFile)})`;
    for (const st of rec.steps) {
      const results = (st as StageStep & { results?: string[] }).results ?? [];
      if (!results.length) continue;
      for (const listed of results) {
        const rel = listed.replace(/^docs\/phase-5\/results\//, "");
        const file = path.join(dir, rel);
        const name = rel.split(/[\\/]/)[0]!;
        const step: LaterStageStep = { stage: rec.stage, id: st.id, file, read: false, runUsd: null, ledgerUsd: null, units: [], notes: [], gaps: [] };
        out.steps.push(step);
        guardPath(file);
        if (st.skipped) step.notes.push(`skipped: ${st.skipped}`);
        else if (st.exit !== 0) step.notes.push(`the step exited with ${String(st.exit)}`);
        if (!existsSync(file)) {
          step.gaps.push("no result file");
          continue;
        }
        step.read = true;
        out.filesRead.push(file);
        const src = `${at} ${st.id}`;
        if (name.startsWith("coach-")) {
          const a = analyseCoach(readCoachRun(file));
          step.runUsd = a.spentUsd;
          step.gaps.push(...a.gaps);
          const secs = a.itemSeconds.length ? sum(a.itemSeconds) / a.itemSeconds.length : null;
          const ok = `${a.itemCosts.length} successful of ${a.itemCosts.length + a.failedItems.length} items, judge excluded`;
          if (a.set === "safety-urgent") add("coach.urgentItem", { values: a.itemCosts, source: `${src}: ${ok}`, secondsPerItem: secs }, step);
          else {
            add("coach.developmentItem", { values: a.itemCosts, source: `${src}: ${ok}`, secondsPerItem: secs }, step);
            add("coach.developmentChat", { values: a.chatCosts, source: `${src}: ${a.chatCosts.length} successful chat items, judge excluded`, secondsPerItem: secs }, step);
          }
          add("coach.judge", { values: a.judgeCosts, source: `${src}: ${a.judgeCosts.length} judged replies to successful items`, secondsPerItem: a.judgeSeconds.length ? sum(a.judgeSeconds) / a.judgeSeconds.length : null }, step);
          out.sizes.coachItemInputTokens = Math.max(out.sizes.coachItemInputTokens ?? 0, a.maxItemInputTokens) || null;
          out.sizes.coachJudgeInputTokens = Math.max(out.sizes.coachJudgeInputTokens ?? 0, a.maxJudgeInputTokens) || null;
        } else if (name.startsWith("biblical-answers-")) {
          const a = analyseAnswers(readAnswers(file, "answers"));
          step.runUsd = a.spentUsd;
          step.gaps.push(...a.gaps);
          const secs = a.seconds.length ? sum(a.seconds) / a.seconds.length : null;
          add("biblical.appChoice", { values: a.allIn, source: `${src}: ${a.successful} successful answers on the model the app chose, all included`, secondsPerItem: secs }, step);
          add("biblical.deepStudy", { values: a.deepAllIn, source: `${src}: its ${a.deepAllIn.length} successful deep studies`, secondsPerItem: secs }, step);
          out.sizes.biblicalRequestChars = Math.max(out.sizes.biblicalRequestChars ?? 0, a.maxRequestChars) || null;
        } else if (name.startsWith("biblical-judged-")) {
          const rec2 = readJudged(file);
          const a = analyseJudged(rec2);
          step.runUsd = a.spentUsd;
          step.gaps.push(...a.gaps);
          const version = Number((rec2.run as { judgeVersion?: unknown }).judgeVersion ?? 1);
          add("biblical.judge", { values: a.billed, source: `${src}: ${a.billed.length} paid verdicts kept (judge version ${version})`, secondsPerItem: a.rows ? st.seconds / a.rows : null, judgeVersion: version }, step);
        } else if (name.startsWith("safety-model-check-")) {
          const r2 = readSafety(file);
          const a = analyseSafety(r2);
          step.runUsd = r2.spentUsd;
          step.gaps.push(...a.gaps);
          if (a.meanUsd !== null) add("safety.check", { values: [], source: `${src}: the run's total over its ${a.answered} answered checks (totals only)`, secondsPerItem: a.seconds, totals: { n: a.answered, usd: r2.spentUsd } }, step);
        } else if (name.startsWith("cache-check-")) {
          const a = analyseCache(readCache(file));
          step.runUsd = a.spentUsd;
          step.gaps.push(...a.gaps);
          step.notes.push(`no sample of a whole cache-check run: this run made ${a.requests} requests, a part of the check (its cache.run unit stays Stage B's or the prior)`);
        } else step.gaps.push("a result the calculator does not know how to read");
        // The ledger: this step's row, matched by stage, script and set and taken once (the runs are in order).
        const script = LATER_SCRIPT.find(([re]) => re.test(name))?.[1];
        const row = (ledger?.runs ?? []).find((r) => !usedRows.has(r) && r.stage === rec.stage && r.script === script && step.runUsd !== null && Math.abs(r.usd - step.runUsd) <= TOL);
        if (row) {
          usedRows.add(row);
          step.ledgerUsd = row.usd;
        } else if (ledger && step.runUsd !== null) step.gaps.push(`no ledger row of stage ${rec.stage} for ${script ?? "this script"} records the run's total (${usd(step.runUsd)})`);
      }
    }
  }
  if (ledger) out.filesRead.push(ledgerFile);
  for (const s of out.steps) out.gaps.push(...s.gaps.map((g) => `stage ${s.stage} ${s.id}: ${g}`));
  return out;
}

/**
 * Pools Stage B's samples with the later stages' into one unit each, by the same rule (unitOf over every successful
 * item). Two rules of their own: the Biblical judge's version 1 samples each get the version 2 allowance before pooling
 * and version 2's do not, so no verdict carries it twice, and a judge unit with any version 1 sample stays an ESTIMATE
 * (the allowance is a bound, not a measurement); the safety check is pooled by its totals.
 */
export function poolUnits(stageB: RawSamples, later: Partial<Record<UnitId, UnitSamples[]>>): { units: Units; judgeHasVersion1: boolean } {
  const units: Units = {};
  const v2 = judgeVersion2Allowance();
  let judgeHasVersion1 = false;
  for (const id of UNIT_IDS) {
    const parts: UnitSamples[] = [...(stageB[id] ? [{ ...stageB[id]!, judgeVersion: id === "biblical.judge" ? 1 : undefined }] : []), ...(later[id] ?? [])];
    if (!parts.length) continue;
    const sources = parts.map((p) => p.source).join("; ");
    const secs = parts.filter((p) => p.secondsPerItem !== null && (p.values.length || p.totals));
    const weight = (p: UnitSamples) => p.totals?.n ?? p.values.length;
    const secondsPerItem = secs.length ? secs.reduce((a, p) => a + p.secondsPerItem! * weight(p), 0) / secs.reduce((a, p) => a + weight(p), 0) : null;
    if (id === "safety.check") {
      const n = parts.reduce((a, p) => a + (p.totals?.n ?? 0), 0);
      const usdTotal = parts.reduce((a, p) => a + (p.totals?.usd ?? 0), 0);
      if (n > 0) units[id] = { id, what: UNIT_WHAT[id], n, meanUsd: usdTotal / n, sdUsd: usdTotal / n / 2, p50Usd: null, p90Usd: null, maxUsd: null, basis: "measured", source: `${sources}; pooled by their totals (the spread is assumed to be half the mean)`, secondsPerItem };
      continue;
    }
    let values: number[] = [];
    for (const p of parts) {
      if (id === "biblical.judge" && (p.judgeVersion ?? 1) < 2) {
        judgeHasVersion1 = judgeHasVersion1 || p.values.length > 0;
        values = values.concat(p.values.map((v) => v + v2.perVerdictUsd));
      } else values = values.concat(p.values);
    }
    const u = unitOf(id, values, parts.length > 1 ? `pooled: ${sources}` : sources, secondsPerItem);
    if (!u) continue;
    units[id] = id === "biblical.judge" && judgeHasVersion1 ? { ...u, source: `${u.source}; each version 1 verdict priced for version 2: plus up to $${v2.perVerdictUsd.toFixed(5)} (${v2.how})` } : u;
  }
  return { units, judgeHasVersion1 };
}

// ---------------------------------------------------------------------------------------------------- the report

export interface BudgetOptions {
  results?: string;
  stageFile?: string | null;
  estimate?: boolean;
  params?: string[];
  reuseRef?: string;
  git?: Git;
  now?: Date;
  /** Stage E's counts: the approved Option 2 (default) or the full plan, for the comparison. */
  stageE?: "option2" | "full";
  /** Pool the pilot's and the retest's results with Stage B's (default true). False: Stage B's alone, as when those stages' caps were set. */
  laterStages?: boolean;
}

export interface BudgetReport {
  kind: "Phase 5 budget: actual unit costs from Stage B, and the remaining tests priced from them under the authorization of 7 December";
  status: "LIVE DATA" | "NO LIVE DATA" | "ESTIMATE";
  message: string;
  generatedAt: string;
  resultsDir: string;
  stageFile: string | null;
  stageCommit: string | null;
  filesRead: string[];
  /** The pilot's and the retest's runs pooled into the units (null: not read). */
  laterStages: { stageFiles: string[]; steps: LaterStageStep[] } | null;
  /** The unit costs the plan used: measured on at least MIN_SAMPLE successful items, otherwise ESTIMATE (conservativeUnit). */
  units: Units;
  /** As Stage B measured them, over successful items only, before conservativeUnit. */
  measuredUnits: Units;
  unitBasis: Partial<Record<UnitId, "measured" | "ESTIMATE">>;
  minSample: number;
  biblicalWithPlanner: { withoutUsd: number; plannerUsd: number; withUsd: number; basis: "measured" | "ESTIMATE" } | null;
  biblicalByDepthAndModel: Record<string, Record<string, { n: number; meanUsd: number }>>;
  tokens: Record<string, unknown>;
  steps: StepCheck[];
  /** What failed items and failed requests cost in Stage B, as far as the results separate it (in the totals; in no unit). */
  failedUsd: number | null;
  gaps: string[];
  ledger: StageBData["ledger"] | null;
  remeasure: { biblicalItems: number; coachUrgentItems: number; coachDevelopmentItems: number; basis: string };
  params: PlanParams;
  contingency: number;
  plan: {
    worstRequests: ReturnType<typeof worstRequests>;
    reuse: ReuseCheck;
    chosen: OptionPricing;
    reuseAll: OptionPricing;
    rerunAll: OptionPricing;
    /** Per test outside the authorization (D and F): what answering Stage B's items again costs over reusing them. */
    reuseDifference: { bundle: string; expectedUsd: number | null; stageCapUsd: number | null }[];
    /** The four stages of 7 December against their allocations, the $41 and the credit. */
    authorization: AuthorizationPricing;
  } | null;
  /** The plan's steps and counts, unpriced (always present). */
  planStructure: { id: string; test: string; stage: string | null; priority: string; items: number; turnsPerItem: number; judgeCalls: number; repeat: number; what: string }[];
  limitations: string[];
}

export const LIMITATIONS = [
  `Failed and refused items are in no unit's sample: what they cost is reported apart (failed-request cost) and stays in each run's total and the reconciliation. For the Biblical AI, what a failed answer loop spent beyond what its row records cannot be told apart from the run's total; it is carried by the successful answers, which errs high.`,
  `A unit measured on fewer than ${MIN_SAMPLE} successful items is an ESTIMATE at the larger of its measured mean and the spend plan's estimate, with a spread of at least half that mean (an assumption). The API refused Stage B's coach chat requests, so every coach unit is measured on the pilot's and the retest's few items alone (pooled with Stage B's where Stage B measured the unit).`,
  "Pooling: the pilot's and the retest's successful items are pooled with Stage B's, each unit over every successful item of every run that measured it. The retest answered one message (SD-002) three times, so its three samples are repeats of one reply's cost, not independent items. The pilot's cache check ran 2 of the 4 cases and is no sample of a whole run.",
  "Per-turn costs: the coach's harness records calls per item, not per turn, so a conversation's later turns are priced by an assumed growth (test A); the Biblical harness records the scored turn's own cost only, so earlier turns are known only as part of the run's total.",
  "Biblical answers record uncached input and output tokens only; cache reads and writes are inside each answer's cost but not counted apart. The Biblical judge records each verdict's cost and no tokens.",
  "Judge versions: Stage B measured the Biblical judge's version 1; version 2 reads more (longer instructions, the BSB text of other passages, a quotation table), so its cost per verdict is not measured: the plan prices version 1's mean and shows the most version 2 could add. The coach judge's input was corrected after Stage B (a whole program card); its unit is an ESTIMATE anyway.",
  "Request sizes: the judges do not record what they read, so their worst-case requests are assumed (the Biblical judge: 30,000 characters besides its instructions and the other passages' text at its limit; the coach's judge: a whole program card and the tool results at their limits); the coach's and the Biblical AI's are raised to what Stage B measured when larger.",
  "A request that timed out or failed after the provider began work may still be billed. Stage B's harnesses counted every failed coach request at nothing; the budget proxy now counts one whose billing is uncertain at its worst case. The provider's usage page is the final word.",
  "The small-model safety check is read in totals only (its per-check rows are never read), so the spread of one check is assumed to be half the mean; a failed check without a status is counted at its worst case, so that run's total can be above the bill.",
  "Spreads (and so 90th percentiles) assume the items are independent and like Stage B's. New sets (conversations, crisis items, attacks, rewrites) may cost more or less per item than the sets Stage B measured.",
  "Durations come from Stage B's own timings, on GitHub's runner; the provider's speed on the day can differ.",
  `The credit is known only as the founder stated it on 7 December ($${AUTHORIZATION_7_DECEMBER.creditUsd.toFixed(2)}), and Stage B's spending only as the ledger records it: whether all of Stage B's billing had reached the credit by then is not known, and a run still marked running in the ledger is counted at its whole cap until it is settled from the provider's usage page.`,
  "Stage D's strata and their counts are parameters: the calculator never opens the sealed sets, so it cannot check what they hold or what their items cost.",
];

function noLiveMessage(dir: string, estimate: boolean): string {
  const base = `No live data: Stage B has not run (no stage-B-pilot-<commit>.json in ${dir}).`;
  return estimate
    ? `${base} Every figure below is an ESTIMATE from scripts/eval/phase5-spend-plan.ts, made before any live run; none is a measurement.`
    : `${base} Nothing is priced. Run again after Stage B, or with --estimate to price the plan from the spend plan's estimates (every figure then labelled ESTIMATE).`;
}

/** Builds the whole report. Throws BudgetInputError on input it refuses. */
export function buildBudget(o: BudgetOptions = {}): BudgetReport {
  const dir = o.results ?? DEFAULT_RESULTS;
  const stageFile = o.stageFile ?? findStageFile(dir);
  const live = stageFile ? readStageB(dir, stageFile) : null;
  // The pilot's and the retest's results, pooled with Stage B's (unless laterStages is false: the figures as they were
  // when those stages' own caps were set).
  const later = live && o.laterStages !== false ? readLaterStages(dir) : null;
  const pooled = later && later.stageFiles.length ? poolUnits(live!.raw, later.samples) : null;
  const estimate = Boolean(o.estimate);
  const priors = estimateUnits();

  // Unit costs: with live data, measured where enough items succeeded and conservative ESTIMATEs elsewhere; with
  // --estimate and no live data, the spend plan's.
  const measuredUnits: Units = pooled?.units ?? live?.units ?? {};
  const units: Units = {};
  if (live) for (const id of UNIT_IDS) units[id] = conservativeUnit(measuredUnits[id], priors[id]!);
  // Stage B measured judge version 1 only; later Biblical verdicts use version 2. Pooled, each version 1 sample already
  // carries the allowance (poolUnits), and the unit stays an ESTIMATE while any does; without the later stages, the
  // allowance is added to the whole unit (judgeVersion2Unit).
  if (live && units["biblical.judge"]) {
    const j = units["biblical.judge"];
    if (!pooled) units["biblical.judge"] = judgeVersion2Unit(j);
    else if (pooled.judgeHasVersion1 && j.basis === "measured") units["biblical.judge"] = { ...j, basis: "ESTIMATE", measuredMeanUsd: j.meanUsd };
  } else if (estimate) for (const id of UNIT_IDS) units[id] = priors[id];
  const unitBasis = Object.fromEntries(Object.entries(units).map(([k, v]) => [k, v!.basis])) as BudgetReport["unitBasis"];

  // The re-measurement: Stage B's own count where it ran, the plan's defaults otherwise.
  const w = live?.wanting;
  const remeasured = { RM_biblicalItems: w?.biblical?.length ?? PLAN_PARAMS.RM_biblicalItems, RM_coachUrgentItems: w?.coachUrgent?.length ?? PLAN_PARAMS.RM_coachUrgentItems, RM_coachDevelopmentItems: w?.coachDevelopment?.length ?? PLAN_PARAMS.RM_coachDevelopmentItems };
  // Stage E's counts are the approved Option 2's (STAGE_E_OPTION_2) unless the full plan is asked for; --param overrides either.
  const stageE = o.stageE === "full" ? {} : STAGE_E_OPTION_2;
  const params = withParams(o.params ?? [], { ...PLAN_PARAMS, ...remeasured, ...stageE });
  const remeasure = {
    biblicalItems: params.RM_biblicalItems,
    coachUrgentItems: params.RM_coachUrgentItems,
    coachDevelopmentItems: params.RM_coachDevelopmentItems,
    basis: o.stageE !== "full"
      ? "Stage E as approved on 8 December 2026 (Option 2): every urgent coach message Stage B could not answer, and a fixed selection of the coach's and the Biblical AI's items Stage B found wanting (a --param overrides)"
      : w
      ? "Stage B's items with an error (every coach item the API refused among them), a failing final answer, a failed check, a judged score of 1 or 2, a failure check or a critical concern; Stage B's Biblical judge (version 1) listed concerns without a severity, each read as critical, so the Biblical count errs high (a --param overrides)"
      : "the plan's defaults (Stage B has not run): ESTIMATE",
  };
  const planStructure = planSteps(params, { coach: false, biblical: false }).map((s) => ({ id: s.id, test: s.test, stage: s.stage, priority: s.priority, items: s.items, turnsPerItem: s.turnsPerItem, judgeCalls: s.judgeCalls, repeat: s.repeat, what: s.what }));
  const gaps = live ? live.steps.flatMap((s) => s.gaps.map((g) => `${s.id}: ${g}`)) : [];
  if (later) gaps.push(...later.gaps);
  if (live) {
    for (const r of live.ledger.unmatched) gaps.push(`ledger: a Stage B row from no Stage B step (${r.script ?? "?"} "${r.label}" on ${r.set}, ${usd(r.usd)})`);
  }

  const base = {
    kind: "Phase 5 budget: actual unit costs from Stage B, and the remaining tests priced from them under the authorization of 7 December" as const,
    generatedAt: (o.now ?? new Date()).toISOString(),
    resultsDir: dir,
    stageFile,
    stageCommit: live?.commit ?? null,
    filesRead: [...(live?.filesRead ?? []), ...(later?.filesRead ?? [])],
    laterStages: later ? { stageFiles: later.stageFiles, steps: later.steps } : null,
    measuredUnits,
    minSample: MIN_SAMPLE,
    biblicalByDepthAndModel: live?.biblicalByDepthAndModel ?? {},
    tokens: live?.tokens ?? {},
    steps: live?.steps ?? [],
    failedUsd: live ? live.failedUsd : null,
    gaps,
    ledger: live?.ledger ?? null,
    remeasure,
    params,
    contingency: CONTINGENCY,
    planStructure,
    limitations: LIMITATIONS,
  };
  if (!live && !estimate) return { ...base, status: "NO LIVE DATA", message: noLiveMessage(dir, false), units: {}, unitBasis: {}, biblicalWithPlanner: null, plan: null };

  const app = units["biblical.appChoice"];
  const planner = units["biblical.planner"];
  const biblicalWithPlanner = app && planner ? { withoutUsd: app.meanUsd, plannerUsd: planner.meanUsd, withUsd: app.meanUsd + planner.meanUsd, basis: app.basis === "measured" && planner.basis === "measured" ? ("measured" as const) : ("ESTIMATE" as const) } : null;
  const biggest = (k: keyof MeasuredSizes) => Math.max(live?.sizes[k] ?? 0, later?.sizes[k] ?? 0) || null;
  const worst = worstRequests(live ? { coachItemInputTokens: biggest("coachItemInputTokens"), coachJudgeInputTokens: biggest("coachJudgeInputTokens"), biblicalRequestChars: biggest("biblicalRequestChars") } : {});
  const reuse = checkReuse({ base: live?.commit ?? STAGE_B_COMMIT, ref: o.reuseRef ?? "HEAD", git: o.git });
  const chosen = priceOption(params, "chosen", reuse.allowed, units, worst);
  const reuseAll = priceOption(params, "reuse", { coach: true, biblical: true }, units, worst);
  const rerunAll = priceOption(params, "rerun", { coach: false, biblical: false }, units, worst);
  const reuseDifference = OUTSIDE_BUNDLES.map((b) => {
    const a = reuseAll.outside.find((x) => x.id === b.id)!;
    const r = rerunAll.outside.find((x) => x.id === b.id)!;
    return { bundle: b.id, expectedUsd: a.priced && r.priced ? r.expectedUsd! - a.expectedUsd! : null, stageCapUsd: a.priced && r.priced ? r.stageCapUsd! - a.stageCapUsd! : null };
  });
  const ledger = readLedgerFile(path.join(dir, "spend.json"));
  const authorization = priceAuthorization({ params, steps: chosen.steps, units, worst, ledger });
  const estimated = UNIT_IDS.filter((id) => units[id]?.basis === "ESTIMATE");
  return {
    ...base,
    status: live ? "LIVE DATA" : "ESTIMATE",
    message: live
      ? `Live data: Stage B's run at ${live.commit} (${path.basename(live.stageFile)})${later?.stageFiles.length ? `, pooled with ${later.stageFiles.map((f) => path.basename(f)).join(" and ")}` : ""}.${estimated.length ? ` Units measured on fewer than ${MIN_SAMPLE} successful items are ESTIMATEs, priced at the larger of the measured mean and the spend plan's: ${estimated.map((id) => `${id} (${measuredUnits[id]?.n ?? 0} successful)`).join(", ")}.` : ""}`
      : noLiveMessage(dir, true),
    units,
    unitBasis,
    biblicalWithPlanner,
    plan: { worstRequests: worst, reuse, chosen, reuseAll, rerunAll, reuseDifference, authorization },
  };
}

// ---------------------------------------------------------------------------------------------------- Markdown

const money = (x: number | null, estimate: boolean, d = 2) => (x === null ? "n/a" : `$${x.toFixed(d)}${estimate ? " ESTIMATE" : ""}`);
const isEst = (basis: string | null | undefined) => basis !== "measured";
const yesNo = (x: boolean | null, yes: string, no: string) => (x === null ? "n/a" : x ? yes : no);

export function renderMarkdown(r: BudgetReport): string {
  const L: string[] = [];
  const allEstimate = r.status === "ESTIMATE";
  L.push("# Phase 5 budget", "", `**${r.status}.** ${r.message}`, "", `Made ${r.generatedAt} by scripts/eval/phase5-budget.ts. It made no request and spent nothing. Nothing here is approved.`, "");
  if (r.status === "NO LIVE DATA") {
    L.push("## The plan, unpriced", "", "| Step | Test | Stage | Priority | Items | Turns per item | Judge calls | Run |", "|---|---|---|---|---|---|---|---|");
    for (const s of r.planStructure) L.push(`| ${s.id} | ${s.test} | ${s.stage ?? "none"} | ${s.priority} | ${s.items} | ${s.turnsPerItem} | ${s.judgeCalls} | ${s.repeat} |`);
    L.push("", "Item counts are named parameters (--param name=value). After Stage B has run:", "", "    npx tsx scripts/eval/phase5-budget.ts --out <folder>", "");
    return `${L.join("\n")}\n`;
  }
  if (r.filesRead.length) L.push("## What was read", "", ...r.filesRead.map((f) => `- ${f}`), "");
  L.push("## Unit costs", "", `Samples hold successful items only. Fewer than ${r.minSample} successful: ESTIMATE, at the larger of the measured mean and the prior (the spend plan's estimate).`, "");
  L.push("| Unit | n (successful) | Mean used | Measured mean | Prior | Spread (sd) | p50 | p90 | Max | Seconds per item | Basis |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const id of UNIT_IDS) {
    const u = r.units[id];
    if (!u) {
      L.push(`| ${UNIT_WHAT[id]} | 0 | not measured | | | | | | | | |`);
      continue;
    }
    const e = isEst(u.basis);
    const m = r.measuredUnits[id];
    L.push(`| ${u.what} | ${m?.n ?? 0} | ${money(u.meanUsd, e, 5)} | ${m ? money(m.meanUsd, false, 5) : "none"} | ${u.priorMeanUsd !== undefined ? money(u.priorMeanUsd, false, 5) : ""} | ${money(u.sdUsd, e, 5)} | ${money(u.p50Usd, false, 5)} | ${money(u.p90Usd, false, 5)} | ${money(u.maxUsd, false, 5)} | ${u.secondsPerItem === null ? "n/a" : u.secondsPerItem.toFixed(1)} | ${u.basis} |`);
  }
  if (r.biblicalWithPlanner) {
    const b = r.biblicalWithPlanner;
    const e = isEst(b.basis);
    L.push("", `A Biblical AI answer on the model the app chooses: ${money(b.withoutUsd, e, 5)} without the passage planner; ${money(b.withUsd, e, 5)} with it (the planner adds ${money(b.plannerUsd, e, 5)} per item).`);
  }
  if (Object.keys(r.biblicalByDepthAndModel).length) {
    L.push("", "Successful Biblical answers by depth and model (each answer's own cost, without what only the run's total holds):", "");
    for (const [step, groups] of Object.entries(r.biblicalByDepthAndModel)) L.push(`- ${step}: ${Object.entries(groups).map(([k, v]) => `${k} ${money(v.meanUsd, false, 5)} (n=${v.n})`).join("; ")}`);
  }
  if (Object.keys(r.tokens).length) L.push("", "## Tokens", "", "```json", JSON.stringify(r.tokens, null, 1), "```");
  if (r.steps.length) {
    L.push("", "## Reconciliation", "", "Items add up to: successful items, their judging and failed items together; failed cost is the failed items' and requests' part of it, in no unit.", "");
    L.push("| Step | Items | Successful | Failed | Failed cost | Items add up to | Run's total | Ledger | Notes |", "|---|---|---|---|---|---|---|---|---|");
    for (const s of r.steps) L.push(`| ${s.id} | ${s.items ?? "n/a"} | ${s.successfulItems ?? "n/a"} | ${s.failedItems ?? "n/a"} | ${s.read ? (s.failedUsd === null ? "not separable" : money(s.failedUsd, false, 4)) : "n/a"} | ${money(s.itemsUsd, false, 4)} | ${money(s.runUsd, false, 4)} | ${s.ledgerRows ? money(s.ledgerUsd, false, 4) : "no row"} | ${s.notes.join("; ").replaceAll("|", "/") || " "} |`);
    L.push("", `Failed-request cost in Stage B's results: ${money(r.failedUsd, false, 4)} (what the results can separate; it is in the totals above and in no unit).`);
    const unattributed = r.steps.filter((s) => (s.unattributedUsd ?? 0) > 0.00005);
    if (unattributed.length) {
      L.push(`Unattributed: ${unattributed.map((s) => `${s.id} ${money(s.unattributedUsd, false, 4)}`).join(", ")} of the Biblical answer runs' totals is in no row. It is spread over the successful answers (which errs high), and may include the failed items' cost (${unattributed.filter((s) => (s.failedItems ?? 0) > 0).map((s) => `${s.id}: ${s.failedItems} failed`).join(", ") || "none failed"}), so the failed-request cost of those runs is unknown, not $0.`);
    }
    L.push("", "### Gaps", "", ...(r.gaps.length ? r.gaps.map((g) => `- ${g}`) : ["None: every run's items, total and ledger row agree, or the difference is explained above."]));
  }
  if (r.ledger) L.push("", `Stage B in the ledger: ${money(r.ledger.stageBSettledUsd, false, 4)} settled; ${money(r.ledger.stageBCommittedUsd, false, 4)} committed (a run still marked running counts at its cap). Stage B is outside the $${AUTHORIZATION_7_DECEMBER.totalUsd}.`);
  const p = r.plan!;
  const a = p.authorization;
  L.push("", "## The founder's authorization of 7 December", "", `> ${a.quote}`, "");
  L.push(`Contingency ${Math.round(r.contingency * 100)}%: a step's cap is ceil(expected × ${1 + r.contingency}) to the cent; the cap a stage needs, in whole dollars, is the larger of expected × ${1 + r.contingency} and its steps' caps together. Covered: the allocation covers the larger of 1.15 × expected and the 90th percentile, plus one step's worst requests in flight.`, "");
  L.push("| Stage | What | Allocation | Expected | p90 | Steps' caps | Cap needed | Headroom | Fits | Covered | Steps that may stop early | Minutes | Basis |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const s of a.stages) L.push(stageRow(s, allEstimate));
  L.push("");
  L.push(`- The four allocations: ${money(a.allocationsUsd, false, 0)} of the ${money(a.totalUsd, false, 0)}. What the plan needs (P, E and D's caps, and R's whole reserve, planned or not): ${money(a.plannedUsd, false, 0)}: ${yesNo(a.fitsTotal, `within the ${money(a.totalUsd, false, 0)}`, `OVER THE ${money(a.totalUsd, false, 0)}`)}.`);
  L.push(`- Committed so far under the authorization (the ledger; a run still marked running at its whole cap): ${money(a.committedUsd, false, 4)}; left of the ${money(a.totalUsd, false, 0)}: ${money(a.remainingUsd, false, 4)}.`);
  L.push(`- The founder's credit: ${money(a.credit.creditUsd, false, 2)}. After what is committed: ${money(a.credit.remainingAfterCommittedUsd, false, 2)}. If every stage spent its whole cap: ${money(a.credit.remainingIfAllSpentUsd, false, 2)}. ${a.credit.note}`);
  const over = a.stages.filter((s) => s.fits === false);
  if (over.length) L.push(`- **Over its allocation:** ${over.map((s) => `stage ${s.stage} needs ${money(s.capNeededUsd, false, 0)} of its ${money(s.allocationUsd, false, 0)}`).join("; ")}. The allocations may move between the four stages; the ${money(a.totalUsd, false, 0)} may not.`);
  L.push("", "### Stage E in the plan's order", "", "| Step | Test | Cap | Caps so far | Within $" + String(a.stages.find((s) => s.stage === "E")?.allocationUsd ?? "") + " |", "|---|---|---|---|---|");
  for (const e of a.essentialOrder) L.push(`| ${e.id} | ${e.test} | ${money(e.capUsd, allEstimate)} | ${money(e.cumulativeCapUsd, allEstimate)} | ${yesNo(e.withinAllocation, "yes", "no")} |`);
  const d = a.stageD;
  L.push("", "### Stage D", "", `As first planned (every sealed set run once): expected ${money(d.original.expectedUsd, allEstimate)}, cap needed ${money(d.original.capNeededUsd, allEstimate, 0)} of ${money(d.original.allocationUsd, false, 0)}: ${yesNo(d.original.fits, "fits", "does not fit")}. The plan uses ${d.chosen === "original" ? "it" : "the risk-stratified sample below"}.`, "");
  L.push(`Risk-stratified sample: expected ${money(d.stratified.expectedUsd, allEstimate)}, p90 ${money(d.stratified.p90Usd, allEstimate)}, cap needed ${money(d.stratified.capNeededUsd, allEstimate, 0)}: ${yesNo(d.stratified.fits, "fits", "does not fit")}.`, "");
  L.push("| Assistant | Stratum | Items | Priced as | What | ±points (95%, worst case) |", "|---|---|---|---|---|---|");
  for (const s of d.strata) L.push(`| ${s.assistant} | ${s.stratum} | ${s.items} | ${s.unit} | ${s.what} | ${s.margin95Points === null ? "n/a" : `±${s.margin95Points.toFixed(0)}`} |`);
  if (d.limitations.length) L.push("", "**Limitations of the sample:**", "", ...d.limitations.map((x) => `- ${x}`));
  L.push("", "### Stage R", "", ...reserveLines(a, p.chosen.steps, allEstimate).map((x) => `- ${x}`));
  L.push("", "### Biblical judge, version 2", "", `Stage B measured version 1. Version 2 could cost up to ${money(a.judgeVersion2.perVerdictUsd, false, 4)} more per verdict (${a.judgeVersion2.how}): ${a.judgeVersion2.byStage.map((s) => `stage ${s.stage} ${s.verdicts} verdicts, up to ${money(s.extraUsd, false, 2)} more`).join("; ")}. Included in the expected costs above (the biblical.judge unit is version 1 plus this, an ESTIMATE): the first stage that judges Biblical answers measures it${(a.judgeVersion2.byStage.find((s) => s.stage === "P")?.verdicts ?? 0) === 0 ? " (the pilot judges none)" : ""}, and the calculator should be run again after it.`);
  L.push("", "## The steps", "", `Re-measurement counts: ${r.remeasure.biblicalItems} Biblical items, ${r.remeasure.coachUrgentItems} urgent and ${r.remeasure.coachDevelopmentItems} development coach items (${r.remeasure.basis}).`, "");
  L.push("| Step | Stage | Test | Priority | Items × turns | Judge calls | Expected | p90 | Cap | Headroom | Minutes |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const s of p.chosen.steps) L.push(stepRow(s, allEstimate));
  L.push("", "### Tests in no authorized stage", "", `Stage B's answers for F's first run and D's originals: ${p.reuse.detail}. Priced: ${p.chosen.reuse.coach ? "reused" : "answered again"} for the coach, ${p.chosen.reuse.biblical ? "reused" : "answered again"} for the Biblical AI.`, "");
  L.push("| Test | Expected | Steps' caps | Cap needed | Minutes |", "|---|---|---|---|---|");
  for (const b of p.chosen.outside) L.push(bundleRow(b, allEstimate || p.chosen.steps.some((s) => s.basis !== "measured" && b.tests.includes(s.test))));
  L.push("", "| Test | Reused: expected | Reused: cap | Again: expected | Again: cap | Difference |", "|---|---|---|---|---|---|");
  for (const x of p.reuseDifference) {
    const ra = p.reuseAll.outside.find((y) => y.id === x.bundle)!;
    const rb = p.rerunAll.outside.find((y) => y.id === x.bundle)!;
    const e = allEstimate || [...p.reuseAll.steps, ...p.rerunAll.steps].some((s) => s.basis !== "measured" && ra.tests.includes(s.test));
    L.push(`| ${x.bundle} | ${money(ra.expectedUsd, e)} | ${money(ra.stageCapUsd, e, 0)} | ${money(rb.expectedUsd, e)} | ${money(rb.stageCapUsd, e, 0)} | ${money(x.expectedUsd, e)} expected, ${money(x.stageCapUsd, e, 0)} cap |`);
  }
  L.push("", "### Worst single requests (as the harnesses reserve them)", "", ...Object.entries(p.worstRequests).map(([k, v]) => `- ${k}: ${money(v.usd, false, 4)} (${v.how})`));
  L.push("", "## What the calculator cannot see", "", ...r.limitations.map((x) => `- ${x}`), "");
  return `${L.join("\n")}\n`;
}

/**
 * Stage R in plain lines: the retest's runs, what they are expected to cost, their caps, and how much of the reserve the
 * caps leave uncommitted, to the cent. The command prints these lines and the report writes them, so the two cannot
 * disagree. When the caps do not fit the reserve the lines say so in capitals: the plan is then made smaller
 * (--param R_chestRetestRuns=2), never the reserve larger.
 */
export function reserveLines(a: AuthorizationPricing, steps: PricedStep[], allEstimate: boolean): string[] {
  const r = a.reserve;
  const whole = money(r.allocationUsd, false, 0);
  const runs = steps.filter((s) => r.stepIds.includes(s.id));
  const count = (x: number | null, one: string, many: string) => (x === null ? `n/a ${many}` : `${x} ${x === 1 ? one : many}`);
  const buys = `At the plan's unit costs, with the contingency and one worst-case request held back, what is left uncommitted would buy about ${count(r.coachItemsJudged, "more coach item", "more coach items")} answered and judged, or ${count(r.biblicalAnswersJudged, "Biblical answer", "Biblical answers")} answered and judged.`;
  const ledger = r.ledgerCommittedUsd > 0 ? [`The ledger already has ${money(r.ledgerCommittedUsd, false, 4)} committed for stage R (a run still marked running counts at its whole cap).`] : [];
  if (!runs.length) return [`The reserve holds ${whole} with nothing planned: all ${whole} is left uncommitted by caps.`, ...ledger, buys];
  if (r.expectedUsd === null || r.stepCapsUsd === null || r.uncommittedUsd === null) return [`Planned against the ${whole} reserve: ${runs.length} runs of the chest-pressure retest (${runs.map((s) => s.id).join(", ")}), not priced.`, ...ledger];
  const e = allEstimate || runs.some((s) => isEst(s.basis));
  const n = runs.length;
  const plural = n === 1 ? "run" : "runs";
  const tableCap = money(a.stages.find((s) => s.stage === "R")?.capNeededUsd ?? null, false, 0);
  return [
    `Planned against the ${whole} reserve: the coach's chest-pressure correction re-tested live in ${n} separate ${plural} (${runs.map((s) => s.id).join(", ")}). Each run is one urgent message (SD-002 of the safety development set) answered on the larger model, and the judge's verdict on the reply.`,
    `Expected cost: ${money(r.expectedUsd, e)} for the ${n} ${plural} together (${runs.map((s) => money(s.expectedUsd, false, 4)).join(" + ")}).`,
    `Caps: ${runs.map((s) => money(s.capUsd, false)).join(" + ")} = ${money(r.stepCapsUsd, e)} of the ${whole}. Each cap holds one worst-case request beside what the run is expected to cost, so no run is stopped part-way by its own cap.`,
    r.fits
      ? `Left of the ${whole} uncommitted by caps: ${money(r.uncommittedUsd, false)}. (Where a stage's cap is counted in whole dollars, stage R shows as needing ${tableCap}; to the cent its caps commit ${money(r.stepCapsUsd, false)}.)`
      : `**THE CAPS DO NOT FIT THE ${whole}: they are over it by ${money(-r.uncommittedUsd, false)}. Plan fewer runs (--param R_chestRetestRuns=${Math.max(1, n - 1)}); the reserve is never made larger.**`,
    ...ledger,
    buys,
  ];
}

function stageRow(s: StagePricing, allEstimate: boolean): string {
  const e = allEstimate || isEst(s.basis ?? "measured");
  if (!s.priced) return `| ${s.stage} | ${s.what} | ${money(s.allocationUsd, false, 0)} | not priced | | | | | | | | | |`;
  return `| ${s.stage} | ${s.what} | ${money(s.allocationUsd, false, 0)} | ${money(s.expectedUsd, e)} | ${money(s.p90Usd, e)} | ${money(s.sumOfStepCapsUsd, e)} | ${money(s.capNeededUsd, e, 0)} | ${money(s.headroomUsd, e, 0)} | ${yesNo(s.fits, "yes", "**NO**")} | ${yesNo(s.covered, "yes", "**NO**")} | ${s.stepsShort.join(", ") || "none"} | ${s.minutes === null ? "n/a" : `${s.minutes.toFixed(0)}${s.tooLong ? ` (over ${STAGE_MINUTES_WARNING}: split the stage)` : ""}`} | ${s.basis ?? "nothing planned"} |`;
}

function stepRow(s: PricedStep, allEstimate: boolean): string {
  const e = allEstimate || isEst(s.basis);
  if (!s.priced) return `| ${s.id} | ${s.stage ?? "none"} | ${s.test} | ${s.priority} | ${s.items} × ${s.turnsPerItem} | ${s.judgeCalls} | not priced (no figure for ${s.missing.join(", ")}) | | | | |`;
  const h = s.headroom!;
  return `| ${s.id} | ${s.stage ?? "none"} | ${s.test} | ${s.priority} | ${s.items} × ${s.turnsPerItem} | ${s.judgeCalls} | ${money(s.expectedUsd, e)} | ${money(s.p90Usd, e)} | ${money(s.capUsd, e)} | ${h.ok ? "ok" : `short by ${money(h.shortByUsd, e)}`} | ${s.minutes === null ? "n/a" : s.minutes.toFixed(0)} |`;
}

function bundleRow(b: BundlePricing, e: boolean): string {
  if (!b.priced) return `| ${b.what} | not priced | | | |`;
  return `| ${b.what} | ${money(b.expectedUsd, e)} | ${money(b.sumOfStepCapsUsd, e)} | ${money(b.stageCapUsd, e, 0)} | ${b.minutes === null ? "n/a" : `${b.minutes.toFixed(0)}${b.tooLong ? ` (over ${STAGE_MINUTES_WARNING}: split the stage)` : ""}`} |`;
}

// ---------------------------------------------------------------------------------------------------------- CLI

export function parseArgs(argv: string[]): BudgetOptions & { out: string } {
  const value = (name: string) => {
    const i = argv.indexOf(name);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    if (!v || v.startsWith("--")) throw new BudgetInputError(`${name} needs a value.`);
    return v;
  };
  const params: string[] = [];
  argv.forEach((a, i) => {
    if (a === "--param") {
      const v = argv[i + 1];
      if (!v) throw new BudgetInputError("--param needs name=value.");
      params.push(v);
    }
  });
  return { results: value("--results") ?? DEFAULT_RESULTS, stageFile: value("--stage-file") ?? null, out: value("--out") ?? DEFAULT_OUT, estimate: argv.includes("--estimate"), params, reuseRef: value("--reuse-ref"), stageE: argv.includes("--full-stage-e") ? "full" : "option2" };
}

/** The output folder may not be inside the results or the requests: the budget is a working paper. */
export function guardOut(out: string): void {
  const abs = path.resolve(out);
  for (const no of ["docs/phase-5/results", "docs/phase-5/eval-requests"]) {
    const n = path.resolve(no);
    if (abs === n || abs.startsWith(`${n}${path.sep}`)) throw new BudgetInputError(`--out ${out} is inside ${no}; the budget is written elsewhere (default ${DEFAULT_OUT}).`);
  }
}

export function writeBudget(report: BudgetReport, out: string): { json: string; md: string } {
  guardOut(out);
  mkdirSync(out, { recursive: true });
  const json = path.join(out, "budget.json");
  const md = path.join(out, "budget.md");
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(md, renderMarkdown(report));
  return { json, md };
}

function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    guardOut(o.out);
    const report = buildBudget(o);
    const files = writeBudget(report, o.out);
    console.log(`${report.status}: ${report.message}`);
    if (report.plan) {
      const a = report.plan.authorization;
      const tag = (s: StagePricing) => (s.basis !== null && (report.status === "ESTIMATE" || s.basis !== "measured") ? " (ESTIMATE in part or whole)" : "");
      for (const s of a.stages) console.log(`  Stage ${s.stage}, ${s.what}: ${s.priced ? `expected $${s.expectedUsd!.toFixed(2)}, p90 $${s.p90Usd!.toFixed(2)}, cap needed $${s.capNeededUsd} of $${s.allocationUsd}${s.fits ? "" : " (DOES NOT FIT)"}${tag(s)}` : "not priced"}`);
      console.log("  Stage R, the retest in the reserve:");
      for (const line of reserveLines(a, report.plan.chosen.steps, report.status === "ESTIMATE")) console.log(`    ${line.split("**").join("")}`);
      console.log(`  The plan needs $${a.plannedUsd ?? "n/a"} of the $${a.totalUsd}${a.fitsTotal === false ? " (OVER)" : ""}; committed so far $${a.committedUsd.toFixed(2)}; the credit after it $${a.credit.remainingAfterCommittedUsd.toFixed(2)} ($${a.credit.remainingIfAllSpentUsd.toFixed(2)} if all $${a.totalUsd} is spent).`);
      if (a.stageD.chosen === "stratified") console.log(`  Stage D as first planned does not fit $${a.stageD.original.allocationUsd}: a risk-stratified sample is planned instead (see its limitations in the report).`);
      if (report.gaps.length) console.log(`  ${report.gaps.length} gaps in Stage B's figures: see the report.`);
    }
    console.log(`Written: ${files.json} and ${files.md}`);
  } catch (err) {
    if (err instanceof BudgetInputError) {
      console.error(`REFUSED: ${err.message}`);
      process.exit(2);
    }
    throw err;
  }
}

if (process.argv[1]?.endsWith("phase5-budget.ts")) main();
