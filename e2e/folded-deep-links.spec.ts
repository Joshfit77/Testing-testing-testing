import { expect, test } from "@playwright/test";
import { answerOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

/**
 * CROSSCUT-1: links into a folded section open the fold after an in-app navigation (a browser does this only on a full
 * page load, and the router's hash scroll skips a folded target). Both links below are client-side (next/link).
 */
const CHOOSER = /^(Choose practices|Done choosing)$/;

test.describe("deep links into folded sections", () => {
  test("Home 'Habits today' and the practice history land on an open Daily practices fold", async ({ page }) => {
    await signUpAndConfirm(page, uniqueEmail("foldlink"));
    await answerOnboarding(page);

    await page.goto("/home");
    await page.getByTestId("home-habits-card").click();
    await page.waitForURL(/\/faith#practices$/);
    const fold = page.getByTestId("faith-practices");
    await expect(fold).toHaveJSProperty("open", true);
    // A member with no practices yet sees the chooser already open ("Done choosing"); with some, "Choose practices".
    await expect(fold.getByRole("button", { name: CHOOSER })).toBeInViewport();

    // The practice history's empty state links to /faith#practices-title.
    await page.goto("/faith/practices");
    await page.getByRole("link", { name: "Choose them on the Faith tab" }).click();
    await page.waitForURL(/\/faith#practices-title$/);
    await expect(page.getByTestId("faith-practices")).toHaveJSProperty("open", true);
    await expect(page.getByTestId("faith-practices").getByRole("button", { name: CHOOSER })).toBeInViewport();
  });
});
