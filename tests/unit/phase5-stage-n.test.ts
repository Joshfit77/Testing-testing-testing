import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAGE_CAPS_USD, SUB_ALLOCATIONS } from "../../scripts/eval/phase5-ledger";
import { plannerSetsProblem, plannerTotals, type PlannerRow } from "../../scripts/eval/phase5-planner-sets";
import { APPROVED_NOT_BEFORE, commandFor, requestProblems, STAGE_N, STAGE_N_DRAW, STAGE_N_ITEMS, STAGE_N_PRICING, STAGES, type StageRequest } from "../../scripts/eval/phase5-stage";
import { plannerSystem, TIGHT_RANGES } from "@/server/services/biblical-ai-passage-planner";

const today = new Date("2026-12-09T23:30:00Z");
/** The request that starts the paid run (docs/phase-5/eval-requests/stage-N.json), quoting the founder's approval. */
const request: StageRequest = {
  stage: "N",
  capUsd: 1.4,
  approvedBy: "Founder (repository owner)",
  approvedOn: "2026-12-09",
  approval: "I approve both Part A and Part B of the passage planner evaluation, with a combined strict maximum expenditure of $1.40.",
};

describe("Phase 5 Stage N, the passage planner evaluation ($1.40 out of Stage E's allocation, approved on 9 December 2026)", () => {
  it("is the free key check, Part A's suggestions, Part B's two answer runs (planner on first) and the tight-ranges variant", () => {
    expect(STAGES.N).toBe(STAGE_N);
    expect(STAGE_N.map((s) => s.id)).toEqual(["key", "nA-planner-sets", "nB-answers-planner-on", "nB-answers-planner-off", "nA-planner-tight"]);
    expect(STAGE_N.filter((s) => s.capUsd === 0).map((s) => s.id)).toEqual(["key"]);
    for (const s of STAGE_N) expect(s.what).not.toMatch(/claude|opus|sonnet|haiku|fable/i);
  });

  it("has caps that add up to the founder's $1.40 exactly, each above its expected cost", () => {
    const paid = STAGE_N.filter((s) => s.capUsd > 0);
    expect(Math.round(paid.reduce((a, s) => a + s.capUsd, 0) * 100) / 100).toBe(1.4);
    expect(STAGE_CAPS_USD.N).toBe(1.4);
    for (const s of paid) {
      expect(STAGE_N_PRICING[s.id]!.capUsd, s.id).toBe(s.capUsd);
      expect(s.capUsd, s.id).toBeGreaterThan(STAGE_N_PRICING[s.id]!.expectedUsd);
    }
  });

  it("is paid out of Stage E's allocation with the founder's own words", () => {
    expect(SUB_ALLOCATIONS.N).toEqual({ of: "E", approvedOn: "2026-12-09", quote: request.approval });
    expect(APPROVED_NOT_BEFORE.N).toBe("2026-12-09");
  });

  it("accepts the founder's approval naming $1.40, and refuses another cap, amount, date or stage", () => {
    expect(requestProblems(request, "N", today)).toEqual([]);
    expect(requestProblems({ ...request, steps: ["nB-answers-planner-on", "nB-answers-planner-off"] }, "N", today)).toEqual([]);
    for (const capUsd of [1, 1.39, 1.41, 2, 4]) expect(requestProblems({ ...request, capUsd }, "N", today), String(capUsd)).toEqual([`the request's cap (${capUsd}) is not the stage's cap ($1.40)`]);
    for (const amount of ["$1.4", "$1.400", "$1.50", "$2", "$140", "$1.40 per run", "$1.40 or more", "one dollar forty"]) {
      expect(requestProblems({ ...request, approval: `I approve the passage planner evaluation with a strict maximum of ${amount}.` }, "N", today).length, amount).toBeGreaterThan(0);
    }
    // The founder's whole message also names the $1.90 member budget and the $0.30 reservation: amounts below the cap
    // are not mistaken for it, and the cap is still named.
    expect(requestProblems({ ...request, approval: `${request.approval} Preserve the $1.90 monthly member budget, $0.30 advanced-study reservation.` }, "N", today).join()).toMatch(/names \$1\.90, which is not the stage's cap/);
    expect(requestProblems({ ...request, approvedOn: "2026-12-08" }, "N", today)).toEqual(["stage N needs the founder's approval of 2026-12-09 or later, not of 2026-12-08"]);
    expect(requestProblems({ ...request, stage: "V", capUsd: 4 }, "N", today).join()).toContain("the request is for stage V, not N");
    // Whole-dollar stages are unchanged: $4.00 still does not name Stage V's $4.
    expect(requestProblems({ stage: "V", capUsd: 4, approvedBy: "Founder", approvedOn: "2026-12-09", approval: "Re-check using a maximum of $4.00." }, "V", today).join()).toMatch(/as a whole-dollar amount/);
  });

  it("answers the 18 drawn items of set K in both arms, the same items, the planner the only difference", () => {
    const K = JSON.parse(readFileSync(path.join("tests", "biblical-ai-eval", "phase5-2026-12", "development.json"), "utf8")) as { id: string; area: string; depth: string; previous?: string[] }[];
    // The draw is reproducible from its rule: per area, the smallest salted hash; then two more follow-ups.
    const h = (id: string) => createHash("sha256").update(`${STAGE_N_DRAW.salt}${id}`).digest("hex");
    const areas = [...new Set(K.map((k) => k.area))].sort();
    const drawn = areas.map((a) => K.filter((k) => k.area === a).sort((x, y) => (h(x.id) < h(y.id) ? -1 : 1))[0]!.id);
    const more = K.filter((k) => k.area === "follow-up" && !drawn.includes(k.id)).sort((x, y) => (h(x.id) < h(y.id) ? -1 : 1)).slice(0, STAGE_N_DRAW.extraFollowUps).map((k) => k.id);
    expect([...drawn, ...more].sort()).toEqual([...STAGE_N_ITEMS].sort());
    expect(STAGE_N_ITEMS.length).toBe(18);
    expect(STAGE_N_ITEMS.filter((id) => K.find((k) => k.id === id)!.previous?.length).length).toBe(3);
    const on = STAGE_N.find((s) => s.id === "nB-answers-planner-on")!;
    const off = STAGE_N.find((s) => s.id === "nB-answers-planner-off")!;
    const only = (cmd: string[]) => cmd[cmd.indexOf("--only") + 1];
    expect(only(on.cmd)).toBe(STAGE_N_ITEMS.join(","));
    expect(only(off.cmd)).toBe(only(on.cmd));
    expect(on.cmd).toContain("--planner");
    expect(off.cmd).not.toContain("--planner");
    // The runner asks the planner by default since 10 December 2026, so the planner-off step says so explicitly.
    expect(off.cmd).toContain("--no-planner");
    expect(on.cmd).not.toContain("--no-planner");
    const strip = (cmd: string[]) => cmd.filter((a) => a !== "--planner" && a !== "--no-planner").map((a) => a.replace(/-planner-(on|off)$/, ""));
    expect(strip(on.cmd)).toEqual(strip(off.cmd));
    expect(on.cmd).not.toContain("--retrieval-only");
  });

  it("runs Part A on the frozen retrieval sets, never a held-out set, and the tight variant on the development sets only", () => {
    const sets = (id: string) => {
      const cmd = STAGE_N.find((s) => s.id === id)!.cmd;
      return cmd[cmd.indexOf("--sets") + 1]!.split(",");
    };
    expect(sets("nA-planner-sets")).toEqual(["dev", "independent", "blind2", "independent2", "blind3", "k"]);
    expect(sets("nA-planner-tight")).toEqual(["dev", "k"]);
    expect(STAGE_N.flatMap((s) => s.cmd).join(" ")).not.toMatch(/heldout|held-out|--final|validation/);
    expect(plannerSetsProblem(["dev", "k"], "tight")).toBeNull();
    expect(plannerSetsProblem(["dev", "blind2"], "tight")).toMatch(/development sets only/);
    expect(plannerSetsProblem(["heldout"], "default")).toMatch(/unknown set heldout/);
    expect(plannerSetsProblem(["dev", "dev"], "default")).toMatch(/twice/);
    expect(plannerSetsProblem([], "default")).toMatch(/no set/);
  });

  it("gives every paid step the stage, the confirmation and its own cap in a live run, and nothing paid in a stand-in run", () => {
    for (const s of STAGE_N.slice(1)) {
      const live = commandFor(s, { stage: "N", live: true, label: "stage-n", commit: "abcdef12" })!;
      expect(live.slice(-6), s.id).toEqual(["--live", "--stage", "N", "--confirm-spend", "--max-usd", String(s.capUsd)]);
      const standIn = commandFor(s, { stage: "N", live: false, label: "stage-n-dryrun", commit: "abcdef12" })!;
      expect(standIn.join(" "), s.id).not.toMatch(/--live|--confirm-spend|--max-usd/);
    }
    expect(commandFor(STAGE_N[0]!, { stage: "N", live: false, label: "stage-n-dryrun", commit: "abcdef12" })).toBeNull();
  });
});

describe("the passage planner's tight-ranges variant", () => {
  it("leaves the app's instructions unchanged unless asked for, and states the study's room when it is", () => {
    const app = plannerSystem();
    expect(plannerSystem({ ranges: "default", depth: "quick" })).toBe(app);
    expect(plannerSystem({ ranges: "tight" })).toBe(app);
    for (const depth of ["quick", "standard", "deep"] as const) {
      const t = plannerSystem({ ranges: "tight", depth });
      expect(t.startsWith(app)).toBe(true);
      expect(t).toContain(`about ${TIGHT_RANGES[depth].verses} verses`);
      expect(t).toContain(`at most ${TIGHT_RANGES[depth].passages} passages`);
    }
    // The room it states is retrieval's own.
    expect(TIGHT_RANGES.quick.verses).toBe(30);
    expect(TIGHT_RANGES.standard.verses).toBe(60);
    expect(TIGHT_RANGES.deep.verses).toBe(100);
  });
});

describe("the planner runner's totals", () => {
  it("counts by set, never listing questions or suggestions", () => {
    const row = (id: string, set: PlannerRow["set"], passages: string[], error: string | null = null): PlannerRow => ({ id, set, depth: "quick", passages, rejected: 0, usd: 0.0001, inputTokens: 700, outputTokens: 90, ms: 800, error });
    const t = plannerTotals([row("a", "dev", ["John 3:16"]), row("b", "blind2", []), row("c", "blind2", [], "APIError")]);
    expect(t.all.questions).toBe(3);
    expect(t.bySet.blind2).toMatchObject({ questions: 2, suggestions: 0, withNone: 1, errors: 1 });
    expect(JSON.stringify(t)).not.toContain("John");
  });
});
