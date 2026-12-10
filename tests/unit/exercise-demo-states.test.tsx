/**
 * The demonstration player's states (Phase 3 §7): loading, a failed load with a way to retry, a device that cannot
 * draw, and the reduced-motion alternative. Each must say what is happening; none may leave a silent blank box.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountExerciseMotion } from "@/lib/exercise-motion";

const fakeContext = () =>
  new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return document.createElement("canvas");
        if (prop === "measureText") return () => ({ width: 10 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => ({ addColorStop: () => {} });
        if (prop === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        if (prop === "getLineDash") return () => [];
        if (prop === "isPointInPath") return () => false;
        return () => {};
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;

let getContext: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => fakeContext()) as unknown as HTMLCanvasElement["getContext"]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("@/lib/exercise-motion");
  vi.resetModules();
  document.body.innerHTML = "";
});

function mount(opts: Parameters<typeof mountExerciseMotion>[2] = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const ctrl = mountExerciseMotion(host, "back-squat", opts);
  return { host, ctrl, root: host.querySelector<HTMLElement>("[data-exercise-motion]")! };
}

describe("player: a device that cannot draw", () => {
  it("says so in the picture instead of showing a blank box", () => {
    getContext.mockReturnValue(null);
    const { host, ctrl, root } = mount({ autoplay: false });
    expect(ctrl.canDraw).toBe(false);
    expect(root).toHaveAttribute("data-motion-state", "error");
    const msg = host.querySelector("[data-motion-error]")!;
    expect(msg).toHaveAttribute("role", "status");
    expect(msg).toHaveTextContent("The animation can't be drawn on this device right now. Follow the written steps instead.");
    // It sits in the picture, not over the controls.
    expect(host.querySelector("[data-motion-stage]")!.contains(msg)).toBe(true);
  });

  it("has no message when the device can draw", () => {
    const { host, ctrl, root } = mount({ autoplay: false });
    expect(ctrl.canDraw).toBe(true);
    expect(root).toHaveAttribute("data-motion-state", "ready");
    expect(host.querySelector("[data-motion-error]")).toBeNull();
  });

  it("a still thumbnail never shows the message", () => {
    getContext.mockReturnValue(null);
    const { host } = mount({ still: true });
    expect(host.querySelector("[data-motion-error]")).toBeNull();
  });
});

describe("player: reduced motion", () => {
  it("starts paused on the key position, explains why, and plays when asked", () => {
    const { host, ctrl, root } = mount({ reducedMotion: true });
    expect(ctrl.reducedMotion).toBe(true);
    expect(ctrl.playing).toBe(false);
    expect(root).toHaveAttribute("data-reduced-motion", "true");
    expect(root).toHaveAttribute("data-playing", "false");
    // Paused on the motion's teaching position, not on an arbitrary first frame.
    expect(ctrl.phase).toBeGreaterThan(0);
    const note = host.querySelector("[data-motion-reduced-note]")!;
    expect(note).toHaveTextContent("Paused because Reduce Motion is on. Press play to watch, or drag the bar to step through the movement.");
    // The viewer can still step through by hand…
    const bar = host.querySelector<HTMLInputElement>('input[aria-label="Position in the movement"]')!;
    bar.value = "250";
    bar.dispatchEvent(new Event("input"));
    expect(ctrl.phase).toBeCloseTo(0.25, 2);
    expect(ctrl.playing).toBe(false);
    // …or choose to watch, after which the explanation goes away.
    host.querySelector<HTMLButtonElement>('[aria-label="Play demonstration"]')!.click();
    expect(ctrl.playing).toBe(true);
    expect(host.querySelector("[data-motion-reduced-note]")).toBeNull();
    ctrl.destroy();
  });

  it("shows no note when motion is not reduced, or when the player was never going to start by itself", () => {
    const a = mount({ reducedMotion: false });
    expect(a.root).toHaveAttribute("data-reduced-motion", "false");
    expect(a.host.querySelector("[data-motion-reduced-note]")).toBeNull();
    expect(a.ctrl.playing).toBe(true);
    a.ctrl.destroy();
    const b = mount({ reducedMotion: true, autoplay: false });
    expect(b.host.querySelector("[data-motion-reduced-note]")).toBeNull();
    const c = mount({ reducedMotion: true, controls: false });
    expect(c.host.querySelector("[data-motion-reduced-note]")).toBeNull();
    expect(c.ctrl.playing).toBe(false);
  });

  it("follows the device setting when not told otherwise", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("prefers-reduced-motion"), media: q, addEventListener() {}, removeEventListener() {} }));
    const { ctrl, host } = mount();
    expect(ctrl.reducedMotion).toBe(true);
    expect(ctrl.playing).toBe(false);
    expect(host.querySelector("[data-motion-reduced-note]")).not.toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("the 2D demonstration component: loading and failure", () => {
  // As in the other component tests: jsdom has no 2D canvas, so the player builds itself and draws nothing.
  beforeEach(() => {
    getContext.mockReturnValue(null);
  });

  it("shows loading, then the player", async () => {
    const { ExerciseIllustration } = await import("@/components/train/exercise-demo");
    render(<ExerciseIllustration slug="back-squat" name="Barbell Back Squat" autoplay={false} muscles={{ primary: ["quadriceps"], secondary: ["glutes"] }} />);
    const demo = screen.getByTestId("exercise-demo");
    expect(demo).toHaveAttribute("data-demo-state", "loading");
    expect(screen.getByTestId("demo-loading")).toHaveTextContent("Loading the demonstration…");
    await waitFor(() => expect(demo).toHaveAttribute("data-demo-state", "ready"));
    expect(screen.queryByTestId("demo-loading")).toBeNull();
    expect(screen.queryByTestId("demo-error")).toBeNull();
    expect(demo.querySelector("[data-exercise-motion]")).not.toBeNull();
  });

  it("says when the animation could not be loaded, keeps the written steps in play, and retries", async () => {
    vi.doMock("@/lib/exercise-motion", () => {
      throw new Error("offline");
    });
    const { ExerciseIllustration } = await import("@/components/train/exercise-demo");
    render(<ExerciseIllustration slug="back-squat" name="Barbell Back Squat" autoplay={false} muscles={{ primary: ["quadriceps"] }} />);
    const demo = screen.getByTestId("exercise-demo");
    await waitFor(() => expect(demo).toHaveAttribute("data-demo-state", "error"));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The demonstration could not be loaded");
    expect(alert).toHaveTextContent("The written steps, form cues and common mistakes still apply.");
    expect(demo.querySelector("[data-exercise-motion]")).toBeNull();
    expect(demo.querySelector("canvas")).toBeNull();
    // The connection comes back: "Try again" loads it, with nothing remembered from the failure.
    vi.doUnmock("@/lib/exercise-motion");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(demo).toHaveAttribute("data-demo-state", "ready"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(demo.querySelector("[data-exercise-motion]")).not.toBeNull();
  });

  it("a small demo without controls shows a quiet mark, not a paragraph", async () => {
    vi.doMock("@/lib/exercise-motion", () => {
      throw new Error("offline");
    });
    const { ExerciseIllustration } = await import("@/components/train/exercise-demo");
    render(<ExerciseIllustration slug="back-squat" name="Barbell Back Squat" controls={false} muscles={{ primary: ["quadriceps"] }} />);
    const demo = screen.getByTestId("exercise-demo");
    expect(screen.queryByTestId("demo-loading")).toBeNull();
    await waitFor(() => expect(demo).toHaveAttribute("data-demo-state", "error"));
    expect(screen.getByTestId("demo-error")).toHaveAttribute("aria-label", "Barbell Back Squat: the demonstration could not be loaded");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("a video that cannot be played", () => {
  const Fallback = () => <div data-testid="the-animation">animation</div>;

  it("gives way to the animation and says so when the clip fails", async () => {
    const { DemoVideo } = await import("@/components/train/demo-video");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    render(<DemoVideo src="https://media.example/squat.mp4" label="Squat" fallback={<Fallback />} />);
    expect(screen.getByTestId("demo-video")).toBeTruthy();
    expect(screen.queryByTestId("the-animation")).toBeNull();
    fireEvent.error(screen.getByTestId("demo-video"));
    await waitFor(() => expect(screen.getByTestId("demo-video-fallback")).toBeTruthy());
    expect(screen.getByRole("status").textContent).toContain("The video could not be played, so the animated demonstration is shown instead");
    expect(screen.getByTestId("the-animation")).toBeTruthy();
    expect(screen.queryByTestId("demo-video")).toBeNull();
  });

  it("notices a clip that had already failed before the page was listening", async () => {
    // The browser starts on the file as soon as it reads the tag; a blocked or missing file can fail before React
    // attaches its handler, and that error event is never repeated. The element still records the failure.
    const { DemoVideo } = await import("@/components/train/demo-video");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, "error", { configurable: true, get: () => ({ code: 4, message: "" }) });
    try {
      render(<DemoVideo src="https://media.example/gone.mp4" label="Squat" fallback={<Fallback />} />);
      await waitFor(() => expect(screen.getByTestId("demo-video-fallback")).toBeTruthy());
      expect(screen.getByTestId("the-animation")).toBeTruthy();
    } finally {
      delete (HTMLMediaElement.prototype as unknown as { error?: unknown }).error;
    }
  });

  it("without a fallback still says the video could not be played", async () => {
    const { DemoVideo } = await import("@/components/train/demo-video");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    render(<DemoVideo src="https://media.example/squat.mp4" label="Squat" />);
    fireEvent.error(screen.getByTestId("demo-video"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("The video could not be played. The written steps still apply."));
  });

  it("a clip that plays shows no message, and carries captions when it has them", async () => {
    const { DemoVideo } = await import("@/components/train/demo-video");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = render(<DemoVideo src="https://media.example/squat.mp4" label="Squat" captionsSrc="https://media.example/squat.vtt" fallback={<Fallback />} />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByTestId("demo-video-fallback")).toBeNull();
    expect(container.querySelector('track[kind="captions"]')?.getAttribute("src")).toBe("https://media.example/squat.vtt");
  });
});
