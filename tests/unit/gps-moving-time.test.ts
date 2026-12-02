import { describe, expect, it } from "vitest";
import {
  addFix,
  AUTO_PAUSE_AFTER_MS,
  finishTrack,
  gpsSignal,
  MAX_SPEED_MS,
  movingSeconds,
  pauseTrack,
  recoverTrack,
  resumeTrack,
  setAutoPause,
  SIGNAL_LOST_MS,
  splitsForSave,
  startTrack,
  tick,
  trackTotals,
  unpausedSecondsAt,
  type GpsFix,
  type TrackState,
} from "@/lib/domain/gps-track";
import { formatPace, paceSecondsPer } from "@/lib/domain/activities";

/**
 * Moving time, average pace and auto-pause (premium pass, finding R3), on generated traces with the figures worked
 * out by hand. Moving time used to be "every second the recording wasn't paused", so waiting for the first fix,
 * standing at a light and running through a tunnel all slowed the average pace. It is now measured the way distance
 * is: between consecutive usable fixes, while moving. Real outdoor behaviour can't be tested here.
 */
const T0 = Date.UTC(2026, 11, 1, 7, 0, 0);
const LAT0 = 40.0;
const LNG0 = -75.0;
const M_PER_DEG_LAT = 111_195;

const at = (m: number, t: number, accuracy = 5): GpsFix => ({ lat: LAT0 + m / M_PER_DEG_LAT, lng: LNG0, accuracy, t });
/** One fix a second heading north at `speed` m/s from `startM`, `seconds + 1` fixes starting at `from`. */
const straight = (from: number, seconds: number, speed: number, startM = 0): GpsFix[] => Array.from({ length: seconds + 1 }, (_, i) => at(startM + i * speed, from + i * 1000));
/** One fix a second at the same spot. */
const standing = (from: number, seconds: number, atM: number): GpsFix[] => Array.from({ length: seconds }, (_, i) => at(atM, from + i * 1000));
const feed = (s: TrackState, fixes: GpsFix[]) => fixes.reduce((acc, f) => tick(addFix(acc, f).state, f.t), s);
const fresh = (kind: "run" | "walk" = "run", unit: "km" | "mi" = "km", autoPause = false) => startTrack({ id: "mt", kind, unit, now: T0, autoPause });

describe("moving time", () => {
  it("waiting for the first fix is elapsed time, not moving time", () => {
    let s = fresh();
    // 30 s of readings too imprecise to start from (35 m), then a good fix and 100 s at 3 m/s.
    for (let i = 1; i <= 30; i++) s = addFix(s, at(0, T0 + i * 1000, 35)).state;
    expect(s.status).toBe("acquiring");
    expect(movingSeconds(s)).toBe(0);
    s = feed(s, straight(T0 + 31_000, 100, 3));
    s = finishTrack(s, T0 + 131_000);
    const t = trackTotals(s);
    expect(t.elapsed_s).toBe(131);
    // 100 intervals of 1 s between the 101 good fixes.
    expect(t.moving_s).toBe(100);
    // 300 m in 100 s: 5:33 /km. Over the 131 s the clock ran it would have read 7:17 /km.
    expect(t.distance_m).toBeGreaterThan(297);
    expect(t.distance_m).toBeLessThan(303);
    expect(formatPace(paceSecondsPer(300, t.moving_s, "km"), "km")).toBe("5:33 /km");
    expect(formatPace(paceSecondsPer(300, 131, "km"), "km")).toBe("7:17 /km");
  });

  it("standing still adds neither distance nor moving time", () => {
    // Run 100 s at 3 m/s (300 m), stand at a light for 120 s, run another 100 s.
    let s = feed(fresh(), straight(T0, 100, 3));
    const beforeStop = movingSeconds(s);
    expect(beforeStop).toBe(100);
    s = feed(s, standing(T0 + 101_000, 120, 300));
    // The smoothed speed takes a few seconds to fall below the standing-still threshold: those seconds still count.
    const atLight = movingSeconds(s) - beforeStop;
    expect(atLight).toBeGreaterThanOrEqual(0);
    expect(atLight).toBeLessThanOrEqual(8);
    s = feed(s, straight(T0 + 221_000, 100, 3, 300));
    s = finishTrack(s, T0 + 321_000);
    const t = trackTotals(s);
    expect(t.elapsed_s).toBe(321);
    // 200 s of running, plus the few seconds slowing down and setting off again; never the 120 s at the light.
    expect(t.moving_s).toBeGreaterThanOrEqual(198);
    expect(t.moving_s).toBeLessThanOrEqual(212);
    expect(t.distance_m).toBeGreaterThan(590);
    expect(t.distance_m).toBeLessThan(606);
  });

  it("a signal gap noticed by the clock adds no moving time, and the first fix after it starts from zero again", () => {
    let s = feed(fresh(), straight(T0, 60, 3));
    for (let t = T0 + 61_000; t <= T0 + 100_000; t += 1000) s = tick(s, t);
    expect(s.signalLost).toBe(true);
    expect(movingSeconds(s)).toBe(60);
    s = addFix(s, at(300, T0 + 101_000)).state;
    // The fix that ends the gap starts a new line: the 41 s since the last fix are not moving time.
    expect(movingSeconds(s)).toBe(60);
    s = feed(s, straight(T0 + 102_000, 30, 3, 303));
    expect(movingSeconds(s)).toBe(91);
  });

  it("a few rejected readings in a row do not cost moving time: the next good fix covers the stretch", () => {
    let s = feed(fresh(), straight(T0, 30, 3));
    // 5 s of imprecise readings (40 m) while still running, then good fixes again.
    for (let i = 31; i <= 35; i++) s = addFix(s, at(i * 3, T0 + i * 1000, 40)).state;
    s = feed(s, straight(T0 + 36_000, 24, 3, 108));
    expect(s.lines).toHaveLength(1);
    expect(trackTotals(finishTrack(s, T0 + 60_000)).moving_s).toBe(60);
  });

  it("a stretch longer than the signal-loss window is never counted, however the fixes arrive", () => {
    let s = feed(fresh(), straight(T0, 30, 3));
    // One fix exactly at the window: still the same line, and the 15 s are moving time.
    s = addFix(s, at(90 + 45, T0 + 30_000 + SIGNAL_LOST_MS)).state;
    expect(s.lines).toHaveLength(1);
    expect(movingSeconds(s)).toBe(45);
    // The next one comes 16 s later: a gap, a new line, nothing added.
    s = addFix(s, at(135 + 48, T0 + 30_000 + SIGNAL_LOST_MS + 16_000)).state;
    expect(s.lines).toHaveLength(2);
    expect(movingSeconds(s)).toBe(45);
  });

  it("a split's moving time leaves out a stop inside it; its elapsed time keeps it", () => {
    // 1.2 km at 4 m/s with a 60 s stop at 500 m.
    let s = feed(fresh(), straight(T0, 125, 4));
    s = feed(s, standing(T0 + 126_000, 60, 500));
    s = feed(s, straight(T0 + 186_000, 175, 4, 500));
    s = finishTrack(s, T0 + 361_000);
    expect(s.splits).toHaveLength(1);
    const km = s.splits[0]!;
    expect(km.distance_m).toBe(1000);
    // 1,000 m at 4 m/s is 250 s of running; the crossing is 310 s after the start because of the stop.
    expect(km.moving_s).toBeGreaterThanOrEqual(248);
    expect(km.moving_s).toBeLessThanOrEqual(262);
    expect(km.elapsed_s).toBeGreaterThanOrEqual(308);
    expect(km.elapsed_s).toBeLessThanOrEqual(314);
    expect(km.split_s).toBe(km.moving_s);
    // The saved table still adds up to the activity's moving time.
    const totals = trackTotals(s);
    expect(splitsForSave(s).reduce((n, x) => n + x.split_s, 0)).toBe(totals.moving_s);
  });

  it("every metre counted has its time counted: distance over moving time never exceeds what the server accepts", () => {
    // Hard 9.5 m/s efforts of 20 s with 30 s standing between them: the worst case for speed = distance / moving time.
    let s = fresh();
    let t = T0;
    let m = 0;
    for (let rep = 0; rep < 5; rep++) {
      s = feed(s, straight(t, 20, 9.5, m));
      t += 21_000;
      m += 190;
      s = feed(s, standing(t, 30, m));
      t += 30_000;
    }
    const totals = trackTotals(finishTrack(s, t));
    expect(totals.distance_m).toBeGreaterThan(800);
    expect(totals.distance_m / totals.moving_s).toBeLessThanOrEqual(MAX_SPEED_MS.run * 1.1);
  });

  it("a recording with no movement at all still has a storable moving time of 1 s", () => {
    const s = finishTrack(feed(fresh(), standing(T0 + 1000, 60, 0)), T0 + 61_000);
    expect(trackTotals(s)).toMatchObject({ distance_m: 0, elapsed_s: 61, moving_s: 1 });
  });

  it("a draft saved before moving time was measured this way keeps its earlier figure and is measured from there on", () => {
    // What the previous version stored: no movingMs, moving time = every unpaused second.
    const old = feed(fresh(), straight(T0 + 10_000, 60, 3));
    delete (old as Partial<TrackState>).movingMs;
    delete (old as Partial<TrackState>).pointMovingMs;
    // Finished before the update and saved after it: unchanged (10 s waiting + 60 s + 1 s to Finish).
    expect(trackTotals(finishTrack(old, T0 + 71_000)).moving_s).toBe(71);
    // Continued after the update: the 70 s up to its last fix stay, and only fix-to-fix movement is added.
    let s = recoverTrack(JSON.parse(JSON.stringify(old)) as TrackState);
    s = feed(s, straight(T0 + 200_000, 30, 3, 500));
    expect(trackTotals(finishTrack(s, T0 + 231_000)).moving_s).toBe(100);
  });
});

describe("auto-pause", () => {
  /** Run 60 s, stand `stand` s at 180 m, with the track returned at the end of the stand. */
  const runThenStand = (autoPause: boolean, stand: number) => feed(feed(fresh("run", "km", autoPause), straight(T0, 60, 3)), standing(T0 + 61_000, stand, 180));

  it("is off unless asked for: standing still leaves the clock running", () => {
    const s = runThenStand(false, 60);
    expect(s.autoPause).toBe(false);
    expect(s.autoPaused).toBe(false);
    expect(s.periods).toEqual([{ start: T0, end: null }]);
    expect(unpausedSecondsAt(s, T0 + 120_000)).toBe(120);
  });

  it("when on, standing still for 5 s stops the clock, and moving again starts it", () => {
    let s = runThenStand(true, 60);
    expect(s.status).toBe("recording");
    expect(s.autoPaused).toBe(true);
    // The clock stopped once the smoothed speed had been under walking pace for AUTO_PAUSE_AFTER_MS.
    const stoppedAt = s.periods[0]!.end!;
    expect(stoppedAt - (T0 + 60_000)).toBeGreaterThanOrEqual(AUTO_PAUSE_AFTER_MS);
    expect(stoppedAt - (T0 + 60_000)).toBeLessThanOrEqual(AUTO_PAUSE_AFTER_MS + 9_000);
    expect(unpausedSecondsAt(s, T0 + 120_000)).toBe(Math.round((stoppedAt - T0) / 1000));
    // The GPS stays on while auto-paused: the fixes still arrive and keep the signal alive.
    expect(s.signalLost).toBe(false);
    // Setting off again: recording resumes by itself on the same line, with no gap.
    s = feed(s, straight(T0 + 121_000, 30, 3, 180));
    expect(s.autoPaused).toBe(false);
    expect(s.periods).toHaveLength(2);
    expect(s.periods[1]!.end).toBeNull();
    expect(s.lines).toHaveLength(1);
    expect(s.gaps).toBe(0);
    const t = trackTotals(finishTrack(s, T0 + 151_000));
    expect(t.elapsed_s).toBe(151);
    expect(t.distance_m).toBeGreaterThan(262);
    expect(t.distance_m).toBeLessThan(276);
    // Moving time is the same with auto-pause on or off: about 90 s of running.
    expect(t.moving_s).toBeGreaterThanOrEqual(88);
    expect(t.moving_s).toBeLessThanOrEqual(100);
  });

  it("a short hesitation (under 5 s) does not auto-pause", () => {
    const s = runThenStand(true, 3);
    expect(s.autoPaused).toBe(false);
    expect(s.periods).toHaveLength(1);
  });

  it("the member's own Pause takes over from an auto-pause, and Resume starts one clock, not two", () => {
    let s = runThenStand(true, 30);
    expect(s.autoPaused).toBe(true);
    const closedAt = s.periods[0]!.end;
    s = pauseTrack(s, T0 + 95_000);
    expect(s.status).toBe("paused");
    expect(s.autoPaused).toBe(false);
    expect(s.periods).toEqual([{ start: T0, end: closedAt }]);
    s = resumeTrack(s, T0 + 200_000);
    expect(s.periods).toHaveLength(2);
    expect(s.periods.filter((p) => p.end == null)).toHaveLength(1);
  });

  it("losing the signal ends an auto-pause: without fixes, standing still can't be told from a tunnel", () => {
    let s = runThenStand(true, 30);
    expect(s.autoPaused).toBe(true);
    for (let t = T0 + 91_000; t <= T0 + 120_000; t += 1000) s = tick(s, t);
    expect(s.signalLost).toBe(true);
    expect(s.autoPaused).toBe(false);
    expect(s.periods.at(-1)!.end).toBeNull();
  });

  it("can be switched on and off during a recording; switching it off while auto-paused starts the clock again", () => {
    let s = runThenStand(false, 30);
    expect(s.autoPaused).toBe(false);
    s = setAutoPause(s, true, T0 + 91_000);
    expect(s.autoPause).toBe(true);
    s = feed(s, standing(T0 + 91_000, 10, 180));
    expect(s.autoPaused).toBe(true);
    s = setAutoPause(s, false, T0 + 102_000);
    expect(s.autoPause).toBe(false);
    expect(s.autoPaused).toBe(false);
    expect(s.periods.at(-1)).toEqual({ start: T0 + 102_000, end: null });
    // Unchanged when asked for what it already is, and on a finished recording.
    expect(setAutoPause(s, false, T0 + 103_000)).toBe(s);
    const done = finishTrack(s, T0 + 110_000);
    expect(setAutoPause(done, true, T0 + 111_000)).toBe(done);
  });

  it("an auto-pause does not outlive the app being closed: a continued recording is running, not auto-paused", () => {
    const saved = JSON.parse(JSON.stringify(runThenStand(true, 30))) as TrackState;
    expect(saved.autoPaused).toBe(true);
    const closedAt = saved.periods[0]!.end!;
    const s = recoverTrack(saved);
    expect(s.autoPaused).toBe(false);
    // The clock runs on from where the auto-pause stopped it, with one open period and no overlap.
    expect(s.periods).toEqual([{ start: T0, end: closedAt }, { start: closedAt, end: null }]);
    expect(s.autoPause).toBe(true);
    expect(s.signalLost).toBe(true);
    expect(s.breakReason).toBe("recovery");
  });

  it("finishing while auto-paused leaves every period closed and the flag cleared", () => {
    const s = finishTrack(runThenStand(true, 30), T0 + 100_000);
    expect(s.autoPaused).toBe(false);
    expect(s.periods.every((p) => p.end != null)).toBe(true);
    expect(trackTotals(s).elapsed_s).toBe(100);
  });
});

describe("signal states", () => {
  const base = { status: "recording" as const, signalLost: false, lastAccuracy: 6, breakReason: null };

  it("names each state in words", () => {
    expect(gpsSignal({ ...base, status: "acquiring", lastAccuracy: null })).toEqual({ state: "acquiring", label: "No GPS fix yet" });
    expect(gpsSignal(base)).toEqual({ state: "good", label: "GPS good ±6 m" });
    expect(gpsSignal({ ...base, lastAccuracy: 20 }).state).toBe("good");
    expect(gpsSignal({ ...base, lastAccuracy: 21 })).toEqual({ state: "weak", label: "GPS weak ±21 m" });
    expect(gpsSignal({ ...base, status: "acquiring", lastAccuracy: 2500 })).toEqual({ state: "weak", label: "GPS weak ±2500 m" });
    expect(gpsSignal({ ...base, signalLost: true, breakReason: "signal" })).toEqual({ state: "lost", label: "GPS lost" });
    expect(gpsSignal({ ...base, status: "paused", signalLost: true, breakReason: "pause" })).toEqual({ state: "paused", label: "GPS paused" });
  });

  it("permission denied and no location support win over everything else", () => {
    expect(gpsSignal(base, "denied")).toEqual({ state: "denied", label: "Location is off" });
    expect(gpsSignal({ ...base, status: "acquiring", lastAccuracy: null }, "denied").state).toBe("denied");
    expect(gpsSignal(base, "unsupported")).toEqual({ state: "unavailable", label: "No location on this device" });
    // A passing error (no position for a moment, a slow first fix) does not change the state: the track decides.
    expect(gpsSignal(base, "unavailable").state).toBe("good");
    expect(gpsSignal({ ...base, status: "acquiring", lastAccuracy: null }, "timeout").state).toBe("acquiring");
  });

  it("just after Resume or reopening the app the signal is being found again, not lost", () => {
    expect(gpsSignal({ ...base, signalLost: true, breakReason: "pause" })).toEqual({ state: "acquiring", label: "Finding GPS again" });
    expect(gpsSignal({ ...base, signalLost: true, breakReason: "recovery" }).state).toBe("acquiring");
    // A draft from before break reasons were recorded has none: a broken line there is reported as lost, as before.
    expect(gpsSignal({ ...base, signalLost: true, breakReason: undefined }).state).toBe("lost");
  });

  it("follows a real recording through its states", () => {
    let s = fresh();
    expect(gpsSignal(s).state).toBe("acquiring");
    s = addFix(s, at(0, T0 + 1000, 60)).state;
    expect(gpsSignal(s).state).toBe("weak");
    s = feed(s, straight(T0 + 2000, 20, 3));
    expect(gpsSignal(s).state).toBe("good");
    for (let t = T0 + 23_000; t <= T0 + 40_000; t += 1000) s = tick(s, t);
    expect(gpsSignal(s).state).toBe("lost");
    s = addFix(s, at(120, T0 + 41_000)).state;
    expect(gpsSignal(s).state).toBe("good");
    s = resumeTrack(pauseTrack(s, T0 + 42_000), T0 + 60_000);
    expect(gpsSignal(s)).toEqual({ state: "acquiring", label: "Finding GPS again" });
  });
});
