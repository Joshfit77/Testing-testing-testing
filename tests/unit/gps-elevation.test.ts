import { describe, expect, it } from "vitest";
import {
  addFix,
  ELEVATION_MIN_COVERAGE,
  ELEVATION_MIN_SAMPLES,
  elevationSummary,
  finishTrack,
  MAX_ALTITUDE_ACCURACY_M,
  MIN_CLIMB_M,
  pauseTrack,
  resumeTrack,
  startTrack,
  tick,
  type GpsFix,
  type TrackState,
} from "@/lib/domain/gps-track";

/**
 * Elevation from the device's own altitude readings (premium pass, finding R4), on generated traces. The rule under
 * test: use only readings the device rates as accurate, count a rise or fall only once it exceeds that accuracy, count
 * nothing across a pause or a gap, and give no figure at all unless most of the run had usable readings. What a real
 * phone reports for altitude and its accuracy could not be measured here.
 */
const T0 = Date.UTC(2026, 11, 1, 7, 0, 0);
const M_PER_DEG_LAT = 111_195;

/** One fix a second heading north at 3 m/s; `alt(i)` and `altAcc(i)` give the altitude reading of fix i (or none). */
function run(seconds: number, alt: (i: number) => number | null | undefined, altAcc: (i: number) => number | null | undefined = () => 4, from = T0, startM = 0): GpsFix[] {
  return Array.from({ length: seconds + 1 }, (_, i) => ({ lat: 40 + (startM + i * 3) / M_PER_DEG_LAT, lng: -75, accuracy: 5, t: from + i * 1000, alt: alt(i), altAcc: altAcc(i) }));
}
const feed = (s: TrackState, fixes: GpsFix[]) => fixes.reduce((acc, f) => tick(addFix(acc, f).state, f.t), s);
const fresh = () => startTrack({ id: "ele", kind: "run", unit: "km", now: T0 });
/** Deterministic "noise" in [-1, 1]. */
const noise = (i: number) => Math.sin(i * 12.9898) * Math.cos(i * 4.1414);

describe("elevation gain", () => {
  it("gives nothing when the device reports no altitude, or no accuracy for it", () => {
    expect(elevationSummary(feed(fresh(), run(300, () => null, () => null)))).toBeNull();
    expect(elevationSummary(feed(fresh(), run(300, () => undefined, () => undefined)))).toBeNull();
    // Altitude without a stated accuracy (some Android browsers): not used, because there is no way to judge it.
    expect(elevationSummary(feed(fresh(), run(300, (i) => 100 + i * 0.1, () => null)))).toBeNull();
    // And a draft from before altitude was captured has no elevation state at all.
    expect(elevationSummary({})).toBeNull();
  });

  it("a steady 60 m climb over 10 minutes reads close to 60 m, with almost no descent", () => {
    // 0.1 m/s for 600 s, with ±1.5 m of reading noise; the device says ±4 m.
    const s = feed(fresh(), run(600, (i) => 100 + i * 0.1 + 1.5 * noise(i)));
    const e = elevationSummary(s)!;
    expect(e).not.toBeNull();
    // Smoothing lags the climb by about a metre (10 s at 0.1 m/s) and the noise moves it by a little: 56–61 m.
    expect(e.gainM).toBeGreaterThanOrEqual(56);
    expect(e.gainM).toBeLessThanOrEqual(61);
    expect(e.lossM).toBe(0);
    expect(e.samples).toBe(601);
    expect(e.coverage).toBe(1);
    expect(e.accuracyM).toBe(4);
  });

  it("flat ground with ±3 m of reading noise is no climb at all", () => {
    const e = elevationSummary(feed(fresh(), run(900, (i) => 50 + 3 * noise(i), () => 5)))!;
    expect(e.gainM).toBe(0);
    expect(e.lossM).toBe(0);
  });

  it("up 20 m, down 20 m, up 20 m: about 40 m gained and 20 m lost", () => {
    // Each leg is 200 s at 0.1 m/s.
    const profile = (i: number) => (i <= 200 ? i * 0.1 : i <= 400 ? 20 - (i - 200) * 0.1 : (i - 400) * 0.1);
    const e = elevationSummary(feed(fresh(), run(600, (i) => 300 + profile(i))))!;
    // Each rise is counted from its lowest to its highest smoothed point; the smoothing rounds each turn off by
    // about a metre (10 s at 0.1 m/s): 36–40 m up, 17–20 m down.
    expect(e.gainM).toBeGreaterThanOrEqual(36);
    expect(e.gainM).toBeLessThanOrEqual(40);
    expect(e.lossM).toBeGreaterThanOrEqual(17);
    expect(e.lossM).toBeLessThanOrEqual(20);
  });

  it("ripples smaller than the device's stated accuracy are not counted", () => {
    // ±2 m undulation every 60 s; the device says ±4 m, so the threshold is 4 m.
    const e = elevationSummary(feed(fresh(), run(600, (i) => 200 + 2 * Math.sin((i / 60) * 2 * Math.PI))))!;
    expect(e.gainM).toBe(0);
    expect(e.lossM).toBe(0);
  });

  it("the threshold follows the accuracy the device claims, between 3 m and 10 m", () => {
    // 7 m bumps every 120 s (14 m peak to trough).
    const bumps = (i: number) => 100 + 7 * Math.sin((i / 120) * 2 * Math.PI);
    const precise = elevationSummary(feed(fresh(), run(600, bumps, () => 2)))!;
    const coarse = elevationSummary(feed(fresh(), run(600, bumps, () => 10)))!;
    // The ground rises 7 m, then four times 14 m, then 7 m: 70 m. Smoothing takes about a tenth off each swing.
    // ±2 m claimed: the threshold is the 3 m floor, so every rise counts: 55–70 m.
    expect(precise.gainM).toBeGreaterThanOrEqual(55);
    expect(precise.gainM).toBeLessThanOrEqual(70);
    // ±10 m claimed: the two 7 m half-rises at the ends never clear 10 m, so only the four full ones count: 44–56 m.
    expect(coarse.gainM).toBeGreaterThanOrEqual(44);
    expect(coarse.gainM).toBeLessThanOrEqual(56);
    expect(coarse.gainM).toBeLessThan(precise.gainM);
    expect(MIN_CLIMB_M).toBe(3);
    expect(MAX_ALTITUDE_ACCURACY_M).toBe(10);
  });

  it("readings the device rates worse than 10 m are not used, and too few usable readings means no figure", () => {
    // Every reading ±25 m: nothing usable.
    expect(elevationSummary(feed(fresh(), run(600, (i) => 100 + i * 0.1, () => 25)))).toBeNull();
    // Usable on one fix in two: under the 80% needed, however good those readings are.
    const half = feed(fresh(), run(600, (i) => 100 + i * 0.1, (i) => (i % 2 ? 4 : 30)));
    expect(half.elevation!.used / half.elevation!.seen).toBeLessThan(ELEVATION_MIN_COVERAGE);
    expect(elevationSummary(half)).toBeNull();
    // Usable on nine in ten: reported, and the coverage is recorded with it.
    const most = elevationSummary(feed(fresh(), run(600, (i) => 100 + i * 0.1, (i) => (i % 10 ? 4 : 30))))!;
    expect(most.coverage).toBe(0.9);
    expect(most.gainM).toBeGreaterThanOrEqual(56);
    expect(most.gainM).toBeLessThanOrEqual(61);
  });

  it("a recording too short to judge has no figure", () => {
    const short = feed(fresh(), run(ELEVATION_MIN_SAMPLES - 2, (i) => 100 + i));
    expect(short.elevation!.used).toBe(ELEVATION_MIN_SAMPLES - 1);
    expect(elevationSummary(short)).toBeNull();
    expect(elevationSummary(feed(fresh(), run(ELEVATION_MIN_SAMPLES - 1, (i) => 100 + i)))).not.toBeNull();
  });

  it("a lift or a drive taken during a pause is not a climb", () => {
    let s = feed(fresh(), run(120, () => 100));
    s = pauseTrack(s, T0 + 121_000);
    s = resumeTrack(s, T0 + 300_000);
    // 80 m higher when recording resumes, then flat again.
    s = feed(s, run(120, () => 180, () => 4, T0 + 301_000, 2000));
    const e = elevationSummary(finishTrack(s, T0 + 421_000))!;
    expect(e.gainM).toBe(0);
    expect(e.lossM).toBe(0);
    expect(e.samples).toBe(242);
  });

  it("a height change across a signal gap is not counted either", () => {
    let s = feed(fresh(), run(60, () => 100));
    for (let t = T0 + 61_000; t <= T0 + 120_000; t += 1000) s = tick(s, t);
    expect(s.signalLost).toBe(true);
    s = feed(s, run(60, () => 140, () => 4, T0 + 121_000, 500));
    expect(elevationSummary(s)).toMatchObject({ gainM: 0, lossM: 0 });
  });

  it("standing still does not add readings: drift at a traffic light is not elevation", () => {
    let s = feed(fresh(), run(60, () => 100));
    const seen = s.elevation!.seen;
    // 2 minutes on the spot while the altitude reading wanders by 6 m.
    for (let i = 1; i <= 120; i++) {
      const f: GpsFix = { lat: 40 + 180 / M_PER_DEG_LAT, lng: -75, accuracy: 5, t: T0 + (60 + i) * 1000, alt: 100 + 6 * Math.sin(i / 20), altAcc: 4 };
      s = tick(addFix(s, f).state, f.t);
    }
    // Only the few fixes while the smoothed speed was still falling were taken.
    expect(s.elevation!.seen - seen).toBeLessThanOrEqual(8);
    expect(elevationSummary(s)).toMatchObject({ gainM: 0 });
  });
});
