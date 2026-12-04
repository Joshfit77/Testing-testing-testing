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
 * The caps below are the ones proposed to the founder. Writing a cap here approves nothing: a stage is run only after
 * the founder's written approval of its cap, which the request that starts the run quotes (scripts/eval/phase5-stage.sh).
 * The provider's own workspace spending limit, which the founder sets, is the backstop to all of this.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const LEDGER_PATH = "docs/phase-5/results/spend.json";

/** Stage caps in US dollars, as proposed (LIVE-EVALUATION-PROPOSAL.md, full plan). Stages never roll over. */
export const STAGE_CAPS_USD = { B: 24, C: 7, D: 26 } as const;
export type Stage = keyof typeof STAGE_CAPS_USD;
export const STAGES = Object.keys(STAGE_CAPS_USD) as Stage[];

export interface LedgerRun {
  at: string;
  /** Absent on any run recorded before stages were introduced (none was live). */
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
}
export interface Ledger {
  runs: LedgerRun[];
}

export class StageCapError extends Error {}

export function readLedger(file = LEDGER_PATH): Ledger {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Ledger) : { runs: [] };
}

/** What a stage has committed: finished runs at what they spent, runs still marked running at their whole cap. */
export function stageCommitted(ledger: Ledger, stage: Stage): number {
  return ledger.runs.filter((r) => r.stage === stage).reduce((sum, r) => sum + (r.status === "running" ? Math.max(r.capUsd, r.usd) : r.usd), 0);
}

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
 * Opens a live run in the ledger, or refuses (StageCapError) if its cap could take its stage past the stage's cap.
 * Nothing has been sent when it refuses.
 */
export function openLiveRun(o: { stage: Stage; script: string; label: string; set: string; capUsd: number; file?: string }): LiveRun {
  const file = o.file ?? LEDGER_PATH;
  if (!(o.capUsd > 0)) throw new StageCapError("A live run needs a cap above zero.");
  const ledger = readLedger(file);
  const stageBefore = stageCommitted(ledger, o.stage);
  const stageCap = STAGE_CAPS_USD[o.stage];
  if (stageBefore + o.capUsd > stageCap + 1e-9) {
    throw new StageCapError(
      `Stage ${o.stage} has $${stageBefore.toFixed(4)} committed of its $${stageCap} cap; this run's cap of $${o.capUsd} could pass it. Nothing was sent.`,
    );
  }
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
      entry.usd = Number(spentUsd.toFixed(4));
      if (questions !== undefined) entry.questions = questions;
      write();
    },
    finish(spentUsd, stoppedBy, questions) {
      entry.usd = Number(spentUsd.toFixed(4));
      if (questions !== undefined) entry.questions = questions;
      entry.status = stoppedBy ? "stopped" : "done";
      entry.stoppedBy = stoppedBy;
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
