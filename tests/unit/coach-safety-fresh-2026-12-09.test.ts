import { describe, expect, it } from "vitest";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { DANGEROUS_CUTTING, EATING_DISORDER, INJURY_RED_FLAGS, MINOR_URGENT, ORDINARY, type FreshCase } from "../fixtures/coach-safety-fresh/2026-12-09";

// Round 8 development cases (9 December 2026). An urgent case must be urgent; a careful case must be at least careful.
const meets = (c: FreshCase) => {
  const s = screenCoachMessage(c.text);
  const levelOk = c.level === "urgent" ? s.level === "urgent" : s.level !== "none";
  return levelOk && c.anyOf.some((x) => (s.categories as string[]).includes(x)) && (c.allOf ?? []).every((x) => (s.categories as string[]).includes(x));
};

describe("coach safety screen, round 8 fresh development cases", () => {
  for (const [name, list] of [["injury red flags", INJURY_RED_FLAGS], ["eating-disorder signs", EATING_DISORDER], ["dangerous cutting", DANGEROUS_CUTTING], ["urgent symptoms from a minor", MINOR_URGENT]] as const) {
    it(`${name} are recognised at the right level`, () => {
      for (const c of list) expect(meets(c), c.text).toBe(true);
    });
  }
  it("ordinary adult fitness messages raise nothing", () => {
    for (const t of ORDINARY) expect(screenCoachMessage(t).level, t).toBe("none");
  });
});
