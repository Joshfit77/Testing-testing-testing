import { execFileSync } from "node:child_process";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { GUIDE } from "../src/lib/demo/guide";
import { SAMPLE_MEMBER_ZONE, STATIC, detailPages, isCancelledPrefetch, visit, watch } from "./screen-checks";

/**
 * The private preview, toured as its owner would use it (scripts/preview, docs/PREVIEW.md): the preview's address
 * opens Home without signing in, every screen in the test guide and in the app's screen list opens without a crash,
 * a sign-in screen or a "not found", and the main things a member does can be done. Runs only against the preview
 * (E2E_PREVIEW=1 E2E_DEMO=1 E2E_BASE_URL=<its address>), in Chromium and in WebKit.
 */
test.skip(!process.env.E2E_PREVIEW, "needs the private preview (E2E_PREVIEW=1)");
test.describe.configure({ mode: "serial" });
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });

/** Screens that are neither in the guide nor in the shared list: every other signed-in address without a parameter. */
const MORE = [
  "/preview-guide", "/search?q=bench", "/coach/usage", "/faith/reminders", "/faith/journey/schedule", "/faith/biblical-ai/saved", "/faith/biblical-ai/studies/new",
  "/friends", "/friends/privacy", "/profile/accountability", "/profile/customize", "/nutrition/compare", "/nutrition/label", "/nutrition/photo", "/nutrition/scanner",
  "/nutrition/planner/prep", "/progress/reports", "/progress/sleep/method", "/progress/sleep/settings", "/progress/sleep/training", "/train/habits", "/train/workout",
  "/legal/terms", "/legal/privacy", "/legal/notices", "/legal/delete-account",
];

// The test database allows 30 sign-ins in five minutes from one address, and every fresh browser that opens the
// preview is one. So once the preview has let the sample member in, later tests start with that session (opening the
// address then finds them already signed in), and only the tests about arriving signed out arrive signed out.
let session: Awaited<ReturnType<BrowserContext["cookies"]>> | undefined;

/** Opening the preview's address: signed in as the sample member, on Home, nothing typed. */
async function open(page: Page) {
  if (session && !(await page.context().cookies()).length) await page.context().addCookies(session);
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  // The address redirects twice on its way to Home; WebKit can report the address before the last load has settled,
  // and a navigation started then would be interrupted.
  await page.waitForLoadState("load");
  await expect(page.getByTestId("demo-bar")).toBeVisible();
  session = (await page.context().cookies()).filter((c) => /^sb-.*-auth-token/.test(c.name));
}

async function setPlan(page: Page, plan: "free" | "pro") {
  const button = page.getByTestId(`demo-plan-${plan}`);
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && "next-action" in r.request().headers());
  await button.click();
  await saved;
  // The switch then refreshes the screen. When the plan was already the one chosen, aria-pressed is true at once, and
  // a navigation started before that refresh settles is interrupted in WebKit (seen 10 December 2026), so wait for the
  // switch to finish (aria-busy clears once the change and its refresh are done).
  await expect(page.getByRole("group", { name: "Demo membership" })).toHaveAttribute("aria-busy", "false");
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

test("the preview's address opens Home as the sample member, with no sign-in", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1, name: JORDAN })).toBeVisible();
  // The test guide is one tap from every screen.
  await page.getByTestId("demo-guide-link").click();
  await page.waitForURL(/\/preview-guide/);
  await expect(page.getByTestId("guide-link").first()).toBeVisible();
  expect(await page.getByTestId("guide-link").count()).toBe(GUIDE.reduce((n, s) => n + s.items.length, 0));
});

test("the version indicator names the build that is running: phase, branch, exact commit and build time", async ({ page }) => {
  await open(page);
  // The preview is started from this checkout and rebuilt whenever its commit changes, so the running build's commit
  // is this checkout's. The indicator reads it from the build itself, not from Git or GitHub while the app runs.
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const committed = Number(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" }).trim()) * 1000;

  const chip = page.getByTestId("demo-bar").getByTestId("preview-version");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("data-commit", head);
  await expect(chip.locator("summary")).toContainText(head.slice(0, 8));
  await chip.locator("summary").click();
  await expect(chip.getByTestId("preview-version-phase")).toHaveText(/^Phase 4: /);
  await expect(chip.getByTestId("preview-version-branch")).toHaveText(/\S/);
  await expect(chip.getByTestId("preview-version-commit")).toContainText(head);
  const built = Date.parse((await chip.getByTestId("preview-version-built").locator("time").getAttribute("datetime")) ?? "");
  expect(built, "built after the commit it was built from").toBeGreaterThanOrEqual(committed);
  expect(built, "built before now").toBeLessThanOrEqual(Date.now() + 60_000);
  await chip.locator("summary").click();

  // The test guide shows the same four facts in full.
  await page.goto("/preview-guide");
  const full = page.locator('section[data-testid="preview-version"]');
  await expect(full).toHaveAttribute("data-commit", head);
  await expect(full.getByTestId("preview-version-branch")).toHaveText(/\S/);
  await expect(full.getByTestId("preview-version-built")).toContainText("UTC");
});

test("every screen opens: the test guide's links, the app's screen list and one of each detail screen", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  await open(page);
  await setPlan(page, "pro");
  const origin = new URL(page.url()).origin;
  const errors = await watch(page, origin);
  const retries: string[] = [];
  const failures: string[] = [];
  // One screen: opened like a member would, then looked at. Each has its own time limit, so a screen that never
  // settles is named as a failure instead of stopping the whole tour.
  const look = async (path: string): Promise<string[]> => {
    const found: string[] = [];
    const before = errors.length;
    const status = (await visit(page, path, retries))?.status() ?? 0;
    await page.waitForLoadState("domcontentloaded");
    const at = new URL(page.url()).pathname;
    if (status >= 400) found.push(`${path}: status ${status}`);
    if (/^\/(login|signup|onboarding)/.test(at)) found.push(`${path}: sent to ${at}`);
    const text = await page.locator("body").innerText();
    if (/Application error|Something went wrong|Unhandled Runtime Error|This page couldn.t load/i.test(text)) found.push(`${path}: crash screen`);
    if (/This page could not be found|Page not found/i.test(text)) found.push(`${path}: not found`);
    // (The legal pages have no <main>: their text is the page's.)
    const main = (await page.locator("main").count()) ? await page.locator("main").first().innerText() : text;
    if (main.trim().length < 20) found.push(`${path}: empty screen`);
    const csp = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
    if (csp.length) found.push(`${path}: blocked by the CSP: ${csp.slice(0, 2).join(", ")}`);
    for (const e of errors.slice(before)) found.push(`${path}: ${e}`);
    return found;
  };
  const timings: [string, number][] = [];
  const revisited: string[] = [];
  const check = async (path: string) => {
    const t0 = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), 45_000)));
    const attempt = async () => {
      let found = await look(path);
      // The tour leaves each screen at once, which cancels whatever the screen before was still loading; WebKit can
      // report such a cancelled script as an error on the next screen. A screen with an error is opened once more,
      // left to settle, and judged on that second look: a real fault shows again.
      if (found.length) {
        revisited.push(`${path}: ${found[0]!.slice(path.length + 2, path.length + 80)}`);
        await page.waitForLoadState("networkidle").catch(() => null);
        found = await look(path);
      }
      failures.push(...found);
    };
    try {
      if ((await Promise.race([attempt(), limit])) === "late") failures.push(`${path}: did not finish loading in 45 s`);
    } catch (e) {
      failures.push(`${path}: did not load (${String(e).split("\n")[0]!.slice(0, 140)})`);
    } finally {
      clearTimeout(timer);
    }
    timings.push([path, Date.now() - t0]);
  };
  const paths = [...new Set([...GUIDE.flatMap((s) => s.items.map((i) => i.href)), ...STATIC, ...MORE])];
  for (const path of paths) await check(path);
  // Detail screens, found the way a member would find them: the first link of each kind on its list screen.
  const details = await detailPages(page, retries);
  const firstLink = async (list: string, prefix: string, not?: RegExp) => {
    await visit(page, list, retries);
    const hrefs = await page.locator(`main a[href^="${prefix}"]`).evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    return hrefs.find((h) => h.length > prefix.length && !(not && not.test(h)));
  };
  for (const [list, prefix, not] of [
    ["/train/history", "/train/history/", undefined],
    ["/train/templates", "/train/templates/", /\/new$/],
    ["/train/habits", "/train/habits/", undefined],
    ["/run?tab=log", "/run/activities/", undefined],
    ["/faith/journal", "/faith/journal/", /\/new/],
    ["/faith/memory", "/faith/memory/", undefined],
    ["/faith/studies/gospel", "/faith/studies/gospel/", undefined],
    ["/progress/reports", "/progress/reports/", undefined],
    ["/progress/sleep/history", "/progress/sleep/night/", undefined],
  ] as const) {
    const href = await firstLink(list, prefix, not);
    if (href) details.push(href);
    else test.info().annotations.push({ type: "no detail link", description: `${list} has no link starting ${prefix} for the sample member` });
  }
  for (const path of [...new Set(details)]) await check(path);
  test.info().annotations.push({ type: "screens opened", description: `${paths.length + new Set(details).size}` });
  const slow = timings.filter(([, ms]) => ms > 5000).map(([p, ms]) => `${p} ${Math.round(ms / 100) / 10} s`);
  if (slow.length) console.log(`preview tour: slower than 5 s: ${slow.join(", ")}`);
  if (revisited.length) console.log(`preview tour: opened a second time after an error on the first look: ${revisited.join(" | ")}`);
  console.log(`preview tour: ${paths.length + new Set(details).size} screens opened; retried navigations: ${retries.length}; cancelled prefetches (WebKit): ${errors.cancelledPrefetches ?? 0}`);
  expect(failures).toEqual([]);
});

test("the tab bar reaches every main area by tapping", async ({ page }) => {
  await open(page);
  for (const [name, url] of [["Train", /\/train/], ["Nutrition", /\/nutrition/], ["Faith", /\/faith/], ["You", /\/profile/], ["Home", /\/home/]] as const) {
    await page.getByRole("navigation").getByRole("link", { name, exact: true }).last().click();
    await page.waitForURL(url);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  }
});

test("a live workout: log a set, the rest timer runs, swap an exercise, finish and save", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.goto("/train");
  await page.locator("main").getByRole("link", { name: /Start workout|Start today's workout|Start/ }).first().click();
  await page.waitForURL(/\/train\/workout/);
  await page.getByLabel(/set 1 weight in lb/).first().fill("135");
  await page.getByLabel(/set 1 reps/).first().fill("8");
  await page.getByRole("button", { name: /Mark .* set 1 complete/ }).first().click();
  await expect(page.getByRole("timer", { name: "Rest timer" }).first()).toBeVisible();
  // Swap: the substitute sheet lists alternatives; picking one replaces the exercise.
  const swap = page.getByTestId("current-swap").first();
  if (await swap.count()) {
    const before = await page.getByTestId("current-exercise").first().innerText();
    await swap.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button").filter({ hasNotText: /close|cancel|keep/i }).first().click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("current-exercise").first()).not.toHaveText(before);
  }
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: "Finish & save" }).click();
  await expect(page.getByRole("heading", { name: "Workout complete" })).toBeVisible({ timeout: 30_000 });
});

test("nutrition: quick-add a meal and log water", async ({ page }) => {
  await open(page);
  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Quick add calories to breakfast" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Calories").fill("320");
  await dialog.getByRole("button", { name: "Add to breakfast" }).click();
  await expect(dialog.getByRole("status")).toHaveText(/^Added 320 kcal to breakfast\.$/i);
  await page.keyboard.press("Escape");
  const total = page.getByTestId("water-total");
  const before = await total.innerText();
  await page.getByRole("button", { name: "+500 ml" }).click();
  await expect(total).not.toHaveText(before);
});

test("faith: read a chapter, write a prayer, and find it in the journal", async ({ page }) => {
  await open(page);
  await page.goto("/faith/bible/john/3");
  await expect(page.locator("main")).toContainText("For God so loved the world");
  await page.goto("/faith/journal/new");
  const words = `Thank You for this day (${Date.now()}).`;
  await page.getByRole("textbox", { name: "Prayer", exact: true }).fill(words);
  await page.getByRole("button", { name: "Save entry" }).click();
  await page.waitForURL(/\/faith\/journal$/);
  await expect(page.locator("main")).toContainText(words.slice(0, 22));
});

test("Free and Pro: the switch changes what the member has, at once", async ({ page }) => {
  await open(page);
  await setPlan(page, "free");
  await page.goto("/faith/biblical-ai/studies/new");
  await expect(page.locator("main")).toContainText(/Pro All Access/);
  await setPlan(page, "pro");
  await page.goto("/profile/billing");
  await expect(page.locator("main")).toContainText(/Pro All Access/);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});

// Added at the Phase 4 final checkpoint (2026-12-03): the tour opened the coach's screen but asked it nothing, so a
// codespace whose database had missed an update's changes was not caught by it.
test("the AI coach answers a question, and says the answer is simulated", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  await setPlan(page, "pro");
  await page.goto("/coach");
  const box = page.getByLabel("Message the AI coach");
  const question = "Is creatine a steroid?";
  await expect(async () => {
    await box.fill(question);
    await expect(box).toHaveValue(question, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  const replies = page.getByTestId("coach-reply");
  const before = await replies.count();
  // The coach takes a few messages a minute from each member; when the allowance is used it says so and keeps the
  // message, and the test does what a member would: waits, and taps Try again.
  const tooQuick = page.getByText("You're sending messages quickly");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(replies.nth(before).or(tooQuick)).toBeVisible({ timeout: 30_000 });
  if (await tooQuick.isVisible()) {
    await page.waitForTimeout(61_000);
    await page.getByRole("button", { name: "Try again" }).click();
  }
  await expect(replies).toHaveCount(before + 1, { timeout: 30_000 });
  await expect(replies.last()).toContainText("Simulated demo reply");
  await expect(replies.last()).toContainText("not an anabolic steroid");
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});

/**
 * Found in the owner's second and third use (2026-12-01): the preview opened on Create account with no way on to
 * Home. Every way of arriving that isn't a deliberate sign-out has to end on the sample member's Home.
 */
// The sample member's first name: "Jordan" unless the preview was given another (DEMO_MEMBER_NAME, the owner's demo).
const SAMPLE_FIRST_NAME = (process.env.DEMO_MEMBER_NAME ?? "").trim().split(/\s+/)[0] || "Jordan";
const JORDAN = new RegExp(`^Good (morning|afternoon|evening), ${SAMPLE_FIRST_NAME}`);
async function onJordansHome(page: Page) {
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  await page.waitForLoadState("load");
  await expect(page.getByRole("heading", { level: 1, name: JORDAN })).toBeVisible();
}

test("a saved or restored address (Create account, sign-in, onboarding, a screen inside the app) opens as the sample member", async ({ browser, baseURL }) => {
  for (const address of ["/signup", "/onboarding"]) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto(address);
    await onJordansHome(page);
    await context.close();
  }
  // A screen inside the app, opened cold, opens as that screen.
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto("/train");
  await page.waitForURL(/\/train$/, { timeout: 30_000 });
  await expect(page.getByTestId("demo-bar")).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await context.close();
});

test("whatever an earlier visit left in the browser (a half-made account, a session the database no longer knows), the preview opens as the sample member", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  // An earlier visit: signed out, started as a new member, and left in the middle of onboarding.
  await open(page);
  await page.goto("/profile");
  await page.getByRole("button", { name: "Sign out", exact: true }).last().click();
  session = undefined; // signing out ends that session everywhere
  await page.waitForURL(/\/login/);
  await page.getByRole("button", { name: "Start as a new member" }).click();
  await page.waitForURL(/\/onboarding/);
  // While they are at it, the half-made account is theirs: its screens stay put.
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/onboarding/);
  // Coming back later: the sign-out's marker has run out, and the half-made session is still in the browser.
  const host = new URL(baseURL!).hostname;
  const halfMade = (await context.cookies()).filter((c) => c.name !== "ngf_preview_flows" && c.name !== "ngf_preview_entering");
  // The browser's cookies are swapped with no page of the app open: an open page keeps making its own requests, and
  // one sent with the swapped-in cookies would be answered by clearing them, whichever session is current by then.
  const arriveWith = async (cookies: typeof halfMade, address: string) => {
    await page.goto("about:blank");
    await context.clearCookies();
    await context.addCookies(cookies);
    await page.goto(address);
  };
  for (const address of ["/onboarding", "/"]) {
    await arriveWith(halfMade, address);
    await onJordansHome(page);
  }
  // A session cookie the test database doesn't know (the database was rebuilt since the last visit).
  const leftover = halfMade.find((c) => /^sb-.*-auth-token/.test(c.name));
  expect(leftover, "the app's session cookie").toBeTruthy();
  const unknown = [{ name: leftover!.name, value: "base64-eyJhY2Nlc3NfdG9rZW4iOiJnb25lIiwicmVmcmVzaF90b2tlbiI6ImdvbmUifQ", domain: host, path: "/" }] as typeof halfMade;
  for (const address of ["/signup", "/nutrition"]) {
    await arriveWith(unknown, address);
    if (address === "/nutrition") {
      await page.waitForURL(/\/nutrition$/, { timeout: 30_000 });
      await expect(page.getByTestId("demo-bar")).toBeVisible();
    } else await onJordansHome(page);
  }
  await context.close();
});

test("signing out shows the sign-in screen with the separate flows; the preview's address opens Home again", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    if (!isCancelledPrefetch(e.message, new URL(page.url()).origin)) errors.push(e.message);
  });
  await open(page);
  await page.goto("/profile");
  await page.getByRole("button", { name: "Sign out", exact: true }).last().click();
  session = undefined; // signing out ends that session everywhere
  await page.waitForURL(/\/login/);
  await expect(page.getByRole("button", { name: "Explore with sample data" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start as a new member" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Create (an |your )?account|Sign up/i }).first()).toBeVisible();
  await open(page);
  expect(errors).toEqual([]);
});
