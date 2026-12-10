import { expect, test } from "@playwright/test";
import { completeOnboarding, getEmailLink, PASSWORD, signUpAndConfirm, uniqueEmail } from "./helpers";

test.describe("authentication, onboarding and workout logging", () => {
  test("new athlete can sign up, onboard, log and finish a workout that survives a reload", async ({ page }) => {
    const email = uniqueEmail();
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);

    // Dashboard shows today's starter-program session.
    await expect(page.getByText(/Your starter program is ready/)).toBeVisible();
    await expect(page.getByRole("link", { name: /^Start (Today's Workout|workout)/i })).toBeVisible();

    // Start the program session.
    await page.getByRole("link", { name: /^Start (Today's Workout|workout)/i }).click();
    await page.waitForURL(/\/train\/workout/);
    const firstWeight = page.getByLabel(/set 1 weight in lb/).first();
    await firstWeight.fill("135");
    const firstReps = page.getByLabel(/set 1 reps/).first();
    await firstReps.fill("5");
    await page.getByRole("button", { name: /Mark .* set 1 complete/ }).first().click();
    await expect(page.getByRole("timer", { name: "Rest timer" })).toBeVisible();

    // Reload mid-workout: state must be restored.
    await page.waitForTimeout(500);
    await page.reload();
    await expect(page.getByLabel(/set 1 weight in lb/).first()).toHaveValue("135");
    await expect(page.getByRole("button", { name: /set 1 completed/ }).first()).toBeVisible();

    // Switching to Home mid-workout offers Resume, which returns to the same session.
    await page.getByRole("navigation", { name: "Main sections" }).last().getByRole("link", { name: "Home" }).click();
    await page.waitForURL(/\/home/);
    await page.getByRole("link", { name: /^Resume workout/ }).click();
    await page.waitForURL(/\/train\/workout/);
    await expect(page.getByLabel(/set 1 weight in lb/).first()).toHaveValue("135");

    // Pause/resume.
    await page.getByRole("button", { name: "Pause workout" }).click();
    await expect(page.getByText("Paused", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Resume workout" }).click();

    // Finish.
    await page.getByRole("button", { name: "Finish" }).click();
    await page.getByRole("button", { name: "Finish & save" }).click();
    await expect(page.getByRole("heading", { name: "Workout complete" })).toBeVisible();
    // A first workout sets baselines (there is nothing to beat yet); the summary says what comes next in the program.
    await expect(page.getByText("Baselines set")).toBeVisible();
    await expect(page.getByText("Up next")).toBeVisible();
    // Sets done this session; a first workout has no "last time" to compare with.
    await expect(page.locator("dt", { hasText: /^Sets$/ })).toBeVisible();
    await expect(page.getByTestId("compared-with-last-time")).toHaveCount(0);
    // A verse closes every finished workout, for every member (Phase 2: there is no setting that removes it).
    await expect(page.getByTestId("workout-reflection")).toBeVisible();
    await expect(page.getByTestId("workout-reflection")).toContainText("(BSB)");

    // History shows the workout.
    await page.getByRole("link", { name: "View history" }).click();
    await expect(page.getByRole("heading", { name: "Workout history" })).toBeVisible();
    await expect(page.locator("main").getByRole("link").filter({ hasText: /exercises/ }).first()).toBeVisible();

    // Sign out (from the profile page) and back in.
    await page.goto("/profile");
    await page.locator("main").getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/login/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/home/);
  });

  test("protected pages redirect anonymous visitors to login", async ({ page }) => {
    await page.goto("/progress");
    await expect(page).toHaveURL(/\/login\?next=%2Fprogress/);
  });

  test("password reset sends an email and lets the user choose a new password", async ({ page }) => {
    const email = uniqueEmail("reset");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await page.context().clearCookies();
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/you'll receive a password reset link/)).toBeVisible();

    // The link in the email opens the new-password form; the new password then works and the old one doesn't.
    const link = await getEmailLink(email, /http:\/\/localhost:3000\/auth\/confirm\?[^"'\s<]*type=recovery[^"'\s<]*/);
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "New password" })).toBeVisible();
    const fresh = `${PASSWORD}-new`;
    await page.getByLabel("New password", { exact: true }).fill(fresh);
    await page.getByLabel("Confirm new password").fill(fresh);
    await page.getByRole("button", { name: "Update password" }).click();
    await page.waitForURL(/\/home/);
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Incorrect email or password.")).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill(fresh);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/home/);
  });

  test("an ordinary signed-in session can't set a new password without the reset email (an unlocked phone)", async ({ page }) => {
    const email = uniqueEmail("reset-guard");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/home/);
    await page.goto("/reset-password");
    await expect(page.getByText(/can only be set from the link in a reset email/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Update password" })).toHaveCount(0);
  });
});
