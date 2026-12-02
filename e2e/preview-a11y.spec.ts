import { expect, test, type Page } from "@playwright/test";

/**
 * Accessibility of the screens changed in the December 2026 experience pass, checked with axe-core (WCAG 2.0/2.1 A
 * and AA rules) in the running private preview, as the sample member. Opt-in: E2E_PREVIEW=1 E2E_A11Y=1 with
 * E2E_BASE_URL. axe-core comes from the existing dev dependencies, so nothing new is installed.
 */
test.skip(!process.env.E2E_PREVIEW || !process.env.E2E_A11Y, "needs the private preview and E2E_A11Y=1");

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
  expect(found).toEqual([]);
});
