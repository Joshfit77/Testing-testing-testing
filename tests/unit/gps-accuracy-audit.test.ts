import { describe, expect, it } from "vitest";
import { addFix, finishTrack, haversine, splitsForSave, startTrack, tick, trackTotals, type GpsFix, type TrackState } from "@/lib/domain/gps-track";
import { formatPace, METERS_PER_MILE, paceSecondsPer } from "@/lib/domain/activities";
import { splitRows } from "@/lib/domain/run-splits";

/**
 * Accuracy audit for the premium pass (2026-12): distance, pace and splits against figures worked out by hand. Every
 * trace is generated (exact positions, one fix a second, ±5 m reported accuracy), so this checks the arithmetic and
 * the smoothing, not a phone's GPS: real-world accuracy needs the device tests. Tolerances are stated with the reason.
 */
const T0 = Date.UTC(2026, 11, 2, 7, 0, 0);
const LAT0 = 40;
const LNG0 = -75;
const M_PER_DEG_LAT = 111_195.08; // 2π × 6,371,008.8 m ÷ 360
const M_PER_DEG_LNG = M_PER_DEG_LAT * Math.cos((LAT0 * Math.PI) / 180);

/** A path as legs of [east m/s, north m/s, seconds], one fix a second, starting at T0. */
function path(legs: [number, number, number][]): GpsFix[] {
  const fixes: GpsFix[] = [{ lat: LAT0, lng: LNG0, accuracy: 5, t: T0 }];
  let e = 0;
  let n = 0;
  let t = T0;
  for (const [ve, vn, seconds] of legs) {
    for (let i = 0; i < seconds; i++) {
      e += ve;
      n += vn;
      t += 1000;
      fixes.push({ lat: LAT0 + n / M_PER_DEG_LAT, lng: LNG0 + e / M_PER_DEG_LNG, accuracy: 5, t });
    }
  }
  return fixes;
}
const record = (fixes: GpsFix[], unit: "km" | "mi" = "km", kind: "run" | "walk" = "run"): TrackState => {
  let s = startTrack({ id: "audit", kind, unit, now: T0 });
  for (const f of fixes) s = tick(addFix(s, f).state, f.t);
  return finishTrack(s, fixes.at(-1)!.t);
};

describe("great-circle distance", () => {
  it("one degree of latitude is 111.195 km; one degree of longitude shrinks with the cosine of the latitude", () => {
    expect(haversine({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195.08, 0);
    expect(haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195.08, 0);
    // At 60° north a degree of longitude is half as long: 55,597.5 m.
    expect(haversine({ lat: 60, lng: 0 }, { lat: 60, lng: 1 })).toBeGreaterThan(55_590);
    expect(haversine({ lat: 60, lng: 0 }, { lat: 60, lng: 1 })).toBeLessThan(55_600);
  });

  it("London to Paris is about 343.5 km, and the same in both directions", () => {
    const london = { lat: 51.5074, lng: -0.1278 };
    const paris = { lat: 48.8566, lng: 2.3522 };
    const d = haversine(london, paris);
    expect(d).toBeGreaterThan(343_000);
    expect(d).toBeLessThan(344_200);
    expect(haversine(paris, london)).toBeCloseTo(d, 6);
    expect(haversine(london, london)).toBe(0);
  });

  it("a 400 m stretch at running scale is right to the centimetre", () => {
    expect(haversine({ lat: LAT0, lng: LNG0 }, { lat: LAT0 + 400 / M_PER_DEG_LAT, lng: LNG0 })).toBeCloseTo(400, 2);
    expect(haversine({ lat: LAT0, lng: LNG0 }, { lat: LAT0, lng: LNG0 + 400 / M_PER_DEG_LNG })).toBeCloseTo(400, 1);
  });
});

describe("a steady 5 km at 3.2 m/s (5:12.5 a kilometre)", () => {
  const s = record(path([[0, 3.2, 1563]])); // 1563 s × 3.2 = 5,001.6 m
  const t = trackTotals(s);

  it("distance within 0.5% and moving time equal to the time run", () => {
    expect(t.distance_m).toBeGreaterThan(5001.6 * 0.995);
    expect(t.distance_m).toBeLessThan(5001.6 * 1.005);
    expect(t.moving_s).toBe(1563);
    expect(t.elapsed_s).toBe(1563);
  });

  it("five kilometre splits of 312.5 s each, give or take the second the crossing is rounded to", () => {
    expect(s.splits.map((x) => x.distance_m)).toEqual([1000, 2000, 3000, 4000, 5000]);
    for (const sp of s.splits) expect(Math.abs(sp.split_s - 312.5)).toBeLessThanOrEqual(2);
    // Cumulative: the fifth kilometre is crossed at 5,000 ÷ 3.2 = 1,562.5 s.
    expect(Math.abs(s.splits[4]!.moving_s - 1562.5)).toBeLessThanOrEqual(2);
    expect(s.splits.map((x) => x.elapsed_s)).toEqual(s.splits.map((x) => x.moving_s));
  });

  it("average pace 5:12 or 5:13 a kilometre, 8:22 to 8:24 a mile", () => {
    expect(formatPace(paceSecondsPer(t.distance_m, t.moving_s, "km"), "km")).toMatch(/^5:1[23] \/km$/);
    expect(formatPace(paceSecondsPer(t.distance_m, t.moving_s, "mi"), "mi")).toMatch(/^8:2[234] \/mi$/);
  });

  it("in miles: three whole splits of 502.9 s and a short last one that is not called a mile", () => {
    const miles = record(path([[0, 3.2, 1563]]), "mi");
    expect(miles.splits.map((x) => x.distance_m)).toEqual([1609, 3219, 4828]);
    for (const sp of miles.splits) expect(Math.abs(sp.split_s - METERS_PER_MILE / 3.2)).toBeLessThanOrEqual(2);
    const rows = splitRows(splitsForSave(miles));
    expect(rows.map((r) => r.label).slice(0, 3)).toEqual(["Mile 1", "Mile 2", "Mile 3"]);
    // 5,001.6 − 4,828.0 = 173.6 m = 0.11 mi.
    expect(rows[3]!.label).toMatch(/^0\.1[01] mi$/);
    expect(rows[3]!.partial).toBe(true);
    expect(rows.reduce((n, r) => n + r.seconds, 0)).toBe(trackTotals(miles).moving_s);
  });
});

describe("a run that speeds up: 1 km at 2.5 m/s, then 1 km at 4 m/s", () => {
  const s = record(path([[0, 2.5, 400], [0, 4, 250]]));

  it("splits of 400 s and 250 s (within the few seconds the smoothing needs to follow the change of speed)", () => {
    expect(s.splits).toHaveLength(2);
    expect(Math.abs(s.splits[0]!.split_s - 400)).toBeLessThanOrEqual(4);
    expect(Math.abs(s.splits[1]!.split_s - 250)).toBeLessThanOrEqual(4);
    expect(s.splits[0]!.split_s + s.splits[1]!.split_s).toBeLessThanOrEqual(650);
  });

  it("the second kilometre is the best split; the total is 2 km in 650 s (5:25 /km)", () => {
    const rows = splitRows(s.splits);
    expect(rows.map((r) => r.best)).toEqual([false, true]);
    const t = trackTotals(s);
    expect(t.moving_s).toBe(650);
    expect(t.distance_m).toBeGreaterThan(1990);
    expect(t.distance_m).toBeLessThan(2010);
    expect(formatPace(paceSecondsPer(t.distance_m, t.moving_s, "km"), "km")).toMatch(/^5:2[3-7] \/km$/);
  });
});

describe("corners", () => {
  it("a 1 km square (four 250 m sides) reads about 0.7% short: smoothing rounds each right angle slightly", () => {
    // 250 m a side at 2.5 m/s is 100 s a side: east, north, west, south. Measured 992.9 m: never long.
    const t = trackTotals(record(path([[2.5, 0, 100], [0, 2.5, 100], [-2.5, 0, 100], [0, -2.5, 100]])));
    expect(t.distance_m).toBeGreaterThan(985);
    expect(t.distance_m).toBeLessThanOrEqual(1000);
    expect(t.moving_s).toBe(400);
  });

  it("an out-and-back (500 m out, 500 m back) is 1 km less about 12 m at the instant turn-around, not zero", () => {
    // An instant reversal is the hardest case for a smoothed track (the speed passes through zero): measured 987.5 m.
    const t = trackTotals(record(path([[0, 2.5, 200], [0, -2.5, 200]])));
    expect(t.distance_m).toBeGreaterThan(980);
    expect(t.distance_m).toBeLessThanOrEqual(1000);
    expect(t.moving_s).toBeGreaterThanOrEqual(396);
  });

  it("a diagonal is its true length (3-4-5 triangle: 3 m east and 4 m north a second is 5 m/s)", () => {
    const t = trackTotals(record(path([[3, 4, 200]])));
    expect(t.distance_m).toBeGreaterThan(1000 * 0.995);
    expect(t.distance_m).toBeLessThan(1000 * 1.005);
  });
});

describe("pace arithmetic, by hand", () => {
  it("10 km in 50:00 is 5:00 /km and 8:03 /mi", () => {
    expect(formatPace(paceSecondsPer(10_000, 3000, "km"), "km")).toBe("5:00 /km");
    // 3000 s ÷ 6.2137 mi = 482.8 s.
    expect(formatPace(paceSecondsPer(10_000, 3000, "mi"), "mi")).toBe("8:03 /mi");
  });

  it("a 3:30:00 marathon (42.195 km) is 4:59 /km and 8:01 /mi", () => {
    // 12,600 s ÷ 42.195 = 298.6 s; 12,600 ÷ 26.2188 = 480.6 s.
    expect(formatPace(paceSecondsPer(42_195, 12_600, "km"), "km")).toBe("4:59 /km");
    expect(formatPace(paceSecondsPer(42_195, 12_600, "mi"), "mi")).toBe("8:01 /mi");
  });

  it("a 20-minute mile walk is 20:00 /mi and 12:26 /km", () => {
    // 1200 s ÷ 1.609344 km = 745.6 s.
    expect(formatPace(paceSecondsPer(METERS_PER_MILE, 1200, "mi"), "mi")).toBe("20:00 /mi");
    expect(formatPace(paceSecondsPer(METERS_PER_MILE, 1200, "km"), "km")).toBe("12:26 /km");
  });
});
