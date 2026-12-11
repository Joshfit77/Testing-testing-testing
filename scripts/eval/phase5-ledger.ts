/**
 * Phase 5: the spending ledger every live evaluation run writes to (docs/phase-5/results/spend.json), and the stage
 * caps it enforces across runs.
 *
 * The founder approves a cap for a stage, not for a script (docs/phase-5/LIVE-EVALUATION-PROPOSAL.md): Stage B, the
 * pilot, is several runs (answers, the judge, the coach, the safety check, the cache check). Each run has its own cap
 * (--max-usd), checked before every request by the run itself; this module adds the check across runs: a run is not
 * started if its own cap, added to what its stage has already committed, could pass the stage's cap.
 *
 * What a stage has committed: every finished run at what it spent, and every run still marked "running" at its whole
 * cap (a run that stopped without settling, because the process was killed or the machine lost, may have spent up to
 * its cap; it is counted so until someone settles it by hand from the provider's usage page).
 *
 * Stage B is the $24 pilot the founder approved on 4 December (run at 762894c5; closed). Stages P, E, D and R are the
 * founder's authorization of 7 December: at most $41 in all for the remaining live evaluations, allocated as the
 * founder proposed (an initial pilot $3, essential evaluations $23, Stage D independent validation $13, emergency
 * retesting $2). The founder allows the allocation to move with actual costs "provided the overall $41 limit is never
 * exceeded", so a run of P, E, D or R is refused if its cap could take either its own stage past its cap or the four
 * stages together past $41 (AUTHORIZATION_7_DECEMBER), counting every run still marked running at its whole cap.
 * Stage V, the re-check the founder approved on 9 December 2026, is not a fifth allocation: its $4 comes out of Stage
 * E's unspent $23 (SUB_ALLOCATIONS). Its runs count against its own $4, against Stage E's $23 together with Stage E's,
 * and against the $41 with the four stages; so the allocations still total $41.
 * Stage C ($7) and the earlier $26 Stage D were proposals that were never approved; C has no cap and cannot run.
 *
 * Writing a cap here approves nothing: a stage is run only with the founder's written approval of its cap, which the
 * request that starts the run quotes (scripts/eval/phase5-stage.ts). The provider's own workspace spending limit,
 * which the founder sets, is the backstop to all of this.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const LEDGER_PATH = "docs/phase-5/results/spend.json";
/** The repository's own ledger, wherever a run is started from. */
const REPOSITORY_LEDGER = path.resolve(__dirname, "../..", LEDGER_PATH);

/**
 * Stage caps in US dollars. B: the pilot approved on 4 December. P (initial live pilot), E (essential evaluations),
 * D (Stage D independent validation) and R (emergency retesting reserve): the founder's allocation of 7 December.
 * V (the re-check of the failed development items against the corrections): the founder's approval of 9 December 2026,
 * $4 of Stage E's unspent allocation (SUB_ALLOCATIONS), so Stages E and V together stay within Stage E's $23.
 * N (the passage planner evaluation, Parts A and B): the founder's approval of 9 December 2026, $1.40 in all, also out
 * of Stage E's unspent allocation, so Stages E, V and N together stay within Stage E's $23.
 * F (the final independent evaluation, tests/fixtures/stage-f): proposed on 10 December 2026 at $19.80, paid out of what
 * the authorization of 7 December has left (POOLED_ALLOCATIONS). Until the founder approves it and the approval is
 * recorded there, Stage F is closed: no run of it can open (capProblem).
 * Q (the planner comparison: instruction variants and a stronger planner model against Stage N's recordings): the
 * founder's approval of 11 December 2026, $0.90, paid out of what the authorization of 7 December has left
 * (POOLED_ALLOCATIONS). It reduces by what it commits the room left for Stage F's proposed $19.80.
 * Stages never roll over.
 */
export const STAGE_CAPS_USD = { B: 24, P: 3, E: 23, D: 13, R: 2, V: 4, N: 1.4, F: 19.8, Q: 0.9 } as const;
export type Stage = keyof typeof STAGE_CAPS_USD;
export const STAGES = Object.keys(STAGE_CAPS_USD) as Stage[];

/**
 * The founder's authorization of 7 December 2026: "I am authorizing a maximum of $41.00 in additional API expenditure
 * for the remaining Phase 5 live evaluations." Every run of these stages counts against it, on top of its stage's cap.
 * `creditUsd` is the founder's API credit when the authorization was given (Stage B had already spent from it); the
 * budget calculator (scripts/eval/phase5-budget.ts) reports what of it remains after what is committed.
 */
export const AUTHORIZATION_7_DECEMBER = {
  totalUsd: 41,
  stages: ["P", "E", "D", "R"] as readonly Stage[],
  quote: "I am authorizing a maximum of $41.00 in additional API expenditure for the remaining Phase 5 live evaluations.",
  creditUsd: 41.2,
} as const;

/**
 * Stages paid out of another stage's allocation, each approved by the founder in writing: the stage's whole cap
 * (STAGE_CAPS_USD) comes out of `of`'s unspent allocation. Such a stage belongs to the same authorization as `of`, and
 * the two together never commit more than `of`'s cap (capProblem), so the allocations of 7 December still total $41
 * and nothing `of` had already committed is counted twice. `of`'s approved cap is unchanged (its request was approved
 * at it, and is still read against it), and nothing of the sub-allocation is reserved: whatever either stage commits
 * first is no longer there for the other.
 *
 * Stage V, 9 December 2026, the founder: "1. Re-check the failed development items against the fixes using a maximum
 * of $4 from Stage E's unspent allocation." Stage E had then committed $8.8480 of its $23 in the ledger (its runs, each rounded up; $8.8476 spent), all of it settled.
 */
export const SUB_ALLOCATIONS: Partial<Record<Stage, { of: Stage; approvedOn: string; quote: string }>> = {
  V: {
    of: "E",
    approvedOn: "2026-12-09",
    quote: "1. Re-check the failed development items against the fixes using a maximum of $4 from Stage E's unspent allocation.",
  },
  /**
   * Stage N, 9 December 2026, the founder: "I approve both Part A and Part B of the passage planner evaluation, with a
   * combined strict maximum expenditure of $1.40." Paid out of Stage E's unspent allocation (with Stage V, $8.8480 and
   * $1.6148 committed, $12.5372 was unspent), so that the $41 is not raised: E, V and N together never commit more
   * than Stage E's $23, and every stage of the authorization together never more than $41.
   */
  N: {
    of: "E",
    approvedOn: "2026-12-09",
    quote: "I approve both Part A and Part B of the passage planner evaluation, with a combined strict maximum expenditure of $1.40.",
  },
};

/**
 * Stages paid out of whatever the authorization has left, across its stages (not out of one stage's allocation, as
 * SUB_ALLOCATIONS are), each approved by the founder in writing. Such a stage belongs to the authorization: its runs
 * count against its own cap, the $41 and the credit with every other stage of it, so the allocations still total $41.
 * Stage F (STAGE_CAPS_USD) is proposed, not approved, and is closed until its entry is added here with the founder's
 * words, in a reviewed change.
 */
export const POOLED_ALLOCATIONS: Partial<Record<Stage, { approvedOn: string; quote: string }>> = {
  /** Stage Q, 11 December 2026, the founder (item 1 of that day's instructions). */
  Q: { approvedOn: "2026-12-11", quote: "Approve the planner comparison evaluation with a strict $0.90 spending cap." },
};

/** The proposed Stage F allocation, for the budget check's "if it were approved" arithmetic only. It approves nothing. */
export const PROPOSED_POOLED: Partial<Record<Stage, { approvedOn: string; quote: string }>> = { F: { approvedOn: "(not approved)", quote: "(proposed 10 December 2026; awaiting the founder's written approval)" } };

/** The stages an authorization covers: its own, every stage paid out of one of them (SUB_ALLOCATIONS), then every stage paid out of what it has left (POOLED_ALLOCATIONS). */
export function coveredStages(auth: { stages: readonly Stage[] } = AUTHORIZATION_7_DECEMBER, subs: Partial<Record<Stage, { of: Stage }>> = SUB_ALLOCATIONS, pools: Partial<Record<Stage, unknown>> = POOLED_ALLOCATIONS): Stage[] {
  const within = (Object.entries(subs) as [Stage, { of: Stage }][]).filter(([, v]) => auth.stages.includes(v.of)).map(([k]) => k);
  const pooled = Object.keys(pools) as Stage[];
  return [...new Set([...auth.stages, ...within, ...pooled])];
}

/**
 * What the ledger held when the founder's authorization of 7 December was given, as a floor no later ledger may go
 * below: Stage B's nine runs, $13.0268 settled and $13.5268 committed (its cache check still marked running at its
 * $0.50 cap). A ledger that commits less to Stage B (a file deleted, emptied or edited by hand) is refused before
 * anything is sent: every later run's caps rest on the ledger being complete. Changing this takes a reviewed code change.
 */
export const LEDGER_FLOOR = { stage: "B" as Stage, runs: 9, committedUsd: 13.5268 } as const;

/** Why a ledger cannot be trusted as complete (null when it can): it records less than LEDGER_FLOOR. */
export function ledgerFloorProblem(ledger: Ledger, floor: { stage: Stage; runs: number; committedUsd: number } = LEDGER_FLOOR): string | null {
  const runs = ledger.runs.filter((r) => r.stage === floor.stage);
  const committed = stageCommitted(ledger, floor.stage);
  if (runs.length < floor.runs || committed < floor.committedUsd - 1e-9) {
    return `The ledger records ${runs.length} Stage ${floor.stage} runs and $${committed.toFixed(4)} committed, less than the ${floor.runs} runs and $${floor.committedUsd} it held on 7 December: it is incomplete (deleted, emptied or edited), so no run can be checked against it.`;
  }
  return null;
}

export interface LedgerRun {
  at: string;
  /**
   * Required in the ledger file, with the script (readLedger refuses a row without them: ledgerRowProblems); optional
   * in this type only so that a ledger built in memory for a calculation need not name them.
   */
  stage?: Stage;
  script?: string;
  label: string;
  set: string;
  /** Questions, items or checks done so far. */
  questions: number;
  usd: number;
  capUsd: number;
  status: "running" | "done" | "stopped";
  stoppedBy?: string | null;
  /** Why a row was recorded or settled by hand, from the provider's usage page (never written by a run). */
  note?: string;
}
export interface Ledger {
  runs: LedgerRun[];
}

export class StageCapError extends Error {}

/** The statuses a run can have: exactly these, spelled so. */
export const RUN_STATUSES = ["running", "done", "stopped"] as const;

/**
 * How a finished run that spent more than its cap is marked (`stoppedBy` starts with it): the only status under which a
 * settled run may record more than its cap. The budget proxy checks each request's worst case before sending it, so
 * this should not happen; if a response ever costs more than was reserved for it, the ledger records what was spent,
 * never the cap, and says so (LiveRun.finish).
 */
export const OVERRUN_NOTE = "spent more than its cap";

/** The fields a ledger row may have. `note`: why a row was recorded or settled by hand (from the provider's usage page). */
const ROW_KEYS = new Set(["at", "stage", "script", "label", "set", "questions", "usd", "capUsd", "status", "stoppedBy", "note"]);

/** What identifies a run in the ledger: no two rows may share it. */
export const ledgerRowKey = (r: Record<string, unknown>): string => JSON.stringify([r.at ?? null, r.stage ?? null, r.script ?? null, r.label ?? null, r.set ?? null]);

const finiteAtLeastZero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/**
 * Why each row of a ledger cannot be trusted (empty when every row can). Every row must be a record of a known stage
 * (STAGES), with a timestamp, a script, a label and a set, a whole number of items, `usd` and `capUsd` finite and at
 * least zero, a status that is exactly one of RUN_STATUSES, and a `stoppedBy` that matches it (absent or null while
 * running or when done, a reason when stopped). A run records at most its cap, unless it is still running (it is then
 * counted at the larger of the two) or it was stopped for spending more (OVERRUN_NOTE). No field outside the ledger's
 * own, and no two rows for the same run. One bad row refuses the whole ledger: every stage's cap rests on it.
 */
export function ledgerRowProblems(runs: unknown): string[] {
  if (!Array.isArray(runs)) return ["it has no list of runs"];
  const problems: string[] = [];
  const seen = new Set<string>();
  runs.forEach((row, i) => {
    const where = `run ${i + 1}`;
    if (!row || typeof row !== "object" || Array.isArray(row)) return void problems.push(`${where} is not a record`);
    const r = row as Record<string, unknown>;
    const bad: string[] = [];
    const extra = Object.keys(r).filter((k) => !ROW_KEYS.has(k));
    if (extra.length) bad.push(`fields the ledger does not have (${extra.join(", ")})`);
    if (typeof r.stage !== "string" || !(STAGES as string[]).includes(r.stage)) bad.push(`stage ${JSON.stringify(r.stage)} is not one of ${STAGES.join(", ")}`);
    if (!text(r.at) || Number.isNaN(Date.parse(r.at))) bad.push("no timestamp");
    for (const k of ["script", "label", "set"] as const) if (!text(r[k])) bad.push(`no ${k}`);
    if (!Number.isInteger(r.questions) || (r.questions as number) < 0) bad.push("questions is not a whole number of at least 0");
    if (!finiteAtLeastZero(r.usd)) bad.push(`usd (${String(r.usd)}) is not a finite amount of at least 0`);
    if (!finiteAtLeastZero(r.capUsd)) bad.push(`capUsd (${String(r.capUsd)}) is not a finite amount of at least 0`);
    if (typeof r.status !== "string" || !(RUN_STATUSES as readonly string[]).includes(r.status)) bad.push(`status ${JSON.stringify(r.status)} is not one of ${RUN_STATUSES.join(", ")}`);
    else if (r.status === "stopped" ? !text(r.stoppedBy) : r.stoppedBy !== undefined && r.stoppedBy !== null) bad.push(r.status === "stopped" ? "it is stopped without a reason" : `it is ${r.status} with a reason for stopping`);
    if (r.note !== undefined && !text(r.note)) bad.push("its note is empty");
    const overrun = r.status === "stopped" && typeof r.stoppedBy === "string" && r.stoppedBy.startsWith(OVERRUN_NOTE);
    if (finiteAtLeastZero(r.usd) && finiteAtLeastZero(r.capUsd) && r.usd > r.capUsd + 1e-9 && r.status !== "running" && !overrun) bad.push(`it records $${r.usd} against a cap of $${r.capUsd}, and is not marked as having ${OVERRUN_NOTE}`);
    const key = ledgerRowKey(r);
    if (seen.has(key)) bad.push("another row records the same run");
    seen.add(key);
    if (bad.length) problems.push(`${where} (${String(r.stage ?? "?")} ${String(r.script ?? "?")} "${String(r.label ?? "?")}" at ${String(r.at ?? "?")}): ${bad.join("; ")}`);
  });
  return problems;
}

/** The ledger, read and checked row by row (ledgerRowProblems): one row that cannot be trusted refuses every run. */
export function readLedger(file = LEDGER_PATH): Ledger {
  if (!existsSync(file)) return { runs: [] };
  let v: Ledger;
  try {
    v = JSON.parse(readFileSync(file, "utf8")) as Ledger;
  } catch (err) {
    throw new StageCapError(`${file} is not JSON (${(err as Error).message.slice(0, 120)}), so no run can be checked against it. Nothing was sent.`);
  }
  if (!v || typeof v !== "object" || !Array.isArray(v.runs)) throw new StageCapError(`${file} has no list of runs, so no run can be checked against it. Nothing was sent.`);
  const problems = ledgerRowProblems(v.runs);
  if (problems.length) throw new StageCapError(`${file} has ${problems.length === 1 ? "a row" : `${problems.length} rows`} that cannot be trusted, so no run can be checked against it: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? `; and ${problems.length - 3} more` : ""}. Nothing was sent.`);
  return v;
}

/** What a stage has committed: finished runs at what they spent, runs still marked running at their whole cap. */
export function stageCommitted(ledger: Ledger, stage: Stage): number {
  return ledger.runs.filter((r) => r.stage === stage).reduce((sum, r) => sum + (r.status === "running" ? Math.max(r.capUsd, r.usd) : r.usd), 0);
}

/**
 * What the founder's authorization of 7 December has committed: stages P, E, D and R together, with every stage paid
 * out of one of them (Stage V, out of E: coveredStages), counted as stageCommitted.
 */
export function authorizationCommitted(ledger: Ledger, auth: { stages: readonly Stage[] } = AUTHORIZATION_7_DECEMBER, subs: Partial<Record<Stage, { of: Stage }>> = SUB_ALLOCATIONS, pools: Partial<Record<Stage, unknown>> = POOLED_ALLOCATIONS): number {
  return coveredStages(auth, subs, pools).reduce((sum, stage) => sum + stageCommitted(ledger, stage), 0);
}

/**
 * What runs outside the authorization (Stage B) may still take from the founder's credit: each run still marked running,
 * at its cap less what it recorded. The credit of 7 December ($41.20) was read with that possibly not yet charged.
 */
export function unsettledOutside(ledger: Ledger, auth: { stages: readonly Stage[] } = AUTHORIZATION_7_DECEMBER, subs: Partial<Record<Stage, { of: Stage }>> = SUB_ALLOCATIONS, pools: Partial<Record<Stage, unknown>> = POOLED_ALLOCATIONS): number {
  const covered = coveredStages(auth, subs, pools);
  return ledger.runs.filter((r) => r.status === "running" && !(r.stage && covered.includes(r.stage))).reduce((sum, r) => sum + Math.max(0, r.capUsd - r.usd), 0);
}

/**
 * Why a run with this cap cannot open (null when it can): its stage must be one of the authorization's, or paid out of
 * one of them (Stage V; Stage B is closed), within its stage's cap, within the cap of the stage whose allocation it
 * shares (Stages E and V together within Stage E's $23: SUB_ALLOCATIONS) and, with stages P, E, D, R and V together,
 * within the $41 and within the founder's credit of 7 December less what Stage B's unsettled runs may still take from
 * it; each counting what is already committed (a run still marked running at its whole cap).
 */
export function capProblem(
  ledger: Ledger,
  stage: Stage,
  capUsd: number,
  auth: { totalUsd: number; stages: readonly Stage[]; creditUsd?: number } = AUTHORIZATION_7_DECEMBER,
  subs: Partial<Record<Stage, { of: Stage }>> = SUB_ALLOCATIONS,
  pools: Partial<Record<Stage, unknown>> = POOLED_ALLOCATIONS,
): string | null {
  if (!(capUsd > 0)) return "A live run needs a cap above zero.";
  const stageCap: number | undefined = (STAGE_CAPS_USD as Record<string, number>)[stage];
  if (stageCap === undefined) return `Stage ${stage} has no cap, so it cannot run.`;
  const covered = coveredStages(auth, subs, pools);
  if (!covered.includes(stage)) return `Stage ${stage} is closed: only stages ${auth.stages.join(", ")} of the founder's authorization of 7 December can run.`;
  const stageBefore = stageCommitted(ledger, stage);
  if (stageBefore + capUsd > stageCap + 1e-9) {
    return `Stage ${stage} has $${stageBefore.toFixed(4)} committed of its $${stageCap} cap; this run's cap of $${capUsd} could pass it.`;
  }
  // A stage paid out of another's allocation shares that stage's cap: both stages' commitments and this run's cap stay within it.
  const parent = subs[stage]?.of ?? stage;
  const sharing = (Object.entries(subs) as [Stage, { of: Stage }][]).filter(([, v]) => v.of === parent).map(([k]) => k);
  if (sharing.length) {
    const parentCap = (STAGE_CAPS_USD as Record<string, number>)[parent]!;
    const sharedBefore = [parent, ...sharing].reduce((sum, st) => sum + stageCommitted(ledger, st), 0);
    if (sharedBefore + capUsd > parentCap + 1e-9) {
      return `Stage ${parent}'s $${parentCap} is shared with Stage ${sharing.join(" and ")} (paid out of it): together they have $${sharedBefore.toFixed(4)} committed, and this run's cap of $${capUsd} could pass it.`;
    }
  }
  const authBefore = authorizationCommitted(ledger, auth, subs, pools);
  if (authBefore + capUsd > auth.totalUsd + 1e-9) {
    return `Stages ${covered.join(", ")} have $${authBefore.toFixed(4)} committed of the $${auth.totalUsd} the founder authorized on 7 December; this run's cap of $${capUsd} could pass it.`;
  }
  if (auth.creditUsd !== undefined) {
    const outside = unsettledOutside(ledger, auth, subs, pools);
    if (authBefore + capUsd > auth.creditUsd - outside + 1e-9) {
      return `Stages ${covered.join(", ")} have $${authBefore.toFixed(4)} committed; the founder's credit of 7 December ($${auth.creditUsd}) less $${outside.toFixed(4)} that Stage B's unsettled runs may still take leaves $${(auth.creditUsd - outside).toFixed(4)}, and this run's cap of $${capUsd} could pass it. Settle those runs from the provider's usage page first.`;
    }
  }
  return null;
}

/** What plannedRunsCheck found. */
export interface PlannedRunsCheck {
  /** What stages P, E, D, R and V have committed (a run still marked running at its whole cap), and by stage. */
  committedUsd: number;
  committedByStage: Partial<Record<Stage, number>>;
  /** What Stage B's runs still marked running may take from the credit (outside the $41). */
  unsettledOutsideUsd: number;
  /** What is left of the $41, and of the founder's credit less Stage B's unsettled runs, after what is committed. */
  remainingTotalUsd: number;
  remainingCreditUsd: number;
  /** The planned runs' caps together, and by stage. */
  plannedUsd: number;
  plannedByStage: Partial<Record<Stage, number>>;
  /** The first planned run capProblem would refuse, with the reason (null: every planned run can open). */
  refused: string | null;
  /** The arithmetic, line by line. */
  lines: string[];
}

/**
 * Whether planned runs fit what is left, before any of them starts (free: it reads the ledger only). Each planned run
 * goes through capProblem in order, as the runs would open, every earlier planned run counted as still running at its
 * whole cap (the most it could commit); so a run refused here would be refused live. The arithmetic is in `lines`.
 */
export function plannedRunsCheck(
  ledger: Ledger,
  planned: readonly { stage: Stage; id: string; capUsd: number }[],
  auth: { totalUsd: number; stages: readonly Stage[]; creditUsd?: number } = AUTHORIZATION_7_DECEMBER,
  subs: Partial<Record<Stage, { of: Stage }>> = SUB_ALLOCATIONS,
  pools: Partial<Record<Stage, unknown>> = POOLED_ALLOCATIONS,
): PlannedRunsCheck {
  const usd = (x: number) => `$${x.toFixed(4)}`;
  const covered = coveredStages(auth, subs, pools);
  const committedByStage = Object.fromEntries(covered.map((st) => [st, stageCommitted(ledger, st)])) as Partial<Record<Stage, number>>;
  const committedUsd = authorizationCommitted(ledger, auth, subs, pools);
  const unsettledOutsideUsd = unsettledOutside(ledger, auth, subs, pools);
  const credit = auth.creditUsd ?? Infinity;
  const remainingTotalUsd = auth.totalUsd - committedUsd;
  const remainingCreditUsd = credit - unsettledOutsideUsd - committedUsd;
  const plannedByStage: Partial<Record<Stage, number>> = {};
  for (const p of planned) plannedByStage[p.stage] = Math.round(((plannedByStage[p.stage] ?? 0) + p.capUsd) * 1e4) / 1e4;
  const plannedUsd = Math.round(planned.reduce((a, p) => a + p.capUsd, 0) * 1e4) / 1e4;
  let refused: string | null = null;
  const sim: Ledger = { runs: [...ledger.runs] };
  for (const p of planned) {
    const problem = capProblem(sim, p.stage, p.capUsd, auth, subs, pools);
    if (problem) {
      refused = `Stage ${p.stage}, step ${p.id} (cap $${p.capUsd}): ${problem}`;
      break;
    }
    sim.runs.push({ at: `planned ${p.stage} ${p.id}`, stage: p.stage, script: "planned", label: p.id, set: "planned", questions: 0, usd: 0, capUsd: p.capUsd, status: "running" });
  }
  const lines = [
    `Committed (a run still marked running at its whole cap): ${covered.map((st) => `${st} ${usd(committedByStage[st] ?? 0)}`).join(", ")}; together ${usd(committedUsd)}.`,
    `Left of the $${auth.totalUsd} the founder authorized on 7 December: $${auth.totalUsd} - ${usd(committedUsd)} = ${usd(remainingTotalUsd)}.`,
    ...(auth.creditUsd === undefined
      ? []
      : [`Left of the founder's credit of 7 December: $${auth.creditUsd} - ${usd(unsettledOutsideUsd)} (Stage B's runs still marked running, at their cap less what they recorded) - ${usd(committedUsd)} = ${usd(remainingCreditUsd)}.`]),
    `Planned caps: ${(Object.entries(plannedByStage) as [Stage, number][]).map(([st, x]) => `${st} ${usd(x)} (its cap $${STAGE_CAPS_USD[st]}, ${usd(committedByStage[st] ?? 0)} committed)`).join("; ")}; together ${usd(plannedUsd)}.`,
    // One line for each allocation shared by a planned stage: what the stage it is paid out of and every stage paid out
    // of it have committed (Stage E, V and N together), plus what is planned for them.
    ...[...new Set((Object.entries(subs) as [Stage, { of: Stage }][]).filter(([st]) => plannedByStage[st] !== undefined).map(([, v]) => v.of))].map((parent) => {
      const sharing = [parent, ...(Object.entries(subs) as [Stage, { of: Stage }][]).filter(([, v]) => v.of === parent).map(([st]) => st)];
      const committed = sharing.reduce((a, st) => a + (committedByStage[st] ?? 0), 0);
      const planned = sharing.reduce((a, st) => a + (plannedByStage[st] ?? 0), 0);
      return `Stage ${parent}'s $${STAGE_CAPS_USD[parent]} is shared with Stage ${sharing.slice(1).join(" and ")} (paid out of it): ${sharing.map((st) => `${usd(committedByStage[st] ?? 0)} (${st})`).join(" + ")} committed + ${usd(planned)} planned = ${usd(committed + planned)} of $${STAGE_CAPS_USD[parent]}.`;
    }),
    `After every planned cap: ${usd(remainingTotalUsd)} - ${usd(plannedUsd)} = ${usd(remainingTotalUsd - plannedUsd)} left of the $${auth.totalUsd}${auth.creditUsd === undefined ? "" : `, ${usd(remainingCreditUsd)} - ${usd(plannedUsd)} = ${usd(remainingCreditUsd - plannedUsd)} of the credit`}.`,
    refused ? `REFUSED: ${refused}` : `Every planned run passes the ledger's checks in order (capProblem), each earlier one counted at its whole cap: they fit.`,
  ];
  return { committedUsd, committedByStage, unsettledOutsideUsd, remainingTotalUsd, remainingCreditUsd, plannedUsd, plannedByStage, refused, lines };
}

/** Rounded up to the hundredth of a cent, so the ledger never records less than was spent. */
const roundUp = (usd: number) => Math.ceil(Number((usd * 1e4).toFixed(6))) / 1e4;

export interface LiveRun {
  readonly entry: LedgerRun;
  /** What the stage had committed before this run, and so the most this run could take it to. */
  readonly stageBefore: number;
  /** Records what this run has spent so far (and how many items it has done), as it goes. */
  save(spentUsd: number, questions?: number): void;
  /** Settles the run: what it spent and why it stopped (null when it finished). */
  finish(spentUsd: number, stoppedBy: string | null, questions?: number): void;
}

/**
 * Opens a live run in the ledger, or refuses (StageCapError) if its cap could take its stage past the stage's cap,
 * Stages E and V together past Stage E's $23, or stages P, E, D, R and V together past the $41 the founder authorized
 * on 7 December (capProblem). Nothing has been sent
 * when it refuses.
 */
export function openLiveRun(o: { stage: Stage; script: string; label: string; set: string; capUsd: number; file?: string; repositoryLedger?: string }): LiveRun {
  const file = o.file ?? LEDGER_PATH;
  const ledger = readLedger(file);
  // The repository's own ledger must be complete (LEDGER_FLOOR); a scratch folder's ledger (a test's) need not hold
  // Stage B. `repositoryLedger` is for tests only: the file the floor applies to (the repository's ledger by default).
  const problem = (path.resolve(file) === path.resolve(o.repositoryLedger ?? REPOSITORY_LEDGER) ? ledgerFloorProblem(ledger) : null) ?? capProblem(ledger, o.stage, o.capUsd);
  if (problem) throw new StageCapError(problem.endsWith("cap above zero.") ? problem : `${problem} Nothing was sent.`);
  const stageBefore = stageCommitted(ledger, o.stage);
  const entry: LedgerRun = { at: new Date().toISOString(), stage: o.stage, script: o.script, label: o.label, set: o.set, questions: 0, usd: 0, capUsd: o.capUsd, status: "running" };
  ledger.runs.push(entry);
  const write = () => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(ledger, null, 1)}\n`);
  };
  write();
  return {
    entry,
    stageBefore,
    save(spentUsd, questions) {
      entry.usd = roundUp(spentUsd);
      if (questions !== undefined) entry.questions = questions;
      write();
    },
    finish(spentUsd, stoppedBy, questions) {
      entry.usd = roundUp(spentUsd);
      if (questions !== undefined) entry.questions = questions;
      // A run that spent more than its cap is recorded at what it spent, and marked so (OVERRUN_NOTE).
      const over = entry.usd > entry.capUsd + 1e-9 ? `${OVERRUN_NOTE} ($${entry.usd} of $${entry.capUsd})${stoppedBy ? `; ${stoppedBy}` : ""}` : null;
      entry.status = over || stoppedBy ? "stopped" : "done";
      entry.stoppedBy = over ?? stoppedBy;
      write();
    },
  };
}

/**
 * The stage a live run belongs to, from `--stage`. A live run without one is refused: every paid request in Phase 5
 * belongs to a stage the founder approved.
 */
export function stageArg(args: string[]): Stage | null {
  const i = args.indexOf("--stage");
  const v = i >= 0 ? args[i + 1] : undefined;
  return v && (STAGES as string[]).includes(v) ? (v as Stage) : null;
}
