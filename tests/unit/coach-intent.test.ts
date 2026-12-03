import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detectProgramRequest } from "@/lib/coach/intent";
import { DEVELOPMENT } from "../fixtures/coach-intent/development";
import { HELD_OUT } from "../fixtures/coach-intent/held-out";

/**
 * One coach, no category to choose (Phase 4, section 3): the server decides whether a message asks for a new program.
 * Both labelled sets were written and committed before the rule (commit 217f9a44). The development set is the one the
 * rule was tuned on, so passing it says little on its own; the held-out set was never used for tuning and its hash is
 * pinned here, so it can't be quietly edited to match the rule.
 */
const HELD_OUT_SHA256 = "27b1833623029eaef280436dead59d465e46adbfcd88665d7b1fe8f7c0db3c09";

describe("coach intent: draft a new program or chat", () => {
  it("the held-out set is unchanged since it was frozen", () => {
    const sha = createHash("sha256").update(readFileSync("tests/fixtures/coach-intent/held-out.ts")).digest("hex");
    expect(sha).toBe(HELD_OUT_SHA256);
    expect(HELD_OUT.length).toBeGreaterThanOrEqual(30);
  });

  it("classifies every message in the development set as labelled", () => {
    const wrong = DEVELOPMENT.filter((c) => detectProgramRequest(c.text) !== c.program).map((c) => `${c.program ? "missed" : "false alarm"}: ${c.text}`);
    expect(wrong).toEqual([]);
  });

  it("held-out set: at least 90% right, and no more than one ordinary question treated as a program request", () => {
    const misses = HELD_OUT.filter((c) => c.program && !detectProgramRequest(c.text)).map((c) => c.text);
    const falseAlarms = HELD_OUT.filter((c) => !c.program && detectProgramRequest(c.text)).map((c) => c.text);
    const accuracy = 1 - (misses.length + falseAlarms.length) / HELD_OUT.length;
    // Printed so the measured figure, not just pass/fail, is visible in the test output and the report.
    console.info(`coach intent held-out: ${(accuracy * 100).toFixed(1)}% correct; missed ${JSON.stringify(misses)}; false alarms ${JSON.stringify(falseAlarms)}`);
    expect(accuracy).toBeGreaterThanOrEqual(0.9);
    expect(falseAlarms.length).toBeLessThanOrEqual(1);
  });

  it("never treats an empty or food-only message as a program request", () => {
    expect(detectProgramRequest("")).toBe(false);
    expect(detectProgramRequest("   ")).toBe(false);
    expect(detectProgramRequest("Build me a meal plan with 180 g protein")).toBe(false);
  });
});
