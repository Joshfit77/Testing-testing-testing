/**
 * Exercise-by-exercise inventory of the animated demonstrations: for every catalog exercise, how its animation is
 * mapped (its own motion, or a pattern chosen from its name), which pattern builds it, which other exercises move
 * identically, what was measured on the frames the player draws, and how its muscle labels are drawn.
 *
 *   node scripts/exercise-review/inventory.mjs [--out=docs/animation/phase3-exercise-inventory.json]
 *        [--review=docs/animation/phase3-review.json]   (a reviewer's findings per slug, merged into each record)
 *        [--md=docs/animation/PHASE3_EXERCISE_INVENTORY.md]
 *
 * The measurements are facts about the drawing (joint speed, floor contact, framing); they cannot say whether a
 * movement is good technique. That judgement is the reviewer's column, and a qualified coach's after it.
 *
 * Needs only esbuild (no browser).
 */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const args = process.argv.slice(2);
const flag = (name, d) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? d;
const out = resolve(root, flag("out", "docs/animation/phase3-exercise-inventory.json"));
const reviewFile = resolve(root, flag("review", "docs/animation/phase3-review.json"));
const mdFile = resolve(root, flag("md", "docs/animation/PHASE3_EXERCISE_INVENTORY.md"));

const tmp = mkdtempSync(join(tmpdir(), "inventory-"));
const file = join(tmp, "bundle.mjs");
await build({
  stdin: {
    contents: `export { getMotion, getMotionViews, hasExactMotion, compileMotion, evaluate, motionBounds, stageBounds, fitCamera, highlightFor } from "./src/lib/exercise-motion";
export { EXERCISES } from "./src/data/exercises";
export { NON_MUSCLE_LABELS, trainingFocus } from "./src/lib/exercise-muscles";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: file,
  alias: { "@": join(root, "src") },
  logLevel: "silent",
});
const m = await import(pathToFileURL(file).href);

// Which pattern function builds each exercise's motion, read from the source (the builders are anonymous functions).
const builders = {};
const sources = [join(root, "src/data/exercise-motions.ts"), ...readdirSync(join(root, "src/data/exercise-batches")).filter((f) => f.endsWith(".motions.ts")).map((f) => join(root, "src/data/exercise-batches", f))];
for (const src of sources) {
  const text = readFileSync(src, "utf8").split("export const EXERCISE_MOTION_VIEWS")[0];
  // `slug: (id) => builder(`, `slug: (id) => withProps(builder(`, and `slug: (id) => { const def = builder(`.
  for (const hit of text.matchAll(/^\s*(?:"([a-z0-9-]+)"|([a-z0-9]+)):\s*\(id\)\s*=>\s*(?:\{\s*(?:const\s+\w+\s*=\s*)?)?(?:withProps\(\s*)?([A-Za-z0-9_]+)\(/gm)) builders[hit[1] ?? hit[2]] = hit[3];
}

const STAGE = { w: 359, h: 375 };
const FPS = 60;
const r1 = (v) => Math.round(v * 10) / 10;
const metaOf = (e) => ({ slug: e.slug, name: e.name, pattern: e.pattern, category: e.category, equipment: e.equipment, timed: e.timed });

function measure(def) {
  const c = m.compileMotion(def);
  const n = Math.max(2, Math.round(c.duration * FPS));
  // Framed as the player frames it (widened where a rack or tower beside the athlete would be cut at the side).
  const cam = m.fitCamera(m.stageBounds(c, STAGE.w, STAGE.h), STAGE.w, STAGE.h, 1, false);
  // The stage's visible world rectangle (cm), relative to the camera.
  const vis = { x0: (0 - cam.ox) / cam.scale, x1: (STAGE.w - cam.ox) / cam.scale, y1: cam.oy / cam.scale, y0: (cam.oy - STAGE.h) / cam.scale };
  let maxStep = 0;
  let maxStepKey = "";
  let outside = 0;
  let lowest = Infinity;
  let prev = null;
  const move = createHash("sha1");
  for (let k = 0; k <= n; k++) {
    const f = m.evaluate(c, ((k % n) / n) * c.duration);
    if (prev) {
      for (const key of Object.keys(f.pose)) {
        if (key === "turn") continue;
        let d = Math.abs(f.pose[key] - prev.pose[key]);
        if (d > 180) d = 360 - d;
        if (d > maxStep) {
          maxStep = d;
          maxStepKey = key;
        }
      }
    }
    prev = f;
    const z = f.zoom;
    for (const p of Object.values(f.pts)) {
      const x = (z ? z.x + (p[0] - z.x) * z.s : p[0]) - f.cameraX;
      const y = z ? p[1] * z.s : p[1];
      // 6 cm of body around each landmark must be inside the picture.
      outside = Math.max(outside, vis.x0 - (x - 6), x + 6 - vis.x1, y + 6 - vis.y1);
      lowest = Math.min(lowest, p[1]);
    }
    if (k < n && k % Math.max(1, Math.round(n / 72)) === 0) {
      move.update(JSON.stringify([Object.entries(f.pose).map(([key, v]) => [key, Math.round(v * 100) / 100]), f.props.map((p) => [p.def.kind, p.def.orient ?? "", p.def.variant ?? "", p.def.size ?? "", Math.round(p.at[0] * 10) / 10, Math.round(p.at[1] * 10) / 10])]));
    }
  }
  return {
    duration: Math.round(c.duration * 100) / 100,
    keyframes: def.keyframes.length,
    maxJointStepDeg: r1(maxStep),
    maxJointStepKey: maxStepKey,
    belowFloorCm: r1(Math.max(0, -lowest)),
    outsidePictureCm: r1(Math.max(0, outside)),
    // How much of the phone stage's height a standing athlete (176 cm) takes at this exercise's framing.
    athleteHeightPctOfStage: Math.round(((176 * cam.scale) / STAGE.h) * 100),
    movement: move.digest("hex").slice(0, 12),
  };
}

const review = existsSync(reviewFile) ? JSON.parse(readFileSync(reviewFile, "utf8")) : { exercises: {} };
const rows = [];
for (const e of m.EXERCISES) {
  const meta = metaOf(e);
  const def = m.getMotion(e.slug, meta);
  const views = m.getMotionViews(e.slug, meta);
  const exact = m.hasExactMotion(e.slug);
  const hl = m.highlightFor(e.primary, e.secondary);
  const labels = [...e.primary, ...e.secondary];
  const undrawn = labels.filter((name) => Object.keys(m.highlightFor([name], [])).length === 0);
  rows.push({
    slug: e.slug,
    name: e.name,
    category: e.category,
    pattern: e.pattern,
    equipment: e.equipment,
    mapping: exact ? "exercise-specific" : "pattern fallback",
    builder: exact ? (builders[e.slug] ?? "?") : "fallbackMotion",
    views: views.map((v) => v.label ?? v.view),
    mainView: def.view,
    props: [...new Set((def.props ?? []).map((p) => p.kind))],
    label: def.label,
    measured: measure(def),
    muscles: {
      primary: e.primary,
      secondary: e.secondary,
      focus: m.trainingFocus(e),
      drawnPrimary: Object.entries(hl).filter(([, v]) => v === 1).map(([k]) => k),
      drawnSecondary: Object.entries(hl).filter(([, v]) => v < 1).map(([k]) => k),
      notMuscles: labels.filter((name) => m.NON_MUSCLE_LABELS.has(name.toLowerCase())),
      notDrawn: undrawn,
    },
    review: review.exercises[e.slug] ?? null,
  });
}
// Exercises whose joints and equipment move identically (the drawing cannot tell them apart).
const groups = {};
for (const r of rows) (groups[r.measured.movement] ??= []).push(r.slug);
for (const r of rows) r.identicalTo = groups[r.measured.movement].filter((s) => s !== r.slug);

const summary = {
  exercises: rows.length,
  exerciseSpecific: rows.filter((r) => r.mapping === "exercise-specific").length,
  patternFallback: rows.filter((r) => r.mapping !== "exercise-specific").length,
  identicalMovementGroups: Object.values(groups).filter((g) => g.length > 1).length,
  exercisesSharingAMovement: rows.filter((r) => r.identicalTo.length).length,
  withSecondView: rows.filter((r) => r.views.length > 1).length,
  outsidePicture: rows.filter((r) => r.measured.outsidePictureCm > 0).map((r) => r.slug),
  // Front views seen from slightly above draw a foot that points at the camera up to about 1 cm below the heel line
  // (perspective, not a foot through the floor); anything deeper is listed.
  belowFloor: rows.filter((r) => r.measured.belowFloorCm > 1.5).map((r) => r.slug),
  nonMuscleLabels: rows.filter((r) => r.muscles.notMuscles.length).map((r) => r.slug),
  labelsNotDrawn: [...new Set(rows.flatMap((r) => r.muscles.notDrawn))].sort(),
};
writeFileSync(out, JSON.stringify({ generated: flag("date", new Date().toISOString().slice(0, 10)), stage: STAGE, fps: FPS, summary, review: { reviewed: review.reviewed ?? null, method: review.method ?? null }, exercises: rows }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));

if (mdFile && review.reviewed) {
  const V = { accurate: "Accurate", limited: "Accurate with a stated limit", corrected: "Corrected in Phase 3", fallback: "Instructional fallback", unresolved: "Unresolved" };
  const count = (v) => rows.filter((r) => r.review?.verdict === v).length;
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|");
  const lines = [];
  lines.push(`# Phase 3 exercise animation inventory (${review.reviewed})`, "");
  lines.push(readFileSync(resolve(root, "docs/animation/phase3-inventory-intro.md"), "utf8").trim(), "");
  lines.push("## Summary", "", "| | Count |", "| --- | --- |");
  lines.push(`| Exercises audited | ${rows.length} |`);
  lines.push(`| Mapped to their own motion | ${summary.exerciseSpecific} |`, `| Mapped by name to a pattern (fallback) | ${summary.patternFallback} |`);
  for (const [k, t] of Object.entries(V)) lines.push(`| ${t} | ${count(k)} |`);
  lines.push(`| Exercises whose joints and equipment move identically to another exercise | ${summary.exercisesSharingAMovement} (in ${summary.identicalMovementGroups} groups) |`);
  lines.push(`| With a second camera view | ${summary.withSecondView} |`, `| Needing a qualified coach's review before being called validated | ${rows.length} (all) |`, "");
  // The kinds of training the audit had to cover (an exercise can be in more than one row).
  const has = (r, eq) => r.equipment.includes(eq);
  const TYPES = [
    ["Barbell", (r) => has(r, "barbell") || has(r, "trap_bar")],
    ["Dumbbell", (r) => has(r, "dumbbell")],
    ["Cable", (r) => has(r, "cable")],
    ["Machine", (r) => has(r, "machine")],
    ["Kettlebell", (r) => has(r, "kettlebell")],
    ["Bodyweight", (r) => has(r, "bodyweight")],
    ["Resistance band", (r) => has(r, "band")],
    ["Olympic lifting and its derivatives", (r) => /clean|snatch|jerk|push-press/.test(r.slug)],
    ["Plyometrics", (r) => r.category === "plyometric"],
    ["Agility drills", (r) => /shuttle|drill|ladder|shuffle|skip|backpedal|carioca/.test(r.slug)],
    ["Cardiovascular", (r) => r.category === "cardio" || r.category === "conditioning"],
    ["Mobility and stretching", (r) => r.category === "mobility"],
  ];
  lines.push("## Audited by type", "", "An exercise can be in more than one row.", "", "| Type | Exercises | Corrected in Phase 3 | With a stated limit |", "| --- | --- | --- | --- |");
  for (const [name, test] of TYPES) {
    const g = rows.filter(test);
    lines.push(`| ${name} | ${g.length} | ${g.filter((r) => r.review?.verdict === "corrected").length} | ${g.filter((r) => r.review?.verdict === "limited").length} |`);
  }
  lines.push("");
  const cats = [...new Set(rows.map((r) => r.category))];
  for (const cat of cats) {
    lines.push(`## ${cat[0].toUpperCase()}${cat.slice(1)}`, "", "| Exercise | Motion | View | Verdict | Finding and action |", "| --- | --- | --- | --- | --- |");
    for (const r of rows.filter((x) => x.category === cat)) {
      const same = r.identicalTo.length ? ` Moves identically to ${r.identicalTo.join(", ")}.` : "";
      lines.push(`| ${esc(r.name)} (\`${r.slug}\`) | ${r.builder}${r.mapping === "exercise-specific" ? "" : " (by name)"} | ${r.views.join(", ")} | ${V[r.review?.verdict] ?? "Not reviewed"} | ${esc((r.review?.note ?? "") + same)} |`);
    }
    lines.push("");
  }
  writeFileSync(mdFile, lines.join("\n"));
}
