import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { test, type BrowserContext, type CDPSession, type Page } from "@playwright/test";
import { completeOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

/**
 * Measurements of the exercise demonstrations in the built app (Phase 3 §9): how smoothly the player runs, what it
 * holds in memory, whether anything is drawn while it is off screen, hidden or paused, what the exercise list costs,
 * and how much has to be downloaded. This file measures; it asserts nothing. It is opt-in:
 *
 *   E2E_PERF=1 P3_PERF_OUT=/path/perf.json bash scripts/e2e-mocked.sh e2e/perf-measure.spec.ts --workers=1
 *
 * Optional: P3_PERF_PARTS=player,navigation,idle,list (default: all four), P3_PERF_HOPS=24 (exercise pages opened one
 * after another in the navigation part), P3_PERF_REVISITS=24 (back and forward visits to the same two pages after
 * that, and again between two pages with no exercise), P3_PERF_SLUGS=back-squat,... (exercises timed in the player part),
 * P3_PERF_NO_THUMBS=1 (a control run of the list part in which no thumbnail can be drawn).
 *
 * Read the numbers with the machine in mind: this Chromium has no graphics chip, so it draws canvases on the
 * processor, on a shared server core. A phone has a different processor and may draw on its graphics chip. Frame
 * rates here compare versions of the code on one machine; they are not an iPhone's frame rate.
 */
test.skip(!process.env.E2E_PERF, "opt-in: measurements, not a pass or fail check");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = process.env.P3_PERF_OUT;
const SLUGS = (process.env.P3_PERF_SLUGS ?? "back-squat,dumbbell-curl,pro-agility-shuttle,kettlebell-swing").split(",");
const PARTS = new Set((process.env.P3_PERF_PARTS ?? "player,navigation,idle,list").split(","));
const HOPS = Number(process.env.P3_PERF_HOPS ?? 24);
const REVISITS = Number(process.env.P3_PERF_REVISITS ?? 24);
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const noIntro = { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: "ngf.e2e.noIntro", value: "1" }] }] };
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
// A locator wait, not waitForSelector: the latter hands back a handle on the element, and a handle that is never let go
// keeps the element alive after its page has gone. An early version of this file did that on every visit and so
// measured a leak of its own making (found with the elementsStillAlive probe below and a memory snapshot).
const ready = (page: Page) => page.locator('[data-testid="exercise-demo"][data-demo-state="ready"]').first().waitFor({ state: "visible", timeout: 30_000 });

async function heapMb(client: CDPSession): Promise<number> {
  await client.send("HeapProfiler.collectGarbage");
  const { metrics } = await client.send("Performance.getMetrics");
  return round((metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1048576, 2);
}

/**
 * What is still alive after a forced clean-up: every element the page's script can still reach, how many of them are
 * no longer on the page (a removed screen that something still holds on to), and what those are. Memory that rises
 * visit after visit shows up here as a growing count of off-page elements, with a name to follow.
 */
async function aliveElements(client: CDPSession) {
  await client.send("HeapProfiler.collectGarbage");
  const proto = await client.send("Runtime.evaluate", { expression: "HTMLElement.prototype", objectGroup: "p3probe" });
  const { objects } = await client.send("Runtime.queryObjects", { prototypeObjectId: proto.result.objectId!, objectGroup: "p3probe" });
  const out = await client.send("Runtime.callFunctionOn", {
    objectId: objects.objectId!,
    returnByValue: true,
    functionDeclaration: `function () {
      // The list also holds the browser's own prototype objects, which are not elements and throw when asked.
      const all = this.filter((e) => { try { return e.nodeType === 1; } catch { return false; } });
      const off = all.filter((e) => !e.isConnected);
      const by = {};
      for (const e of off) {
        const k = e.getAttribute("data-testid") || (e.tagName === "CANVAS" ? "canvas" : e.tagName.toLowerCase() + (e.id ? "#" + e.id : ""));
        by[k] = (by[k] || 0) + 1;
      }
      return { elements: all.length, offPage: off.length, offPageCanvases: off.filter((e) => e.tagName === "CANVAS").length, mostCommonOffPage: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => k + " x" + n) };
    }`,
  });
  await client.send("Runtime.releaseObjectGroup", { objectGroup: "p3probe" });
  return out.result.value as { elements: number; offPage: number; offPageCanvases: number; mostCommonOffPage: string[] };
}

/** Frames actually shown over `ms`: rate, the share slower than 33 ms (a visible stutter), and the 95th percentile gap. */
function frames(page: Page, ms: number) {
  return page.evaluate(
    (ms) =>
      new Promise<{ fps: number; slowPct: number; p95Ms: number; worstMs: number; count: number }>((resolve) => {
        const gaps: number[] = [];
        let last = 0;
        const start = performance.now();
        const tick = (now: number) => {
          if (last) gaps.push(now - last);
          last = now;
          if (now - start < ms) requestAnimationFrame(tick);
          else {
            const s = [...gaps].sort((a, b) => a - b);
            const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
            resolve({ fps: 1000 / mean, slowPct: (100 * gaps.filter((g) => g > 33.4).length) / gaps.length, p95Ms: s[Math.floor(s.length * 0.95)]!, worstMs: s[s.length - 1]!, count: gaps.length });
          }
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}
const tidy = (f: Awaited<ReturnType<typeof frames>>) => ({ fps: round(f.fps), slowFramesPct: round(f.slowPct), p95GapMs: round(f.p95Ms), worstGapMs: round(f.worstMs) });

/** Counts drawing calls and remembers which canvases were ever drawn on. Slows drawing a little, so it is used only
 *  where the count is the point (never for the frame-rate numbers). */
const HOOK = () => {
  const w = window as unknown as { __p3: { draws: number; canvases: Set<HTMLCanvasElement> } };
  w.__p3 = { draws: 0, canvases: new Set() };
  const proto = CanvasRenderingContext2D.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const m of ["fill", "stroke", "drawImage", "fillRect"]) {
    const original = proto[m]!;
    proto[m] = function (this: unknown, ...a: unknown[]) {
      w.__p3.draws++;
      return original.apply(this, a);
    };
  }
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
    w.__p3.canvases.add(this);
    return (getContext as (...x: unknown[]) => unknown).apply(this, a);
  } as typeof getContext;
};
const drawsIn = async (page: Page, ms: number) => {
  const before = await page.evaluate(() => (window as unknown as { __p3: { draws: number } }).__p3.draws);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => (window as unknown as { __p3: { draws: number } }).__p3.draws)) - before;
};
const canvasMemory = (page: Page) =>
  page.evaluate(() => {
    const set = (window as unknown as { __p3: { canvases: Set<HTMLCanvasElement> } }).__p3.canvases;
    let bytes = 0;
    let attached = 0;
    for (const c of set) {
      if (!c.isConnected) continue;
      attached++;
      bytes += c.width * c.height * 4;
    }
    return { drawnCanvases: attached, megabytes: Math.round((bytes / 1048576) * 10) / 10, allCanvases: document.querySelectorAll("canvas").length };
  });

/** Every canvas that holds pixels right now, on the page or not (the player keeps its stage in one that is not). */
const heldCanvases = (page: Page) =>
  page.evaluate(() => {
    const set = (window as unknown as { __p3: { canvases: Set<HTMLCanvasElement> } }).__p3.canvases;
    let bytes = 0;
    const sizes: string[] = [];
    for (const c of [...set].sort((a, b) => b.width * b.height - a.width * a.height)) {
      if (c.width * c.height === 0) continue;
      sizes.push(`${c.width} x ${c.height}`);
      bytes += c.width * c.height * 4;
    }
    // The sizes are reported because the player can change its picture's size (its step down in sharpness) between two
    // readings, and a difference in megabytes then means two things at once.
    return { canvases: sizes.length, megabytes: Math.round((bytes / 1048576) * 10) / 10, sizes: sizes.slice(0, 6) };
  });

test("measure the exercise demonstrations", async ({ browser }) => {
  test.setTimeout(900_000);
  const result: Record<string, unknown> = {
    measuredAt: new Date().toISOString(),
    device: "Chromium, 390 x 844 CSS px at 3x pixel density (iPhone-sized), canvases drawn on the processor: no graphics chip in this machine",
  };

  // ---- Download size: the file that holds the animation engine and every exercise's movement data.
  const chunkDir = path.join(process.cwd(), ".next/static/chunks");
  const engineFiles = readdirSync(chunkDir)
    .filter((f) => f.endsWith(".js"))
    .filter((f) => readFileSync(path.join(chunkDir, f), "utf8").includes("Follow the written steps instead"));
  result.engineFile = engineFiles.map((f) => {
    const buf = readFileSync(path.join(chunkDir, f));
    return { file: f, kilobytes: round(buf.length / 1024), gzipKilobytes: round(gzipSync(buf, { level: 9 }).length / 1024) };
  });

  // ---- A signed-in phone-sized session.
  const plain: BrowserContext = await browser.newContext({ ...PHONE, storageState: noIntro });
  const page = await plain.newPage();
  await signUpAndConfirm(page, uniqueEmail("p3perf"));
  await completeOnboarding(page);
  const state = await plain.storageState();
  const client = await plain.newCDPSession(page);
  await client.send("Performance.enable");

  // Is the engine downloaded on screens that show no demonstration?
  await page.goto("/home");
  await page.waitForLoadState("networkidle");
  const engineOn = async () => {
    const names = await page.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name));
    return engineFiles.some((f) => names.some((n) => n.includes(f)));
  };
  result.engineDownloadedOnHome = await engineOn();

  // ---- The player on the exercise page: time to first picture, smoothness, memory.
  const players: Record<string, unknown> = {};
  for (const slug of PARTS.has("player") ? SLUGS : []) {
    const t0 = Date.now();
    await page.goto(`/train/exercises/${slug}`);
    await ready(page);
    const readyMs = Date.now() - t0;
    const quality = () => page.evaluate(() => document.querySelector("[data-exercise-motion]")!.getAttribute("data-quality") ?? "full");
    await page.waitForTimeout(1500); // the player's first second and a half, with nothing asked of the page
    const qualityAfterSettling = await quality();
    // Nothing that pauses the page comes before or during this window. (A forced clean-up of memory is a pause of its
    // own, and an early version of this file ran one here: the player then answered the pause, not its own speed.)
    const normal = tidy(await frames(page, 10_000));
    const canvas = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>("[data-exercise-motion] canvas")!;
      const wrap = document.querySelector("[data-exercise-motion]")!;
      return { backing: `${c.width} x ${c.height}`, megabytes: Math.round(((c.width * c.height * 4) / 1048576) * 10) / 10, quality: wrap.getAttribute("data-quality") ?? "full" };
    });
    const heapStart = await heapMb(client);
    await page.waitForTimeout(1000);
    const qualityAfterOnePause = await quality(); // the forced clean-up just above is one long pause: does the player answer it?
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const slowed = tidy(await frames(page, 10_000));
    await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const qualityAfterSlow = await quality();
    await page.waitForTimeout(20_000);
    const heapEnd = await heapMb(client);
    players[slug] = {
      readyMs,
      playing: normal,
      playingProcessorSlowed4x: slowed,
      canvas,
      quality: { afterSettling: qualityAfterSettling, after10sPlaying: canvas.quality, afterOneLongPause: qualityAfterOnePause, afterProcessorSlowed4x: qualityAfterSlow },
      jsHeapMb: { after12sPlaying: heapStart, after43sPlaying: heapEnd, growth: round(heapEnd - heapStart, 2) },
    };
  }
  if (PARTS.has("player")) result.player = players;

  // ---- Does opening one exercise after another leak? Follow links inside the app (no full reloads).
  if (PARTS.has("navigation")) {
    await page.goto("/train/exercises/back-squat");
    await ready(page);
    const leakStart = await heapMb(client);
    const trail: number[] = [];
    let hops = 0;
    for (let i = 0; i < HOPS; i++) {
      const link = page.locator('a[href^="/train/exercises/"]:not([href$="/history"])').filter({ hasNotText: "Exercise library" }).first();
      if (!(await link.count())) break;
      const href = await link.getAttribute("href");
      await link.click();
      await page.waitForURL(`**${href}`);
      await ready(page);
      hops++;
      // The heap every 12 pages: steady growth is a leak, a rise that levels off is a cache filling.
      if (hops % 12 === 0) trail.push(await heapMb(client));
    }
    const leakEnd = await heapMb(client);
    // Then the same two pages again and again (back, forward). Nothing new is opened, so memory that keeps rising here
    // is left behind by each visit; memory that stays level means the rise above was first-visit data being kept.
    const revisits = Math.min(REVISITS, hops);
    const revisitTrail: number[] = [];
    const aliveBeforeRevisits = await aliveElements(client);
    for (let i = 0; i < revisits; i++) {
      if (i % 2 === 0) await page.goBack();
      else await page.goForward();
      await ready(page);
      if ((i + 1) % 8 === 0) revisitTrail.push(await heapMb(client));
    }
    const revisitEnd = revisits ? await heapMb(client) : leakEnd;
    const aliveAfterRevisits = await aliveElements(client);
    const playersNow = await page.locator("[data-exercise-motion]").count();
    const canvasesNow = await page.locator("canvas").count();
    // The control: the same back and forward between two pages that show no exercise at all. What rises here too is
    // the app framework's own bookkeeping for a visit, not the demonstration's.
    const otherTrail: number[] = [];
    let aliveBeforeControl: Awaited<ReturnType<typeof aliveElements>> | null = null;
    let otherStart = revisitEnd;
    let otherVisits = 0;
    if (revisits) {
      for (const href of ["/nutrition", "/profile"]) {
        await page.locator(`a[href="${href}"]:visible`).first().click();
        await page.waitForURL(`**${href}`);
        await page.waitForTimeout(1200);
      }
      otherStart = await heapMb(client);
      aliveBeforeControl = await aliveElements(client);
      for (let i = 0; i < revisits; i++) {
        if (i % 2 === 0) await page.goBack();
        else await page.goForward();
        await page.waitForURL(i % 2 === 0 ? "**/nutrition" : "**/profile");
        await page.waitForTimeout(500);
        otherVisits++;
        if ((i + 1) % 8 === 0) otherTrail.push(await heapMb(client));
      }
    }
    const otherEnd = otherVisits ? await heapMb(client) : otherStart;
    const aliveAfterControl = otherVisits ? await aliveElements(client) : null;
    result.openingExercisesInARow = {
      opened: hops,
      jsHeapMb: { start: leakStart, every12Pages: trail, end: leakEnd, growth: round(leakEnd - leakStart, 2), perExercise: hops ? round((leakEnd - leakStart) / hops, 3) : null },
      thenTheSameTwoPagesAgain: { visits: revisits, jsHeapMb: { start: leakEnd, every8Visits: revisitTrail, end: revisitEnd, growth: round(revisitEnd - leakEnd, 2), perVisit: revisits ? round((revisitEnd - leakEnd) / revisits, 3) : null }, elementsStillAlive: { before: aliveBeforeRevisits, after: aliveAfterRevisits } },
      controlTwoPagesWithNoExercise: { pages: ["/nutrition", "/profile"], visits: otherVisits, jsHeapMb: { start: otherStart, every8Visits: otherTrail, end: otherEnd, growth: round(otherEnd - otherStart, 2), perVisit: otherVisits ? round((otherEnd - otherStart) / otherVisits, 3) : null }, elementsStillAlive: { before: aliveBeforeControl, after: aliveAfterControl } },
      playersOnTheLastExercisePage: playersNow,
      canvasesOnTheLastExercisePage: canvasesNow,
    };
  }
  await plain.close();

  // ---- Is anything drawn while the player is off screen, hidden or paused? And what does the exercise list hold?
  const counted = await browser.newContext({ ...PHONE, storageState: state });
  await counted.addInitScript(HOOK);
  // A control run: with P3_PERF_NO_THUMBS=1 no list thumbnail can be drawn, which shows how smoothly this machine
  // scrolls the list when the thumbnails cost nothing at all.
  if (process.env.P3_PERF_NO_THUMBS === "1") {
    await counted.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        if ((this.getAttribute("aria-label") ?? "").endsWith("(still)")) return null;
        return (real as (...a: unknown[]) => unknown).apply(this, args);
      } as typeof real;
    });
    result.listThumbnailsSwitchedOffForThisRun = true;
  }
  const p2 = await counted.newPage();
  const c2 = await counted.newCDPSession(p2);
  await c2.send("Performance.enable");
  if (PARTS.has("idle")) {
  await p2.goto("/train/exercises/back-squat");
  await ready(p2);
  await p2.waitForTimeout(1000);
  const visible = await drawsIn(p2, 2000);
  const heldPlaying = await heldCanvases(p2);
  await p2.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p2.waitForTimeout(600);
  const offScreen = await drawsIn(p2, 2000);
  await p2.evaluate(() => window.scrollTo(0, 0));
  await p2.waitForTimeout(600);
  const backOnScreen = await drawsIn(p2, 2000);
  // The tab going to the background, as the page sees it.
  await p2.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p2.waitForTimeout(300);
  const hidden = await drawsIn(p2, 2000);
  await p2.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).hidden;
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p2.waitForTimeout(600);
  await p2.getByRole("button", { name: "Pause demonstration" }).click();
  await p2.waitForTimeout(300);
  const paused = await drawsIn(p2, 2000);
  const heldPaused = await heldCanvases(p2);
  result.drawingCallsIn2Seconds = { playingOnScreen: visible, scrolledOffScreen: offScreen, backOnScreen, tabHidden: hidden, paused };
  // The picture's own canvas, plus (while playing only) the kept stage behind the athlete.
  result.canvasPixelsHeldByThePlayer = { whilePlaying: heldPlaying, afterPause: heldPaused };
  }

  if (PARTS.has("list")) {
    await p2.goto("/train/exercises");
    await p2.locator('a[href^="/train/exercises/"]').first().waitFor({ state: "visible" });
    await p2.waitForTimeout(1500);
    const rows = await p2.locator('a[href^="/train/exercises/"]').count();
    const listHeapStart = await heapMb(c2);
    const atLoad = { ...(await canvasMemory(p2)), holdingPixels: await heldCanvases(p2) };
    const engineOnList = await p2.evaluate((files) => performance.getEntriesByType("resource").some((r) => files.some((f) => r.name.includes(f))), engineFiles);
    // Scroll the whole list in steps of most of a screen, eight a second, with the frame gaps recorded throughout.
    const max = await p2.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    const steps = Math.ceil(max / 700) + 1;
    const smooth = frames(p2, steps * 125 + 600);
    const tScroll = Date.now();
    for (let i = 0; i < steps; i++) {
      await p2.evaluate((y) => window.scrollTo(0, y), Math.min(i * 700, max));
      await p2.waitForTimeout(125);
    }
    const whileScrolling = tidy(await smooth);
    const scrollSeconds = round((Date.now() - tScroll) / 1000);
    await p2.waitForTimeout(1500);
    const atBottom = { ...(await canvasMemory(p2)), holdingPixels: await heldCanvases(p2) };
    const listHeapEnd = await heapMb(c2);
    const stillDrawing = await drawsIn(p2, 2000);
    // And back to the top in one move, as a tap on the status bar does.
    await p2.evaluate(() => window.scrollTo(0, 0));
    await p2.waitForTimeout(1500);
    const backAtTop = { ...(await canvasMemory(p2)), holdingPixels: await heldCanvases(p2) };
    const blankInView = await p2.evaluate(() => {
      let blank = 0;
      for (const c of document.querySelectorAll("canvas")) {
        const r = c.getBoundingClientRect();
        if (r.bottom > 0 && r.top < window.innerHeight && c.width * c.height === 0) blank++;
      }
      return blank;
    });
    result.exerciseList = {
      rows,
      engineDownloaded: engineOnList,
      thumbnailsAtLoad: atLoad,
      scrolling: { screensScrolled: steps, seconds: scrollSeconds, ...whileScrolling },
      thumbnailsAtTheBottomAfterScrollingWholeList: atBottom,
      thumbnailsBackAtTheTop: { ...backAtTop, blankThumbnailsOnScreen: blankInView },
      jsHeapMb: { atLoad: listHeapStart, afterScroll: listHeapEnd, growth: round(listHeapEnd - listHeapStart, 2) },
      drawingCallsIn2SecondsAtRest: stillDrawing,
    };
  }
  await counted.close();

  if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
});
