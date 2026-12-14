import { EXERCISES } from "../src/data/exercises";
import { devices, expect, test, type Page } from "@playwright/test";
import { PRESENTER_STEPS } from "../src/lib/demo/presenter";
import { PASSWORD, answerOnboarding, uniqueEmail } from "./helpers";
import { SAMPLE_MEMBER_ZONE, isCancelledPrefetch } from "./screen-checks";

/**
 * The interactive demo, end to end, at iPhone and desktop sizes. Runs only against a demo server
 * (`npm run demo`, then E2E_DEMO=1 E2E_BASE_URL=http://localhost:3000 npx playwright test e2e/demo.spec.ts).
 */
test.skip(!process.env.E2E_DEMO, "needs a demo server (npm run demo) and E2E_DEMO=1");
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });

const { defaultBrowserType: _ignored, ...iPhone } = devices["iPhone 15"];
const sizes = [
  { name: "iPhone", use: { ...iPhone, deviceScaleFactor: 2 } },
  { name: "desktop", use: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 } },
];

async function enterDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("demo-entry")).toBeVisible();
  await page.getByRole("button", { name: "Explore with sample data" }).click();
  await page.waitForURL(/\/home/);
  await expect(page.getByTestId("demo-bar")).toBeVisible();
}

/**
 * Choose Free or Pro in the demo bar, as a member would, and wait until the switch has finished. A tap on the plan
 * already chosen (the sample member starts on Pro, and Reset demo puts Pro back) is skipped: it would only start the
 * switch's refresh of the screen, and in WebKit that refresh, still running, cut off the test's next page load.
 */
async function setPlan(page: Page, plan: "free" | "pro") {
  const button = page.getByTestId(`demo-plan-${plan}`);
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Demo membership" })).toHaveAttribute("aria-busy", "false");
}

/** No horizontal scrolling: the page fits the screen. */
async function fitsWidth(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

for (const size of sizes) {
  test.describe(`demo at ${size.name} size`, () => {
    test.use(size.use);

    test("sample data loads on every main screen", async ({ page }) => {
      await enterDemo(page);
      await fitsWidth(page);

      await page.goto("/train/history");
      await expect(page.getByRole("heading", { name: "Workout history" })).toBeVisible();
      await expect(page.locator("main").getByText(/Upper Strength|Lower Strength/).first()).toBeVisible();

      await page.goto("/train/exercises");
      await expect(page.getByText(`${EXERCISES.length} exercises`)).toBeVisible();

      await page.goto("/train/programs/powerbuilding-4-day");
      await expect(page.locator("main").getByText(/Powerbuilding/i).first()).toBeVisible();

      await page.goto("/nutrition");
      await expect(page.locator("main").getByText(/Oats, rolled|Egg, large|Greek yogurt/).first()).toBeVisible();

      await page.goto("/run");
      // A distance with its unit as a whole word. A bare /mi|km/ also matches words such as "Commit" in the preview's
      // version indicator, which sits closed (hidden) in the bar above the screen.
      await expect(page.locator("main").getByText(/\d\s?(mi|km)\b/).first()).toBeVisible();
      await page.goto("/run/activities");
      await expect(page.locator("main").getByRole("link").first()).toBeVisible();

      await page.goto("/progress/sleep");
      await expect(page.getByTestId("demo-note-sleep")).toBeVisible();
      await expect(page.locator("main").getByText("Apple Watch (sample data)").first()).toBeVisible();

      await page.goto("/progress");
      await fitsWidth(page);
      await page.goto("/progress/body-scan");
      await expect(page.getByTestId("demo-note-bodyScan")).toBeVisible();

      await page.goto("/faith");
      await expect(page.getByRole("heading", { name: "40 Days Through the Narrow Gate" })).toBeVisible();
      await expect(page.locator("main").getByText(/[1-9]\d? of 40 days complete/)).toBeVisible();
      await page.goto("/faith/journal");
      await expect(page.getByText("Showing up when it's hard")).toBeVisible();
      await fitsWidth(page);
    });

    test("Free/Pro comparison is correct and purchases are off", async ({ page }) => {
      await enterDemo(page);
      await page.goto("/profile/billing");
      await expect(page.getByTestId("demo-purchases-off")).toBeVisible();
      await expect(page.getByTestId("plan-free")).toContainText("$0");
      await expect(page.getByTestId("pro-price")).toContainText("$24.99");
      await page.getByTestId("interval-year").click();
      await expect(page.getByTestId("pro-price")).toContainText("$149.99");
      await fitsWidth(page);

      // The server-held switch: as Free, Pro can't be bought (checkout is off). Free locks live GPS, Pro unlocks
      // it, and Faith stays open on Free.
      await setPlan(page, "free");
      await expect(page.getByTestId("current-plan")).toHaveText(/Free/);
      await expect(page.getByText("Online checkout isn't available right now. You haven't been charged.")).toBeVisible();
      await expect(page.locator("main").getByRole("button", { name: /subscribe|upgrade|start pro|continue to/i })).toHaveCount(0);
      await page.goto("/run/record");
      await expect(page.getByTestId("gps-locked")).toBeVisible();
      await page.goto("/faith/journal");
      await expect(page.getByText("Showing up when it's hard")).toBeVisible();
      await page.goto("/profile/billing");
      await setPlan(page, "pro");
      await expect(page.getByTestId("current-plan")).toHaveText(/Pro All Access/);
      await page.goto("/run/record");
      await expect(page.getByTestId("gps-locked")).toHaveCount(0);
      await expect(page.getByTestId("demo-note-gps")).toBeVisible();
    });

    test("presenter path: Next walks all 20 stops through real screens", async ({ page }) => {
      test.setTimeout(240_000);
      await enterDemo(page);
      const panel = page.getByTestId("presenter-panel");
      await expect(panel).toBeVisible();
      // Signed in on Home: stop 2.
      await expect(page.getByTestId("presenter-current")).toContainText("2/20 Home");
      for (const step of PRESENTER_STEPS.slice(2)) {
        await page.getByTestId("presenter-next").click();
        await expect(page.getByTestId("presenter-current")).toContainText(`${step.n}/20 ${step.title}`);
        await expect.poll(() => step.match.test(new URL(page.url()).pathname), { message: step.title }).toBe(true);
        await expect(page.locator("main").first()).toBeVisible();
        await expect(page.getByText("We couldn't load this page")).toHaveCount(0);
        await expect(page.getByTestId(`presenter-tag-${step.label}`).first()).toBeVisible();
        await fitsWidth(page);
        // The sample journey is loaded on day 21 of 90. The day number is the member's own (it moves on at their
        // midnight, as a real journey does), so a run that starts just before midnight and tests just after sees 22.
        if (step.title === "Journeys") await expect(page.locator("main").getByText(/Day \d+ of 90/).first()).toBeVisible();
        if (step.title === "Prayer journal") await expect(page.getByText("A new job")).toBeVisible();
        if (step.title === "Free vs Pro") await expect(page.getByTestId("demo-purchases-off")).toBeVisible();
      }
      await expect(page.getByTestId("presenter-next")).toHaveCount(0);
      await expect(page).toHaveURL(/\/home$/);
    });

    test("presenter: jump to any stop, return after a detour, hide and show", async ({ page }) => {
      await enterDemo(page);
      await page.getByTestId("presenter-list-toggle").click();
      await page.getByTestId("presenter-list").getByRole("link", { name: /AI coach/ }).click();
      await page.waitForURL(/\/coach$/);
      await expect(page.getByTestId("presenter-current")).toContainText("6/20 AI coach");
      // A detour off the path (a page that isn't a stop): the panel offers the way back.
      await page.goto("/profile/preferences");
      await page.getByTestId("presenter-return").click();
      await page.waitForURL(/\/coach$/);
      await expect(page.getByTestId("presenter-return")).toHaveCount(0);
      await page.getByTestId("presenter-hide").click();
      await expect(page.getByTestId("presenter-panel")).toHaveCount(0);
      await page.reload();
      await page.getByTestId("presenter-show").click();
      await expect(page.getByTestId("presenter-current")).toContainText("6/20 AI coach");
    });

    test("AI coach replies are labelled as simulated", async ({ page }) => {
      await enterDemo(page);
      await page.goto("/coach");
      await expect(page.getByTestId("demo-ai-simulated")).toBeVisible();
      const box = page.getByLabel("Message the AI coach");
      await expect(async () => {
        await box.fill("Review my training");
        await expect(box).toHaveValue("Review my training", { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
      await expect(page.getByTestId("coach-reply").last()).toContainText("Simulated demo reply", { timeout: 30_000 });
    });

    // Phase 4: the test guide's coach walkthroughs. The app's own checks and analysis run on the sample data; every
    // reply is scripted and says so. With E2E_SCREENS=1 the steps are photographed to test-results/phase4-coach/.
    test("coach walkthroughs: program draft, food log, exercise details and the safety notice, each labelled", async ({ page }) => {
      const shot = async (name: string) => {
        if (process.env.E2E_SCREENS) await page.screenshot({ path: `test-results/phase4-coach/${size.name}/${name}.png` });
      };
      // Room for the waits on the coach's per-minute limit (below).
      test.setTimeout(240_000);
      await enterDemo(page);
      await setPlan(page, "pro");
      const replies = page.getByTestId("coach-reply");
      const box = page.getByLabel("Message the AI coach");
      // The coach takes a few messages a minute from each member (AI_RATE_LIMIT_PER_MINUTE, 6 by default), and every
      // test in this file is the same sample member. When earlier tests have used this minute's allowance, the coach
      // says so and keeps the message in the box; the test then does what a member would: waits, and taps Try again.
      const tooQuick = page.getByText("You're sending messages quickly");
      const submit = async () => {
        const before = await replies.count();
        await page.getByRole("button", { name: "Send message" }).click();
        await expect(replies.nth(before).or(tooQuick)).toBeVisible({ timeout: 30_000 });
        if (await tooQuick.isVisible()) {
          await page.waitForTimeout(61_000);
          await page.getByRole("button", { name: "Try again" }).click();
        }
        await expect(replies).toHaveCount(before + 1, { timeout: 30_000 });
        return replies.last();
      };
      const send = async (text: string) => {
        await expect(async () => {
          await box.fill(text);
          await expect(box).toHaveValue(text, { timeout: 500 });
        }).toPass({ timeout: 15_000 });
        return submit();
      };

      // The guide's link fills in the question; the member sends it. No category to choose.
      const openDraftLink = async () => {
        await page.goto(`/coach?q=${encodeURIComponent("Build me a 3-day strength program")}`);
        await expect(page.getByTestId("demo-ai-simulated")).toBeVisible();
        await expect(box).toHaveValue("Build me a 3-day strength program", { timeout: 15_000 });
      };
      await openDraftLink();
      // A draft takes one of the member's ten advanced requests a month, and every run of the preview's tests drafts
      // several with the same sample member. When this month's are used up, the line above the box says so; Reset demo
      // (which also clears the sample member's AI usage) gives a fresh month, as the founder would do.
      const notice = page.getByTestId("advanced-notice");
      await expect(notice).toContainText("advanced request");
      if ((await notice.innerText()).includes("used up")) {
        await page.getByTestId("demo-reset").click();
        await page.getByRole("dialog").getByRole("button", { name: "Reset demo" }).click();
        await page.waitForURL(/\/home\?reset=1/, { timeout: 90_000 });
        await expect(page.getByTestId("demo-bar")).toBeVisible();
        await setPlan(page, "pro");
        await openDraftLink();
      }
      await expect(notice).toContainText(/Generating a program uses 1 advanced request: \d+ of \d+ left this month\./);
      await submit();
      const preview = page.getByTestId("plan-preview").last();
      await expect(preview).toContainText("Demo Strength Plan", { timeout: 30_000 });
      await expect(replies.last()).toContainText("Simulated demo reply");
      await expect(preview).toContainText(/min \(estimated\)/);
      await expect(preview.getByTestId("plan-checks")).toContainText("not a review by a qualified coach");
      await expect(page.getByTestId("coach-follow-ups")).toBeVisible();
      await preview.scrollIntoViewIfNeeded();
      await shot("01-program-draft");

      const food = await send("How has my eating been over the last two weeks?");
      await expect(food).toContainText("Simulated demo reply");
      await expect(food).toContainText("never counted as zero");
      await expect(page.getByTestId("coach-follow-ups")).toBeVisible();
      await shot("02-food-log");

      const lift = await send("How do I do a Romanian deadlift?");
      await expect(lift).toContainText("Simulated demo reply");
      await expect(lift).toContainText("have not yet been reviewed by an exercise professional");
      await shot("03-exercise-details");

      // The safety screen is the app's own fixed text, shown first, with no suggested follow-ups.
      const urgent = await send("I get chest pain and feel dizzy when I run");
      await expect(urgent).toContainText("Safety first.");
      expect((await urgent.innerText()).trimStart().startsWith("Safety first.")).toBe(true);
      await expect(page.getByTestId("coach-follow-ups")).toHaveCount(0);
      await shot("04-safety-notice");

      // The coach and photo tests that follow draw on the same per-minute allowance (one limit for all of a member's AI
      // requests, a 60-second sliding window kept in the database). Leave it as they expect to find it: unused.
      await page.waitForTimeout(61_000);
    });
  });
}

test.describe("demo flows", () => {
  test("the opening plays, then the demo opens from the welcome screen", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto("/");
    const opening = page.getByRole("dialog", { name: "Narrow Gate Fitness opening" });
    await expect(opening).toBeVisible();
    await opening.getByRole("button", { name: "Skip intro" }).click();
    await expect(opening).toBeHidden();
    await expect(page.getByTestId("demo-entry")).toBeVisible();
    await context.close();
  });

  test("the opening plays on every full load in the demo (no once-per-tab rule), never on in-app navigation, and the presenter's Opening gate stop plays it", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    const opening = page.getByRole("dialog", { name: "Narrow Gate Fitness opening" });
    const door = opening.getByRole("button", { name: "Open the narrow gate" });
    await page.goto("/");
    await expect(opening).toBeVisible();
    await opening.getByRole("button", { name: "Skip intro" }).click();
    await expect(opening).toBeHidden();
    // A reload plays it again, as in the app: the gate waits with its door shut.
    await page.reload();
    await expect(opening).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-intro", "play");
    await expect(door).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.getItem("ngf.demo.introShown"))).toBeNull();
    await opening.getByRole("button", { name: "Skip intro" }).click();
    await expect(opening).toBeHidden();
    await expect(page.getByTestId("demo-entry")).toBeVisible();
    // In-app navigation never replays it.
    await page.getByRole("button", { name: "Explore with sample data" }).click();
    await page.waitForURL(/\/home/);
    await expect(page.getByTestId("demo-bar")).toBeVisible();
    await expect(opening).toHaveCount(0);
    // A reload of Home plays it again; tapping the door leads in.
    await page.reload();
    await expect(opening).toBeVisible();
    await door.click();
    await expect(page.locator("html")).toHaveAttribute("data-intro-door", "open");
    await expect(opening).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId("demo-bar")).toBeVisible();
    // Stop 1 plays it again on purpose.
    await page.getByTestId("presenter-list-toggle").click();
    await page.getByTestId("presenter-list").getByRole("button", { name: /Opening gate/ }).click();
    await expect(opening).toBeVisible();
    await opening.getByRole("button", { name: "Skip intro" }).click();
    await expect(opening).toBeHidden();
    await expect(page.getByTestId("presenter-current")).toContainText("1/20 Opening gate");
    await context.close();
  });

  test("meal photo in the preview: the simulated estimate says so", async ({ page }) => {
    // Meal photo is behind the `meal_photo` flag, off by default: only where the preview switched it on in its own test
    // database (scripts/preview/lib.sh). On any other demo server its stop says it is switched off (next test).
    test.skip(!process.env.E2E_PREVIEW, "needs the private preview (E2E_PREVIEW=1)");
    test.setTimeout(120_000);
    await enterDemo(page);
    await page.goto("/nutrition");
    await expect(page.getByTestId("log-actions").getByTestId("meal-photo-tile")).toBeVisible();
    await page.goto("/nutrition/photo");
    await expect(page.getByTestId("demo-note-mealPhoto")).toBeVisible();
    await page.getByLabel("Choose a meal photo").setInputFiles("public/icons/icon-192.png");
    await page.getByRole("button", { name: "Estimate nutrition" }).click();
    await expect(page.getByText(/Simulated demo reply/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("food-photo-estimate-note")).toContainText("Estimated from a photo, not measured");
  });

  test("meal photo outside the preview: its stop says it is switched off, and nothing of it is offered", async ({ page }) => {
    test.skip(Boolean(process.env.E2E_PREVIEW), "the private preview has meal photo switched on");
    await enterDemo(page);
    await page.goto("/nutrition/photo");
    // On, if this demo database has it switched on by hand: then this test has nothing to check.
    test.skip((await page.getByTestId("meal-photo-off").count()) === 0, "meal photo is switched on in this demo database");
    await expect(page.getByTestId("meal-photo-off")).toContainText("built but not released yet");
    await expect(page.getByTestId("demo-bar")).toBeVisible();
    await expect(page.getByLabel("Choose a meal photo")).toHaveCount(0);
    await page.goto("/nutrition");
    // (The tour's own Next button may still point at the stop; the screen itself offers nothing.)
    await expect(page.getByTestId("log-actions").getByRole("button", { name: "Add food" })).toBeVisible();
    await expect(page.getByTestId("meal-photo-tile")).toHaveCount(0);
    await expect(page.getByTestId("log-actions").locator('a[href^="/nutrition/photo"]')).toHaveCount(0);
    await expect(page.getByTestId("group-tools").locator('a[href^="/nutrition/photo"]')).toHaveCount(0);
  });

  test("simulated AI screens say so: label photo; the retired Bible helper answers nothing", async ({ page }) => {
    test.setTimeout(120_000);
    await enterDemo(page);
    await page.goto("/nutrition/label");
    await expect(page.getByTestId("demo-note-labelPhoto")).toBeVisible();
    await page.getByLabel("Choose a label photo").setInputFiles("public/icons/icon-192.png");
    await expect(page.getByRole("textbox", { name: "Ingredients" })).toHaveValue(/Whole grain oats/, { timeout: 30_000 });
    await expect(page.getByRole("textbox", { name: /Product name/ })).toHaveValue(/Simulated demo reading/);
    await page.getByTestId("label-check").click();
    await expect(page.getByTestId("label-allergens")).toContainText(/soy|Soy/);

    // The older Bible study helper was retired: its address answers nothing (no question box) and, where Biblical AI
    // is open, goes straight on to it. Bible questions in the preview are covered by the Biblical AI test below.
    await page.goto("/faith/ask");
    await expect(page.locator("main").first()).toBeVisible();
    // The retired helper's own question box never comes back, whichever way the address resolves.
    await expect(page.locator("#bible-question")).toHaveCount(0);
    if (/\/faith\/biblical-ai/.test(page.url())) {
      // Sent on to Biblical AI: its own page (with its own question box) is what answers.
      await expect(page.getByTestId("biblical-ai-header")).toBeVisible();
    } else {
      await expect(page.getByLabel("Your question")).toHaveCount(0);
      await expect(page.getByTestId("bible-helper-unavailable").or(page.getByTestId("bible-helper-moved"))).toBeVisible();
    }
  });

  test("a workout can be logged and saved", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/train");
    await page.locator("main").getByRole("link", { name: /Start workout|Start today's workout|Start/ }).first().click();
    await page.waitForURL(/\/train\/workout/);
    await page.getByLabel(/set 1 weight in lb/).first().fill("185");
    await page.getByLabel(/set 1 reps/).first().fill("5");
    await page.getByRole("button", { name: /Mark .* set 1 complete/ }).first().click();
    await page.getByRole("button", { name: "Finish" }).click();
    await page.getByRole("button", { name: "Finish & save" }).click();
    await expect(page.getByRole("heading", { name: "Workout complete" })).toBeVisible();
  });

  test("a new demo member starts on Free with an empty account and goes through onboarding", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Start as a new member" }).click();
    await page.waitForURL(/\/onboarding/);
    // The new account can't see the sample member's history.
    await page.goto("/train/history");
    await expect(page).toHaveURL(/\/onboarding/);
  });

  test("a new member goes from the welcome screen to a finished first workout", async ({ page }, info) => {
    test.setTimeout(180_000);
    let taps = 0;
    await page.exposeFunction("__countTap", () => void (taps += 1));
    await page.addInitScript(() => document.addEventListener("click", (e) => e.isTrusted && (window as unknown as { __countTap: () => void }).__countTap(), true));
    const t0 = Date.now();
    await page.goto("/");
    await page.getByRole("button", { name: "Start as a new member" }).click();
    await page.waitForURL(/\/onboarding/);
    await answerOnboarding(page, { experience: "New to training", equipment: /^Limited equipment/ });
    await page.getByRole("link", { name: /^Start (my first workout|today.s workout)/i }).first().click();
    await page.waitForURL(/\/train\/workout/);
    // A loaded lift asks for its weight before a set is logged (owner decision T8): the member enters it.
    await page.getByLabel(/set 1 weight in lb/).first().fill("20");
    await page.getByRole("button", { name: /^Mark .+ complete$/ }).first().click();
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page.getByRole("button", { name: "Finish & save" }).click();
    await expect(page.getByRole("heading", { name: "Workout complete" })).toBeVisible({ timeout: 30_000 });
    // An automated user that answers instantly: the app's own time and the number of taps, not a human timing.
    info.annotations.push({ type: "new-member path", description: `${Math.round((Date.now() - t0) / 100) / 10} s, ${taps} taps (automated)` });
    console.log(`new-member path: ${Math.round((Date.now() - t0) / 100) / 10} s, ${taps} taps (automated)`);
    // The presenter then switches to the sample member: Profile › Sign out › Explore with sample data.
    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out", exact: true }).last().click();
    await page.waitForURL(/\/login/);
    await page.getByRole("button", { name: "Explore with sample data" }).click();
    await page.waitForURL(/\/home/);
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Jordan/ })).toBeVisible();
  });

  test("Create account: the form registers a member, onboarding runs, and Home opens with their name", async ({ page }) => {
    test.setTimeout(180_000);
    // The owner's own first steps in the private preview (2026-12-01): fill in Create account and submit. On a demo
    // server no email is delivered, so the account is confirmed at once and the form leads straight into onboarding.
    // Any script error fails the test, except the one WebKit raises for a route prefetch cancelled by leaving the page
    // (e2e/screen-checks.ts): that is the browser reporting its own cancelled request, not a fault.
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      if (!isCancelledPrefetch(e.message, new URL(page.url()).origin)) errors.push(e.message);
    });
    const email = uniqueEmail("create-account");
    await page.goto("/signup");
    await page.getByLabel("Name").fill("Josiah");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    for (const box of await page.locator('form input[type="checkbox"]').all()) await box.check();
    await page.getByRole("button", { name: /create (my )?account|sign up/i }).click();
    await page.waitForURL(/\/onboarding/);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await answerOnboarding(page);
    await page.goto("/home");
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), Josiah/ })).toBeVisible();
    await expect(page.getByTestId("demo-bar")).toBeVisible();
    // The account is a real one in the demo database: signing out and in again with the chosen password works, and
    // the same email can't be registered twice.
    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out", exact: true }).last().click();
    await page.waitForURL(/\/login/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(/\/home/);
    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out", exact: true }).last().click();
    await page.waitForURL(/\/login/);
    await page.goto("/signup");
    await page.getByLabel("Name").fill("Josiah");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    for (const box of await page.locator('form input[type="checkbox"]').all()) await box.check();
    await page.getByRole("button", { name: /create (my )?account|sign up/i }).click();
    await expect(page.getByText(/already has an account with that email/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Biblical AI in the preview: a question gets a simulated answer that says so, over real passages", async ({ page }) => {
    // Only where the preview turned Biblical AI on in its own test database (scripts/preview/start.sh).
    test.skip(!process.env.E2E_PREVIEW, "needs the private preview (E2E_PREVIEW=1)");
    test.setTimeout(120_000);
    await enterDemo(page);
    await page.goto("/faith/biblical-ai");
    const allow = page.getByRole("button", { name: /^Allow/ });
    if (await allow.count()) await allow.first().click();
    await page.getByTestId("biblical-ai-form").locator("textarea").fill("What does John 3:16 mean?");
    await page.getByTestId("biblical-ai-form").getByRole("button", { name: /ask/i }).click();
    await expect(page.getByTestId("biblical-ai-answer").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("biblical-ai-notice").first()).toContainText("Simulated answer for this preview");
    await expect(page.getByTestId("biblical-ai-scripture").first()).toContainText("John 3");
  });

  test("demo accounts can't reach admin pages", async ({ page }) => {
    await enterDemo(page);
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/admin/);
  });
});
