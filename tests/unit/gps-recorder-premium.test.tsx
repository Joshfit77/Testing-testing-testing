import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GpsFix } from "@/lib/domain/gps-track";

/**
 * The recorder after the premium pass: one named signal state at a time, moving time and average pace that leave out
 * waiting and standing still, optional auto-pause remembered on the device, and the two estimates (calories, climb)
 * that appear only when there is something to base them on. Location and the server are stand-ins; the map is the
 * plain drawing here (the unit-test DOM has no WebGL).
 */
const { location, saveAction, router, confirm } = vi.hoisted(() => ({
  location: {
    watchLocation: vi.fn<(onFix: (fix: unknown) => void, onError: (e: string) => void) => Promise<() => void>>(),
    hasNativeBackgroundLocation: vi.fn(() => false),
    keepScreenOn: vi.fn(async () => null),
    locationSourceLabel: vi.fn(() => "Browser location (keep this screen open)"),
    canOpenLocationSettings: vi.fn(() => false),
    openLocationSettings: vi.fn(async () => undefined),
    browserLocationPermission: vi.fn(async () => "prompt" as const),
  },
  saveAction: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
  confirm: vi.fn(async (_options?: unknown) => true),
}));
vi.mock("@/lib/native/location", () => location);
vi.mock("@/server/actions/gps-activities", () => ({ saveGpsActivityAction: (input: unknown) => saveAction(input) }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/ui/confirm", () => ({ confirmDialog: (options: unknown) => confirm(options) }));

const { GpsRecorder } = await import("@/components/run/gps-recorder");
const live = await import("@/lib/run/live-recording");

const USER = "11111111-2222-4333-8444-555555555555";
const KEY = `run.recording.${USER}`;
const M = 111_195;
const props = { userId: USER, units: "metric" as const, initialKind: "run" as const, guided: null };

async function startRecording(extra: Partial<Parameters<typeof GpsRecorder>[0]> = {}) {
  let onFix: ((fix: GpsFix) => void) | null = null;
  let onError: ((e: string) => void) | null = null;
  location.watchLocation.mockImplementation(async (fix, err) => {
    onFix = fix as (f: GpsFix) => void;
    onError = err;
    return () => undefined;
  });
  render(<GpsRecorder {...props} {...extra} />);
  fireEvent.click(await screen.findByTestId("gps-start"));
  await waitFor(() => expect(location.watchLocation).toHaveBeenCalledTimes(1));
  return { fix: (f: GpsFix) => act(() => onFix!(f)), error: (e: string) => act(() => onError!(e)) };
}

/** `n` fixes a second apart heading north at `speed` m/s from `startM`, with an optional altitude reading on each. */
function move(fix: (f: GpsFix) => void, t0: number, n: number, opts: { startM?: number; speed?: number; alt?: (i: number) => number; altAcc?: number } = {}) {
  for (let i = 0; i < n; i++) {
    fix({ lat: 40 + ((opts.startM ?? 0) + i * (opts.speed ?? 3)) / M, lng: -75, accuracy: 5, t: t0 + i * 1000, ...(opts.alt ? { alt: opts.alt(i), altAcc: opts.altAcc ?? 4 } : {}) });
  }
}

const toSeconds = (hms: string) => hms.split(":").reduce((s, p) => s * 60 + Number(p), 0);

beforeEach(() => {
  live.stopKept();
  localStorage.clear();
  vi.clearAllMocks();
  location.hasNativeBackgroundLocation.mockReturnValue(false);
  location.canOpenLocationSettings.mockReturnValue(false);
  if (typeof globalThis.crypto?.randomUUID !== "function") vi.stubGlobal("crypto", { ...globalThis.crypto, randomUUID: () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" });
});

describe("signal states, each in words", () => {
  it("no fix yet, then weak, then good", async () => {
    const { fix } = await startRecording();
    const badge = () => screen.getByTestId("gps-accuracy");
    expect(badge()).toHaveTextContent("No GPS fix yet");
    expect(badge()).toHaveAttribute("data-signal", "acquiring");
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Waiting for GPS");
    const t0 = Date.now();
    fix({ lat: 40, lng: -75, accuracy: 60, t: t0 });
    expect(badge()).toHaveTextContent("GPS weak ±60 m");
    expect(badge()).toHaveAttribute("data-signal", "weak");
    move(fix, t0 + 1000, 3);
    expect(badge()).toHaveTextContent("GPS good ±5 m");
    expect(badge()).toHaveAttribute("data-signal", "good");
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Recording");
    // Each state has its own icon as well as its own words.
    expect(badge().querySelector("svg")).not.toBeNull();
  });

  it("permission denied says so in the signal badge too, and offers Settings in the app while still on the recording screen", async () => {
    location.canOpenLocationSettings.mockReturnValue(true);
    const { error } = await startRecording();
    error("denied");
    await waitFor(() => expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("Location is off"));
    expect(screen.getByTestId("gps-accuracy")).toHaveAttribute("data-signal", "denied");
    expect(screen.getByText(/Location permission is off for this app/)).toBeInTheDocument();
    // The "waiting for a fix" line would be wrong here: nothing is coming until permission is given.
    expect(screen.queryByText(/Waiting for a good GPS fix/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(location.openLocationSettings).toHaveBeenCalledTimes(1);
  });

  it("a browser without location says there is none on this device", async () => {
    const { error } = await startRecording();
    error("unsupported");
    await waitFor(() => expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("No location on this device"));
    expect(screen.getByTestId("gps-accuracy")).toHaveAttribute("data-signal", "unavailable");
  });

  describe("over time", () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it("15 s without a fix is 'GPS lost', said in the badge and in a line that explains what happens to the numbers", async () => {
      const { fix } = await startRecording();
      move(fix, Date.now(), 5);
      expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("GPS good ±5 m");
      await act(() => vi.advanceTimersByTimeAsync(22_000));
      expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("GPS lost");
      expect(screen.getByTestId("gps-accuracy")).toHaveAttribute("data-signal", "lost");
      expect(screen.getByTestId("gps-lost")).toHaveTextContent("no distance or moving time is added until the signal returns");
      // Moving time stood still through the gap; elapsed time did not.
      expect(toSeconds(screen.getByTestId("gps-moving").textContent!)).toBe(4);
      expect(toSeconds(screen.getByTestId("gps-elapsed").textContent!)).toBeGreaterThanOrEqual(20);
    });

    it("paused, then finding the signal again after Resume (not 'lost')", async () => {
      const { fix } = await startRecording();
      move(fix, Date.now(), 5);
      fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      await waitFor(() => expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("GPS paused"));
      expect(screen.getByTestId("gps-accuracy")).toHaveAttribute("data-signal", "paused");
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      await waitFor(() => expect(screen.getByTestId("gps-accuracy")).toHaveTextContent("Finding GPS again"));
      expect(screen.queryByTestId("gps-lost")).toBeNull();
      expect(screen.getByTestId("gps-finding-again")).toBeInTheDocument();
    });
  });
});

describe("moving time and average pace on screen", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it("waiting for the first fix is not moving time, and the average pace has no value until there is movement", async () => {
    const { fix } = await startRecording();
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(toSeconds(screen.getByTestId("gps-elapsed").textContent!)).toBeGreaterThanOrEqual(11);
    expect(screen.getByTestId("gps-moving")).toHaveTextContent("0:00:00");
    expect(screen.getByTestId("gps-avg-pace")).toHaveTextContent("—");
    // 31 fixes at 3 m/s: 30 s of moving time and 90 m, so 5:33 /km. Counting the 12 s wait it would read 7:47.
    move(fix, Date.now(), 31);
    expect(screen.getByTestId("gps-moving")).toHaveTextContent("0:00:30");
    const pace = screen.getByTestId("gps-avg-pace").textContent!;
    expect(pace).toMatch(/^5:[23]\d \/km$/);
  });
});

describe("auto-pause", () => {
  it("is off by default, says so, and is remembered on this device once turned on", async () => {
    const first = render(<GpsRecorder {...props} />);
    const box = await screen.findByTestId("gps-auto-pause");
    const toggle = within(box).getByRole("switch", { name: /Auto-pause/ });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(box).toHaveTextContent("Off.");
    expect(localStorage.getItem("run.autoPause")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(box).toHaveTextContent("On: the clock stops after about 5 seconds standing still");
    expect(localStorage.getItem("run.autoPause")).toBe("1");
    first.unmount();
    // The next visit starts with it on.
    render(<GpsRecorder {...props} />);
    await waitFor(() => expect(within(screen.getByTestId("gps-auto-pause")).getByRole("switch")).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(within(screen.getByTestId("gps-auto-pause")).getByRole("switch"));
    expect(localStorage.getItem("run.autoPause")).toBeNull();
  });

  it("off: standing still keeps the status at Recording", async () => {
    const { fix } = await startRecording();
    const t0 = Date.now();
    move(fix, t0, 20);
    move(fix, t0 + 20_000, 30, { startM: 57, speed: 0 });
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Recording");
    expect(screen.queryByTestId("gps-auto-paused")).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!).track.autoPause).toBe(false);
  });

  it("on: standing still shows Auto-paused with what it means, and moving again shows Recording", async () => {
    localStorage.setItem("run.autoPause", "1");
    render(<GpsRecorder {...props} />);
    await waitFor(() => expect(within(screen.getByTestId("gps-auto-pause")).getByRole("switch")).toHaveAttribute("aria-checked", "true"));
    let onFix: ((fix: GpsFix) => void) | null = null;
    location.watchLocation.mockImplementation(async (f) => {
      onFix = f as (x: GpsFix) => void;
      return () => undefined;
    });
    fireEvent.click(screen.getByTestId("gps-start"));
    await waitFor(() => expect(location.watchLocation).toHaveBeenCalledTimes(1));
    const fix = (f: GpsFix) => act(() => onFix!(f));
    const t0 = Date.now();
    move(fix, t0, 20);
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Recording");
    move(fix, t0 + 20_000, 30, { startM: 57, speed: 0 });
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Auto-paused");
    expect(screen.getByTestId("gps-auto-paused")).toHaveTextContent("you're standing still. The clock starts again when you move. The GPS stays on.");
    // Still recording as far as the buttons go: Pause and Finish, not Resume.
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    const distanceStill = screen.getByTestId("gps-distance").textContent;
    move(fix, t0 + 50_000, 15, { startM: 57 });
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Recording");
    expect(screen.queryByTestId("gps-auto-paused")).toBeNull();
    expect(screen.getByTestId("gps-distance").textContent).not.toBe(distanceStill);
  });

  it("can be switched while recording, and the recording follows at once", async () => {
    const { fix } = await startRecording();
    const t0 = Date.now();
    move(fix, t0, 20);
    const toggle = within(screen.getByTestId("gps-auto-pause")).getByRole("switch");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("run.autoPause")).toBe("1");
    move(fix, t0 + 20_000, 30, { startM: 57, speed: 0 });
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Auto-paused");
    // Switching it off while auto-paused starts the clock again.
    fireEvent.click(toggle);
    expect(screen.getByTestId("gps-status")).toHaveTextContent("Recording");
    expect(localStorage.getItem("run.autoPause")).toBeNull();
  });
});

describe("estimates appear only with something to base them on", () => {
  async function finishAndSave() {
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    await screen.findByTestId("gps-review");
    saveAction.mockResolvedValueOnce({ ok: true, id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", message: "Saved." });
    fireEvent.click(screen.getByTestId("gps-save"));
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(1));
    return saveAction.mock.calls[0]![0] as { gpsQuality: Record<string, unknown>; movingS: number; elapsedS: number; distanceM: number };
  }

  it("no weight on record and no altitude: no calorie figure, no climb, and nothing about elevation is saved", async () => {
    const { fix } = await startRecording();
    move(fix, Date.now(), 60);
    expect(screen.queryByTestId("gps-calories")).toBeNull();
    expect(screen.queryByTestId("gps-elevation")).toBeNull();
    const payload = await finishAndSave();
    expect(screen.queryByTestId("review-calories")).toBeNull();
    expect(screen.queryByTestId("review-climb")).toBeNull();
    expect(payload.gpsQuality).not.toHaveProperty("elevation");
  });

  it("with a logged weight the calories are shown as an estimate, live and on the review", async () => {
    const { fix } = await startRecording({ weightKg: 70 });
    // 334 fixes at 3 m/s: about 1 km, so about 70 kcal for 70 kg.
    move(fix, Date.now(), 334);
    const liveKcal = Number(screen.getByTestId("gps-calories").textContent!.replace(/[^\d]/g, ""));
    expect(liveKcal).toBeGreaterThanOrEqual(68);
    expect(liveKcal).toBeLessThanOrEqual(71);
    expect(screen.getByTestId("gps-calories").parentElement).toHaveTextContent("Calories (est.)");
    await finishAndSave();
    expect(screen.getByTestId("review-calories").parentElement).toHaveTextContent(/Calories\s*\(estimate\)/);
  });

  it("with altitude readings the device rates as accurate, the climb is shown as an estimate and saved with its basis", async () => {
    const { fix } = await startRecording();
    // 10 minutes climbing 0.1 m/s with readings rated ±4 m: about 60 m.
    move(fix, Date.now(), 601, { alt: (i) => 100 + i * 0.1, altAcc: 4 });
    expect(screen.getByTestId("gps-elevation").parentElement).toHaveTextContent("Climb (est.)");
    expect(screen.getByTestId("gps-elevation")).toHaveTextContent(/^5\d m$/);
    const payload = await finishAndSave();
    expect(screen.getByTestId("review-climb")).toHaveTextContent(/^5\d m$/);
    const elevation = payload.gpsQuality.elevation as { gainM: number; lossM: number; samples: number; coverage: number; accuracyM: number };
    expect(elevation.gainM).toBeGreaterThanOrEqual(56);
    expect(elevation.gainM).toBeLessThanOrEqual(61);
    expect(elevation).toMatchObject({ lossM: 0, coverage: 1, accuracyM: 4 });
  });

  it("altitude readings the device does not vouch for give no figure at all (never a zero)", async () => {
    const { fix } = await startRecording();
    move(fix, Date.now(), 301, { alt: (i) => 100 + i * 0.1, altAcc: 40 });
    expect(screen.queryByTestId("gps-elevation")).toBeNull();
    const payload = await finishAndSave();
    expect(screen.queryByTestId("review-climb")).toBeNull();
    expect(payload.gpsQuality).not.toHaveProperty("elevation");
  });

  it("the review says how much of the total time was not moving", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { fix } = await startRecording();
      // 20 s waiting for a fix, then 31 fixes a second apart (30 s of movement), with the clock moved on to match.
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      move(fix, Date.now(), 31);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      const payload = await finishAndSave();
      expect(payload.movingS).toBe(30);
      expect(payload.elapsedS).toBeGreaterThanOrEqual(50);
      expect(screen.getByTestId("review-not-moving")).toHaveTextContent(/Not moving for 0:00:\d\d \(waiting for GPS, pauses, standing still or no signal\)/);
    } finally {
      vi.useRealTimers();
    }
  });
});
