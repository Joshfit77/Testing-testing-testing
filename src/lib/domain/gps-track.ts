/**
 * Live GPS run/walk tracking (pure, unit-tested; the screen and location sources live in src/components/run).
 *
 * Rules (docs/RUN_TRACKING_PLAN.md, measured in docs/GPS_ACCURACY.md):
 *   - Distance only ever comes from accepted fixes, between consecutive points of the same unbroken line. Nothing
 *     is counted before the first good fix, across a pause, or across a stretch with no usable signal.
 *   - Fixes are rejected when they're inaccurate (> 25 m), stale or out of order, or an outlier: too far from where
 *     the smoothed track says you are for the fix's own accuracy, or an impossible speed for a run or a walk.
 *   - Positions are smoothed with a constant-velocity Kalman filter weighted by each fix's reported accuracy, and
 *     distance is measured along the smoothed track. Raw fix-to-fix sums zig-zag with the noise and read long.
 *   - Standing still adds nothing: while the smoothed speed is below a walking pace the position is followed but
 *     no distance is counted (GPS drift at a traffic light is not movement).
 *   - Several consecutive outliers that agree with each other mean the track, not the fixes, was wrong (for example
 *     a poor first fix): the filter restarts there as a new line, and nothing is counted for the jump.
 *   - After 15 s without an accepted fix the signal counts as lost: the clock keeps running (you're still out there)
 *     but the route breaks, and a new line starts when good fixes return.
 *   - Elapsed time is start to finish. Moving time is measured the way distance is: it is the time between
 *     consecutive usable fixes of one unbroken line while you were moving at a walking pace or faster. Waiting for the
 *     first fix, standing still, a pause and a stretch without a signal add no moving time (and no distance), so the
 *     average pace is the distance counted over the time it was counted in.
 *   - Auto-pause is optional and off unless the member switches it on: after a few seconds standing still the clock
 *     that drives a guided session stops too, and it starts again with the first movement. The GPS stays on.
 *   - Splits are interpolated where the distance crosses each mile or kilometre.
 *   - Elevation comes only from the device's own altitude readings, and only from readings the device itself rates as
 *     accurate enough. A rise or fall counts once it exceeds that stated accuracy; nothing is counted across a pause
 *     or a gap; and no figure is given at all unless most of the run had usable readings (elevationSummary).
 */
import { metersPer, type ActivityKind, type DistanceUnit } from "./activities";

export interface GpsFix {
  lat: number;
  lng: number;
  /** Horizontal accuracy in metres (68% radius). */
  accuracy: number;
  /** Milliseconds since the epoch. */
  t: number;
  /** Altitude as the device reports it (m), when it reports one. */
  alt?: number | null;
  /** The device's own vertical accuracy for that altitude (m), when it reports one. */
  altAcc?: number | null;
}

export interface TrackPoint {
  lat: number;
  lng: number;
  t: number;
  /** Cumulative distance at this point (m). */
  d: number;
}

export interface TrackSplit {
  index: number;
  unit: DistanceUnit;
  distance_m: number;
  /** Moving seconds at the split (cumulative). */
  moving_s: number;
  /** Seconds since the start at the split (cumulative). */
  elapsed_s: number;
  /** This split's own moving time. */
  split_s: number;
}

export type RejectReason = "inaccurate" | "out_of_order" | "jump" | "jitter" | "waiting_for_fix" | "paused" | "stale";

/**
 * Kalman filter state, per axis (east, north) in metres from the line's first fix: position and velocity, with a 2×2
 * covariance [pp, pv, vv]. `ref` is the last point distance was counted from. `outliers` holds the recent rejected
 * fixes that may turn out to be right.
 */
export interface FilterState {
  lat0: number;
  lng0: number;
  t: number;
  e: [number, number];
  n: [number, number];
  Pe: [number, number, number];
  Pn: [number, number, number];
  ref: [number, number];
  outliers: GpsFix[];
}

/** What the diagnostics panel shows. Never includes positions. */
export interface TrackStats {
  accepted: number;
  /** Fix intervals: count and sum (s) of the gaps between consecutive fixes received, and the longest. */
  intervals: number;
  intervalSum: number;
  intervalMax: number;
  /** Best and worst accuracy seen (m). */
  bestAccuracy: number | null;
  worstAccuracy: number | null;
  /** Times the filter restarted after consistent outliers. */
  restarts: number;
  /** Straight-line distance across signal gaps that was NOT counted (m): shown so the member knows what's missing. */
  uncountedGapM: number;
  /** Smoothed speed (m/s) after the last accepted fix. */
  speed: number | null;
  lastReceivedAt: number | null;
}

/**
 * A running elevation estimate from the device's altitude readings. The smoothed altitude is followed as a series of
 * rises and falls: `base` is where the current one started and `ext` the furthest it has reached. A turn is accepted
 * (and the finished rise or fall added to the totals) only once the altitude has come back from `ext` by more than
 * the device's own stated accuracy, so wobble smaller than that is never counted. Everything restarts with each new
 * line, so nothing is counted across a pause or a gap.
 */
export interface ElevationState {
  /** Fixes that counted as movement (or started a line), and how many of them had an altitude accurate enough to use. */
  seen: number;
  used: number;
  /** Sum of the vertical accuracies of the readings used (m), for their mean. */
  accSum: number;
  smooth: number | null;
  /** Time of the last reading used (ms). */
  t: number | null;
  /** 1 rising, -1 falling, 0 not yet known (then `base` is the lowest and `ext` the highest altitude seen on this line). */
  dir: -1 | 0 | 1;
  base: number | null;
  ext: number | null;
  /** Finished rises and falls (m). The one in progress is added by elevationSummary. */
  gainM: number;
  lossM: number;
}

export interface TrackState {
  /** 2 adds the smoothing filter and stats; drafts saved by version 1 still resume. */
  version: 1 | 2;
  id: string;
  kind: ActivityKind;
  unit: DistanceUnit;
  status: "acquiring" | "recording" | "paused" | "finished";
  startedAt: number;
  finishedAt: number | null;
  /** Moving periods: each start/resume opens one, each pause or finish closes it. */
  periods: { start: number; end: number | null }[];
  /** Unbroken route lines (broken by pauses and signal loss). */
  lines: TrackPoint[][];
  distanceM: number;
  lastFixAt: number | null;
  /** True while the line is broken by a signal gap (the next good fix starts a new line). */
  signalLost: boolean;
  /** Why the line is broken: a signal gap, a pause, or the app having been closed. */
  breakReason?: "signal" | "pause" | "recovery" | null;
  /** How many stretches of lost signal there were. */
  gaps: number;
  rejected: Record<RejectReason, number>;
  splits: TrackSplit[];
  lastAccuracy: number | null;
  /** Smoothing filter for the current line (version 2; absent in drafts saved by version 1). */
  filter?: FilterState | null;
  stats?: TrackStats;
  /**
   * Moving time so far (ms): see the rules above. Absent in drafts saved before it was measured this way; those keep
   * the earlier meaning (every unpaused second) up to the point they are continued from.
   */
  movingMs?: number;
  /** movingMs when the last route point was added (split times are interpolated between route points). */
  pointMovingMs?: number;
  /** The member switched auto-pause on for this recording. */
  autoPause?: boolean;
  /** Auto-paused right now (standing still with auto-pause on). */
  autoPaused?: boolean;
  /** When the current stretch of standing still began (ms), or null while moving. */
  stillSince?: number | null;
  /** Elevation from the device's altitude readings (absent in drafts saved before it was captured). */
  elevation?: ElevationState;
}

export const MAX_ACCURACY_M = 25;
export const FIRST_FIX_ACCURACY_M = 20;
export const SIGNAL_LOST_MS = 15_000;
/** Implied speed above which a fix is a jump, not movement (10 m/s ≈ 2:41/km for runs; 4 m/s for walks). */
export const MAX_SPEED_MS: Record<ActivityKind, number> = { run: 10, walk: 4 };
/**
 * Distance is measured along the smoothed track in chords of at least this many metres: the leftover wobble of the
 * smoothed position would otherwise add length every second (the inflation shrinks with the square of the chord).
 */
const MIN_CHORD_M = 6;
/** Smoothed speed below which you're standing still: no distance is counted (m/s; a slow walk is ~0.8). */
export const STILL_SPEED_MS = 0.55;
/** Process noise (m²/s³): how quickly a runner or walker can change speed and direction. */
const PROCESS_Q: Record<ActivityKind, number> = { run: 1.5, walk: 0.15 };
/** Outlier gate on the normalised innovation (2 degrees of freedom, ≈ 99.97%). */
const OUTLIER_GATE = 16;
/** Consecutive agreeing outliers after which the filter restarts on them. */
const RESTART_AFTER = 3;
/** A fix this much older than the last accepted one means the clock jumped back, not a late delivery. */
const CLOCK_BACK_MS = 60_000;
/** A fix older than the start of the recording (a cached position) is ignored. */
const STALE_MS = 2_000;
/** With auto-pause on, standing still this long stops the clock (ms). */
export const AUTO_PAUSE_AFTER_MS = 5_000;
/** An altitude reading is used only when the device rates it this accurate or better (m). */
export const MAX_ALTITUDE_ACCURACY_M = 10;
/** A rise or fall counts once it exceeds the device's own vertical accuracy, and never less than this (m). */
export const MIN_CLIMB_M = 3;
/** Altitude smoothing time constant (s): a single noisy reading moves the estimate by about a tenth. */
const ALTITUDE_SMOOTH_S = 10;
/** Elevation is reported only when at least this many readings, and this share of the moving fixes, were usable. */
export const ELEVATION_MIN_SAMPLES = 30;
export const ELEVATION_MIN_COVERAGE = 0.8;

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const emptyStats = (): TrackStats => ({
  accepted: 0,
  intervals: 0,
  intervalSum: 0,
  intervalMax: 0,
  bestAccuracy: null,
  worstAccuracy: null,
  restarts: 0,
  uncountedGapM: 0,
  speed: null,
  lastReceivedAt: null,
});

const emptyElevation = (): ElevationState => ({ seen: 0, used: 0, accSum: 0, smooth: null, t: null, dir: 0, base: null, ext: null, gainM: 0, lossM: 0 });

export function startTrack(opts: { id: string; kind: ActivityKind; unit: DistanceUnit; now: number; autoPause?: boolean }): TrackState {
  return {
    version: 2,
    id: opts.id,
    kind: opts.kind,
    unit: opts.unit,
    status: "acquiring",
    startedAt: opts.now,
    finishedAt: null,
    periods: [{ start: opts.now, end: null }],
    lines: [],
    distanceM: 0,
    lastFixAt: null,
    signalLost: false,
    gaps: 0,
    rejected: { inaccurate: 0, out_of_order: 0, jump: 0, jitter: 0, waiting_for_fix: 0, paused: 0, stale: 0 },
    splits: [],
    lastAccuracy: null,
    filter: null,
    stats: emptyStats(),
    movingMs: 0,
    pointMovingMs: 0,
    autoPause: Boolean(opts.autoPause),
    autoPaused: false,
    stillSince: null,
    elevation: emptyElevation(),
  };
}

function unpausedMsAt(s: Pick<TrackState, "periods">, t: number): number {
  let ms = 0;
  for (const p of s.periods) {
    const end = Math.min(p.end ?? t, t);
    if (end > p.start) ms += end - p.start;
  }
  return Math.max(0, ms);
}

/**
 * Seconds the clock was running up to `t`: start to `t` without the pauses (the member's own, and auto-pauses). This
 * is the clock a guided session follows. It is not moving time: it also runs while waiting for a fix or standing still.
 */
export function unpausedSecondsAt(s: Pick<TrackState, "periods">, t: number): number {
  return Math.round(unpausedMsAt(s, t) / 1000);
}

/**
 * Moving time in ms as far as the fixes received so far show it. A draft saved before moving time was measured from
 * the fixes has none: it keeps the earlier meaning (every unpaused second) up to its last fix, and is measured from
 * the fixes from there on.
 */
function movingMsOf(s: TrackState): number {
  return s.movingMs ?? unpausedMsAt(s, s.lastFixAt ?? s.startedAt);
}

/**
 * Moving seconds so far: time between usable fixes while moving. Waiting for the first fix, standing still, pauses and
 * stretches without a signal are not in it. `end` only matters for a draft saved before this was measured that way.
 */
export function movingSeconds(s: TrackState, end: number = s.finishedAt ?? s.lastFixAt ?? s.startedAt): number {
  return Math.max(0, Math.round((s.movingMs ?? unpausedMsAt(s, end)) / 1000));
}

const lastPoint = (s: TrackState): TrackPoint | null => s.lines.at(-1)?.at(-1) ?? null;

function reject(s: TrackState, reason: RejectReason): { state: TrackState; accepted: false; reason: RejectReason } {
  return { state: { ...s, rejected: { ...s.rejected, [reason]: (s.rejected[reason] ?? 0) + 1 } }, accepted: false, reason };
}

// ---------------------------------------------------------------------------------------------- Smoothing filter

const M_PER_DEG = (Math.PI / 180) * R;
const toLocal = (f: FilterState, p: { lat: number; lng: number }): [number, number] => [(p.lng - f.lng0) * M_PER_DEG * Math.cos(rad(f.lat0)), (p.lat - f.lat0) * M_PER_DEG];
const toLatLng = (f: FilterState, e: number, n: number) => ({ lat: f.lat0 + n / M_PER_DEG, lng: f.lng0 + e / (M_PER_DEG * Math.cos(rad(f.lat0))) });
/** Per-axis measurement variance from the reported accuracy (a ~68% radius), at least (2 m)². */
const measVar = (accuracy: number) => Math.max(4, (accuracy / 1.5) ** 2);

function initFilter(fix: GpsFix): FilterState {
  const r = measVar(fix.accuracy);
  return { lat0: fix.lat, lng0: fix.lng, t: fix.t, e: [0, 0], n: [0, 0], Pe: [r, 0, 25], Pn: [r, 0, 25], ref: [0, 0], outliers: [] };
}

type Axis = { x: [number, number]; P: [number, number, number] };

function predict(a: Axis, dt: number, q: number): Axis {
  const [p, v] = a.x;
  const [pp, pv, vv] = a.P;
  return {
    x: [p + v * dt, v],
    P: [pp + 2 * dt * pv + dt * dt * vv + (q * dt ** 3) / 3, pv + dt * vv + (q * dt * dt) / 2, vv + q * dt],
  };
}

function update(a: Axis, z: number, r: number): Axis {
  const [p, v] = a.x;
  const [pp, pv, vv] = a.P;
  const S = pp + r;
  const k0 = pp / S;
  const k1 = pv / S;
  const y = z - p;
  return { x: [p + k0 * y, v + k1 * y], P: [(1 - k0) * pp, (1 - k0) * pv, vv - k1 * pv] };
}

/** Do the recent outliers agree with each other (a plausible path between them)? Then they're probably right. */
function outliersAgree(kind: ActivityKind, list: GpsFix[]): boolean {
  if (list.length < RESTART_AFTER) return false;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!;
    const b = list[i]!;
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0 || haversine(a, b) / dt > MAX_SPEED_MS[kind]) return false;
  }
  return true;
}

function withStats(s: TrackState, fix: GpsFix): TrackState {
  const st = { ...(s.stats ?? emptyStats()) };
  if (st.lastReceivedAt != null && fix.t > st.lastReceivedAt) {
    const dt = (fix.t - st.lastReceivedAt) / 1000;
    st.intervals += 1;
    st.intervalSum += dt;
    st.intervalMax = Math.max(st.intervalMax, dt);
  }
  if (Number.isFinite(fix.accuracy) && fix.accuracy >= 0) {
    st.bestAccuracy = st.bestAccuracy == null ? fix.accuracy : Math.min(st.bestAccuracy, fix.accuracy);
    st.worstAccuracy = st.worstAccuracy == null ? fix.accuracy : Math.max(st.worstAccuracy, fix.accuracy);
  }
  st.lastReceivedAt = Math.max(st.lastReceivedAt ?? 0, fix.t);
  return { ...s, stats: st, lastAccuracy: Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : s.lastAccuracy };
}

// ---------------------------------------------------------------------------------------------- Elevation

/** Does this fix carry an altitude the device itself rates as accurate enough to use? */
function usableAltitude(fix: GpsFix): fix is GpsFix & { alt: number; altAcc: number } {
  return typeof fix.alt === "number" && Number.isFinite(fix.alt) && typeof fix.altAcc === "number" && fix.altAcc > 0 && fix.altAcc <= MAX_ALTITUDE_ACCURACY_M;
}

/** The rise or fall still in progress (m): already larger than the threshold, or it would not have a direction yet. */
function pendingClimb(e: ElevationState): { gain: number; loss: number } {
  if (e.base == null || e.ext == null) return { gain: 0, loss: 0 };
  return { gain: e.dir === 1 ? Math.max(0, e.ext - e.base) : 0, loss: e.dir === -1 ? Math.max(0, e.base - e.ext) : 0 };
}

/**
 * Take one moving fix into the elevation estimate. `newLine` closes the rise or fall in progress and restarts the
 * smoothing (first fix, after a pause, a gap or a filter restart), so a lift, a car ride or a tunnel between two lines
 * is never counted as a climb.
 */
function withAltitude(prev: ElevationState | undefined, fix: GpsFix, newLine: boolean): ElevationState {
  const e: ElevationState = { ...(prev ?? emptyElevation()) };
  if (newLine) {
    const pending = pendingClimb(e);
    e.gainM += pending.gain;
    e.lossM += pending.loss;
    e.smooth = null;
    e.t = null;
    e.dir = 0;
    e.base = null;
    e.ext = null;
  }
  e.seen += 1;
  if (!usableAltitude(fix)) return e;
  e.used += 1;
  e.accSum += fix.altAcc;
  if (e.smooth == null || e.t == null || e.base == null || e.ext == null) {
    e.smooth = fix.alt;
    e.t = fix.t;
    e.dir = 0;
    e.base = fix.alt;
    e.ext = fix.alt;
    return e;
  }
  const dt = Math.max(0, (fix.t - e.t) / 1000);
  e.smooth += (1 - Math.exp(-dt / ALTITUDE_SMOOTH_S)) * (fix.alt - e.smooth);
  e.t = fix.t;
  // A rise or fall is real once it is larger than the accuracy the device itself claims for these readings.
  const threshold = Math.min(MAX_ALTITUDE_ACCURACY_M, Math.max(MIN_CLIMB_M, e.accSum / e.used));
  const a = e.smooth;
  if (e.dir === 0) {
    // No direction yet: base is the lowest and ext the highest altitude so far on this line.
    e.base = Math.min(e.base, a);
    e.ext = Math.max(e.ext, a);
    if (a - e.base >= threshold) {
      e.dir = 1;
      e.ext = a;
    } else if (e.ext - a >= threshold) {
      e.dir = -1;
      e.base = e.ext;
      e.ext = a;
    }
  } else if (e.dir === 1) {
    if (a > e.ext) e.ext = a;
    else if (e.ext - a >= threshold) {
      // Come back down by more than the threshold: the rise ended at its highest point.
      e.gainM += e.ext - e.base;
      e.base = e.ext;
      e.ext = a;
      e.dir = -1;
    }
  } else {
    if (a < e.ext) e.ext = a;
    else if (a - e.ext >= threshold) {
      e.lossM += e.base - e.ext;
      e.base = e.ext;
      e.ext = a;
      e.dir = 1;
    }
  }
  return e;
}

export interface ElevationSummary {
  /** Total climb and descent (m): the sum of the rises, and of the falls, larger than the device's own vertical accuracy. */
  gainM: number;
  lossM: number;
  /** How many altitude readings were used, and what share of the moving fixes that was (0–1). */
  samples: number;
  coverage: number;
  /** Mean vertical accuracy the device reported for the readings used (m). */
  accuracyM: number;
}

/**
 * The elevation gain and loss of a recording, or null when it can't be given reliably: too few readings, or too many
 * of the moving fixes without an altitude the device rated as accurate. A null is shown as nothing, never as zero.
 */
export function elevationSummary(s: Pick<TrackState, "elevation">): ElevationSummary | null {
  const e = s.elevation;
  if (!e || e.used < ELEVATION_MIN_SAMPLES || e.seen <= 0 || e.used / e.seen < ELEVATION_MIN_COVERAGE) return null;
  const pending = pendingClimb(e);
  return {
    gainM: Math.round(e.gainM + pending.gain),
    lossM: Math.round(e.lossM + pending.loss),
    samples: e.used,
    coverage: Math.round((e.used / e.seen) * 100) / 100,
    accuracyM: Math.round((e.accSum / e.used) * 10) / 10,
  };
}

// ---------------------------------------------------------------------------------------------- Auto-pause

const closePeriod = (periods: TrackState["periods"], t: number) => periods.map((p, i) => (i === periods.length - 1 && p.end == null ? { ...p, end: Math.max(p.start, t) } : p));

/** Auto-pause: the clock stops (the period closes) but the status stays "recording" and the GPS stays on. */
function autoPauseAt(s: TrackState, t: number): TrackState {
  if (s.autoPaused) return s;
  return { ...s, autoPaused: true, periods: closePeriod(s.periods, t) };
}

/** Moving again (or the signal was lost, so standing still can no longer be told): the clock runs again. */
function autoResumeAt(s: TrackState, t: number): TrackState {
  if (!s.autoPaused) return s;
  const lastEnd = s.periods.at(-1)?.end ?? t;
  return { ...s, autoPaused: false, stillSince: null, periods: [...s.periods, { start: Math.max(lastEnd, t), end: null }] };
}

/** Switch auto-pause on or off for a recording in progress. Switching it off while auto-paused starts the clock again. */
export function setAutoPause(s: TrackState, on: boolean, now: number): TrackState {
  if (s.status === "finished" || Boolean(s.autoPause) === on) return s;
  const next = { ...s, autoPause: on, stillSince: null };
  return on || s.status === "paused" ? next : autoResumeAt(next, now);
}

/** Start a new line at this fix (first good fix, after a pause, a signal gap or a filter restart). Counts nothing. */
function startLine(s: TrackState, fix: GpsFix, restart = false): { state: TrackState; accepted: true } {
  const st = s.stats ?? emptyStats();
  // What a gap would have added in a straight line: reported (never counted).
  const prev = lastPoint(s);
  const uncounted = s.signalLost && s.breakReason === "signal" && prev && !restart ? haversine(prev, fix) : 0;
  const point = { lat: fix.lat, lng: fix.lng, t: fix.t, d: s.distanceM };
  const movingMs = movingMsOf(s);
  const state: TrackState = {
    ...s,
    status: "recording",
    signalLost: false,
    breakReason: null,
    lastFixAt: fix.t,
    lines: [...s.lines, [point]],
    filter: initFilter(fix),
    stats: { ...st, accepted: st.accepted + 1, restarts: st.restarts + (restart ? 1 : 0), uncountedGapM: st.uncountedGapM + uncounted, speed: null },
    // No moving time across the break: the time since the last fix of the previous line is not counted.
    movingMs,
    pointMovingMs: movingMs,
    stillSince: null,
    elevation: withAltitude(s.elevation, fix, true),
  };
  // A new line means fixes are arriving from somewhere else: whether the member is standing still is decided afresh.
  return { state: autoResumeAt(state, fix.t), accepted: true };
}

/** Add one location fix. Returns the new state and whether the fix was used. */
export function addFix(s: TrackState, fix: GpsFix): { state: TrackState; accepted: boolean; reason?: RejectReason } {
  if (s.status === "finished") return { state: s, accepted: false };
  if (s.status === "paused") return reject(s, "paused");
  const withAcc = withStats(s, fix);
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng) || !(fix.accuracy >= 0) || fix.accuracy > MAX_ACCURACY_M) return reject(withAcc, "inaccurate");
  if (fix.t < s.startedAt - STALE_MS) return reject(withAcc, "stale");
  if (s.status === "acquiring" && fix.accuracy > FIRST_FIX_ACCURACY_M) return reject(withAcc, "waiting_for_fix");
  if (s.lastFixAt != null && fix.t <= s.lastFixAt) {
    // Far older than the last fix is not a late delivery (those are seconds late) but a clock that went back, or a
    // last fix with a bad timestamp from the future. Ignoring it froze the recording until the clock caught up
    // (an hour of running uncounted, and the signal still shown as fine): start a new line here instead, counting
    // nothing across the jump.
    if (s.status === "recording" && s.lines.length > 0 && s.lastFixAt - fix.t > CLOCK_BACK_MS) {
      return startLine({ ...withAcc, signalLost: true, breakReason: "signal", gaps: s.gaps + 1 }, fix);
    }
    return reject(withAcc, "out_of_order");
  }

  // A stretch longer than the signal-loss window without an accepted fix is a gap by the fixes' own timestamps,
  // whether or not the clock noticed. A frozen browser page runs no clock and queues no fixes, and a phone that dropped
  // the fixes recorded while locked delivers one fresh one: without this, the straight line across the whole stretch
  // was counted as distance. Fixes queued while locked arrive with their own (seconds-apart) times, so they still count.
  if (s.status === "recording" && !s.signalLost && s.lines.length > 0 && s.lastFixAt != null && fix.t - s.lastFixAt > SIGNAL_LOST_MS) {
    return startLine({ ...withAcc, signalLost: true, breakReason: "signal", gaps: s.gaps + 1 }, fix);
  }

  // First good fix, or the first after a pause or a signal gap: start a new line, count nothing yet.
  const prev = lastPoint(s);
  const f = s.filter;
  if (s.status === "acquiring" || s.signalLost || !prev || s.lines.length === 0 || !f) return startLine(withAcc, fix);

  const dt = Math.max(0.05, (fix.t - f.t) / 1000);
  const q = PROCESS_Q[s.kind];
  const [ze, zn] = toLocal(f, fix);
  const r = measVar(fix.accuracy);
  const pe = predict({ x: f.e, P: f.Pe }, dt, q);
  const pn = predict({ x: f.n, P: f.Pn }, dt, q);

  // Outlier: too far from the predicted position for both uncertainties, or an impossible speed from the last point.
  const nis = (ze - pe.x[0]) ** 2 / (pe.P[0] + r) + (zn - pn.x[0]) ** 2 / (pn.P[0] + r);
  const [le, ln] = [f.e[0], f.n[0]];
  const minMove = Math.max(0, Math.hypot(ze - le, zn - ln) - fix.accuracy);
  if (nis > OUTLIER_GATE || minMove / dt > MAX_SPEED_MS[s.kind]) {
    const outliers = [...f.outliers, fix].slice(-RESTART_AFTER);
    if (outliersAgree(s.kind, outliers)) return startLine({ ...withAcc, rejected: { ...withAcc.rejected, jump: withAcc.rejected.jump + 1 } }, fix, true);
    return reject({ ...withAcc, lastFixAt: s.lastFixAt, filter: { ...f, outliers } }, "jump");
  }

  const ue = update(pe, ze, r);
  const un = update(pn, zn, r);
  const speed = Math.hypot(ue.x[1], un.x[1]);
  if (speed > MAX_SPEED_MS[s.kind]) {
    // Each fix looked possible on its own, but together they're too fast for a run or a walk (a bike, a car).
    return reject({ ...withAcc, filter: { ...f, outliers: [...f.outliers, fix].slice(-RESTART_AFTER) } }, "jump");
  }
  const st = withAcc.stats!;
  let filter: FilterState = { ...f, t: fix.t, e: ue.x, n: un.x, Pe: ue.P, Pn: un.P, outliers: [] };
  const step = Math.hypot(ue.x[0] - f.ref[0], un.x[0] - f.ref[1]);
  const movingBefore = movingMsOf(s);
  if (speed < STILL_SPEED_MS) {
    // Standing still or GPS drift: the fix keeps the signal alive and the filter follows it, but nothing is counted:
    // no distance and no moving time.
    filter = { ...filter, ref: [ue.x[0], un.x[0]] };
    const stillSince = s.stillSince ?? fix.t;
    const still: TrackState = {
      ...withAcc,
      lastFixAt: fix.t,
      filter,
      stats: { ...st, accepted: st.accepted + 1, speed },
      rejected: { ...withAcc.rejected, jitter: withAcc.rejected.jitter + 1 },
      movingMs: movingBefore,
      stillSince,
    };
    return { state: s.autoPause && fix.t - stillSince >= AUTO_PAUSE_AFTER_MS ? autoPauseAt(still, fix.t) : still, accepted: false, reason: "jitter" };
  }
  // Moving: the time since the last usable fix of this line is moving time (never more than the signal-loss window,
  // beyond which the stretch is a gap and a new line starts above).
  const movingMs = movingBefore + Math.max(0, Math.min(fix.t - f.t, SIGNAL_LOST_MS));
  const elevation = withAltitude(s.elevation, fix, false);
  if (step < MIN_CHORD_M) {
    // Moving, but not far enough yet to measure reliably: keep the filter, count it with the next chord.
    const moving: TrackState = { ...withAcc, lastFixAt: fix.t, filter, stats: { ...st, accepted: st.accepted + 1, speed }, movingMs, stillSince: null, elevation };
    return { state: autoResumeAt(moving, fix.t), accepted: true };
  }
  filter = { ...filter, ref: [ue.x[0], un.x[0]] };
  const distanceM = s.distanceM + step;
  const pos = toLatLng(f, ue.x[0], un.x[0]);
  const point = { lat: pos.lat, lng: pos.lng, t: fix.t, d: distanceM };
  const lines = [...s.lines.slice(0, -1), [...s.lines.at(-1)!, point]];
  const next: TrackState = { ...withAcc, lastFixAt: fix.t, distanceM, lines, filter, stats: { ...st, accepted: st.accepted + 1, speed }, movingMs, pointMovingMs: movingMs, stillSince: null, elevation };
  const splits = [...s.splits, ...newSplits(s, prev, point, s.pointMovingMs ?? movingBefore, movingMs)];
  return { state: autoResumeAt({ ...next, splits }, fix.t), accepted: true };
}

/**
 * Splits crossed between two consecutive route points, with the crossing time interpolated. `movingA` and `movingB`
 * are the moving time (ms) at each point, so a stop between the two points is not in the split's moving time.
 */
function newSplits(s: TrackState, a: TrackPoint, b: TrackPoint, movingA: number, movingB: number): TrackSplit[] {
  const size = metersPer(s.unit);
  const out: TrackSplit[] = [];
  let index = s.splits.length + 1;
  while (index * size <= b.d + 1e-6) {
    const target = index * size;
    if (target < a.d) {
      index++;
      continue;
    }
    const f = b.d === a.d ? 0 : (target - a.d) / (b.d - a.d);
    const t = a.t + f * (b.t - a.t);
    const prev = out.at(-1) ?? s.splits.at(-1);
    const prevMoving = prev?.moving_s ?? 0;
    // After the phone's clock went back (addFix starts a new line there), fixes carry earlier times than the splits
    // already recorded. Split times never go backwards: a negative split could not be saved at all, and the whole run
    // was refused. The times across such a jump are approximate (device test DV-16); the distance is not affected.
    const moving = Math.max(Math.round((movingA + f * (movingB - movingA)) / 1000), prevMoving);
    const elapsed = Math.max(Math.round((t - s.startedAt) / 1000), prev?.elapsed_s ?? 0, 0);
    out.push({ index, unit: s.unit, distance_m: Math.round(target), moving_s: moving, elapsed_s: elapsed, split_s: moving - prevMoving });
    index++;
  }
  return out;
}

/** Where the smoothed track puts you now (for the live map), or null before the first good fix / during a gap. */
export function currentPosition(s: TrackState): { lat: number; lng: number; accuracy: number } | null {
  const f = s.filter;
  if (!f || s.signalLost || s.status === "finished") return null;
  const p = toLatLng(f, f.e[0], f.n[0]);
  // One-sigma radius of the smoothed position, never shown tighter than 2 m.
  return { ...p, accuracy: Math.max(2, Math.sqrt((f.Pe[0] + f.Pn[0]) / 2) * 1.5) };
}

export type GpsHint = "precise_off" | "weak_signal" | "slow_updates" | "many_outliers";

/** What the "GPS details" panel shows. Counts and accuracies only: never a position. */
export interface GpsDiagnostics {
  lastFixAgeS: number | null;
  lastAccuracy: number | null;
  bestAccuracy: number | null;
  worstAccuracy: number | null;
  meanIntervalS: number | null;
  maxIntervalS: number | null;
  received: number;
  accepted: number;
  ignored: { inaccurate: number; waiting: number; outOfOrder: number; outliers: number; standingStill: number; whilePaused: number };
  gaps: number;
  uncountedGapM: number;
  restarts: number;
  speedMs: number | null;
  hints: GpsHint[];
}

export function gpsDiagnostics(s: TrackState, now: number): GpsDiagnostics {
  const st = s.stats ?? emptyStats();
  const r = s.rejected;
  const ignored = {
    inaccurate: r.inaccurate,
    waiting: r.waiting_for_fix,
    outOfOrder: r.out_of_order + (r.stale ?? 0),
    outliers: r.jump,
    standingStill: r.jitter,
    whilePaused: r.paused,
  };
  // Standing-still fixes are counted as accepted stats too (they keep the signal alive), so don't add them twice.
  const received = st.accepted + ignored.inaccurate + ignored.waiting + ignored.outOfOrder + ignored.outliers + ignored.whilePaused;
  const hints: GpsHint[] = [];
  // Approximate location only (iOS "Precise Location" off, Android "approximate"): accuracy in the hundreds of metres.
  if (st.accepted === 0 && st.bestAccuracy != null && st.bestAccuracy >= 200) hints.push("precise_off");
  else if ((s.lastAccuracy ?? 0) > FIRST_FIX_ACCURACY_M || (received >= 10 && ignored.inaccurate + ignored.waiting > received / 2)) hints.push("weak_signal");
  const meanInterval = st.intervals ? st.intervalSum / st.intervals : null;
  if (meanInterval != null && st.intervals >= 5 && meanInterval > 5) hints.push("slow_updates");
  if (received >= 20 && ignored.outliers > received / 10) hints.push("many_outliers");
  return {
    lastFixAgeS: st.lastReceivedAt != null ? Math.max(0, Math.round((now - st.lastReceivedAt) / 1000)) : null,
    lastAccuracy: s.lastAccuracy,
    bestAccuracy: st.bestAccuracy != null ? Math.round(st.bestAccuracy) : null,
    worstAccuracy: st.worstAccuracy != null ? Math.round(st.worstAccuracy) : null,
    meanIntervalS: meanInterval != null ? Math.round(meanInterval * 10) / 10 : null,
    maxIntervalS: st.intervals ? Math.round(st.intervalMax) : null,
    received,
    accepted: st.accepted,
    ignored,
    gaps: s.gaps,
    uncountedGapM: Math.round(st.uncountedGapM),
    restarts: st.restarts,
    speedMs: st.speed != null ? Math.round(st.speed * 10) / 10 : null,
    hints,
  };
}

export type GpsSignalState = "denied" | "unavailable" | "paused" | "acquiring" | "lost" | "weak" | "good";

export interface GpsSignal {
  state: GpsSignalState;
  /** Short words for the state, always shown next to its icon (never colour alone). */
  label: string;
}

/**
 * The one signal state the recorder shows, from the recording and the last location error:
 *   denied       location permission is off (nothing can be recorded until it is turned on)
 *   unavailable  this browser or device has no location at all
 *   paused       the member paused; the GPS is off on purpose
 *   acquiring    no usable fix yet (at the start, or just after a pause or reopening the app)
 *   lost         there was a signal and it has gone quiet for 15 s or more
 *   weak         fixes are arriving but less accurate than the 20 m a first fix needs
 *   good         fixes within 20 m
 */
export function gpsSignal(s: Pick<TrackState, "status" | "signalLost" | "lastAccuracy" | "breakReason">, error?: string | null): GpsSignal {
  if (error === "denied") return { state: "denied", label: "Location is off" };
  if (error === "unsupported") return { state: "unavailable", label: "No location on this device" };
  if (s.status === "paused") return { state: "paused", label: "GPS paused" };
  if (s.lastAccuracy == null) return { state: "acquiring", label: "No GPS fix yet" };
  if (s.signalLost && s.status === "recording") {
    // After a pause or reopening the app the line is broken on purpose: the next fix is awaited, not lost.
    return s.breakReason === "pause" || s.breakReason === "recovery" ? { state: "acquiring", label: "Finding GPS again" } : { state: "lost", label: "GPS lost" };
  }
  const good = s.lastAccuracy <= FIRST_FIX_ACCURACY_M;
  return { state: good ? "good" : "weak", label: `GPS ${good ? "good" : "weak"} ±${s.lastAccuracy} m` };
}

/** Readings ignored as imprecise or impossible (standing still and paused fixes are not counted here). */
export function ignoredReadings(s: TrackState): number {
  const r = s.rejected;
  return r.inaccurate + r.waiting_for_fix + r.out_of_order + (r.stale ?? 0) + r.jump;
}

/** Call every few seconds: marks the signal lost after 15 s without an accepted fix. */
export function tick(s: TrackState, now: number): TrackState {
  if (s.status !== "recording" || s.signalLost || s.lastFixAt == null) return s;
  // Without fixes, standing still can't be told from running through a tunnel: an auto-pause ends with the signal.
  if (now - s.lastFixAt > SIGNAL_LOST_MS) return autoResumeAt({ ...s, signalLost: true, breakReason: "signal", gaps: s.gaps + 1 }, now);
  return s;
}

/** A jump this long between two ticks of a 1-second clock means the page's JavaScript was paused (phone locked). */
export const SUSPENDED_JUMP_MS = 5_000;

/**
 * tick() for a 1-second clock that the phone can pause. In the iPhone app the location service keeps recording while
 * the screen is locked, but the page's JavaScript (this clock and the code that receives fixes) can be suspended; on
 * unlock the fixes recorded meanwhile arrive in a burst, and this clock may run before them. Right after such a pause
 * the signal is therefore not called lost for SIGNAL_LOST_MS, so the queued fixes are counted as the route they are.
 * If none arrive in that time, the gap is recorded exactly as tick() would (from the last fix before the pause).
 */
export function suspendAwareTicker(): (s: TrackState, now: number) => TrackState {
  let last: number | null = null;
  let resumedAt: number | null = null;
  return (s, now) => {
    if (last != null && now - last > SUSPENDED_JUMP_MS) resumedAt = now;
    last = now;
    if (resumedAt != null && now - resumedAt < SIGNAL_LOST_MS) return s;
    return tick(s, now);
  };
}

export function pauseTrack(s: TrackState, now: number): TrackState {
  if (s.status !== "recording" && s.status !== "acquiring") return s;
  const periods = s.periods.map((p, i) => (i === s.periods.length - 1 && p.end == null ? { ...p, end: now } : p));
  // A pause always breaks the route line. (An auto-pause had already stopped the clock: the member's pause takes over.)
  return { ...s, status: "paused", periods, signalLost: s.lines.length > 0, breakReason: s.lines.length > 0 ? "pause" : null, autoPaused: false, stillSince: null };
}

export function resumeTrack(s: TrackState, now: number): TrackState {
  if (s.status !== "paused") return s;
  return { ...s, status: s.lines.length ? "recording" : "acquiring", periods: [...s.periods, { start: now, end: null }], lastFixAt: now };
}

export function finishTrack(s: TrackState, now: number): TrackState {
  if (s.status === "finished") return s;
  const periods = s.periods.map((p, i) => (i === s.periods.length - 1 && p.end == null ? { ...p, end: now } : p));
  return { ...s, status: "finished", finishedAt: now, periods, autoPaused: false, stillSince: null };
}

/** Current pace from roughly the last 30 s of the current line (s per unit), or null with too little data. */
export function currentPace(s: TrackState, now: number): number | null {
  if (s.status !== "recording" || s.signalLost) return null;
  const line = s.lines.at(-1);
  if (!line || line.length < 2) return null;
  const last = line.at(-1)!;
  if (now - last.t > 10_000) return null;
  let first = last;
  for (let i = line.length - 1; i >= 0; i--) {
    first = line[i]!;
    if (last.t - first.t >= 30_000) break;
  }
  const meters = last.d - first.d;
  const seconds = (last.t - first.t) / 1000;
  if (seconds < 10 || meters < 20) return null;
  return seconds / (meters / metersPer(s.unit));
}

/** Perpendicular distance of p from segment a–b, in metres (local equirectangular approximation). */
function offset(p: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  const k = Math.cos(rad(a.lat));
  const x = (q: TrackPoint) => rad(q.lng) * k * R;
  const y = (q: TrackPoint) => rad(q.lat) * R;
  const [ax, ay, bx, by, px, py] = [x(a), y(a), x(b), y(b), x(p), y(p)];
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const u = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}

/** Douglas–Peucker simplification, keeping the route shape within `tolerance` metres. */
export function simplify(line: TrackPoint[], tolerance = 3): TrackPoint[] {
  if (line.length <= 2) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let max = 0;
    let idx = -1;
    for (let k = i + 1; k < j; k++) {
      const d = offset(line[k]!, line[i]!, line[j]!);
      if (d > max) {
        max = d;
        idx = k;
      }
    }
    if (idx >= 0 && max > tolerance) {
      keep[idx] = 1;
      stack.push([i, idx], [idx, j]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

export interface GpsRoute {
  type: "MultiLineString";
  /** [lng, lat] pairs, rounded to ~1 m (5 decimals). */
  coordinates: [number, number][][];
}

/** The route as stored: one line per unbroken stretch, simplified, at most `maxPoints` points in total. */
export function routeForSave(s: TrackState, maxPoints = 2000): GpsRoute | null {
  return routeForLines(s.lines, maxPoints);
}

/** routeForSave from the track's lines alone, so a screen can recompute it only when the lines change. */
export function routeForLines(allLines: TrackState["lines"], maxPoints = 2000): GpsRoute | null {
  const lines = allLines.filter((l) => l.length >= 2);
  if (!lines.length) return null;
  let tolerance = 2;
  let simplified = lines.map((l) => simplify(l, tolerance));
  while (simplified.reduce((n, l) => n + l.length, 0) > maxPoints && tolerance < 200) {
    tolerance *= 2;
    simplified = lines.map((l) => simplify(l, tolerance));
  }
  const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
  return { type: "MultiLineString", coordinates: simplified.map((l) => l.map((p) => [r5(p.lng), r5(p.lat)] as [number, number])) };
}

/**
 * Totals for the save: elapsed and moving seconds, and distance. Moving time is at least 1 s (a recording with no
 * movement at all still has to be storable) and never more than the elapsed time.
 */
export function trackTotals(s: TrackState): { distance_m: number; elapsed_s: number; moving_s: number } {
  const end = s.finishedAt ?? s.periods.at(-1)?.end ?? s.lastFixAt ?? s.startedAt;
  const elapsed = Math.max(1, Math.round((end - s.startedAt) / 1000));
  return { distance_m: Math.round(s.distanceM * 10) / 10, elapsed_s: elapsed, moving_s: Math.max(1, Math.min(elapsed, movingSeconds(s, end))) };
}

/** A last stretch shorter than this is the rounding at the end of a whole split, not a row of its own (m). */
const MIN_PARTIAL_SPLIT_M = 20;

/**
 * The split table as saved: the whole splits recorded live, then the last partial stretch (the 0.11 mi of a 3.11-mile
 * run) with its own distance and time, so the rows add up to the activity's moving time. The activity page labels a
 * short last row by its real length (run-splits.ts). A run shorter than one whole split has no table.
 */
export function splitsForSave(s: TrackState): TrackSplit[] {
  const last = s.splits.at(-1);
  if (!last) return s.splits;
  const totals = trackTotals(s);
  const restM = totals.distance_m - last.distance_m;
  const restS = totals.moving_s - last.moving_s;
  if (restM < MIN_PARTIAL_SPLIT_M || restS < 1) return s.splits;
  return [...s.splits, { index: last.index + 1, unit: last.unit, distance_m: Math.round(totals.distance_m), moving_s: totals.moving_s, elapsed_s: Math.max(totals.elapsed_s, last.elapsed_s), split_s: restS }];
}

/** How long an unfinished draft left on the device is offered back (matches GPS_RESUMABLE_MS in src/lib/opening.ts). */
export const RECOVERABLE_MS = 12 * 3600_000;

/** How long after it started a recording can still be saved (the server refuses anything older). */
export const SAVE_WINDOW_MS = 2 * 86_400_000;

function isDraft(s: unknown): s is TrackState {
  const t = s as TrackState | null;
  return Boolean(t && (t.version === 1 || t.version === 2) && typeof t.startedAt === "number");
}

/**
 * Is a saved draft worth offering back: a recording still in progress, or one that was finished but never saved
 * (the save failed offline, or the app was closed on the review screen)? An unfinished draft is offered for 12 hours.
 * A finished one is kept for as long as the server would still accept it.
 */
export function isRecoverable(s: unknown, now: number): s is TrackState {
  return isDraft(s) && now - s.startedAt < (s.status === "finished" ? SAVE_WINDOW_MS : RECOVERABLE_MS);
}

/** A finished draft that was never saved and is now too old for the server to accept: say so, don't just drop it. */
export function isFinishedTooOldToSave(s: unknown, now: number): s is TrackState {
  return isDraft(s) && s.status === "finished" && now - s.startedAt >= SAVE_WINDOW_MS;
}

/** Is a saved draft still a recording to offer to continue (not finished, and recent)? */
export function isResumable(s: unknown, now: number): s is TrackState {
  return isRecoverable(s, now) && s.status !== "finished";
}

/**
 * Continue a recording after the app was closed or reloaded: the time away still counts (unless it was paused),
 * but nothing is assumed about where you went, so the route breaks and the gap is counted.
 */
export function recoverTrack(s: TrackState): TrackState {
  if (s.status === "paused" || s.status === "finished") return s;
  // Version 1 drafts have no filter or stats: the next fix starts a new line with a fresh filter anyway.
  const upgraded = { ...s, version: 2 as const, stats: s.stats ?? emptyStats(), rejected: { ...s.rejected, stale: s.rejected.stale ?? 0 } };
  // An auto-pause does not outlive the app being closed: whether the member is standing still is decided afresh from
  // the next fixes, and the clock runs on from where it stopped, as it does for any other recording that is continued.
  const running = autoResumeAt(upgraded, 0);
  return { ...running, signalLost: s.lines.length > 0, breakReason: s.lines.length > 0 ? "recovery" : null, gaps: s.lines.length > 0 ? s.gaps + 1 : s.gaps };
}
