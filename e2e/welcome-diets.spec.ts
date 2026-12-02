import { expect, test } from "@playwright/test";
import { answerOnboarding, completeOnboarding, CONFIRMATION_LINK, getEmailLink, grantPlan, PASSWORD, signUpAndConfirm, uniqueEmail } from "./helpers";

test.describe("welcome, sign-up and diets", () => {
  test("Start free on the welcome page leads to sign-up, and setup asks name, biological sex, age, height and weight", async ({ page }) => {
    const email = uniqueEmail("welcome");
    await page.goto("/");
    await expect(page.getByText("Rooted in faith. Built for strength.")).toBeVisible();
    await page.getByRole("link", { name: "Start free" }).click();
    await page.waitForURL(/\/signup/);
    await page.getByLabel("Email").fill(email);

    await page.getByLabel("Name").fill("Welcome Tester");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("I confirm I am 18 years of age or older.").check();
    await page.getByRole("checkbox", { name: /I agree to the/ }).check();
    await page.getByRole("checkbox", { name: /I understand that exercise and outdoor activity carry a risk of injury/ }).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByText("Check your inbox").waitFor();
    await page.goto(await getEmailLink(email, CONFIRMATION_LINK));

    await page.waitForURL(/\/onboarding/);
    // The welcome states the mission, then the questions start with About you. The name given at sign-up is kept.
    await expect(page.getByTestId("onboarding-welcome")).toContainText("grow in faith day by day");
    await page.getByRole("button", { name: "Begin", exact: true }).click();
    await expect(page.getByLabel("What should we call you?")).toHaveValue("Welcome Tester");
    // Biological sex is required, with its purpose said next to the question.
    await expect(page.getByText(/Used for physiological estimates only/)).toBeVisible();
    await page.getByLabel("Age").fill("29");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Please choose Male or Female.")).toBeVisible();
    await answerOnboarding(page, {
      goal: "Lose body fat",
      sex: "Female",
      age: "29",
      feet: "5",
      inches: "5",
      weightLb: "150",
      experience: "Beginner",
      equipment: /^Limited equipment/,
      activity: /^Not very active/,
      diet: /Mediterranean/,
    });
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

    await page.goto("/nutrition/diets");
    await expect(page.getByRole("button", { name: /Mediterranean.*Your diet/ })).toBeVisible();
  });

  test("changing diet updates targets and marks foods that fit", async ({ page }) => {
    const email = uniqueEmail("diet");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "plus");

    await page.goto("/nutrition");
    await page.getByTestId("group-tools").locator("summary").click();
    await expect(page.getByText("Your diet", { exact: true })).toBeVisible();
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Your diet/ }).click();
    await page.waitForURL(/\/nutrition\/diets/);
    await page.getByRole("button", { name: /^Keto/ }).click();
    await expect(page.getByText(/Talk to your doctor first/)).toBeVisible();
    await page.getByRole("button", { name: "Choose Keto" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Your diet is now Keto." })).toBeVisible();

    await page.goto("/nutrition");
    await page.getByTestId("group-tools").locator("summary").click();
    await expect(page.getByText("Keto", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add food" }).click();
    await page.getByPlaceholder("e.g. chicken, banana, rice").fill("salmon");
    await expect(page.getByRole("listitem").filter({ hasText: "Salmon" }).getByText("Fits Keto")).toBeVisible();
    await page.getByPlaceholder("e.g. chicken, banana, rice").fill("banana");
    await expect(page.getByRole("listitem").filter({ hasText: "Banana" }).first()).toBeVisible();
    await expect(page.getByText("Fits Keto")).toHaveCount(0);
  });
});
