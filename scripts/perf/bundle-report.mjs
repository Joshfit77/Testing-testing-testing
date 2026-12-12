#!/usr/bin/env node
/**
 * JavaScript sent to the browser for each app route, measured from the last `next build`.
 *
 *   npm run build && npm run perf:bundle            # table of the heaviest routes
 *   npm run perf:bundle -- --top 40 --json out.json # more rows, plus a machine-readable copy
 *   npm run perf:bundle -- --budget 420             # exit 1 if any route's gzip size is over 420 KB
 *   npm run perf:bundle -- --chunks /nutrition      # the chunks behind one route, largest first
 *
 * Sizes are each route's entry chunks from `.next/app-build-manifest.json`, gzipped at level 6 here. That is close to,
 * but not the same as, Next's own "First Load JS" column (which uses its own compression and grouping), so compare
 * this report with itself over time rather than with Next's figure.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const top = Number(opt("--top") ?? 20);
const budgetKb = opt("--budget") ? Number(opt("--budget")) : undefined;
const jsonOut = opt("--json");
const chunksFor = opt("--chunks");

const root = process.cwd();
const manifestPath = join(root, ".next", "app-build-manifest.json");
if (!existsSync(manifestPath)) {
  console.error("No build found (.next/app-build-manifest.json). Run `npm run build` first.");
  process.exit(2);
}
const pages = JSON.parse(readFileSync(manifestPath, "utf8")).pages ?? {};

const sizeCache = new Map();
function sizes(file) {
  let s = sizeCache.get(file);
  if (!s) {
    const buf = readFileSync(join(root, ".next", file));
    s = { raw: buf.length, gzip: gzipSync(buf, { level: 6 }).length };
    sizeCache.set(file, s);
  }
  return s;
}

/** "/(app)/nutrition/page" -> "/nutrition"; route groups dropped, layouts and special files skipped. */
function routeOf(key) {
  if (!key.endsWith("/page")) return null;
  const path = key.slice(0, -"/page".length).split("/").filter((seg) => seg && !(seg.startsWith("(") && seg.endsWith(")"))).join("/");
  return `/${path}`;
}

const rows = [];
const chunkUse = new Map();
for (const [key, files] of Object.entries(pages)) {
  const route = routeOf(key);
  if (!route) continue;
  const js = [...new Set(files.filter((f) => f.endsWith(".js")))];
  let raw = 0;
  let gzip = 0;
  for (const f of js) {
    const s = sizes(f);
    raw += s.raw;
    gzip += s.gzip;
    chunkUse.set(f, (chunkUse.get(f) ?? 0) + 1);
  }
  rows.push({ route, chunks: js.length, rawKb: raw / 1024, gzipKb: gzip / 1024, files: js });
}
if (!rows.length) {
  console.error("The build manifest lists no app routes.");
  process.exit(2);
}
rows.sort((a, b) => b.gzipKb - a.gzipKb);
const sorted = rows.map((r) => r.gzipKb).sort((a, b) => a - b);
const median = sorted[Math.floor(sorted.length / 2)];
const kb = (n) => `${n.toFixed(0)} KB`;

if (chunksFor) {
  const row = rows.find((r) => r.route === chunksFor);
  if (!row) {
    console.error(`No route ${chunksFor}. Routes look like /nutrition or /progress/overview.`);
    process.exit(2);
  }
  console.log(`${row.route}: ${kb(row.gzipKb)} gzip in ${row.chunks} chunks (shared = used by more than one route)\n`);
  const list = row.files.map((f) => ({ f, ...sizes(f), shared: chunkUse.get(f) })).sort((a, b) => b.gzip - a.gzip);
  for (const c of list) console.log(`${kb(c.gzip / 1024).padStart(8)}  ${String(c.shared).padStart(4)} routes  ${c.f}`);
  process.exit(0);
}

console.log(`${rows.length} routes. Median ${kb(median)} gzip; heaviest ${kb(rows[0].gzipKb)} (${rows[0].route}).\n`);
console.log("gzip      raw       chunks  route");
for (const r of rows.slice(0, top)) console.log(`${kb(r.gzipKb).padEnd(10)}${kb(r.rawKb).padEnd(10)}${String(r.chunks).padEnd(8)}${r.route}`);

if (jsonOut) {
  writeFileSync(jsonOut, `${JSON.stringify({ medianGzipKb: Math.round(median), routes: rows.map(({ files: _files, ...r }) => ({ ...r, rawKb: Math.round(r.rawKb), gzipKb: Math.round(r.gzipKb) })) }, null, 2)}\n`);
  console.log(`\nWritten ${jsonOut}`);
}
if (budgetKb !== undefined) {
  const over = rows.filter((r) => r.gzipKb > budgetKb);
  if (over.length) {
    console.error(`\n${over.length} route(s) over the ${budgetKb} KB budget: ${over.map((r) => `${r.route} ${kb(r.gzipKb)}`).join(", ")}`);
    process.exit(1);
  }
  console.log(`\nEvery route is within the ${budgetKb} KB budget.`);
}
