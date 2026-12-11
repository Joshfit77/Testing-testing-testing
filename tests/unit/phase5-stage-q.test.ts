import { describe, expect, it } from "vitest";
import { AUTHORIZATION_7_DECEMBER, capProblem, coveredStages, POOLED_ALLOCATIONS, STAGE_CAPS_USD, type Ledger } from "../../scripts/eval/phase5-ledger";
import { plannerSetsProblem, preflightVerdict } from "../../scripts/eval/phase5-planner-sets";
import { APPROVED_NOT_BEFORE, commandFor, requestProblems, runSteps, STAGE_Q, STAGE_Q_FROZEN_SETS, STAGE_Q_PRICING, STAGE_Q_SMART_STOP_USD, STAGES, type StageRequest } from "../../scripts/eval/phase5-stage";

const today = new Date("2026-12-11T20:00:00Z");
/** The request that starts the paid run (docs/phase-5/eval-requests/stage-Q.json), quoting the founder's approval. */
const request: StageRequest = {
  stage: "Q",
  capUsd: 0.9,
  approvedBy: "Founder (repository owner)",
  approvedOn: "2026-12-11",
  approval: "Approve the planner comparison evaluation with a strict $0.90 spending cap.",
  steps: ["qA-smart-preflight", "qA-decompose", "qA-hybrid", "qA-smart-k"],
};
const argOf = (cmd: string[], flag: string) => (cmd.includes(flag) ? cmd[cmd.indexOf(flag) + 1] : undefined);

describe("Phase 5 Stage Q, the planner comparison ($0.90, approved on 11 December 2026)", () => {
  it("is the key check, the mid-tier pre-flight, both variants, the mid-tier planner on K, and one frozen confirmation per variant", () => {
    expect(STAGES.Q).toBe(STAGE_Q);
    expect(STAGE_Q.map((s) => s.id)).toEqual(["key", "qA-smart-preflight", "qA-decompose", "qA-hybrid", "qA-smart-k", "qB-frozen-decompose", "qB-frozen-hybrid"]);
    for (const s of STAGE_Q) expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
  });

  it("has caps that add up to the founder's $0.90 exactly, each above its expected cost, and at most $0.71 can be spent", () => {
    const paid = STAGE_Q.filter((s) => s.capUsd > 0);
    expect(Math.round(paid.reduce((a, s) => a + s.capUsd, 0) * 100) / 100).toBe(0.9);
    expect(STAGE_CAPS_USD.Q).toBe(0.9);
    for (const s of paid) {
      expect(STAGE_Q_PRICING[s.id]!.capUsd, s.id).toBe(s.capUsd);
      expect(s.capUsd, s.id).toBeGreaterThan(STAGE_Q_PRICING[s.id]!.expectedUsd);
    }
    const oneFrozen = paid.filter((s) => s.id !== "qB-frozen-decompose").reduce((a, s) => a + s.capUsd, 0);
    expect(Math.round(oneFrozen * 100) / 100).toBe(0.71);
  });

  it("is paid out of what the authorization has left, with the founder's own words, and counts against the $41", () => {
    expect(POOLED_ALLOCATIONS.Q).toEqual({ approvedOn: "2026-12-11", quote: request.approval });
    expect(APPROVED_NOT_BEFORE.Q).toBe("2026-12-11");
    expect(coveredStages()).toContain("Q");
    expect([...AUTHORIZATION_7_DECEMBER.stages]).toEqual(["P", "E", "D", "R"]);
    // Stage F is still only proposed.
    expect(POOLED_ALLOCATIONS.F).toBeUndefined();
    const empty = { runs: [] } as unknown as Ledger;
    expect(capProblem(empty, "Q", 0.9)).toBeNull();
    expect(capProblem(empty, "Q", 0.91)).toMatch(/could pass it/);
    expect(capProblem(empty, "F", 1)).toMatch(/closed/);
  });

  it("accepts the founder's approval naming $0.90, and refuses another cap, amount, date or step", () => {
    expect(requestProblems(request, "Q", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["qB-frozen-hybrid"] }, "Q", today)).toEqual([]);
    for (const capUsd of [0.8, 0.91, 1]) expect(requestProblems({ ...request, capUsd }, "Q", today), String(capUsd)).toEqual([`the request's cap (${capUsd}) is not the stage's cap ($0.90)`]);
    for (const amount of ["$0.9", "$0.900", "$1", "$90", "$0.90 per run", "$0.90 or more"]) {
      expect(requestProblems({ ...request, approval: `Approve the planner comparison evaluation with a strict ${amount} spending cap.` }, "Q", today).length, amount).toBeGreaterThan(0);
    }
    expect(requestProblems({ ...request, approvedOn: "2026-12-10" }, "Q", today)).toEqual(["stage Q needs the founder's approval of 2026-12-11 or later, not of 2026-12-10"]);
    expect(requestProblems({ ...request, steps: ["qC-anything"] }, "Q", today).join()).toMatch(/no such step in stage Q: qC-anything/);
  });

  it("scores the variants and the mid-tier planner on the held-back half of the development sets only, and confirms on the frozen sets once", () => {
    const step = (id: string) => STAGE_Q.find((s) => s.id === id)!;
    for (const id of ["qA-smart-preflight", "qA-decompose", "qA-hybrid", "qA-smart-k"]) expect(step(id).cmd, id).toContain("--held-back");
    expect(argOf(step("qA-decompose").cmd, "--sets")).toBe("dev,k");
    expect(argOf(step("qA-hybrid").cmd, "--sets")).toBe("dev,k");
    expect(argOf(step("qA-smart-preflight").cmd, "--sets")).toBe("k");
    expect(argOf(step("qA-smart-k").cmd, "--sets")).toBe("k");
    // The pre-flight's 10 questions are not paid for again.
    expect(argOf(step("qA-smart-preflight").cmd, "--limit")).toBe("10");
    expect(argOf(step("qA-smart-k").cmd, "--skip")).toBe("10");
    expect(argOf(step("qA-smart-preflight").cmd, "--stop-above-usd-per-question")).toBe(String(STAGE_Q_SMART_STOP_USD));
    // 1.5 times the estimate: Stage N's K cost per question ($0.000138) times 20.
    expect(STAGE_Q_SMART_STOP_USD).toBeCloseTo(0.000138 * 20 * 1.5, 3);
    for (const id of ["qB-frozen-decompose", "qB-frozen-hybrid"]) {
      expect(argOf(step(id).cmd, "--sets")).toBe(STAGE_Q_FROZEN_SETS);
      expect(step(id).cmd).toContain("--frozen-confirmation");
      expect(step(id).cmd).not.toContain("--held-back");
      expect(step(id).cmd).not.toContain("--tier");
    }
    // Every result file is distinct, so no step overwrites another's.
    const files = STAGE_Q.flatMap((s) => s.results ?? []);
    expect(new Set(files).size).toBe(files.length);
    // Live commands carry the stage, the confirmation and each step's own cap.
    const live = commandFor(step("qA-hybrid"), { stage: "Q", live: true, label: "stage-q", commit: "abcdef12" })!;
    expect(live.slice(-6)).toEqual(["--live", "--stage", "Q", "--confirm-spend", "--max-usd", "0.09"]);
  });

  it("lets a variant reach a frozen set only as the chosen confirmation, never with tight ranges, on development sets, or with no variant", () => {
    expect(plannerSetsProblem(["blind2", "independent2", "blind3"], "default", "hybrid")).toMatch(/development sets only/);
    expect(plannerSetsProblem(["blind2", "independent2", "blind3"], "default", "hybrid", true)).toBeNull();
    expect(plannerSetsProblem(["dev", "blind2"], "default", "decompose", true)).toMatch(/frozen sets only/);
    expect(plannerSetsProblem(["blind2"], "default", "app", true)).toMatch(/needs the chosen variant/);
    expect(plannerSetsProblem(["blind2"], "tight", "hybrid", true)).toMatch(/default ranges only|development sets only/);
  });

  it("the pre-flight's stop rule says BLOCKED above the limit, which stops the stage before any later step spends", () => {
    expect(preflightVerdict(0.03, 10, 0.0041).pass).toBe(true);
    expect(preflightVerdict(0.05, 10, 0.0041)).toEqual({ pass: false, line: "BLOCKED: the pre-flight cost $0.005000 a question, above the stop rule's $0.0041; later steps are not run." });
    expect(preflightVerdict(0, 0, 0.0041).pass).toBe(false);
    const ran: string[] = [];
    const out = runSteps({
      steps: STAGE_Q,
      only: new Set(["key", ...request.steps!]),
      stage: "Q",
      live: true,
      label: "stage-q",
      commit: "abcdef12",
      log: () => {},
      run: (s) => {
        ran.push(s.id);
        return s.id === "qA-smart-preflight" ? { status: 1, stdout: preflightVerdict(0.05, 10, 0.0041).line, stderr: "" } : { status: 0, stdout: "", stderr: "" };
      },
    });
    expect(ran).toEqual(["key", "qA-smart-preflight"]);
    expect(out.stopped).toMatch(/^a refusal: the pre-flight cost/);
    expect(out.results.filter((r) => r.skipped).map((r) => r.id)).toEqual(["qA-decompose", "qA-hybrid", "qA-smart-k"]);
  });
});
