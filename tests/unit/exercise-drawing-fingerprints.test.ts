/**
 * Visual regression for the exercise demonstrations, at the level of drawing instructions (Phase 3 §10).
 *
 * For every exercise in the library, in each of its camera views, four moments of the loop are drawn by the app's own
 * drawing code into a stand-in canvas that writes down every instruction it is given: each path point, colour, line
 * width, gradient stop, clip and transform. That record is hashed and compared with the hash kept in
 * `fixtures/exercise-drawing-fingerprints.json`. A change to what is drawn for an exercise (the athlete's shape, a
 * muscle's colour, a piece of equipment, the framing) changes that exercise's hash and fails this test, by name.
 *
 * What it cannot see is how a browser turns the same instructions into pixels. That is compared in a real browser,
 * pixel by pixel, by `node scripts/exercise-review/measure-draw-cost.mjs --compare-root=<an earlier checkout>`.
 *
 * When a change to the drawing is intended: look at the exercises this test names first
 * (`node scripts/exercise-review/render-motion.mjs <slugs>`), then record the new look with
 *   UPDATE_DRAWING_FINGERPRINTS=1 npx vitest run --project unit tests/unit/exercise-drawing-fingerprints.test.ts
 * and commit the changed file with the change that caused it.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EXERCISES } from "@/data/exercises";
import { drawExerciseStill, getMotionViews, highlightFor } from "@/lib/exercise-motion";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "fixtures/exercise-drawing-fingerprints.json");
const UPDATE = process.env.UPDATE_DRAWING_FINGERPRINTS === "1";
/** The moments of the loop that are drawn, and the picture's size: the player's on a 390-pixel-wide phone. */
const MOMENTS = [0, 0.25, 0.5, 0.75];
const WIDTH = 390;
const HEIGHT = 468;

/** Numbers to a hundredth of a pixel, so the record does not depend on the last digit of a calculation. */
const num = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100 || 0) : String(n));

/** A stand-in for the browser's Path2D that remembers how the path was built. */
class RecordedPath {
  ops: string[] = [];
  constructor(from?: RecordedPath | string) {
    if (from instanceof RecordedPath) this.ops.push(...from.ops);
    else if (typeof from === "string") this.ops.push(`svg:${from}`);
  }
  addPath(other: RecordedPath) {
    this.ops.push(`add{${other.ops.join(";")}}`);
  }
}
for (const name of ["moveTo", "lineTo", "bezierCurveTo", "quadraticCurveTo", "arc", "arcTo", "ellipse", "rect", "roundRect", "closePath"]) {
  (RecordedPath.prototype as unknown as Record<string, unknown>)[name] = function (this: RecordedPath, ...args: unknown[]) {
    this.ops.push(`${name}(${args.map(write).join(",")})`);
  };
}

interface RecordedGradient {
  gradient: number;
  addColorStop: (offset: number, colour: string) => void;
}

function write(v: unknown): string {
  if (typeof v === "number") return num(v);
  if (typeof v === "string") return v;
  if (v === null || v === undefined || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(write).join(",")}]`;
  if (v instanceof RecordedPath) return `path{${v.ops.join(";")}}`;
  if (v instanceof HTMLCanvasElement) return "canvas";
  if (typeof (v as RecordedGradient).gradient === "number") return `gradient${(v as RecordedGradient).gradient}`;
  throw new Error(`The drawing code passed something this test cannot write down: ${Object.prototype.toString.call(v)}`);
}

/** Everything one drawing wrote, in order, across the picture and any spare canvas the drawing code used. */
let record: string[] = [];
let gradients = 0;
let canvases = 0;

/**
 * A stand-in 2D context (jsdom has none). It keeps the state the drawing code reads back (opacity, the transform,
 * the line settings) through save and restore, and writes down every call and every setting.
 */
function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const id = `c${canvases++}`;
  const fresh = (): Record<string, unknown> => ({
    globalAlpha: 1,
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    lineDashOffset: 0,
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    globalCompositeOperation: "source-over",
    shadowBlur: 0,
    shadowColor: "rgba(0, 0, 0, 0)",
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: "none",
    imageSmoothingEnabled: true,
  });
  let state = fresh();
  let m: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  let dash: number[] = [];
  const stack: { state: Record<string, unknown>; m: typeof m; dash: number[] }[] = [];
  const multiply = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    const [A, B, C, D, E, F] = m;
    m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  };
  const effects: Record<string, (...a: number[]) => unknown> = {
    save: () => void stack.push({ state: { ...state }, m: [...m] as typeof m, dash: [...dash] }),
    restore: () => {
      const top = stack.pop();
      if (top) ({ state, m, dash } = top);
    },
    translate: (x, y) => multiply(1, 0, 0, 1, x!, y!),
    scale: (x, y) => multiply(x!, 0, 0, y!, 0, 0),
    rotate: (t) => multiply(Math.cos(t!), Math.sin(t!), -Math.sin(t!), Math.cos(t!), 0, 0),
    transform: (a, b, c, d, e, f) => multiply(a!, b!, c!, d!, e!, f!),
    setTransform: (a, b, c, d, e, f) => void (m = [a!, b!, c!, d!, e!, f!]),
    resetTransform: () => void (m = [1, 0, 0, 1, 0, 0]),
    setLineDash: (...a) => void (dash = (a[0] as unknown as number[]).slice()),
  };
  return new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (typeof prop !== "string") return undefined;
        if (prop === "canvas") return canvas;
        if (prop in state) return state[prop];
        if (prop === "getTransform") return () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
        if (prop === "getLineDash") return () => dash.slice();
        if (prop === "measureText")
          return (text: string) => {
            record.push(`${id}.measureText(${text})`);
            return { width: text.length * 6 };
          };
        if (prop === "createLinearGradient" || prop === "createRadialGradient")
          return (...args: number[]): RecordedGradient => {
            const n = gradients++;
            record.push(`${id}.${prop}(${args.map(num).join(",")})=gradient${n}`);
            return { gradient: n, addColorStop: (offset, colour) => void record.push(`gradient${n}.stop(${num(offset)},${colour})`) };
          };
        return (...args: unknown[]) => {
          record.push(`${id}.${prop}(${args.map(write).join(",")})`);
          return effects[prop]?.(...(args as number[]));
        };
      },
      set: (_t, prop, value) => {
        if (typeof prop === "string") {
          state[prop] = value;
          record.push(`${id}.${prop}=${write(value)}`);
        }
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

/** One hash of everything drawn for an exercise: every view, each at the four moments. */
function fingerprint(slug: string): string {
  const e = EXERCISES.find((x) => x.slug === slug)!;
  const meta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
  const hash = createHash("sha256");
  for (const { view } of getMotionViews(slug, meta)) {
    for (const phase of MOMENTS) {
      record = [];
      gradients = 0;
      canvases = 0;
      const canvas = document.createElement("canvas");
      drawExerciseStill(canvas, slug, { meta, phase, width: WIDTH, height: HEIGHT, style: "athlete", highlight: highlightFor(e.primary, e.secondary), view });
      // A drawing that issued nothing would hash the same whatever changed: refuse it.
      if (record.length < 50) throw new Error(`${slug} (${view}, ${phase}) drew almost nothing: ${record.length} instructions`);
      hash.update(`${view}@${phase}:${canvas.width}x${canvas.height}\n${record.join("\n")}\n`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

interface Stored {
  about: string;
  moments: number[];
  size: [number, number];
  exercises: Record<string, string>;
}

describe("what is drawn for every exercise", () => {
  const now: Record<string, string> = {};
  let stored: Stored | null = null;

  beforeAll(() => {
    vi.stubGlobal("Path2D", RecordedPath);
    vi.stubGlobal("devicePixelRatio", 1);
    const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      let ctx = contexts.get(this);
      if (!ctx) contexts.set(this, (ctx = recordingContext(this)));
      return ctx;
    } as unknown as HTMLCanvasElement["getContext"]);

    for (const e of [...EXERCISES].sort((a, b) => a.slug.localeCompare(b.slug))) now[e.slug] = fingerprint(e.slug);

    if (UPDATE) {
      const file: Stored = {
        about:
          "A hash of every drawing instruction for each exercise (tests/unit/exercise-drawing-fingerprints.test.ts). Rewritten only on purpose, with UPDATE_DRAWING_FINGERPRINTS=1, after looking at the exercises that changed.",
        moments: MOMENTS,
        size: [WIDTH, HEIGHT],
        exercises: now,
      };
      writeFileSync(FILE, JSON.stringify(file, null, 1) + "\n");
    }
    stored = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Stored) : null;
  }, 240_000);

  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("has a stored record, taken at the same moments and size", () => {
    expect(stored, "fixtures/exercise-drawing-fingerprints.json is missing").not.toBeNull();
    expect(stored!.moments).toEqual(MOMENTS);
    expect(stored!.size).toEqual([WIDTH, HEIGHT]);
  });

  it("covers every exercise in the library, and nothing that has left it", () => {
    expect(Object.keys(stored!.exercises).sort()).toEqual(EXERCISES.map((e) => e.slug).sort());
  });

  it("draws every exercise exactly as recorded", () => {
    const changed = Object.keys(now).filter((slug) => stored!.exercises[slug] !== undefined && stored!.exercises[slug] !== now[slug]);
    expect(
      changed,
      `${changed.length} of ${Object.keys(now).length} exercises are no longer drawn as recorded. If that is intended, look at them, then record the new look (see the top of this file).`,
    ).toEqual([]);
  });

  it("tells one drawing from another: a different moment, and a different exercise, give a different record", () => {
    // Guards the test itself: a recorder that wrote nothing useful would give every drawing the same hash.
    expect(new Set(Object.values(now)).size).toBeGreaterThan(Object.keys(now).length * 0.9);
    const moments = MOMENTS.map((phase) => {
      record = [];
      gradients = 0;
      canvases = 0;
      const e = EXERCISES.find((x) => x.slug === "back-squat")!;
      drawExerciseStill(document.createElement("canvas"), "back-squat", { phase, width: WIDTH, height: HEIGHT, style: "athlete", highlight: highlightFor(e.primary, e.secondary) });
      return createHash("sha256").update(record.join("\n")).digest("hex");
    });
    expect(new Set(moments).size).toBe(MOMENTS.length);
  });

  it("notices a muscle changing colour", () => {
    const draw = (primary: string[]) => {
      record = [];
      gradients = 0;
      canvases = 0;
      drawExerciseStill(document.createElement("canvas"), "back-squat", { phase: 0.5, width: WIDTH, height: HEIGHT, style: "athlete", highlight: highlightFor(primary, []) });
      return createHash("sha256").update(record.join("\n")).digest("hex");
    };
    expect(draw(["quadriceps"])).not.toBe(draw(["hamstrings"]));
  });
});
