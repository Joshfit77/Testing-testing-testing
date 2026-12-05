import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STAGE_CAPS_USD } from "../../scripts/eval/phase5-ledger";
import { commandFor, requestProblems, selectedSteps, STAGE_B, type StageRequest } from "../../scripts/eval/phase5-stage";

const good: StageRequest = {
  stage: "B",
  capUsd: 24,
  approvedBy: "Founder",
  approvedOn: "2026-12-05",
  approval: "I approve the full $24 Stage B pilot.",
};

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
    expect(requestProblems(good, "B")).toEqual([]);
  });

  it("refuses a request for another stage, another cap, or without a dated, quoted approval naming the cap", () => {
    expect(requestProblems({ ...good, stage: "C" }, "B").join()).toMatch(/stage C/);
    expect(requestProblems({ ...good, capUsd: 26 }, "B").join()).toMatch(/cap \(26\)/);
    expect(requestProblems({ ...good, approvedBy: "" }, "B").join()).toMatch(/approvedBy/);
    expect(requestProblems({ ...good, approvedOn: "5 Dec" }, "B").join()).toMatch(/approvedOn/);
    expect(requestProblems({ ...good, approval: "" }, "B").join()).toMatch(/no quoted approval/);
    expect(requestProblems({ ...good, approval: "I approve the Stage B pilot." }, "B").join()).toMatch(/does not name/);
    expect(requestProblems({ ...good, approval: "I approve up to $240 for Stage B." }, "B").join()).toMatch(/does not name/);
    expect(requestProblems(null, "B").length).toBeGreaterThan(3);
  });

  it("can name only some steps, to complete a stage without running its finished steps again", () => {
    expect(requestProblems({ ...good, steps: ["cache", "coach-urgent", "coach-p4"] }, "B")).toEqual([]);
    expect(requestProblems({ ...good, steps: ["coach-urgent", "stage-c-everything"] }, "B").join()).toMatch(/no such step in stage B: stage-c-everything/);
    expect(requestProblems({ ...good, steps: ["coach-p4", "coach-p4"] }, "B").join()).toMatch(/named twice/);
    expect(requestProblems({ ...good, steps: [] }, "B").join()).toMatch(/list of step ids/);
    expect(requestProblems({ ...good, steps: "coach-p4" as unknown as string[] }, "B").join()).toMatch(/list of step ids/);
  });

  it("runs the key check first in a live run of named steps, and the same steps (without it) in the rehearsal", () => {
    const request = { ...good, steps: ["cache", "coach-urgent", "coach-p4"] };
    expect([...selectedSteps({ request, only: null, live: true })!].sort()).toEqual(["cache", "coach-p4", "coach-urgent", "key"]);
    expect([...selectedSteps({ request, only: null, live: false })!].sort()).toEqual(["cache", "coach-p4", "coach-urgent"]);
    // --only can narrow a request, never widen it.
    expect([...selectedSteps({ request, only: ["coach-p4", "biblical-k"], live: true })!]).toEqual(["coach-p4"]);
    expect(selectedSteps({ request: good, only: null, live: true })).toBeNull();
    expect([...selectedSteps({ request: null, only: ["cache"], live: false })!]).toEqual(["cache"]);
  });

  it("has no steps for stages C and D yet, so no request can start them", () => {
    expect(requestProblems({ ...good, stage: "C", capUsd: 7, approval: "I approve $7 for Stage C." }, "C")).toEqual(["stage C has no steps defined"]);
    expect(requestProblems({ ...good, stage: "D", capUsd: 26, approval: "I approve $26 for Stage D." }, "D")).toEqual(["stage D has no steps defined"]);
  });
});

describe("Phase 5 live evaluation workflow", () => {
  const wf = readFileSync(".github/workflows/phase5-live-eval.yml", "utf8");

  it("starts only from a stage request pushed to the development branch, behind the protected environment", () => {
    expect(wf).toMatch(/on:\s*\n\s*push:\s*\n\s*branches:\s*\[\s*claude\/sharp-cray-8y0uuv\s*\]\s*\n\s*paths:\s*\[\s*"docs\/phase-5\/eval-requests\/stage-\*\.json"\s*\]/);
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
