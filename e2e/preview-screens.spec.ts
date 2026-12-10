import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { SAMPLE_MEMBER_ZONE } from "./screen-checks";

/**
 * Pictures of the running preview, as evidence that the app itself is on screen: one of every main area, at phone
 * and laptop size, with the Free member's view of the paid areas as well. Opt-in (E2E_SCREENS=1 with E2E_PREVIEW=1
 * and E2E_BASE_URL); the pictures go to test-results/preview-screens/<size>/.
 */
test.skip(!process.env.E2E_PREVIEW || !process.env.E2E_SCREENS, "needs the private preview and E2E_SCREENS=1");
test.describe.configure({ mode: "serial" });
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });

const SCREENS: [name: string, address: string][] = [
  ["home", "/home"],
  ["train", "/train"],
  ["exercise-library", "/train/exercises"],
  ["exercise-demonstration", "/train/exercises/back-squat"],
  ["programs", "/train/programs"],
  ["program-builder", "/train/build"],
  ["workout-history", "/train/history"],
  ["ai-coach", "/coach"],
  ["nutrition", "/nutrition"],
  ["meal-planner", "/nutrition/planner"],
  ["recipes", "/nutrition/recipes"],
  ["run", "/run"],
  ["faith", "/faith"],
  ["bible-reader", "/faith/bible/john/3"],
  ["reading-journey", "/faith/journey"],
  ["prayer-journal", "/faith/journal"],
  ["biblical-ai", "/faith/biblical-ai"],
  ["progress", "/progress"],
  ["progress-overview", "/progress/overview"],
  ["badges", "/progress/badges"],
  ["sleep", "/progress/sleep"],
  ["profile", "/profile"],
  ["membership", "/profile/billing"],
  ["test-guide", "/preview-guide"],
];
/** Added after the first set, at the end, so the numbers of the earlier pictures stay the same from run to run. */
const MORE: [name: string, address: string][] = [
  ["program-detail", "/train/programs/powerbuilding-4-day"],
  ["food-scanner", "/nutrition/scanner"],
  ["record-run", "/run/record"],
  ["customize", "/profile/customize"],
];
const FREE_VIEW: [name: string, address: string][] = [
  ["free-home", "/home"],
  ["free-ai-coach", "/coach"],
  ["free-programs", "/train/programs"],
  ["free-membership", "/profile/billing"],
];

test("pictures of every main area, as Pro and as Free", async ({ page }, info) => {
  test.setTimeout(600_000);
  const dir = path.join("test-results", "preview-screens", info.project.name);
  mkdirSync(dir, { recursive: true });
  const problems: string[] = [];
  const shoot = async (name: string, address: string, n: number) => {
    await page.goto(address, { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(600); // entrance animations
    if (!new URL(page.url()).pathname.startsWith(address.split("?")[0]!)) problems.push(`${address} ended on ${new URL(page.url()).pathname}`);
    if (await page.getByText("Something went wrong").count()) problems.push(`${address} shows the error page`);
    await page.screenshot({ path: path.join(dir, `${String(n).padStart(2, "0")}-${name}.png`) });
  };
  const plan = async (p: "free" | "pro") => {
    await page.getByTestId(`demo-plan-${p}`).click();
    await expect(page.getByTestId(`demo-plan-${p}`)).toHaveAttribute("aria-pressed", "true");
  };

  // The preview's own address, nothing typed.
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  await page.waitForLoadState("load");
  await plan("pro");
  let n = 0;
  for (const [name, address] of SCREENS) await shoot(name, address, ++n);
  await page.goto("/home", { waitUntil: "load" });
  await plan("free");
  for (const [name, address] of FREE_VIEW) await shoot(name, address, ++n);
  await page.goto("/home", { waitUntil: "load" });
  await plan("pro");
  for (const [name, address] of MORE) await shoot(name, address, ++n);
  // The newest completed run, opened from the run dashboard's recent activities.
  await page.goto("/run", { waitUntil: "load" });
  const recent = page.getByTestId("run-recent").locator('a[href^="/run/activities/"]').first();
  if (await recent.count()) {
    await recent.click();
    await page.waitForURL(/\/run\/activities\//);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(dir, `${String(++n).padStart(2, "0")}-run-summary.png`) });
  } else problems.push("the run dashboard lists no recent activity");
  expect(problems).toEqual([]);
});
