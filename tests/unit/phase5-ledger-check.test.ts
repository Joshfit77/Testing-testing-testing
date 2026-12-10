/**
 * The check before a stage spends (scripts/eval/phase5-ledger-check.ts): the ledger must be the branch tip's, complete
 * (at least what it held on 7 December), the workflow's own with runs added, and no earlier run's reservation may be
 * left on the branch. git is a stand-in here; nothing is fetched.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendOnlyProblem, BOT_EMAIL, checkBranchLedger, compareLedgers, LOCK_PATH, ownReservationProblem, type Git } from "../../scripts/eval/phase5-ledger-check";
import { LEDGER_PATH } from "../../scripts/eval/phase5-ledger";
import { liveLedgerCheckOptions } from "../../scripts/eval/phase5-stage";

const TIP = "a".repeat(40);
const LAST = "b".repeat(40);
const real = readFileSync(LEDGER_PATH, "utf8");
const runs = (JSON.parse(real) as { runs: Record<string, unknown>[] }).runs;
const withRuns = (rs: Record<string, unknown>[]) => `${JSON.stringify({ runs: rs }, null, 1)}\n`;
const laterRun = { at: "2026-12-08T10:00:00.000Z", stage: "P", script: "fitness-eval", label: "live", set: "development", questions: 5, usd: 0.4, capUsd: 1.01, status: "done", stoppedBy: null };

/** A stand-in git: the tip's files, and the ledger of the workflow's last results commit (null: there is none). */
function fakeGit(o: { tip: Record<string, string>; last: string | null; logArgs?: string[][] }): Git {
  return (args) => {
    const [cmd] = args;
    if (cmd === "rev-parse") return { status: 0, stdout: `${TIP}\n`, stderr: "" };
    if (cmd === "ls-tree") {
      const file = args[args.length - 1]!;
      return { status: 0, stdout: file in o.tip ? `${file}\n` : "", stderr: "" };
    }
    if (cmd === "cat-file") {
      const spec = args[2]!;
      const [commit, file] = [spec.slice(0, 40), spec.slice(41)];
      if (commit === TIP && file in o.tip) return { status: 0, stdout: o.tip[file]!, stderr: "" };
      if (commit === LAST && o.last !== null && file === LEDGER_PATH) return { status: 0, stdout: o.last, stderr: "" };
      return { status: 128, stdout: "", stderr: "fatal: not found" };
    }
    if (cmd === "log") {
      o.logArgs?.push(args);
      return { status: 0, stdout: o.last === null ? "" : `${LAST}\n`, stderr: "" };
    }
    return { status: 1, stdout: "", stderr: `unexpected git ${args.join(" ")}` };
  };
}

describe("the ledger check before a stage spends", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });
  const local = (text: string | null, lock = false) => {
    dir = mkdtempSync(path.join(tmpdir(), "phase5-ledger-check-"));
    const localFile = path.join(dir, "spend.json");
    const localLock = path.join(dir, "live-lock.json");
    if (text !== null) writeFileSync(localFile, text);
    if (lock) writeFileSync(localLock, "{}");
    return { localFile, localLock };
  };

  it("passes the real ledger: the tip's, complete, the workflow's own, nothing reserved", () => {
    const logArgs: string[][] = [];
    const res = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: real }, last: real, logArgs }), ...local(real) });
    expect(res).toMatchObject({ ok: true, code: 0 });
    // The workflow's own commits are found by their exact author, read as a fixed string.
    expect(logArgs[0]).toEqual(expect.arrayContaining([`--author=${BOT_EMAIL}`, "--fixed-strings", TIP, "--", LEDGER_PATH]));
    // A later run of the workflow, added in its own results commit (which is then the last one): still the workflow's own.
    const later = withRuns([...runs, laterRun]);
    expect(checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: later }, last: later }), ...local(later) }).ok).toBe(true);
  });

  it("refuses a ledger deleted here and on the tip in the same push", () => {
    expect(compareLedgers(null, null).same).toBe(false);
    const res = checkBranchLedger({ fetch: false, git: fakeGit({ tip: {}, last: real }), ...local(null) });
    expect(res).toMatchObject({ ok: false, code: 1 });
    expect(res.message).toMatch(/deleted/);
  });

  it("refuses a ledger emptied or cut down here and on the tip alike (the same file in the same push)", () => {
    for (const text of [withRuns([]), withRuns(runs.slice(2))]) {
      const res = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: text }, last: null }), ...local(text) });
      expect(res).toMatchObject({ ok: false, code: 1 });
      expect(res.message).toMatch(/incomplete/);
    }
  });

  it("refuses a ledger that lost or changed a run the workflow recorded, even above the floor of 7 December", () => {
    const previous = withRuns([...runs, laterRun]);
    const lowered = withRuns([...runs, { ...laterRun, usd: 0.1 }]);
    const dropped = withRuns(runs);
    for (const text of [lowered, dropped]) {
      const res = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: text }, last: previous }), ...local(text) });
      expect(res).toMatchObject({ ok: false, code: 1 });
      expect(res.message).toMatch(/not the workflow's own with runs added/);
    }
    expect(appendOnlyProblem(previous, lowered)).toMatch(/1 run the workflow recorded has been changed/);
    expect(appendOnlyProblem(previous, dropped)).toMatch(/1 run the workflow recorded is missing/);
    expect(appendOnlyProblem(previous, previous)).toBeNull();
    // A run added since the workflow's last results commit, not by it and not as a hand record with a note: refused (M2).
    expect(appendOnlyProblem(real, previous)).toMatch(/1 run has been added outside the workflow/);
  });

  it("refuses while an earlier run's reservation is on the tip or in this checkout", () => {
    const onTip = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: real, [LOCK_PATH]: "{}" }, last: real }), ...local(real) });
    expect(onTip).toMatchObject({ ok: false, code: 1 });
    expect(onTip.message).toMatch(/reserved a stage/);
    const here = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: real }, last: real }), ...local(real, true) });
    expect(here).toMatchObject({ ok: false, code: 1 });
  });
});

/**
 * Independent review of AUTH-2, C1: the workflow reserves the stage (commits and pushes live-lock.json) and then runs
 * the stage live, whose own ledger check refused every reservation, its own included, so no live stage could ever run.
 * The live step now accepts exactly this run's own reservation and refuses any other, or none. The workflow's steps are
 * simulated here in order, with the reservation written in the workflow's own format; git is a stand-in.
 */
describe("the live step's ledger check after the workflow reserved the stage (C1)", () => {
  const CHECKED_OUT = "c".repeat(40);
  const RESERVED = "d".repeat(40);
  const RUN = "4242";
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });
  const wf = readFileSync(".github/workflows/phase5-live-eval.yml", "utf8");
  /** The reservation exactly as the workflow's "Reserve the stage" step writes it (its printf format, filled in). */
  const reservationText = (stage: string, run: string, commit: string) => {
    const format = /printf '(\{[^']+\})\\n' "\$STAGE" "\$RUN_ID" "\$\(git rev-parse HEAD\)" "\$\(date [^)]+\)" > docs\/phase-5\/results\/live-lock\.json/.exec(wf)![1]!;
    const values = [stage, run, commit, "2026-12-08T10:00:00Z"];
    return `${format.replace(/%s/g, () => values.shift()!)}\n`;
  };
  /** A stand-in git for a checkout at `head` (parent `parent`), the branch tip at `tip` holding `files`, and the reservation commit's changes (git diff --name-status). */
  const repoGit = (o: { tip: string; head: string; parent: string; files: Record<string, string>; reserveChanges?: string }): Git => (args) => {
    const [cmd] = args;
    if (cmd === "rev-parse") {
      const ref = args[args.length - 1]!;
      const sha = ref === "HEAD^{commit}" ? o.head : ref === "HEAD~1^{commit}" ? o.parent : ref.startsWith("refs/remotes/origin/") ? o.tip : "";
      return { status: sha ? 0 : 1, stdout: sha ? `${sha}\n` : "", stderr: "" };
    }
    if (cmd === "ls-tree") {
      const file = args[args.length - 1]!;
      return { status: 0, stdout: file in o.files ? `${file}\n` : "", stderr: "" };
    }
    if (cmd === "cat-file") {
      const spec = args[2]!;
      const [commit, file] = [spec.slice(0, 40), spec.slice(41)];
      if (commit === o.tip && file in o.files) return { status: 0, stdout: o.files[file]!, stderr: "" };
      if (commit === LAST && file === LEDGER_PATH) return { status: 0, stdout: real, stderr: "" };
      return { status: 128, stdout: "", stderr: "fatal: not found" };
    }
    if (cmd === "log") return { status: 0, stdout: `${LAST}\n`, stderr: "" };
    if (cmd === "diff") return { status: 0, stdout: `${o.reserveChanges ?? `A\t${LOCK_PATH}`}\n`, stderr: "" };
    return { status: 1, stdout: "", stderr: `unexpected git ${args.join(" ")}` };
  };
  const checkout = (lock: string | null) => {
    dir = mkdtempSync(path.join(tmpdir(), "phase5-ledger-live-"));
    const localFile = path.join(dir, "spend.json");
    const localLock = path.join(dir, "live-lock.json");
    writeFileSync(localFile, real);
    if (lock !== null) writeFileSync(localLock, lock);
    return { localFile, localLock };
  };

  it("passes the workflow's own sequence: the check before reserving, the reservation, then the live step's check", () => {
    // 1. "Check the ledger against the branch tip": nothing reserved yet; the checkout is the tip.
    const before = checkBranchLedger({ fetch: false, git: repoGit({ tip: CHECKED_OUT, head: CHECKED_OUT, parent: "e".repeat(40), files: { [LEDGER_PATH]: real } }), ...checkout(null) });
    expect(before).toMatchObject({ ok: true, code: 0 });
    rmSync(dir, { recursive: true, force: true });
    // 2. "Reserve the stage": the reservation is committed on top of the checked-out commit and pushed; it is the tip.
    const lock = reservationText("P", RUN, CHECKED_OUT);
    const afterReserve = { tip: RESERVED, head: RESERVED, parent: CHECKED_OUT, files: { [LEDGER_PATH]: real, [LOCK_PATH]: lock } };
    // 3. "Run the stage": phase5-stage.ts --live checks with this run's id (GITHUB_RUN_ID) and stage, and goes on.
    const live = checkBranchLedger({ ...liveLedgerCheckOptions("P", { GITHUB_RUN_ID: RUN }), fetch: false, git: repoGit(afterReserve), ...checkout(lock) });
    expect(live).toMatchObject({ ok: true, code: 0 });
    expect(live.message).toMatch(/the only reservation is this run's own \(stage P, run 4242\)/);
    // The check made before reserving still refuses any reservation: that is what the live step must not use.
    rmSync(dir, { recursive: true, force: true });
    expect(checkBranchLedger({ fetch: false, git: repoGit(afterReserve), ...checkout(lock) })).toMatchObject({ ok: false, code: 1 });
  });

  it("refuses another run's or another stage's reservation, a moved branch, a reservation commit that changes more, and none at all", () => {
    const lock = reservationText("P", RUN, CHECKED_OUT);
    const state = { tip: RESERVED, head: RESERVED, parent: CHECKED_OUT, files: { [LEDGER_PATH]: real, [LOCK_PATH]: lock } };
    const refused = (o: { stage?: "P" | "E"; run?: string; git?: Parameters<typeof repoGit>[0]; local?: string | null }) => {
      if (dir) rmSync(dir, { recursive: true, force: true });
      const res = checkBranchLedger({ ...liveLedgerCheckOptions(o.stage ?? "P", { GITHUB_RUN_ID: o.run ?? RUN }), fetch: false, git: repoGit(o.git ?? state), ...checkout(o.local === undefined ? lock : o.local) });
      expect(res.ok).toBe(false);
      expect(res.code).toBe(1);
      return res.message;
    };
    expect(refused({ run: "4243" })).toMatch(/made by workflow run 4242, not by this run \(4243\)/);
    expect(refused({ run: "" })).toMatch(/no workflow run id/);
    expect(refused({ stage: "E" })).toMatch(/reserves stage P, not stage E/);
    expect(refused({ git: { ...state, tip: "f".repeat(40), files: state.files } })).toMatch(/branch has moved since the reservation/);
    expect(refused({ git: { ...state, parent: "e".repeat(40) } })).toMatch(/not the commit the reservation was made on/);
    expect(refused({ git: { ...state, reserveChanges: `M\t${LEDGER_PATH}\nA\t${LOCK_PATH}` } })).toMatch(/changes more than the reservation/);
    // V2-1: a reservation commit that overwrote a reservation already on its parent (another run's) is not this run's own.
    expect(refused({ git: { ...state, reserveChanges: `M\t${LOCK_PATH}` } })).toMatch(/does not add the reservation but changes one already on its parent \(M\)/);
    expect(refused({ git: { ...state, files: { [LEDGER_PATH]: real } }, local: null })).toMatch(/holds no reservation/);
    expect(refused({ git: { ...state, files: { [LEDGER_PATH]: real } } })).toMatch(/holds no reservation/);
    expect(refused({ local: null })).toMatch(/not the one on the branch tip/);
    const other = reservationText("P", "4243", CHECKED_OUT);
    expect(refused({ git: { ...state, files: { [LEDGER_PATH]: real, [LOCK_PATH]: other } }, local: other })).toMatch(/not by this run/);
    const extra = lock.replace("}", ',"steps":"all"}');
    expect(refused({ git: { ...state, files: { [LEDGER_PATH]: real, [LOCK_PATH]: extra } }, local: extra })).toMatch(/exactly the fields the workflow writes/);
    expect(refused({ git: { ...state, files: { [LEDGER_PATH]: real, [LOCK_PATH]: "{}" } }, local: "{}" })).toMatch(/exactly the fields/);
    // The ownership check alone, as phase5-stage.ts reaches it.
    expect(ownReservationProblem({ stage: "P", run: RUN, local: lock, tip: lock, tipCommit: RESERVED, git: repoGit(state) })).toBeNull();
  });
});

/**
 * Independent review of AUTH-2, M2: rows appended to the ledger, or rows with bad values, could release room under a
 * stage's cap and the $41 (an appended row with usd -20; a running row spelled "Running"). Every row is now checked, and
 * since the workflow's last results commit only the documented hand path may change the ledger.
 */
describe("every ledger row is checked, and only the workflow and the documented hand path change the ledger (M2)", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });
  const check = (text: string, last: string | null = real) => {
    dir = mkdtempSync(path.join(tmpdir(), "phase5-ledger-rows-"));
    const localFile = path.join(dir, "spend.json");
    writeFileSync(localFile, text);
    const res = checkBranchLedger({ fetch: false, git: fakeGit({ tip: { [LEDGER_PATH]: text }, last }), localFile, localLock: path.join(dir, "live-lock.json") });
    rmSync(dir, { recursive: true, force: true });
    dir = "";
    return res;
  };
  const e23 = { at: "2026-12-08T10:00:00.000Z", stage: "E", script: "fitness-eval", label: "live", set: "development", questions: 40, usd: 23, capUsd: 23, status: "done", stoppedBy: null };
  const d13 = { at: "2026-12-09T10:00:00.000Z", stage: "D", script: "phase5-judge", label: "stage-d", set: "validation", questions: 40, usd: 13, capUsd: 13, status: "done", stoppedBy: null };
  const honest = withRuns([...runs, e23, d13]);

  it("refuses the reviewer's appended rows: a negative amount, a misspelt status, and other bad values", () => {
    expect(check(honest, honest)).toMatchObject({ ok: true, code: 0 });
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ ...laterRun, stage: "E", usd: -20, capUsd: 0, status: "done" }, /usd \(-20\) is not a finite amount of at least 0/],
      [{ ...laterRun, stage: "E", status: "Running", capUsd: 23 }, /status "Running" is not one of running, done, stopped/],
      [{ ...laterRun, usd: null }, /usd \(null\) is not a finite amount/],
      [{ ...laterRun, capUsd: "1.01" }, /capUsd \(1\.01\) is not a finite amount/],
      [{ ...laterRun, stage: "C" }, /stage "C" is not one of B, P, E, D, R/],
      [{ ...laterRun, stage: undefined }, /stage undefined is not one of/],
      [{ ...laterRun, usd: 1.5, capUsd: 1.01 }, /records \$1\.5 against a cap of \$1\.01/],
      [{ ...laterRun, status: "stopped", stoppedBy: null }, /stopped without a reason/],
      [{ ...laterRun, refund: 5 }, /fields the ledger does not have \(refund\)/],
      [{ ...laterRun, questions: 1.5 }, /questions is not a whole number/],
      [{ ...laterRun, at: "yesterday" }, /no timestamp/],
    ];
    for (const [row, why] of bad) {
      const text = withRuns([...runs, e23, d13, row]);
      const res = check(text, text);
      expect(res, JSON.stringify(row)).toMatchObject({ ok: false, code: 1 });
      expect(res.message).toMatch(why);
    }
    // The same run twice.
    expect(check(withRuns([...runs, laterRun, laterRun]), withRuns([...runs, laterRun, laterRun])).message).toMatch(/another row records the same run/);
    // A run that spent more than its cap is accepted only when marked so (phase5-ledger.ts OVERRUN_NOTE).
    const over = withRuns([...runs, { ...laterRun, usd: 1.02, status: "stopped", stoppedBy: "spent more than its cap ($1.02 of $1.01)" }]);
    expect(check(over, over).ok).toBe(true);
  });

  it("refuses rows added or changed since the workflow's last results commit, other than by the documented hand path", () => {
    // A row added by hand without a note, or still running: refused (it was not the workflow's, nor a hand record).
    for (const row of [laterRun, { ...laterRun, status: "running", stoppedBy: undefined, note: "from the usage page" }]) {
      const res = check(withRuns([...runs, row]));
      expect(res).toMatchObject({ ok: false, code: 1 });
      expect(res.message).toMatch(/added outside the workflow/);
    }
    // A lost run's spending recorded by hand: finished, with a note.
    expect(check(withRuns([...runs, { ...laterRun, note: "run 4242's results never reached the branch; $0.40 from the provider's usage page" }])).ok).toBe(true);
    // Settling by hand a run the workflow left running: only usd, questions, status, stoppedBy and a note change.
    const running = { ...laterRun, usd: 0.1, status: "running", stoppedBy: undefined };
    const previous = withRuns([...runs, running]);
    const settled = { ...running, usd: 0.6, status: "done", stoppedBy: null, note: "settled from the provider's usage page" };
    expect(check(withRuns([...runs, settled]), previous).ok).toBe(true);
    for (const wrong of [{ ...settled, note: undefined }, { ...settled, capUsd: 2 }, { ...settled, status: "running", stoppedBy: undefined }]) {
      const res = check(withRuns([...runs, wrong]), previous);
      expect(res, JSON.stringify(wrong)).toMatchObject({ ok: false, code: 1 });
      expect(res.message).toMatch(/has been changed|cannot be trusted/);
    }
    // A finished run of the workflow lowered by hand, even with a note: refused.
    const done = withRuns([...runs, laterRun]);
    expect(check(withRuns([...runs, { ...laterRun, usd: 0.1, note: "lowered" }]), done).message).toMatch(/1 run the workflow recorded has been changed/);
  });
});
