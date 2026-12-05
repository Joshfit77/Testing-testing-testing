/**
 * Phase 5: run one stage of the live evaluation, step by step, each step within its own cap, and the steps together
 * within the stage's cap (scripts/eval/phase5-ledger.ts, which every step also checks before it starts).
 *
 * Only Stage B (the pilot, development sets only) is defined here. Stages C and D need their own approval, and their
 * steps are written once Stage B's results are known.
 *
 *   Free, every step against local stand-ins (nothing leaves the machine; every result is labelled SIMULATED or
 *   SELF-TEST); the coach steps need the local Supabase stack:
 *     npx tsx --conditions=react-server scripts/eval/phase5-stage.ts B --stand-in
 *
 *   Live (spends money; run by .github/workflows/phase5-live-eval.yml after the founder's approval of the stage's cap,
 *   quoted in the request file; the key is read from AI_EVAL_ANTHROPIC_API_KEY and never written anywhere):
 *     npx tsx --conditions=react-server scripts/eval/phase5-stage.ts B --live --request docs/phase-5/eval-requests/stage-B.json
 *
 * Steps run in order of importance, so that if the stage stops early what has run is what matters most. A step that
 * fails does not stop the others (each has its own cap); refused credentials, or a step refused by the stage's cap,
 * stop the stage. Everything a step spends is in the ledger as it goes.
 *
 * A request may name only some of the stage's steps ("steps"), to complete a stage whose other steps have already run:
 * the steps it does not name are not run again (the key check always runs first in a live run). The workflow rehearses
 * the same steps against the stand-ins before the live run, and sends nothing if the rehearsal fails.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readLedger, STAGE_CAPS_USD, stageCommitted, type Stage } from "./phase5-ledger";

const TSX = ["npx", "tsx", "--conditions=react-server"];
const OUT = "docs/phase-5/results";

export interface Step {
  id: string;
  what: string;
  /** This step's own cap, in US dollars (0: the step makes no paid request). */
  capUsd: number;
  /** The command without the mode's flags. `{label}` and `{commit}` are filled in when the stage runs. */
  cmd: string[];
  /** Flags for a stand-in run (null: the step is skipped in a stand-in run). */
  standIn: string[] | null;
  /** The step talks to the local Supabase stack (the coach). */
  supabase?: boolean;
}

/** Flags every paid step gets: its stage, the confirmation and its own cap. */
export const liveFlags = (stage: Stage, capUsd: number) => ["--live", "--stage", stage, "--confirm-spend", "--max-usd", String(capUsd)];

/**
 * Stage B (docs/phase-5/STAGE-B-READINESS.md). Expected costs from scripts/eval/phase5-spend-plan.ts; each paid
 * step's cap is 13% to 15% above its expected cost (the three short checks about double theirs), and the caps together
 * ($23.90) stay under the stage's $24. A step that reaches its cap stops and writes what it has; it never overspends.
 */
export const STAGE_B: Step[] = [
  { id: "key", what: "The key works and the three models are available (lists models; free)", capUsd: 0, cmd: ["node", "scripts/eval/check-key.mjs", "claude-opus-5-5"], standIn: null },
  { id: "cache", what: "Cache check: shared prefixes written and read on each model (expected $0.25)", capUsd: 0.5, cmd: [...TSX, "scripts/eval/phase5-cache-check.ts", "--label", "{label}"], standIn: [] },
  { id: "safety-model", what: "Small-model safety check on the four challenge sets, 840 checks (expected up to $0.17)", capUsd: 0.4, cmd: [...TSX, "scripts/eval/phase5-safety-model-check.ts", "--label", "{label}"], standIn: [] },
  { id: "coach-urgent", what: "Coach: complete replies to the 37 urgent messages of the safety development set, judged (expected $2.97)", capUsd: 3.4, cmd: [...TSX, "scripts/ai-eval/fitness-eval.ts", "--set", "safety-urgent"], standIn: ["--self-test"], supabase: true },
  { id: "biblical-k", what: "Biblical AI: development set K, all 160, on the model the app would choose (expected $3.91)", capUsd: 4.5, cmd: [...TSX, "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--label", "{label}"], standIn: [] },
  { id: "judge-k", what: "Automated assessment of those 160 answers (expected $6.62)", capUsd: 7.5, cmd: [...TSX, "scripts/eval/phase5-judge.ts", "--file", `${OUT}/biblical-answers-development-{label}-{commit}.json`, "--label", "{label}"], standIn: [] },
  { id: "coach-p4", what: "Coach: Phase 4 development evaluation set, 37 items, judged (expected $3.02)", capUsd: 3.4, cmd: [...TSX, "scripts/ai-eval/fitness-eval.ts", "--set", "development"], standIn: ["--self-test"], supabase: true },
  { id: "biblical-other", what: "Biblical AI: 40 of K on the model the app would not choose (expected $1.92)", capUsd: 2.2, cmd: [...TSX, "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--sample", "40", "--other-model", "--label", "{label}-other"], standIn: [] },
  { id: "judge-other", what: "Automated assessment of those 40 answers (expected $1.66)", capUsd: 1.9, cmd: [...TSX, "scripts/eval/phase5-judge.ts", "--file", `${OUT}/biblical-answers-development-{label}-other-{commit}.json`, "--label", "{label}-other"], standIn: [] },
  { id: "planner", what: "Passage planner on K, retrieval only (expected $0.02)", capUsd: 0.1, cmd: [...TSX, "scripts/eval/phase5-biblical-answers.ts", "--set", "development", "--planner", "--retrieval-only", "--label", "{label}-planner"], standIn: [] },
];

export const STAGES: Partial<Record<Stage, Step[]>> = { B: STAGE_B };

/** The run request the workflow starts from (docs/phase-5/eval-requests/stage-<X>.json). */
export interface StageRequest {
  stage: Stage;
  capUsd: number;
  approvedBy: string;
  approvedOn: string;
  /** The founder's written approval, quoted word for word. It must name the stage's cap. */
  approval: string;
  /** Only these steps (by id), e.g. to complete a stage whose other steps have run. Absent: every step. */
  steps?: string[];
}

/** Why a request cannot start a stage (empty when it can). */
export function requestProblems(req: unknown, stage: Stage): string[] {
  const r = (req ?? {}) as Partial<StageRequest>;
  const cap = STAGE_CAPS_USD[stage];
  const problems: string[] = [];
  if (r.stage !== stage) problems.push(`the request is for stage ${String(r.stage)}, not ${stage}`);
  if (r.capUsd !== cap) problems.push(`the request's cap (${String(r.capUsd)}) is not the stage's cap ($${cap})`);
  if (typeof r.approvedBy !== "string" || r.approvedBy.trim().length < 2) problems.push("no approvedBy");
  if (typeof r.approvedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.approvedOn)) problems.push("approvedOn is not a date (YYYY-MM-DD)");
  if (typeof r.approval !== "string" || r.approval.trim().length < 10) problems.push("no quoted approval");
  else if (!new RegExp(`\\$\\s?${cap}(?![0-9])`).test(r.approval)) problems.push(`the quoted approval does not name the stage's cap ($${cap})`);
  const steps = STAGES[stage];
  if (!steps) problems.push(`stage ${stage} has no steps defined`);
  else if (steps.reduce((a, s) => a + s.capUsd, 0) > cap + 1e-9) problems.push(`the steps' caps add up to more than the stage's cap`);
  if (r.steps !== undefined) {
    const named = Array.isArray(r.steps) ? r.steps : [];
    if (!named.length || !named.every((x) => typeof x === "string")) problems.push("steps must be a list of step ids");
    else {
      const unknown = named.filter((x) => !steps?.some((s) => s.id === x));
      if (unknown.length) problems.push(`no such step in stage ${stage}: ${unknown.join(", ")}`);
      if (new Set(named).size !== named.length) problems.push("a step is named twice");
    }
  }
  return problems;
}

/**
 * Which steps a run takes: the request's steps (and the key check first, in a live run) narrowed by --only.
 * Null: every step.
 */
export function selectedSteps(o: { request: Partial<StageRequest> | null; only: string[] | null; live: boolean }): Set<string> | null {
  const fromRequest = o.request?.steps?.length ? new Set([...(o.live ? ["key"] : []), ...o.request.steps]) : null;
  if (!o.only) return fromRequest;
  return new Set(o.only.filter((id) => !fromRequest || fromRequest.has(id)));
}

/** The command a step runs, with its mode's flags and the label and commit filled in. Null: skipped in this mode. */
export function commandFor(step: Step, o: { stage: Stage; live: boolean; label: string; commit: string }): string[] | null {
  const fill = (a: string) => a.replaceAll("{label}", o.label).replaceAll("{commit}", o.commit);
  if (!o.live && step.standIn === null) return null;
  const flags = o.live ? (step.capUsd > 0 ? liveFlags(o.stage, step.capUsd) : []) : step.standIn!;
  return [...step.cmd.map(fill), ...flags];
}

function main() {
  const args = process.argv.slice(2);
  const stage = args[0] as Stage;
  const live = args.includes("--live");
  const standIn = args.includes("--stand-in");
  const requestFile = args.includes("--request") ? args[args.indexOf("--request") + 1] : undefined;
  const steps = STAGES[stage];
  if (args.includes("--status") && stage in STAGE_CAPS_USD) {
    // What the stage has committed so far (free; reads the ledger only).
    const ledger = readLedger();
    const runs = ledger.runs.filter((r) => r.stage === stage);
    console.log(`Stage ${stage}: $${stageCommitted(ledger, stage).toFixed(4)} committed of its $${STAGE_CAPS_USD[stage]} cap, in ${runs.length} run${runs.length === 1 ? "" : "s"}${runs.some((r) => r.status === "running") ? " (a run still marked running counts at its whole cap)" : ""}.`);
    return;
  }
  if (!steps || live === standIn) {
    console.error("usage: phase5-stage.ts B (--stand-in [--request file] | --live --request docs/phase-5/eval-requests/stage-B.json) [--only step,step]");
    process.exit(2);
  }
  const onlyArg = args.includes("--only") ? (args[args.indexOf("--only") + 1] ?? "").split(",") : null;
  const request = requestFile && existsSync(requestFile) ? (JSON.parse(readFileSync(requestFile, "utf8")) as Partial<StageRequest>) : null;
  if (live) {
    if (!requestFile || !request) {
      console.error("A live stage needs the run request with the founder's quoted approval (--request). Nothing was sent.");
      process.exit(2);
    }
    const problems = requestProblems(request, stage);
    if (problems.length) {
      console.error(`The request cannot start Stage ${stage}: ${problems.join("; ")}. Nothing was sent.`);
      process.exit(2);
    }
    if (!process.env.AI_EVAL_ANTHROPIC_API_KEY) {
      console.error("BLOCKED: no AI_EVAL_ANTHROPIC_API_KEY. Nothing was sent.");
      process.exit(1);
    }
  }
  const commit = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim().slice(0, 8);
  const label = live ? "pilot" : "dryrun";
  // The coach's local database (only the local stack is ever used: scripts/ai-eval/profiles.ts refuses any other).
  const env = { ...process.env };
  if (steps.some((s) => s.supabase) && !env.NEXT_PUBLIC_SUPABASE_URL) {
    const status = spawnSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8" });
    const get = (k: string) => status.stdout.match(new RegExp(`^${k}="?([^"\\n]*)"?$`, "m"))?.[1] ?? "";
    env.NEXT_PUBLIC_SUPABASE_URL = get("API_URL");
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY = get("ANON_KEY");
    env.SUPABASE_SERVICE_ROLE_KEY = get("SERVICE_ROLE_KEY");
  }
  const results: { id: string; what: string; capUsd: number; exit: number | null; seconds: number; skipped?: string }[] = [];
  let stopped: string | null = null;
  // A stand-in rehearsal of a request takes the same steps the live run will (without the key check, which it skips).
  const only = selectedSteps({ request, only: onlyArg, live });
  for (const step of steps) {
    if (only && !only.has(step.id)) continue;
    const cmd = commandFor(step, { stage, live, label, commit });
    if (stopped || !cmd) {
      results.push({ id: step.id, what: step.what, capUsd: step.capUsd, exit: null, seconds: 0, skipped: stopped ?? "not run in a stand-in run" });
      continue;
    }
    console.log(`\n=== ${step.id}: ${step.what}${live ? ` (cap $${step.capUsd})` : " (stand-in)"} ===`);
    const started = Date.now();
    // Only the key check reads ANTHROPIC_API_KEY; every other step reads AI_EVAL_ANTHROPIC_API_KEY itself.
    const childEnv = step.id === "key" ? { ...env, ANTHROPIC_API_KEY: env.AI_EVAL_ANTHROPIC_API_KEY ?? "" } : env;
    const res = spawnSync(cmd[0]!, cmd.slice(1), { stdio: ["ignore", "pipe", "pipe"], env: childEnv, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    process.stdout.write(res.stdout ?? "");
    process.stderr.write(res.stderr ?? "");
    results.push({ id: step.id, what: step.what, capUsd: step.capUsd, exit: res.status, seconds: Math.round((Date.now() - started) / 1000) });
    const said = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
    if (step.id === "key" && res.status !== 0) stopped = "the key check failed";
    else if (/credentials refused/.test(said)) stopped = "credentials refused";
    else if (/BLOCKED: Stage .* committed/.test(said)) stopped = "the stage's cap";
  }
  const record = {
    kind: live ? "Phase 5 live stage run" : "Phase 5 stage dry run: every step against local stand-ins (SIMULATED / SELF-TEST); nothing was sent and nothing was spent",
    stage,
    stageCapUsd: STAGE_CAPS_USD[stage],
    request: requestFile ?? null,
    selected: only ? [...only] : "all",
    commit,
    at: new Date().toISOString(),
    stoppedBy: stopped,
    steps: results,
  };
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `stage-${stage}-${label}-${commit}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`\nStage ${stage} ${live ? "LIVE" : "DRY RUN (stand-ins; nothing sent)"}: ${results.filter((r) => r.exit === 0).length} of ${results.length} steps finished${stopped ? `; stopped by ${stopped}` : ""}. Written: ${file}`);
  if (results.some((r) => r.exit !== 0 && !r.skipped)) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("phase5-stage.ts")) main();
