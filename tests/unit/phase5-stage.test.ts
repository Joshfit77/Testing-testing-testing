import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MeteredCall } from "../../scripts/ai-eval/budget-proxy";
import { judgeOnlyProblem, judgeTargets, type FitnessRecord } from "../../scripts/ai-eval/fitness-eval";
import { safetyUrgentItems } from "../../scripts/ai-eval/phase5-urgent-set";
import { buildBudget } from "../../scripts/eval/phase5-budget";
import { AUTHORIZATION_7_DECEMBER, STAGE_CAPS_USD } from "../../scripts/eval/phase5-ledger";
import { STAGE_MINUTES_WARNING, STEP_TIMEOUT_MINUTES } from "../../scripts/eval/phase5-test-plan";
import {
  coachGate,
  replyGate,
  commandFor,
  liveLedgerCheckOptions,
  namedAmounts,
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
  runSteps,
  selectedSteps,
  STAGE_B,
  STAGE_P,
  STAGE_R,
  STAGES,
  type StageRequest,
} from "../../scripts/eval/phase5-stage";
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

  it("has no steps for stages E and D yet, so no request can start them", () => {
    // The founder's own headings of 7 December, each naming its stage's allocation.
    const approvedOn = "2026-12-07";
    expect(requestProblems({ ...good, stage: "E", capUsd: 23, approvedOn, approval: "Essential Live Evaluations — Indicative Allocation $23" }, "E")).toEqual(["stage E has no steps defined"]);
    expect(requestProblems({ ...good, stage: "D", capUsd: 13, approvedOn, approval: "Stage D Independent Validation — Indicative Allocation $13" }, "D")).toEqual(["stage D has no steps defined"]);
    expect(STAGES.E).toBeUndefined();
    expect(STAGES.D).toBeUndefined();
    // Only B (closed, for its record), P and R have steps.
    expect(Object.keys(STAGES).sort()).toEqual(["B", "P", "R"]);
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
    expect(wf).toMatch(/on:\s*\n\s*push:\s*\n\s*branches:\s*\[\s*claude\/sharp-cray-8y0uuv\s*\]\s*\n\s*paths:\s*\[\s*"docs\/phase-5\/eval-requests\/stage-\[PEDR\]\.json"\s*\]/);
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
    expect(wf).toMatch(/grep -E '\^docs\/phase-5\/eval-requests\/stage-\[PEDR\]\\\.json\$'/);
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
    expect("docs/phase-5/eval-requests/stage-R.json").toMatch(/^docs\/phase-5\/eval-requests\/stage-[PEDR]\.json$/);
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
    const imported = ["src/lib/coach/prompt.ts", "src/lib/ai/request-limits.ts", "src/lib/biblical-ai/x.ts", "scripts/ai-eval/sub/a.ts", "scripts/ai-eval/data.json", "scripts/eval/invalid-requests.ts", "scripts/eval/check-question-set.ts", "scripts/eval/freeze-sets.ts", "tests/fixtures/coach-eval/development.ts", "tests/fixtures/coach-safety/types.ts", "tests/biblical-ai-eval/questions.ts", "tests/biblical-ai-eval/phase5-2026-12/development.json", "tsconfig.json"];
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

describe("the caps of the stages that have run are frozen as run", () => {
  const recorded = (file: string) => (JSON.parse(readFileSync(`docs/phase-5/results/${file}`, "utf8")) as { steps: { id: string; capUsd: number }[] }).steps.map((s) => [s.id, s.capUsd]);
  it("Stage P's and Stage R's steps keep the caps their live runs used, whatever the calculator prices now", () => {
    expect(STAGE_P.map((s) => [s.id, s.capUsd])).toEqual(recorded("stage-P-stage-p-f9304580.json"));
    expect(STAGE_R.map((s) => [s.id, s.capUsd])).toEqual(recorded("stage-R-stage-r-31d6192b.json"));
  });
});
