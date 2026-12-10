import { expect, test } from "@playwright/test";
import { answerOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

test.describe("guided onboarding builds a plan", () => {
  test("a welcome, short steps and a review, then a plan summary with a calorie budget and an active program", async ({ page }) => {
    await signUpAndConfirm(page, uniqueEmail("plan"));
    await page.waitForURL(/\/onboarding/);

    // The welcome says what the app is, in a sentence, with the Faith icon and a verse.
    const welcome = page.getByTestId("onboarding-welcome");
    await expect(welcome.getByRole("heading", { level: 1, name: "Welcome to Narrow Gate Fitness" })).toBeVisible();
    await expect(welcome.getByText(/Train your body with discipline, care for your health as stewardship, and grow in faith/)).toBeVisible();
    await expect(welcome.getByText("1 Timothy 4:8 (BSB)")).toBeVisible();
    await page.getByRole("button", { name: "Begin", exact: true }).click();

    // Progress and validation on a step.
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 1 of 8");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /Please (enter your name|choose Male or Female)/ })).toBeVisible();
    // Biological sex is Male or Female: the old third answer is not offered, and neither is a faith switch.
    await expect(page.getByRole("group", { name: "Biological sex" }).getByRole("button")).toHaveText(["Male", "Female"]);
    await expect(page.getByText(/Prefer not to say/i)).toHaveCount(0);
    await expect(page.getByRole("switch")).toHaveCount(0);

    // Female, 29, 5 ft 5 in, 150 lb → goal 135 lb at "Lose 1 lb per week", not very active.
    await answerOnboarding(page, {
      goal: "Lose body fat",
      sex: "Female",
      age: "29",
      feet: "5",
      inches: "5",
      weightLb: "150",
      goalWeightLb: "135",
      pace: /^Lose 1 lb per week/,
      activity: /^Not very active/,
      experience: "Beginner",
      equipment: /^Limited equipment/,
    });

    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
    // Mifflin-St Jeor: 1406 × 1.2 ≈ 1688 maintenance; the deficit is capped at 25% → 1,270 kcal.
    await expect(page.getByText(/1,270\s*kcal \/ day \(estimate\)/)).toBeVisible();
    await expect(page.getByText(/Maintenance: about 1,688 kcal/)).toBeVisible();
    await expect(page.getByText(/Pace: Lose 1 lb per week · goal weight 135 lb/)).toBeVisible();
    await expect(page.getByText(/Estimated goal date:/)).toBeVisible();
    await expect(page.getByText(/not medical or dietary advice/)).toBeVisible();
    await expect(page.getByText(/\d+ weeks × \d days\/week × 45 min/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Week 1" })).toBeVisible();
    await expect(page.getByText(/^Day 1:/)).toBeVisible();

    // The summary of the starting approach: goal, training, nutrition, an honest line on how it was made, and one
    // place to review or change the answers.
    const summary = page.getByTestId("plan-summary");
    await expect(summary).toContainText("Lose body fat");
    await expect(summary).toContainText(/\d days a week/);
    await expect(summary).toContainText("1,270 kcal a day");
    await expect(page.getByTestId("plan-how-built")).toContainText("Neither is written by AI");
    await expect(page.getByTestId("plan-review-answers")).toHaveAttribute("href", "/profile/preferences");
    await expect(page.getByTestId("plan-progress-tools").getByRole("link")).toHaveCount(4);
    await expect(page.getByTestId("plan-faith-resources").getByRole("link", { name: /Prayer journal/ })).toBeVisible();

    // One prominent next step, above the fold: today's session.
    const start = page.getByTestId("plan-start-today").getByRole("link", { name: "Start Today's Workout" });
    await expect(start).toBeInViewport();
    await expect(page.getByRole("link", { name: /^Start/ })).toHaveCount(1);
    await start.click();
    await page.waitForURL(/\/train\/workout\?day=/);

    // The program is the active one on Home. Opening the logger and leaving logged nothing, so nothing was saved:
    // Home still offers to start the session (no phantom "Resume workout").
    await page.goto("/home");
    await expect(page.getByRole("link", { name: /^Start today's workout/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Resume workout/ })).toHaveCount(0);
  });

  test("answers survive a reload, the browser's Back button, and closing the tab; they never reach another account", async ({ page, context }) => {
    await signUpAndConfirm(page, uniqueEmail("resume"));
    await page.waitForURL(/\/onboarding/);
    await page.getByRole("button", { name: "Begin", exact: true }).click();
    await page.getByLabel("What should we call you?").fill("Resume Member");
    await page.getByRole("button", { name: "Male", exact: true }).click();
    await page.getByLabel("Age").fill("41");
    await page.getByLabel("Height (ft)").fill("6");
    await page.getByLabel("Height (in)").fill("0");
    await page.getByLabel(/Current weight/).fill("200");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("group", { name: "Main goal" }).getByRole("button", { name: /^Build strength/ }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 3 of 8");

    // A reload carries on where the member was.
    await page.reload();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 3 of 8");

    // The browser's Back goes to the previous step with its answer still there; Forward comes back.
    await page.goBack();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 2 of 8");
    await expect(page.getByRole("group", { name: "Main goal" }).getByRole("button", { name: /^Build strength/ })).toHaveAttribute("aria-pressed", "true");
    await page.goForward();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 3 of 8");

    // Closing the tab loses the tab's own copy; the account's copy brings the member back to the same step.
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/onboarding"));
    await page.getByRole("group", { name: "Training experience" }).getByRole("button", { name: /^Intermediate/ }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 4 of 8");
    await saved;
    const reopened = await context.newPage();
    await reopened.goto("/onboarding");
    await expect(reopened.getByTestId("onboarding-step")).toHaveText("Step 4 of 8");
    await reopened.getByRole("button", { name: "Back" }).click();
    await expect(reopened.getByRole("group", { name: "Training experience" }).getByRole("button", { name: /^Intermediate/ })).toHaveAttribute("aria-pressed", "true");
    await reopened.close();

    // Saved answers in the tab that belong to a different account are thrown away, not shown.
    await page.evaluate(() => {
      const key = "ngf.onboarding.progress.v2";
      const copy = JSON.parse(sessionStorage.getItem(key) ?? "{}") as { answers?: Record<string, unknown> };
      sessionStorage.setItem(key, JSON.stringify({ ...copy, owner: "00000000-0000-0000-0000-000000000000", answers: { ...copy.answers, age: "61" } }));
    });
    await page.reload();
    // The questionnaire throws the other account's copy away as soon as it starts (after the page has loaded, so
    // this waits for it), and what it then keeps is this member's own: the age typed above, never the planted one.
    await expect(page.getByTestId("onboarding-step")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (JSON.parse(sessionStorage.getItem("ngf.onboarding.progress.v2") ?? "{}") as { answers?: { age?: string } }).answers?.age ?? ""))
      .not.toBe("61");
    const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ngf.onboarding.progress.v2") ?? "{}") as { owner?: string; answers?: { age?: string } });
    expect(kept.owner).not.toBe("00000000-0000-0000-0000-000000000000");
    // And the screen shows this member's own answer.
    while ((await page.getByTestId("onboarding-step").textContent()) !== "Step 1 of 8") await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByLabel("Age")).toHaveValue("41");
  });

  test("the review step shows every answer, lets one be corrected and comes straight back", async ({ page }) => {
    await signUpAndConfirm(page, uniqueEmail("review"));
    await page.waitForURL(/\/onboarding/);
    await page.getByRole("button", { name: "Begin", exact: true }).click();
    await page.getByLabel("What should we call you?").fill("Review Member");
    await page.getByRole("button", { name: "Female", exact: true }).click();
    await page.getByLabel("Age").fill("30");
    await page.getByLabel("Height (ft)").fill("5");
    await page.getByLabel("Height (in)").fill("6");
    await page.getByLabel(/Current weight/).fill("140");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("group", { name: "Main goal" }).getByRole("button", { name: /^Lose body fat/ }).click();
    // A second goal that pulls against the first is allowed, and said plainly.
    await page.getByRole("group", { name: "Second goal" }).getByRole("button", { name: /^Build muscle/ }).click();
    await expect(page.getByTestId("goal-pairing")).toContainText("follow your main goal (lose body fat)");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("group", { name: "Training experience" }).getByRole("button", { name: /^New to training/ }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("group", { name: "Training place" }).getByRole("button", { name: /^Bodyweight only/ }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // Six days for someone new to training: the plan says what it will really be, and suggests fewer.
    await page.getByRole("group", { name: "Days per week" }).getByRole("button", { name: "6 days" }).click();
    await expect(page.getByTestId("schedule-summary")).toContainText(/sessions of about 45 minutes/);
    await page.getByRole("group", { name: "Days per week" }).getByRole("button", { name: "3 days" }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("group", { name: "Activity outside workouts" }).getByRole("button", { name: /^Lightly active/ }).click();
    await expect(page.getByTestId("nutrition-estimate")).toContainText(/kcal a day/);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    // The look at Faith asks nothing and requires nothing.
    const faith = page.getByTestId("onboarding-faith");
    await expect(faith.getByRole("heading", { level: 1, name: "Faith is part of the training" })).toBeVisible();
    await expect(faith).toContainText("None of this is required to train");
    await expect(faith.locator("input, textarea, select, [role=switch]")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    const review = page.getByTestId("onboarding-review");
    await expect(review).toContainText("Review Member · Female · 30 years");
    await expect(review).toContainText("Lose body fat");
    await expect(review).toContainText("Also: Build muscle");
    await expect(review).toContainText("New to training");
    await expect(review).toContainText("Bodyweight only");
    await expect(page.getByTestId("plan-honesty")).toContainText("Neither is written by AI");

    // Correct one answer and come straight back to the review.
    await review.getByRole("button", { name: "Edit where you train" }).click();
    await expect(page.getByTestId("onboarding-step")).toHaveText("Step 4 of 8");
    await page.getByRole("group", { name: "Training place" }).getByRole("button", { name: /^Limited equipment/ }).click();
    await page.getByRole("button", { name: "Save and review" }).click();
    await expect(page.getByTestId("onboarding-review")).toContainText("Limited equipment");

    await page.getByRole("button", { name: "Build my plan" }).click();
    await page.waitForURL(/\/plan/, { timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
    // Finished: the questionnaire is not shown again.
    await page.goto("/onboarding");
    await page.waitForURL(/\/home/);
  });
});
