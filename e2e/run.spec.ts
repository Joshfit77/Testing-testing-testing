import { expect, test } from "@playwright/test";
import { completeOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

test.describe("Run tab: manual runs and walks", () => {
  test("log a manual run and a treadmill walk, see weekly mileage, edit, delete and recalculate", async ({ page }) => {
    await signUpAndConfirm(page, uniqueEmail("run"));
    await completeOnboarding(page); // imperial units → miles

    await page.goto("/run");
    await expect(page.getByRole("heading", { name: "Run", level: 1 })).toBeVisible();
    // Outdoor tab: live GPS recording opens on its own page (covered in gps-run.spec.ts); nothing starts here.
    await expect(page.getByRole("link", { name: /Outdoor run/ })).toHaveAttribute("href", "/run/record?kind=run");
    await expect(page.getByRole("link", { name: /Outdoor walk/ })).toHaveAttribute("href", "/run/record?kind=walk");
    await expect(page.getByRole("button", { name: /^Start/ })).toHaveCount(0);
    await expect(page.getByTestId("run-this-week-run")).toHaveText("No runs");
    await expect(page.getByTestId("run-records")).toContainText("5K");
    // The dashboard before anything is logged: zeros, no pace, no record, and an empty recent list that says so.
    await expect(page.getByTestId("run-week-distance")).toHaveText("0.00 mi");
    await expect(page.getByTestId("run-week-count")).toHaveText("0");
    await expect(page.getByTestId("run-week-pace")).toContainText("None yet");
    await expect(page.getByTestId("run-record-longest")).toContainText("No run with a distance yet");
    await expect(page.getByTestId("run-recent")).toContainText("No runs or walks yet");
    await expect(page.getByTestId("run-privacy-note")).toContainText("your routes are private to you");

    await page.getByRole("link", { name: "Log a run or walk manually" }).click();
    await page.waitForURL(/tab=log/);

    // Validation: duration is required, moving time can't exceed it.
    await page.getByRole("spinbutton", { name: /^Distance/ }).fill("3.1");
    await page.getByRole("button", { name: "Save run" }).click();
    await expect(page.getByText("Enter the duration")).toBeVisible();
    await page.getByLabel("Duration").fill("0:31:00");
    await page.getByLabel("Moving time", { exact: true }).fill("0:40:00");
    await page.getByRole("button", { name: "Save run" }).click();
    await expect(page.getByText("Moving time can't be longer than the total duration")).toBeVisible();
    // The typed values survive the failed submit.
    await expect(page.getByRole("spinbutton", { name: /^Distance/ })).toHaveValue("3.1");

    await page.getByLabel("Moving time", { exact: true }).fill("");
    await expect(page.getByTestId("pace-preview")).toContainText("10:00 /mi");
    await page.getByLabel("Notes (optional)").fill("Easy loop by the river");
    await page.getByRole("button", { name: "Save run" }).click();

    await page.waitForURL(/\/run\/activities\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("status").filter({ hasText: "Run saved · 3.10 mi · 10:00 /mi." })).toBeVisible();
    await expect(page.getByTestId("activity-distance")).toHaveText("3.10 mi");
    await expect(page.getByTestId("activity-pace")).toHaveText("10:00 /mi");
    await expect(page.getByTestId("activity-notes")).toHaveText("Easy loop by the river");
    await expect(page.getByText("Manual entry", { exact: true })).toBeVisible();
    await expect(page.getByText(/No route: manual entries/)).toBeVisible();
    // Private, and what Share sends is the stats and the date only, shown before anything is sent.
    await expect(page.getByTestId("activity-private")).toHaveText("Private to you");
    await expect(page.getByTestId("activity-share-text")).toContainText("Run · 3.10 mi in 31:00 (10:00 /mi)");
    await expect(page.getByTestId("activity-share-privacy")).toContainText("Your route, start point and map are not included");
    const runUrl = page.url();

    // A treadmill walk.
    await page.goto("/run?tab=log");
    await page.getByText("Walk", { exact: true }).click();
    await page.getByText("Treadmill", { exact: true }).click();
    await page.getByRole("spinbutton", { name: /^Distance/ }).fill("1.5");
    await page.getByLabel("Duration").fill("30:00");
    await page.getByRole("button", { name: "Save walk" }).click();
    await page.waitForURL(/\/run\/activities\//);
    await expect(page.getByTestId("activity-pace")).toHaveText("20:00 /mi");
    await expect(page.getByText("Treadmill", { exact: true })).toBeVisible();

    // The dashboard: this week and this month hold the run and the walk (3.10 + 1.50 mi, 31:00 + 30:00); the average
    // pace is the run's alone (10:00 /mi), not slowed by the walk; both are in the recent list, each linking to its page.
    await page.goto("/run");
    for (const period of ["week", "month"]) {
      await expect(page.getByTestId(`run-${period}-distance`)).toHaveText("4.60 mi");
      await expect(page.getByTestId(`run-${period}-count`)).toHaveText("2");
      await expect(page.getByTestId(`run-${period}-time`)).toHaveText("1:01:00");
      await expect(page.getByTestId(`run-${period}-pace`)).toHaveText("10:00 /mi");
    }
    await expect(page.getByTestId("run-periods")).toContainText("1 run, 1 walk");
    await expect(page.getByTestId("run-record-longest")).toContainText("3.10 mi");
    const recent = page.getByTestId("run-recent").getByRole("listitem");
    await expect(recent).toHaveCount(2);
    // (Both were logged in the same minute, so which comes first is not asserted.)
    await expect(recent.filter({ hasText: "Walk · 1.50 mi" })).toHaveCount(1);
    await expect(recent.filter({ hasText: "Run · 3.10 mi" }).getByRole("link")).toHaveAttribute("href", new URL(runUrl).pathname);
    await page.getByTestId("run-recent").getByRole("link", { name: "Full history" }).click();
    await page.waitForURL(/tab=history/);

    // History: grouped by week, runs and walks totalled separately.
    await expect(page.getByTestId("history-this-week-run")).toHaveText("3.10 mi · 1 run");
    await expect(page.getByTestId("history-this-week-walk")).toHaveText("1.50 mi · 1 walk");

    // Edit the run's distance; totals and pace follow.
    await page.goto(runUrl);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await page.waitForURL(/\/edit$/);
    await expect(page.getByLabel("Duration")).toHaveValue("0:31:00");
    await page.getByRole("spinbutton", { name: /^Distance/ }).fill("6.2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL(runUrl);
    await expect(page.getByTestId("activity-distance")).toHaveText("6.20 mi");
    await expect(page.getByTestId("activity-pace")).toHaveText("5:00 /mi");
    await page.goto("/run");
    await expect(page.getByTestId("run-this-week-run")).toHaveText("6.20 mi · 1 run");
    await expect(page.getByTestId("run-week-distance")).toHaveText("7.70 mi");
    await expect(page.getByTestId("run-week-pace")).toHaveText("5:00 /mi");
    await expect(page.getByTestId("run-record-longest")).toContainText("6.20 mi");

    // Delete the walk (with confirmation); totals recalculate.
    await page.goto("/run?tab=history");
    await page.getByRole("link", { name: /Walk · 1\.50 mi/ }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Delete this walk?");
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await page.waitForURL(/\/run\?tab=history/);
    await expect(page.getByTestId("history-this-week-walk")).toHaveText("No walks");
    await expect(page.getByTestId("history-this-week-run")).toHaveText("6.20 mi · 1 run");
    await expect(page.getByRole("link", { name: /Walk · / })).toHaveCount(0);

    // Persisted across a reload.
    await page.reload();
    await expect(page.getByTestId("history-this-week-run")).toHaveText("6.20 mi · 1 run");
  });
});
