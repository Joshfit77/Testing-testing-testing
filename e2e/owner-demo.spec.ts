import { expect, test } from "@playwright/test";
import { totpCode } from "./helpers";
import { SAMPLE_MEMBER_ZONE } from "./screen-checks";

/**
 * The owner's private demo codespace (docs/demo-2026-12/OWNER_DEMO.md): the preview started with DEMO_MEMBER_NAME,
 * DEMO_ADMIN_ACCOUNT=on and PREVIEW_AI_SIMULATED_ONLY=1, as .devcontainer/devcontainer.json does on the demo branch.
 * Home greets the owner by name; the Test guide opens a separate demo administrator, who still has to pass the
 * authenticator check before any admin dashboard; the sample member never reaches Admin.
 */
test.skip(!process.env.E2E_PREVIEW || process.env.DEMO_ADMIN_ACCOUNT !== "on", "needs the owner's demo preview (E2E_PREVIEW=1, DEMO_ADMIN_ACCOUNT=on)");
test.describe.configure({ mode: "serial" });
test.use({ timezoneId: SAMPLE_MEMBER_ZONE });

const FIRST_NAME = (process.env.DEMO_MEMBER_NAME ?? "").trim().split(/\s+/)[0] || "Jordan";
const ADMIN_SCREENS = ["/admin", "/admin/ai-budget", "/admin/ai-costs", "/admin/ai-live", "/admin/biblical-ai", "/admin/categories", "/admin/content", "/admin/exercises", "/admin/flags", "/admin/programs", "/admin/reports", "/admin/subscriptions"];

test("the preview's address opens Home greeting the owner by name, and the sample member can't open Admin", async ({ page }) => {
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`^Good (morning|afternoon|evening), ${FIRST_NAME}`) })).toBeVisible();
  await page.goto("/admin");
  await page.waitForURL(/\/home/);
});

test("the Test guide opens the separate demo administrator; every admin dashboard opens only after the authenticator code", async ({ page }) => {
  await page.goto("/");
  await page.waitForURL(/\/home/, { timeout: 60_000 });
  await page.goto("/preview-guide");
  const section = page.getByTestId("guide-admin");
  await expect(section).toBeVisible();
  await section.getByTestId("guide-admin-link").click();

  // Signed in as the administrator, but nothing admin yet: the authenticator check first.
  await page.waitForURL(/\/admin\/mfa/);
  await expect(page.getByTestId("admin-mfa-enroll")).toBeVisible();
  await page.goto("/admin/flags");
  await page.waitForURL(/\/admin\/mfa/);
  await expect(page.getByTestId("admin-mfa-enroll")).toBeVisible();
  const secret = (await page.getByTestId("admin-mfa-secret").innerText()).trim();
  await page.getByLabel("Code").fill(totpCode(secret));
  await page.getByRole("button", { name: "Continue to Admin" }).click();
  await page.waitForURL((u) => u.pathname === "/admin");

  for (const screen of ADMIN_SCREENS) {
    const response = await page.goto(screen);
    expect(response?.status(), screen).toBeLessThan(400);
    expect(new URL(page.url()).pathname, screen).toBe(screen);
    await expect(page.getByText("Something went wrong"), screen).toHaveCount(0);
    await expect(page.locator("h1").first(), screen).toBeVisible();
  }

  // Opening the preview's address again returns to the sample member.
  await page.goto("/demo/enter");
  await page.waitForURL(/\/home/);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`^Good (morning|afternoon|evening), ${FIRST_NAME}`) })).toBeVisible();
});
