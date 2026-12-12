import { describe, expect, it } from "vitest";
import { formatPace, type ActivityLike } from "@/lib/domain/activities";
import { averageRunPace, dashboardSince, longestRun, monthRange, periodSummary, recentActivities, runDashboard, weeklyRunPace, weekRange } from "@/lib/domain/run-dashboard";

/**
 * The Run dashboard's figures on a hand-built month (finding R2). "Today" is Thursday 3 December 2026 in New York.
 * That week runs Monday 30 November to Sunday 6 December; the month starts on Tuesday 1 December, so the week holds a
 * day the month does not.
 */
const NY = "America/New_York";
const TODAY = "2026-12-03";

let n = 0;
const act = (started_at: string, kind: "run" | "walk", distance_m: number | null, moving_s: number, over: Partial<ActivityLike> = {}): ActivityLike => ({
  id: `a${++n}`,
  kind,
  source: "manual",
  started_at,
  distance_m,
  elapsed_s: moving_s,
  moving_s,
  ...over,
});

// New York is UTC-5 in winter: 05:00Z is local midnight.
const activities: ActivityLike[] = [
  // Sunday 29 November, 23:30 local (04:30Z on the 30th): the week before, and November.
  act("2026-11-30T04:30:00Z", "run", 8000, 2400),
  // Monday 30 November, 00:30 local (05:30Z): this week, but still November.
  act("2026-11-30T05:30:00Z", "run", 5000, 1500),
  // Tuesday 1 December, 07:00 local: this week and this month.
  act("2026-12-01T12:00:00Z", "run", 10000, 3300, { source: "gps" }),
  // Wednesday 2 December: a walk.
  act("2026-12-02T12:00:00Z", "walk", 3000, 2100),
  // Wednesday 2 December: a run logged by time only (no distance).
  act("2026-12-02T23:00:00Z", "run", null, 1200),
  // Thursday 3 December: deleted, so it counts nowhere.
  act("2026-12-03T12:00:00Z", "run", 21000, 7200, { deleted_at: "2026-12-03T13:00:00Z" }),
  // Mid-November: outside both.
  act("2026-11-15T12:00:00Z", "run", 12000, 3900),
];

describe("periods", () => {
  it("a week is Monday to Monday and a month the 1st to the 1st", () => {
    expect(weekRange(TODAY)).toEqual({ from: "2026-11-30", to: "2026-12-07" });
    expect(weekRange("2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-07" }); // a Sunday ends its week
    expect(weekRange("2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-14" }); // a Monday starts one
    expect(monthRange(TODAY)).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(monthRange("2026-02-14")).toEqual({ from: "2026-02-01", to: "2026-03-01" });
    // Whichever starts first decides how far back the dashboard has to read.
    expect(dashboardSince(TODAY)).toBe("2026-11-30");
    expect(dashboardSince("2026-12-20")).toBe("2026-12-01");
  });
});

describe("this week and this month", () => {
  const { week, month } = runDashboard(activities, NY, TODAY);

  it("this week: Monday's run counts, Sunday night's does not, the deleted run does not", () => {
    // 5 km + 10 km runs, a 3 km walk and a time-only run.
    expect(week).toMatchObject({ count: 4, runs: 3, walks: 1, distanceM: 18000, runDistanceM: 15000, walkDistanceM: 3000 });
    // 1500 + 3300 + 2100 + 1200 s.
    expect(week.movingS).toBe(8100);
  });

  it("this month starts on the 1st: Monday 30 November is in the week but not the month", () => {
    expect(month).toMatchObject({ count: 3, runs: 2, walks: 1, distanceM: 13000, runDistanceM: 10000, walkDistanceM: 3000 });
    expect(month.movingS).toBe(6600);
  });

  it("average pace is running pace: the walk and the time-only run are left out of it", () => {
    // Week: 15 km of running in 1500 + 3300 = 4800 s is 320 s/km = 5:20 /km. With the walk mixed in it would be 6:23.
    expect(week).toMatchObject({ paceDistanceM: 15000, paceMovingS: 4800 });
    expect(averageRunPace(week, "km")).toBe(320);
    expect(formatPace(averageRunPace(week, "km"), "km")).toBe("5:20 /km");
    // 4800 s over 15,000 m is 514.99 s a mile.
    expect(formatPace(averageRunPace(week, "mi"), "mi")).toBe("8:35 /mi");
    // Month: the 10 km in 3300 s alone, 5:30 /km.
    expect(formatPace(averageRunPace(month, "km"), "km")).toBe("5:30 /km");
  });

  it("it is distance-weighted, not a mean of each run's pace", () => {
    // 1 km in 4:00 and 9 km in 54:00 (6:00 /km): 10 km in 58:00 is 5:48 /km. The mean of 4:00 and 6:00 would be 5:00.
    const p = periodSummary([act("2026-12-01T12:00:00Z", "run", 1000, 240), act("2026-12-02T12:00:00Z", "run", 9000, 3240)], NY, weekRange(TODAY));
    expect(formatPace(averageRunPace(p, "km"), "km")).toBe("5:48 /km");
  });

  it("a period with nothing in it is zeros and no pace; walks alone give no running pace", () => {
    const empty = periodSummary([], NY, weekRange(TODAY));
    expect(empty).toMatchObject({ count: 0, distanceM: 0, movingS: 0 });
    expect(averageRunPace(empty, "km")).toBeNull();
    const walks = periodSummary([act("2026-12-02T12:00:00Z", "walk", 4000, 2800)], NY, weekRange(TODAY));
    expect(walks).toMatchObject({ count: 1, walks: 1, distanceM: 4000 });
    expect(averageRunPace(walks, "km")).toBeNull();
  });

  it("the member's time zone decides the day, not the server's", () => {
    // The Sunday-night run (04:30Z Monday) is in this week for someone in London, and in the week before in New York.
    const run = [act("2026-11-30T04:30:00Z", "run", 8000, 2400)];
    expect(periodSummary(run, "Europe/London", weekRange(TODAY)).count).toBe(1);
    expect(periodSummary(run, NY, weekRange(TODAY)).count).toBe(0);
    // 1 December 03:00Z is still 30 November in New York: this week, not this month.
    const late = [act("2026-12-01T03:00:00Z", "run", 5000, 1500)];
    expect(periodSummary(late, NY, monthRange(TODAY)).count).toBe(0);
    expect(periodSummary(late, "UTC", monthRange(TODAY)).count).toBe(1);
  });
});

describe("recent activities and the longest run", () => {
  it("lists the newest first, without deleted ones, however they were passed in", () => {
    const recent = recentActivities([...activities].reverse(), 3);
    expect(recent.map((a) => a.started_at)).toEqual(["2026-12-02T23:00:00Z", "2026-12-02T12:00:00Z", "2026-12-01T12:00:00Z"]);
    expect(recentActivities(activities)).toHaveLength(5);
    expect(recentActivities(activities, 0)).toEqual([]);
    expect(recentActivities(activities, 50).some((a) => a.deleted_at)).toBe(false);
  });

  it("the longest run is by distance: never a walk, a deleted run or a time-only run", () => {
    // The deleted 21 km would win; the 12 km from mid-November does.
    expect(longestRun(activities)).toMatchObject({ distanceM: 12000, startedAt: "2026-11-15T12:00:00Z", selfReported: true });
    expect(longestRun([act("2026-12-01T12:00:00Z", "walk", 30000, 20000), act("2026-12-02T12:00:00Z", "run", null, 4000)])).toBeNull();
    expect(longestRun([])).toBeNull();
    // A GPS run is measured, not self-reported; the earlier of two equal runs keeps the record.
    const first = act("2026-10-01T12:00:00Z", "run", 15000, 5000, { source: "gps" });
    const second = act("2026-11-01T12:00:00Z", "run", 15000, 4800);
    expect(longestRun([second, first])).toMatchObject({ activityId: first.id, selfReported: false });
  });
});

describe("weekly running pace (the Run page's pace chart)", () => {
  it("leaves a time-only run out, like the period table (TRAINING-2)", () => {
    // Week of Monday 7 December: a 5 km run in 25:00 and a 30-minute run logged without a distance.
    const week = [act("2026-12-08T12:00:00Z", "run", 5000, 1500), act("2026-12-09T12:00:00Z", "run", null, 1800)];
    const [pace] = weeklyRunPace(week, NY, ["2026-12-07"], "km");
    expect(pace).toBe(300);
    expect(pace).toBe(averageRunPace(periodSummary(week, NY, weekRange("2026-12-08")), "km"));
  });

  it("matches the table's pace for every week, and is null for a week with no run distance", () => {
    const weeks = ["2026-11-09", "2026-11-23", "2026-11-30", "2026-12-07"];
    const paces = weeklyRunPace(activities, NY, weeks, "km");
    expect(paces).toEqual(weeks.map((w) => averageRunPace(periodSummary(activities, NY, weekRange(w)), "km")));
    expect(paces[3]).toBeNull();
    expect(weeklyRunPace([act("2026-12-08T12:00:00Z", "run", null, 1800), act("2026-12-08T13:00:00Z", "walk", 3000, 1800)], NY, ["2026-12-07"], "km")).toEqual([null]);
  });
});
