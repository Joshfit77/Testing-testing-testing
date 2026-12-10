/**
 * The exercise list's thumbnails (Phase 3 §9, docs/animation/PERFORMANCE.md). Measured before these rules: scrolling
 * the whole list left about 18 MB of thumbnail pixels held.
 *
 * - Nothing is drawn for a row until it is on screen, and a row that left before the engine arrived is skipped.
 * - A picture far off screen is given back, and drawn again when the row returns.
 * - Rows are drawn as they arrive. (Spreading them over later frames was measured and made scrolling worse.)
 */
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the browser's IntersectionObserver that the test drives by hand. */
class FakeObserver {
  static all: FakeObserver[] = [];
  targets = new Set<Element>();
  constructor(
    readonly cb: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {},
  ) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.add(el);
  }
  unobserve(el: Element) {
    this.targets.delete(el);
  }
  disconnect() {
    this.targets.clear();
  }
  fire(el: Element, isIntersecting: boolean) {
    if (!this.targets.has(el)) return;
    this.cb([{ target: el, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}
/** The observer that reports rows on screen, and the one with a margin that reports rows far away. */
const near = () => FakeObserver.all.find((o) => !o.options.rootMargin)!;
const far = () => FakeObserver.all.find((o) => o.options.rootMargin)!;

let drawn: string[];

/** Let the engine's download and the muscle lookup finish; the row is drawn as soon as they have. */
async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  FakeObserver.all = [];
  drawn = [];
  vi.resetModules();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.doMock("@/lib/exercise-motion", () => ({
    highlightFor: () => ({}),
    drawExerciseStill: (canvas: HTMLCanvasElement, slug: string) => {
      canvas.width = 168;
      canvas.height = 132;
      drawn.push(slug);
    },
  }));
});
afterEach(() => {
  vi.doUnmock("@/lib/exercise-motion");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const SLUGS = ["back-squat", "bench-press", "conventional-deadlift", "overhead-press", "barbell-row", "pull-up", "dumbbell-curl", "goblet-squat"];

async function list(slugs = SLUGS) {
  const { ExerciseThumb } = await import("@/components/train/exercise-demo");
  const view = render(
    <ul>
      {slugs.map((s) => (
        <li key={s}>
          <ExerciseThumb slug={s} name={s} muscles={{ primary: ["quadriceps"] }} />
        </li>
      ))}
    </ul>,
  );
  const canvases = [...view.container.querySelectorAll("canvas")];
  expect(canvases).toHaveLength(slugs.length);
  return { ...view, canvases };
}
const holdingPixels = (cs: HTMLCanvasElement[]) => cs.filter((c) => c.width * c.height > 0).length;

describe("exercise list thumbnails", () => {
  it("share one pair of observers however long the list is", async () => {
    const { canvases } = await list();
    expect(FakeObserver.all).toHaveLength(2);
    expect(near().targets.size).toBe(canvases.length);
    expect(far().targets.size).toBe(canvases.length);
    // Rows are kept until they are two screens away.
    expect(far().options.rootMargin).toBe("200% 0px");
  });

  it("draw nothing until a row is on screen", async () => {
    const { canvases } = await list();
    await settle();
    expect(drawn).toEqual([]);
    // An undrawn row's canvas is empty, not the browser's 300 x 150 default.
    expect(holdingPixels(canvases)).toBe(0);

    near().fire(canvases[0]!, true);
    near().fire(canvases[1]!, true);
    await settle();
    expect(drawn).toEqual(["back-squat", "bench-press"]);
    expect(holdingPixels(canvases)).toBe(2);
  });

  it("draw every row of a screenful that arrives at once, in order", async () => {
    const { canvases } = await list();
    for (const c of canvases) near().fire(c, true);
    await settle();
    expect(drawn).toEqual(SLUGS);
    expect(holdingPixels(canvases)).toBe(SLUGS.length);
  });

  it("skip a row that left the screen before the engine arrived", async () => {
    const { canvases } = await list();
    near().fire(canvases[0]!, true);
    near().fire(canvases[1]!, true);
    near().fire(canvases[2]!, true);
    // The member scrolls on while the engine is still downloading: the second row is off screen again.
    near().fire(canvases[1]!, false);
    await settle();
    expect(drawn).toEqual(["back-squat", "conventional-deadlift"]);
    expect(canvases[1]!.width).toBe(0);

    // It comes back later: it is drawn then.
    near().fire(canvases[1]!, true);
    await settle();
    expect(drawn).toEqual(["back-squat", "conventional-deadlift", "bench-press"]);
  });

  it("draw a row once when it left and came back while the engine was on its way", async () => {
    const { canvases } = await list();
    near().fire(canvases[1]!, true);
    near().fire(canvases[1]!, false);
    near().fire(canvases[1]!, true);
    await settle();
    expect(drawn).toEqual(["bench-press"]);
  });

  it("give a far-away picture back and draw it again on return", async () => {
    const { canvases } = await list();
    near().fire(canvases[0]!, true);
    await settle();
    expect(canvases[0]!.width).toBe(168);

    // Off screen but still near: kept, so a small scroll back costs nothing.
    near().fire(canvases[0]!, false);
    await settle();
    expect(canvases[0]!.width).toBe(168);
    expect(drawn).toHaveLength(1);

    // More than two screens away: the pixels are released.
    far().fire(canvases[0]!, false);
    expect([canvases[0]!.width, canvases[0]!.height]).toEqual([0, 0]);

    // Back on screen: drawn again.
    near().fire(canvases[0]!, true);
    await settle();
    expect(canvases[0]!.width).toBe(168);
    expect(drawn).toEqual(["back-squat", "back-squat"]);
  });

  it("are not drawn twice for a row that is already drawn", async () => {
    const { canvases } = await list();
    near().fire(canvases[3]!, true);
    await settle();
    near().fire(canvases[3]!, true);
    near().fire(canvases[3]!, true);
    await settle();
    expect(drawn).toEqual(["overhead-press"]);
  });

  it("stop being watched when the row is removed", async () => {
    const { canvases, unmount } = await list();
    near().fire(canvases[0]!, true);
    unmount();
    expect(near().targets.size).toBe(0);
    expect(far().targets.size).toBe(0);
    // The engine arrives after the row has gone: nothing is drawn.
    await settle();
    expect(drawn).toEqual([]);
  });

  it("leave the row blank, and the rest of the list drawing, when one picture fails", async () => {
    vi.doMock("@/lib/exercise-motion", () => ({
      highlightFor: () => ({}),
      drawExerciseStill: (canvas: HTMLCanvasElement, slug: string) => {
        if (slug === "bench-press") throw new Error("no picture");
        canvas.width = 168;
        canvas.height = 132;
        drawn.push(slug);
      },
    }));
    const { canvases } = await list(SLUGS.slice(0, 3));
    for (const c of canvases) near().fire(c, true);
    await settle();
    expect(drawn).toEqual(["back-squat", "conventional-deadlift"]);
    expect(canvases[1]!.width).toBe(0);

    // The failed row is asked for again the next time it comes on screen.
    near().fire(canvases[1]!, false);
    near().fire(canvases[1]!, true);
    await settle();
    expect(canvases[1]!.width).toBe(0);
  });

  it("still draw where the browser has no IntersectionObserver", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { canvases } = await list(SLUGS.slice(0, 2));
    await settle();
    expect(drawn).toEqual(["back-squat", "bench-press"]);
    expect(holdingPixels(canvases)).toBe(2);
  });
});
