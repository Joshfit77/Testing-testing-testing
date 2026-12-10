/**
 * The stage behind the athlete (the pool of light, the floor's glow and the floor line) is the same in every frame of a
 * demonstration. While a demonstration plays it is painted once into a spare canvas and copied in at the start of each
 * frame; measured in Chromium, painting it afresh was about a quarter of a frame's cost (docs/animation/PERFORMANCE.md).
 *
 * These tests hold the rules that keep that safe: the copy is used only while frames follow one another, it is repainted
 * when the picture's size changes, a device that cannot make the spare canvas still gets the stage, and the memory is
 * given back the moment playback stops. That the copy is the same pixels is proved in a real browser by
 * `node scripts/exercise-review/measure-draw-cost.mjs --check-stage`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  compileMotion,
  createStageCache,
  evaluate,
  fitCamera,
  getMotion,
  motionBounds,
  mountExerciseMotion,
  releaseStageCache,
  renderFrame,
} from "@/lib/exercise-motion";

/** A stand-in 2D context that remembers which drawing calls it received (jsdom has no canvas of its own). */
interface Recorder {
  ctx: CanvasRenderingContext2D;
  calls: string[];
}
const recorders = new Map<HTMLCanvasElement, Recorder>();
function recorderFor(canvas: HTMLCanvasElement): Recorder {
  let r = recorders.get(canvas);
  if (r) return r;
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "canvas") return canvas;
        if (prop === "measureText") return () => ({ width: 10 });
        if (prop === "createLinearGradient" || prop === "createRadialGradient")
          return () => {
            calls.push(String(prop));
            return { addColorStop: () => {} };
          };
        if (prop === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        if (prop === "getLineDash") return () => [];
        if (prop === "isPointInPath") return () => false;
        return (...args: unknown[]) => {
          calls.push(prop === "drawImage" && args[0] instanceof HTMLCanvasElement ? "drawImage:canvas" : String(prop));
        };
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  r = { ctx, calls };
  recorders.set(canvas, r);
  return r;
}

let getContext: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  recorders.clear();
  getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return recorderFor(this).ctx;
  } as unknown as HTMLCanvasElement["getContext"]);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const count = (calls: string[], name: string) => calls.filter((c) => c === name).length;

function scene(w = 390, h = 468, dpr = 2) {
  const def = getMotion("back-squat");
  const compiled = compileMotion(def);
  const canvas = document.createElement("canvas");
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const main = recorderFor(canvas);
  const cam = fitCamera(motionBounds(compiled), w, h, dpr, def.mirror);
  const frame = (k: number) => evaluate(compiled, (compiled.duration * k) / 8);
  return { def, canvas, main, cam, frame };
}

describe("the stage kept between frames", () => {
  it("is not used for a single still: the stage is painted directly", () => {
    const { main, cam, frame, def } = scene();
    renderFrame(main.ctx, frame(0), cam, { floor: def.floor });
    expect(count(main.calls, "createRadialGradient")).toBeGreaterThanOrEqual(1);
    expect(count(main.calls, "drawImage:canvas")).toBe(0);
    // Only the picture's own canvas exists.
    expect(recorders.size).toBe(1);
  });

  it("is painted once, then copied in at the start of every frame", () => {
    const { main, cam, frame, def, canvas } = scene();
    const stage = createStageCache();
    renderFrame(main.ctx, frame(0), cam, { floor: def.floor, stage });
    expect(stage.canvas).not.toBeNull();
    expect(stage.canvas).not.toBe(canvas);
    expect([stage.canvas!.width, stage.canvas!.height]).toEqual([canvas.width, canvas.height]);
    const kept = recorders.get(stage.canvas!)!;
    const paintedOnce = kept.calls.length;
    expect(count(kept.calls, "createRadialGradient")).toBe(1);
    expect(count(kept.calls, "fillRect")).toBeGreaterThanOrEqual(1);
    expect(count(main.calls, "drawImage:canvas")).toBe(1);

    for (let k = 1; k <= 5; k++) renderFrame(main.ctx, frame(k), cam, { floor: def.floor, stage });
    // Five more frames: five more copies, and the kept stage was not painted again.
    expect(count(main.calls, "drawImage:canvas")).toBe(6);
    expect(kept.calls.length).toBe(paintedOnce);
  });

  it("costs the picture's own canvas nothing but the copy: the full-size gradient is not painted on it", () => {
    const direct = scene();
    renderFrame(direct.main.ctx, direct.frame(2), direct.cam, { floor: direct.def.floor });
    const kept = scene();
    const stage = createStageCache();
    renderFrame(kept.main.ctx, kept.frame(2), kept.cam, { floor: kept.def.floor, stage });
    // The athlete and the equipment are drawn the same way; only the stage's own gradients and rectangles moved.
    expect(count(kept.main.calls, "createRadialGradient")).toBe(count(direct.main.calls, "createRadialGradient") - 1);
    expect(count(kept.main.calls, "fillRect")).toBeLessThan(count(direct.main.calls, "fillRect"));
    expect(count(kept.main.calls, "fill")).toBe(count(direct.main.calls, "fill"));
  });

  it("still draws the moving floor marks every frame, over the kept stage", () => {
    const { main, cam, frame, def } = scene();
    const stage = createStageCache();
    renderFrame(main.ctx, frame(0), cam, { floor: def.floor, stage });
    const afterFirst = count(main.calls, "stroke");
    expect(afterFirst).toBeGreaterThan(0);
    const copyAt = main.calls.indexOf("drawImage:canvas");
    expect(main.calls.indexOf("stroke")).toBeGreaterThan(copyAt);
  });

  it("is repainted when the picture changes size, and reuses the same spare canvas", () => {
    const a = scene(390, 468, 3);
    const stage = createStageCache();
    renderFrame(a.main.ctx, a.frame(0), a.cam, { floor: a.def.floor, stage });
    const spare = stage.canvas!;
    const first = recorders.get(spare)!.calls.length;
    // The player steps its pixel density down from 3x to 2x: same canvas element, new size, new camera.
    a.canvas.width = 390 * 2;
    a.canvas.height = 468 * 2;
    const cam2 = fitCamera(motionBounds(compileMotion(a.def)), 390, 468, 2, a.def.mirror);
    renderFrame(a.main.ctx, a.frame(1), cam2, { floor: a.def.floor, stage });
    expect(stage.canvas).toBe(spare);
    expect([spare.width, spare.height]).toEqual([780, 936]);
    expect(recorders.get(spare)!.calls.length).toBeGreaterThan(first);
  });

  it("falls back to painting the stage directly where a spare canvas cannot be made", () => {
    const { main, cam, frame, def, canvas } = scene();
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      return this === canvas ? recorderFor(this).ctx : null;
    } as unknown as HTMLCanvasElement["getContext"]);
    const stage = createStageCache();
    expect(() => renderFrame(main.ctx, frame(0), cam, { floor: def.floor, stage })).not.toThrow();
    expect(count(main.calls, "createRadialGradient")).toBeGreaterThanOrEqual(1);
    expect(count(main.calls, "drawImage:canvas")).toBe(0);
    expect(stage.key).toBe("");
  });

  it("gives its memory back when released", () => {
    const { main, cam, frame, def } = scene();
    const stage = createStageCache();
    renderFrame(main.ctx, frame(0), cam, { floor: def.floor, stage });
    const spare = stage.canvas!;
    expect(spare.width).toBeGreaterThan(0);
    releaseStageCache(stage);
    // An emptied canvas holds no pixels, whether or not it has been collected yet.
    expect([spare.width, spare.height]).toEqual([0, 0]);
    expect(stage.canvas).toBeNull();
    expect(stage.key).toBe("");
    // Releasing twice, or releasing one never used, is harmless.
    expect(() => releaseStageCache(stage)).not.toThrow();
    expect(() => releaseStageCache(createStageCache())).not.toThrow();
  });
});

describe("the player holds the kept stage only while it is playing", () => {
  let frames: FrameRequestCallback[];
  let now: number;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const due = frames;
      frames = [];
      now += 16;
      for (const cb of due) cb(now);
    }
  };
  /** Canvases other than the picture's own that currently hold pixels. */
  const spareCanvases = (picture: HTMLCanvasElement) => [...recorders.keys()].filter((c) => c !== picture && c.width > 0 && c.height > 0);

  beforeEach(() => {
    frames = [];
    now = 1000;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
      frames = [];
    });
  });

  function mount() {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const ctrl = mountExerciseMotion(host, "back-squat", { autoplay: true, reducedMotion: false });
    const picture = host.querySelector<HTMLCanvasElement>("canvas[data-motion-canvas]")!;
    return { host, ctrl, picture };
  }

  it("makes it on the first playing frame, not before", () => {
    const { ctrl, picture } = mount();
    expect(ctrl.playing).toBe(true);
    // Mounted and drawn once, but no frame has followed another yet.
    expect(spareCanvases(picture)).toHaveLength(0);
    tick(3);
    expect(spareCanvases(picture)).toHaveLength(1);
    expect(count(recorders.get(picture)!.calls, "drawImage:canvas")).toBe(3);
    ctrl.destroy();
  });

  it("gives it back on pause, makes it again on play, and gives it back when the player is removed", () => {
    const { host, ctrl, picture } = mount();
    tick(2);
    expect(spareCanvases(picture)).toHaveLength(1);

    host.querySelector<HTMLButtonElement>('[aria-label="Pause demonstration"]')!.click();
    expect(ctrl.playing).toBe(false);
    expect(spareCanvases(picture)).toHaveLength(0);

    // Scrubbing while paused draws single frames: the stage is painted directly and nothing is kept.
    const before = count(recorders.get(picture)!.calls, "drawImage:canvas");
    const bar = host.querySelector<HTMLInputElement>('input[aria-label="Position in the movement"]')!;
    bar.value = "400";
    bar.dispatchEvent(new Event("input"));
    expect(count(recorders.get(picture)!.calls, "drawImage:canvas")).toBe(before);
    expect(spareCanvases(picture)).toHaveLength(0);

    host.querySelector<HTMLButtonElement>('[aria-label="Play demonstration"]')!.click();
    tick(2);
    expect(spareCanvases(picture)).toHaveLength(1);

    ctrl.destroy();
    expect(spareCanvases(picture)).toHaveLength(0);
  });

  it("gives it back when the page goes to the background", () => {
    const { ctrl, picture } = mount();
    tick(2);
    expect(spareCanvases(picture)).toHaveLength(1);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(spareCanvases(picture)).toHaveLength(0);
    hidden.mockRestore();
    ctrl.destroy();
  });
});
