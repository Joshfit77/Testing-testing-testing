/**
 * Phase 5: before a stage spends, check that this checkout's ledger (docs/phase-5/results/spend.json) is the one on
 * the tip of the development branch.
 *
 * Why: the live workflow runs one stage at a time, and each run starts from the commit whose stage request started it.
 * A run that waited behind another starts from a commit made before that other run committed its spending, so its
 * ledger would not count that spending, and the stage's cap could be passed (STAGE-B-COVERAGE.md, section 8, item 2).
 * A stage whose ledger is not the branch tip's is refused before anything is sent.
 *
 *   npx tsx scripts/eval/phase5-ledger-check.ts [--branch claude/sharp-cray-8y0uuv] [--no-fetch]
 *
 * Also refused (exit 1), even when the two are the same:
 * - a ledger that records less than it held on 7 December (LEDGER_FLOOR in phase5-ledger.ts): deleted, emptied or
 *   edited, here and on the tip alike (a push that changes both at once);
 * - a ledger with any row that cannot be trusted (ledgerRowProblems in phase5-ledger.ts: an unknown stage, a status
 *   not exactly "running", "done" or "stopped", an amount that is negative or not finite, more spent than the cap
 *   without the overrun mark, a field the ledger does not have, the same run twice), here or on the tip;
 * - a ledger changed since the workflow's last results commit on the branch other than by its documented hand path
 *   (appendOnlyProblem): a run the workflow recorded lost or changed, or a run added, except a running run settled by
 *   hand, or a lost run's spending recorded by hand, each finished and with a note;
 * - a stage reservation (LOCK_PATH) left by an earlier run, here or on the tip: that run reserved its stage on the
 *   branch before sending anything and its results never reached the branch, so what it spent is not in the ledger.
 *   It is removed by hand, after the run's spending is recorded from the provider's usage page. The live step itself
 *   (phase5-stage.ts --live, after the workflow's reservation) accepts exactly one reservation: this workflow run's own
 *   (ownReservationProblem), and refuses any other, or none.
 *
 * What this cannot do: the workflow's own commits are found by their author's email, which anyone who can push to the
 * branch can set on a commit of their own. Author identity is not authentication: a push that forges it, or changes
 * this code, the workflow or the ledger together, is stopped only by the founder's review before approving the run's
 * environment (the workflow's required reviewer). These checks catch mistakes and stale checkouts, not a determined
 * writer to the branch.
 *
 * Exit 0: the two ledgers are the same. Exit 1: they differ (BLOCKED). Exit 2: the check could not be made (also
 * refused). It only reads: the local file, and the branch's copy through git (fetch into the branch's remote-tracking
 * ref, rev-parse, ls-tree, cat-file). It never changes the working tree, the index or a local branch, and the git it
 * runs never sees an API key.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { LEDGER_PATH, ledgerFloorProblem, ledgerRowProblems, type Ledger } from "./phase5-ledger";

/**
 * The reservation a live run commits and pushes to the branch before its paid step, and removes in its results commit
 * (.github/workflows/phase5-live-eval.yml). While it is on the branch no other stage can start.
 */
export const LOCK_PATH = "docs/phase-5/results/live-lock.json";

/** The author of the workflow's own commits (its results commits and its reservations). */
export const BOT_EMAIL = "41898282+github-actions[bot]@users.noreply.github.com";

/** The Phase 5 development branch: the live workflow's trigger branch, where every stage's spending is committed. */
export const LEDGER_BRANCH = "claude/sharp-cray-8y0uuv";

export interface LedgerComparison {
  same: boolean;
  /** Why the two are not the same (null when they are). */
  problem: string | null;
  /** What was compared, for the log. */
  detail: string;
}

interface Run {
  [k: string]: unknown;
}

function parseLedger(text: string): { value: unknown; runs: Run[] } | string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (err) {
    return `it is not JSON (${(err as Error).message.slice(0, 120)})`;
  }
  if (!v || typeof v !== "object" || !Array.isArray((v as { runs?: unknown }).runs)) return "it has no list of runs";
  const runs = (v as { runs: unknown[] }).runs;
  if (runs.some((r) => !r || typeof r !== "object" || Array.isArray(r))) return "one of its runs is not a record";
  // Every row checked as readLedger checks it: a known stage, an exact status, amounts finite and at least zero, ...
  const problems = ledgerRowProblems(runs);
  if (problems.length) return `${problems.length === 1 ? "a row" : `${problems.length} rows`} cannot be trusted (${problems.slice(0, 2).join("; ")}${problems.length > 2 ? "; ..." : ""})`;
  return { value: v, runs: runs as Run[] };
}

/** The same value with every object's keys in order, so that layout and key order do not count as a difference. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

const runName = (r: Run) => `stage ${String(r.stage ?? "?")} ${String(r.script ?? "?")} "${String(r.label ?? "?")}" on ${String(r.set ?? "?")} at ${String(r.at ?? "?")}`;
const runKey = (r: Run) => canonical([r.at ?? null, r.stage ?? null, r.script ?? null, r.label ?? null, r.set ?? null]);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Compares this checkout's ledger with the branch tip's (each as the file's text, or null when there is no file).
 * The same runs in the same order, whatever the layout, count as the same ledger; anything else is a difference.
 */
export function compareLedgers(local: string | null, remote: string | null): LedgerComparison {
  // There has been a ledger since Stage B: none here and none on the tip means it was deleted, not that nothing was spent.
  if (local === null && remote === null) return { same: false, problem: "there is no ledger here or on the branch tip, though Stage B's spending was recorded in it: it has been deleted", detail: "no ledger" };
  if (local === null) return { same: false, problem: "the branch tip has a ledger and this checkout has none, so this checkout is older than the spending recorded on the branch", detail: "no local ledger" };
  if (remote === null) return { same: false, problem: "this checkout has a ledger and the branch tip has none, so this checkout's spending has not reached the branch", detail: "no ledger on the branch tip" };
  const a = parseLedger(local);
  if (typeof a === "string") return { same: false, problem: `this checkout's ledger cannot be read: ${a}`, detail: "unreadable local ledger" };
  const b = parseLedger(remote);
  if (typeof b === "string") return { same: false, problem: `the branch tip's ledger cannot be read: ${b}`, detail: "unreadable ledger on the branch tip" };
  if (local === remote || canonical(a.value) === canonical(b.value)) {
    return { same: true, problem: null, detail: `${plural(a.runs.length, "run", "runs")}, the same here and on the branch tip${local === remote ? "" : " (the files differ only in layout)"}` };
  }
  const localKeys = new Map(a.runs.map((r) => [runKey(r), r]));
  const remoteKeys = new Map(b.runs.map((r) => [runKey(r), r]));
  const onlyRemote = b.runs.filter((r) => !localKeys.has(runKey(r)));
  const onlyLocal = a.runs.filter((r) => !remoteKeys.has(runKey(r)));
  const changed = a.runs.filter((r) => remoteKeys.has(runKey(r)) && canonical(r) !== canonical(remoteKeys.get(runKey(r))));
  const parts: string[] = [];
  const names = (rs: Run[]) => rs.slice(0, 3).map(runName).join("; ") + (rs.length > 3 ? `; and ${rs.length - 3} more` : "");
  if (onlyRemote.length) parts.push(`the branch tip has ${plural(onlyRemote.length, "run", "runs")} this checkout does not (${names(onlyRemote)})`);
  if (onlyLocal.length) parts.push(`this checkout has ${plural(onlyLocal.length, "run", "runs")} the branch tip does not (${names(onlyLocal)})`);
  if (changed.length) parts.push(`${plural(changed.length, "run is", "runs are")} recorded differently (${names(changed)})`);
  if (!parts.length) parts.push("the same runs are listed in a different order");
  return { same: false, problem: `the ledgers differ: ${parts.join("; ")}`, detail: `${a.runs.length} runs here, ${b.runs.length} on the branch tip` };
}

/** The fields settling a run by hand may change: what it spent and did, its status and why, and the note saying so. */
const SETTLEMENT_FIELDS = new Set(["usd", "questions", "status", "stoppedBy", "note"]);
const hasNote = (r: Run) => typeof r.note === "string" && r.note.trim().length > 0;

/** `current` settles `previous` by hand: a run the workflow left running, finished from the provider's usage page, with a note; nothing else changed. */
function settledByHand(previous: Run, current: Run): boolean {
  if (previous.status !== "running" || current.status === "running" || !hasNote(current)) return false;
  const keys = new Set([...Object.keys(previous), ...Object.keys(current)]);
  return [...keys].every((k) => SETTLEMENT_FIELDS.has(k) || canonical(previous[k]) === canonical(current[k]));
}

/**
 * Why `current` is not `previous` (the ledger of the workflow's last results commit) changed only the ways the
 * workflow and its documented hand path change it (null when it is). The workflow only ever adds runs, in its results
 * commits, so everything since that commit was done by hand, and by hand only two things are allowed, each with a
 * `note` saying where its figure came from (the provider's usage page):
 * - a run the workflow left marked running is settled (finished or stopped; only usd, questions, status, stoppedBy and
 *   the note change);
 * - a run whose results never reached the branch is recorded, finished or stopped (never running).
 * Every run the workflow recorded must still be there, and any other change to it, or any other run added, is refused.
 * Each row must also pass ledgerRowProblems (a known stage, an exact status, amounts finite and at least zero, ...).
 * Hand settlement can release room under a cap (a running run is counted at its whole cap until then), so it is meant
 * to be reviewed: the founder's approval of the next run's environment is that review.
 */
export function appendOnlyProblem(previous: string, current: string): string | null {
  const a = parseLedger(previous);
  if (typeof a === "string") return `the ledger of the workflow's last results commit cannot be read: ${a}`;
  const b = parseLedger(current);
  if (typeof b === "string") return `this checkout's ledger cannot be read: ${b}`;
  const now = new Map(b.runs.map((r) => [runKey(r), r]));
  const before = new Set(a.runs.map(runKey));
  const lost = a.runs.filter((r) => !now.has(runKey(r)));
  const changed = a.runs.filter((r) => now.has(runKey(r)) && canonical(r) !== canonical(now.get(runKey(r))) && !settledByHand(r, now.get(runKey(r))!));
  const added = b.runs.filter((r) => !before.has(runKey(r)) && (r.status === "running" || !hasNote(r)));
  const parts: string[] = [];
  const names = (rs: Run[]) => rs.slice(0, 3).map(runName).join("; ") + (rs.length > 3 ? `; and ${rs.length - 3} more` : "");
  if (lost.length) parts.push(`${plural(lost.length, "run", "runs")} the workflow recorded ${lost.length === 1 ? "is" : "are"} missing (${names(lost)})`);
  if (changed.length) parts.push(`${plural(changed.length, "run", "runs")} the workflow recorded ${changed.length === 1 ? "has" : "have"} been changed (${names(changed)}), other than by settling a running run by hand with a note`);
  if (added.length) parts.push(`${plural(added.length, "run has", "runs have")} been added outside the workflow (${names(added)}), not as a finished run recorded by hand with a note`);
  return parts.length ? `the ledger is not the workflow's own with runs added: ${parts.join("; ")}` : null;
}

/** The reservation a live run makes (the workflow's "Reserve the stage" step): exactly these fields. */
interface Reservation {
  stage: string;
  run: string;
  commit: string;
  at: string;
}

function readReservation(text: string): Reservation | string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return "it is not JSON";
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return "it is not a record";
  const r = v as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(",");
  if (keys !== "at,commit,run,stage" || !["at", "commit", "run", "stage"].every((k) => typeof r[k] === "string")) return `it does not have exactly the fields the workflow writes (${keys})`;
  return r as unknown as Reservation;
}

/**
 * Why the reservation in place is not this live run's own (null when it is). The workflow's live step runs only after
 * its "Reserve the stage" step committed docs/phase-5/results/live-lock.json on top of the commit the run checked out
 * and pushed it to the branch; the live step then finds that reservation here and on the branch tip. It is this run's
 * only when: the same file is here and on the tip; it names this stage and this workflow run (GITHUB_RUN_ID); this
 * checkout is the branch tip (nothing has been pushed since); the reservation commit is the tip, adds the reservation
 * (its parent holds none: a commit that overwrote another run's reservation is refused) and changes nothing else, and its
 * parent is the commit the reservation names. Anything else (another run's or another stage's
 * reservation, a moved branch, no reservation at all) refuses the run.
 */
export function ownReservationProblem(o: { stage: string; run: string; local: string | null; tip: string | null; tipCommit: string; git: Git }): string | null {
  if (o.tip === null) return "the branch tip holds no reservation, and a live run sends nothing until its own reservation of the stage is on the branch";
  if (o.local === null || o.local !== o.tip) return "this checkout's reservation is not the one on the branch tip";
  const r = readReservation(o.tip);
  if (typeof r === "string") return `the reservation cannot be read: ${r}`;
  if (!/^\d+$/.test(o.run)) return "this run has no workflow run id (GITHUB_RUN_ID), so no reservation can be its own";
  if (r.stage !== o.stage) return `it reserves stage ${r.stage}, not stage ${o.stage}`;
  if (r.run !== o.run) return `it was made by workflow run ${r.run}, not by this run (${o.run})`;
  const head = o.git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).stdout.trim();
  if (head !== o.tipCommit) return `this checkout (${head.slice(0, 8) || "unknown"}) is not the branch tip (${o.tipCommit.slice(0, 8)}): the branch has moved since the reservation`;
  const parent = o.git(["rev-parse", "--verify", "--quiet", "HEAD~1^{commit}"]);
  if (parent.status !== 0 || parent.stdout.trim() !== r.commit) return `it names commit ${r.commit.slice(0, 8) || "none"}, not the commit the reservation was made on (${parent.stdout.trim().slice(0, 8) || "unknown"})`;
  // --name-status: the reservation commit must add the reservation ("A"), not overwrite one already on its parent
  // (another run's, which a modification "M" would replace without this check noticing).
  const changed = o.git(["diff", "--name-status", "--no-renames", "HEAD~1", "HEAD"]);
  const lines = changed.stdout.trim().split("\n").filter((l) => l !== "");
  if (changed.status !== 0 || lines.length !== 1 || lines[0]!.split("\t")[1] !== LOCK_PATH) return `the reservation commit changes more than the reservation (${lines.slice(0, 3).join(", ").replace(/\t/g, " ") || "could not be read"})`;
  if (lines[0]!.split("\t")[0] !== "A") return `the reservation commit does not add the reservation but changes one already on its parent (${lines[0]!.split("\t")[0]}): an earlier reservation was overwritten`;
  return null;
}

/** Runs git with the given arguments. Injected in tests; the real one never passes an API key to git. */
export type Git = (args: string[]) => { status: number | null; stdout: string; stderr: string };

export const realGit: Git = (args) => {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  delete env.AI_EVAL_ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_API_KEY;
  const r = spawnSync("git", args, { encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? (r.error ? String(r.error) : "") };
};

/** A branch name this check accepts: no option-like or relative names, nothing git would read as a range. */
export function validBranchName(branch: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) && !branch.includes("..") && !branch.includes("//") && !branch.endsWith("/") && !branch.endsWith(".lock");
}

const firstLine = (s: string) => s.trim().split("\n")[0]?.slice(0, 200) ?? "";

/**
 * The ledger on the branch tip: its text (null when the tip has no ledger) and the tip's commit. With `fetch`, the
 * branch is fetched first into its remote-tracking ref (refs/remotes/origin/<branch>); nothing else is changed.
 */
export function branchLedger(o: { branch: string; fetch: boolean; git?: Git; file?: string }): { text: string | null; commit: string } | { error: string } {
  const git = o.git ?? realGit;
  if (!validBranchName(o.branch)) return { error: `"${o.branch}" is not a branch name this check accepts` };
  const ref = `refs/remotes/origin/${o.branch}`;
  if (o.fetch) {
    const f = git(["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${o.branch}:${ref}`]);
    if (f.status !== 0) return { error: `could not fetch ${o.branch} from origin (${firstLine(f.stderr) || `exit ${String(f.status)}`})` };
  }
  const c = git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  const commit = c.stdout.trim();
  if (c.status !== 0 || !/^[0-9a-f]{40}$/.test(commit)) return { error: `there is no copy of ${o.branch} here (${ref}); fetch it first` };
  const file = o.file ?? LEDGER_PATH;
  const listed = git(["ls-tree", "--name-only", commit, "--", file]);
  if (listed.status !== 0) return { error: `could not list ${file} on ${o.branch} (${firstLine(listed.stderr)})` };
  if (listed.stdout.trim() === "") return { text: null, commit };
  const blob = git(["cat-file", "blob", `${commit}:${file}`]);
  if (blob.status !== 0) return { error: `could not read ${file} on ${o.branch} (${firstLine(blob.stderr)})` };
  return { text: blob.stdout, commit };
}

export interface LedgerCheck {
  ok: boolean;
  /** 0: the same; 1: they differ; 2: the check could not be made. */
  code: 0 | 1 | 2;
  message: string;
}

/**
 * This checkout's ledger against the branch tip's. Anything but "the same" refuses the stage.
 *
 * `reservation`: the check the live step makes (phase5-stage.ts --live), after the workflow reserved the stage: the
 * reservation in place must be this run's own (ownReservationProblem), and no other. Without it (the workflow's check
 * before it reserves), any reservation here or on the tip refuses the stage.
 */
export function checkBranchLedger(o: { branch?: string; fetch?: boolean; git?: Git; localFile?: string; localLock?: string; reservation?: { stage: string; run: string } } = {}): LedgerCheck {
  const branch = o.branch ?? LEDGER_BRANCH;
  const git = o.git ?? realGit;
  const remote = branchLedger({ branch, fetch: o.fetch ?? true, git });
  if ("error" in remote) return { ok: false, code: 2, message: `The ledger could not be checked against ${branch}: ${remote.error}.` };
  const localFile = o.localFile ?? LEDGER_PATH;
  const local = existsSync(localFile) ? readFileSync(localFile, "utf8") : null;
  const cmp = compareLedgers(local, remote.text);
  const tip = remote.commit.slice(0, 8);
  if (!cmp.same) return { ok: false, code: 1, message: `This checkout's ledger is not the one on ${branch} (${tip}): ${cmp.problem}. Start the stage again from the branch tip.` };
  // An earlier run's reservation, here or on the tip: its spending never reached the ledger.
  const tipLock = branchLedger({ branch, fetch: false, git, file: LOCK_PATH });
  if ("error" in tipLock) return { ok: false, code: 2, message: `The stage reservation could not be checked on ${branch}: ${tipLock.error}.` };
  const localLockFile = o.localLock ?? LOCK_PATH;
  const localLock = existsSync(localLockFile) ? readFileSync(localLockFile, "utf8") : null;
  if (o.reservation) {
    const own = ownReservationProblem({ ...o.reservation, local: localLock, tip: tipLock.text, tipCommit: remote.commit, git });
    if (own) return { ok: false, code: 1, message: `This run's own reservation of stage ${o.reservation.stage} (${LOCK_PATH}) is not the one in place on ${branch} (${tip}): ${own}.` };
  } else if (localLock !== null || tipLock.text !== null) {
    return { ok: false, code: 1, message: `An earlier run reserved a stage (${LOCK_PATH}) and its results never reached ${branch} (${tip}), so what it spent is not in the ledger. Record its spending from the provider's usage page and remove the reservation by hand first.` };
  }
  const floor = ledgerFloorProblem(JSON.parse(local!) as Ledger);
  if (floor) return { ok: false, code: 1, message: floor };
  // The workflow's last results commit: every run it recorded must still be here, unchanged.
  const last = git(["log", "-1", "--format=%H", `--author=${BOT_EMAIL}`, "--fixed-strings", remote.commit, "--", LEDGER_PATH]);
  if (last.status !== 0) return { ok: false, code: 2, message: `The workflow's last results commit could not be found on ${branch}: ${firstLine(last.stderr) || `exit ${String(last.status)}`}.` };
  const lastCommit = last.stdout.trim();
  if (lastCommit !== "") {
    if (!/^[0-9a-f]{40}$/.test(lastCommit)) return { ok: false, code: 2, message: `The workflow's last results commit on ${branch} could not be read ("${lastCommit.slice(0, 60)}").` };
    const blob = git(["cat-file", "blob", `${lastCommit}:${LEDGER_PATH}`]);
    const problem = blob.status !== 0 ? `the ledger of the workflow's last results commit (${lastCommit.slice(0, 8)}) cannot be read` : appendOnlyProblem(blob.stdout, local!);
    if (problem) return { ok: false, code: 1, message: `This checkout's ledger cannot be trusted: ${problem}.` };
  }
  return { ok: true, code: 0, message: `Ledger check: this checkout's ledger is the one on ${branch} (${tip}): ${cmp.detail}; ${o.reservation ? `the only reservation is this run's own (stage ${o.reservation.stage}, run ${o.reservation.run})` : "no stage is reserved"}; it holds what it held on 7 December${lastCommit ? ` and every run of the workflow's last results commit (${lastCommit.slice(0, 8)})` : ""}.` };
}

function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const res = checkBranchLedger({ branch: value("--branch") ?? LEDGER_BRANCH, fetch: !args.includes("--no-fetch") });
  if (res.ok) console.log(res.message);
  else console.error(`BLOCKED: ${res.message} Nothing was sent.`);
  process.exit(res.code);
}

if (process.argv[1]?.endsWith("phase5-ledger-check.ts")) main();
