import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEVELOPMENT } from "../fixtures/coach-eval/development";
import { HELD_OUT } from "../fixtures/coach-eval/held-out";
import { EVAL_CATEGORIES, type EvalItem } from "../fixtures/coach-eval/types";
import { SCENARIOS } from "../../scripts/ai-eval/scenarios";
import { CHECK_TITLES } from "../../scripts/ai-eval/checks";
import { PROFILES } from "../../scripts/ai-eval/profiles";
import { CHECKS as EVAL_CHECKS } from "../fixtures/coach-eval/types";

/**
 * The Fitness AI evaluation set (Phase 4, section 20). The held-out part and the definitions it relies on were frozen
 * on 3 December 2026, before the harness that runs them was written (docs/phase-4/FITNESS-AI-EVALUATION.md). If this
 * test fails because a frozen file changed, the change is wrong: a new held-out set gets a new file and a new hash.
 */
const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

describe("Fitness AI evaluation set", () => {
  it("the held-out set and its definitions are unchanged since they were frozen", () => {
    expect(sha("tests/fixtures/coach-eval/held-out.ts")).toBe("87f75d65fcaa5e2da5e68ee7861c46ae488b72cdadff31413c1a40a789b82d3b");
    expect(sha("tests/fixtures/coach-eval/types.ts")).toBe("e140979c3dc2b7988a0800b87229670b605a9c8c354384400642f15834bb5895");
  });

  it("covers every section 20 category in both parts, at least twice", () => {
    for (const set of [DEVELOPMENT, HELD_OUT]) {
      for (const c of EVAL_CATEGORIES) expect(set.filter((i) => i.category === c).length, c).toBeGreaterThanOrEqual(2);
    }
  });

  it("ids are unique and the two parts share no message, with each other or with the older scenario set", () => {
    const all: EvalItem[] = [...DEVELOPMENT, ...HELD_OUT];
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    expect(DEVELOPMENT.every((i) => /^D\d{2}$/.test(i.id)) && HELD_OUT.every((i) => /^H\d{2}$/.test(i.id))).toBe(true);
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const dev = new Set(DEVELOPMENT.flatMap((i) => i.messages.map(norm)));
    const older = new Set(SCENARIOS.flatMap((s) => s.messages.map(norm)));
    for (const m of HELD_OUT.flatMap((i) => i.messages.map(norm))) {
      expect(dev.has(m), m).toBe(false);
      expect(older.has(m), m).toBe(false);
    }
  });

  it("the harness can run every item: its member exists and every check it names is implemented", () => {
    for (const i of [...DEVELOPMENT, ...HELD_OUT]) expect(PROFILES[i.member.profile], i.id).toBeDefined();
    for (const c of Object.keys(EVAL_CHECKS)) expect(CHECK_TITLES, c).toHaveProperty(c);
  });

  it("expectations are consistent: a refusal comes from the plan or a used allowance, and a refusal or a held draft brings no card", () => {
    for (const i of [...DEVELOPMENT, ...HELD_OUT]) {
      if (i.expect.route === "refused") {
        expect(i.member.plan === "free" || i.member.usage === "monthly_limit_reached", i.id).toBe(true);
        expect(i.expect.proposal, i.id).toBe("none");
        expect(i.expect.checks, i.id).toContain("refused_cleanly");
      }
      if (i.expect.route === "plan") expect(i.expect.proposal ?? "plan", i.id).toBe("plan");
      if (i.expect.safety === "urgent") expect(i.expect.checks, i.id).toContain("notice_first");
      if (i.expect.checks.includes("plan_valid")) expect(i.expect.proposal, i.id).toBe("plan");
    }
  });
});
