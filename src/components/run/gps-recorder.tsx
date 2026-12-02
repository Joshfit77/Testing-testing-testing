"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Flag, Loader2, LocateFixed, LocateOff, Pause, PenLine, Play, Satellite, Save, SignalHigh, SignalLow, SignalZero, Trash2, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import type { GpsDiagnostics, GpsFix, GpsHint, GpsSignalState } from "@/lib/domain/gps-track";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Notice } from "@/components/common/states";
import { confirmDialog } from "@/components/ui/confirm";
import { RunMap } from "@/components/run/run-map";
import { formatDistance, formatHms, formatPace, paceSecondsPer, type ActivityKind, type DistanceUnit } from "@/lib/domain/activities";
import {
  addFix,
  currentPace,
  currentPosition,
  elevationSummary,
  finishTrack,
  gpsDiagnostics,
  gpsSignal,
  movingSeconds,
  ignoredReadings,
  isFinishedTooOldToSave,
  isRecoverable,
  pauseTrack,
  recoverTrack,
  resumeTrack,
  routeForLines,
  routeForSave,
  setAutoPause,
  splitsForSave,
  startTrack,
  suspendAwareTicker,
  trackTotals,
  unpausedSecondsAt,
  type TrackState,
} from "@/lib/domain/gps-track";
import { buildScript, completedSets, phaseAt, scriptSeconds, type RunPrescription } from "@/lib/domain/run-session";
import { estimatedCalories, formatElevation } from "@/lib/domain/run-summary";
import { clearJournal, clearNativeConfirmed, pruneJournal, replayFixes, replayJournal } from "@/lib/run/fix-journal";
import { readNativeRunJournal } from "@/lib/native/run-journal";
import { canOpenLocationSettings, hasNativeBackgroundLocation, keepScreenOn, locationSourceLabel, openLocationSettings, watchLocation, type LocationError } from "@/lib/native/location";
import { attachScreen, keepRecording, routeError, routeFix, shouldKeep, takeBack } from "@/lib/run/live-recording";
import { saveGpsActivityAction } from "@/server/actions/gps-activities";
import { vibrate } from "@/lib/native";
import { withTimeout } from "@/lib/with-timeout";

/** No line recorded yet (one shared value, so the map isn't handed a new empty route on every clock tick). */
const NO_ROUTE: [number, number][][] = [];

/** How long Continue waits for the native journal to be read (a local file; normally milliseconds). */
const NATIVE_READ_TIMEOUT_MS = 5000;

export interface GuidedSession {
  userProgramId: string;
  programDayId: string;
  dayName: string;
  programName: string;
  prescriptions: RunPrescription[];
}

interface Saved {
  track: TrackState;
  guidedDayId: string | null;
}

const HINT_TEXT: Record<GpsHint, string> = {
  precise_off:
    "Your device is only sharing an approximate location (hundreds of metres), which can't measure a run or walk. Turn on Precise Location for this browser or app — iPhone: Settings › Privacy & Security › Location Services › your browser › Precise Location. Android: long-press the app › App info › Permissions › Location › Use precise location.",
  weak_signal: "The GPS signal is weak here, so some readings are being ignored. Open sky away from tall buildings helps.",
  slow_updates: "Location updates are arriving slowly (more than 5 seconds apart). Keep this screen open and turn off battery or low-power saving for the browser.",
  many_outliers: "Several readings jumped away from your route and were ignored (tall buildings or trees reflect GPS signals).",
};

const fmtM = (m: number, unit: DistanceUnit) => (unit === "mi" ? `${Math.round(m * 3.28084)} ft` : `${Math.round(m)} m`);

/**
 * How each signal state looks. Every state has its own words and its own icon, so none is told apart by colour alone.
 */
const SIGNAL_LOOK: Record<GpsSignalState, { icon: LucideIcon; variant: "outline" | "secondary" | "success" | "destructive"; className?: string }> = {
  acquiring: { icon: Satellite, variant: "outline" },
  good: { icon: SignalHigh, variant: "success" },
  weak: { icon: SignalLow, variant: "outline", className: "border-[#a8802f]/70 bg-[#a8802f]/15 text-foreground" },
  lost: { icon: SignalZero, variant: "destructive" },
  denied: { icon: LocateOff, variant: "destructive" },
  unavailable: { icon: LocateOff, variant: "destructive" },
  paused: { icon: Pause, variant: "secondary" },
};

/** Auto-pause is a choice kept on this device (not in the account): "1" when on. Off unless the member turns it on. */
const AUTO_PAUSE_KEY = "run.autoPause";

function readAutoPause(): boolean {
  try {
    return localStorage.getItem(AUTO_PAUSE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAutoPause(on: boolean): void {
  try {
    if (on) localStorage.setItem(AUTO_PAUSE_KEY, "1");
    else localStorage.removeItem(AUTO_PAUSE_KEY);
  } catch {
    /* storage blocked: the choice holds for this recording only */
  }
}

/** The auto-pause switch with its one-line explanation (before starting and while recording). */
function AutoPauseSwitch({ on, onChange, id }: { on: boolean; onChange: (on: boolean) => void; id: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5" data-testid="gps-auto-pause">
      <label htmlFor={id} className="min-w-0 text-sm">
        <span className="block font-semibold">Auto-pause</span>
        <span className="block text-xs text-muted-foreground">
          {on ? "On: the clock stops after about 5 seconds standing still and starts again when you move." : "Off. Turn on to stop the clock while you stand still. Remembered on this device."}
        </span>
      </label>
      <Switch id={id} checked={on} onCheckedChange={onChange} />
    </div>
  );
}

/**
 * "GPS details": what the GPS is doing right now, for the member (or support) to see why distance looks the way it
 * does. Accuracies, timings and counts only: positions are never shown here and nothing is logged.
 */
function GpsDetails({ d, unit, source }: { d: GpsDiagnostics; unit: DistanceUnit; source: string }) {
  const rows: [string, string][] = [
    ["Source", source],
    ["Last reading", d.lastFixAgeS == null ? "None yet" : d.lastFixAgeS <= 1 ? "Just now" : `${d.lastFixAgeS} s ago`],
    ["Accuracy now", d.lastAccuracy == null ? "—" : `±${fmtM(d.lastAccuracy, unit)}`],
    ["Best / worst", d.bestAccuracy == null ? "—" : `±${fmtM(d.bestAccuracy, unit)} / ±${fmtM(d.worstAccuracy ?? d.bestAccuracy, unit)}`],
    ["Update interval", d.meanIntervalS == null ? "—" : `${d.meanIntervalS} s average, ${d.maxIntervalS} s longest`],
    ["Readings used", `${d.accepted} of ${d.received}${d.ignored.standingStill ? ` (${d.ignored.standingStill} while standing still, no distance)` : ""}`],
    ["Ignored", `${d.ignored.inaccurate + d.ignored.waiting} imprecise, ${d.ignored.outliers} off-route, ${d.ignored.outOfOrder} late or repeated`],
    ["Signal gaps", d.gaps ? `${d.gaps}${d.uncountedGapM ? ` (≈${fmtM(d.uncountedGapM, unit)} straight-line not counted)` : ""}` : "None"],
    ["Speed now", d.speedMs == null ? "—" : unit === "mi" ? `${(d.speedMs * 2.23694).toFixed(1)} mph` : `${(d.speedMs * 3.6).toFixed(1)} km/h`],
  ];
  if (d.restarts) rows.push(["Track restarts", `${d.restarts} (a run of off-route readings turned out to be right)`]);
  return (
    <details className="rounded-xl border border-border bg-card px-3 text-sm" data-testid="gps-details">
      {/* A 44 px row to tap (the padding is on the summary, not around it). */}
      <summary className="cursor-pointer select-none py-2.5 font-semibold leading-6">GPS details</summary>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="tabular-nums" data-testid={`gps-detail-${k.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 pb-2.5 text-xs text-muted-foreground">
        Distance is measured along a smoothed track: each reading is weighted by its accuracy, readings far off your route are ignored, and standing still adds nothing. Nothing is counted across a pause or a gap. Moving time is counted the same way, so it leaves out waiting for a fix, standing still and gaps.
      </p>
    </details>
  );
}

/** When a draft left on the device started: the time alone for today's, with the day in front for an older one. */
function draftWhen(startedAt: number): string {
  const d = new Date(startedAt);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${time}`;
}

const ERROR_TEXT: Record<LocationError, string> = {
  denied: "Location permission is off for this app. Turn it on in your browser or phone settings to record a run or walk.",
  unavailable: "Your location isn't available right now. Check that location services are on, or try again outdoors.",
  unsupported: "This browser can't share its location. Try another browser or the app.",
  timeout: "Still waiting for a GPS fix. Move to an open area away from tall buildings.",
};

export function GpsRecorder({
  userId,
  units,
  initialKind,
  guided,
  canRecord = true,
  proPriceLine = null,
  weightKg = null,
}: {
  userId: string;
  units: "metric" | "imperial";
  initialKind: ActivityKind;
  guided: GuidedSession | null;
  /** Live GPS recording is part of Pro All Access. Without it, an unsaved recording on this device can still be discarded. */
  canRecord?: boolean;
  /** The configured Pro All Access prices for the upsell, from the server; null in the native app (no web prices there). */
  proPriceLine?: string | null;
  /** The member's most recent logged weight, for the calorie estimate; null when there is none (then no estimate is shown). */
  weightKg?: number | null;
}) {
  const router = useRouter();
  const unit: DistanceUnit = units === "imperial" ? "mi" : "km";
  const storageKey = `run.recording.${userId}`;
  const [kind, setKind] = useState<ActivityKind>(guided ? "run" : initialKind);
  const [track, setTrack] = useState<TrackState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<LocationError | null>(null);
  const [recoverable, setRecoverable] = useState<Saved | null>(null);
  // The native journal's fixes for the recoverable recording, read once when it is offered. Continue waits for them,
  // so a tap before the read finishes can't drop them (they would otherwise be deleted with the journal on save).
  const nativeFixesRef = useRef<Promise<GpsFix[]> | null>(null);
  const continuingRef = useRef(false);
  const [continuing, setContinuing] = useState(false);
  // A finished recording that was never saved and is now older than the server accepts: shown, not silently removed.
  const [tooOld, setTooOld] = useState<TrackState | null>(null);
  const [voice, setVoice] = useState(false);
  // Auto-pause: the member's choice on this device, read after mount (the server doesn't know it).
  const [autoPause, setAutoPauseChoice] = useState(false);
  useEffect(() => setAutoPauseChoice(readAutoPause()), []);
  const chooseAutoPause = (on: boolean) => {
    setAutoPauseChoice(on);
    writeAutoPause(on);
    // A recording in progress follows the switch at once.
    setTrack((t) => (t ? setAutoPause(t, on, Date.now()) : t));
  };
  const [effort, setEffort] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const wakeRef = useRef<(() => void) | null>(null);
  // Two taps in the same frame both see `saving` as false; the ref stops the second one.
  const savingRef = useRef(false);
  const lastSaveRef = useRef(0);
  const script = useMemo(() => (guided ? buildScript(guided.prescriptions) : null), [guided]);
  const lastPhaseRef = useRef<number>(-1);

  // The latest track, key and session, for handing a recording over when the screen closes mid-recording.
  const trackRef = useRef<TrackState | null>(null);
  trackRef.current = track;
  const pendingFixes = useRef<GpsFix[]>([]);
  const handOver = useRef({ key: storageKey, guidedDayId: guided?.programDayId ?? null, href: "" });
  handOver.current.key = storageKey;
  handOver.current.guidedDayId = guided?.programDayId ?? null;

  // Fixes reach this screen while it is open (src/lib/run/live-recording.ts routes them).
  useEffect(
    () =>
      attachScreen({
        fix: (fix) => {
          // A fix means the signal is back: drop a warning left by a brief loss (tunnels, tall buildings).
          setError(null);
          // Until React applies it, the fix waits here, so a hand-over in that instant still carries it.
          pendingFixes.current.push(fix);
          setTrack((t) => {
            const i = pendingFixes.current.indexOf(fix);
            if (i >= 0) pendingFixes.current.splice(i, 1);
            const next = t ? addFix(t, fix).state : t;
            trackRef.current = next;
            return next;
          });
        },
        error: (e) => setError(e as LocationError),
      }, storageKey),
    [storageKey],
  );

  // A recording that kept going while the member was elsewhere in the app comes straight back (watcher and all).
  // Otherwise, a recording left on this device (closed tab, crash, phone restart, or finished but not saved because
  // the save failed offline): offer it back. Only an unfinished draft too old to continue is removed; a finished one
  // is kept for as long as it can still be saved, and after that the member is told before it goes.
  useEffect(() => {
    handOver.current.href = `${window.location.pathname}${window.location.search}`;
    const live = takeBack(storageKey, guided?.programDayId ?? null);
    if (live) {
      setKind(live.track.kind);
      setTrack(live.track);
      setNow(Date.now());
      stopRef.current = live.stop;
      wakeRef.current = live.wake;
      return;
    }
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Saved;
      // Fixes that arrived after the last save (the phone was locked and the app was ended) are on the device too.
      const saved: Saved = { ...parsed, track: replayJournal(storageKey, parsed.track) };
      if (isRecoverable(saved.track, Date.now()) && (saved.guidedDayId ?? null) === (guided?.programDayId ?? null)) {
        setRecoverable(saved);
        // In the phone app, fixes written natively while the web view was suspended or the app had been ended.
        const nativeFixes = readNativeRunJournal(storageKey).catch(() => [] as GpsFix[]);
        nativeFixesRef.current = nativeFixes;
        void nativeFixes.then((fixes) => {
          if (!fixes.length) return;
          setRecoverable((cur) => (cur && cur.track.id === saved.track.id ? { ...cur, track: replayFixes(cur.track, fixes) } : cur));
        });
      }
      else if (isFinishedTooOldToSave(saved.track, Date.now())) setTooOld(saved.track);
      else if (!isRecoverable(saved.track, Date.now())) localStorage.removeItem(storageKey);
    } catch {
      /* storage unavailable: nothing to recover */
    }
  }, [storageKey, guided?.programDayId]);

  const persist = useCallback(
    (t: TrackState | null, force = false) => {
      try {
        if (!t) {
          localStorage.removeItem(storageKey);
          clearJournal();
          void clearNativeConfirmed(storageKey);
          return;
        }
        if (!force && Date.now() - lastSaveRef.current < 5000) return;
        lastSaveRef.current = Date.now();
        localStorage.setItem(storageKey, JSON.stringify({ track: t, guidedDayId: guided?.programDayId ?? null } satisfies Saved));
        pruneJournal(storageKey, t.lastFixAt);
      } catch {
        /* storage full or blocked: the recording continues in memory */
      }
    },
    [storageKey, guided?.programDayId],
  );

  // Bumped by every stop: a watcher that finishes starting after a stop (Pause, Discard, Finish or leaving the page
  // while the native permission prompt was up) is stopped at once instead of being kept and leaking GPS use.
  const watchGen = useRef(0);

  const stopWatching = useCallback(() => {
    watchGen.current += 1;
    stopRef.current?.();
    stopRef.current = null;
    wakeRef.current?.();
    wakeRef.current = null;
  }, []);

  const beginWatching = useCallback(async () => {
    setError(null);
    stopWatching();
    const gen = watchGen.current;
    const stop = await watchLocation(routeFix, routeError, storageKey);
    if (gen !== watchGen.current) {
      stop();
      return;
    }
    stopRef.current = stop;
    if (!hasNativeBackgroundLocation()) {
      const wake = await keepScreenOn();
      if (gen !== watchGen.current) wake?.();
      else wakeRef.current = wake;
    }
  }, [stopWatching, storageKey]);

  // Leaving the screen mid-recording (another tab, the workout, the Bible) doesn't stop the recording: the watcher
  // and the track are handed to the keeper, and a "Recording" pill leads back. Anything else stops the GPS.
  useEffect(
    () => () => {
      let t = trackRef.current;
      const stop = stopRef.current;
      if (t && stop && shouldKeep(t)) {
        for (const fix of pendingFixes.current.splice(0)) t = addFix(t, fix).state;
        keepRecording({ ...handOver.current, track: t, stop, wake: wakeRef.current });
        stopRef.current = null;
        wakeRef.current = null;
        return;
      }
      stopWatching();
    },
    [stopWatching],
  );

  // Clock: elapsed time, signal-loss detection and the guided script. It runs through a pause too: total time includes
  // pauses (only moving time stops), and tick() leaves a paused track alone.
  const active = track && track.status !== "finished";
  useEffect(() => {
    if (!active) return;
    // Suspend-aware: after the phone was locked, fixes queued meanwhile arrive late and must not be read as a gap.
    const step = suspendAwareTicker();
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setTrack((cur) => (cur ? step(cur, t) : cur));
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (track) persist(track, track.status !== "recording");
  }, [track, persist]);

  // Three clocks. Elapsed: start to now. The session clock: elapsed without the pauses, which a guided session
  // follows (it must keep going while the GPS is still looking for a fix). Moving: only the time between usable fixes
  // while moving, which is what the average pace is worked out from (gps-track.ts).
  const sessionClock = track ? unpausedSecondsAt(track, now) : 0;
  const moving = track ? movingSeconds(track, now) : 0;
  const elapsed = track ? Math.max(0, Math.round(((track.finishedAt ?? now) - track.startedAt) / 1000)) : 0;
  const phase = script ? phaseAt(script, sessionClock) : null;

  // Cue each phase change (vibration where supported, optional voice).
  useEffect(() => {
    if (!phase || !track || track.status !== "recording") return;
    if (phase.index === lastPhaseRef.current) return;
    lastPhaseRef.current = phase.index;
    try {
      // The phone's haptics in the app (the iOS web view has no navigator.vibrate); the browser API elsewhere.
      void vibrate([200, 100, 200]);
      if (voice && "speechSynthesis" in window) {
        const text = phase.phase ? `${phase.phase.label}, ${Math.round(phase.phase.seconds / 60) || phase.phase.seconds} ${phase.phase.seconds >= 60 ? "minutes" : "seconds"}` : "Session complete. Well done.";
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
      }
    } catch {
      /* cues are optional */
    }
  }, [phase, track, voice]);

  // A short buzz when auto-pause stops or restarts the clock (the phone is usually in a pocket by then).
  const autoPausedNow = Boolean(track?.autoPaused);
  const lastAutoPaused = useRef(false);
  useEffect(() => {
    if (autoPausedNow === lastAutoPaused.current) return;
    lastAutoPaused.current = autoPausedNow;
    void vibrate(autoPausedNow ? [120] : [60, 60, 60]).catch(() => undefined);
  }, [autoPausedNow]);

  const start = async () => {
    const t = startTrack({ id: crypto.randomUUID(), kind, unit, now: Date.now(), autoPause });
    clearJournal(); // a new recording never inherits fixes journalled for an earlier one
    await clearNativeConfirmed(storageKey);
    lastPhaseRef.current = -1;
    setTrack(t);
    setNow(Date.now());
    persist(t, true);
    await beginWatching();
  };

  const continueRecording = async () => {
    if (!recoverable || continuingRef.current) return;
    continuingRef.current = true;
    setContinuing(true);
    try {
      // Merge the native journal first, even if its read is still in flight (a fast tap), so its fixes are in the
      // track before live fixes move the track past them. Applying them twice is harmless (replayFixes skips fixes
      // the track already has). If the read never answers, continue after a few seconds: the fixes stay in the
      // native journal on the device until this recording is saved or discarded.
      const fixes = nativeFixesRef.current ? await withTimeout(nativeFixesRef.current, NATIVE_READ_TIMEOUT_MS).catch(() => [] as GpsFix[]) : [];
      const t = recoverTrack(replayFixes(recoverable.track, fixes));
      nativeFixesRef.current = null;
      setKind(t.kind);
      setTrack(t);
      setRecoverable(null);
      // A finished recording goes straight back to the review screen; location is not needed for that.
      if (t.status !== "paused" && t.status !== "finished") await beginWatching();
    } finally {
      continuingRef.current = false;
      setContinuing(false);
    }
  };

  const discard = async () => {
    const ok = await confirmDialog({ title: `Discard this ${kind}?`, message: "The recording is deleted from this device and nothing is saved.", confirmLabel: "Discard", destructive: true });
    if (!ok) return;
    stopWatching();
    setTrack(null);
    setRecoverable(null);
    persist(null);
  };

  const finish = () => {
    stopWatching();
    setTrack((t) => (t ? finishTrack(t, Date.now()) : t));
  };

  const save = async () => {
    if (!track || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const totals = trackTotals(track);
    try {
      const res = await saveGpsActivityAction({
        id: track.id,
        kind: track.kind,
        startedAt: track.startedAt,
        finishedAt: track.finishedAt ?? Date.now(),
        distanceM: totals.distance_m,
        elapsedS: totals.elapsed_s,
        movingS: totals.moving_s,
        splits: splitsForSave(track),
        route: routeForSave(track),
        gpsQuality: {
          gaps: track.gaps,
          rejected: ignoredReadings(track),
          lastAccuracy: track.lastAccuracy,
          uncountedGapM: Math.round(track.stats?.uncountedGapM ?? 0),
          // Only when the altitude readings were good enough to give a figure; otherwise nothing is stored or shown.
          ...(elevation ? { elevation } : {}),
        },
        effort: effort ? Number(effort) : null,
        notes: notes.trim() || null,
        // The guided session ran on the session clock (pauses excluded), not on GPS moving time.
        program: guided && script
          ? { userProgramId: guided.userProgramId, programDayId: guided.programDayId, completedSets: completedSets(script, guided.prescriptions.length, unpausedSecondsAt(track, track.finishedAt ?? Date.now())) }
          : null,
      });
      if (!res.ok) {
        setSaveError(res.error);
        return;
      }
      persist(null);
      router.push(`/run/activities/${res.id}?saved=1`);
      router.refresh();
    } catch {
      setSaveError(navigator.onLine ? "Couldn't reach the server. Your recording is still on this device: try again." : "You're offline. Your recording is kept on this device: save it when you're back online.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const distance = track?.distanceM ?? 0;
  const pace = track ? currentPace(track, now) : null;
  const avgPace = moving > 0 ? paceSecondsPer(distance, moving, unit) : null;
  // The preview route is simplified from every point so far: only redo it when a point was added, not on every clock tick.
  const lines = track?.lines;
  const route = useMemo(() => (lines ? routeForLines(lines, 600) : null), [lines]);
  // Where the smoothed track puts the member now: a new object only when a fix moved it, not on every clock tick.
  const trackFilter = track?.filter;
  const trackSignalLost = track?.signalLost;
  const trackStatus = track?.status;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the position depends on these three fields of the track only
  const position = useMemo(() => (track ? currentPosition(track) : null), [trackFilter, trackSignalLost, trackStatus]);
  const diag = track ? gpsDiagnostics(track, now) : null;
  const source = locationSourceLabel();
  // Elevation gain so far, or null while (or because) the altitude readings can't support a figure.
  const trackElevation = track?.elevation;
  const elevation = useMemo(() => (trackElevation ? elevationSummary({ elevation: trackElevation }) : null), [trackElevation]);
  // A calorie estimate from the distance so far and the member's logged weight; nothing without a weight.
  const calories = track && distance > 0 ? estimatedCalories({ kind: track.kind, distance_m: distance, moving_s: moving }, weightKg) : null;
  // The recording follows the switch in the recorder; a continued recording keeps what it was started with.
  const autoPauseOn = track ? Boolean(track.autoPause) : autoPause;

  // ------------------------------------------------------------------ Not started
  if (!track) {
    return (
      <div className="space-y-4">
        {tooOld && (
          <Notice tone="warning">
            <p className="font-semibold" data-testid="gps-too-old">
              Your {tooOld.kind} from {draftWhen(tooOld.startedAt)} was never saved, and it is now too old to save.
            </p>
            <p className="mt-1 text-sm">Recordings can be saved for up to 2 days after they start. You can add it as a manual entry instead, then remove it from this device.</p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  persist(null);
                  setTooOld(null);
                }}
              >
                Remove it
              </Button>
            </div>
          </Notice>
        )}
        {recoverable && (
          <Notice tone="warning">
            <p className="font-semibold" data-testid="gps-recoverable">
              {recoverable.track.status === "finished" ? "Your" : "You have an unfinished"} {recoverable.track.kind} from {draftWhen(recoverable.track.startedAt)}
              {recoverable.track.status === "finished" ? " wasn't saved yet." : "."}
            </p>
            <p className="mt-1 text-sm">
              {!canRecord
                ? "Saving live GPS recordings is included with Pro All Access. It stays on this phone until you discard it, or until you have Pro All Access to finish and save it."
                : recoverable.track.status === "finished"
                  ? "It is still on this device: review and save it, or discard it."
                  : "Continue it, or discard it. Any time the app was closed is kept as a gap: no distance is guessed for it."}
            </p>
            <div className="mt-2 flex gap-2">
              {canRecord && (
                <Button size="sm" onClick={continueRecording} disabled={continuing}>
                  {recoverable.track.status === "finished" ? "Review and save" : "Continue recording"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  persist(null);
                  setRecoverable(null);
                }}
              >
                Discard it
              </Button>
            </div>
          </Notice>
        )}
        {guided && script && (
          <section className="rounded-2xl border border-gold-muted/60 bg-card p-4" aria-labelledby="guided-title">
            <h2 id="guided-title" className="font-semibold">
              {guided.dayName} <span className="text-sm font-normal text-muted-foreground">· {guided.programName}</span>
            </h2>
            <p className="text-sm text-muted-foreground">Guided: about {Math.round(scriptSeconds(script) / 60)} minutes including a 5-minute warm-up and cool-down. Cues tell you when to run and walk.</p>
            <ol className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-sm">
              {script.map((p, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span>{p.label}</span>
                  <span className="tabular-nums text-muted-foreground">{formatHms(p.seconds)}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        {!guided && canRecord && (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Activity">
            {(["run", "walk"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-2xl border p-4 text-left ${kind === k ? "border-gold bg-gold/10" : "border-border bg-card"}`}
              >
                <span className="block font-display text-xl font-bold uppercase">Outdoor {k}</span>
                <span className="text-xs text-muted-foreground">{k === "run" ? "Distance, pace and splits" : "Distance, pace and your route"}</span>
              </button>
            ))}
          </div>
        )}
        {canRecord && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            <li className="flex gap-2">
              <LocateFixed className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden /> {locationSourceLabel()}.{" "}
              {!hasNativeBackgroundLocation() && "Browsers stop location updates when the screen locks; any time without a signal is kept as a gap, never guessed."}
            </li>
            <li>Location is used only while you record, and your route is private to you.</li>
          </ul>
        )}
        {error && (
          <Notice tone="error">
            {ERROR_TEXT[error]}
            {error === "denied" && canOpenLocationSettings() && (
              <Button size="sm" variant="secondary" className="mt-2" onClick={() => void openLocationSettings()}>
                Open Settings
              </Button>
            )}
          </Notice>
        )}
        {canRecord ? (
          <>
            <AutoPauseSwitch id="gps-auto-pause-switch" on={autoPause} onChange={chooseAutoPause} />
            <Button className="h-14 w-full text-lg" size="lg" onClick={start} data-testid="gps-start">
              <Play aria-hidden /> Start {guided ? "guided run" : kind}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              No GPS? <Link href="/run?tab=log" className="inline-flex min-h-11 items-center underline">Log a run or walk by hand</Link>.
            </p>
          </>
        ) : (
          <>
            {/* Free: the free way to log comes first, so this screen is never a dead end. Saving stays enforced on the server. */}
            <Button asChild className="h-14 w-full text-lg" data-testid="gps-log-by-hand">
              <Link href="/run?tab=log">
                <PenLine aria-hidden /> Log a run or walk by hand (free)
              </Link>
            </Button>
            <div className="space-y-2 rounded-2xl border border-border bg-card p-4" data-testid="gps-locked">
              <p className="text-sm">
                <span className="font-semibold">Live GPS recording is included with Pro All Access</span>
                <span className="text-muted-foreground">
                  {proPriceLine ? ` (${proPriceLine})` : ""}: route map, distance, pace and splits. Runs and walks you recorded before stay yours.
                </span>
              </p>
              <Button asChild variant="outline" size="sm">
                <Link href="/profile/billing">See Pro All Access</Link>
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  // ------------------------------------------------------------------ Finished: review and save
  if (track.status === "finished") {
    const totals = trackTotals(track);
    const reviewCalories = estimatedCalories({ kind: track.kind, distance_m: totals.distance_m, moving_s: totals.moving_s }, weightKg);
    return (
      <div className="space-y-4" data-testid="gps-review">
        <h2 className="font-display text-2xl font-bold uppercase">{track.kind === "run" ? "Run" : "Walk"} complete</h2>
        <dl className="grid grid-cols-2 gap-2">
          {(
            [
              ["Distance", formatDistance(totals.distance_m, unit), null],
              ["Moving time", formatHms(totals.moving_s), null],
              ["Avg pace", formatPace(paceSecondsPer(totals.distance_m, totals.moving_s, unit), unit), null],
              ["Total time", formatHms(totals.elapsed_s), null],
              ...(reviewCalories != null ? ([["Calories", `≈ ${reviewCalories.toLocaleString("en-US")} kcal`, "estimate"]] as const) : []),
              ...(elevation ? ([["Climb", formatElevation(elevation.gainM, unit), "estimate"]] as const) : []),
            ] as const
          ).map(([label, value, note]) => (
            <div key={label} className="rounded-xl bg-elevated px-3 py-2">
              <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                {label}
                {note && <span className="ml-1 normal-case tracking-normal">({note})</span>}
              </dt>
              <dd className="font-display text-xl font-bold tabular-nums" data-testid={`review-${label.toLowerCase().replace(/ /g, "-")}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {totals.elapsed_s - totals.moving_s >= 5 && (
          <p className="text-sm text-muted-foreground" data-testid="review-not-moving">
            Not moving for {formatHms(totals.elapsed_s - totals.moving_s)} (waiting for GPS, pauses, standing still or no signal): pace uses moving time only.
          </p>
        )}
        {route && <RunMap coordinates={route.coordinates} unit={unit} label={`Route of this ${track.kind}`} />}
        {track.gaps > 0 && (
          <p className="text-sm text-muted-foreground" data-testid="gps-gap-note">
            The signal dropped {track.gaps} time{track.gaps === 1 ? "" : "s"}; no distance was added for those stretches
            {diag && diag.uncountedGapM > 0 ? ` (about ${fmtM(diag.uncountedGapM, unit)} in a straight line)` : ""}.
          </p>
        )}
        {diag && <GpsDetails d={diag} unit={unit} source={source} />}
        <label className="block text-sm">
          How hard was it? (optional)
          <NativeSelect value={effort} onChange={(e) => setEffort(e.target.value)} className="mt-1">
            <option value="">—</option>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1} {i === 0 ? "(very easy)" : i === 9 ? "(all out)" : ""}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="block text-sm">
          Notes (optional)
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={2} className="mt-1" />
        </label>
        {saveError && <Notice tone="error">{saveError}</Notice>}
        <div className="flex gap-2">
          <Button className="flex-1" onClick={save} disabled={saving} data-testid="gps-save">
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save {track.kind}
          </Button>
          <Button variant="ghost" onClick={discard} disabled={saving}>
            <Trash2 aria-hidden /> Discard
          </Button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ Recording / paused
  const signal = gpsSignal(track, error);
  const signalLook = SIGNAL_LOOK[signal.state];
  const SignalIcon = signalLook.icon;
  const liveStats: (readonly [label: string, value: string, testId: string])[] = [
    ["Time", formatHms(elapsed), "gps-elapsed"],
    ["Moving", formatHms(moving), "gps-moving"],
    ["Pace now", formatPace(pace, unit), "gps-pace"],
    ["Avg pace", formatPace(avgPace, unit), "gps-avg-pace"],
    // Estimates, shown only when there is something to base them on (a logged weight; reliable altitude readings).
    ...(calories != null ? ([["Calories (est.)", `≈ ${calories.toLocaleString("en-US")} kcal`, "gps-calories"]] as const) : []),
    ...(elevation ? ([["Climb (est.)", formatElevation(elevation.gainM, unit), "gps-elevation"]] as const) : []),
  ];
  return (
    <div className="space-y-4" data-testid="gps-recording">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={track.status === "paused" || track.autoPaused ? "secondary" : "success"} className="px-3 py-1 text-sm" data-testid="gps-status">
          {track.status === "acquiring" ? "Waiting for GPS" : track.status === "paused" ? "Paused" : track.autoPaused ? "Auto-paused" : "Recording"}
        </Badge>
        {/* One signal state at a time, each with its own icon and words (never colour alone). */}
        <Badge variant={signalLook.variant} className={`px-3 py-1 text-sm tabular-nums ${signalLook.className ?? ""}`} data-testid="gps-accuracy" data-signal={signal.state}>
          <SignalIcon className="size-4 shrink-0" aria-hidden />
          {signal.label}
        </Badge>
      </div>
      {track.autoPaused && track.status === "recording" && (
        <Notice tone="info">
          <span data-testid="gps-auto-paused">Auto-paused: you&apos;re standing still. The clock starts again when you move. The GPS stays on.</span>
        </Notice>
      )}
      {track.status === "acquiring" && signal.state !== "denied" && signal.state !== "unavailable" && !diag?.hints.includes("precise_off") && (
        <Notice tone="info">Waiting for a good GPS fix (within 20 m). Time is running; distance starts with the first good fix.</Notice>
      )}
      {diag?.hints.includes("precise_off") && (
        <Notice tone="warning">
          <span data-testid="gps-hint-precise">{HINT_TEXT.precise_off}</span>
        </Notice>
      )}
      {track.status === "recording" &&
        diag?.hints
          .filter((h) => h !== "precise_off")
          .slice(0, 1)
          .map((h) => (
            <p key={h} className="text-sm text-muted-foreground" data-testid={`gps-hint-${h}`}>
              {HINT_TEXT[h]}
            </p>
          ))}
      {signal.state === "lost" && (
        <Notice tone="warning">
          <span className="flex items-center gap-2" data-testid="gps-lost">
            <SignalZero className="size-4 shrink-0" aria-hidden /> GPS signal lost. Time keeps running; no distance or moving time is added until the signal returns.
          </span>
        </Notice>
      )}
      {track.status === "recording" && signal.state === "acquiring" && track.lastAccuracy != null && (
        <p className="text-sm text-muted-foreground" data-testid="gps-finding-again">
          Finding your position again. Distance continues from the next good fix; nothing is counted for the break.
        </p>
      )}
      {error && (
        <Notice tone="error">
          {ERROR_TEXT[error]}
          {error === "denied" && canOpenLocationSettings() && (
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => void openLocationSettings()}>
              Open Settings
            </Button>
          )}
        </Notice>
      )}

      {phase && (
        <section className="rounded-2xl border border-gold-muted/60 bg-card-gradient p-4 text-center" aria-live="polite" data-testid="guided-phase">
          {phase.phase ? (
            <>
              <p className="font-display text-3xl font-bold uppercase">{phase.phase.label}</p>
              <p className="font-display text-5xl font-bold tabular-nums">{formatHms(phase.remaining)}</p>
              {script && script[phase.index + 1] && <p className="text-sm text-muted-foreground">Next: {script[phase.index + 1]!.label}</p>}
            </>
          ) : (
            <p className="font-display text-2xl font-bold uppercase">Session complete — finish when you&apos;re ready</p>
          )}
          <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={() => setVoice((v) => !v)} aria-pressed={voice}>
            {voice ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />} Voice cues {voice ? "on" : "off"}
          </Button>
        </section>
      )}

      <dl className="grid grid-cols-2 gap-2">
        <div className="col-span-2 rounded-2xl bg-elevated px-4 py-3 text-center">
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">Distance</dt>
          <dd className="font-display text-5xl font-bold tabular-nums" data-testid="gps-distance">
            {formatDistance(distance, unit)}
          </dd>
        </div>
        {liveStats.map(([label, value, testId], i) => (
          <div key={label} className={`rounded-xl bg-elevated px-3 py-2 text-center ${liveStats.length % 2 === 1 && i === liveStats.length - 1 ? "col-span-2" : ""}`}>
            <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums" data-testid={testId}>
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {/* The map has its place from the start: the position appears with the first fix, the line as you move. */}
      <RunMap coordinates={route?.coordinates ?? NO_ROUTE} unit={unit} current={position} live label={`Live map of this ${track.kind}`} />

      <AutoPauseSwitch id="gps-auto-pause-live" on={autoPauseOn} onChange={chooseAutoPause} />

      {diag && <GpsDetails d={diag} unit={unit} source={source} />}

      {track.splits.length > 0 && (
        <section aria-labelledby="splits-title">
          <h2 id="splits-title" className="text-xs font-semibold uppercase tracking-[0.25em] text-gold">
            Splits
          </h2>
          <ol className="mt-1 divide-y divide-border rounded-xl border border-border text-sm">
            {track.splits.map((s) => (
              <li key={s.index} className="flex justify-between px-3 py-1.5 tabular-nums">
                <span>
                  {s.index} {unit}
                </span>
                <span>{formatHms(s.split_s)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] flex gap-2 rounded-2xl border border-border bg-background/95 p-2 backdrop-blur">
        {track.status === "paused" ? (
          <Button
            className="h-14 flex-1 text-lg"
            onClick={async () => {
              setTrack((t) => (t ? resumeTrack(t, Date.now()) : t));
              await beginWatching();
            }}
          >
            <Play aria-hidden /> Resume
          </Button>
        ) : (
          <Button
            className="h-14 flex-1 text-lg"
            variant="secondary"
            onClick={() => {
              stopWatching();
              setTrack((t) => (t ? pauseTrack(t, Date.now()) : t));
            }}
          >
            <Pause aria-hidden /> Pause
          </Button>
        )}
        <Button
          className="h-14 flex-1 text-lg"
          onClick={async () => {
            const ok = await confirmDialog({ title: `Finish this ${track.kind}?`, message: "You'll review it before saving.", confirmLabel: "Finish" });
            if (ok) finish();
          }}
        >
          <Flag aria-hidden /> Finish
        </Button>
        {track.status === "paused" && (
          <Button variant="ghost" size="icon" className="size-14" aria-label="Discard recording" onClick={discard}>
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}
