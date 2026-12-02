"use client";

/**
 * Where GPS fixes come from while a run or walk is recording.
 *
 *   - Native app (iOS / Android) with @capacitor-community/background-geolocation synced into the build: its watcher
 *     is built to keep delivering fixes with the screen locked (iOS background location mode; an Android foreground
 *     service with a "Recording your run" notification). NOT VERIFIED ON A DEVICE YET: see docs/RUN_TRACKING_PLAN.md
 *     and device tests 14 to 16 in docs/production-consolidation/IPHONE_DEVICE_TESTING.md. The label members see
 *     (locationSourceLabel) says what the app is built to do and makes no claim that it was tested.
 *   - Browser / PWA: navigator.geolocation.watchPosition, which only works while the page is visible. The recorder
 *     says so, and any time without fixes is recorded as a gap, never as movement.
 *
 * Location is requested only when the member taps Start, and every watcher stops at Pause-to-Finish or Discard.
 *
 * Each fix also carries the device's altitude and its own vertical accuracy when the device reports them (many
 * browsers report neither). They are used only for the elevation estimate (gps-track.ts), which gives no figure
 * unless most of a recording had readings the device itself rated as accurate.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { GpsFix } from "@/lib/domain/gps-track";
import { ensureNativeLocationPermission, startNativeRunJournal, stopNativeRunJournal } from "@/lib/native/run-journal";

export type LocationError = "denied" | "unavailable" | "unsupported" | "timeout";

interface BgLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  time: number | null;
  simulated?: boolean;
  altitude?: number | null;
  altitudeAccuracy?: number | null;
}
interface BgPlugin {
  addWatcher(
    options: { backgroundMessage?: string; backgroundTitle?: string; requestPermissions?: boolean; stale?: boolean; distanceFilter?: number },
    callback: (location?: BgLocation, error?: { code?: string; message?: string }) => void,
  ): Promise<string>;
  removeWatcher(options: { id: string }): Promise<void>;
  openSettings(): Promise<void>;
}

const BackgroundGeolocation = registerPlugin<BgPlugin>("BackgroundGeolocation");

/** True when the native background watcher is part of this app build. */
export function hasNativeBackgroundLocation(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("BackgroundGeolocation");
}

export function locationSourceLabel(): string {
  return hasNativeBackgroundLocation() ? "Phone GPS (built to keep recording with the screen locked)" : "Browser location (keep this screen open)";
}

/**
 * A fix with the device's altitude when it reported one, and that altitude's accuracy when it reported that too. The
 * fields are left out entirely otherwise, so a fix without altitude is exactly what it was before altitude was read.
 */
function withAltitude(fix: GpsFix, altitude: unknown, altitudeAccuracy: unknown): GpsFix {
  if (typeof altitude !== "number" || !Number.isFinite(altitude)) return fix;
  return typeof altitudeAccuracy === "number" && Number.isFinite(altitudeAccuracy) && altitudeAccuracy > 0 ? { ...fix, alt: altitude, altAcc: altitudeAccuracy } : { ...fix, alt: altitude };
}

/** Current permission state in the browser, when the browser can tell without asking. */
export async function browserLocationPermission(): Promise<"granted" | "denied" | "prompt" | "unknown"> {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions) return "unknown";
    const s = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    return s.state;
  } catch {
    return "unknown";
  }
}

/** True in the phone app, where the system settings page for this app can be opened after a refusal. */
export function canOpenLocationSettings(): boolean {
  return hasNativeBackgroundLocation();
}

/** Open this app's page in the phone's Settings (where location access is switched on). No-op in a browser. */
export async function openLocationSettings(): Promise<void> {
  if (!hasNativeBackgroundLocation()) return;
  try {
    await BackgroundGeolocation.openSettings();
  } catch {
    /* nothing to open */
  }
}

/**
 * Android 13+ shows the "Recording your run" foreground-service notification only once the app holds the
 * POST_NOTIFICATIONS runtime permission, and the location plugin asks only for location. Ask (once) before the
 * watcher starts; a refusal only hides the notification, the recording still runs.
 */
async function ensureAndroidNotificationPermission(): Promise<void> {
  if (Capacitor.getPlatform() !== "android") return;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const { display } = await LocalNotifications.checkPermissions();
    if (display === "prompt" || display === "prompt-with-rationale") await LocalNotifications.requestPermissions();
  } catch {
    /* plugin unavailable: the watcher still starts */
  }
}

/**
 * Native watchers live in the plugin, outside the web page: a reload of the web view (or the page crashing) loses the
 * page's handle on a running watcher, which then keeps the GPS on with nothing able to stop it (O-03). Each watcher id
 * is therefore written to the device while it runs; any id there that this page didn't start is an orphan and is
 * removed before a new watcher starts, and at app start (removeOrphanedWatchers).
 */
const WATCHERS_KEY = "native.gps.watchers";
const liveWatchers = new Set<string>();

function storedWatcherIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(WATCHERS_KEY) ?? "[]") as unknown;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function storeWatcherIds(ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(WATCHERS_KEY, JSON.stringify(ids));
    else localStorage.removeItem(WATCHERS_KEY);
  } catch {
    /* storage blocked: orphans can't be tracked, the watcher itself still works */
  }
}

/** Stop native watchers left by an earlier page (reload or crash). Safe to call any time; no-op in a browser. */
export async function removeOrphanedWatchers(): Promise<number> {
  if (!hasNativeBackgroundLocation()) return 0;
  const orphans = storedWatcherIds().filter((id) => !liveWatchers.has(id));
  for (const id of orphans) {
    try {
      await BackgroundGeolocation.removeWatcher({ id });
    } catch {
      /* already gone */
    }
  }
  storeWatcherIds([...liveWatchers]);
  return orphans.length;
}

/**
 * Start delivering fixes. Returns a stop function. With `journalKey` (the recording's storage key), the phone app also
 * writes every fix natively (src/lib/native/run-journal.ts) until the stop function runs.
 */
export async function watchLocation(onFix: (fix: GpsFix) => void, onError: (e: LocationError) => void, journalKey?: string): Promise<() => void> {
  if (hasNativeBackgroundLocation()) {
    await ensureAndroidNotificationPermission();
    if (!(await ensureNativeLocationPermission())) {
      onError("denied");
      return () => undefined;
    }
    await removeOrphanedWatchers();
    const id = await BackgroundGeolocation.addWatcher(
      { backgroundTitle: "Recording your run", backgroundMessage: "Narrow Gate Fitness is recording your route. Tap to return.", requestPermissions: true, stale: false, distanceFilter: 0 },
      (location, error) => {
        if (error) {
          onError(error.code === "NOT_AUTHORIZED" ? "denied" : "unavailable");
          return;
        }
        if (!location || location.simulated) return;
        onFix(withAltitude({ lat: location.latitude, lng: location.longitude, accuracy: location.accuracy, t: location.time ?? Date.now() }, location.altitude, location.altitudeAccuracy));
      },
    );
    liveWatchers.add(id);
    storeWatcherIds([...new Set([...storedWatcherIds(), id])]);
    if (journalKey) void startNativeRunJournal(journalKey);
    return () => {
      if (journalKey) void stopNativeRunJournal();
      liveWatchers.delete(id);
      storeWatcherIds(storedWatcherIds().filter((x) => x !== id));
      void BackgroundGeolocation.removeWatcher({ id });
    };
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    onError("unsupported");
    return () => undefined;
  }
  const watchId = navigator.geolocation.watchPosition(
    (p) => onFix(withAltitude({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, t: p.timestamp || Date.now() }, p.coords.altitude, p.coords.altitudeAccuracy)),
    (err) => onError(err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.TIMEOUT ? "timeout" : "unavailable"),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
  );
  return () => navigator.geolocation.clearWatch(watchId);
}

/** Keep the screen awake while recording in the browser, where supported (optional; drains the battery). */
export async function keepScreenOn(): Promise<(() => void) | null> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
    if (!nav.wakeLock) return null;
    const lock = await nav.wakeLock.request("screen");
    return () => void lock.release();
  } catch {
    return null;
  }
}
