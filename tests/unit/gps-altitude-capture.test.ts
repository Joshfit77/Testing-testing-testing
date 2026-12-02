import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addFix, elevationSummary, startTrack, type GpsFix, type TrackState } from "@/lib/domain/gps-track";
import { flushJournal, journalFix, replayJournal, resetJournalForTests } from "@/lib/run/fix-journal";

/**
 * Altitude is read with each fix when the device gives one (finding R4), is carried through the fix journal, and is
 * simply absent when the device gives none, so a recording made without altitude is exactly what it was before. The
 * Capacitor bridge is a stand-in; what a real phone reports was not measured here.
 */
const { cap, bg } = vi.hoisted(() => ({
  cap: { isNativePlatform: vi.fn(() => false), isPluginAvailable: vi.fn(() => false), getPlatform: vi.fn(() => "web") },
  bg: { addWatcher: vi.fn(), removeWatcher: vi.fn(async () => undefined), openSettings: vi.fn(async () => undefined) },
}));
vi.mock("@capacitor/core", () => ({ Capacitor: cap, registerPlugin: () => bg }));
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: { checkPermissions: vi.fn(async () => ({ display: "granted" })), requestPermissions: vi.fn() } }));

const { locationSourceLabel, watchLocation } = await import("@/lib/native/location");

type BgLocation = { latitude: number; longitude: number; accuracy: number; time: number | null; altitude?: number | null; altitudeAccuracy?: number | null };

beforeEach(() => {
  vi.clearAllMocks();
  cap.isNativePlatform.mockReturnValue(false);
  cap.isPluginAvailable.mockReturnValue(false);
  cap.getPlatform.mockReturnValue("web");
  localStorage.clear();
  resetJournalForTests();
});
afterEach(() => vi.unstubAllGlobals());

describe("reading altitude with each fix", () => {
  it("in the phone app: altitude and its accuracy when the plugin reports them, nothing extra when it does not", async () => {
    cap.isNativePlatform.mockReturnValue(true);
    cap.isPluginAvailable.mockReturnValue(true);
    cap.getPlatform.mockReturnValue("ios");
    let deliver: (location?: BgLocation) => void = () => undefined;
    bg.addWatcher.mockImplementation(async (_opts: unknown, cb: (location?: BgLocation) => void) => {
      deliver = cb;
      return "w1";
    });
    const onFix = vi.fn();
    await watchLocation(onFix, vi.fn());
    deliver({ latitude: 40, longitude: -75, accuracy: 6, time: 1_700_000_000_000, altitude: 131.4, altitudeAccuracy: 3.2 });
    expect(onFix).toHaveBeenLastCalledWith({ lat: 40, lng: -75, accuracy: 6, t: 1_700_000_000_000, alt: 131.4, altAcc: 3.2 });
    // Altitude without a stated accuracy is kept as that: it is never used for elevation (there is no way to judge it).
    deliver({ latitude: 40, longitude: -75, accuracy: 6, time: 1_700_000_001_000, altitude: 131.9, altitudeAccuracy: null });
    expect(Object.keys(onFix.mock.calls[1]![0]).sort()).toEqual(["accuracy", "alt", "lat", "lng", "t"]);
    // No altitude at all: the fix has exactly the four fields it always had.
    deliver({ latitude: 40, longitude: -75, accuracy: 6, time: 1_700_000_002_000, altitude: null, altitudeAccuracy: null });
    deliver({ latitude: 40, longitude: -75, accuracy: 6, time: 1_700_000_003_000 });
    for (const call of onFix.mock.calls.slice(2)) expect(Object.keys(call[0]).sort()).toEqual(["accuracy", "lat", "lng", "t"]);
    // A reading that is not a number (NaN from a bad sensor) is dropped, not passed on.
    deliver({ latitude: 40, longitude: -75, accuracy: 6, time: 1_700_000_004_000, altitude: Number.NaN, altitudeAccuracy: 3 });
    expect(Object.keys(onFix.mock.calls.at(-1)![0]).sort()).toEqual(["accuracy", "lat", "lng", "t"]);
  });

  it("in a browser: from the position's coordinates, with the same rules", async () => {
    let success: (p: GeolocationPosition) => void = () => undefined;
    vi.stubGlobal("navigator", {
      ...navigator,
      geolocation: {
        watchPosition: (ok: (p: GeolocationPosition) => void) => {
          success = ok;
          return 1;
        },
        clearWatch: vi.fn(),
      },
    });
    const onFix = vi.fn();
    await watchLocation(onFix, vi.fn());
    const position = (altitude: number | null, altitudeAccuracy: number | null) => ({ coords: { latitude: 40, longitude: -75, accuracy: 8, altitude, altitudeAccuracy }, timestamp: 1_700_000_000_000 }) as GeolocationPosition;
    success(position(52.5, 6));
    expect(onFix).toHaveBeenLastCalledWith({ lat: 40, lng: -75, accuracy: 8, t: 1_700_000_000_000, alt: 52.5, altAcc: 6 });
    // Chrome on Android often gives an altitude with no accuracy, and many desktops give neither.
    success(position(52.5, null));
    expect(onFix).toHaveBeenLastCalledWith({ lat: 40, lng: -75, accuracy: 8, t: 1_700_000_000_000, alt: 52.5 });
    success(position(null, null));
    expect(Object.keys(onFix.mock.calls.at(-1)![0]).sort()).toEqual(["accuracy", "lat", "lng", "t"]);
    // An accuracy of 0 is "unknown" in practice, not "perfect".
    success(position(52.5, 0));
    expect(onFix.mock.calls.at(-1)![0]).not.toHaveProperty("altAcc");
  });
});

describe("altitude in the fix journal", () => {
  const KEY = "run.recording.user-1";
  const T0 = Date.UTC(2026, 11, 1, 7, 0, 0);
  const fixAt = (i: number, withAltitude: boolean): GpsFix => ({ lat: 40 + (i * 3) / 111_195, lng: -75, accuracy: 5, t: T0 + 1000 + i * 1000, ...(withAltitude ? { alt: 100 + i * 0.2, altAcc: 4 } : {}) });

  it("fixes journalled with altitude come back with it, so a recovered recording keeps its elevation", () => {
    const track: TrackState = startTrack({ id: "r1", kind: "run", unit: "km", now: T0 });
    for (let i = 0; i < 120; i++) journalFix(KEY, fixAt(i, true), T0 + i * 1000);
    flushJournal();
    resetJournalForTests(); // the app was closed: only what is on the device is left
    const stored = JSON.parse(localStorage.getItem("run.fixjournal.0")!) as number[][];
    expect(stored[0]).toEqual([40, -75, 5, T0 + 1000, 100, 4]);
    const recovered = replayJournal(KEY, track);
    // 119 s at 0.2 m/s is 23.8 m of climb; smoothing lags it by about 2 m (10 s at 0.2 m/s).
    const e = elevationSummary(recovered)!;
    expect(e.gainM).toBeGreaterThanOrEqual(20);
    expect(e.gainM).toBeLessThanOrEqual(24);
    expect(e.samples).toBe(120);
  });

  it("a journal written before altitude was read (four fields a fix) still replays, with no elevation", () => {
    const rows = Array.from({ length: 60 }, (_, i) => [40 + (i * 3) / 111_195, -75, 5, T0 + 1000 + i * 1000]);
    localStorage.setItem("run.fixjournal", JSON.stringify({ v: 2, key: KEY, first: 0, last: 0 }));
    localStorage.setItem("run.fixjournal.0", JSON.stringify(rows));
    const recovered = replayJournal(KEY, startTrack({ id: "r1", kind: "run", unit: "km", now: T0 }));
    expect(recovered.distanceM).toBeGreaterThan(160);
    expect(elevationSummary(recovered)).toBeNull();
    // And a fix without altitude is journalled as the same four fields as before.
    resetJournalForTests();
    localStorage.clear();
    journalFix(KEY, fixAt(0, false), T0);
    flushJournal();
    expect(JSON.parse(localStorage.getItem("run.fixjournal.0")!)).toEqual([[40, -75, 5, T0 + 1000]]);
  });

  it("a track saved before altitude was read keeps recording when continued (no elevation state to begin with)", () => {
    let old = startTrack({ id: "r1", kind: "run", unit: "km", now: T0 });
    delete (old as Partial<TrackState>).elevation;
    for (let i = 0; i < 40; i++) old = addFix(old, fixAt(i, true)).state;
    expect(old.elevation?.used).toBe(40);
    expect(old.distanceM).toBeGreaterThan(100);
  });
});

describe("what the recorder says about its location source", () => {
  it("in the phone app: what it is built to do, with no claim that it was tested and no engineering note", () => {
    cap.isNativePlatform.mockReturnValue(true);
    cap.isPluginAvailable.mockReturnValue(true);
    expect(locationSourceLabel()).toBe("Phone GPS (built to keep recording with the screen locked)");
    expect(locationSourceLabel()).not.toMatch(/verified|tested|being prepared/i);
  });

  it("in a browser: keep the screen open", () => {
    expect(locationSourceLabel()).toBe("Browser location (keep this screen open)");
  });
});
