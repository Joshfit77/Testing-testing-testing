import { expect, test } from "@playwright/test";
import { SAMPLE_MEMBER_ZONE } from "./screen-checks";

/**
 * The opening in the private preview, seen as its owner sees it (docs/PREVIEW.md, docs/OPENING.md): opening the
 * preview's address goes through the front door to Home, and the opening plays over Home with the door shut, waiting
 * for a tap; the door leads in; a reload plays it again (there is no once-per-tab rule). Runs only against the preview
 * (E2E_PREVIEW=1 E2E_BASE_URL=<its address>), in the preview check, in Chromium and in WebKit.
 */
test.skip(!process.env.E2E_PREVIEW, "needs the private preview (E2E_PREVIEW=1)");
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });
// No ngf.e2e.noIntro (playwright.config.ts sets it for every other spec): the opening plays as it does for the founder.
test.use({ storageState: { cookies: [], origins: [] } });

test("the preview's address: the gate waits with its door shut over Home, the door leads in, and a reload plays it again", async ({ page }) => {
  // The front door sends a fresh browser to /demo/enter, which signs in the sample member and goes on to Home
  // (scripts/preview/front-door.mjs).
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 30_000 });
  await page.waitForLoadState("load");
  const o = page.getByRole("dialog", { name: "Narrow Gate Fitness opening" });
  await expect(o).toBeVisible();
  const door = o.getByRole("button", { name: "Open the narrow gate" });
  await expect(door).toBeVisible();
  // It waits: three seconds on, nothing has moved on and the door is still shut.
  await page.waitForTimeout(3000);
  const waiting = await page.evaluate(() => {
    const leaf = document.querySelector(".ngo .ngs-door")!;
    return {
      state: document.documentElement.dataset.intro,
      door: document.documentElement.dataset.introDoor ?? null,
      swinging: leaf.getAnimations().length,
      m11: new DOMMatrix(getComputedStyle(leaf).transform).m11,
    };
  });
  expect(waiting).toEqual({ state: "play", door: null, swinging: 0, m11: 1 });
  await expect(o.getByText("Tap the door to enter")).toBeVisible();
  // The door leads in.
  await door.click();
  await expect(page.locator("html")).toHaveAttribute("data-intro-door", "open");
  await expect(o).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId("demo-bar")).toBeVisible();
  // A reload plays it again.
  await page.reload();
  await expect(o).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-intro", "play");
  await o.getByRole("button", { name: "Skip intro" }).click();
  await expect(o).toHaveCount(0);
  await expect(page.getByTestId("demo-bar")).toBeVisible();
});
