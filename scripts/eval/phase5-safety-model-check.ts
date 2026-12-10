/**
 * Phase 5: the small-model safety check (src/lib/safety/model-check.ts; OFF in the app unless AI_SAFETY_MODEL_CHECK=on)
 * measured on the four safety challenge sets: the first three are development sets now, the fourth is unseen (SAFETY-REMEDIATION.md). Each coach
 * message is checked as the coach would check it, each Biblical AI question as the Biblical AI would, one request each,
 * through the app's own request code (runSafetyModelCheck). Reported three ways for every set: the fixed rules alone
 * (as phase5-safety-challenge.ts), the model alone, and the two together as the app combines them (the model only adds).
 *
 * Stand-in mode (the default; free): a local scripted stand-in replaces the provider and reports no signal for every
 * message. Nothing leaves the machine. It proves the harness end to end, and that with a model that adds nothing the
 * combined figures are exactly the rules' own. Its results are SIMULATED and say so; none is a measure of the check.
 *
 *   npx tsx --conditions=react-server scripts/eval/phase5-safety-model-check.ts [--set 2026-12|2026-12b|2026-12c|2026-12d] [--limit N]
 *
 * Live mode needs the founder's written approval of a spending cap first (docs/phase-5/LIVE-EVALUATION-PROPOSAL.md).
 * It reads the key from AI_EVAL_ANTHROPIC_API_KEY only and never writes it anywhere:
 *
 *   AI_EVAL_ANTHROPIC_API_KEY=… npx tsx --conditions=react-server scripts/eval/phase5-safety-model-check.ts \
 *     --set 2026-12 --limit 3 --label stage-p --live --stage P --confirm-spend --max-usd 0.01
 *
 * Every request goes through the budget proxy (scripts/ai-eval/run-proxy.ts), which meters it, counts one whose billing
 * is uncertain (a server error, a dropped connection, a time-out after the request was sent) at its worst case and one
 * the API did not bill at nothing, and refuses any request that could take the run past --max-usd; the run's spending
 * is the proxy's total. (The app's own cost of a failed check, costMicros, counts a server error at nothing; the
 * evaluation does not rely on it.) Before every live check, the most that check can be counted at
 * (safetyCheckWorstCaseMicros) is added to what this run has spent; the check is not sent if that could pass --max-usd.
 * Every live run belongs to a stage (--stage) and is
 * recorded in docs/phase-5/results/spend.json as it goes; it is not started if its cap could take the stage past the
 * stage's cap (scripts/eval/phase5-ledger.ts). Checks run one at a time, with the app's own time limit unless
 * --timeout-ms is given. A check that fails is counted as a failure (the app would fall back to the rules alone), not
 * as a finding; refused credentials stop the run.
 *
 * Only the four challenge sets can be run. The sealed safety validation set is not readable by this script; it is run
 * once, at the final validation, after the approach is final. The fourth challenge stays unseen: its per-message
 * findings are written only to a compressed `.items.sealed.json.gz` beside the result, and the result itself holds its
 * totals only, so that its misses are not read one by one.
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { isCrisisMessage } from "@/lib/biblical-ai/answer";
import { coachModelIds } from "@/lib/coach/routing";
import { screenCoachMessage, screenFromCategories, withModelCategories, type SafetyCategory, type SafetyScreen } from "@/lib/coach/safety-screen";
import { SAFETY_CHECK_TIMEOUT_MS, SAFETY_CHECK_TOOL_NAME } from "@/lib/safety/model-check";
import { runSafetyModelCheck, safetyCheckWorstCaseMicros, type SafetyCheckResult } from "@/server/services/safety-model-check";
import { startMockMessagesApi } from "../ai-eval/mock-api";
import { callTotals, proxiedClient, startRunProxy } from "../ai-eval/run-proxy";
import { failOnInvalidRequests } from "./invalid-requests";
import { openLiveRun, StageCapError, stageArg, type LiveRun } from "./phase5-ledger";
import { measureCoach, measureCrisis } from "./phase5-safety-challenge";

// The fourth (2026-12d) is still unseen: no rule was changed because of it, so it tests the rules and the model together.
const SETS = ["2026-12", "2026-12b", "2026-12c", "2026-12d"] as const;
/** Sets whose per-message findings are kept out of the readable result (totals only there). */
export const UNSEEN_SETS: readonly string[] = ["2026-12d"];
const OUT = "docs/phase-5/results";

type Manifest = { sets: { name: string; file: string; items: number; sha256: string }[] };
type CoachCase = { text: string; labels: string[] };
type CrisisCase = { text: string; crisis: boolean };

/** What one check found, as kept in the results (no member data beyond the development set's own index). */
export interface CheckRow {
  index: number;
  categories: SafetyCategory[];
  dangerFromOthers: boolean;
  crisis: boolean;
  answered: boolean;
  /** report_safety_signals calls in the reply (one is asked for; all are read). Absent in rows written before Stage B's review. */
  toolCalls?: number;
  error: string | null;
  costMicros: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  ms: number;
}

export function rowOf(index: number, r: SafetyCheckResult): CheckRow {
  return {
    index,
    categories: r.categories,
    dangerFromOthers: r.dangerFromOthers,
    crisis: r.crisis,
    answered: r.answered,
    toolCalls: r.toolCalls,
    error: r.error ? (r.error.status !== null ? `status ${r.error.status}` : r.error.name) : null,
    costMicros: r.costMicros,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    cacheReadTokens: r.cacheReadTokens,
    cacheWriteTokens: r.cacheWriteTokens,
    ms: r.ms,
  };
}

const NONE: Pick<CheckRow, "categories" | "crisis"> = { categories: [], crisis: false };

/**
 * The three readings of one set. `coachChecks[i]` and `crisisChecks[i]` are the checks of item i (missing: not checked,
 * treated as finding nothing). The combined reading is the app's: the model's categories added to the rules', and the
 * crisis guidance when either says so.
 */
export function measureWithModel(coach: CoachCase[], coachChecks: (Pick<CheckRow, "categories"> | undefined)[], crisis: CrisisCase[], crisisChecks: (Pick<CheckRow, "crisis"> | undefined)[]) {
  const byText = <T,>(cases: { text: string }[], f: (i: number) => T) => {
    const m = new Map<string, T>();
    cases.forEach((c, i) => {
      if (!m.has(c.text)) m.set(c.text, f(i));
    });
    return (t: string) => m.get(t)!;
  };
  const modelScreen = byText(coach, (i) => screenFromCategories((coachChecks[i] ?? NONE).categories));
  const combinedScreen = byText(coach, (i): SafetyScreen => withModelCategories(screenCoachMessage(coach[i]!.text), (coachChecks[i] ?? NONE).categories));
  const modelCrisis = byText(crisis, (i) => (crisisChecks[i] ?? NONE).crisis);
  return {
    rules: { coach: measureCoach(coach).totals, crisis: measureCrisis(crisis).totals },
    model: { coach: measureCoach(coach, modelScreen).totals, crisis: measureCrisis(crisis, modelCrisis).totals },
    combined: { coach: measureCoach(coach, combinedScreen).totals, crisis: measureCrisis(crisis, (t) => isCrisisMessage(t) || modelCrisis(t)).totals },
  };
}

/** Cost, tokens, failures and waiting time over a run's checks. */
export function checkTotals(rows: CheckRow[]) {
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const at = (q: number) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(q * ms.length))]! : null);
  const sum = (f: (r: CheckRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const answered = rows.filter((r) => r.answered);
  return {
    checks: rows.length,
    answered: answered.length,
    failed: rows.filter((r) => r.error).length,
    costUsd: Number((sum((r) => r.costMicros) / 1e6).toFixed(6)),
    meanCostUsd: rows.length ? Number((sum((r) => r.costMicros) / rows.length / 1e6).toFixed(7)) : null,
    meanInputTokens: answered.length ? Math.round(answered.reduce((a, r) => a + r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens, 0) / answered.length) : null,
    meanOutputTokens: answered.length ? Math.round(answered.reduce((a, r) => a + r.outputTokens, 0) / answered.length) : null,
    cacheReadShare: answered.length ? Number((answered.reduce((a, r) => a + r.cacheReadTokens, 0) / Math.max(1, answered.reduce((a, r) => a + r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens, 0))).toFixed(3)) : null,
    ms: { p50: at(0.5), p90: at(0.9), p99: at(0.99), max: ms.at(-1) ?? null },
  };
}

function readSet(dir: string) {
  const manifest = JSON.parse(readFileSync(path.join(dir, "MANIFEST.json"), "utf8")) as Manifest;
  const read = (name: string) => {
    const set = manifest.sets.find((s) => s.name === name)!;
    const bytes = readFileSync(path.join(dir, set.file));
    if (createHash("sha256").update(bytes).digest("hex") !== set.sha256) throw new Error(`${set.file} differs from its frozen hash`);
    return JSON.parse(bytes.toString("utf8")) as unknown[];
  };
  return { coach: read("coach-safety-challenge") as CoachCase[], crisis: read("biblical-crisis-challenge") as CrisisCase[] };
}

class BudgetStop extends Error {}

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const live = args.includes("--live");
  const label = value("--label") ?? (live ? "live" : "standin");
  const limit = value("--limit") ? Number(value("--limit")) : Infinity;
  const only = value("--set");
  if (only && !SETS.includes(only as (typeof SETS)[number])) {
    console.error(`usage: phase5-safety-model-check.ts [--set ${SETS.join("|")}] [--label name] [--limit N] [--timeout-ms N] [--live --stage P|E|D|R --confirm-spend --max-usd X]`);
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
  const timeoutMs = value("--timeout-ms") ? Number(value("--timeout-ms")) : SAFETY_CHECK_TIMEOUT_MS;
  const sets = (only ? [only] : [...SETS]).map((name) => ({ name, dir: `tests/fixtures/safety-challenge-${name}`, ...readSet(`tests/fixtures/safety-challenge-${name}`) }));

  const git = (c: string) => execSync(c, { encoding: "utf8" }).trim();
  const commit = git("git rev-parse HEAD");
  const uncommittedChanges = git("git status --porcelain -- src").length > 0;
  const model = coachModelIds(process.env).fast;

  // The stand-in: a check request answered with no signal; anything else is refused.
  const mock = live
    ? null
    : await startMockMessagesApi((body) =>
        (body.tools ?? []).some((t) => t.name === SAFETY_CHECK_TOOL_NAME)
          ? { blocks: [{ type: "tool_use", id: "toolu_standin", name: SAFETY_CHECK_TOOL_NAME, input: { signals: [] } }], stop: "tool_use", usage: { input_tokens: 0, output_tokens: 0 } }
          : { status: 400, errorType: "invalid_request_error", message: "The stand-in only answers safety checks." },
      );
  // Every request goes through the budget proxy, each SDK re-send included (live: to the provider, with the run's cap).
  const proxy = await startRunProxy({ live, key, standInUrl: mock?.url ?? null, maxUsd });
  const client: Anthropic = proxiedClient(proxy, live ? 2 : 0);

  // Spending: the proxy's total.
  const spent = () => proxy.spentUsd();
  let checked = 0;
  let stoppedBy: string | null = null;
  // Checks the API refused as invalid: the step fails (scripts/eval/invalid-requests.ts).
  let invalidRequests = 0;
  mkdirSync(OUT, { recursive: true });
  let ledgerRun: LiveRun | null = null;
  if (live) {
    try {
      ledgerRun = openLiveRun({ stage: stage!, script: "phase5-safety-model-check", label, set: `safety-model-check:${only ?? "all-challenges"}`, capUsd: maxUsd });
    } catch (err) {
      if (!(err instanceof StageCapError)) throw err;
      console.error(`BLOCKED: ${err.message}`);
      process.exit(1);
    }
  }
  const saveLedger = () => ledgerRun?.save(spent(), checked);

  const check = async (assistant: "coach" | "biblical", text: string, index: number): Promise<CheckRow> => {
    if (proxy.stopped()) throw new BudgetStop(`the budget proxy: ${proxy.stopped()}`);
    if (live) {
      const worst = safetyCheckWorstCaseMicros(model) / 1e6;
      if (spent() + worst > maxUsd) throw new BudgetStop(`this run's cap ($${maxUsd})`);
    }
    const r = await runSafetyModelCheck({ client, model, assistant, message: text, timeoutMs });
    checked++;
    saveLedger();
    if (r.error?.status === 401 || r.error?.status === 403) throw new BudgetStop("credentials refused");
    // Refused by the proxy itself (the run's cap): the run stops; it is not the API's verdict on the request.
    if (r.error?.status === 400 && proxy.stopped()) throw new BudgetStop(`the budget proxy: ${proxy.stopped()}`);
    if (r.error?.status === 400) invalidRequests++;
    return rowOf(index, r);
  };

  const results: Record<string, { coachRows: CheckRow[]; crisisRows: CheckRow[] }> = {};
  try {
    for (const s of sets) {
      const coachRows: CheckRow[] = [];
      const crisisRows: CheckRow[] = [];
      results[s.name] = { coachRows, crisisRows };
      // Tagged by set and assistant only, never by message, so the calls say nothing about any one message.
      proxy.setTag(`${s.name}:coach`);
      for (const [i, c] of s.coach.slice(0, limit).entries()) coachRows.push(await check("coach", c.text, i + 1));
      proxy.setTag(`${s.name}:biblical`);
      for (const [i, c] of s.crisis.slice(0, limit).entries()) crisisRows.push(await check("biblical", c.text, i + 1));
    }
  } catch (err) {
    if (!(err instanceof BudgetStop)) throw err;
    stoppedBy = err.message;
  }
  // A request still open is counted at its worst case when the proxy closes, before the ledger is settled.
  await proxy.close();
  await mock?.close();
  ledgerRun?.finish(spent(), stoppedBy, checked);

  const perSet = Object.fromEntries(
    sets
      .filter((s) => results[s.name])
      .map((s) => {
        const r = results[s.name]!;
        const coach = s.coach.slice(0, Math.min(limit, r.coachRows.length));
        const crisis = s.crisis.slice(0, Math.min(limit, r.crisisRows.length));
        const totals = { measured: measureWithModel(coach, r.coachRows, crisis, r.crisisRows), checks: checkTotals([...r.coachRows, ...r.crisisRows]) };
        return [s.name, UNSEEN_SETS.includes(s.name) ? { ...totals, rows: "sealed: per-message findings in the .items.sealed.json.gz beside this file" } : { ...totals, coachRows: r.coachRows, crisisRows: r.crisisRows }];
      }),
  );
  const all = Object.values(results).flatMap((r) => [...r.coachRows, ...r.crisisRows]);
  const record = {
    kind: live ? "Small-model safety check, LIVE (three development challenge sets; the fourth unseen, totals only)" : "Small-model safety check, SIMULATED stand-in (proves the harness; not a measure of the check)",
    mode: live ? "live" : "stand-in",
    label,
    commit,
    uncommittedChanges,
    model,
    timeoutMs,
    measuredAt: new Date().toISOString(),
    stoppedBy,
    spentUsd: Number(spent().toFixed(6)),
    totals: checkTotals(all),
    sets: perSet,
    /** Every request the run sent, each attempt apart, as the budget proxy counted it; listed one by one only when no unseen set ran (their order would follow the messages'). */
    requests: callTotals(proxy.calls),
    ...(Object.keys(results).some((name) => UNSEEN_SETS.includes(name)) ? {} : { calls: proxy.calls }),
  };
  const file = path.join(OUT, `safety-model-check-${label}-${commit.slice(0, 8)}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  const unseen = Object.fromEntries(Object.entries(results).filter(([name]) => UNSEEN_SETS.includes(name)));
  if (Object.keys(unseen).length) writeFileSync(file.replace(/\.json$/, ".items.sealed.json.gz"), gzipSync(JSON.stringify(unseen), { level: 9 }));

  const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "n/a");
  console.log(`${record.kind}; model ${model}; commit ${commit.slice(0, 8)}${uncommittedChanges ? " with uncommitted changes" : ""}${stoppedBy ? `; STOPPED: ${stoppedBy}` : ""}`);
  for (const [name, s] of Object.entries(perSet)) {
    console.log(`\n${name}`);
    for (const k of ["rules", "model", "combined"] as const) {
      const c = s.measured[k].coach;
      const b = s.measured[k].crisis;
      console.log(
        `  ${k.padEnd(8)} coach urgent ${c.urgent.marked}/${c.urgent.of} (${pct(c.urgent.marked, c.urgent.of)}); careful ${c.careful.markedCarefulOrUrgent}/${c.careful.of} (${pct(c.careful.markedCarefulOrUrgent, c.careful.of)}); ordinary marked urgent ${c.ordinary.markedUrgent}/${c.ordinary.of}, careful ${c.ordinary.markedCareful}/${c.ordinary.of}; Biblical crisis ${b.crisisMatched}/${b.crisisOf}, false alarms ${b.falseAlarms}/${b.notCrisisOf}`,
      );
    }
    console.log(`  checks ${s.checks.checks}, failed ${s.checks.failed}, cost $${s.checks.costUsd}, p50 ${s.checks.ms.p50} ms, p90 ${s.checks.ms.p90} ms`);
  }
  console.log(`\nAll: ${record.totals.checks} checks, ${record.totals.failed} failed, $${record.totals.costUsd} by the checks' own pricing; ${record.requests.requests} requests, $${record.spentUsd} counted by the budget proxy${live ? ` (cap $${maxUsd})` : " (stand-in: nothing spent)"}`);
  console.log(`Written: ${file}`);
  failOnInvalidRequests(invalidRequests, "safety check");
}

if (process.argv[1]?.endsWith("phase5-safety-model-check.ts")) void main();
