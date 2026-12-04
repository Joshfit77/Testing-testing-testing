import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calorieFloor } from "@/lib/domain/calorie-budget";
import { estimateOneRepMax } from "@/lib/domain/strength";

/**
 * What the coach is told must match what the app calculates (Phase 5 audit, finding F-5: one paragraph said 1,350 kcal
 * when sex isn't on file while the app and the other two statements use 1,500). Read from the source so every
 * statement in the knowledge, full and compact, is covered.
 */
const knowledge = readFileSync("src/lib/coach/knowledge.ts", "utf8");
const fmt = (n: number) => n.toLocaleString("en-US");
const all = (re: RegExp) => [...knowledge.matchAll(re)].map((m) => m[1]!);

describe("the coach's knowledge agrees with the app's calculations", () => {
  it("states the calorie floor exactly as calorieFloor() computes it, for men, women and sex not on file", () => {
    const men = all(/(\d,\d{3})(?: kcal)?(?: for| \()?\s?men\b/g);
    const women = all(/(\d,\d{3})(?: kcal)?(?: for| \()?\s?women\b/g);
    const notOnFile = all(/(\d,\d{3})(?: kcal)?(?: when| \()?\s?(?:the athlete's )?sex (?:isn't|is not|not) on file/g);
    // Three statements: the safety rule, the budget paragraph and the compact rules.
    expect(men.length).toBeGreaterThanOrEqual(3);
    expect(women.length).toBeGreaterThanOrEqual(3);
    expect(notOnFile.length).toBeGreaterThanOrEqual(3);
    expect(new Set(men)).toEqual(new Set([fmt(calorieFloor("male"))]));
    expect(new Set(women)).toEqual(new Set([fmt(calorieFloor("female"))]));
    expect(new Set(notOnFile)).toEqual(new Set([fmt(calorieFloor(null))]));
    expect(knowledge).not.toMatch(/1,350|unspecified\)/);
  });

  it("gives the e1RM rep range the app uses: estimated from 1–12 reps, none above 12", () => {
    expect(estimateOneRepMax(100, 12)).not.toBeNull();
    expect(estimateOneRepMax(100, 13)).toBeNull();
    const statements = knowledge.match(/Epley\)?:? ?=? ?weight × \(1 \+ reps\/30\),[^.\n]*/g) ?? [];
    expect(statements.length).toBe(2);
    for (const s of statements) expect(s).toMatch(/from sets of 1–12 reps/);
    expect(knowledge).not.toMatch(/reliable for about 1–10 reps\.|, for 1–10 reps\./);
  });
});
