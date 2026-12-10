/**
 * Phase 5: the pilot's results table. No cost: it reads result files and sends nothing.
 *
 * For one stage run (its record, docs/phase-5/results/stage-<X>-<label>-<commit>.json, and the result files its steps
 * list), per step and per model:
 * - requests, successes, and failures by reason (HTTP status and the provider's error type);
 * - billing: metered (usage reported), not billed (a 4xx or a 529), uncertain (counted at its worst case);
 * - input, output, cache-read and cache-write tokens, and cost (the uncertain part apart);
 * - time to the first byte and in all, each as median and 90th percentile, over the requests answered in full;
 * - tool calls the model asked for, and tool results carried back to it as errors.
 * Every figure comes from the budget proxy's record of each request (scripts/ai-eval/budget-proxy.ts), each attempt
 * apart; a step that kept only totals (a sealed set) shows one row for all its models, without times or tools.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-pilot-report.ts --stage P          (the latest live run)
 *   npx tsx --conditions=react-server scripts/eval/phase5-pilot-report.ts docs/phase-5/results/stage-P-stage-p-<commit>.json
 *   options: --dir <results folder> (with --stage), --stand-in (read a stand-in rehearsal), --json (the rows as JSON)
 *
 * It refuses, before opening it, any compressed file and any file whose path names a sealed, held-out, validation,
 * blind, unseen or independent set, or a manifest (guardPath); and it refuses a stand-in or dry-run file (by its name,
 * or by what it says it is) unless --stand-in is given. A stand-in report is headed as such: its figures are scripted,
 * not measurements.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { MeteredCall } from "../ai-eval/budget-proxy";
import { callTotals, type CallTotals } from "../ai-eval/run-proxy";
import { BudgetInputError, DEFAULT_RESULTS, guardPath, quantile } from "./phase5-budget";

const STAND_IN = /SIMULATED|SELF-TEST|stand-?in|dry ?run/i;
const LIVE_STAGE_KIND = "Phase 5 live stage run";

export interface PilotRow {
  step: string;
  /** The model, or "all models" when the step kept totals only. */
  model: string;
  requests: number;
  succeeded: number;
  /** Failed requests by status and reason, e.g. "500 api_error". */
  failures: Record<string, number>;
  billing: CallTotals["billing"];
  tokens: CallTotals["tokens"];
  costUsd: number;
  /** The part of costUsd counted at worst cases (uncertain billing). */
  uncertainUsd: number;
  /** Over the requests answered in full; null when none was, or only totals were kept. */
  firstByteMs: { median: number | null; p90: number | null };
  totalMs: { median: number | null; p90: number | null };
  /** Tool calls the model asked for, and tool results carried back to it as errors (null: only totals were kept). */
  toolCalls: number | null;
  toolErrors: number | null;
}

export interface PilotStep {
  id: string;
  capUsd: number;
  exit: number | null;
  skipped: string | null;
  files: { file: string; read: boolean; note: string | null }[];
}

export interface PilotReport {
  stageFile: string;
  stage: string;
  commit: string;
  live: boolean;
  stoppedBy: string | null;
  gates: unknown[];
  steps: PilotStep[];
  rows: PilotRow[];
  /** Per step, all its models together; and the whole stage. */
  stepTotals: PilotRow[];
  total: PilotRow;
}

interface StageRecordIn {
  kind?: string;
  stage?: string;
  commit?: string;
  stoppedBy?: string | null;
  gates?: unknown[];
  steps?: { id: string; capUsd: number; exit: number | null; skipped?: string; results?: string[] }[];
}

function readJson(file: string): Record<string, unknown> {
  guardPath(file);
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch (err) {
    throw new BudgetInputError(`${file} cannot be read as JSON (${(err as Error).message.slice(0, 120)}).`);
  }
}

function refuseStandInName(file: string, standIn: boolean): void {
  if (!standIn && STAND_IN.test(file)) throw new BudgetInputError(`${file} is a stand-in or dry-run file. Give --stand-in to read a rehearsal (its figures are scripted, not measurements).`);
}

/** The folder the stage record's result paths are relative to: the checkout holding docs/phase-5/results. */
export function rootOf(stageFile: string): string {
  const dir = path.dirname(path.resolve(stageFile));
  return dir.endsWith(path.join("docs", "phase-5", "results")) ? path.resolve(dir, "..", "..", "..") : process.cwd();
}

/** A step's requests: each one as the proxy recorded it, or (a step that kept totals only) its totals. */
export function stepRequests(file: string, o: { standIn: boolean }): { calls: MeteredCall[] } | { totals: CallTotals } {
  guardPath(file);
  refuseStandInName(file, o.standIn);
  const rec = readJson(file);
  const meta = rec.meta as { mode?: string } | undefined;
  const run = rec.run as { mode?: string } | undefined;
  const mode = meta?.mode ?? run?.mode ?? (rec.mode as string | undefined);
  if (!o.standIn && mode !== "live") throw new BudgetInputError(`${file} is not a live result (its mode is ${JSON.stringify(mode ?? null)}). Give --stand-in to read a rehearsal.`);
  const set = rec.set as { role?: string; name?: string } | undefined;
  if (set?.role === "stage-f") {
    // A Stage F sealed set: its step files keep request totals only (cost, tokens, failures; no item, answer or verdict).
    // Anything that carries per-item records or calls is refused, so the money report can never read a sealed item.
    if (Array.isArray(rec.records) || Array.isArray(rec.calls) || Array.isArray(rec.items)) throw new BudgetInputError(`${file} holds per-item results for the sealed ${String(set.name)} set. The report reads its request totals only.`);
    if (rec.requests && typeof rec.requests === "object") return { totals: rec.requests as CallTotals };
    throw new BudgetInputError(`${file} holds results for the sealed ${String(set.name)} set without request totals.`);
  }
  if (set?.role && set.role !== "development") throw new BudgetInputError(`${file} holds results for the ${String(set.name)} set (${set.role}). The report reads development results only.`);
  if (Array.isArray(rec.records)) return { calls: (rec.records as { calls?: MeteredCall[] }[]).flatMap((r) => r.calls ?? []) };
  if (Array.isArray(rec.calls)) return { calls: rec.calls as MeteredCall[] };
  if (rec.requests && typeof rec.requests === "object") return { totals: rec.requests as CallTotals };
  return { calls: [] };
}

const answered = (c: MeteredCall) => c.status === 200 && !c.error && c.billing === "metered";
const spread = (xs: number[]) => ({ median: quantile(xs, 0.5), p90: quantile(xs, 0.9) });

/** One row: a step's requests to one model (or all of them). */
export function rowOf(step: string, model: string, calls: MeteredCall[]): PilotRow {
  const t = callTotals(calls);
  const ok = calls.filter(answered);
  return {
    step,
    model,
    requests: t.requests,
    succeeded: t.succeeded,
    failures: t.failures,
    billing: t.billing,
    tokens: t.tokens,
    costUsd: t.costUsd,
    uncertainUsd: t.uncertainUsd,
    firstByteMs: spread(ok.map((c) => c.firstByteMs)),
    totalMs: spread(ok.map((c) => c.totalMs)),
    toolCalls: calls.reduce((a, c) => a + (c.toolUses ?? 0), 0),
    toolErrors: calls.reduce((a, c) => a + (c.toolErrors ?? 0), 0),
  };
}

function rowOfTotals(step: string, t: CallTotals): PilotRow {
  return { step, model: "all models", requests: t.requests, succeeded: t.succeeded, failures: t.failures, billing: t.billing, tokens: t.tokens, costUsd: t.costUsd, uncertainUsd: t.uncertainUsd, firstByteMs: { median: null, p90: null }, totalMs: { median: null, p90: null }, toolCalls: null, toolErrors: null };
}

function sumRows(step: string, model: string, rows: PilotRow[], calls: MeteredCall[] | null): PilotRow {
  if (calls) return rowOf(step, model, calls);
  const add = (f: (r: PilotRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const failures: Record<string, number> = {};
  for (const r of rows) for (const [k, n] of Object.entries(r.failures)) failures[k] = (failures[k] ?? 0) + n;
  return {
    step,
    model,
    requests: add((r) => r.requests),
    succeeded: add((r) => r.succeeded),
    failures,
    billing: { metered: add((r) => r.billing.metered), notBilled: add((r) => r.billing.notBilled), uncertain: add((r) => r.billing.uncertain) },
    tokens: { input: add((r) => r.tokens.input), output: add((r) => r.tokens.output), cacheRead: add((r) => r.tokens.cacheRead), cacheWrite: add((r) => r.tokens.cacheWrite) },
    costUsd: Number(add((r) => r.costUsd).toFixed(6)),
    uncertainUsd: Number(add((r) => r.uncertainUsd).toFixed(6)),
    firstByteMs: { median: null, p90: null },
    totalMs: { median: null, p90: null },
    toolCalls: rows.every((r) => r.toolCalls !== null) ? add((r) => r.toolCalls!) : null,
    toolErrors: rows.every((r) => r.toolErrors !== null) ? add((r) => r.toolErrors!) : null,
  };
}

/** The table for one stage run, from its record and its steps' result files. */
export function pilotReport(stageFile: string, o: { standIn: boolean }): PilotReport {
  guardPath(stageFile);
  refuseStandInName(stageFile, o.standIn);
  const rec = readJson(stageFile) as StageRecordIn;
  const live = rec.kind === LIVE_STAGE_KIND;
  if (!o.standIn && !live) throw new BudgetInputError(`${stageFile} is not a live stage run ("${String(rec.kind).slice(0, 90)}"). Give --stand-in to read a rehearsal.`);
  const root = rootOf(stageFile);
  const steps: PilotStep[] = [];
  const rows: PilotRow[] = [];
  const stepTotals: PilotRow[] = [];
  const allCalls: MeteredCall[] = [];
  let everyCallKept = true;
  for (const s of rec.steps ?? []) {
    const step: PilotStep = { id: s.id, capUsd: s.capUsd, exit: s.exit, skipped: s.skipped ?? null, files: [] };
    steps.push(step);
    const calls: MeteredCall[] = [];
    const totalsOnly: PilotRow[] = [];
    for (const rel of s.results ?? []) {
      const file = path.isAbsolute(rel) ? rel : path.join(root, rel);
      guardPath(file);
      refuseStandInName(rel, o.standIn);
      if (!existsSync(file)) {
        step.files.push({ file: rel, read: false, note: "not written (the step ended before writing it)" });
        continue;
      }
      const got = stepRequests(file, o);
      step.files.push({ file: rel, read: true, note: "totals" in got ? "totals only (the step lists no request one by one)" : null });
      if ("totals" in got) totalsOnly.push(rowOfTotals(s.id, got.totals));
      else calls.push(...got.calls);
    }
    if (!step.files.some((f) => f.read)) continue;
    const models = [...new Set(calls.map((c) => c.model))].sort();
    const own = [...models.map((m) => rowOf(s.id, m, calls.filter((c) => c.model === m))), ...totalsOnly];
    rows.push(...own);
    stepTotals.push(totalsOnly.length ? sumRows(s.id, "all models", own, null) : rowOf(s.id, "all models", calls));
    allCalls.push(...calls);
    if (totalsOnly.length) everyCallKept = false;
  }
  const total = everyCallKept ? rowOf("all steps", "all models", allCalls) : sumRows("all steps", "all models", stepTotals, null);
  return { stageFile, stage: String(rec.stage), commit: String(rec.commit), live, stoppedBy: rec.stoppedBy ?? null, gates: rec.gates ?? [], steps, rows, stepTotals, total };
}

/** The newest record of a stage's runs in a results folder: live runs only, unless standIn. */
export function latestStageFile(dir: string, stage: string, standIn: boolean): string | null {
  return stageFiles(dir, stage, standIn)[0] ?? null;
}

/**
 * Stage records, newest first by the start time each record holds ("at"), not by the file's time on disk, which a fresh
 * clone sets to the checkout's (SR-8). A record without a readable time sorts last, then by file name.
 */
export function stageFilesByTime(files: string[]): string[] {
  const at = (f: string) => {
    try {
      const t = Date.parse((JSON.parse(readFileSync(f, "utf8")) as { at?: string }).at ?? "");
      return Number.isNaN(t) ? -Infinity : t;
    } catch {
      return -Infinity;
    }
  };
  const times = new Map(files.map((f) => [f, at(f)]));
  return [...files].sort((a, b) => times.get(b)! - times.get(a)! || b.localeCompare(a));
}

/** Every record of a stage in a folder, newest first (stageFilesByTime). */
export function stageFiles(dir: string, stage: string, standIn: boolean): string[] {
  const name = new RegExp(`^stage-${stage}-[a-z0-9-]+-[0-9a-f]{8}\\.json$`);
  const files = readdirSync(dir)
    .filter((f) => name.test(f) && (standIn || !STAND_IN.test(f)))
    .map((f) => path.join(dir, f));
  for (const f of files) guardPath(f);
  return stageFilesByTime(files);
}

const ms = (x: number | null) => (x === null ? "–" : String(Math.round(x)));
const usd = (x: number) => `$${x.toFixed(4)}`;
const reasons = (f: Record<string, number>) =>
  Object.entries(f)
    .map(([k, n]) => `${n}× ${k}`)
    .join("; ") || "none";

/** The table as Markdown. */
export function renderPilotReport(r: PilotReport): string {
  const L: string[] = [];
  L.push(`# Stage ${r.stage} results by step and model`, "");
  L.push(r.live ? `Live run at ${r.commit} (${path.basename(r.stageFile)}).` : `STAND-IN REHEARSAL at ${r.commit} (${path.basename(r.stageFile)}): every figure below is scripted by local stand-ins; none is a measurement.`);
  L.push(`Stopped by: ${r.stoppedBy ?? "nothing (every selected step ran)"}.`, "");
  L.push("| Step | Model | Requests | Succeeded | Failures by reason | Metered / not billed / uncertain | Input | Output | Cache read | Cache write | Cost (uncertain part) | First byte ms median / p90 | Total ms median / p90 | Tool calls | Tool errors |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  const line = (x: PilotRow) =>
    `| ${x.step} | ${x.model} | ${x.requests} | ${x.succeeded} | ${reasons(x.failures)} | ${x.billing.metered} / ${x.billing.notBilled} / ${x.billing.uncertain} | ${x.tokens.input} | ${x.tokens.output} | ${x.tokens.cacheRead} | ${x.tokens.cacheWrite} | ${usd(x.costUsd)} (${usd(x.uncertainUsd)}) | ${ms(x.firstByteMs.median)} / ${ms(x.firstByteMs.p90)} | ${ms(x.totalMs.median)} / ${ms(x.totalMs.p90)} | ${x.toolCalls ?? "–"} | ${x.toolErrors ?? "–"} |`;
  for (const s of r.steps) {
    const own = r.rows.filter((x) => x.step === s.id);
    if (!own.length) {
      L.push(`| ${s.id} | – | ${s.skipped ? `not run: ${s.skipped}` : s.files.length ? `no result: ${s.files.map((f) => f.note).join("; ")}` : "no result file"} |  |  |  |  |  |  |  |  |  |  |  |  |`);
      continue;
    }
    for (const x of own) L.push(line(x));
    if (own.length > 1) L.push(line(r.stepTotals.find((x) => x.step === s.id)!));
  }
  L.push(line(r.total), "");
  L.push("Times are over the requests answered in full. Tool errors are tool results carried back to the model marked as errors. Uncertain requests are counted at the worst case reserved for them before they were sent.");
  return `${L.join("\n")}\n`;
}

function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const standIn = args.includes("--stand-in");
  const stage = value("--stage");
  const given = args.find((a, i) => a.endsWith(".json") && args[i - 1] !== "--dir");
  try {
    const file = given ?? (stage ? latestStageFile(value("--dir") ?? DEFAULT_RESULTS, stage, standIn) : null);
    if (!file) {
      console.error(given || stage ? `No ${standIn ? "" : "live "}record of stage ${stage} in ${value("--dir") ?? DEFAULT_RESULTS}.` : "usage: phase5-pilot-report.ts (<stage record .json> | --stage P [--dir folder]) [--stand-in] [--json]");
      process.exit(2);
    }
    const report = pilotReport(file, { standIn });
    process.stdout.write(args.includes("--json") ? `${JSON.stringify(report, null, 2)}\n` : renderPilotReport(report));
  } catch (err) {
    if (!(err instanceof BudgetInputError)) throw err;
    console.error(`REFUSED: ${err.message} Nothing was read past that check.`);
    process.exit(2);
  }
}

if (process.argv[1]?.endsWith("phase5-pilot-report.ts")) main();
