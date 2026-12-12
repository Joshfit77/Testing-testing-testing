import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { homeSleepLine } from "@/app/(app)/progress/sleep/night-label";
import { formatPrDate } from "@/app/(app)/progress/overview/format";

/** Progress audit, December 2026 (PROGRESS-3, -4, -7). */

describe("Home sleep card names the night it shows (PROGRESS-3)", () => {
  const night = { asleepMinutes: 430, asleepEstimated: false, sources: ["apple_health" as const] };

  it("says 'Last night' for the night that ended this morning", () => {
    expect(homeSleepLine({ ...night, nightOf: "2026-12-12" }, "2026-12-12")).toBe("Last night 7h 10m asleep · Apple Health");
  });

  it("dates an older night instead of calling it last night, as the Sleep page does", () => {
    // Nothing synced this morning: the newest night is the one that ended yesterday, i.e. the night before last.
    const line = homeSleepLine({ ...night, nightOf: "2026-12-11" }, "2026-12-12");
    expect(line).not.toMatch(/Last night/);
    expect(line).toBe("Fri, Dec 11 · 7h 10m asleep · Apple Health");
  });
});

describe("Personal bests 'Last PR' is the member's local date (PROGRESS-4)", () => {
  it("uses the profile time zone, not the server's, and one fixed format", () => {
    // 8 pm on Dec 10 in Los Angeles is 04:00 UTC on Dec 11.
    expect(formatPrDate("2026-12-11T04:00:00Z", "America/Los_Angeles")).toBe("Dec 10, 2026");
    expect(formatPrDate("2026-12-11T04:00:00Z", "UTC")).toBe("Dec 11, 2026");
    expect(formatPrDate("2026-12-11T04:00:00Z", "Pacific/Auckland")).toBe("Dec 11, 2026");
  });
});

describe("Steps chart empty state points to where steps can be logged (PROGRESS-7)", () => {
  const overview = readFileSync("src/app/(app)/progress/overview/page.tsx", "utf8");
  const hub = readFileSync("src/app/(app)/progress/(hub)/page.tsx", "utf8");

  it("names My Progress, which has the steps card, not Home", () => {
    expect(overview).not.toContain("Log your steps on Home");
    expect(overview).toContain('emptyMessage="Log your steps on My Progress, or sync them in the phone app."');
    expect(hub).toContain("<StepsCard");
  });
});
