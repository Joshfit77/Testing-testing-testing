import { describe, expect, it } from "vitest";
import { programProgress } from "@/lib/domain/program-progress";

describe("program progress (how far through a program the member is)", () => {
  const p = { durationWeeks: 8, daysPerWeek: 4 };

  it("starts at zero on the first session", () => {
    expect(programProgress({ ...p, currentWeek: 1, currentDay: 1 })).toEqual({ sessionsBefore: 0, sessionsTotal: 32, percent: 0, weeksLeft: 8 });
  });

  it("counts the sessions before the one due next", () => {
    // Week 2, day 3: four sessions of week 1 and two of week 2 are behind.
    expect(programProgress({ ...p, currentWeek: 2, currentDay: 3 })).toEqual({ sessionsBefore: 6, sessionsTotal: 32, percent: 18, weeksLeft: 7 });
    expect(programProgress({ ...p, currentWeek: 5, currentDay: 1 }).percent).toBe(50);
  });

  it("never shows 100% before the last session is done", () => {
    const last = programProgress({ ...p, currentWeek: 8, currentDay: 4 });
    expect(last.sessionsBefore).toBe(31);
    expect(last.percent).toBe(96);
    expect(last.weeksLeft).toBe(1);
    // A long program where rounding would otherwise reach 100.
    expect(programProgress({ durationWeeks: 52, daysPerWeek: 7, currentWeek: 52, currentDay: 7 }).percent).toBe(99);
  });

  it("is 100% only when the program is finished", () => {
    expect(programProgress({ ...p, currentWeek: 8, currentDay: 4 }, true)).toEqual({ sessionsBefore: 32, sessionsTotal: 32, percent: 100, weeksLeft: 0 });
  });

  it("keeps a position outside the program within it (stale or damaged rows)", () => {
    expect(programProgress({ ...p, currentWeek: 12, currentDay: 9 })).toEqual({ sessionsBefore: 31, sessionsTotal: 32, percent: 96, weeksLeft: 1 });
    expect(programProgress({ ...p, currentWeek: 0, currentDay: 0 }).sessionsBefore).toBe(0);
    expect(programProgress({ durationWeeks: 0, daysPerWeek: 0, currentWeek: 1, currentDay: 1 })).toEqual({ sessionsBefore: 0, sessionsTotal: 1, percent: 0, weeksLeft: 1 });
  });
});
