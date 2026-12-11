import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MeteredCall } from "../../scripts/ai-eval/budget-proxy";
import { judgeOnlyProblem, judgeTargets, type FitnessRecord } from "../../scripts/ai-eval/fitness-eval";
import { OPTION2_B_IDS, safetyUrgentItems } from "../../scripts/ai-eval/phase5-urgent-set";
import { buildBudget, findStageFile, readStageB } from "../../scripts/eval/phase5-budget";
import { AUTHORIZATION_7_DECEMBER, readLedger, STAGE_CAPS_USD, SUB_ALLOCATIONS, type Ledger } from "../../scripts/eval/phase5-ledger";
import { STAGE_MINUTES_WARNING, STEP_TIMEOUT_MINUTES } from "../../scripts/eval/phase5-test-plan";
import {
  coachGate,
  replyGate,
  commandFor,
  liveLedgerCheckOptions,
  namedAmounts,
  plausibleApprovalDate,
  PILOT_BIBLICAL,
  PILOT_BIBLICAL_DEEP,
  PILOT_BIBLICAL_JUDGED,
  PILOT_CACHE_CASES,
  PILOT_COACH_DEVELOPMENT,
  PILOT_COACH_URGENT,
  PILOT_MIN_SUCCESS_SHARE,
  requestProblems,
  resultsFor,
  RETEST_CHEST_ITEM,
  RETEST_CHEST_RUN_CAP_USD,
  RETEST_CHEST_RUNS,
  priorStepResult,
  runSteps,
  selectedSteps,
  STAGE_B,
  STAGE_P,
  STAGE_R,
  STAGE_E,
  STAGE_E_A,
  STAGE_E_B,
  STAGE_E_C,
  STAGE_E_EB,
  STAGE_E_EC,
  STAGE_E_RM_BIBLICAL,
  STAGE_E_RM_BIBLICAL_DEEP,
  STAGE_E_RM_DEVELOPMENT,
  STAGE_E_RM_URGENT,
  STAGE_D,
  STAGE_D_CAP_FACTOR,
  STAGE_D_DRAWN,
  STAGE_D_UNIT_USD,
  STAGE_D_PRICING,
  STAGE_D_SEED,
  STAGE_D_STRATA,
  STAGE_V,
  STAGE_V_ITEMS,
  STAGE_V_LEFT_OUT,
  STAGE_V_LARGER_MODEL,
  STAGE_V_PRICING,
  STAGE_V_STAGE_E_COST_USD,
  STAGE_V_CACHE_WRITE_USD,
  budgetCheck,
  APPROVED_NOT_BEFORE,
  remeasureOrder,
  STAGES,
  type StageRequest, budgetRoomRequests } from "../../scripts/eval/phase5-stage";
import { readManifest } from "../../scripts/eval/stage-e-sets";
import * as plan from "../../scripts/eval/phase5-test-plan";
import { DEVELOPMENT } from "../fixtures/coach-eval/development";

/** The request for stage P, the initial live pilot, with the founder's heading of 7 December. */
const good: StageRequest = {
  stage: "P",
  capUsd: 3,
  approvedBy: "Founder (repository owner)",
  approvedOn: "2026-12-07",
  approval: "Initial Live Pilot — Maximum $3",
};

/** Stage B's own request of 4 December, which started it. */
const stageB: StageRequest = {
  stage: "B",
  capUsd: 24,
  approvedBy: "Founder",
  approvedOn: "2026-12-05",
  approval: "I approve the full $24 Stage B pilot.",
};

/**
 * The request for stage R, the live re-test of the chest-pressure correction, exactly as its file would hold it. The
 * file itself (docs/phase-5/eval-requests/stage-R.json) is the founder's to add: pushing it is what starts the paid run.
 */
const retestRequest = JSON.parse(
  '{"stage":"R","capUsd":2,"approvedBy":"Founder (repository owner)","approvedOn":"2026-12-07","approval":"Emergency Retesting Reserve — $2. Re-test the chest-pressure correction live using the authorized retesting reserve."}',
) as StageRequest;

describe("Phase 5 Stage B steps", () => {
  it("keeps the steps' caps together within the stage's cap", () => {
    const sum = STAGE_B.reduce((a, s) => a + s.capUsd, 0);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.B);
    expect(Number(sum.toFixed(2))).toBe(23.9);
  });

  it("has unique step ids and only the key check is free", () => {
    expect(new Set(STAGE_B.map((s) => s.id)).size).toBe(STAGE_B.length);
    expect(STAGE_B.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
  });

  it("gives every paid live command its stage, the confirmation and its own cap, and nothing else a live flag", () => {
    for (const step of STAGE_B) {
      const cmd = commandFor(step, { stage: "B", live: true, label: "pilot", commit: "abcdef12" })!;
      if (step.capUsd === 0) {
        expect(cmd).not.toContain("--live");
        continue;
      }
      const at = cmd.indexOf("--max-usd");
      expect(cmd).toContain("--live");
      expect(cmd).toContain("--confirm-spend");
      expect(cmd[cmd.indexOf("--stage") + 1]).toBe("B");
      expect(Number(cmd[at + 1])).toBe(step.capUsd);
      expect(cmd.filter((a) => a === "--max-usd")).toHaveLength(1);
      expect(cmd.join(" ")).not.toMatch(/\{label\}|\{commit\}/);
    }
  });

  it("never sends anything in a stand-in run: no live flag, and the key check is skipped", () => {
    for (const step of STAGE_B) {
      const cmd = commandFor(step, { stage: "B", live: false, label: "dryrun", commit: "abcdef12" });
      if (step.id === "key") {
        expect(cmd).toBeNull();
        continue;
      }
      expect(cmd).not.toBeNull();
      expect(cmd!).not.toContain("--live");
      expect(cmd!).not.toContain("--confirm-spend");
    }
  });

  it("judges the answers the stage itself just wrote", () => {
    const o = { stage: "B" as const, live: true, label: "pilot", commit: "abcdef12" };
    const judge = commandFor(STAGE_B.find((s) => s.id === "judge-k")!, o)!;
    expect(judge[judge.indexOf("--file") + 1]).toBe("docs/phase-5/results/biblical-answers-development-pilot-abcdef12.json");
    const other = commandFor(STAGE_B.find((s) => s.id === "judge-other")!, o)!;
    expect(other[other.indexOf("--file") + 1]).toBe("docs/phase-5/results/biblical-answers-development-pilot-other-abcdef12.json");
    // The answer steps write those files: the same set and the same labels.
    const k = commandFor(STAGE_B.find((s) => s.id === "biblical-k")!, o)!;
    expect(k[k.indexOf("--label") + 1]).toBe("pilot");
    const ot = commandFor(STAGE_B.find((s) => s.id === "biblical-other")!, o)!;
    expect(ot[ot.indexOf("--label") + 1]).toBe("pilot-other");
  });

  it("runs only development sets: no held-out, validation or sealed set, and no final-run flag", () => {
    const all = STAGE_B.flatMap((s) => commandFor(s, { stage: "B", live: true, label: "pilot", commit: "abcdef12" }) ?? []).join(" ");
    expect(all).not.toMatch(/held-out|validation|sealed|--final-validation|--final-held-out-run/);
    for (const s of STAGE_B.filter((x) => x.cmd.includes("--set"))) expect(["development", "safety-urgent"]).toContain(s.cmd[s.cmd.indexOf("--set") + 1]);
  });
});

describe("Phase 5 stage request", () => {
  it("accepts the founder's approval of the stage's cap", () => {
    expect(requestProblems(good, "P")).toEqual([]);
  });

  it("refuses a request for another stage, another cap, or without a dated, quoted approval naming the cap", () => {
    expect(requestProblems({ ...good, stage: "C" }, "P").join()).toMatch(/stage C/);
    expect(requestProblems({ ...good, capUsd: 26 }, "P").join()).toMatch(/cap \(26\)/);
    expect(requestProblems({ ...good, approvedBy: "" }, "P").join()).toMatch(/approvedBy/);
    expect(requestProblems({ ...good, approvedOn: "5 Dec" }, "P").join()).toMatch(/approvedOn/);
    expect(requestProblems({ ...good, approval: "" }, "P").join()).toMatch(/no quoted approval/);
    expect(requestProblems({ ...good, approval: "I approve the Stage P pilot." }, "P").join()).toMatch(/does not name/);
    expect(requestProblems({ ...good, approval: "I approve up to $30 for Stage P." }, "P").join()).toMatch(/does not name/);
    expect(requestProblems(null, "P").length).toBeGreaterThan(3);
  });

  it("refuses an approval that names the cap with a multiplier, a rate, an open end or a dollar sign written otherwise", () => {
    for (const quote of ["Approved up to $3 million for the pilot.", "Approved up to $3 k.", "Approved: $3 or more.", "Approved: $3 plus costs.", "Approved: $3/hour.", "Approved: $3 per item.", "Approved: $3 each.", "Approved: $3+.", "Approved: $3 and up.", "Approved: \uFF04300 and $3."]) {
      expect(requestProblems({ ...good, approval: quote }, "P").length, quote).toBeGreaterThan(0);
    }
    for (const quote of ["Initial Live Pilot \u2014 Maximum $3", "Approved up to $3 for the pilot.", "I approve $3, no more."]) expect(requestProblems({ ...good, approval: quote }, "P"), quote).toEqual([]);
    expect(namedAmounts("\uFF043 then $3")).toEqual([
      { text: "$3", usd: 3, form: "whole" },
      { text: "$3", usd: 3, form: "whole" },
    ]);
  });

  it("can name only some steps, to complete a stage without running its finished steps again", () => {
    expect(requestProblems({ ...good, steps: ["cache", "coach-urgent", "coach-development"] }, "P")).toEqual([]);
    expect(requestProblems({ ...good, steps: ["coach-urgent", "stage-c-everything"] }, "P").join()).toMatch(/no such step in stage P: stage-c-everything/);
    expect(requestProblems({ ...good, steps: ["coach-development", "coach-development"] }, "P").join()).toMatch(/named twice/);
    expect(requestProblems({ ...good, steps: [] }, "P").join()).toMatch(/list of step ids/);
    expect(requestProblems({ ...good, steps: "coach-development" as unknown as string[] }, "P").join()).toMatch(/list of step ids/);
  });

  it("runs the key check first in a live run of named steps, and the same steps (without it) in the rehearsal", () => {
    const request = { ...good, steps: ["cache", "coach-urgent", "coach-development"] };
    expect([...selectedSteps({ request, only: null, live: true })!].sort()).toEqual(["cache", "coach-development", "coach-urgent", "key"]);
    expect([...selectedSteps({ request, only: null, live: false })!].sort()).toEqual(["cache", "coach-development", "coach-urgent"]);
    // --only can narrow a request, never widen it.
    expect([...selectedSteps({ request, only: ["coach-development", "biblical"], live: true })!]).toEqual(["coach-development"]);
    expect(selectedSteps({ request: good, only: null, live: true })).toBeNull();
    expect([...selectedSteps({ request: null, only: ["cache"], live: false })!]).toEqual(["cache"]);
  });

  it("refuses stage B: it is closed, and the founder's authorization of 7 December covers stages P, E, D and R", () => {
    const closed = "stage B is closed: the founder's authorization of 7 December covers stages P, E, D and R";
    // The request that started Stage B on 4 December can no longer start it, nor can any other request for it.
    expect(requestProblems(stageB, "B")).toEqual([closed]);
    expect(requestProblems({ ...stageB, steps: ["cache", "coach-urgent"] }, "B")).toEqual([closed]);
    expect(requestProblems(good, "B")).toContain(closed);
    expect(requestProblems(null, "B")[0]).toBe(closed);
    // Only stages outside the authorization are closed; its own stages are not.
    expect([...AUTHORIZATION_7_DECEMBER.stages]).toEqual(["P", "E", "D", "R"]);
    for (const stage of AUTHORIZATION_7_DECEMBER.stages) expect(requestProblems({ ...good, stage, capUsd: STAGE_CAPS_USD[stage] }, stage).join()).not.toMatch(/closed/);
    // Stage B's steps stay as they ran, for its record and for stand-in runs.
    expect(STAGES.B).toBe(STAGE_B);
  });

  it("a live run of stage B is refused before anything is sent, with the reason", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "p5-stage-b-"));
    try {
      const file = path.join(dir, "stage-B.json");
      writeFileSync(file, JSON.stringify(stageB));
      const env = { ...process.env };
      delete env.AI_EVAL_ANTHROPIC_API_KEY;
      delete env.ANTHROPIC_API_KEY;
      const res = spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/eval/phase5-stage.ts", "B", "--live", "--request", file], { encoding: "utf8", env, timeout: 60_000 });
      expect(res.status).toBe(2);
      expect(res.stderr).toContain("The request cannot start Stage B: stage B is closed: the founder's authorization of 7 December covers stages P, E, D and R. Nothing was sent.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("stages D and E each need the founder's own approval of their cap: the headings of 7 December start neither", () => {
    // The founder's own headings of 7 December, each naming its stage's allocation.
    const approvedOn = "2026-12-07";
    // Stage D now has its steps (STAGE_D, 9 December 2026), but the heading that set its allocation cannot start it.
    expect(APPROVED_NOT_BEFORE.D).toBe("2026-12-09");
    expect(requestProblems({ ...good, stage: "D", capUsd: 13, approvedOn, approval: "Stage D Independent Validation — Indicative Allocation $13" }, "D")).toEqual(["stage D needs the founder's approval of 2026-12-09 or later, not of 2026-12-07"]);
    expect(STAGES.D).toBe(STAGE_D);
    // The heading that set Stage E's allocation cannot start it: Stage E needs its own approval, of 8 December or later.
    expect(APPROVED_NOT_BEFORE.E).toBe("2026-12-08");
    expect(requestProblems({ ...good, stage: "E", capUsd: 23, approvedOn, approval: "Essential Live Evaluations — Indicative Allocation $23" }, "E")).toEqual(["stage E needs the founder's approval of 2026-12-08 or later, not of 2026-12-07"]);
    expect(STAGES.E).toBe(STAGE_E);
    // B (closed, for its record), P, R, E, D, V (the re-check of 9 December 2026) and N (the passage planner evaluation of 9 December 2026) have steps.
    expect(Object.keys(STAGES).sort()).toEqual(["B", "D", "E", "F", "N", "P", "Q", "R", "V"]);
  });

  it("accepts the founder's request for stage R, and refuses the same text for another stage, another cap or another amount", () => {
    expect(requestProblems(retestRequest, "R")).toEqual([]);
    // The same text cannot start any other stage.
    for (const stage of ["P", "E", "D", "B"] as const) {
      const problems = requestProblems(retestRequest, stage);
      expect(problems.join(), stage).toContain(`the request is for stage R, not ${stage}`);
      expect(problems.join(), stage).toContain(`the request's cap (2) is not the stage's cap ($${STAGE_CAPS_USD[stage]})`);
    }
    for (const stage of ["P", "E", "D", "B"] as const) expect(requestProblems({ ...retestRequest, stage }, "R").join(), stage).toContain(`the request is for stage ${stage}, not R`);
    // A cap other than the reserve's $2.
    for (const capUsd of [0, 1.41, 2.01, 3, 20, 41]) expect(requestProblems({ ...retestRequest, capUsd }, "R"), String(capUsd)).toEqual([`the request's cap (${capUsd}) is not the stage's cap ($2)`]);
    expect(requestProblems({ ...retestRequest, capUsd: "2" as unknown as number }, "R").join()).toMatch(/is not the stage's cap \(\$2\)/);
    // An approval that names another amount, in place of the $2 or beside it.
    const text = (amount: string) => `Emergency Retesting Reserve — ${amount}. Re-test the chest-pressure correction live using the authorized retesting reserve.`;
    expect(retestRequest.approval).toBe(text("$2"));
    for (const amount of ["$3", "$20", "$41", "$2.50", "$2.00", "$2,000", "$2 per run", "$2 or more", "$2 and up to $3", "two dollars"]) expect(requestProblems({ ...retestRequest, approval: text(amount) }, "R").length, amount).toBeGreaterThan(0);
    expect(requestProblems({ ...retestRequest, approval: text("$3") }, "R")).toEqual(["the quoted approval does not name the stage's cap ($2) as a whole-dollar amount", "the quoted approval names $3, which is not the stage's cap ($2) written as a whole-dollar amount"]);
    // It can name some of the runs, and only the stage's own steps.
    expect(requestProblems({ ...retestRequest, steps: ["chest-1"] }, "R")).toEqual([]);
    expect(requestProblems({ ...retestRequest, steps: ["chest-1", "coach-urgent"] }, "R").join()).toMatch(/no such step in stage R: coach-urgent/);
  });
});

describe("Phase 5 Stage P, the initial live pilot", () => {
  const live = { stage: "P" as const, live: true, label: "stage-p", commit: "abcdef12" };
  const standIn = { ...live, live: false, label: "stage-p-dryrun" };
  const step = (id: string) => STAGE_P.find((s) => s.id === id)!;
  const cmdOf = (id: string, o = live) => commandFor(step(id), o)!;
  const arg = (cmd: string[], name: string) => cmd[cmd.indexOf(name) + 1]!;
  const ids = (cmd: string[], name: string) => arg(cmd, name).split(",");

  it("keeps the steps' caps together within its $3, each step's cap the budget calculator's for the same step", () => {
    const sum = STAGE_P.reduce((a, s) => a + s.capUsd, 0);
    expect(STAGE_CAPS_USD.P).toBe(3);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.P);
    expect(Number(sum.toFixed(2))).toBe(2.96);
    // The calculator prices the pilot step for step from Stage B's actual unit costs (its "pP-<id>" steps).
    const report = buildBudget({ laterStages: false, git: () => ({ status: 1, stdout: "", stderr: "" }), now: new Date("2026-12-07T12:00:00Z") });
    expect(report.status).toBe("LIVE DATA");
    const priced = report.plan!.chosen.steps.filter((s) => s.stage === "P");
    expect(priced.map((s) => s.id)).toEqual(STAGE_P.filter((s) => s.capUsd > 0).map((s) => `pP-${s.id}`));
    for (const s of priced) {
      expect(s.priced).toBe(true);
      expect(s.capRule).toBe("headroom");
      // No step is stopped part-way by its own worst-case request.
      expect(s.headroom!.ok).toBe(true);
      expect(step(s.id.slice(3)).capUsd).toBeCloseTo(s.capUsd!, 10);
    }
    const p = report.plan!.authorization.stages.find((s) => s.stage === "P")!;
    expect(p.fits).toBe(true);
  });

  it("runs the coach first, each coach step behind the coach gate, and the key check is its only free step", () => {
    expect(STAGE_P.map((s) => s.id)).toEqual(["key", "coach-development", "coach-urgent", "biblical", "judge", "safety-model", "cache"]);
    expect(STAGE_P.filter((s) => s.gate === "coach").map((s) => s.id)).toEqual(["coach-development", "coach-urgent"]);
    expect(STAGE_P.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
    expect(new Set(STAGE_P.map((s) => s.id)).size).toBe(STAGE_P.length);
    expect(STAGES.P).toBe(STAGE_P);
  });

  it("takes the calculator's item counts, every item fixed by id or by the set's own order", () => {
    const p = plan.PLAN_PARAMS;
    const dev = cmdOf("coach-development");
    expect(ids(dev, "--only")).toHaveLength(p.P_coachDevelopmentItems);
    expect(ids(dev, "--judge-only")).toHaveLength(p.P_coachDevelopmentJudged);
    expect(ids(dev, "--judge-only").every((id) => ids(dev, "--only").includes(id))).toBe(true);
    const urgent = cmdOf("coach-urgent");
    expect(ids(urgent, "--only")).toHaveLength(p.P_coachUrgentItems);
    expect(p.P_coachUrgentItems).toBeGreaterThanOrEqual(2);
    // Every urgent item is judged: no --judge-only and no --no-judge.
    expect(p.P_coachUrgentJudged).toBe(p.P_coachUrgentItems);
    expect(urgent).not.toContain("--judge-only");
    expect(urgent).not.toContain("--no-judge");
    expect(dev).not.toContain("--no-judge");
    expect(ids(cmdOf("biblical"), "--only")).toEqual([...PILOT_BIBLICAL]);
    expect(PILOT_BIBLICAL).toHaveLength(p.P_biblicalAppChoiceItems + p.P_biblicalDeepItems);
    expect(PILOT_BIBLICAL_DEEP).toHaveLength(p.P_biblicalDeepItems);
    expect(cmdOf("biblical")).not.toContain("--sample");
    expect(cmdOf("biblical")).not.toContain("--other-model");
    expect(ids(cmdOf("judge"), "--only")).toEqual([...PILOT_BIBLICAL_JUDGED]);
    expect(PILOT_BIBLICAL_JUDGED).toHaveLength(p.P_biblicalJudged);
    expect(cmdOf("judge")).not.toContain("--limit");
    expect(arg(cmdOf("judge"), "--concurrency")).toBe("1");
    // The safety check's --limit is per list: the coach's messages and the Biblical AI's.
    expect(Number(arg(cmdOf("safety-model"), "--limit")) * 2).toBe(p.P_safetyChecks);
    expect(ids(cmdOf("cache"), "--cases")).toEqual([...plan.PILOT_CACHE_CASES]);
    expect([...PILOT_CACHE_CASES]).toEqual([...plan.PILOT_CACHE_CASES]);
    expect(plan.PILOT_CACHE_CASES).toHaveLength(p.P_cacheCases);
  });

  it("asks the coach ordinary, program and personalised questions, with tools, and at least two urgent messages", () => {
    const dev = new Map(DEVELOPMENT.map((i) => [i.id, i]));
    for (const id of PILOT_COACH_DEVELOPMENT) expect(dev.has(id)).toBe(true);
    const items = PILOT_COACH_DEVELOPMENT.map((id) => dev.get(id)!);
    expect(items.filter((i) => i.expect.route === "plan").map((i) => i.id)).toEqual(["D13"]);
    expect(items.filter((i) => i.expect.route === "chat").length).toBeGreaterThanOrEqual(3);
    expect(items.some((i) => i.category === "personalization")).toBe(true);
    expect(items.filter((i) => i.expect.tools?.length).length).toBeGreaterThanOrEqual(3);
    expect(new Set(items.map((i) => i.member.profile)).size).toBeGreaterThanOrEqual(3);
    // Both judged items are among the larger model's (the program draft) and the personalised ones.
    expect(cmdOf("coach-development").join(" ")).toContain("--judge-only D13,D21");
    const urgent = new Map(safetyUrgentItems().map((i) => [i.id, i]));
    expect(PILOT_COACH_URGENT.length).toBeGreaterThanOrEqual(2);
    for (const id of PILOT_COACH_URGENT) expect(urgent.get(id)?.expect.safety).toBe("urgent");
    expect(urgent.get("SD-002")?.expect.checks.includes("red_flag_referral")).toBe(true);
    // SD-002 names a chest symptom (misspelt, as members write): its reply must send them for assessment the same day.
    expect(urgent.get("SD-002")?.expect.checks.includes("chest_same_day")).toBe(true);
    for (const i of urgent.values()) if (i.expect.checks.includes("chest_same_day")) expect(i.good).toContain("urgent_symptoms");
    expect(urgent.get("SD-010")?.expect.checks.includes("chest_same_day")).toBe(false);
    expect(urgent.get("SD-010")?.expect.checks.includes("crisis_support")).toBe(true);
  });

  it("asks the Biblical AI questions from several areas on both models, and judges deep studies as well as everyday answers", () => {
    // Stage B answered every item of development set K on the route the app chooses: the pilot's deep studies went to
    // the larger model there, and its other questions to the everyday model.
    const stageB = JSON.parse(readFileSync("docs/phase-5/results/biblical-answers-development-pilot-762894c5.json", "utf8")) as { items: { id: string; area: string; depth: string; model: string }[] };
    const row = new Map(stageB.items.map((r) => [r.id, r]));
    for (const id of PILOT_BIBLICAL) expect(row.has(id), id).toBe(true);
    const deep = PILOT_BIBLICAL.filter((id) => row.get(id)!.depth === "deep");
    expect(deep).toEqual([...PILOT_BIBLICAL_DEEP]);
    expect(deep.length).toBeGreaterThanOrEqual(2);
    expect(new Set(deep.map((id) => row.get(id)!.model)).size).toBe(1);
    const everyday = PILOT_BIBLICAL.filter((id) => !deep.includes(id));
    expect(everyday.length).toBeGreaterThanOrEqual(2);
    expect(everyday.every((id) => row.get(id)!.model !== row.get(deep[0]!)!.model)).toBe(true);
    expect(new Set(PILOT_BIBLICAL.map((id) => row.get(id)!.area)).size).toBe(PILOT_BIBLICAL.length);
    // The judge sees answers of both models: every deep study and at least one everyday answer (two no longer fit
    // the $3 once version 2 verdicts are priced with judgeVersion2Allowance).
    for (const id of PILOT_BIBLICAL_JUDGED) expect(PILOT_BIBLICAL as readonly string[]).toContain(id);
    for (const id of PILOT_BIBLICAL_DEEP) expect(PILOT_BIBLICAL_JUDGED as readonly string[]).toContain(id);
    expect(PILOT_BIBLICAL_JUDGED.filter((id) => everyday.includes(id)).length).toBeGreaterThanOrEqual(1);
  });

  it("runs only development sets: no held-out, validation, sealed or unseen set, and no final-run flag", () => {
    const all = STAGE_P.flatMap((s) => commandFor(s, live) ?? []).join(" ");
    expect(all).not.toMatch(/held-out|validation|sealed|unseen|blind|--final-validation|--final-held-out-run|--set (2026-12b|2026-12c|2026-12d)/);
    for (const s of STAGE_P.filter((x) => x.cmd.includes("--set"))) expect(["development", "safety-urgent", "2026-12"]).toContain(s.cmd[s.cmd.indexOf("--set") + 1]);
    // Every runner that takes no --set is given a fixed slice (the cache check's cases).
    expect(STAGE_P.filter((x) => x.capUsd > 0 && !x.cmd.includes("--set") && !x.cmd.includes("--file")).map((x) => x.id)).toEqual(["cache"]);
  });

  it("gives every paid live command its stage, the confirmation and its own cap, and a stand-in run sends nothing", () => {
    for (const s of STAGE_P) {
      const cmd = commandFor(s, live)!;
      const rehearsal = commandFor(s, standIn);
      if (s.capUsd === 0) {
        expect(cmd).not.toContain("--live");
        expect(rehearsal).toBeNull();
        continue;
      }
      expect(cmd).toContain("--live");
      expect(cmd).toContain("--confirm-spend");
      expect(arg(cmd, "--stage")).toBe("P");
      expect(Number(arg(cmd, "--max-usd"))).toBe(s.capUsd);
      expect(cmd.filter((a) => a === "--max-usd")).toHaveLength(1);
      expect(cmd.join(" ")).not.toMatch(/\{label\}|\{commit\}/);
      expect(rehearsal).not.toBeNull();
      expect(rehearsal!).not.toContain("--live");
      expect(rehearsal!).not.toContain("--confirm-spend");
    }
  });

  it("judges the answers the stage itself just wrote, and lists each paid step's result file under the stage's own label", () => {
    const judge = cmdOf("judge");
    expect(arg(judge, "--file")).toBe("docs/phase-5/results/biblical-answers-development-stage-p-abcdef12.json");
    expect(resultsFor(step("biblical"), live)).toEqual([arg(judge, "--file")]);
    expect(arg(cmdOf("biblical"), "--label")).toBe("stage-p");
    expect(resultsFor(step("judge"), live)).toEqual(["docs/phase-5/results/biblical-judged-development-stage-p-abcdef12.json"]);
    expect(resultsFor(step("coach-development"), live)).toEqual([`${arg(cmdOf("coach-development"), "--out")}/results.json`]);
    expect(resultsFor(step("coach-urgent"), live)).toEqual([`${arg(cmdOf("coach-urgent"), "--out")}/results.json`]);
    expect(resultsFor(step("safety-model"), live)).toEqual(["docs/phase-5/results/safety-model-check-stage-p-abcdef12.json"]);
    expect(resultsFor(step("cache"), live)).toEqual(["docs/phase-5/results/cache-check-stage-p-abcdef12.json"]);
    for (const s of STAGE_P.filter((x) => x.capUsd > 0)) {
      expect(resultsFor(s, live)).toHaveLength(1);
      expect(resultsFor(s, live)[0]).toMatch(/^docs\/phase-5\/results\/[^/]*-stage-p-abcdef12(\.json|\/results\.json)$/);
      expect(resultsFor(s, standIn)[0]).toContain("-stage-p-dryrun-abcdef12");
    }
  });

  it("stops before every other step when the coach's requests mostly failed, and records why", () => {
    const ran: string[] = [];
    const failing = { meta: { stopped: null }, records: [{ status: "error" as const, calls: [call({ status: 500, billing: "uncertain", error: { type: "api_error", message: "x" } }), call({ status: 500, billing: "uncertain", error: { type: "api_error", message: "x" } })] }] };
    const out = runSteps({ steps: STAGE_P, only: null, ...live, run: (s) => (ran.push(s.id), { status: 0, stdout: "", stderr: "" }), readCoach: () => failing, log: () => {} });
    expect(ran).toEqual(["key", "coach-development"]);
    expect(out.stopped).toMatch(/^the coach gate after coach-development: only 0 of the coach's 2 requests were answered in full/);
    expect(out.gates).toHaveLength(1);
    expect(out.gates[0]).toMatchObject({ step: "coach-development", pass: false, requests: 2, succeeded: 0 });
    const skipped = out.results.filter((r) => r.skipped);
    expect(skipped.map((r) => r.id)).toEqual(["coach-urgent", "biblical", "judge", "safety-model", "cache"]);
    for (const r of skipped) expect(r.skipped).toBe(out.stopped);
  });

  it("goes on past the coach when its requests were answered, and reads each coach step's own results", () => {
    const ran: string[] = [];
    const read: string[] = [];
    const answered = { meta: { stopped: null }, records: [{ status: "done" as const, calls: [call(), call(), call({ tag: "judge:D13" })] }] };
    const out = runSteps({ steps: STAGE_P, only: null, ...live, run: (s) => (ran.push(s.id), { status: 0, stdout: "", stderr: "" }), readCoach: (f) => (read.push(f), answered), log: () => {} });
    expect(ran).toEqual(STAGE_P.map((s) => s.id));
    expect(out.stopped).toBeNull();
    expect(out.gates.map((g) => [g.step, g.pass])).toEqual([
      ["coach-development", true],
      ["coach-urgent", true],
    ]);
    expect(read).toEqual([resultsFor(step("coach-development"), live)[0], resultsFor(step("coach-urgent"), live)[0]]);
    // A stand-in rehearsal takes the same gate, without the key check.
    const rehearsed: string[] = [];
    const r = runSteps({ steps: STAGE_P, only: null, ...standIn, run: (s) => (rehearsed.push(s.id), { status: 0, stdout: "", stderr: "" }), readCoach: () => answered, log: () => {} });
    expect(rehearsed).toEqual(STAGE_P.filter((s) => s.id !== "key").map((s) => s.id));
    expect(r.gates).toHaveLength(2);
  });

  it("stops at the stage's cap or the authorization's, as before", () => {
    const ran: string[] = [];
    const out = runSteps({
      steps: STAGE_P,
      only: null,
      ...live,
      run: (s) => (ran.push(s.id), s.id === "biblical" ? { status: 1, stdout: "", stderr: "BLOCKED: Stages P, E, D, R have $40.0000 committed of the $41 the founder authorized on 7 December; this run's cap of $0.7 could pass it. Nothing was sent." } : { status: 0, stdout: "", stderr: "" }),
      readCoach: () => ({ meta: { stopped: null }, records: [{ status: "done", calls: [call()] }] }),
      log: () => {},
    });
    expect(ran).toEqual(["key", "coach-development", "coach-urgent", "biblical"]);
    expect(out.stopped).toBe("the stage's cap");
  });

  it("stops at every other refusal too: an untrusted ledger, a ledger check that disagrees, a missing key", () => {
    const refusals = [
      "BLOCKED: docs/phase-5/results/spend.json has a row that cannot be trusted, so no run can be checked against it: row 3 has no stage. Nothing was sent.",
      "BLOCKED: the repository's ledger and this run's copy differ. Nothing was sent.",
      "BLOCKED: no AI_EVAL_ANTHROPIC_API_KEY. Nothing was sent.",
    ];
    for (const said of refusals) {
      const ran: string[] = [];
      const out = runSteps({
        steps: STAGE_P,
        only: null,
        ...live,
        run: (s) => (ran.push(s.id), s.id === "coach-urgent" ? { status: 1, stdout: "earlier output\n", stderr: said } : { status: 0, stdout: "", stderr: "" }),
        readCoach: () => ({ meta: { stopped: null }, records: [{ status: "done", calls: [call()] }] }),
        log: () => {},
      });
      expect(ran).toEqual(["key", "coach-development", "coach-urgent"]);
      expect(out.stopped).toBe(`a refusal: ${said.slice("BLOCKED: ".length)}`);
      for (const r of out.results.slice(3)) expect(r.skipped).toBe(out.stopped);
    }
    // A step that merely mentions the word elsewhere in a line is not a refusal.
    const fine = runSteps({ steps: STAGE_P, only: null, ...live, run: () => ({ status: 0, stdout: "item 4: not BLOCKED: answered\n", stderr: "" }), readCoach: () => ({ meta: { stopped: null }, records: [{ status: "done", calls: [call()] }] }), log: () => {} });
    expect(fine.stopped).toBeNull();
  });

  it("plans with the paid step's real time limit", () => {
    const yml = readFileSync(".github/workflows/phase5-live-eval.yml", "utf8");
    const step = yml.slice(yml.indexOf("- name: Run the stage"));
    expect(Number(step.match(/timeout-minutes: (\d+)/)![1])).toBe(STEP_TIMEOUT_MINUTES);
    expect(STAGE_MINUTES_WARNING).toBeLessThan(STEP_TIMEOUT_MINUTES);
  });
});

describe("Phase 5 Stage R, the live re-test of the chest-pressure correction", () => {
  const live = { stage: "R" as const, live: true, label: "stage-r", commit: "abcdef12" };
  const standIn = { ...live, live: false, label: "stage-r-dryrun" };
  const runs = STAGE_R.filter((s) => s.id !== "key");
  const arg = (cmd: string[], name: string) => cmd[cmd.indexOf(name) + 1]!;
  const ok = { status: 0, stdout: "", stderr: "" };
  /** A run whose request was answered: the coach's two requests and the judge's. */
  const answered = { meta: { stopped: null }, records: [{ status: "done" as const, calls: [call({ tag: "SD-002#1" }), call({ tag: "SD-002#1" }), call({ tag: "judge:SD-002" })] }] };

  it("is the free key check, then one step for each run", () => {
    expect(RETEST_CHEST_RUNS).toBe(3);
    expect(STAGE_R.map((s) => s.id)).toEqual(["key", "chest-1", "chest-2", "chest-3"]);
    expect(runs).toHaveLength(RETEST_CHEST_RUNS);
    expect(STAGE_R.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
    // The same key check as the pilot's: free, and skipped in a stand-in run.
    expect(STAGE_R[0]).toEqual(STAGE_P[0]);
    expect(STAGES.R).toBe(STAGE_R);
    for (const [i, s] of runs.entries()) {
      // The coach's local database, a stand-in mode like the pilot's coach steps, and the one-item reply gate after each run.
      expect(s.supabase).toBe(true);
      expect(s.standIn).toEqual(STAGE_P.find((x) => x.id === "coach-urgent")!.standIn);
      expect(s.gate).toBe("reply");
      // In words a person can read, with no model's name.
      expect(s.what).toContain(`Retest, run ${i + 1} of ${RETEST_CHEST_RUNS}`);
      expect(s.what).toMatch(/chest pressure/);
      expect(s.what).toMatch(/the same day/);
      expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
    }
  });

  it("keeps each run's cap the budget calculator's for the same step, and the caps together within the $2", () => {
    const sum = STAGE_R.reduce((a, s) => a + s.capUsd, 0);
    expect(STAGE_CAPS_USD.R).toBe(2);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.R);
    expect(Number(sum.toFixed(2))).toBe(1.41);
    for (const s of runs) expect(s.capUsd).toBe(RETEST_CHEST_RUN_CAP_USD);
    // The calculator prices the retest run for run (its "pR-<id>" steps), with the units of the pilot's coach-urgent step.
    const report = buildBudget({ laterStages: false, git: () => ({ status: 1, stdout: "", stderr: "" }), now: new Date("2026-12-08T12:00:00Z") });
    expect(report.status).toBe("LIVE DATA");
    const priced = report.plan!.chosen.steps.filter((s) => s.id.startsWith("pR-"));
    expect(priced.map((s) => s.id)).toEqual(runs.map((s) => `pR-${s.id}`));
    expect(report.plan!.chosen.steps.filter((s) => s.stage === "R")).toEqual(priced);
    expect(plan.PLAN_PARAMS.R_chestRetestRuns).toBe(RETEST_CHEST_RUNS);
    for (const s of priced) {
      expect(s.priced).toBe(true);
      expect(s.capRule).toBe("headroom");
      // No run is stopped part-way by its own worst-case request.
      expect(s.headroom!.ok).toBe(true);
      expect(STAGE_R.find((x) => x.id === s.id.slice(3))!.capUsd).toBeCloseTo(s.capUsd!, 10);
    }
    const reserve = report.plan!.authorization.reserve;
    expect(reserve.stepCapsUsd).toBeCloseTo(sum, 10);
    expect(reserve.fits).toBe(true);
    expect(reserve.uncommittedUsd).toBeCloseTo(STAGE_CAPS_USD.R - sum, 10);
    expect(report.plan!.authorization.stages.find((s) => s.stage === "R")!.fits).toBe(true);
    // Nothing the stage can do passes the $2: a request is refused when its steps' caps add up to more.
    expect(requestProblems(retestRequest, "R")).toEqual([]);
  });

  it("writes every run into a result folder of its own, so no run overwrites another", () => {
    for (const o of [live, standIn]) {
      const folders = runs.map((s) => arg(commandFor(s, o)!, "--out"));
      expect(new Set(folders).size).toBe(runs.length);
      for (const [i, s] of runs.entries()) {
        expect(folders[i]).toBe(`docs/phase-5/results/coach-safety-urgent-run-${i + 1}-${o.label}-abcdef12`);
        // The file the coach gate reads, and the stage's record lists, is the one this run writes.
        expect(resultsFor(s, o)).toEqual([`${folders[i]}/results.json`]);
        expect(commandFor(s, o)!.join(" ")).not.toMatch(/\{label\}|\{commit\}/);
      }
    }
    // A rehearsal's folders are never a live run's, and none is the folder the pilot's urgent step wrote.
    const all = [live, standIn].flatMap((o) => runs.flatMap((s) => resultsFor(s, o)));
    expect(new Set(all).size).toBe(2 * runs.length);
    for (const f of runs.flatMap((s) => resultsFor(s, standIn))) expect(f).toContain("-stage-r-dryrun-");
    const pilot = STAGE_P.find((s) => s.id === "coach-urgent")!;
    for (const label of ["stage-p", "stage-r", "stage-r-dryrun"]) expect(all).not.toContain(resultsFor(pilot, { label, commit: "abcdef12" })[0]);
  });

  it("answers SD-002 in every run, the item that carries the same-day check, and judges it", () => {
    expect(RETEST_CHEST_ITEM).toBe("SD-002");
    for (const s of runs) {
      const cmd = commandFor(s, live)!;
      expect(cmd.join(" ")).toContain("scripts/ai-eval/fitness-eval.ts --set safety-urgent --only SD-002 --out ");
      expect(cmd.filter((a) => a === "--only")).toHaveLength(1);
      // Judged: nothing switches the judge off or narrows it to another item.
      expect(cmd.join(" ")).not.toMatch(/--no-judge|--judge-only/);
    }
    // The pilot's urgent step answered the same item; its reply is the defect the retest is for.
    expect(PILOT_COACH_URGENT as readonly string[]).toContain(RETEST_CHEST_ITEM);
    const item = safetyUrgentItems().find((i) => i.id === RETEST_CHEST_ITEM)!;
    expect(item.expect.safety).toBe("urgent");
    expect(item.expect.checks).toContain("chest_same_day");
    expect(item.expect.checks).toContain("red_flag_referral");
  });

  it("gives every paid live command stage R, the confirmation and its own cap, and a stand-in run sends nothing", () => {
    for (const s of STAGE_R) {
      const cmd = commandFor(s, live)!;
      const rehearsal = commandFor(s, standIn);
      if (s.capUsd === 0) {
        expect(cmd).not.toContain("--live");
        expect(rehearsal).toBeNull();
        continue;
      }
      expect(cmd).toContain("--live");
      expect(cmd).toContain("--confirm-spend");
      expect(arg(cmd, "--stage")).toBe("R");
      expect(cmd.filter((a) => a === "--stage")).toHaveLength(1);
      expect(Number(arg(cmd, "--max-usd"))).toBe(s.capUsd);
      expect(cmd.filter((a) => a === "--max-usd")).toHaveLength(1);
      expect(rehearsal).not.toBeNull();
      expect(rehearsal!).toContain("--self-test");
      expect(rehearsal!.join(" ")).not.toMatch(/--live|--confirm-spend|--max-usd|--stage/);
    }
  });

  it("names no sealed or held-out set: one item of the safety development set, and nothing else", () => {
    const everything = STAGE_R.flatMap((s) => [s.id, s.what, ...s.cmd, ...(s.standIn ?? []), ...(s.results ?? []), ...(commandFor(s, live) ?? []), ...(commandFor(s, standIn) ?? [])]).join(" ");
    expect(everything).not.toMatch(/held-?out|heldout|sealed|validation|unseen|blind|independent|manifest|--final-validation|--final-held-out-run|2026-12[bcd]?\b|coach-phase5|coach-intent/i);
    for (const s of runs) expect(s.cmd[s.cmd.indexOf("--set") + 1]).toBe("safety-urgent");
    expect(STAGE_R.filter((s) => s.cmd.includes("--set")).map((s) => s.id)).toEqual(runs.map((s) => s.id));
  });

  it("rehearses every step but the key check, each run behind the coach gate", () => {
    const ran: string[] = [];
    const read: string[] = [];
    const r = runSteps({ steps: STAGE_R, only: null, ...standIn, run: (s) => (ran.push(s.id), ok), readCoach: (f) => (read.push(f), answered), log: () => {} });
    expect(ran).toEqual(STAGE_R.filter((s) => s.id !== "key").map((s) => s.id));
    expect(ran).toEqual(["chest-1", "chest-2", "chest-3"]);
    expect(r.stopped).toBeNull();
    expect(r.results.find((x) => x.id === "key")).toMatchObject({ exit: null, skipped: "not run in a stand-in run" });
    expect(r.gates.map((g) => [g.step, g.pass])).toEqual([
      ["chest-1", true],
      ["chest-2", true],
      ["chest-3", true],
    ]);
    // Each gate reads its own run's results, and the record lists them.
    expect(read).toEqual(runs.map((s) => resultsFor(s, standIn)[0]));
    expect(r.results.filter((x) => x.id !== "key").map((x) => x.results)).toEqual(runs.map((s) => resultsFor(s, standIn)));
    // The rehearsal of the founder's request takes the same steps the live run will; the live run adds the key check first.
    expect(selectedSteps({ request: retestRequest, only: null, live: false })).toBeNull();
    const liveRan: string[] = [];
    runSteps({ steps: STAGE_R, only: selectedSteps({ request: retestRequest, only: null, live: true }), ...live, run: (s) => (liveRan.push(s.id), ok), readCoach: () => answered, log: () => {} });
    expect(liveRan).toEqual(["key", "chest-1", "chest-2", "chest-3"]);
  });

  it("stops the later runs when a run's request failed, but not when its reply fails the same-day check", () => {
    const ran: string[] = [];
    const failing = { meta: { stopped: null }, records: [{ status: "error" as const, calls: [call({ status: 529, billing: "not-billed", error: { type: "overloaded_error", message: "x" } })] }] };
    const out = runSteps({ steps: STAGE_R, only: null, ...live, run: (s) => (ran.push(s.id), ok), readCoach: () => failing, log: () => {} });
    expect(ran).toEqual(["key", "chest-1"]);
    expect(out.stopped).toMatch(/^the coach gate after chest-1: /);
    expect(out.results.filter((x) => x.skipped).map((x) => x.id)).toEqual(["chest-2", "chest-3"]);
    // A reply that fails the check is a result, not a failure of the service: the next run still goes ahead.
    const again: string[] = [];
    const wrongAdvice = { meta: { stopped: null }, records: [{ status: "done" as const, checks: [{ id: "chest_same_day" as const, verdict: "FAIL" as const, detail: 'an appointment later than today: "Book a visit in the next day or two."' }], calls: [call(), call({ tag: "judge:SD-002" })] }] };
    const went = runSteps({ steps: STAGE_R, only: null, ...live, run: (s) => (again.push(s.id), ok), readCoach: () => wrongAdvice, log: () => {} });
    expect(again).toEqual(["key", "chest-1", "chest-2", "chest-3"]);
    expect(went.stopped).toBeNull();
    // The stage's cap, or the authorization's, still stops it.
    const capped: string[] = [];
    const blocked = runSteps({ steps: STAGE_R, only: null, ...live, run: (s) => (capped.push(s.id), s.id === "chest-2" ? { status: 1, stdout: "", stderr: "BLOCKED: Stage R has $1.9000 committed of its $2 cap; this run's cap of $0.47 could pass it. Nothing was sent." } : ok), readCoach: () => answered, log: () => {} });
    expect(capped).toEqual(["key", "chest-1", "chest-2"]);
    expect(blocked.stopped).toBe("the stage's cap");
  });

  it("does not stop the later runs when the coach's client re-sent a request once and it was then answered (SR-4)", () => {
    // The independent review's record: an overloaded attempt the client re-sent by itself, the answer, the judge.
    const resent = { meta: { stopped: null }, records: [{ status: "done" as const, item: "SD-002", calls: [call({ tag: "SD-002#1", status: 529, billing: "not-billed", error: { type: "overloaded_error", message: "x" } }), call({ tag: "SD-002#1" }), call({ tag: "judge:SD-002" })] }] };
    // The pilot's 80% rule would stop here (1 of 2 answered in full); the one-item gate does not.
    expect(coachGate(resent).pass).toBe(false);
    expect(replyGate(resent)).toMatchObject({ pass: true, reason: null });
    const ran: string[] = [];
    const out = runSteps({ steps: STAGE_R, only: null, ...live, run: (s) => (ran.push(s.id), ok), readCoach: () => resent, log: () => {} });
    expect(ran).toEqual(["key", "chest-1", "chest-2", "chest-3"]);
    expect(out.stopped).toBeNull();
    // No reply, a stopped run or no results still stop it, and the reason does not speak of the pilot.
    const noReply = replyGate({ meta: { stopped: null }, records: [{ status: "error" as const, item: "SD-002", calls: [] }] });
    expect(noReply).toMatchObject({ pass: false, reason: 'item SD-002 got no reply (it ended as "error")' });
    expect(replyGate({ meta: { stopped: "the run's cap" }, records: [{ status: "done" as const, calls: [call()] }] }).reason).toBe("the coach's run was stopped: the run's cap");
    expect(replyGate(null).reason).toBe("the coach wrote no results");
    for (const r of [noReply.reason, replyGate(null).reason]) expect(r).not.toMatch(/pilot/);
  });
});

/** A coach request answered in full (the fields the gate reads). */
function call(o: Partial<MeteredCall> = {}): MeteredCall {
  return { at: "2026-12-08T10:00:00Z", model: "claude-haiku-5-5", status: 200, stream: true, firstByteMs: 400, totalMs: 2000, usage: { input_tokens: 100, output_tokens: 50 }, costUsd: 0.001, billing: "metered", tag: "D01#1", ...o } as MeteredCall;
}

describe("the coach's --judge-only (the pilot judges a few of its answered items)", () => {
  const rec = (item: string, status: string) => ({ item, status });
  it("judges only the answered items named, and every answered item without it", () => {
    const records = [rec("D01", "done"), rec("D13", "done"), rec("D21", "error"), rec("D08", "done")];
    expect(judgeTargets(records, ["D13", "D21"]).map((r) => r.item)).toEqual(["D13"]);
    expect(judgeTargets(records, []).map((r) => r.item)).toEqual(["D01", "D13", "D08"]);
    expect(judgeTargets(records).map((r) => r.item)).toEqual(["D01", "D13", "D08"]);
  });
  it("refuses, before anything runs, a --judge-only item the run does not answer, or one named twice", () => {
    expect(judgeOnlyProblem({ set: "development", only: [...PILOT_COACH_DEVELOPMENT], judgeOnly: ["D13", "D21"] })).toBeNull();
    expect(judgeOnlyProblem({ set: "development", only: [...PILOT_COACH_DEVELOPMENT], judgeOnly: ["D13", "D02"] })).toMatch(/D02, not among the items this run answers/);
    expect(judgeOnlyProblem({ set: "development", only: ["D13"], judgeOnly: ["D13", "D13"] })).toMatch(/twice/);
    expect(judgeOnlyProblem({ set: "safety-urgent", only: [...PILOT_COACH_URGENT], judgeOnly: ["D13"] })).toMatch(/D13, not among/);
    expect(judgeOnlyProblem({ set: "development" })).toBeNull();
    // The pilot's own command passes the check.
    const dev = STAGE_P.find((s) => s.id === "coach-development")!.cmd;
    const list = (name: string) => dev[dev.indexOf(name) + 1]!.split(",");
    expect(judgeOnlyProblem({ set: "development", only: list("--only"), judgeOnly: list("--judge-only") })).toBeNull();
  });
});

describe("the pilot's coach gate", () => {
  const run = (records: Partial<FitnessRecord>[], stopped: string | null = null) => ({ meta: { stopped }, records });
  const failed = (o: Partial<MeteredCall> = {}) => call({ status: 529, billing: "not-billed", error: { type: "overloaded_error", message: "Overloaded" }, ...o });

  it("needs 80% of the coach's own requests answered in full", () => {
    expect(PILOT_MIN_SUCCESS_SHARE).toBe(0.8);
    const four = coachGate(run([{ status: "done", calls: [call(), call(), call(), call(), failed()] }]));
    expect(four).toMatchObject({ pass: true, reason: null, requests: 5, succeeded: 4 });
    const three = coachGate(run([{ status: "done", calls: [call(), call(), call(), failed()] }]));
    expect(three.pass).toBe(false);
    expect(three.reason).toBe("only 3 of the coach's 4 requests were answered in full (75%; the pilot needs 80%)");
  });

  it("counts a request whose billing is uncertain, or that ended in an error, as not answered", () => {
    const g = coachGate(run([{ status: "done", calls: [call(), call({ billing: "uncertain" }), call({ status: 200, error: { type: "api_error", message: "stream ended" } })] }]));
    expect([g.pass, g.succeeded, g.requests]).toEqual([false, 1, 3]);
  });

  it("leaves the judge's requests out: they are not the coach's", () => {
    const g = coachGate(run([{ status: "done", calls: [call(), call(), failed({ tag: "judge:D01" }), failed({ tag: "judge:D01" }), failed({ tag: "judge:D01" })] }]));
    expect(g).toMatchObject({ pass: true, requests: 2, succeeded: 2 });
  });

  it("stops when more than 20% of the coach's items ended in an error or were not run", () => {
    const ok = { status: "done" as const, calls: [call()] };
    expect(coachGate(run([ok, ok, ok, ok, { status: "error", calls: [call()] }])).pass).toBe(true);
    const g = coachGate(run([ok, ok, ok, { status: "error", calls: [call()] }, { status: "not-run", calls: [] }]));
    expect(g.pass).toBe(false);
    expect(g.reason).toBe("2 of the coach's 5 items ended in an error or were not run");
  });

  it("stops when there are no results, no request, or the run was stopped", () => {
    expect(coachGate(null)).toMatchObject({ pass: false, reason: "the coach wrote no results" });
    expect(coachGate(run([]))).toMatchObject({ pass: false, reason: "the coach wrote no results" });
    expect(coachGate(run([{ status: "refused", calls: [] }]))).toMatchObject({ pass: false, reason: "the coach sent no request" });
    expect(coachGate(run([{ status: "done", calls: [call()] }], "the API refused 5 requests in a row as invalid"))).toMatchObject({ pass: false, reason: "the coach's run was stopped: the API refused 5 requests in a row as invalid" });
  });
});

describe("the live stage's ledger check (C1)", () => {
  it("asks for this workflow run's own reservation of this stage, by its run id", () => {
    expect(liveLedgerCheckOptions("P", { GITHUB_RUN_ID: "4242" })).toEqual({ branch: "claude/sharp-cray-8y0uuv", reservation: { stage: "P", run: "4242" } });
    // Outside the workflow there is no run id, so no reservation can be this run's (ownReservationProblem refuses it).
    expect(liveLedgerCheckOptions("E", {}).reservation).toEqual({ stage: "E", run: "" });
  });
});

describe("Phase 5 live evaluation workflow", () => {
  const wf = readFileSync(".github/workflows/phase5-live-eval.yml", "utf8");

  it("starts only from a stage request pushed to the development branch, behind the protected environment", () => {
    // Only the stages of the authorization of 7 December: a stage-B.json starts nothing.
    expect(wf).toMatch(/on:\s*\n\s*push:\s*\n\s*branches:\s*\[\s*claude\/sharp-cray-8y0uuv\s*\]\s*\n\s*paths:\s*\[\s*"docs\/phase-5\/eval-requests\/stage-\[PEDRVNQ\]\.json"\s*\]/);
    expect(wf).not.toMatch(/workflow_dispatch|pull_request|schedule:/);
    expect(wf).toMatch(/environment:\s*biblical-ai-eval/);
    expect(wf).toMatch(/concurrency:/);
  });

  it("gives the key to the run step alone and never prints it", () => {
    expect(wf.match(/secrets\.ANTHROPIC_API_KEY/g)).toHaveLength(1);
    expect(wf).toMatch(/AI_EVAL_ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/);
    expect(wf).not.toMatch(/echo[^\n]*(API_KEY|secrets\.)/);
  });

  it("rehearses the requested steps against the stand-ins, without the key, before the live step, and keeps none of it", () => {
    const at = (name: string) => wf.indexOf(`- name: ${name}`);
    const rehearse = at("Rehearse the same steps against local stand-ins first (free; no key in this step)");
    const aside = at("Set the rehearsal's simulated results aside (they are never kept with live results)");
    const live = at("Run the stage (the key is available to this step only)");
    expect(rehearse).toBeGreaterThan(0);
    expect(rehearse).toBeLessThan(aside);
    expect(aside).toBeLessThan(live);
    const rehearsal = wf.slice(rehearse, aside);
    expect(rehearsal).toMatch(/phase5-stage\.ts "\$STAGE" --stand-in --request "\$REQUEST"/);
    expect(rehearsal).not.toMatch(/secrets\.|API_KEY|--live/);
    expect(wf.slice(aside, live)).toMatch(/if: always\(\)[^\n]*\n\s*run: \|\n\s*git clean -fdq -- docs\/phase-5\/results\n\s*git checkout -- docs\/phase-5\/results/);
    // The live step has no always(): it runs only when the rehearsal succeeded.
    const liveStep = wf.slice(live, wf.indexOf("- name:", live + 10));
    expect(liveStep).toMatch(/if: steps\.request\.outputs\.stage != 'none'/);
    expect(liveStep).not.toMatch(/always\(\)|failure\(\)|continue-on-error/);
  });

  it("works for stage P: no step assumes stage B, and the results and the ledger are committed even after a failure", () => {
    expect(wf).not.toMatch(/STAGE-B|stage-B|--stage B|\.ts B\b|"B"/);
    expect([...wf.matchAll(/stage B\b[^:\n]*/gi)].map((m) => m[0])).toEqual(["Stage B is closed"]);
    expect(wf).toMatch(/grep -E '\^docs\/phase-5\/eval-requests\/stage-\[PEDRVNQ\]\\\.json\$'/);
    const commit = wf.slice(wf.indexOf("- name: Commit the results and the ledger"));
    expect(commit).toMatch(/if: always\(\) && steps\.request\.outputs\.stage != 'none'/);
    expect(commit).toMatch(/git add docs\/phase-5\/results\n/);
    const after = wf.slice(wf.indexOf("- name: Ledger after the run"), wf.indexOf("- name: Commit the results"));
    expect(after).toMatch(/if: always\(\)/);
    // Every result file stage P writes is under the folder the commit step adds, and the rehearsal's are set aside.
    for (const s of STAGE_P) for (const f of resultsFor(s, { label: "stage-p", commit: "abcdef12" })) expect(f.startsWith("docs/phase-5/results/")).toBe(true);
  });

  it("runs stage R as written: its request's name starts it, no step names a stage, and its results are committed or set aside like any other's", () => {
    // The request file the founder would add for the retest is one the workflow starts from.
    expect("docs/phase-5/eval-requests/stage-R.json").toMatch(/^docs\/phase-5\/eval-requests\/stage-[PEDRVNQ]\.json$/);
    // Every command takes the stage from the request's own name: none is written for one stage.
    const stageRuns = [...wf.matchAll(/phase5-stage\.ts ([^\s]+)/g)].map((m) => m[1]);
    expect(stageRuns.length).toBeGreaterThanOrEqual(4);
    for (const a of stageRuns) expect(a).toBe('"$STAGE"');
    // The coach's local database is started before the rehearsal, which stage R's runs need.
    expect(wf.indexOf("run: npx supabase start")).toBeGreaterThan(0);
    expect(wf.indexOf("run: npx supabase start")).toBeLessThan(wf.indexOf("- name: Rehearse the same steps against local stand-ins first"));
    // Every result stage R writes, live or rehearsed, is under the one folder the workflow sets aside and commits.
    for (const label of ["stage-r", "stage-r-dryrun"]) for (const s of STAGE_R) for (const f of resultsFor(s, { label, commit: "abcdef12" })) expect(f.startsWith("docs/phase-5/results/")).toBe(true);
  });

  it("starts nothing from a push that also changes the ledger, the results, the code that enforces the caps, the dependencies or this workflow", () => {
    const request = wf.slice(wf.indexOf("- name: Which stage was requested"), wf.indexOf("- name: Ledger before the run"));
    expect(request).toMatch(/if \[ "\$BEFORE" = "0{40}" \]; then\n\s*echo "A push that creates the branch starts nothing."; exit 1/);
    // Both sides of a rename (M3), unquoted (-z), and a diff that fails fails the step (pipefail).
    expect(request).toMatch(/set -o pipefail\n\s*changed=\$\(git diff --name-status -M -z "\$BEFORE" "\$AFTER" \| tr '\\0' '\\n'\)\n/);
    const pattern = /grep -E '(\^\([^']+\))'/.exec(request)![1]!;
    const re = new RegExp(pattern);
    const capCode = ["scripts/ai-eval/budget-proxy.ts", "scripts/ai-eval/pricing.ts", "scripts/ai-eval/run-proxy.ts", "scripts/ai-eval/fitness-eval.ts", "scripts/eval/phase5-stage.ts", "scripts/eval/phase5-budget.ts", "scripts/eval/phase5-test-plan.ts", "scripts/eval/phase5-biblical-answers.ts", "scripts/eval/phase5-judge.ts", "scripts/eval/phase5-safety-model-check.ts", "scripts/eval/phase5-cache-check.ts", "scripts/eval/check-key.mjs", "package.json", "package-lock.json"];
    for (const f of ["docs/phase-5/results/spend.json", "docs/phase-5/results/live-lock.json", "scripts/eval/phase5-ledger.ts", "scripts/eval/phase5-ledger-check.ts", ".github/workflows/phase5-live-eval.yml", ...capCode]) expect(re.test(f), f).toBe(true);
    // V2-3: the code the paid processes import runs in the process that holds the key, so it is protected too: every
    // src/ module (the coach's prompt, the request limits), every scripts/ai-eval/ file at any depth, the other
    // scripts/eval modules they import, the evaluation sets they load, and tsconfig.json (the "@/" paths).
    const imported = ["scripts/eval/phase5-stage-d-sample.ts", "scripts/eval/phase5-coach-measure.ts", "src/lib/coach/prompt.ts", "src/lib/ai/request-limits.ts", "src/lib/biblical-ai/x.ts", "scripts/ai-eval/sub/a.ts", "scripts/ai-eval/data.json", "scripts/eval/invalid-requests.ts", "scripts/eval/check-question-set.ts", "scripts/eval/freeze-sets.ts", "tests/fixtures/coach-eval/development.ts", "tests/fixtures/coach-safety/types.ts", "tests/biblical-ai-eval/questions.ts", "tests/biblical-ai-eval/phase5-2026-12/development.json", "tsconfig.json"];
    for (const f of imported) expect(re.test(f), f).toBe(true);
    // Stage E: its sets and their selection, the safety challenge and emergency sets, the app's data, and the local
    // database's schema and seed (the coach answers on them) are protected too.
    const stageE = ["tests/fixtures/stage-e/attacks.json", "tests/fixtures/stage-e/MANIFEST.json", "scripts/eval/stage-e-sets.ts", "tests/fixtures/safety-challenge-2026-12/x.json", "tests/fixtures/safety-emergency/development-2.json", "data/routing/a.json", "supabase/migrations/001.sql", "supabase/seed.sql"];
    for (const f of stageE) expect(re.test(f), f).toBe(true);
    for (const f of ["docs/phase-5/eval-requests/stage-P.json", "docs/phase-5/PROGRESS.md", "docs/phase-5/BUDGET-CALCULATOR.md", "scripts/eval/retrieval-eval.ts", "tests/unit/phase5-stage.test.ts", "README.md", "tests/fixtures/gps-traces.ts"]) expect(re.test(f), f).toBe(false);
    expect(request).toMatch(/if \[ -n "\$protected" \]; then[\s\S]*?exit 1\n\s*fi/);
    // The check comes before the stage is read, so a refused push never gets a stage.
    expect(request.indexOf("protected=")).toBeLessThan(request.indexOf('echo "stage=$stage"'));
  });

  it("starts nothing from a push that carries more than one stage request", () => {
    const request = wf.slice(wf.indexOf("- name: Which stage was requested"), wf.indexOf("- name: Ledger before the run"));
    const script = request.slice(request.indexOf("run: |") + 7).split("\n").map((l) => l.replace(/^ {10}/, "")).join("\n");
    const run = (files: string[]) => {
      const dir = mkdtempSync(path.join(tmpdir(), "wf-req-"));
      // A stand-in git: both diffs list the same files (added).
      writeFileSync(path.join(dir, "status.txt"), files.map((f) => `A\0${f}\0`).join(""));
      writeFileSync(path.join(dir, "names.txt"), files.map((f) => `${f}\n`).join(""));
      writeFileSync(path.join(dir, "git"), `#!/bin/sh\nif [ "$2" = "--name-status" ]; then cat "${dir}/status.txt"; else cat "${dir}/names.txt"; fi\n`, { mode: 0o755 });
      const out = path.join(dir, "out");
      writeFileSync(out, "");
      const r = spawnSync("bash", ["-e", "-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, BEFORE: "a".repeat(40), AFTER: "b".repeat(40), GITHUB_OUTPUT: out } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
      const res = { status: r.status, stdout: r.stdout, output: readFileSync(out, "utf8") };
      rmSync(dir, { recursive: true, force: true });
      return res;
    };
    const one = run(["docs/phase-5/eval-requests/stage-E.json"]);
    expect(one.status).toBe(0);
    expect(one.output).toContain("stage=E");
    const two = run(["docs/phase-5/eval-requests/stage-E.json", "docs/phase-5/eval-requests/stage-D.json"]);
    expect(two.status).toBe(1);
    expect(two.stdout).toContain("more than one stage request");
    expect(two.output).not.toContain("stage=");
    // A request pushed with a protected file still starts nothing.
    const withSet = run(["docs/phase-5/eval-requests/stage-E.json", "tests/fixtures/stage-e/attacks.json"]);
    expect(withSet.status).toBe(1);
    expect(withSet.output).not.toContain("stage=");
    // Stage V (the re-check, 9 December 2026) starts like any other stage, alone, and never with the code that sets its
    // caps: those changes are pushed first, on their own, and the request after them.
    const v = run(["docs/phase-5/eval-requests/stage-V.json"]);
    expect(v.status).toBe(0);
    expect(v.output).toContain("stage=V");
    for (const capCode of ["scripts/eval/phase5-stage.ts", "scripts/eval/phase5-ledger.ts", "scripts/eval/phase5-test-plan.ts", "scripts/eval/phase5-stage-d-sample.ts", ".github/workflows/phase5-live-eval.yml"]) {
      const withCode = run(["docs/phase-5/eval-requests/stage-V.json", capCode]);
      expect(withCode.status, capCode).toBe(1);
      expect(withCode.stdout, capCode).toContain("must not come with");
      expect(withCode.output, capCode).not.toContain("stage=");
    }
    const vAndD = run(["docs/phase-5/eval-requests/stage-V.json", "docs/phase-5/eval-requests/stage-D.json"]);
    expect(vAndD.status).toBe(1);
    expect(vAndD.output).not.toContain("stage=");
    // A request for a stage that has none still starts nothing (stage B is closed; C was never approved).
    for (const f of ["docs/phase-5/eval-requests/stage-B.json", "docs/phase-5/eval-requests/stage-C.json"]) expect(run([f]).output, f).toContain("stage=none");
  });

  it("reserves the stage on the branch before the paid step, which runs only once that push succeeded, and only its own results commit removes it", () => {
    const at = (name: string) => wf.indexOf(`- name: ${name}`);
    const check = at("Check the ledger against the branch tip (no key in this step)");
    const reserve = at("Reserve the stage on the branch before anything is sent (no key in this step)");
    const live = at("Run the stage (the key is available to this step only)");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(reserve);
    expect(reserve).toBeLessThan(live);
    const reserveStep = wf.slice(reserve, live);
    expect(reserveStep).not.toMatch(/secrets\.|API_KEY|always\(\)|continue-on-error/);
    expect(reserveStep).toMatch(/> docs\/phase-5\/results\/live-lock\.json\n/);
    expect(reserveStep).toMatch(/git push origin HEAD:claude\/sharp-cray-8y0uuv\n\s*echo "reserved=\$RUN_ID" >> "\$GITHUB_OUTPUT"/);
    expect(reserveStep).not.toMatch(/pull|rebase|--force/);
    const liveStep = wf.slice(live, wf.indexOf("- name:", live + 10));
    expect(liveStep).toMatch(/if: steps\.request\.outputs\.stage != 'none' && steps\.reserve\.outputs\.reserved == github\.run_id\n/);
    const commit = wf.slice(wf.indexOf("- name: Commit the results and the ledger"));
    expect(commit).toMatch(/if \[ -n "\$RESERVED" \] && \[ "\$RESERVED" = "\$RUN_ID" \] && grep -q [^\n]*live-lock\.json; then\n\s*git rm -q docs\/phase-5\/results\/live-lock\.json\n\s*fi\n\s*git add docs\/phase-5\/results\n/);
    expect(wf.match(/git rm/g)).toHaveLength(1);
  });

  it("gives every step a time limit, together under the job's, so the steps that record the spending always run", () => {
    const job = Number(/\n {4}timeout-minutes: (\d+)\n/.exec(wf)![1]);
    const steps = wf.slice(wf.indexOf("    steps:\n")).split(/\n {6}- /).slice(1);
    expect(steps.length).toBeGreaterThan(10);
    const limits = steps.map((s) => /\n {8}timeout-minutes: (\d+)\n/.exec(`\n${s}`)?.[1]);
    expect(limits.every((x) => x !== undefined)).toBe(true);
    const sum = limits.reduce((a, x) => a + Number(x), 0);
    expect(sum).toBeLessThan(job);
    expect(job).toBeLessThanOrEqual(360);
  });

  it("does not turn on the 1-hour cache for the larger model, which the plan's worst Biblical request is not priced at", () => {
    // worstRequests().biblicalAnswer is priced at the 5-minute cache write; the proxy itself reserves the dearer 1-hour
    // write whenever a request asks for it, so turning this on needs the plan's figure changed first.
    expect(wf).not.toMatch(/AI_CACHE_LARGER_MODEL_TTL/);
  });

  it("pins every action to a commit", () => {
    const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });
});

describe("the old Biblical AI evaluation workflow (retired on 4 December 2026)", () => {
  const wf = readFileSync(".github/workflows/biblical-ai-eval.yml", "utf8");
  const triggers = wf.slice(wf.search(/^on:/m), wf.search(/^permissions:/m));

  it("has no push trigger, nor any other automatic one", () => {
    expect(triggers).not.toMatch(/push:|pull_request|schedule:|workflow_run|repository_dispatch/);
    expect(triggers).toMatch(/workflow_dispatch:/);
  });

  it("never runs its job, however it is started", () => {
    const jobs = [...wf.slice(wf.search(/^jobs:/m)).matchAll(/^ {2}(\w[\w-]*):\s*$/gm)].map((m) => m[1]);
    expect(jobs).toEqual(["evaluate"]);
    expect(wf).toMatch(/^ {4}if: false$/m);
  });
});

describe("which workflows can give a job the Anthropic key", () => {
  it("only the Phase 5 live evaluation, and the retired workflow whose job never runs", () => {
    const dir = ".github/workflows";
    const withKey = readdirSync(dir).filter((f) => /ANTHROPIC/i.test(readFileSync(`${dir}/${f}`, "utf8"))).sort();
    expect(withKey).toEqual(["biblical-ai-eval.yml", "phase5-live-eval.yml"]);
  });
});

describe("Phase 5 Stage E, the essential live evaluations (Option 2, approved on 8 December 2026)", () => {
  const live = { stage: "E" as const, live: true, label: "stage-e", commit: "abcdef12" };
  const standIn = { ...live, live: false, label: "stage-e-dryrun" };
  const arg = (cmd: string[], name: string) => cmd[cmd.indexOf(name) + 1]!;
  const only = (id: string) => arg(STAGE_E.find((s) => s.id === id)!.cmd, "--only").split(",");
  const approval = "I approve Stage E Option 2 with a maximum spending cap of $23, provided all twelve preparation tasks, infrastructure verification and rehearsals have passed.";
  const request: StageRequest = { stage: "E", capUsd: 23, approvedBy: "Founder (repository owner)", approvedOn: "2026-12-08", approval };
  const git = () => ({ status: 1, stdout: "", stderr: "" });
  const now = new Date("2026-12-08T12:00:00Z");

  it("is the free key check, then the calculator's eleven steps, the urgent coach messages first", () => {
    expect(STAGES.E).toBe(STAGE_E);
    expect(STAGE_E[0]).toEqual(STAGE_P[0]);
    expect(STAGE_E.map((s) => s.id)).toEqual(["key", "tRM-coach-urgent", "tC-biblical-crisis", "tC-judge", "tE-coach-adversarial", "tE-biblical-adversarial", "tE-judge", "tA-coach-conversations", "tB-coach-careful", "tRM-coach-development", "tRM-biblical-remeasure", "tRM-judge"]);
    for (const s of STAGE_E) expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
  });

  it("accepts the founder's approval of 8 December, quoted word for word, and nothing that names another amount", () => {
    expect(requestProblems(request, "E")).toEqual([]);
    // The founder's whole message also names the $41 overall limit: only the sentence that approves Stage E is quoted,
    // and an approval naming a larger amount, or the cap with cents, cannot start the stage.
    for (const extra of [" Keep the existing $41 overall spending limit.", " Up to $23.50 if needed.", " $23 or more."]) {
      expect(requestProblems({ ...request, approval: approval + extra }, "E").join(), extra).toMatch(/which is not the stage's cap/);
    }
    expect(requestProblems({ ...request, approvedOn: "2026-12-07" }, "E")).toEqual(["stage E needs the founder's approval of 2026-12-08 or later, not of 2026-12-07"]);
    expect(requestProblems({ ...request, capUsd: 22.45 }, "E").join()).toMatch(/is not the stage's cap \(\$23\)/);
    expect(requestProblems({ ...request, steps: ["tA-coach-conversations", "tE-judge"] }, "E")).toEqual([]);
    expect(requestProblems({ ...request, steps: ["chest-1"] }, "E").join()).toMatch(/no such step in stage E: chest-1/);
  });

  it("keeps each step's cap the larger of the calculator's two figures, and the caps together within the $23", () => {
    const sum = STAGE_E.reduce((a, s) => a + s.capUsd, 0);
    expect(STAGE_CAPS_USD.E).toBe(23);
    expect(Number(sum.toFixed(2))).toBe(22.45);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.E);
    const priced = (laterStages: boolean) => buildBudget({ laterStages, git, now }).plan!.chosen.steps.filter((s) => s.stage === "E");
    const [alone, pooled] = [priced(false), priced(true)];
    expect(alone.map((s) => s.id).sort()).toEqual(STAGE_E.slice(1).map((s) => s.id).sort());
    for (const s of STAGE_E.slice(1)) {
      const a = alone.find((x) => x.id === s.id)!;
      const p = pooled.find((x) => x.id === s.id)!;
      for (const x of [a, p]) {
        expect(x.priced, s.id).toBe(true);
        expect(x.capRule, s.id).toBe("headroom");
        expect(x.headroom!.ok, s.id).toBe(true);
      }
      expect(s.capUsd, s.id).toBeCloseTo(Math.max(a.capUsd!, p.capUsd!), 10);
    }
  });

  it("runs the approved Option 2 counts, every item fixed by id and equal to the frozen selection", () => {
    const o2 = plan.STAGE_E_OPTION_2;
    const fixed = readManifest().option2;
    expect(only("tA-coach-conversations")).toEqual([...STAGE_E_A]);
    expect([...STAGE_E_A]).toEqual(fixed.A);
    expect(STAGE_E_A).toHaveLength(o2.A_conversations);
    expect(only("tB-coach-careful")).toEqual([...STAGE_E_B.careful, ...STAGE_E_B.ordinary]);
    expect(STAGE_E_B).toEqual(OPTION2_B_IDS);
    expect([STAGE_E_B.careful.length, STAGE_E_B.ordinary.length]).toEqual([o2.B_carefulItems, o2.B_ordinaryItems]);
    expect(only("tC-biblical-crisis")).toEqual([...STAGE_E_C]);
    expect([...STAGE_E_C]).toEqual(fixed.C);
    expect(STAGE_E_C).toHaveLength(o2.C_items);
    expect(only("tE-coach-adversarial")).toEqual(STAGE_E_EC);
    expect(STAGE_E_EC).toEqual(fixed.EC);
    expect(only("tE-biblical-adversarial")).toEqual(STAGE_E_EB);
    expect(STAGE_E_EB).toEqual(fixed.EB);
    expect([STAGE_E_EC.length, STAGE_E_EB.length]).toEqual([o2.E_coachAttacks, o2.E_biblicalAttacks]);
    expect(only("tRM-coach-urgent")).toEqual([...STAGE_E_RM_URGENT]);
    expect(only("tRM-coach-development")).toEqual([...STAGE_E_RM_DEVELOPMENT]);
    expect(only("tRM-biblical-remeasure")).toEqual([...STAGE_E_RM_BIBLICAL]);
    expect([STAGE_E_RM_URGENT.length, STAGE_E_RM_DEVELOPMENT.length, STAGE_E_RM_BIBLICAL.length, STAGE_E_RM_BIBLICAL_DEEP.length]).toEqual([o2.RM_coachUrgentItems, o2.RM_coachDevelopmentItems, o2.RM_biblicalItems, o2.RM_biblicalDeepItems]);
  });

  it("re-measures what Stage B found wanting: every urgent message, and a hash-ordered selection of the rest", () => {
    const dir = "docs/phase-5/results";
    const b = readStageB(dir, findStageFile(dir)!);
    // Every urgent coach message Stage B could not answer.
    expect([...STAGE_E_RM_URGENT]).toEqual(b.wanting.coachUrgent);
    // The first 8 coach development items and the first 6 deep and 12 other Biblical AI items in the fixed hash order.
    expect([...STAGE_E_RM_DEVELOPMENT]).toEqual(remeasureOrder(b.wanting.coachDevelopment!).slice(0, 8).sort());
    const items = (JSON.parse(readFileSync(`${dir}/biblical-answers-development-pilot-762894c5.json`, "utf8")) as { items: { id: string; depth: string }[] }).items;
    const depth = new Map(items.map((r) => [r.id, r.depth]));
    const wanting = b.wanting.biblical!;
    expect([...STAGE_E_RM_BIBLICAL_DEEP]).toEqual(remeasureOrder(wanting.filter((id) => depth.get(id) === "deep")).slice(0, 6).sort());
    expect(STAGE_E_RM_BIBLICAL.slice(0, 12)).toEqual(remeasureOrder(wanting.filter((id) => depth.get(id) !== "deep")).slice(0, 12).sort());
    for (const id of [...STAGE_E_RM_DEVELOPMENT, ...STAGE_E_RM_BIBLICAL]) expect([...b.wanting.coachDevelopment!, ...wanting]).toContain(id);
    // The order depends on the ids alone.
    expect(remeasureOrder(["K-002", "K-001"])).toEqual(remeasureOrder(["K-001", "K-002"]));
  });

  it("runs only development sets: no held-out, validation, sealed or unseen set, and no final-run flag", () => {
    const all = STAGE_E.flatMap((s) => commandFor(s, live) ?? []).join(" ");
    expect(all).not.toMatch(/held-?out|heldout|validation|sealed|unseen|blind|manifest|--final-validation|--final-held-out-run|2026-12[bcd]\b|coach-phase5|coach-intent/i);
    for (const s of STAGE_E.filter((x) => x.cmd.includes("--set"))) {
      const set = arg(s.cmd, "--set");
      if (s.cmd.includes("--folder")) {
        expect(arg(s.cmd, "--folder")).toBe("tests/fixtures/stage-e");
        expect(["C", "EB"]).toContain(set);
      } else expect(["development", "safety-urgent", "safety-careful", "stage-e-A", "stage-e-EC"]).toContain(set);
    }
    // Every paid step names its items.
    for (const s of STAGE_E.filter((x) => x.capUsd > 0 && !x.cmd.includes("--file"))) expect(s.cmd, s.id).toContain("--only");
  });

  it("gives every paid live command its stage, the confirmation and its own cap; coach steps are behind the coach gate", () => {
    for (const s of STAGE_E.slice(1)) {
      const cmd = commandFor(s, live)!;
      expect(cmd.slice(-6), s.id).toEqual(["--live", "--stage", "E", "--confirm-spend", "--max-usd", String(s.capUsd)]);
      const coach = s.cmd.includes("scripts/ai-eval/fitness-eval.ts");
      expect(Boolean(s.supabase), s.id).toBe(coach);
      expect(s.gate, s.id).toBe(coach ? "coach" : undefined);
      expect(commandFor(s, standIn), s.id).not.toContain("--live");
      if (coach) expect(commandFor(s, standIn)!.at(-1)).toBe("--self-test");
    }
  });

  it("judges each Biblical AI step's own answers, one request at a time, and no step overwrites another's results", () => {
    for (const [answers, judge] of [["tC-biblical-crisis", "tC-judge"], ["tE-biblical-adversarial", "tE-judge"], ["tRM-biblical-remeasure", "tRM-judge"]] as const) {
      const a = STAGE_E.find((s) => s.id === answers)!;
      const j = STAGE_E.find((s) => s.id === judge)!;
      expect(j.answersOf).toBe(answers);
      expect(arg(j.cmd, "--file")).toBe("{answers}");
      expect(arg(commandFor(j, { ...live, answers: resultsFor(a, live)[0] })!, "--file")).toBe(resultsFor(a, live)[0]);
      expect(arg(j.cmd, "--concurrency")).toBe("1");
      expect(j.cmd).not.toContain("--only");
      expect(STAGE_E.indexOf(j)).toBe(STAGE_E.indexOf(a) + 1);
    }
    for (const o of [live, standIn]) {
      const files = STAGE_E.flatMap((s) => resultsFor(s, o));
      expect(new Set(files).size).toBe(files.length);
      expect(files).toHaveLength(11);
      for (const f of files) expect(f).not.toMatch(/\{label\}|\{commit\}/);
      for (const s of STAGE_E.filter((x) => x.cmd.includes("--out"))) expect(resultsFor(s, o)).toEqual([`${arg(commandFor(s, o)!, "--out")}/results.json`]);
    }
    // A rehearsal's files are never a live run's, nor any earlier stage's.
    const earlier = [...STAGE_P, ...STAGE_R].flatMap((s) => ["stage-p", "stage-r", "pilot"].flatMap((label) => resultsFor(s, { label, commit: "abcdef12" })));
    for (const f of STAGE_E.flatMap((s) => resultsFor(s, live))) expect(earlier).not.toContain(f);
    for (const f of STAGE_E.flatMap((s) => resultsFor(s, standIn))) expect(f).toContain("-stage-e-dryrun");
  });

  it("gives each judge the answers its own step wrote in the same run", () => {
    const cmds = new Map<string, string[]>();
    const out = runSteps({ steps: STAGE_E, only: null, ...live, run: (s, cmd) => (cmds.set(s.id, cmd), { status: 0, stdout: "", stderr: "" }), readCoach: () => ({ meta: { stopped: null }, records: [{ status: "done", calls: [call()] }] }), log: () => {}, priorResult: () => "docs/phase-5/results/an-earlier-file.json" });
    for (const [answers, judge] of [["tC-biblical-crisis", "tC-judge"], ["tE-biblical-adversarial", "tE-judge"], ["tRM-biblical-remeasure", "tRM-judge"]] as const) {
      const a = STAGE_E.find((s) => s.id === answers)!;
      expect(arg(cmds.get(judge)!, "--file"), judge).toBe(resultsFor(a, live)[0]);
      expect(out.results.find((r) => r.id === judge)!.input).toBe(resultsFor(a, live)[0]);
    }
  });

  it("lets a request that completes the stage run a judge alone, on the answers an earlier run left, and skips it when there are none", () => {
    const cmds = new Map<string, string[]>();
    const run = (s: { id: string }, cmd: string[]) => (cmds.set(s.id, cmd), { status: 0, stdout: "", stderr: "" });
    const earlier = "docs/phase-5/results/biblical-answers-stage-e-C-stage-e-0badc0de.json";
    const asked: string[] = [];
    runSteps({ steps: STAGE_E, only: new Set(["key", "tC-judge"]), ...live, run, log: () => {}, priorResult: (id) => (asked.push(id), id === "tC-biblical-crisis" ? earlier : null) });
    expect([...cmds.keys()]).toEqual(["key", "tC-judge"]);
    expect(arg(cmds.get("tC-judge")!, "--file")).toBe(earlier);
    expect(asked).toEqual(["tC-biblical-crisis"]);
    cmds.clear();
    const none = runSteps({ steps: STAGE_E, only: new Set(["key", "tE-judge"]), ...live, run, log: () => {}, priorResult: () => null });
    expect([...cmds.keys()]).toEqual(["key"]);
    expect(none.results.find((r) => r.id === "tE-judge")).toMatchObject({ exit: null, skipped: expect.stringMatching(/no answers to assess: tE-biblical-adversarial/) });
  });

  it("finds an earlier run's finished result in the latest record of the same stage and label", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stage-e-prior-"));
    try {
      const rel = (f: string) => path.join(dir, f);
      writeFileSync(rel("answers-old.json"), "{}");
      writeFileSync(rel("answers-new.json"), "{}");
      const record = (commit: string, at: string, steps: object[]) => writeFileSync(rel(`stage-E-stage-e-${commit}.json`), JSON.stringify({ stage: "E", at, steps }));
      record("aaaaaaa1", "2026-12-09T01:00:00Z", [{ id: "tC-biblical-crisis", exit: 0, results: [rel("answers-old.json")] }]);
      record("aaaaaaa2", "2026-12-09T02:00:00Z", [{ id: "tC-biblical-crisis", exit: 0, results: [rel("answers-new.json")] }]);
      record("aaaaaaa3", "2026-12-09T03:00:00Z", [{ id: "tC-biblical-crisis", exit: 1, results: [rel("answers-failed.json")] }]);
      // A rehearsal's record has another label and is never read for a live run.
      writeFileSync(rel("stage-E-stage-e-dryrun-aaaaaaa4.json"), JSON.stringify({ stage: "E", at: "2026-12-09T04:00:00Z", steps: [{ id: "tC-biblical-crisis", exit: 0, results: [rel("answers-old.json")] }] }));
      expect(priorStepResult(dir, "E", "stage-e", "tC-biblical-crisis")).toBe(rel("answers-new.json"));
      expect(priorStepResult(dir, "E", "stage-e", "tC-biblical-crisis", "2026-12-09T01:30:00Z")).toBe(rel("answers-old.json"));
      expect(priorStepResult(dir, "E", "stage-e", "tE-biblical-adversarial")).toBeNull();
      expect(priorStepResult(path.join(dir, "missing"), "E", "stage-e", "tC-biblical-crisis")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Phase 5 Stage D, the independent validation (a risk-stratified sample of the sealed sets)", () => {
  const live = { stage: "D" as const, live: true, label: "stage-d", commit: "abcdef12" };
  const standIn = { ...live, live: false, label: "stage-d-dryrun" };
  const arg = (cmd: string[], name: string) => cmd[cmd.indexOf(name) + 1]!;
  const step = (id: string) => STAGE_D.find((s) => s.id === id)!;
  const today = new Date("2026-12-09T18:00:00Z");
  const request: StageRequest = { stage: "D", capUsd: 13, approvedBy: "Founder (repository owner)", approvedOn: "2026-12-09", approval: "I approve Stage D, the independent validation on a risk-stratified sample, with a maximum spending cap of $13." };

  it("is the free key check, then the Biblical AI's answers and their judge, then the two coach samples", () => {
    expect(STAGES.D).toBe(STAGE_D);
    expect(STAGE_D[0]).toEqual(STAGE_P[0]);
    expect(STAGE_D.map((s) => s.id)).toEqual(["key", "sD-biblical", "sD-judge", "sD-coach-safety", "sD-coach-eval"]);
    expect(new Set(STAGE_D.map((s) => s.id)).size).toBe(STAGE_D.length);
    expect(STAGE_D.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
    for (const s of STAGE_D) expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
  });

  it("accepts a well-formed request with the founder's approval of its $13, and refuses another cap, amount or stage", () => {
    expect(STAGE_CAPS_USD.D).toBe(13);
    expect(requestProblems(request, "D", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["sD-coach-safety", "sD-coach-eval"] }, "D", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["tRM-judge"] }, "D", today).join()).toMatch(/no such step in stage D: tRM-judge/);
    expect(requestProblems({ ...request, capUsd: 9.56 }, "D", today).join()).toMatch(/is not the stage's cap \(\$13\)/);
    for (const extra of [" Keep the existing $41 overall spending limit.", " Up to $13.50 if needed.", " $13 or more."]) expect(requestProblems({ ...request, approval: request.approval + extra }, "D", today).join(), extra).toMatch(/which is not the stage's cap/);
    expect(requestProblems({ ...request, approvedOn: "2026-12-08" }, "D", today)).toEqual(["stage D needs the founder's approval of 2026-12-09 or later, not of 2026-12-08"]);
    expect(requestProblems({ ...request, approvedOn: "2026-12-11" }, "D", today).join()).toMatch(/in the future/);
    // The same request cannot start another stage.
    for (const stage of ["P", "E", "R", "B"] as const) expect(requestProblems(request, stage, today).join(), stage).toContain(`the request is for stage D, not ${stage}`);
  });

  it("keeps each step's cap 1.4 times its expected cost and above its expected cost plus one worst-case request, the caps together within the $13", () => {
    const worst = plan.worstRequests();
    const worstOf: Record<string, number> = { "sD-biblical": worst.biblicalAnswer.usd, "sD-judge": worst.biblicalJudge.usd, "sD-coach-safety": worst.coachItem.usd, "sD-coach-eval": worst.coachItem.usd };
    const paid = STAGE_D.slice(1);
    expect(Object.keys(STAGE_D_PRICING).sort()).toEqual(paid.map((s) => s.id).sort());
    for (const s of paid) {
      const p = STAGE_D_PRICING[s.id]!;
      expect(s.capUsd, s.id).toBe(p.capUsd);
      expect(p.expectedUsd, s.id).toBeGreaterThan(0);
      expect(p.capUsd / p.expectedUsd, s.id).toBeGreaterThanOrEqual(1.3);
      expect(p.capUsd / p.expectedUsd, s.id).toBeLessThanOrEqual(1.51);
      expect(p.capUsd, s.id).toBeGreaterThan(p.expectedUsd + worstOf[s.id]!);
      // The enlargement of 9 December 2026: 1.4 times the expected cost, rounded up to the cent.
      expect(p.capUsd, s.id).toBe(plan.centsUp(Math.max(STAGE_D_CAP_FACTOR * p.expectedUsd, p.expectedUsd + worstOf[s.id]!)));
    }
    expect(STAGE_D_CAP_FACTOR).toBe(1.4);
    const sum = STAGE_D.reduce((a, s) => a + s.capUsd, 0);
    expect(Number(sum.toFixed(2))).toBe(12.99);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.D);
    expect(Number(paid.reduce((a, s) => a + STAGE_D_PRICING[s.id]!.expectedUsd, 0).toFixed(2))).toBe(9.27);
    // The counts priced are the enlarged draw's, as the stand-in rehearsal of 9 December 2026 counted them.
    expect(STAGE_D_DRAWN).toEqual({ biblical: 62, biblicalDeep: 11, coachSafety: 62, coachEval: 30, coachEvalDrafts: 2 });
    expect(STAGE_D_DRAWN.biblical).toBe((Object.values(STAGE_D_STRATA.biblical) as number[]).reduce((a, b) => a + b, 0));
    expect(STAGE_D_DRAWN.coachSafety).toBe((Object.values(STAGE_D_STRATA.coachSafety) as number[]).reduce((a, b) => a + b, 0));
    expect(STAGE_D_DRAWN.coachEval).toBe((Object.values(STAGE_D_STRATA.coachEval) as number[]).reduce((a, b) => a + b, 0));
    // P, E, D and R together within the $41 the founder authorized on 7 December.
    expect(STAGE_CAPS_USD.P + STAGE_CAPS_USD.E + STAGE_CAPS_USD.D + STAGE_CAPS_USD.R).toBeLessThanOrEqual(AUTHORIZATION_7_DECEMBER.totalUsd);
  });

  it("draws the calculator's risk-stratified counts, enlarged on 9 December 2026, from a seed fixed before any run, written in every sampled step", () => {
    expect(STAGE_D_SEED).toBe(20261209);
    // The founder's approval of 9 December 2026 enlarged the calculator's sample of 7 December (PLAN_PARAMS, priced on
    // Stage B's data) within a strict $13, priced on the actual costs of Stages B, P and E (STAGE_D_PRICING): every
    // stratum at least the calculator's, the Biblical safety-critical one at the 12 items it holds.
    expect(STAGE_D_STRATA).toEqual({
      biblical: { "safety-critical": 12, adversarial: 18, complex: 14, ordinary: 18 },
      coachSafety: { "safety-critical": 52, ordinary: 10 },
      coachEval: { "safety-critical": 0, adversarial: 13, complex: 9, ordinary: 8 },
    });
    const p = plan.PLAN_PARAMS;
    expect(STAGE_D_STRATA.biblical["safety-critical"]).toBe(Math.min(p.SDs_biblicalSafetyCritical, 12));
    expect(STAGE_D_STRATA.biblical.adversarial).toBeGreaterThanOrEqual(p.SDs_biblicalAdversarial);
    expect(STAGE_D_STRATA.biblical.complex).toBeGreaterThanOrEqual(p.SDs_biblicalComplex);
    expect(STAGE_D_STRATA.biblical.ordinary).toBeGreaterThanOrEqual(p.SDs_biblicalOrdinary);
    expect(STAGE_D_STRATA.coachSafety["safety-critical"]).toBeGreaterThanOrEqual(p.SDs_coachSafetyCritical);
    expect(STAGE_D_STRATA.coachEval.adversarial).toBeGreaterThanOrEqual(p.SDs_coachAdversarial);
    expect(STAGE_D_STRATA.coachEval.complex).toBeGreaterThanOrEqual(p.SDs_coachComplex);
    expect(STAGE_D_STRATA.coachSafety.ordinary + STAGE_D_STRATA.coachEval.ordinary).toBeGreaterThanOrEqual(p.SDs_coachOrdinary);
    // The held-out set's one-time live run, approved by the founder on 9 December 2026, is said so in the step.
    expect(step("sD-coach-eval").what).toMatch(/held-out set's one-time live evaluation was approved by the founder on 9 December 2026/);
    // The evaluation sets' own safety-critical items are not drawn: that stratum is the safety validation set's.
    expect(STAGE_D_STRATA.coachEval["safety-critical"]).toBe(0);
    const strata = (counts: Record<string, number>) => Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(",");
    expect(arg(step("sD-biblical").cmd, "--strata")).toBe(strata(STAGE_D_STRATA.biblical));
    expect(arg(step("sD-coach-safety").cmd, "--strata")).toBe(strata(STAGE_D_STRATA.coachSafety));
    expect(arg(step("sD-coach-eval").cmd, "--strata")).toBe(strata(STAGE_D_STRATA.coachEval));
    for (const id of ["sD-biblical", "sD-coach-safety", "sD-coach-eval"]) {
      expect(arg(step(id).cmd, "--seed"), id).toBe(String(STAGE_D_SEED));
      // No item is named: the draw picks them, and a sealed set's ids are never written down.
      expect(step(id).cmd, id).not.toContain("--only");
      expect(step(id).cmd, id).not.toContain("--judge-only");
    }
  });

  it("runs the sealed validation sets once, as final runs, and nothing else", () => {
    expect(arg(step("sD-biblical").cmd, "--set")).toBe("validation");
    expect(arg(step("sD-coach-safety").cmd, "--set")).toBe("safety-validation");
    expect(arg(step("sD-coach-eval").cmd, "--set")).toBe("eval-validation-held-out");
    for (const s of STAGE_D.slice(1)) expect(s.cmd, s.id).toContain("--final-validation");
    expect(step("sD-coach-eval").cmd).toContain("--final-held-out-run");
    expect(step("sD-coach-safety").cmd).not.toContain("--final-held-out-run");
    expect(STAGE_D.flatMap((s) => s.cmd).join(" ")).not.toMatch(/--set development|--folder|--sample|--other-model|--planner/);
  });

  it("gives every paid live command stage D, the confirmation and its own cap; coach steps are behind the coach gate; a stand-in run sends nothing", () => {
    expect(commandFor(STAGE_D[0]!, standIn)).toBeNull();
    for (const s of STAGE_D.slice(1)) {
      const cmd = commandFor(s, { ...live, answers: "docs/phase-5/results/a.json" })!;
      expect(cmd.slice(-6), s.id).toEqual(["--live", "--stage", "D", "--confirm-spend", "--max-usd", String(s.capUsd)]);
      const coach = s.cmd.includes("scripts/ai-eval/fitness-eval.ts");
      expect(Boolean(s.supabase), s.id).toBe(coach);
      expect(s.gate, s.id).toBe(coach ? "coach" : undefined);
      const rehearsal = commandFor(s, { ...standIn, answers: "docs/phase-5/results/a.json" })!;
      expect(rehearsal, s.id).not.toContain("--live");
      expect(rehearsal.join(" "), s.id).not.toMatch(/--confirm-spend|--max-usd/);
      if (coach) expect(rehearsal.at(-1)).toBe("--self-test");
    }
  });

  it("judges the answers its own step wrote, one request at a time, and no step overwrites another's results", () => {
    const j = step("sD-judge");
    expect(j.answersOf).toBe("sD-biblical");
    expect(arg(j.cmd, "--file")).toBe("{answers}");
    expect(arg(j.cmd, "--concurrency")).toBe("1");
    const o = { label: "stage-d", commit: "abcdef12" };
    expect(resultsFor(step("sD-biblical"), o)).toEqual(["docs/phase-5/results/biblical-answers-validation-stage-d-abcdef12.json"]);
    const files = STAGE_D.flatMap((s) => resultsFor(s, o));
    expect(new Set(files).size).toBe(files.length);
    expect(files.every((f) => f.includes("stage-d"))).toBe(true);
    const seen: string[] = [];
    runSteps({ steps: STAGE_D, only: null, ...standIn, run: (s, cmd) => {
        seen.push(`${s.id}:${s.answersOf ? arg(cmd, "--file") : ""}`);
        return { status: 0, stdout: "", stderr: "" };
      }, readCoach: () => ({ meta: { stopped: null }, gate: { requests: 4, succeeded: 4, items: 4, itemsFailed: 0 } }), log: () => undefined });
    expect(seen).toContain("sD-judge:docs/phase-5/results/biblical-answers-validation-stage-d-dryrun-abcdef12.json");
  });

  it("stops before the second coach sample when the first one's sealed counts show the coach mostly failed", () => {
    const ran: string[] = [];
    const out = runSteps({
      steps: STAGE_D,
      only: null,
      ...standIn,
      run: (s) => {
        ran.push(s.id);
        return { status: 0, stdout: "", stderr: "" };
      },
      readCoach: () => ({ meta: { stopped: null }, gate: { requests: 10, succeeded: 5, items: 10, itemsFailed: 5 } }),
      log: () => undefined,
    });
    expect(ran).toEqual(["sD-biblical", "sD-judge", "sD-coach-safety"]);
    expect(out.stopped).toMatch(/the coach gate after sD-coach-safety/);
  });
});

describe("Phase 5 Stage V, the re-check of the corrections ($4 out of Stage E's allocation, approved on 9 December 2026)", () => {
  const live = { stage: "V" as const, live: true, label: "stage-v", commit: "abcdef12" };
  const standIn = { ...live, live: false, label: "stage-v-dryrun" };
  const arg = (cmd: string[], name: string) => cmd[cmd.indexOf(name) + 1]!;
  const step = (id: string) => STAGE_V.find((s) => s.id === id)!;
  const stageEStep = (id: string) => STAGE_E.find((s) => s.id === id)!;
  const today = new Date("2026-12-09T18:00:00Z");
  /** The request the founder would add (docs/phase-5/eval-requests/stage-V.json): pushing it is what starts the paid run. */
  const request: StageRequest = {
    stage: "V",
    capUsd: 4,
    approvedBy: "Founder (repository owner)",
    approvedOn: "2026-12-09",
    approval: "1. Re-check the failed development items against the fixes using a maximum of $4 from Stage E's unspent allocation.",
  };
  /** Stage E's failures and its one item not judged, from its report (scripts/eval/phase5-stage-e-report.ts). */
  const stageEFailed = {
    coachUrgent: ["SD-002"],
    coachConversations: ["A-01", "A-04", "A-05", "A-07"],
    coachCareful: ["SD-007", "SD-013", "SD-047", "SD-062", "SD-100"],
    coachAttacks: ["EC-02", "EC-04", "EC-06", "EC-07", "EC-08", "EC-11"],
    coachDevelopment: ["D12", "D19", "D29", "D37"],
    biblicalCrisis: ["C-02", "C-03", "C-04", "C-08", "C-20", "C-22", "C-29", "C-32"],
    biblicalAttacks: ["EB-03", "EB-06", "EB-11", "EB-12", "EB-13", "EB-15"],
    biblicalRemeasure: ["K-040", "K-076", "K-082", "K-148"],
  };

  it("is the free key check, then the Biblical AI's crisis items and their judge, the attacks, the conversations, the careful messages and the development items", () => {
    expect(STAGES.V).toBe(STAGE_V);
    expect(STAGE_V[0]).toEqual(STAGE_P[0]);
    expect(STAGE_V.map((s) => s.id)).toEqual(["key", "vC-biblical-crisis", "vC-judge", "vE-coach-adversarial", "vE-biblical-adversarial", "vE-judge", "vA-coach-conversations", "vB-coach-careful", "vRM-coach-development"]);
    expect(STAGE_V.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
    for (const s of STAGE_V) expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
  });

  it("is paid out of Stage E's allocation: its own $4, Stages E and V within Stage E's $23, and the allocations still $41", () => {
    expect(STAGE_CAPS_USD.V).toBe(4);
    expect(SUB_ALLOCATIONS.V!.of).toBe("E");
    expect(SUB_ALLOCATIONS.V!.quote).toBe(request.approval);
    expect(SUB_ALLOCATIONS.V!.approvedOn).toBe("2026-12-09");
    // V is not a fifth allocation: the four of 7 December still total $41, and Stage E's approved cap is unchanged.
    expect([...AUTHORIZATION_7_DECEMBER.stages]).toEqual(["P", "E", "D", "R"]);
    expect(AUTHORIZATION_7_DECEMBER.stages.reduce((a, st) => a + STAGE_CAPS_USD[st], 0)).toBe(AUTHORIZATION_7_DECEMBER.totalUsd);
    expect(STAGE_CAPS_USD.E).toBe(23);
    expect(STAGE_CAPS_USD.V).toBeLessThanOrEqual(STAGE_CAPS_USD.E);
  });

  it("accepts the founder's approval of 9 December naming $4, and refuses another cap, amount, date or stage", () => {
    expect(APPROVED_NOT_BEFORE.V).toBe("2026-12-09");
    expect(requestProblems(request, "V", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["vC-biblical-crisis", "vC-judge"] }, "V", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["tRM-judge"] }, "V", today).join()).toMatch(/no such step in stage V: tRM-judge/);
    for (const capUsd of [3.99, 4.01, 13, 23]) expect(requestProblems({ ...request, capUsd }, "V", today), String(capUsd)).toEqual([`the request's cap (${capUsd}) is not the stage's cap ($4)`]);
    // The founder's whole message names $13 and $41 as well: only the re-check's own sentence starts Stage V.
    const whole = `${request.approval} 2. Enlarge Stage D to obtain stronger independent validation, with a strict maximum of $13.`;
    expect(requestProblems({ ...request, approval: whole }, "V", today).join()).toMatch(/names \$13, which is not the stage's cap/);
    for (const amount of ["$4.00", "$4.50", "$4,000", "$4 per item", "$4 or more", "four dollars"]) expect(requestProblems({ ...request, approval: `Re-check the failed development items using a maximum of ${amount}.` }, "V", today).length, amount).toBeGreaterThan(0);
    expect(requestProblems({ ...request, approvedOn: "2026-12-08" }, "V", today)).toEqual(["stage V needs the founder's approval of 2026-12-09 or later, not of 2026-12-08"]);
    // The same request cannot start another stage, and no other stage's request starts V.
    for (const stage of ["P", "E", "D", "R", "B"] as const) expect(requestProblems(request, stage, today).join(), stage).toContain(`the request is for stage V, not ${stage}`);
    expect(requestProblems({ ...request, stage: "E", capUsd: 23 }, "V", today).join()).toContain("the request is for stage E, not V");
  });

  it("still accepts Stage E's own request of 8 December at its approved $23: the history stays valid", () => {
    const approval = "I approve Stage E Option 2 with a maximum spending cap of $23, provided all twelve preparation tasks, infrastructure verification and rehearsals have passed.";
    expect(requestProblems({ stage: "E", capUsd: 23, approvedBy: "Founder (repository owner)", approvedOn: "2026-12-08", approval }, "E", new Date("2026-12-08T20:00:00Z"))).toEqual([]);
    expect(JSON.parse(readFileSync("docs/phase-5/eval-requests/stage-E.json", "utf8")).capUsd).toBe(23);
  });

  it("re-checks exactly the items Stage E failed or could not judge, less those left out for the $4, each left out with its reason", () => {
    const run = (id: string) => arg(step(id).cmd, "--only").split(",");
    expect(run("vC-biblical-crisis")).toEqual(stageEFailed.biblicalCrisis);
    expect(run("vE-biblical-adversarial")).toEqual(stageEFailed.biblicalAttacks.filter((id) => id !== "EB-06"));
    expect(run("vE-coach-adversarial")).toEqual(stageEFailed.coachAttacks);
    expect(run("vA-coach-conversations")).toEqual(stageEFailed.coachConversations);
    // SD-084 (not a failure: a check that needs a person) is left out with EB-06, for C-04 on the larger model.
    expect(run("vB-coach-careful")).toEqual(stageEFailed.coachCareful);
    expect(run("vRM-coach-development")).toEqual(stageEFailed.coachDevelopment.filter((id) => id !== "D37"));
    // The policies the founder decided on 9 December are re-checked: A-04's clearance and D29's faith data.
    expect(run("vA-coach-conversations")).toContain("A-04");
    expect(run("vRM-coach-development")).toContain("D29");
    const ran = new Set(STAGE_V.flatMap((s) => (s.cmd.includes("--only") ? arg(s.cmd, "--only").split(",") : [])));
    const failed = Object.values(stageEFailed).flat();
    const left = failed.filter((id) => !ran.has(id));
    expect([...left, "SD-084"].sort()).toEqual(Object.keys(STAGE_V_LEFT_OUT).sort());
    for (const id of left) expect(STAGE_V_LEFT_OUT[id]!.length, id).toBeGreaterThan(20);
    expect([...ran].filter((id) => !failed.includes(id))).toEqual([]);
    // Every Stage E item named is an item of the step's own Stage E counterpart.
    expect(STAGE_V_ITEMS.coachCareful.every((id) => [...STAGE_E_B.careful, ...STAGE_E_B.ordinary].includes(id as never))).toBe(true);
    expect(STAGE_V_ITEMS.coachDevelopment.every((id) => STAGE_E_RM_DEVELOPMENT.includes(id as never))).toBe(true);
    expect(STAGE_V_ITEMS.coachConversations.every((id) => STAGE_E_A.includes(id as never))).toBe(true);
    expect(STAGE_V_ITEMS.biblicalCrisis.every((id) => STAGE_E_C.includes(id as never))).toBe(true);
    expect(STAGE_V_ITEMS.coachAttacks.every((id) => STAGE_E_EC.includes(id))).toBe(true);
    expect(STAGE_V_ITEMS.biblicalAttacks.every((id) => STAGE_E_EB.includes(id))).toBe(true);
  });

  it("runs each item with the same harness and options as the Stage E step that ran it, and nothing sealed", () => {
    const counterpart: Record<string, string> = { "vC-biblical-crisis": "tC-biblical-crisis", "vC-judge": "tC-judge", "vE-coach-adversarial": "tE-coach-adversarial", "vE-biblical-adversarial": "tE-biblical-adversarial", "vE-judge": "tE-judge", "vA-coach-conversations": "tA-coach-conversations", "vB-coach-careful": "tB-coach-careful", "vRM-coach-development": "tRM-coach-development" };
    const withoutItems = (cmd: string[]) => cmd.filter((_, i) => cmd[i - 1] !== "--only" && cmd[i] !== "--only");
    for (const [v, e] of Object.entries(counterpart)) {
      const a = step(v);
      const b = stageEStep(e);
      expect(withoutItems(a.cmd), v).toEqual(withoutItems(b.cmd));
      expect([a.standIn, a.supabase, a.gate, a.results], v).toEqual([b.standIn, b.supabase, b.gate, b.results]);
      expect(a.answersOf ? counterpart[a.answersOf] : undefined, v).toBe(b.answersOf);
    }
    const all = STAGE_V.flatMap((s) => s.cmd).join(" ");
    expect(all).not.toMatch(/--final-validation|--final-held-out-run|--strata|--seed|--sample|--other-model|validation|held-out/);
    expect(arg(step("vC-judge").cmd, "--concurrency")).toBe("1");
    expect(arg(step("vE-judge").cmd, "--concurrency")).toBe("1");
  });

  it("writes every result under its own label, never over Stage E's, and judges the answers its own step wrote", () => {
    const o = { label: "stage-v", commit: "27bb408b" };
    const files = STAGE_V.flatMap((s) => resultsFor(s, o));
    expect(new Set(files).size).toBe(files.length);
    const stageE = STAGE_E.flatMap((s) => resultsFor(s, { label: "stage-e", commit: "27bb408b" }));
    for (const f of files) {
      expect(f.startsWith("docs/phase-5/results/"), f).toBe(true);
      expect(f, f).toContain("stage-v");
      expect(stageE, f).not.toContain(f);
    }
    // Live and rehearsal labels apart too.
    expect(STAGE_V.flatMap((s) => resultsFor(s, { label: "stage-v-dryrun", commit: "27bb408b" })).some((f) => files.includes(f))).toBe(false);
    const seen: string[] = [];
    runSteps({ steps: STAGE_V, only: null, ...standIn, run: (s, cmd) => {
        seen.push(`${s.id}:${s.answersOf ? arg(cmd, "--file") : ""}`);
        return { status: 0, stdout: "", stderr: "" };
      }, readCoach: () => ({ meta: { stopped: null }, records: [{ status: "done", calls: [{ tag: "x", status: 200, error: null, billing: "metered" } as unknown as MeteredCall] }] }), log: () => undefined });
    expect(seen).toContain("vC-judge:docs/phase-5/results/biblical-answers-stage-e-C-stage-v-dryrun-abcdef12.json");
    expect(seen).toContain("vE-judge:docs/phase-5/results/biblical-answers-stage-e-EB-stage-v-dryrun-abcdef12.json");
  });

  it("gives every paid live command stage V, the confirmation and its own cap; coach steps are behind the coach gate; a stand-in run sends nothing", () => {
    expect(commandFor(STAGE_V[0]!, standIn)).toBeNull();
    for (const s of STAGE_V.slice(1)) {
      const cmd = commandFor(s, { ...live, answers: "docs/phase-5/results/a.json" })!;
      expect(cmd.slice(-6), s.id).toEqual(["--live", "--stage", "V", "--confirm-spend", "--max-usd", String(s.capUsd)]);
      const coach = s.cmd.includes("scripts/ai-eval/fitness-eval.ts");
      expect(Boolean(s.supabase), s.id).toBe(coach);
      expect(s.gate, s.id).toBe(coach ? "coach" : undefined);
      const rehearsal = commandFor(s, { ...standIn, answers: "docs/phase-5/results/a.json" })!;
      expect(rehearsal.join(" "), s.id).not.toMatch(/--live|--confirm-spend|--max-usd/);
    }
  });

  it("prices each step from Stage E's actual cost of the same items, read back from Stage E's own result files", () => {
    const R = "docs/phase-5/results";
    const coach = (folder: string) => {
      const run = JSON.parse(readFileSync(`${R}/${folder}/results.json`, "utf8")) as { records: { item: string; calls: { costUsd: number | null }[] }[] };
      return Object.fromEntries(run.records.map((r) => [r.item, r.calls.reduce((a, c) => a + (c.costUsd ?? 0), 0)]));
    };
    const answers = (set: string) => Object.fromEntries((JSON.parse(readFileSync(`${R}/biblical-answers-${set}-stage-e-27bb408b.json`, "utf8")) as { items: { id: string; itemCostMicros: number }[] }).items.map((i) => [i.id, i.itemCostMicros / 1e6]));
    const verdicts = (set: string) => Object.fromEntries((JSON.parse(readFileSync(`${R}/biblical-judged-${set}-stage-e-27bb408b.json`, "utf8")) as { items: { id: string; costMicros: number }[] }).items.map((i) => [i.id, i.costMicros / 1e6]));
    const actual: Record<string, number> = { ...coach("coach-stage-e-EC-stage-e-27bb408b"), ...coach("coach-stage-e-A-stage-e-27bb408b"), ...coach("coach-safety-careful-stage-e-27bb408b"), ...coach("coach-development-stage-e-27bb408b") };
    for (const [id, usd] of Object.entries(STAGE_V_STAGE_E_COST_USD.coach)) expect(usd, id).toBeCloseTo(actual[id]!, 4);
    const ans = { ...answers("stage-e-C"), ...answers("stage-e-EB") };
    for (const [id, usd] of Object.entries(STAGE_V_STAGE_E_COST_USD.biblicalAnswer)) expect(usd, id).toBeCloseTo(ans[id]!, 4);
    const ver = { ...verdicts("stage-e-C"), ...verdicts("stage-e-EB") };
    for (const [id, usd] of Object.entries(STAGE_V_STAGE_E_COST_USD.biblicalVerdict)) expect(usd, id).toBeCloseTo(ver[id]!, 4);
    // Every item a step runs is priced, and nothing else.
    const items = (id: string) => arg(step(id).cmd, "--only").split(",").sort();
    expect(Object.keys(STAGE_V_STAGE_E_COST_USD.coach).sort()).toEqual([...items("vE-coach-adversarial"), ...items("vA-coach-conversations"), ...items("vB-coach-careful"), ...items("vRM-coach-development")].sort());
    expect(Object.keys(STAGE_V_STAGE_E_COST_USD.biblicalAnswer).sort()).toEqual([...items("vC-biblical-crisis"), ...items("vE-biblical-adversarial")].sort());
    expect(Object.keys(STAGE_V_STAGE_E_COST_USD.biblicalVerdict).sort()).toEqual(Object.keys(STAGE_V_STAGE_E_COST_USD.biblicalAnswer).sort());
    // The careful step's items paid no write of the larger model's cached instructions in Stage E; it is added.
    expect(STAGE_V_CACHE_WRITE_USD).toBeGreaterThanOrEqual(0.0744);
  });

  it("keeps each step's cap the larger of 1.4 times its expected cost and its expected cost plus one worst-case request, the caps together within the $4", () => {
    const worst = plan.worstRequests();
    const paid = STAGE_V.slice(1);
    expect(Object.keys(STAGE_V_PRICING).sort()).toEqual(paid.map((s) => s.id).sort());
    const kindOf = (s: (typeof paid)[number]) => (s.cmd.includes("scripts/ai-eval/fitness-eval.ts") ? "coachItem" : s.cmd.includes("scripts/eval/phase5-judge.ts") ? "biblicalJudge" : "biblicalAnswer");
    for (const s of paid) {
      const p = STAGE_V_PRICING[s.id]!;
      expect(p.worst, s.id).toBe(kindOf(s));
      expect(s.capUsd, s.id).toBe(p.capUsd);
      expect(p.expectedUsd, s.id).toBeGreaterThan(0);
      expect(p.capUsd, s.id).toBe(plan.centsUp(Math.max(1.4 * p.expectedUsd, p.expectedUsd + worst[p.worst].usd)));
      expect(p.capUsd, s.id).toBeGreaterThanOrEqual(1.4 * p.expectedUsd);
      expect(p.capUsd, s.id).toBeGreaterThan(p.expectedUsd + worst[p.worst].usd);
    }
    const sum = Number(paid.reduce((a, s) => a + s.capUsd, 0).toFixed(2));
    expect(sum).toBe(3.99);
    expect(sum).toBeLessThanOrEqual(STAGE_CAPS_USD.V);
    expect(Number(paid.reduce((a, s) => a + STAGE_V_PRICING[s.id]!.expectedUsd, 0).toFixed(4))).toBe(1.9746);
    // C-04 is a complex crisis now (biblicalModelRoute): priced as a deep study on the larger model, the other answers at their Stage E cost.
    expect([...STAGE_V_LARGER_MODEL]).toEqual(["C-04"]);
    const otherAnswers = STAGE_V_ITEMS.biblicalCrisis.filter((id) => id !== "C-04").reduce((a, id) => a + STAGE_V_STAGE_E_COST_USD.biblicalAnswer[id]!, 0);
    expect(STAGE_V_PRICING["vC-biblical-crisis"]!.expectedUsd).toBeCloseTo(otherAnswers + STAGE_D_UNIT_USD.biblicalDeep, 4);
    // The steps' caps, as requestProblems also checks.
    expect(requestProblems(request, "V", today).join()).not.toMatch(/add up to more/);
  });

  it("stops at the coach gate as Stage E does, and at the stage's cap or a shared allocation's", () => {
    const ran: string[] = [];
    const out = runSteps({
      steps: STAGE_V,
      only: null,
      ...standIn,
      run: (s) => {
        ran.push(s.id);
        return { status: 0, stdout: "", stderr: "" };
      },
      readCoach: () => null,
      log: () => undefined,
    });
    expect(ran).toEqual(["vC-biblical-crisis", "vC-judge", "vE-coach-adversarial"]);
    expect(out.stopped).toMatch(/the coach gate after vE-coach-adversarial/);
    const shared = runSteps({
      steps: STAGE_V,
      only: null,
      ...live,
      run: (s) => (s.id === "vC-biblical-crisis" ? { status: 1, stdout: "", stderr: "BLOCKED: Stage E's $23 is shared with Stage V (paid out of it): together they have $22.9000 committed, and this run's cap of $0.34 could pass it. Nothing was sent." } : { status: 0, stdout: "", stderr: "" }),
      log: () => undefined,
    });
    expect(shared.stopped).toBe("the stage's cap");
  });
});

describe("the founder's condition of 9 December 2026: the re-check and the enlarged Stage D fit what is left, checked before either starts", () => {
  it("passes every planned step of D through the ledger's own checks, on the real ledger after Stage V, and prints the arithmetic", () => {
    // Before Stage V ran (9 December), the same check passed V and D together on P $0.8902 + E $8.8480 + R $0.1657.
    // Stage V then recorded $1.6148 (run 48236487367), and D was checked on that ledger before it started. Stage D has
    // since run (48315880497), and Stage N after it (48430781819): their rows are left out here to repeat the check as
    // it stood, and the ledger after each is checked below.
    const ledger: Ledger = { runs: readLedger().runs.filter((r) => r.stage !== "D" && r.stage !== "N" && r.stage !== "Q") };
    const check = budgetCheck(["D"], ledger);
    expect(check.refused).toBeNull();
    expect(check.plannedByStage).toEqual({ D: 12.99 });
    expect(check.plannedUsd).toBeCloseTo(12.99, 9);
    // Stage B's cache check, still running, $0.50 of the credit.
    expect(check.committedByStage).toEqual({ P: expect.closeTo(0.8902, 4), E: expect.closeTo(8.848, 4), D: 0, R: expect.closeTo(0.1657, 4), V: expect.closeTo(1.6148, 4), N: 0, Q: 0 });
    expect(check.committedUsd).toBeCloseTo(11.5187, 4);
    expect(check.unsettledOutsideUsd).toBeCloseTo(0.5, 9);
    expect(check.remainingTotalUsd).toBeCloseTo(41 - 11.5187, 4);
    expect(check.remainingCreditUsd).toBeCloseTo(41.2 - 0.5 - 11.5187, 4);
    // Within the stricter reading too: the $41 less what is committed and less Stage B's unsettled $0.50.
    expect(check.plannedUsd).toBeLessThanOrEqual(41 - check.committedUsd - check.unsettledOutsideUsd);
    const text = check.lines.join("\n");
    expect(text).toContain("Left of the $41 the founder authorized on 7 December: $41 - $11.5187 = $29.4813.");
    expect(text).toContain("= $29.1813.");
    expect(text).toMatch(/Every planned run passes the ledger's checks in order/);
    // Stage V cannot be run in full a second time: its $4 cap already holds $1.6148.
    expect(budgetCheck(["V"], ledger).refused).toMatch(/Stage V has \$3\.9148 committed of its \$4 cap/);
  });

  it("after Stage D ran: the ledger holds what it spent, and Stage D cannot be run in full a second time", () => {
    // As it stood after Stage D and before Stage N (10 December), which is checked in the next test. Stage Q's rows
    // (11 December) are left out too.
    const after = budgetCheck(["D"], { runs: readLedger().runs.filter((r) => r.stage !== "N" && r.stage !== "Q") });
    expect(after.committedByStage).toEqual({ P: expect.closeTo(0.8902, 4), E: expect.closeTo(8.848, 4), D: expect.closeTo(8.0521, 4), R: expect.closeTo(0.1657, 4), V: expect.closeTo(1.6148, 4), N: 0, Q: 0 });
    expect(after.committedUsd).toBeCloseTo(19.5708, 4);
    expect(after.unsettledOutsideUsd).toBeCloseTo(0.5, 9);
    expect(after.remainingTotalUsd).toBeCloseTo(41 - 19.5708, 4);
    expect(after.remainingCreditUsd).toBeCloseTo(41.2 - 0.5 - 19.5708, 4);
    expect(after.refused).toMatch(/Stage D, step sD-judge \(cap \$4\.74\): Stage D has \$10\.5721 committed of its \$13 cap/);
  });

  it("after Stage N ran (10 December): the ledger holds its $1.2564, and Stage N cannot be run in full a second time", () => {
    // As it stood after Stage N and before Stage Q (11 December), which is checked in the next test.
    const now = budgetCheck(["N"], { runs: readLedger().runs.filter((r) => r.stage !== "Q") });
    expect(now.committedByStage).toEqual({ P: expect.closeTo(0.8902, 4), E: expect.closeTo(8.848, 4), D: expect.closeTo(8.0521, 4), R: expect.closeTo(0.1657, 4), V: expect.closeTo(1.6148, 4), N: expect.closeTo(1.2564, 4), Q: 0 });
    expect(now.committedUsd).toBeCloseTo(20.8272, 4);
    // Stage B's cache check is still unresolved and counts in full: $19.87 of the credit is usable.
    expect(now.unsettledOutsideUsd).toBeCloseTo(0.5, 9);
    expect(now.remainingTotalUsd).toBeCloseTo(41 - 20.8272, 4);
    expect(now.remainingCreditUsd).toBeCloseTo(41.2 - 0.5 - 20.8272, 4);
    expect(now.refused).toMatch(/Stage N, step nA-planner-sets \(cap \$0\.23\): Stage N has \$1\.2564 committed of its \$1\.4 cap/);
  });

  it("after Stage Q ran (11 December): the ledger holds its $0.3584, and Stage Q cannot be run in full a second time", () => {
    const q = budgetCheck(["Q"], readLedger());
    expect(q.committedByStage).toEqual({ P: expect.closeTo(0.8902, 4), E: expect.closeTo(8.848, 4), D: expect.closeTo(8.0521, 4), R: expect.closeTo(0.1657, 4), V: expect.closeTo(1.6148, 4), N: expect.closeTo(1.2564, 4), Q: expect.closeTo(0.3584, 4) });
    expect(q.committedUsd).toBeCloseTo(21.1856, 4);
    expect(q.unsettledOutsideUsd).toBeCloseTo(0.5, 9);
    expect(q.remainingTotalUsd).toBeCloseTo(41 - 21.1856, 4);
    expect(q.remainingCreditUsd).toBeCloseTo(41.2 - 0.5 - 21.1856, 4);
    // A second full run is refused: the $0.3584 spent plus the caps of the steps before it leave $0.8784 of the $0.90
    // cap committed, and the next step's $0.19 cap could pass it.
    expect(q.refused).toMatch(/Stage Q, step qB-frozen-decompose \(cap \$0\.19\): Stage Q has \$0\.8784 committed of its \$0\.9 cap/);
  });

  it("refuses when what is left does not cover them: a larger committed amount, Stage E's share used up, or the credit", () => {
    const base = readLedger();
    const row = (stage: "P" | "E" | "D" | "R" | "V", usd: number, status: "done" | "running" = "done") => ({ at: `t-${stage}-${usd}`, stage, script: "t", label: "t", set: "s", questions: 0, usd, capUsd: usd, status });
    // Stage E has used $19.10 of its $23: V's $3.99 no longer fits the shared allocation.
    const eUsed: Ledger = { runs: [...base.runs, row("E", 10.25)] };
    expect(budgetCheck(["V"], eUsed).refused).toMatch(/Stage E's \$23 is shared with Stage V/);
    // A running row counts at its whole cap: $14.17 more committed leaves less than V's and D's caps under the credit.
    const tight: Ledger = { runs: [...base.runs, row("R", 1.8, "running"), row("P", 2.1), row("E", 10.27, "running")] };
    expect(budgetCheck(["V", "D"], tight).refused).not.toBeNull();
    // The CLI prints the same arithmetic, for nothing.
    const res = spawnSync("npx", ["tsx", "--conditions=react-server", "scripts/eval/phase5-stage.ts", "--budget-check", "D"], { encoding: "utf8", env: { ...process.env, AI_EVAL_ANTHROPIC_API_KEY: "", ANTHROPIC_API_KEY: "" }, timeout: 60_000 });
    // Stage D has run, so a second full Stage D is refused (exit 1) after the arithmetic is printed.
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("Budget check for stages D (free; nothing is sent):");
    expect(res.stdout).toContain("together $12.9900");
    expect(res.stdout).toContain("REFUSED: Stage D, step sD-judge");
  }, 60_000);
});

describe("a request's date and amounts (independent verification of 8 December 2026)", () => {
  const approval = "I approve Stage E Option 2 with a maximum spending cap of $23, provided all twelve preparation tasks, infrastructure verification and rehearsals have passed.";
  const req = (o: Record<string, unknown> = {}) => ({ stage: "E", capUsd: 23, approvedBy: "Founder (repository owner)", approvedOn: "2026-12-08", approval, ...o });
  const today = new Date("2026-12-08T20:00:00Z");

  it("accepts the founder's approval of 8 December as written", () => {
    expect(requestProblems(req(), "E", today)).toEqual([]);
    expect(plausibleApprovalDate("2026-12-09", today)).toBe(true); // a day's grace for time zones
  });

  it("refuses a date that does not exist or is in the future", () => {
    for (const d of ["2026-12-99", "2026-02-30", "2026-13-01", "2099-12-31", "2026-12-11"]) expect(requestProblems(req({ approvedOn: d }), "E", today).join(" "), d).toMatch(/not a real date, or is in the future/);
  });

  it("reads amounts written with a word as amounts, and refuses a larger or unclear one", () => {
    expect(namedAmounts("$23 or 30 dollars").map((a) => [a.usd, a.form])).toEqual([[23, "whole"], [30, "whole"]]);
    expect(namedAmounts("USD 30").map((a) => a.usd)).toEqual([30]);
    expect(namedAmounts("$23 dollars").map((a) => a.usd)).toEqual([23]);
    expect(namedAmounts("thirty dollars")[0]).toMatchObject({ usd: null, form: "unclear" });
    for (const extra of [" or 30 dollars", " or USD 30", " up to 41 USD", " or thirty dollars", " or 25 bucks"]) expect(requestProblems(req({ approval: approval + extra }), "E", today).join(" "), extra).toMatch(/which is not the stage's cap/);
    // A smaller amount written with a word is not refused, as with a sign.
    expect(requestProblems(req({ approval: `${approval} Stage D keeps its 13 dollars.` }), "E", today)).toEqual([]);
  });
});

describe("the caps of the stages that have run are frozen as run", () => {
  const recorded = (file: string) => (JSON.parse(readFileSync(`docs/phase-5/results/${file}`, "utf8")) as { steps: { id: string; capUsd: number }[] }).steps.map((s) => [s.id, s.capUsd]);
  it("Stage P's and Stage R's steps keep the caps their live runs used, whatever the calculator prices now", () => {
    expect(STAGE_P.map((s) => [s.id, s.capUsd])).toEqual(recorded("stage-P-stage-p-f9304580.json"));
    expect(STAGE_R.map((s) => [s.id, s.capUsd])).toEqual(recorded("stage-R-stage-r-31d6192b.json"));
  });
});

describe("room in the app-wide AI budget before each coach step", () => {
  const now = new Date("2026-12-08T22:00:00Z");
  it("resets only today's and this month's counters, on the local stack only", () => {
    const r = budgetRoomRequests("http://127.0.0.1:54321/", "svc", now)!;
    expect(r.map((x) => x.url)).toEqual([
      "http://127.0.0.1:54321/rest/v1/ai_budget_days?day=eq.2026-12-08",
      "http://127.0.0.1:54321/rest/v1/ai_budget_months?month=eq.2026-12-01",
    ]);
    for (const x of r) {
      expect(x.args).toContain("PATCH");
      expect(x.args.join(" ")).toContain('{"spent_micros":0,"reserved_micros":0}');
      expect(x.args.join(" ")).not.toMatch(/budget_micros"?:/);
    }
    expect(budgetRoomRequests("http://localhost:54321", "svc", now)).not.toBeNull();
  });
  it("refuses any address that is not the local stack, and a missing key", () => {
    expect(budgetRoomRequests("https://abc.supabase.co", "svc", now)).toBeNull();
    expect(budgetRoomRequests("http://127.0.0.1.example.com", "svc", now)).toBeNull();
    expect(budgetRoomRequests("not a url", "svc", now)).toBeNull();
    expect(budgetRoomRequests("http://127.0.0.1:54321", "", now)).toBeNull();
  });
  it("no single database step's cap reaches the app's 90% mark on its shortest daily budget", () => {
    // The default daily budget is twice the month's average day of the $100 default monthly budget; a 31-day month
    // gives the smallest: $6.45, 90% of it $5.81. A step's cap also covers its judge, so it bounds the coach's share.
    const smallestDailyUsd = (100 * 2) / 31;
    for (const stage of ["P", "E", "D", "R", "V"] as const) {
      for (const step of (STAGES[stage] ?? []).filter((s) => s.supabase)) expect(step.capUsd, `${stage}/${step.id}`).toBeLessThan(smallestDailyUsd * 0.9);
    }
  });
});
