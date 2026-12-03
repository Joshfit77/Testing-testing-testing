/**
 * Measures what one frame of every exercise's demonstration costs to draw, through the app's own renderer (the same
 * code the player runs), so a change to the athlete or the equipment can be compared with numbers instead of guesses.
 *
 *   node scripts/exercise-review/measure-draw-cost.mjs [--root=/path/to/another/checkout] [--out=draw-cost.json]
 *        [--w=390] [--h=468] [--dpr=3,2] [--frames=48] [--rounds=3] [--slugs=back-squat,dumbbell-curl]
 *        [--stage=off]     time frames with the stage painted afresh each time (as a single still is drawn)
 *        [--check-stage]   instead of timing: prove the kept stage gives the same pixels as painting it afresh
 *        [--compare-root=/path/to/another/checkout]
 *                          instead of timing: draw the same frames with this checkout's engine and the other one's
 *                          and report every exercise whose picture differs by even one pixel
 *
 * For each exercise it compiles the motion once (as the player does), then draws `frames` evenly spaced frames of one
 * loop onto a canvas of w x h CSS pixels at each pixel density, and times three things per frame:
 *   pose     working out the joint positions for that instant
 *   paint    the drawing calls
 *   shown    the drawing calls plus making the browser actually produce the pixels (it normally defers that)
 * The best of `rounds` passes is kept for each frame, which removes most of the noise from other work on the machine.
 *
 * Frames are drawn the way the player draws them while playing: with the stage behind the athlete kept between frames
 * where the code under test supports that (see StageCache in render.ts), unless --stage=off.
 *
 * What the numbers are and are not: Chromium here draws canvases on the processor (this machine has no graphics chip).
 * A phone has a different processor and may draw on its graphics chip, so its times will differ, in either direction.
 * Comparing two versions of the code on the same machine is sound; reading these as an iPhone's frame time is not.
 * Each timed frame also includes a small fixed cost of the measurement itself (reading one pixel back).
 */
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, d) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? d;
const root = resolve(flag("root", join(here, "../..")));
const W = Number(flag("w", 390));
const H = Number(flag("h", 468));
const dprs = flag("dpr", "3,2").split(",").map(Number);
const frames = Number(flag("frames", 48));
const rounds = Number(flag("rounds", 3));
const only = flag("slugs", "").split(",").filter(Boolean);
const out = flag("out", "");
const useStage = flag("stage", "on") !== "off";
const checkStage = args.includes("--check-stage");
const compareRoot = flag("compare-root", "");

/** The engine of one checkout as a script that defines a global of the given name. */
async function engineScript(from, globalName) {
  const built = await build({
    stdin: {
      contents: `
        export { getMotion, highlightFor, drawExerciseStill } from "./src/lib/exercise-motion";
        export { compileMotion, evaluate, motionBounds } from "./src/lib/exercise-motion/timeline";
        export { fitCamera, renderFrame } from "./src/lib/exercise-motion/render";
        import * as render from "./src/lib/exercise-motion/render";
        // Absent in a checkout from before the frame was widened for equipment beside the athlete (it then frames the
        // athlete alone, as its own player did).
        export const stageBounds = render["stageBounds"];
        // Absent in a checkout from before the stage was kept between frames; the frames are then drawn without it.
        export const createStageCache = render["createStageCache"];
        export { EXERCISES } from "./src/data/exercises";`,
      resolveDir: from,
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    globalName,
    write: false,
    platform: "browser",
    alias: { "@": join(from, "src") },
    logLevel: "silent",
  });
  return built.outputFiles[0].text;
}
const js = await engineScript(root, "EM");
const otherJs = compareRoot ? await engineScript(resolve(compareRoot), "EM_OTHER") : "";
// The size of the animation engine with every exercise's movement data, minified the same way for any checkout
// (the app's own build splits and names files differently from one build to the next, so this is the comparable figure).
const engine = await build({ entryPoints: [join(root, "src/lib/exercise-motion/index.ts")], bundle: true, minify: true, format: "esm", write: false, platform: "browser", alias: { "@": join(root, "src") }, logLevel: "silent" });
const engineBytes = Buffer.from(engine.outputFiles[0].contents);
const engineBundle = { minifiedBytes: engineBytes.length, gzipBytes: gzipSync(engineBytes, { level: 9 }).length };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.CHROMIUM || "/opt/pw-browsers/chromium" });
// The timed frames are drawn on canvases sized here in the script, whatever the page's density. The page is given a
// phone's 3x density only so that the list thumbnail (which sizes itself from the screen) is drawn as a phone draws it.
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 3 });
await page.setContent(`<html><body style="margin:0;background:#070707"><script>${js}</script><script>${otherJs}</script></body></html>`);
const slugs = await page.evaluate((only) => EM.EXERCISES.map((e) => e.slug).filter((s) => !only.length || only.includes(s)), only);

if (compareRoot) {
  // The same frames drawn by two versions of the engine, each painting the stage afresh. Pixels must match exactly for
  // a change that is meant to alter nothing (a speed-up); for a change that is meant to be seen, this lists where.
  let framesCompared = 0;
  const different = [];
  const missing = [];
  for (const slug of slugs) {
    const r = await page.evaluate(
      ({ slug, W, H, dprs, frames }) => {
        const draw = (E, dpr, k) => {
          const e = E.EXERCISES.find((x) => x.slug === slug);
          if (!e) return null;
          const meta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
          const def = E.getMotion(slug, meta);
          const c = E.compileMotion(def);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(W * dpr);
          canvas.height = Math.round(H * dpr);
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          const cam = E.fitCamera(E.stageBounds ? E.stageBounds(c, W, H) : E.motionBounds(c), W, H, dpr, def.mirror, 0);
          const t = (c.duration * k) / frames;
          E.renderFrame(ctx, E.evaluate(c, t), cam, { floor: def.floor, style: "athlete", highlight: E.highlightFor(e.primary, e.secondary), time: t });
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        let n = 0;
        let bad = 0;
        let worst = 0;
        let mostPixels = 0;
        for (const dpr of dprs) {
          for (let k = 0; k < frames; k++) {
            const a = draw(EM, dpr, k);
            const b = draw(EM_OTHER, dpr, k);
            if (!a || !b) return { missing: true };
            let max = 0;
            let px = 0;
            for (let i = 0; i < a.length; i += 4) {
              const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
              if (d) px++;
              if (d > max) max = d;
            }
            n++;
            if (max) bad++;
            if (max > worst) worst = max;
            if (px > mostPixels) mostPixels = px;
          }
        }
        return { frames: n, bad, worst, mostPixels };
      },
      { slug, W, H, dprs, frames },
    );
    if (r.missing) {
      missing.push(slug);
      continue;
    }
    framesCompared += r.frames;
    if (r.bad) different.push({ slug, framesThatDiffer: r.bad, largestChannelDifference: r.worst, mostPixelsDifferentInOneFrame: r.mostPixels });
  }
  await browser.close();
  const result = { root, comparedWith: resolve(compareRoot), exercises: slugs.length, notInBoth: missing, framesCompared, exercisesWithAnyDifference: different.length, different };
  if (out) writeFileSync(resolve(out), JSON.stringify(result, null, 1));
  console.log(JSON.stringify({ ...result, different: different.slice(0, 12) }, null, 1));
  process.exit(different.length ? 1 : 0);
}

if (checkStage) {
  // Draw the same frames, in order, on two canvases: one painting the stage afresh each frame, one copying the kept
  // stage. Every pixel of every frame must match.
  let framesCompared = 0;
  const different = [];
  for (const slug of slugs) {
    const r = await page.evaluate(
      ({ slug, W, H, dprs, frames }) => {
        const e = EM.EXERCISES.find((x) => x.slug === slug);
        const meta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
        const def = EM.getMotion(slug, meta);
        const c = EM.compileMotion(def);
        let worst = 0;
        let bad = 0;
        let n = 0;
        for (const dpr of dprs) {
          const mk = () => {
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(W * dpr);
            canvas.height = Math.round(H * dpr);
            return canvas.getContext("2d", { willReadFrequently: true });
          };
          const a = mk();
          const b = mk();
          const cam = EM.fitCamera(EM.stageBounds ? EM.stageBounds(c, W, H) : EM.motionBounds(c), W, H, dpr, def.mirror, 0);
          const opts = { floor: def.floor, style: "athlete", highlight: EM.highlightFor(e.primary, e.secondary) };
          const stage = EM.createStageCache();
          for (let k = 0; k < frames; k++) {
            const t = (c.duration * k) / frames;
            EM.renderFrame(a, EM.evaluate(c, t), cam, { ...opts, time: t });
            EM.renderFrame(b, EM.evaluate(c, t), cam, { ...opts, time: t, stage });
            const pa = a.getImageData(0, 0, a.canvas.width, a.canvas.height).data;
            const pb = b.getImageData(0, 0, b.canvas.width, b.canvas.height).data;
            let max = 0;
            for (let i = 0; i < pa.length; i++) {
              const d = pa[i] > pb[i] ? pa[i] - pb[i] : pb[i] - pa[i];
              if (d > max) max = d;
            }
            n++;
            if (max > 0) bad++;
            if (max > worst) worst = max;
          }
        }
        return { frames: n, bad, worst };
      },
      { slug, W, H, dprs, frames },
    );
    framesCompared += r.frames;
    if (r.bad) different.push({ slug, framesThatDiffer: r.bad, largestChannelDifference: r.worst });
  }
  await browser.close();
  const result = { root, check: "kept stage against stage painted afresh", exercises: slugs.length, framesCompared, exercisesWithAnyDifference: different.length, different };
  if (out) writeFileSync(resolve(out), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
  process.exit(different.length ? 1 : 0);
}

const perExercise = [];
for (const slug of slugs) {
  const row = { slug };
  for (const dpr of dprs) {
    row[`dpr${dpr}`] = await page.evaluate(
      ({ slug, W, H, dpr, frames, rounds, useStage }) => {
        const e = EM.EXERCISES.find((x) => x.slug === slug);
        const meta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
        const def = EM.getMotion(slug, meta);
        const c = EM.compileMotion(def);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        const ctx = canvas.getContext("2d");
        const cam = EM.fitCamera(EM.stageBounds ? EM.stageBounds(c, W, H) : EM.motionBounds(c), W, H, dpr, def.mirror, 0);
        const stage = useStage && EM.createStageCache ? EM.createStageCache() : undefined;
        const opts = { floor: def.floor, style: "athlete", highlight: EM.highlightFor(e.primary, e.secondary), stage };
        const best = { pose: new Array(frames).fill(Infinity), paint: new Array(frames).fill(Infinity), shown: new Array(frames).fill(Infinity) };
        // Warm-up: let the engine compile the drawing code before timing.
        for (let k = 0; k < 8; k++) {
          EM.renderFrame(ctx, EM.evaluate(c, (c.duration * k) / 8), cam, { ...opts, time: 0 });
          ctx.getImageData(0, 0, 1, 1);
        }
        for (let r = 0; r < rounds; r++) {
          for (let k = 0; k < frames; k++) {
            const t = (c.duration * k) / frames;
            const t0 = performance.now();
            const frame = EM.evaluate(c, t);
            const t1 = performance.now();
            EM.renderFrame(ctx, frame, cam, { ...opts, time: t });
            const t2 = performance.now();
            ctx.getImageData(0, 0, 1, 1); // forces the pixels to be produced now
            const t3 = performance.now();
            best.pose[k] = Math.min(best.pose[k], t1 - t0);
            best.paint[k] = Math.min(best.paint[k], t2 - t1);
            best.shown[k] = Math.min(best.shown[k], t3 - t1);
          }
        }
        const stat = (a) => {
          const s = [...a].sort((x, y) => x - y);
          return { mean: a.reduce((x, y) => x + y, 0) / a.length, p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))], max: s[s.length - 1] };
        };
        return { pose: stat(best.pose), paint: stat(best.paint), shown: stat(best.shown), megapixels: (canvas.width * canvas.height) / 1e6, keptStage: Boolean(stage) };
      },
      { slug, W, H, dpr, frames, rounds, useStage },
    );
  }
  // The exercise list's thumbnail: what one row costs when it scrolls into view (one still at 56 x 44 CSS pixels and
  // 3x density), as the list draws it. Two times, because the browser does not paint when the drawing calls are made:
  // `calls` is the script's own time (what a time budget inside the page can see), `shown` is until the pixels exist.
  row.thumbnail = await page.evaluate((slug) => {
    const e = EM.EXERCISES.find((x) => x.slug === slug);
    const meta = { slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed };
    const highlight = EM.highlightFor(e.primary, e.secondary);
    let calls = Infinity;
    let shown = Infinity;
    for (let r = 0; r < 3; r++) {
      const canvas = document.createElement("canvas");
      const t0 = performance.now();
      EM.drawExerciseStill(canvas, slug, { meta, width: 56, height: 44, style: "athlete", highlight });
      const t1 = performance.now();
      canvas.getContext("2d").getImageData(0, 0, 1, 1);
      const t2 = performance.now();
      if (t2 - t0 < shown) {
        shown = t2 - t0;
        calls = t1 - t0;
      }
    }
    return { callsMs: calls, shownMs: shown };
  }, slug);
  row.thumbnailMs = row.thumbnail.shownMs;
  perExercise.push(row);
}
await browser.close();

const round = (n) => Math.round(n * 100) / 100;
const pick = (key, dpr, f) => perExercise.map((r) => f(r[`dpr${dpr}`][key]));
const dist = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const at = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))];
  return { median: round(at(0.5)), p90: round(at(0.9)), worst: round(s[s.length - 1]), mean: round(a.reduce((x, y) => x + y, 0) / a.length) };
};
const summary = {};
for (const dpr of dprs) {
  const worst = [...perExercise].sort((a, b) => b[`dpr${dpr}`].shown.mean - a[`dpr${dpr}`].shown.mean).slice(0, 5);
  summary[`dpr${dpr}`] = {
    megapixels: round(perExercise[0][`dpr${dpr}`].megapixels),
    poseMeanMs: dist(pick("pose", dpr, (s) => s.mean)),
    paintMeanMs: dist(pick("paint", dpr, (s) => s.mean)),
    shownMeanMs: dist(pick("shown", dpr, (s) => s.mean)),
    shownP95Ms: dist(pick("shown", dpr, (s) => s.p95)),
    exercisesOver16msMean: perExercise.filter((r) => r[`dpr${dpr}`].shown.mean > 16.7).length,
    exercisesOver33msMean: perExercise.filter((r) => r[`dpr${dpr}`].shown.mean > 33.3).length,
    slowest: worst.map((r) => `${r.slug} ${round(r[`dpr${dpr}`].shown.mean)} ms`),
  };
}
const thumbs = perExercise.map((r) => r.thumbnailMs);
summary.listThumbnail = {
  ...dist(thumbs),
  allOfThemMs: round(thumbs.reduce((a, b) => a + b, 0)),
  scriptTimeOnly: dist(perExercise.map((r) => r.thumbnail.callsMs)),
  note: "one row's still at 56 x 44 CSS px and 3x density, best of three; scriptTimeOnly is the drawing calls without the painting that follows them",
};
const keptStage = Boolean(perExercise[0]?.[`dpr${dprs[0]}`].keptStage);
const result = { root, engineBundle, exercises: perExercise.length, canvasCss: `${W}x${H}`, framesPerExercise: frames, rounds, keptStage, renderer: "Chromium canvas on the processor (no graphics chip)", summary, perExercise };
if (out) writeFileSync(resolve(out), JSON.stringify(result, null, 1));
console.log(JSON.stringify({ root, engineBundle, exercises: result.exercises, canvasCss: result.canvasCss, keptStage, summary }, null, 1));
