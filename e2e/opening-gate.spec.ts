import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import bsb from "../src/data/bsb-passages.json";
import { completeOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

/**
 * The opening plays on every full load (fresh launch, reload, reopening) and never on in-app navigation. It shows
 * the gate with the door shut and waits: nothing ends it by itself. Tapping the door (or Enter Narrow Gate) swings it
 * open on its hinge, then the camera moves through the doorway into the light and the app appears.
 * The rest of the suite switches it off with the test flag (playwright.config.ts); these tests remove it.
 */
const FLAG = "ngf.e2e.noIntro";
const VERSE = (bsb as { passages: Record<string, string> }).passages["Matthew 7:13–14"]!;
const NONE: BrowserContextOptions["storageState"] = { cookies: [], origins: [] };

const opening = (page: Page) => page.getByRole("dialog", { name: "Narrow Gate Fitness opening" });
const introState = (page: Page) => page.evaluate(() => document.documentElement.dataset.intro);

async function freshContext(browser: Browser, opts: BrowserContextOptions = {}) {
  return browser.newContext({ ...opts, storageState: NONE });
}

/** A context with the intro switched off, as in the rest of the suite. */
async function quietContext(browser: Browser, opts: BrowserContextOptions = {}) {
  const origin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
  return browser.newContext({ ...opts, storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: FLAG, value: "1" }] }] } });
}

/** Resolves when every animation in the overlay that has an end has finished, so the final frame can be checked. */
async function waitForAnimations(page: Page, selector: string) {
  await page.evaluate(async (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`${sel} missing`);
    // A cancelled animation rejects `finished` with an AbortError (the spec's behaviour); it has nothing left to wait
    // for, so it counts as done rather than failing the wait.
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)));
  }, selector);
}

/**
 * Everything the page went through from its first moment: the opening's states, the most gates ever on the page,
 * and how many times the door's swing (ngs-open) started.
 */
type GateLog = { states: string[]; arts: string[]; maxGates: number; swings: number; doorSetAt: number | null };
async function watchGate(page: Page) {
  await page.addInitScript(() => {
    const log = { states: [] as string[], arts: [] as string[], maxGates: 0, swings: 0, doorSetAt: null as number | null };
    (window as unknown as { __gate: typeof log }).__gate = log;
    document.addEventListener(
      "animationstart",
      (e) => {
        if (e.animationName === "ngs-open") log.swings += 1;
      },
      true,
    );
    // (This runs as the document is created, before it has a root element: watch the document itself.)
    const note = () => {
      const d = document.documentElement;
      if (!d) return;
      const s = d.dataset.intro ?? "";
      if (s && log.states.at(-1) !== s) log.states.push(s);
      const a = d.dataset.introArt ?? "";
      if (a && log.arts.at(-1) !== a) log.arts.push(a);
      if (d.dataset.introDoor && log.doorSetAt === null) log.doorSetAt = performance.now();
      log.maxGates = Math.max(log.maxGates, document.querySelectorAll("[data-testid=animated-narrow-door]").length);
    };
    new MutationObserver(note).observe(document, { attributes: true, childList: true, subtree: true });
    const tick = () => {
      note();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () => page.evaluate(() => (window as unknown as { __gate: GateLog }).__gate);
}
/** Enter Narrow Gate, pressed as a person would once it shows. */
async function enterGate(page: Page) {
  const enter = opening(page).getByRole("button", { name: "Enter Narrow Gate" });
  await expect(enter).toBeVisible();
  await enter.click({ force: true });
}
/** The door itself: a real button laid over the door leaf. */
const doorButton = (page: Page) => opening(page).getByRole("button", { name: "Open the narrow gate" });
/** Taps the door itself, as a person would: a touch on a phone, a click elsewhere, at the middle of the leaf. */
async function openDoor(page: Page) {
  const b = doorButton(page);
  await expect(b).toBeVisible();
  const box = (await b.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}
/** The door leaf's angle about its hinge, in degrees (0 = shut, 80 = open). */
const doorAngle = (page: Page) =>
  page.evaluate(() => {
    const m = getComputedStyle(document.querySelector(".ngo .ngs-door")!).transform.match(/matrix3d\(([^)]+)\)/);
    if (!m) return 0;
    const c = m[1]!.split(",").map(Number);
    return (Math.atan2(-c[2]!, c[0]!) * 180) / Math.PI;
  });

/** One frame of the entrance, filmed from inside the page. */
type Frame = { t: number; state: string; present: boolean; angle: number; scale: number; white: number; light: number; door: boolean; props: string[] };
/**
 * Starts filming the overlay frame by frame from inside the page (a loop on the test side can miss a whole 1 s move
 * when each round trip to a busy browser takes hundreds of milliseconds). Each frame records the state, the door's
 * angle, the camera push, the white light, the open door's light, whether data-intro-door is set and which properties the overlay's running
 * animations change (CSS and Web Animations). It stops once the opening is done (or after 20 s). `tapAt` is when the
 * first click reached the door or Enter Narrow Gate. Read the result with `filmed`.
 */
async function startFilm(page: Page) {
  await page.evaluate(() => {
    const d = document.documentElement;
    const film = { frames: [] as Frame[], tapAt: NaN };
    document.addEventListener(
      "click",
      (e) => {
        const t = e.target as Element | null;
        if (Number.isNaN(film.tapAt) && t?.closest?.("[data-intro-open],[data-intro-enter]")) film.tapAt = performance.now();
      },
      true,
    );
    const start = performance.now();
    (window as unknown as { __ngFilm: Promise<typeof film> }).__ngFilm = new Promise((resolve) => {
      const frame = () => {
        const door = document.querySelector(".ngo .ngs-door");
        const push = document.querySelector(".ngo .ngs-push");
        const white = document.querySelector(".ngo .ngo-white");
        const light = document.querySelector(".ngo .ngs-light");
        const overlay = document.querySelector("[data-testid=opening-overlay]");
        const m = door ? getComputedStyle(door).transform.match(/matrix3d\(([^)]+)\)/) : null;
        const c = m ? m[1]!.split(",").map(Number) : [1, 0, 0];
        const props = overlay
          ? overlay
              .getAnimations({ subtree: true })
              .filter((a) => a.playState === "running" && Number(a.effect!.getTiming().duration) > 1)
              .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p))))
          : [];
        film.frames.push({
          t: performance.now(),
          state: d.dataset.intro ?? "",
          present: Boolean(door),
          angle: (Math.atan2(-c[2]!, c[0]!) * 180) / Math.PI,
          scale: push ? new DOMMatrix(getComputedStyle(push).transform).a : 1,
          white: white ? Number(getComputedStyle(white).opacity) : 0,
          light: light ? Number(getComputedStyle(light).opacity) : 0,
          door: Boolean(d.dataset.introDoor),
          props: [...new Set(props)],
        });
        if (d.dataset.intro === "done" || performance.now() - start > 20_000) resolve(film);
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __ngFilm: Promise<{ frames: Frame[]; tapAt: number }> }).__ngFilm);
}
/** Asserts that a film shows an animated swing: the door moves through the middle, never back, and is fully open before the camera moves in. */
function expectSwingThenPush(frames: Frame[]) {
  // Once the opening is done the overlay removes itself, so its last frame has no door to measure; until then the
  // door is on the page in every frame.
  const after = frames.filter((f) => f.state !== "play" && f.state !== "done");
  expect(after.length).toBeGreaterThan(0);
  expect(after.every((f) => f.present)).toBe(true);
  // An animated swing, not a jump: some frame catches the door part-way open.
  expect(after.some((f) => f.angle > 5 && f.angle < 75)).toBe(true);
  // It never swings back.
  for (let i = 1; i < after.length; i++) expect(after[i]!.angle).toBeGreaterThanOrEqual(after[i - 1]!.angle - 0.5);
  // The door stands fully open before the camera has moved in noticeably (the scene 1.5x).
  const near = after.find((f) => f.scale >= 1.5);
  expect(near).toBeDefined();
  expect(near!.angle).toBeGreaterThan(78.5);
  // While the door swings, the camera hasn't moved.
  for (const f of after.filter((x) => x.state === "opening")) expect(f.scale).toBeLessThan(1.01);
}

/** After the entrance: no overlay, and no gate anywhere on the page. */
async function inside(page: Page) {
  await expect(opening(page)).toHaveCount(0);
  await expect(page.locator("[data-testid=animated-narrow-door]")).toHaveCount(0);
  expect(await introState(page)).toBe("done");
}

type Box = { x: number; y: number; width: number; height: number };
/** What the page filmed of the move into the light after Enter Narrow Gate (see the first test). */
type Film = { frames: number; first: number; maxScale: number; maxWhite: number; animations: string[] };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe("opening gate", () => {
  test("plays on every reload and fresh launch, never on tab navigation; the door, Enter, Skip and Escape end it, and nothing ends it by itself", async ({ page, context }) => {
    test.setTimeout(240_000);
    await signUpAndConfirm(page, uniqueEmail("gate"));
    await completeOnboarding(page);
    // From onboarding to Home is in-app navigation: no intro.
    await expect(opening(page)).toHaveCount(0);
    await page.evaluate((f) => localStorage.removeItem(f), FLAG);
    const log = await watchGate(page);

    // Reload: it plays, with the verse. Enter Narrow Gate opens the door, then moves the camera through the doorway:
    // the scene grows, the light fills the screen, then the app fades in.
    await page.reload();
    const o = opening(page);
    await expect(o).toBeVisible();
    await expect(o.getByText("Matthew 7:13–14 (BSB)")).toBeVisible();
    await expect(o.getByTestId("animated-narrow-door")).toBeVisible();
    // Nothing moves on by itself, so there is no race with the press. The move into the light (after the door's
    // swing) is filmed from inside the page, frame by frame from the moment it starts: a loop on the test side can
    // miss the whole 1 s push when each round trip to a busy browser takes hundreds of milliseconds.
    const enter = o.getByRole("button", { name: "Enter Narrow Gate" });
    await expect(enter).toBeVisible();
    await page.evaluate(() => {
      const d = document.documentElement;
      const push = document.querySelector(".ngo .ngs-push")!;
      const white = document.querySelector(".ngo-white")!;
      const sample = () => ({ scale: new DOMMatrix(getComputedStyle(push).transform).a, white: Number(getComputedStyle(white).opacity) });
      (window as unknown as { __ngFilm: Promise<Film> }).__ngFilm = new Promise<Film>((resolve) => {
        const film: Film = { frames: 0, first: NaN, maxScale: 1, maxWhite: 0, animations: [] };
        const frame = () => {
          const m = sample();
          film.frames += 1;
          if (Number.isNaN(film.first)) film.first = m.white;
          film.maxScale = Math.max(film.maxScale, m.scale);
          film.maxWhite = Math.max(film.maxWhite, m.white);
          if (d.dataset.intro === "entering" && film.frames < 600) requestAnimationFrame(frame);
          else resolve(film);
        };
        const observer = new MutationObserver(() => {
          if (d.dataset.intro !== "entering") return;
          observer.disconnect();
          film.animations = [...push.getAnimations(), ...white.getAnimations()].map((a) => (a as CSSAnimation).animationName);
          requestAnimationFrame(frame);
        });
        observer.observe(d, { attributes: true, attributeFilter: ["data-intro"] });
      });
    });
    await enter.click({ force: true });
    const film = await page.evaluate(() => (window as unknown as { __ngFilm: Promise<Film> }).__ngFilm);
    // Enter played the door first: it is not a skip.
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    // The move starts the camera push and the light together, as a move and not a cut: on the first frame the
    // light has not yet filled the screen; by the end the scene has grown past 2.5x and the light is full.
    expect(film.animations).toEqual(expect.arrayContaining(["ngs-push-now", "ngo-flood"]));
    expect(film.frames).toBeGreaterThan(0);
    expect(film.first).toBeLessThan(0.3);
    expect(film.maxScale).toBeGreaterThan(2.5);
    expect(film.maxWhite).toBeGreaterThan(0.9);
    await expect(o).toHaveCount(0);
    expect(await introState(page)).toBe("done");

    // The five tabs: in-app navigation never replays it, and the app is usable underneath.
    const nav = page.getByRole("navigation", { name: "Main sections" }).last();
    for (const [name, url] of [
      ["Train", /\/train/],
      ["Nutrition", /\/nutrition/],
      ["Faith", /\/faith/],
      ["You", /\/profile/],
      ["Home", /\/home/],
    ] as const) {
      await nav.getByRole("link", { name }).click();
      await page.waitForURL(url);
      await expect(o).toHaveCount(0);
      expect(await introState(page)).toBe("done");
    }

    // Reload again: plays again; Skip dismisses.
    await page.reload();
    await expect(o).toBeVisible();
    await o.getByRole("button", { name: "Skip intro" }).click();
    await expect(o).toHaveCount(0);

    // Escape dismisses.
    await page.reload();
    await expect(o).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(o).toHaveCount(0);

    // Left alone it waits at the shut door: it doesn't end by itself. Tapping the door leads in, then the app works.
    await page.reload();
    await expect(o).toBeVisible();
    await page.waitForTimeout(6000);
    await expect(o).toBeVisible();
    expect(await introState(page)).toBe("play");
    expect(await doorAngle(page)).toBeLessThan(1);
    await openDoor(page);
    await expect(o).toHaveCount(0, { timeout: 8000 });
    expect(await introState(page)).toBe("done");
    await nav.getByRole("link", { name: "Train" }).click();
    await page.waitForURL(/\/train/);

    // Reopening the app (a new window on the same device, still signed in) plays it too.
    const again = await context.newPage();
    await again.goto("/home");
    await expect(opening(again)).toBeVisible();
    await again.close();
  });

  test("never interrupts a workout or a GPS recording in progress, and stays off sign-in and legal pages", async ({ browser }) => {
    const ctx = await freshContext(browser);
    const page = await ctx.newPage();
    await page.goto("/legal/privacy");
    expect(await introState(page)).toBe("off");
    await expect(opening(page)).toHaveCount(0);
    await page.goto("/login");
    expect(await introState(page)).toBe("off");

    await page.evaluate(() => localStorage.setItem("ngf.workout.draft.user-1", JSON.stringify({ name: "Day A" })));
    await page.goto("/");
    expect(await introState(page)).toBe("off");
    await expect(opening(page)).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem("ngf.workout.draft.user-1"));

    const track = (status: string) => JSON.stringify({ track: { version: 2, status, startedAt: Date.now() - 600_000 }, guidedDayId: null });
    await page.evaluate((t) => localStorage.setItem("run.recording.user-1", t), track("recording"));
    await page.goto("/");
    expect(await introState(page)).toBe("off");
    await page.evaluate((t) => localStorage.setItem("run.recording.user-1", t), track("finished"));
    await page.goto("/");
    expect(await introState(page)).toBe("play");
    await expect(opening(page)).toBeVisible();
    await ctx.close();
  });

  const SIZES = [
    { name: "iPhone SE", width: 375, height: 667, dpr: 2 },
    { name: "iPhone SE (1st gen)", width: 320, height: 568, dpr: 2 },
    { name: "iPhone 15", width: 393, height: 852, dpr: 3 },
    { name: "iPhone 15 Pro Max", width: 430, height: 932, dpr: 3 },
    { name: "iPhone landscape", width: 844, height: 390, dpr: 3 },
    { name: "iPad", width: 820, height: 1180, dpr: 2 },
    { name: "desktop", width: 1440, height: 900, dpr: 1 },
  ];

  for (const s of SIZES) {
    test(`${s.name}: the door waits shut, is a button exactly over the leaf, opens on its hinge when tapped, and Matthew 7:13–14 is fully readable`, async ({ browser }) => {
      const ctx = await freshContext(browser, { viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr, isMobile: s.width < 1000, hasTouch: s.width < 1000 });
      const page = await ctx.newPage();
      await page.goto("/");
      const o = opening(page);
      await expect(o).toBeVisible();

      // The verse: the verified BSB text, fully on screen, legible, not covered by the buttons or the hint.
      await waitForAnimations(page, ".ngo-verse");
      await waitForAnimations(page, ".ngo-hint");
      // (The scene's slow drift towards the door ends at 3.9 s; measure once it is still.)
      await waitForAnimations(page, ".ngo .ngs-drift");
      await waitForAnimations(page, ".ngo .ngo-gate");
      const quote = o.locator("blockquote");
      await expect(quote).toHaveText(`“${VERSE}”`);
      const vp = page.viewportSize()!;
      // The words never cover the gate: the logo sits above the arch, the verse below the doorway.
      const scene = (await o.locator(".ngs-base").boundingBox())!;
      const brand = (await o.locator(".ngo-brand").boundingBox())!;
      const verseBox = (await quote.boundingBox())!;
      if (s.width < s.height) {
        // 0.205: the top of the keystone over the arch.
        expect(brand.y + brand.height).toBeLessThanOrEqual(scene.y + 0.205 * scene.height + 4);
        expect(verseBox.y).toBeGreaterThanOrEqual(scene.y + 0.6 * scene.height - 6);
      }
      const q = (await quote.boundingBox())!;
      const cap = (await o.getByText("Matthew 7:13–14 (BSB)").boundingBox())!;
      const hintEl = o.getByText("Tap the door to enter");
      await expect(hintEl).toBeVisible();
      const hint = (await hintEl.boundingBox())!;
      const enter = (await o.getByRole("button", { name: "Enter Narrow Gate" }).boundingBox())!;
      const skip = (await o.getByRole("button", { name: "Skip intro" }).boundingBox())!;
      for (const b of [q, cap, hint, enter, skip]) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
        expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
      }
      expect(overlaps(skip, q) || overlaps(skip, cap) || overlaps(skip, enter) || overlaps(skip, hint)).toBe(false);
      expect(overlaps(enter, q) || overlaps(enter, cap) || overlaps(enter, hint)).toBe(false);
      expect(overlaps(hint, q) || overlaps(hint, cap)).toBe(false);
      const style = await quote.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { size: parseFloat(cs.fontSize), color: cs.color, opacity: getComputedStyle(el.parentElement!).opacity };
      });
      expect(style.size).toBeGreaterThanOrEqual(15);
      expect(style.opacity).toBe("1");
      expect(style.color).toBe("rgb(242, 237, 226)");
      // Buttons are comfortable touch targets without being oversized.
      expect(enter.height).toBeGreaterThanOrEqual(44);
      expect(enter.height).toBeLessThanOrEqual(56);
      expect(skip.height).toBeGreaterThanOrEqual(44);

      // The door is a button laid exactly over the leaf (each edge within 2 px or 3% of the leaf's size).
      const door = o.getByTestId("gate-door");
      const leaf = (await door.boundingBox())!;
      const btn = (await doorButton(page).boundingBox())!;
      const tolX = Math.max(2, 0.03 * leaf.width);
      const tolY = Math.max(2, 0.03 * leaf.height);
      expect(Math.abs(btn.x - leaf.x)).toBeLessThanOrEqual(tolX);
      expect(Math.abs(btn.x + btn.width - (leaf.x + leaf.width))).toBeLessThanOrEqual(tolX);
      expect(Math.abs(btn.y - leaf.y)).toBeLessThanOrEqual(tolY);
      expect(Math.abs(btn.y + btn.height - (leaf.y + leaf.height))).toBeLessThanOrEqual(tolY);
      expect(btn.width).toBeGreaterThanOrEqual(24);
      expect(btn.height).toBeGreaterThanOrEqual(44);
      // Taps reach it: in the middle of the leaf, and just outside its left edge (the slightly larger target).
      const hits = await page.evaluate(
        (b) => [document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2), document.elementFromPoint(b.x - 8, b.y + b.height / 2)].map((el) => el?.getAttribute("data-testid") ?? el?.tagName ?? "nothing"),
        btn,
      );
      expect(hits).toEqual(["gate-door-button", "gate-door-button"]);
      // Shut and waiting: no swing has started.
      expect(await door.evaluate((el) => el.getAnimations().length)).toBe(0);
      expect((await door.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform))).m11).toBeCloseTo(1, 3);
      expect(await introState(page)).toBe("play");

      // Tapped, the door is a real 3D swing: shut at first, rotated 80° (inward, about its hinge) at the end.
      await page.evaluate(() => {
        (window as unknown as { __swung: Promise<{ m11: number; m13: number }> }).__swung = new Promise((resolve) => {
          document.addEventListener("animationend", (e) => {
            if (e.animationName !== "ngs-open") return;
            const m = new DOMMatrix(getComputedStyle(e.target as Element).transform);
            resolve({ m11: m.m11, m13: m.m13 });
          });
        });
      });
      await openDoor(page);
      const swings = await door.evaluate((el) => el.getAnimations().map((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform))));
      expect(swings).toHaveLength(1);
      expect(swings[0]![0]).toMatch(/rotateY\(0(deg)?\)/);
      expect(swings[0]!.at(-1)).toMatch(/rotateY\(80deg\)/);
      const m = await page.evaluate(() => (window as unknown as { __swung: Promise<{ m11: number; m13: number }> }).__swung);
      expect(m.m11).toBeCloseTo(Math.cos((80 * Math.PI) / 180), 3);
      expect(m.m13).toBeCloseTo(-Math.sin((80 * Math.PI) / 180), 3);
      await inside(page);
      await ctx.close();
    });
  }

  test("reduced motion (device or in-app setting): nothing moves, the door waits shut, the verse is readable, a tap shows the door open with its light, still, and fades straight in", async ({ browser }) => {
    test.setTimeout(120_000);
    for (const how of ["device", "in-app"] as const) {
      const ctx = await freshContext(browser, how === "device" ? { reducedMotion: "reduce" } : {});
      const page = await ctx.newPage();
      if (how === "in-app") {
        await page.goto("/legal/privacy");
        await page.evaluate(() => localStorage.setItem("ngf.reduceMotion", "1"));
      }
      const log = await watchGate(page);
      await page.goto("/");
      const o = opening(page);
      await expect(o).toBeVisible();
      // Only fades: no animation in the overlay changes position, size or rotation. The global reduced-motion rule
      // turns every transition into a 0.01 ms one (WebKit lists the focus ring's), which can't be seen: skip those.
      const props = await page.evaluate(() =>
        document
          .querySelector("[data-testid=opening-overlay]")!
          .getAnimations({ subtree: true })
          .filter((a) => Number(a.effect!.getTiming().duration) > 1)
          .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)))),
      );
      expect(props).toContain("opacity");
      expect(props.filter((p) => !["opacity", "visibility", "pointerEvents"].includes(p))).toEqual([]);
      // The door is shown shut, and the words are readable.
      const m = await o.getByTestId("gate-door").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform));
      expect(m.m11).toBeCloseTo(1, 3);
      await expect(o.locator("blockquote")).toHaveText(`“${VERSE}”`);
      await expect(o.getByText("Tap the door to enter")).toBeVisible();
      // It waits, as everywhere else.
      await page.waitForTimeout(8000);
      await expect(o).toBeVisible();
      expect(await introState(page)).toBe("play");
      // A tap on the door shows it open with its light on, still (the approved reduced-motion picture), and fades
      // straight in: no swing, no Web Animation on the door, nothing but fades, quickly.
      const filmed = await startFilm(page);
      await openDoor(page);
      const film = await filmed();
      await inside(page);
      expect(film.frames.length).toBeGreaterThan(0);
      for (const f of film.frames) {
        expect(f.scale).toBeCloseTo(1, 3);
        expect(f.props.filter((p) => !["opacity", "visibility", "pointerEvents"].includes(p))).toEqual([]);
        if (f.state === "play") {
          // Before the tap: shut, the light off.
          expect(f.angle).toBeLessThan(1);
          expect(f.door).toBe(false);
          expect(f.light).toBeLessThan(0.01);
        } else {
          // From the tap on the door is marked open, and it is never part-way (no swing): shut for at most the first
          // frame or two (the app-wide reduced-motion rule turns any style change into a 0.01 ms transition, which
          // starts on the next frame), then open at 80°.
          expect(f.door).toBe(true);
          if (f.present) expect(f.angle < 1 || f.angle > 79.5).toBe(true);
        }
      }
      // Open with its light on at once, and open and lit from then on until the opening has gone (in its "done" frame
      // the overlay is already display: none, so nothing is drawn or measured there).
      const after = film.frames.filter((f) => f.state !== "play" && f.state !== "done" && f.present);
      const first = after.findIndex((f) => f.angle > 79.5);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(after[first]!.t - film.tapAt).toBeLessThan(400);
      for (const f of after.slice(first)) {
        expect(f.angle).toBeGreaterThan(79.5);
        expect(f.light).toBeGreaterThan(0.99);
      }
      expect(after.slice(first).some((f) => f.state === "entering")).toBe(true);
      const doneAt = film.frames.find((f) => f.state === "done")!.t;
      expect(doneAt - film.tapAt).toBeLessThan(1500);
      expect((await log()).states).toEqual(["play", "entering", "done"]);
      expect((await log()).swings).toBe(0);
      await ctx.close();
    }
  });

  test("screen readers and keyboards: a labelled dialog that says what to do, the door a labelled button, Enter and Space open it, the page beneath inert", async ({ browser }) => {
    const ctx = await freshContext(browser);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    const o = opening(page);
    await expect(o).toBeVisible();
    await expect(o).toHaveAttribute("aria-modal", "true");
    // The dialog's description tells a screen reader the verse and what to do.
    const described = await o.evaluate((el) =>
      (el.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" "),
    );
    expect(described).toContain(VERSE);
    expect(described).toContain("Tap the door to enter");
    // The door is reachable by role and name (it is not hidden from assistive technology).
    await expect(doorButton(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("[data-testid=opening-overlay]")))).toBe(true);
    // No focus ring is drawn at launch: focus starts on the dialog itself.
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("opening-overlay");
    // Tab cycles between Skip, the door and Enter (once Enter Narrow Gate has appeared), in that order.
    await expect(o.getByRole("button", { name: "Enter Narrow Gate" })).toBeVisible();
    const visited: string[] = [];
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      visited.push(
        await page.evaluate(() => {
          const a = document.activeElement;
          return a?.closest("[data-testid=opening-overlay]") ? (a.getAttribute("aria-label") ?? a.textContent ?? "") : "OUTSIDE";
        }),
      );
    }
    expect(visited).toEqual(["Skip intro", "Open the narrow gate", "Enter Narrow Gate", "Skip intro", "Open the narrow gate"]);
    // The focused door shows the gold focus ring.
    const ring = await page.evaluate(() => {
      const a = document.activeElement!;
      const cs = getComputedStyle(a);
      return { visible: a.matches(":focus-visible"), style: cs.outlineStyle, color: cs.outlineColor };
    });
    expect(ring).toEqual({ visible: true, style: "solid", color: "rgb(247, 231, 180)" });
    // Enter on the door opens it, and the entrance plays out.
    await page.keyboard.press("Enter");
    await expect(o).toHaveCount(0);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    // Focus carries on in the page the gate opened onto (its main region), not at the top of the document.
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? "")).toBe("MAIN");
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe("none");
    // Nothing beneath stays inert.
    expect(await page.evaluate(() => Array.from(document.body.children).some((el) => (el as HTMLElement).inert))).toBe(false);

    // Space on the door opens it too.
    const second = await ctx.newPage();
    await second.goto("/");
    await expect(opening(second)).toBeVisible();
    await expect.poll(() => second.evaluate(() => Boolean(document.activeElement?.closest("[data-testid=opening-overlay]")))).toBe(true);
    await second.keyboard.press("Tab");
    await second.keyboard.press("Tab");
    expect(await second.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Open the narrow gate");
    await second.keyboard.press("Space");
    await expect.poll(() => introState(second)).not.toBe("play");
    expect(["opening", "entering", "done"]).toContain(await introState(second));
    expect(await second.evaluate(() => document.documentElement.dataset.introDoor)).toBe("open");
    await expect(opening(second)).toHaveCount(0);
    await ctx.close();

    // axe-core finds nothing wrong with the dialog while it waits (bypassCSP only lets the checker's script load).
    const axeCtx = await freshContext(browser, { bypassCSP: true });
    const a11y = await axeCtx.newPage();
    await a11y.goto("/");
    await expect(opening(a11y)).toBeVisible();
    await expect(opening(a11y).getByRole("button", { name: "Enter Narrow Gate" })).toBeVisible();
    await a11y.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
    const found = await a11y.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } }).axe;
      const r = await axe.run(".ngo", { runOnly: { type: "rule", values: ["aria-hidden-focus", "button-name", "aria-dialog-name", "nested-interactive", "aria-valid-attr-value", "color-contrast"] } });
      return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
    });
    expect(found).toEqual([]);
    await axeCtx.close();
  });

  test("welcome screen: the place beyond the gate (no gate of its own), brand, the verse, Start free and Sign in, nothing clipped", async ({ browser }) => {
    for (const s of [SIZES[0]!, SIZES[1]!, SIZES[2]!, SIZES[3]!, SIZES[6]!]) {
      const ctx = await quietContext(browser, { viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.dpr });
      const page = await ctx.newPage();
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1, name: "Narrow Gate Fitness" })).toBeVisible();
      // The opening is the only gate: the page itself draws none (the overlay, off here, is the only one on the page).
      await expect(page.locator("main [data-testid=animated-narrow-door]")).toHaveCount(0);
      await expect(page.locator("main .ngs")).toHaveCount(0);
      const quote = page.locator("main blockquote");
      await expect(quote).toHaveText(`“${VERSE}”`);
      const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
      expect(Math.abs(title.x + title.width / 2 - s.width / 2)).toBeLessThan(3);
      expect((await quote.boundingBox())!.y).toBeGreaterThan(title.y + title.height);
      await expect(page.getByRole("link", { name: "Start free" })).toHaveAttribute("href", "/signup");
      // On every current iPhone (667 pt tall and up) both choices are on the first screen, without scrolling.
      if (s.height >= 667) {
        const start = (await page.getByRole("link", { name: "Start free" }).boundingBox())!;
        expect(start.y + start.height).toBeLessThanOrEqual(s.height);
      }
      await expect(page.getByRole("main").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
      // No sideways scrolling and no text cut off in the hero.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(s.width);
      const clipped = await page.evaluate(() =>
        Array.from(document.querySelectorAll("header *, main section:first-of-type *"))
          .filter((el) => el.children.length === 0 && el.textContent?.trim())
          .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible")
          .map((el) => el.textContent),
      );
      expect(clipped).toEqual([]);
      // The brand never wraps onto two lines.
      const brand = page.getByRole("heading", { level: 1 }).locator("span").first();
      expect((await brand.boundingBox())!.height).toBeLessThan(40);
      await page.getByRole("link", { name: "Start free" }).click();
      await page.waitForURL(/\/signup/);
      await ctx.close();
    }
  });
});

test.describe("one gate: the opening is the app's only entrance, and opens onto the right place", () => {
  const PHONE: BrowserContextOptions = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

  test("a new person: the gate opens straight onto the welcome page, which draws no second gate", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    await openDoor(page);
    await inside(page);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByRole("heading", { level: 1, name: "Narrow Gate Fitness" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Start free" })).toBeVisible();
    const g = await log();
    expect(g.maxGates).toBe(1);
    expect(g.states).toEqual(["play", "opening", "entering", "done"]);
    // In-app navigation (Sign in, then the logo back to the welcome page) neither replays the opening nor draws a gate.
    await page.getByRole("main").getByRole("link", { name: "Sign in" }).click();
    await page.waitForURL(/\/login/);
    await page.getByRole("link", { name: "Narrow Gate Fitness home" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await expect(page.getByRole("link", { name: "Start free" })).toBeVisible();
    await inside(page);
    expect((await log()).maxGates).toBe(1);
    await ctx.close();
  });

  test("someone who has signed in on this phone before, signed out now: the gate opens onto sign-in; a reload doesn't replay it", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const base = test.info().project.use.baseURL ?? "http://localhost:3000";
    await ctx.addCookies([{ name: "ngf_member", value: "1", url: base }]);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    await page.waitForURL(/\/login$/);
    await expect(opening(page)).toBeVisible();
    await enterGate(page);
    await inside(page);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect((await log()).maxGates).toBe(1);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    await page.reload();
    expect(await introState(page)).toBe("off");
    await expect(opening(page)).toHaveCount(0);
    await ctx.close();
  });

  test("signed in: the gate opens onto Home; with onboarding unfinished, onto onboarding; never twice", async ({ page }) => {
    test.setTimeout(240_000);
    // Unfinished onboarding: a confirmed account that hasn't answered the questions yet.
    await signUpAndConfirm(page, uniqueEmail("gate-onb"));
    await page.waitForURL(/\/onboarding/);
    await page.evaluate((f) => localStorage.removeItem(f), FLAG);
    await page.goto("/");
    await page.waitForURL(/\/onboarding/);
    await expect(opening(page)).toBeVisible();
    await enterGate(page);
    await inside(page);
    await expect(page.getByRole("heading", { level: 1, name: "Welcome to Narrow Gate Fitness" })).toBeVisible();
    // A reload of onboarding (not a launch) doesn't replay it.
    await page.reload();
    expect(await introState(page)).toBe("off");

    // Finished onboarding: Home.
    await page.evaluate((f) => localStorage.setItem(f, "1"), FLAG);
    await completeOnboarding(page);
    await page.evaluate((f) => localStorage.removeItem(f), FLAG);
    const log = await watchGate(page);
    await page.goto("/");
    await page.waitForURL(/\/home/);
    await expect(opening(page)).toBeVisible();
    await openDoor(page);
    await inside(page);
    await expect(page.getByRole("navigation", { name: "Main sections" }).last()).toBeVisible();
    const g = await log();
    expect(g.maxGates).toBe(1);
    expect(g.states).toEqual(["play", "opening", "entering", "done"]);
    // Tab navigation never replays it.
    await page.getByRole("navigation", { name: "Main sections" }).last().getByRole("link", { name: "Train" }).click();
    await page.waitForURL(/\/train/);
    await inside(page);
  });

  test("tapping Enter Narrow Gate again and again starts one entrance only", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    const enter = opening(page).getByRole("button", { name: "Enter Narrow Gate" });
    await expect(enter).toBeVisible();
    const box = (await enter.boundingBox())!;
    for (let i = 0; i < 6; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    // The door swung once.
    expect((await log()).swings).toBe(1);
    // Any taps after the overlay went landed on the welcome page, which is where they belong; no second entrance.
    expect(new URL(page.url()).pathname).toBe("/");
    await ctx.close();
  });

  test("the door, then Enter while it is still opening: one entrance, the door finishes its swing before the camera moves, and never swings back", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    await openDoor(page);
    // Wait for the door to be part-way open, then press Enter (the button works from the moment it exists).
    await expect.poll(() => doorAngle(page), { timeout: 15_000, intervals: [30] }).toBeGreaterThan(5);
    const film = await page.evaluate(
      () =>
        new Promise<{ angle: number; scale: number }[]>((resolve) => {
          const door = document.querySelector(".ngo .ngs-door")!;
          const push = document.querySelector(".ngo .ngs-push")!;
          const frames: { angle: number; scale: number }[] = [];
          const read = () => {
            const m = getComputedStyle(door).transform.match(/matrix3d\(([^)]+)\)/);
            const c = m ? m[1]!.split(",").map(Number) : [1, 0, 0];
            frames.push({ angle: (Math.atan2(-c[2]!, c[0]!) * 180) / Math.PI, scale: new DOMMatrix(getComputedStyle(push).transform).a });
          };
          read();
          (document.querySelector("[data-intro-enter]") as HTMLElement).click();
          const tick = () => {
            read();
            const st = document.documentElement.dataset.intro;
            if (frames.length < 600 && frames.at(-1)!.scale < 2 && (st === "opening" || st === "entering")) requestAnimationFrame(tick);
            else resolve(frames);
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(film[0]!.angle).toBeLessThan(79);
    // By the time the camera has moved in noticeably (the scene 1.5x), the door stands fully open; it never swings back.
    const near = film.find((f) => f.scale >= 1.5);
    if (near) expect(near.angle).toBeGreaterThan(78.5);
    for (let i = 1; i < film.length; i++) expect(film[i]!.angle).toBeGreaterThanOrEqual(film[i - 1]!.angle - 0.5);
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    expect((await log()).swings).toBe(1);
    await ctx.close();
  });

  test("if the gate's pictures fail to load, a drawn gate takes their place; Enter and the drawn door still lead in", async ({ browser }) => {
    for (const how of ["enter", "door"] as const) {
      const ctx = await freshContext(browser, PHONE);
      const page = await ctx.newPage();
      await page.route("**/opening/gate-*.webp", (route) => route.abort());
      const log = await watchGate(page);
      await page.goto("/");
      await expect(opening(page)).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.introArt)).toBe("missing");
      const drawn = await page.evaluate(() => getComputedStyle(document.querySelector(".ngo .ngs-scene")!, "::before").content);
      expect(drawn).not.toBe("none");
      expect(await introState(page)).toBe("play");
      if (how === "enter") await enterGate(page);
      else await openDoor(page);
      await inside(page);
      await expect(page.getByRole("link", { name: "Start free" })).toBeVisible();
      expect((await log()).maxGates).toBe(1);
      expect((await log()).states).toContain("opening");
      await ctx.close();
    }
  });

  test("on a slow connection the sequence waits briefly for the gate's pictures, then shows the gate, still waiting for a tap", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    await page.route("**/opening/gate-*.webp", async (route) => {
      await new Promise((r) => setTimeout(r, 4000));
      await route.continue().catch(() => null);
    });
    const log = await watchGate(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    expect((await log()).arts[0]).toBe("loading");
    // It doesn't wait for long: the sequence starts within about a second and a quarter, pictures or not.
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.introArt), { timeout: 3000 }).toBe("ready");
    // The art arriving doesn't open the door: it still waits for a tap.
    expect(await introState(page)).toBe("play");
    expect(await page.evaluate(() => document.documentElement.dataset.introDoor)).toBeUndefined();
    await enterGate(page);
    await inside(page);
    await ctx.close();
  });

  test("leaving the app while the gate waits keeps the wait; leaving while the door opens fades it out instead of resuming", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    const setVisibility = (v: "hidden" | "visible") =>
      page.evaluate((state) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
        document.dispatchEvent(new Event("visibilitychange"));
      }, v);
    // Away for well over a second while the gate waits: on return it is still waiting at the shut door.
    await setVisibility("hidden");
    await page.waitForTimeout(1300);
    await setVisibility("visible");
    await page.waitForTimeout(800);
    await expect(opening(page)).toBeVisible();
    expect(await introState(page)).toBe("play");
    expect(await page.evaluate(() => document.documentElement.dataset.introDoor ?? null)).toBeNull();
    expect(await doorAngle(page)).toBeLessThan(1);
    await expect(doorButton(page)).toBeVisible();
    expect((await log()).states).toEqual(["play"]);
    // The door still leads in.
    await openDoor(page);
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    await expect(page.getByRole("link", { name: "Start free" })).toBeVisible();

    // Away while the door is opening: on return it fades out (no half-played swing resumed). Done in one go inside
    // the page, so the return is well inside the swing and the hold on the open doorway (2.55 s) on a busy machine.
    const again = await ctx.newPage();
    const log2 = await watchGate(again);
    await again.goto("/");
    await expect(opening(again)).toBeVisible();
    await expect(doorButton(again)).toBeVisible();
    const atReturn = await again.evaluate(async () => {
      const d = document.documentElement;
      const set = (state: string) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      (document.querySelector("[data-intro-open]") as HTMLElement).click();
      const before = d.dataset.intro;
      set("hidden");
      await new Promise((r) => setTimeout(r, 1200));
      const away = d.dataset.intro;
      set("visible");
      return { before, away, after: d.dataset.intro };
    });
    expect(atReturn).toEqual({ before: "opening", away: "opening", after: "leaving" });
    await inside(again);
    expect((await log2()).states).toEqual(["play", "opening", "leaving", "done"]);
    await ctx.close();
  });

  test("the gate waits: after 8 s with no tap the door is still shut and the app not entered", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    const o = opening(page);
    await expect(o).toBeVisible();
    await page.waitForTimeout(8500);
    const now = await page.evaluate(() => {
      const d = document.documentElement;
      const door = document.querySelector(".ngo .ngs-door")!;
      const overlay = document.querySelector("[data-testid=opening-overlay]")!;
      return {
        state: d.dataset.intro,
        door: d.dataset.introDoor ?? null,
        doorAnimations: door.getAnimations().length,
        m11: new DOMMatrix(getComputedStyle(door).transform).m11,
        scale: new DOMMatrix(getComputedStyle(document.querySelector(".ngo .ngs-push")!).transform).a,
        white: Number(getComputedStyle(document.querySelector(".ngo .ngo-white")!).opacity),
        opacity: getComputedStyle(document.querySelector(".ngo")!).opacity,
        // Every element beneath the overlay, including any added while the gate waited (named if one is not inert).
        beneathInert: Array.from(document.body.children)
          .filter((el) => el !== overlay && !el.contains(overlay))
          .filter((el) => !(el as HTMLElement).inert)
          .map((el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""))
          .join(",") || true,
      };
    });
    expect(now).toEqual({ state: "play", door: null, doorAnimations: 0, m11: 1, scale: 1, white: 0, opacity: "1", beneathInert: true });
    expect(await doorAngle(page)).toBeLessThan(1);
    expect(new URL(page.url()).pathname).toBe("/");
    expect((await log()).states).toEqual(["play"]);
    await expect(o.getByText("Tap the door to enter")).toBeVisible();
    await expect(doorButton(page)).toBeVisible();
    await ctx.close();
  });

  test("tapping the door swings it open on its hinge, then moves into the light and lands on the welcome page", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    await expect(opening(page).getByText("Tap the door to enter")).toBeVisible();
    const filmed = await startFilm(page);
    await openDoor(page);
    const film = await filmed();
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    expect((await log()).swings).toBe(1);
    expectSwingThenPush(film.frames);
    expect(Math.max(...film.frames.map((f) => f.scale))).toBeGreaterThan(2.5);
    expect(Math.max(...film.frames.map((f) => f.white))).toBeGreaterThan(0.9);
    // The open, lit doorway holds before the camera moves (the approved automatic opening's pause, 0.95 s): frames
    // with the door fully open and the camera still span most of a second, and the move starts no sooner than the
    // swing and the hold allow.
    const held = film.frames.filter((f) => f.state === "opening" && f.angle > 79.5);
    expect(held.length).toBeGreaterThan(0);
    expect(held.at(-1)!.t - held[0]!.t).toBeGreaterThan(600);
    for (const f of held) expect(f.scale).toBeLessThan(1.01);
    // By the end of the hold the door's light is fully on.
    expect(held.at(-1)!.light).toBeGreaterThan(0.99);
    const enteringAt = film.frames.find((f) => f.state === "entering")!.t;
    expect(enteringAt - film.tapAt).toBeGreaterThan(2300);
    // About 3.75 s from the tap to the app (the door 1.6 s, the hold 0.95 s, then the move into the light 1.2 s).
    const doneAt = film.frames.find((f) => f.state === "done")!.t;
    expect(doneAt - film.tapAt).toBeGreaterThan(3300);
    expect(doneAt - film.tapAt).toBeLessThan(8000);
    await expect(page.getByRole("link", { name: "Start free" })).toBeVisible();

    // The tap starts it at once: a click on the door is "opening" in the same moment.
    await page.reload();
    await expect(doorButton(page)).toBeVisible();
    expect(
      await page.evaluate(() => {
        (document.querySelector("[data-intro-open]") as HTMLElement).click();
        return [document.documentElement.dataset.intro, document.documentElement.dataset.introDoor];
      }),
    ).toEqual(["opening", "open"]);
    await inside(page);
    await ctx.close();
  });

  test("Enter Narrow Gate plays the door, not a skip", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    const enter = opening(page).getByRole("button", { name: "Enter Narrow Gate" });
    await expect(enter).toBeVisible();
    const filmed = await startFilm(page);
    // Which animations move the camera once it moves into the light.
    await page.evaluate(() => {
      const d = document.documentElement;
      const el = document.querySelector(".ngo .ngs-push")!;
      (window as unknown as { __push: Promise<string[]> }).__push = new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          if (d.dataset.intro !== "entering") return;
          obs.disconnect();
          resolve(el.getAnimations().map((a) => (a as CSSAnimation).animationName));
        });
        obs.observe(d, { attributes: true, attributeFilter: ["data-intro"] });
      });
    });
    await enter.click({ force: true });
    const film = await filmed();
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    expect((await log()).swings).toBe(1);
    expectSwingThenPush(film.frames);
    expect(await page.evaluate(() => (window as unknown as { __push: Promise<string[]> }).__push)).toEqual(["ngs-push-now"]);
    await ctx.close();
  });

  test("a double tap on the door starts one entrance", async ({ browser }) => {
    const ctx = await freshContext(browser, PHONE);
    const page = await ctx.newPage();
    const log = await watchGate(page);
    await page.goto("/");
    const b = doorButton(page);
    await expect(b).toBeVisible();
    const box = (await b.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(50);
    await page.touchscreen.tap(x, y);
    for (let i = 0; i < 6; i++) await page.touchscreen.tap(x, y);
    await inside(page);
    expect((await log()).states).toEqual(["play", "opening", "entering", "done"]);
    expect((await log()).swings).toBe(1);
    // No tap fell through to the page while the gate was showing.
    expect(new URL(page.url()).pathname).toBe("/");
    await ctx.close();
  });
});
