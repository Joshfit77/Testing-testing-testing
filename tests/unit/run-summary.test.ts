import { describe, expect, it } from "vitest";
import { activityDateLabel, activityShareText, estimatedCalories, formatElevation } from "@/lib/domain/run-summary";
import { splitRows } from "@/lib/domain/run-splits";
import { activityCalories } from "@/lib/domain/exercise-energy";

const MI = 1609.344;
const run = { kind: "run" as const, distance_m: 5000, moving_s: 1670, started_at: "2026-11-14T12:05:00Z", timezone: "America/New_York" };

describe("calorie estimate", () => {
  it("is about 1 kcal per kg per km running and half that walking", () => {
    // 70 kg over 5 km: 350 kcal running, 175 walking.
    expect(estimatedCalories(run, 70)).toBe(350);
    expect(estimatedCalories({ ...run, kind: "walk" }, 70)).toBe(175);
    // 82 kg over 10.2 km running: 836.4, rounded.
    expect(estimatedCalories({ ...run, distance_m: 10200 }, 82)).toBe(836);
  });

  it("uses moving time when there is no distance (a run logged by time only)", () => {
    // 30 minutes running at 9.8 MET for 70 kg: 9.8 × 3.5 × 70 ÷ 200 × 30 = 360.
    expect(estimatedCalories({ kind: "run", distance_m: null, moving_s: 1800 }, 70)).toBe(360);
    // 30 minutes walking at 3.5 MET: 128.6, rounded.
    expect(estimatedCalories({ kind: "walk", distance_m: null, moving_s: 1800 }, 70)).toBe(129);
  });

  it("gives nothing without a weight on record, rather than guessing one", () => {
    expect(estimatedCalories(run, null)).toBeNull();
    expect(estimatedCalories(run, undefined)).toBeNull();
    expect(estimatedCalories(run, 0)).toBeNull();
    expect(estimatedCalories(run, Number.NaN)).toBeNull();
    expect(estimatedCalories(run, -70)).toBeNull();
  });

  it("is the same figure the day's calorie budget counts for the activity", () => {
    expect(estimatedCalories(run, 64.2)).toBe(activityCalories(run, 64.2));
  });
});

describe("share text", () => {
  it("is the kind, distance, time, pace and date, in the member's units", () => {
    expect(activityShareText(run, "km")).toBe("Run · 5.00 km in 27:50 (5:34 /km)\nSaturday, November 14, 2026");
    expect(activityShareText(run, "mi")).toBe("Run · 3.11 mi in 27:50 (8:58 /mi)\nSaturday, November 14, 2026");
    expect(activityShareText({ ...run, kind: "walk", distance_m: 3600, moving_s: 2520 }, "km")).toBe("Walk · 3.60 km in 42:00 (11:40 /km)\nSaturday, November 14, 2026");
  });

  it("an entry with no distance shares its time only", () => {
    expect(activityShareText({ ...run, distance_m: null, moving_s: 2700 }, "mi")).toBe("Run · 45:00\nSaturday, November 14, 2026");
  });

  it("never carries a place, a coordinate, a time of day or notes", () => {
    // Whatever else the activity object holds, only the five fields are read.
    const full = { ...run, route: { type: "MultiLineString", coordinates: [[[-73.9665, 40.7812], [-73.9651, 40.7829]]] }, notes: "From home on Elm Street", splits: [], id: "abc" };
    const text = activityShareText(full, "km");
    expect(text).not.toMatch(/40\.78|73\.96|Elm Street|route|map|http|\d{1,2}:\d{2}\s?(AM|PM)/i);
    expect(text.split("\n")).toHaveLength(2);
  });

  it("the date is the day it happened where it was logged", () => {
    // 03:30Z on the 15th is still the evening of the 14th in New York.
    expect(activityDateLabel("2026-11-15T03:30:00Z", "America/New_York")).toBe("Saturday, November 14, 2026");
    expect(activityDateLabel("2026-11-15T03:30:00Z", "Europe/London")).toBe("Sunday, November 15, 2026");
    // An unknown zone falls back to UTC instead of throwing.
    expect(activityDateLabel("2026-11-15T03:30:00Z", "Not/AZone")).toBe("Sunday, November 15, 2026");
  });
});

describe("split paces and the best split", () => {
  const miles = splitRows([
    { index: 1, unit: "mi", distance_m: Math.round(MI), moving_s: 523, split_s: 523 },
    { index: 2, unit: "mi", distance_m: Math.round(2 * MI), moving_s: 1056, split_s: 533 },
    { index: 3, unit: "mi", distance_m: Math.round(3 * MI), moving_s: 1569, split_s: 513 },
    { index: 4, unit: "mi", distance_m: 5000, moving_s: 1625, split_s: 56 },
  ]);

  it("a whole split's pace is its own time; the short last one is scaled to a whole unit", () => {
    // The last stretch: 5000 − 4828 = 172 m in 56 s is 56 ÷ (172 ÷ 1609.344) = 524 s a mile.
    expect(miles.map((r) => r.paceSeconds && Math.round(r.paceSeconds))).toEqual([523, 533, 513, 524]);
    expect(miles[3]!.paceSeconds).toBeGreaterThan(520);
    expect(miles[3]!.paceSeconds).toBeLessThan(528);
    expect(miles.every((r) => r.unit === "mi")).toBe(true);
  });

  it("marks the fastest whole split, and only that one", () => {
    expect(miles.map((r) => r.best)).toEqual([false, false, true, false]);
  });

  it("a short last split is never the best, however fast it was", () => {
    const rows = splitRows([
      { index: 1, unit: "km", distance_m: 1000, moving_s: 300, split_s: 300 },
      { index: 2, unit: "km", distance_m: 2000, moving_s: 610, split_s: 310 },
      { index: 3, unit: "km", distance_m: 2200, moving_s: 650, split_s: 40 }, // 200 m at 3:20 /km
    ]);
    expect(rows.map((r) => r.best)).toEqual([true, false, false]);
    expect(Math.round(rows[2]!.paceSeconds!)).toBe(200);
  });

  it("nothing is marked with fewer than two whole splits to compare; the earlier of two equal splits wins", () => {
    expect(splitRows([{ index: 1, unit: "km", distance_m: 1000, moving_s: 300 }]).some((r) => r.best)).toBe(false);
    expect(splitRows([
      { index: 1, unit: "km", distance_m: 1000, moving_s: 300 },
      { index: 2, unit: "km", distance_m: 1400, moving_s: 400, split_s: 100 },
    ]).some((r) => r.best)).toBe(false);
    const tie = splitRows([
      { index: 1, unit: "km", distance_m: 1000, moving_s: 300 },
      { index: 2, unit: "km", distance_m: 2000, moving_s: 600 },
    ]);
    expect(tie.map((r) => r.best)).toEqual([true, false]);
    expect(splitRows([])).toEqual([]);
  });
});

describe("elevation as shown", () => {
  it("whole metres, or feet for members on miles", () => {
    expect(formatElevation(84.4, "km")).toBe("84 m");
    expect(formatElevation(84.4, "mi")).toBe("277 ft");
    expect(formatElevation(0, "km")).toBe("0 m");
  });
});
