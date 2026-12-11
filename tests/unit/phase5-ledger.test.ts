/**
 * Stage V, the re-check of 9 December 2026, in the ledger (scripts/eval/phase5-ledger.ts): its $4 is paid out of Stage
 * E's $23 (SUB_ALLOCATIONS), so a run of V or E is refused if it could take V past its $4, E and V together past E's
 * $23, or the five stages past the $41 or the founder's credit less Stage B's unsettled run; running rows count at
 * their whole cap. Every ledger here is built in memory or in a scratch folder: the repository's ledger is only read.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUTHORIZATION_7_DECEMBER,
  authorizationCommitted,
  capProblem,
  coveredStages,
  openLiveRun,
  plannedRunsCheck,
  readLedger,
  STAGE_CAPS_USD,
  StageCapError,
  stageArg,
  stageCommitted,
  SUB_ALLOCATIONS,
  unsettledOutside,
  type Ledger,
  type LedgerRun,
} from "../../scripts/eval/phase5-ledger";

let rowCount = 0;
const row = (stage: LedgerRun["stage"], usd: number, capUsd: number, status: LedgerRun["status"] = "done"): LedgerRun => ({ at: new Date(Date.UTC(2026, 11, 9, 0, 0, rowCount++)).toISOString(), stage, script: "t", label: "t", set: "s", questions: 0, usd, capUsd, status, ...(status === "stopped" ? { stoppedBy: "x" } : {}) });

/** The ledger as it stood on 9 December 2026: P, E and R spent; Stage B's cache check still running at its $0.50 cap. */
const ninthDecember: Ledger = { runs: [row("B", 0, 0.5, "running"), row("P", 0.8902, 3), row("E", 8.8476, 23), row("R", 0.1657, 2)] };

describe("Stage N in the ledger: the passage planner evaluation, $1.40 out of Stage E's allocation", () => {
  /** The ledger after Stage V: E $8.8480 and V $1.6148 committed of E's $23 ($12.5372 unspent). */
  const afterV: Ledger = { runs: [...ninthDecember.runs.filter((r) => r.stage !== "E"), row("E", 8.848, 23), row("V", 1.6148, 4)] };

  it("has its own $1.40 cap, is paid out of E with the founder's words, and is not a new allocation", () => {
    expect(STAGE_CAPS_USD.N).toBe(1.4);
    expect(SUB_ALLOCATIONS.N).toEqual({ of: "E", approvedOn: "2026-12-09", quote: "I approve both Part A and Part B of the passage planner evaluation, with a combined strict maximum expenditure of $1.40." });
    expect(SUB_ALLOCATIONS.N!.quote).toContain("$1.40");
    expect(AUTHORIZATION_7_DECEMBER.totalUsd).toBe(41);
    expect(AUTHORIZATION_7_DECEMBER.stages.reduce((a, st) => a + STAGE_CAPS_USD[st], 0)).toBe(41);
    expect(stageArg(["--stage", "N"])).toBe("N");
  });

  it("opens N's runs up to its $1.40 in all, and not a cent more, counting a running run at its whole cap", () => {
    expect(capProblem(afterV, "N", 1.4)).toBeNull();
    expect(capProblem(afterV, "N", 1.41)).toMatch(/^Stage N has \$0\.0000 committed of its \$1\.4 cap/);
    const part: Ledger = { runs: [...afterV.runs, row("N", 0.2, 0.23), row("N", 0.1, 0.55, "running")] };
    expect(stageCommitted(part, "N")).toBeCloseTo(0.75, 9);
    expect(capProblem(part, "N", 0.65)).toBeNull();
    expect(capProblem(part, "N", 0.66)).toMatch(/Stage N has \$0\.7500 committed of its \$1\.4 cap/);
  });

  it("keeps Stages E, V and N together within Stage E's $23", () => {
    const tight: Ledger = { runs: [...afterV.runs.filter((r) => r.stage !== "E"), row("E", 20.5, 23)] };
    // E $20.50 and V $1.6148: $0.8852 is left of E's $23, less than N's own $1.40.
    expect(capProblem(tight, "N", 0.8852)).toBeNull();
    expect(capProblem(tight, "N", 0.89)).toMatch(/^Stage E's \$23 is shared with Stage V and N \(paid out of it\): together they have \$22\.1148 committed/);
    // What N commits is no longer there for V or E.
    const nRunning: Ledger = { runs: [...afterV.runs, row("N", 0, 1.4, "running")] };
    expect(capProblem(nRunning, "E", 23 - 8.848 - 1.6148 - 1.4)).toBeNull();
    expect(capProblem(nRunning, "E", 23 - 8.848 - 1.6148 - 1.4 + 0.01)).toMatch(/shared with Stage V and N/);
  });

  it("counts N's runs in the $41 with the other stages", () => {
    expect(authorizationCommitted({ runs: [...afterV.runs, row("N", 0.3, 1.4, "running")] })).toBeCloseTo(authorizationCommitted(afterV) + 1.4, 9);
  });
});

describe("Stage V in the ledger: $4 out of Stage E's allocation", () => {
  it("has its own $4 cap, is paid out of E, and belongs to the authorization of 7 December without being a fifth allocation", () => {
    expect(STAGE_CAPS_USD.V).toBe(4);
    expect(SUB_ALLOCATIONS).toEqual({
      V: { of: "E", approvedOn: "2026-12-09", quote: "1. Re-check the failed development items against the fixes using a maximum of $4 from Stage E's unspent allocation." },
      N: { of: "E", approvedOn: "2026-12-09", quote: "I approve both Part A and Part B of the passage planner evaluation, with a combined strict maximum expenditure of $1.40." },
    });
    expect(coveredStages()).toEqual(["P", "E", "D", "R", "V", "N", "Q"]);
    expect([...AUTHORIZATION_7_DECEMBER.stages]).toEqual(["P", "E", "D", "R"]);
    expect(AUTHORIZATION_7_DECEMBER.stages.reduce((a, st) => a + STAGE_CAPS_USD[st], 0)).toBe(41);
    expect(stageArg(["--stage", "V"])).toBe("V");
  });

  it("counts V's runs in the $41 and never as Stage B's unsettled spending", () => {
    const ledger: Ledger = { runs: [...ninthDecember.runs, row("V", 1, 1.5, "running")] };
    expect(authorizationCommitted(ninthDecember)).toBeCloseTo(9.9035, 9);
    expect(authorizationCommitted(ledger)).toBeCloseTo(9.9035 + 1.5, 9);
    expect(unsettledOutside(ledger)).toBeCloseTo(0.5, 9);
  });

  it("opens V's runs up to its $4, and not a cent more, counting a running run at its whole cap", () => {
    expect(capProblem(ninthDecember, "V", 4)).toBeNull();
    expect(capProblem(ninthDecember, "V", 4.01)).toMatch(/^Stage V has \$0\.0000 committed of its \$4 cap; this run's cap of \$4\.01 could pass it\.$/);
    const running: Ledger = { runs: [...ninthDecember.runs, row("V", 0.1, 3.5, "running")] };
    expect(stageCommitted(running, "V")).toBe(3.5);
    expect(capProblem(running, "V", 0.5)).toBeNull();
    expect(capProblem(running, "V", 0.51)).toMatch(/Stage V has \$3\.5000 committed of its \$4 cap/);
  });

  it("keeps Stages E and V together within Stage E's $23: what one commits is not there for the other", () => {
    // E has committed $20: V's own cap would allow $4, but only $3 is left of E's $23.
    const eLarge: Ledger = { runs: [...ninthDecember.runs.filter((r) => r.stage !== "E"), row("E", 20, 23)] };
    expect(capProblem(eLarge, "V", 3)).toBeNull();
    expect(capProblem(eLarge, "V", 3.01)).toMatch(/^Stage E's \$23 is shared with Stage V and N \(paid out of it\): together they have \$20\.0000 committed, and this run's cap of \$3\.01 could pass it\.$/);
    // V has committed its $4 (one run still running): E can now commit only what is left of $23 after both.
    const vFull: Ledger = { runs: [...ninthDecember.runs, row("V", 1, 4, "running")] };
    expect(capProblem(vFull, "E", 23 - 8.8476 - 4)).toBeNull();
    expect(capProblem(vFull, "E", 23 - 8.8476 - 4 + 0.01)).toMatch(/Stage E's \$23 is shared with Stage V and N/);
    // Stage E's own cap is still its approved $23 when V has committed nothing.
    expect(capProblem({ runs: [] }, "E", 23)).toBeNull();
    expect(capProblem({ runs: [] }, "E", 23.01)).toMatch(/committed of its \$23 cap/);
  });

  it("keeps the five stages within the $41 and within the credit less Stage B's unsettled $0.50, counting running rows at their cap", () => {
    // $36.40 committed by P, E, D and R (D's run still running at its $13 cap); V's $4 reaches $40.40, within the $41
    // and within the credit ($41.20) less Stage B's unsettled $0.50 ($40.70); E's $19 and V's $4 make E's $23 exactly.
    const near: Ledger = { runs: [row("B", 0, 0.5, "running"), row("P", 2.4, 3), row("E", 19, 23), row("D", 1, 13, "running"), row("R", 2, 2)] };
    expect(authorizationCommitted(near)).toBeCloseTo(36.4, 9);
    expect(capProblem(near, "V", 4)).toBeNull();
    // With Stage B's run settled at what it recorded, nothing of the credit is held back for it; while it runs, $0.50 is.
    expect(unsettledOutside(near)).toBeCloseTo(0.5, 9);
    const near2: Ledger = { runs: [row("B", 0, 0.5, "running"), row("P", 3, 3), row("E", 15, 23), row("D", 1, 13, "running"), row("R", 2, 2), row("V", 2, 2)] };
    // $35 committed; V may open up to $2 of its own cap ($2 left) and $6 of the $41, but the credit leaves $5.70.
    expect(capProblem(near2, "V", 2)).toBeNull();
    expect(capProblem(near2, "V", 2.01)).toMatch(/Stage V has \$2\.0000 committed of its \$4 cap/);
    const tight = { totalUsd: 36, stages: AUTHORIZATION_7_DECEMBER.stages, creditUsd: 41.2 };
    expect(capProblem(near2, "V", 1.01, tight)).toMatch(/^Stages P, E, D, R, V, N, Q have \$35\.0000 committed of the \$36 the founder authorized on 7 December/);
    expect(capProblem(near2, "V", 1, tight)).toBeNull();
    const credit = { totalUsd: 41, stages: AUTHORIZATION_7_DECEMBER.stages, creditUsd: 36.5 };
    expect(capProblem(near2, "V", 1.01, credit)).toMatch(/credit of 7 December \(\$36\.5\) less \$0\.5000/);
    expect(capProblem(near2, "V", 1, credit)).toBeNull();
  });

  it("refuses V, as any stage, in a ledger that has no sub-allocation for it", () => {
    expect(capProblem(ninthDecember, "N", 1, AUTHORIZATION_7_DECEMBER, {})).toMatch(/Stage N is closed/);
    expect(capProblem(ninthDecember, "V", 1, AUTHORIZATION_7_DECEMBER, {})).toMatch(/Stage V is closed/);
    expect(capProblem(ninthDecember, "B", 0.01)).toMatch(/Stage B is closed/);
  });

  it("opens and settles a run of V in a scratch ledger, and refuses one that could pass its cap before writing anything", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "phase5-ledger-v-"));
    try {
      const file = path.join(dir, "spend.json");
      writeFileSync(file, JSON.stringify(ninthDecember));
      expect(() => openLiveRun({ stage: "V", script: "t", label: "v", set: "s", capUsd: 4.01, file })).toThrow(StageCapError);
      expect(readLedger(file).runs).toHaveLength(4);
      const run = openLiveRun({ stage: "V", script: "t", label: "v", set: "s", capUsd: 0.81, file });
      expect(stageCommitted(readLedger(file), "V")).toBe(0.81);
      run.finish(0.4, null, 6);
      expect(stageCommitted(readLedger(file), "V")).toBe(0.4);
      expect(() => openLiveRun({ stage: "V", script: "t", label: "v2", set: "s", capUsd: 3.61, file })).toThrow(/Stage V has \$0\.4000 committed of its \$4 cap/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("planned runs against what is left (the founder's condition of 9 December 2026)", () => {
  it("passes planned runs through capProblem in order, each earlier one counted at its whole cap", () => {
    const planned = [
      { stage: "V" as const, id: "a", capUsd: 2 },
      { stage: "V" as const, id: "b", capUsd: 2 },
      { stage: "D" as const, id: "c", capUsd: 13 },
    ];
    const ok = plannedRunsCheck(ninthDecember, planned);
    expect(ok.refused).toBeNull();
    expect(ok.plannedUsd).toBe(17);
    expect(ok.remainingTotalUsd).toBeCloseTo(31.0965, 9);
    expect(ok.remainingCreditUsd).toBeCloseTo(30.7965, 9);
    // A third V run of a cent passes V's $4 once the first two are counted at their caps.
    const over = plannedRunsCheck(ninthDecember, [...planned.slice(0, 2), { stage: "V", id: "d", capUsd: 0.01 }]);
    expect(over.refused).toMatch(/^Stage V, step d \(cap \$0\.01\): Stage V has \$4\.0000 committed of its \$4 cap/);
    expect(over.lines.at(-1)).toMatch(/^REFUSED: /);
    // Nothing is written: the ledger passed in is unchanged.
    expect(ninthDecember.runs).toHaveLength(4);
  });
});
