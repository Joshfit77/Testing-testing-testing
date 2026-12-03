/**
 * The player draws at the screen's own pixel density, up to 3x, and steps down once to 2x on a device that cannot keep
 * up (Phase 3 §9, docs/animation/PERFORMANCE.md). "Cannot keep up" has to mean the drawing itself. Measured in the app,
 * one long pause that had nothing to do with drawing (a forced memory clean-up) was enough for the first version of
 * this rule to give up sharpness for the rest of the visit, so the rule now asks for half a second of slow frames in a
 * row, and a pause counts as a tenth of a second at most.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountExerciseMotion } from "@/lib/exercise-motion";

/** A 2D context that accepts every call and draws nothing (jsdom has no canvas of its own). */
const blank = new Proxy(
  {},
  {
    get: (_t, prop) => {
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

let queued: FrameRequestCallback[];
let now: number;
/** How long each draw appears to take, as the player's own clock sees it. */
let drawTakesMs: number;

/** Show `n` frames, each `gapMs` after the one before. */
function frames(n: number, gapMs = 16.7) {
  for (let i = 0; i < n; i++) {
    const due = queued;
    queued = [];
    now += gapMs;
    for (const cb of due) cb(now);
  }
}

beforeEach(() => {
  queued = [];
  now = 1000;
  drawTakesMs = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => blank) as unknown as HTMLCanvasElement["getContext"]);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => queued.push(cb));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    queued = [];
  });
  // The player times its own draw with two readings of the clock, one before and one after: each reading moves the
  // clock on by the time a draw is to appear to take.
  let reading = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (reading += drawTakesMs));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function mount(density = 3) {
  vi.stubGlobal("devicePixelRatio", density);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const ctrl = mountExerciseMotion(host, "back-squat", { autoplay: true, reducedMotion: false });
  const wrap = host.querySelector<HTMLElement>("[data-exercise-motion]")!;
  const picture = host.querySelector<HTMLCanvasElement>("canvas[data-motion-canvas]")!;
  // jsdom lays nothing out, so the picture is 1 x 1 CSS pixels: its width in real pixels is the density in use.
  const density_ = () => picture.width;
  const quality = () => wrap.getAttribute("data-quality") ?? "full";
  return { host, ctrl, density: density_, quality };
}

describe("the player's step down from 3x to 2x sharpness", () => {
  it("does not happen at a steady 60 frames a second", () => {
    const p = mount();
    expect(p.density()).toBe(3);
    frames(600);
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    p.ctrl.destroy();
  });

  it("does not happen at a steady 50 frames a second", () => {
    const p = mount();
    frames(600, 20);
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    p.ctrl.destroy();
  });

  it("does not happen because of one long pause, however long", () => {
    const p = mount();
    frames(120);
    frames(1, 2000); // the page was busy with something else for two seconds
    frames(300);
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    p.ctrl.destroy();
  });

  it("does not happen because of the odd pause now and then", () => {
    const p = mount();
    frames(90);
    for (let i = 0; i < 8; i++) {
      frames(1, 300);
      frames(59);
    }
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    p.ctrl.destroy();
  });

  it("does not count a slow start while the page is still loading", () => {
    const p = mount();
    frames(20, 80);
    frames(400);
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    p.ctrl.destroy();
  });

  it("happens once frames have stayed slow for half a second after the first second", () => {
    const p = mount();
    frames(85, 33.4);
    // 60 frames of warming up and 25 slow ones: not yet.
    expect([p.quality(), p.density()]).toEqual(["full", 3]);
    frames(10, 33.4);
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    // Once only: it never goes lower, and it does not go back up.
    frames(600, 33.4);
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    frames(600);
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    p.ctrl.destroy();
  });

  it("happens when every other frame is missed", () => {
    const p = mount();
    for (let i = 0; i < 100; i++) {
      frames(1, 16.7);
      frames(1, 33.4);
    }
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    p.ctrl.destroy();
  });

  it("happens when the drawing calls themselves stay slow, even if frames arrive on time", () => {
    const p = mount();
    drawTakesMs = 15;
    frames(85);
    expect(p.quality()).toBe("full");
    frames(10);
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    p.ctrl.destroy();
  });

  it("counts slow frames afresh when playing starts again", () => {
    const p = mount();
    frames(80, 33.4); // 20 slow frames counted
    p.host.querySelector<HTMLButtonElement>('[aria-label="Pause demonstration"]')!.click();
    p.host.querySelector<HTMLButtonElement>('[aria-label="Play demonstration"]')!.click();
    frames(20, 33.4);
    // 20 before the pause and 20 after are not 30 in a row.
    expect(p.quality()).toBe("full");
    frames(15, 33.4);
    expect([p.quality(), p.density()]).toEqual(["reduced", 2]);
    p.ctrl.destroy();
  });

  it("never happens on a screen that is 2x to begin with", () => {
    const p = mount(2);
    expect(p.density()).toBe(2);
    frames(400, 50);
    expect([p.quality(), p.density()]).toEqual(["full", 2]);
    p.ctrl.destroy();
  });
});
