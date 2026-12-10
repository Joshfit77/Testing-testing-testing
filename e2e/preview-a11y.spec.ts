import { expect, test, type Page } from "@playwright/test";
import { answerOnboarding } from "./helpers";
import { SAMPLE_MEMBER_ZONE } from "./screen-checks";

/**
 * Accessibility of the screens changed in the December 2026 experience pass, in Phase 2, in Phase 3 (the exercise
 * demonstrations) and in Phase 4 (the AI coach), checked with axe-core (WCAG 2.0/2.1 A and AA rules) in the running private preview, as the sample member. Opt-in: E2E_PREVIEW=1 E2E_A11Y=1 with
 * E2E_BASE_URL. axe-core comes from the existing dev dependencies, so nothing new is installed.
 */
test.skip(!process.env.E2E_PREVIEW || !process.env.E2E_A11Y, "needs the private preview and E2E_A11Y=1");
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });

const AXE = require.resolve("axe-core/axe.min.js");

const SCREENS = [
  "/home",
  "/train",
  "/train/programs",
  "/train/programs/powerbuilding-4-day",
  "/train/build",
  "/nutrition",
  "/nutrition/scanner",
  "/run",
  "/run/record",
  "/faith",
  "/faith/biblical-ai",
  "/progress/badges",
  "/profile/customize",
  "/preview-guide",
  // Phase 2: the plan summary, and the settings and membership screens whose wording or options changed.
  "/plan",
  "/profile",
  "/profile/preferences",
  "/profile/notifications",
  "/profile/billing",
  "/coach/usage",
];

async function violations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  });
}

test("the screens changed in the experience pass meet the WCAG A and AA checks", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  const found: string[] = [];
  const audit = async (label: string) => {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(500); // entrance animations: axe reads colours as they are painted
    for (const v of await violations(page)) found.push(`${label}: ${v}`);
  };
  for (const address of SCREENS) {
    await page.goto(address, { waitUntil: "load" });
    await audit(address);
  }
  // The newest completed run, opened from the dashboard's recent activities.
  await page.goto("/run", { waitUntil: "load" });
  const recent = page.getByTestId("run-recent").locator('a[href^="/run/activities/"]').first();
  if (await recent.count()) {
    await recent.click();
    await page.waitForURL(/\/run\/activities\//);
    await audit("run summary");
  }
  // A rank's detail (Phase 2): the passage, the caption and the line saying whether the caption is a quotation.
  await page.goto("/progress/badges", { waitUntil: "load" });
  await page.getByRole("button", { name: /Foundation/ }).first().click();
  await expect(page.getByRole("dialog").getByTestId("rank-caption-source")).toBeVisible();
  await audit("rank detail");
  // The version chip, opened.
  await page.keyboard.press("Escape");
  await page.getByTestId("demo-bar").getByTestId("preview-version").locator("summary").click();
  await expect(page.getByTestId("demo-bar").getByTestId("preview-version-commit")).toBeVisible();
  await audit("version indicator");
  expect(found).toEqual([]);
});

test("the Phase 3 exercise demonstrations meet the WCAG A and AA checks: the library, the player playing, paused, in full screen and with Reduce Motion on", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  const found: string[] = [];
  const audited: string[] = [];
  const audit = async (label: string) => {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(500);
    audited.push(label);
    for (const v of await violations(page)) found.push(`${label}: ${v}`);
  };
  const playerReady = () => page.locator('[data-testid="exercise-demo"][data-demo-state="ready"]').first().waitFor({ state: "visible", timeout: 30_000 });

  await page.goto("/train/exercises", { waitUntil: "load" });
  await expect(page.locator('a[href^="/train/exercises/"]').first()).toBeVisible();
  await audit("exercise library");

  // The seven reference demonstrations, each with its player ready and playing.
  const reference = ["back-squat", "bench-press", "conventional-deadlift", "dumbbell-curl", "lat-pulldown", "medicine-ball-scoop-toss", "pro-agility-shuttle"];
  for (const slug of reference) {
    await page.goto(`/train/exercises/${slug}`, { waitUntil: "load" });
    await playerReady();
    await expect(page.locator("[data-exercise-motion]").first()).toHaveAttribute("data-playing", "true");
    await audit(`${slug}: playing`);
  }

  // The player's other states, on one exercise: paused, at half speed, and filling the screen.
  await page.goto("/train/exercises/back-squat", { waitUntil: "load" });
  await playerReady();
  const player = page.locator("[data-exercise-motion]").first();
  await player.getByRole("button", { name: "Pause demonstration" }).click();
  await expect(player).toHaveAttribute("data-playing", "false");
  await audit("player paused");
  await player.getByRole("button", { name: /Playback speed/ }).click();
  await expect(player).toHaveAttribute("data-speed", "0.5");
  await audit("player at half speed");
  await player.getByRole("button", { name: "Full screen" }).click();
  await expect(player).toHaveAttribute("data-fullscreen", "true");
  await audit("player full screen");
  await player.getByRole("button", { name: "Exit full screen" }).click();
  await expect(player).toHaveAttribute("data-fullscreen", "false");

  // A member who has asked for less motion: the demonstration starts paused and says why.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/train/exercises/back-squat", { waitUntil: "load" });
  await playerReady();
  await expect(page.locator("[data-motion-reduced-note]").first()).toBeVisible();
  await audit("player with Reduce Motion on");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  expect(audited).toHaveLength(1 + reference.length + 4);
  expect(found).toEqual([]);
});

test("the Phase 4 coach meets the WCAG A and AA checks: the conversation, a program draft with its checks, a reply with follow-ups, the safety notice", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  await page.getByTestId("demo-plan-pro").click();
  await expect(page.getByTestId("demo-plan-pro")).toHaveAttribute("aria-pressed", "true");
  const found: string[] = [];
  const audited: string[] = [];
  const audit = async (label: string) => {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(500);
    audited.push(label);
    for (const v of await violations(page)) found.push(`${label}: ${v}`);
  };
  const box = page.getByLabel("Message the AI coach");
  const replies = page.getByTestId("coach-reply");
  const send = async (text: string) => {
    const before = await replies.count();
    await expect(async () => {
      await box.fill(text);
      await expect(box).toHaveValue(text, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(replies).toHaveCount(before + 1, { timeout: 30_000 });
  };

  await page.goto("/coach", { waitUntil: "load" });
  await expect(box).toBeVisible();
  await audit("coach");
  await send("Build me a 3-day strength program");
  await expect(page.getByTestId("plan-preview").last().getByTestId("plan-checks")).toBeVisible();
  await audit("program draft with the app's checks");
  await send("How has my eating been over the last two weeks?");
  await expect(page.getByTestId("coach-follow-ups")).toBeVisible();
  await audit("reply with suggested follow-ups");
  await send("I get chest pain and feel dizzy when I run");
  await expect(replies.last()).toContainText("Safety first.");
  await audit("safety notice");

  expect(audited).toHaveLength(4);
  expect(found).toEqual([]);
});

test("the Phase 2 first-time journey meets the WCAG A and AA checks: sign-in, create account, every onboarding step, the plan", async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  // Signed out on purpose: the preview's front door otherwise opens the sample member's Home.
  const context = await browser.newContext({
    storageState: {
      cookies: [{ name: "ngf_preview_flows", value: "1", domain: new URL(baseURL!).hostname, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }],
      origins: [{ origin: new URL(baseURL!).origin, localStorage: [{ name: "ngf.e2e.noIntro", value: "1" }] }],
    },
  });
  const page = await context.newPage();
  const found: string[] = [];
  const audited: string[] = [];
  const audit = async (label: string) => {
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(500);
    audited.push(label);
    for (const v of await violations(page)) found.push(`${label}: ${v}`);
  };

  await page.goto("/signup", { waitUntil: "load" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await audit("create account");
  await page.goto("/login", { waitUntil: "load" });
  await expect(page.getByRole("button", { name: "Start as a new member" })).toBeVisible();
  await audit("sign in");

  // A new member: the welcome, each of the eight steps with its answers chosen, and the review.
  await page.getByRole("button", { name: "Start as a new member" }).click();
  await answerOnboarding(page, { name: "Access Check", sex: "Female", goal: "Lose body fat", secondGoal: "Build muscle", experience: "Beginner", onEachStep: (step) => audit(`onboarding ${step}`) });
  expect(audited.filter((a) => a.startsWith("onboarding"))).toEqual([
    "onboarding welcome",
    "onboarding step 1",
    "onboarding step 2",
    "onboarding step 3",
    "onboarding step 4",
    "onboarding step 5",
    "onboarding step 6",
    "onboarding step 7",
    "onboarding ready",
  ]);

  // The plan summary as a new member first sees it, then their Home and their preferences.
  await expect(page.getByTestId("plan-summary")).toBeVisible();
  await audit("plan summary (new member)");
  await page.goto("/home", { waitUntil: "load" });
  await audit("home (new member)");
  await page.goto("/profile/preferences", { waitUntil: "load" });
  await audit("goals and training preferences (new member)");

  await context.close();
  expect(found).toEqual([]);
});
