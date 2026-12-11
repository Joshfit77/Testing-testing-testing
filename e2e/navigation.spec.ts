import { expect, test, type Locator } from "@playwright/test";
import { completeOnboarding, signUpAndConfirm, uniqueEmail } from "./helpers";

// The header's AI Coach control is shown only when member AI is released. The suite started by scripts/e2e-mocked.sh
// (CI's browser job) runs the app against the local AI stand-in and sets E2E_ANTHROPIC_MOCK_PORT, so AI is released
// there. A plain `npm run start` (the iOS WebKit job) uses the real provider with no testers, so the live gate keeps
// AI closed and the control must be absent: both are checked strictly.
const aiReleased = !!process.env.E2E_ANTHROPIC_MOCK_PORT;

test.describe("navigation shell", () => {
  test("five tabs, AI Coach (when released) and profile in every main header, text size, and the verse of the day always on Home", async ({ page }) => {
    await signUpAndConfirm(page, uniqueEmail("nav"));
    await completeOnboarding(page);
    // Settings save through a server action as they change. Click only once React has hydrated the control (WebKit
    // can show the server-rendered button before its handler is attached, and a tap then does nothing), then wait for
    // the save that carries this setting to answer before any full page load, which would cancel it.
    const saved = async (control: Locator, key: string) => {
      await control.waitFor();
      await expect.poll(() => control.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), { timeout: 15000 }).toBe(true);
      await Promise.all([
        page.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"] && (r.request().postData() ?? "").includes(key)),
        control.click(),
      ]);
    };

    // Exactly five bottom tabs, in order, each with a visible label.
    const tabs = page.getByRole("navigation", { name: "Main sections" }).last().getByRole("link");
    await expect(tabs).toHaveText(["Home", "Train", "Nutrition", "Faith", "You"]);
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);

    // Home: greeting, Scripture card, today's workout, nutrition, Faith today, My Progress. Quick actions start hidden (the header has them).
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Verse of the day/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Today's workout" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Today's nutrition" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Faith today" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Quick actions" })).toHaveCount(0);
    await page.getByRole("link", { name: /My Progress/ }).click();
    await page.waitForURL(/\/progress$/);
    await expect(page.getByRole("heading", { level: 1, name: "My Progress" })).toBeVisible();
    // No "not built yet" placeholders in the store build (the body map is planned in docs/PRO_ROADMAP.md).
    await expect(page.getByText(/Not built yet/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Badges/ }).first()).toBeVisible();
    await page.goto("/calendar");
    await expect(page.getByRole("heading", { level: 1, name: "Training calendar" })).toBeVisible();

    // Every main screen has the Search, Quick add and AI Coach controls in its header, and the You tab.
    for (const [href, title] of [
      ["/home", /^Good (morning|afternoon|evening), /],
      ["/train", "Train"],
      ["/nutrition", "Nutrition"],
      ["/faith", "Faith"],
      ["/profile", "You"],
    ] as const) {
      await page.goto(href);
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      const coachLink = page.locator("header").getByRole("link", { name: "AI Coach", exact: true });
      if (aiReleased) await expect(coachLink).toBeVisible();
      else await expect(coachLink).toHaveCount(0);
      await expect(page.locator("header").getByRole("link", { name: "Search", exact: true })).toBeVisible();
      await expect(page.getByTestId("quick-add")).toBeVisible();
      await expect(tabs.filter({ hasText: "You" })).toBeVisible();
    }

    // Quick add opens the sheet with the everyday things: today's program session (not an empty one) comes first, from
    // any screen, and sleep is one tap away. The Food tile opens the Add food dialog.
    await page.goto("/faith");
    await page.getByTestId("quick-add").click();
    await expect(page.getByTestId("quick-add-sheet").getByRole("link")).toHaveText([/^Today's workout/, "Food", "Outdoor run", "Prayer", "Weight", "Sleep"]);
    await expect(page.getByTestId("quick-add-workout")).toHaveAttribute("href", /\/train\/workout\?day=/);
    await expect(page.getByTestId("quick-add-sheet").getByRole("link", { name: "Sleep" })).toHaveAttribute("href", "/progress/sleep/log");
    await expect(page.getByRole("button", { name: "Water: add 250 ml" })).toBeVisible();
    await page.getByTestId("quick-add-sheet").getByRole("link", { name: "Food" }).click();
    await page.waitForURL(/\/nutrition\?add=1/);
    await expect(page.getByRole("dialog", { name: "Add food" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Unified search finds exercises, the Bible and settings.
    await page.goto("/search?q=squat");
    await expect(page.getByRole("heading", { name: "Exercises" })).toBeVisible();
    await page.goto("/search?q=notifications");
    await page.getByRole("link", { name: /^Notifications/ }).click();
    await page.waitForURL(/\/profile\/notifications/);

    // Train hub: the active program has its own card, and each place in training its own tile (library, builder,
    // exercises, history, records, running, calendar); the less-used tools are under More.
    await page.goto("/train");
    await expect(page.getByTestId("active-program")).toContainText(/Week 1 of \d+ · Day 1 of \d+/);
    await expect(page.getByTestId("program-percent")).toHaveText("0% complete");
    await expect(page.getByRole("navigation", { name: "Training sections" }).getByRole("link")).toHaveText([/Program library/, /Build my program/, /Exercise library/, /Workout history/, /Personal records/, /Run & walk/, /Training calendar/]);
    await expect(page.getByRole("navigation", { name: "Training sections" }).getByRole("link", { name: /Personal records/ })).toHaveAttribute("href", "/progress/overview#records");
    await page.getByTestId("train-tools").locator("summary").click();
    await expect(page.getByRole("navigation", { name: "Training tools" }).getByRole("link", { name: "My workouts" })).toBeVisible();
    await page.getByRole("navigation", { name: "Training sections" }).getByRole("link", { name: /Program library/ }).click();
    await page.waitForURL(/\/train\/programs/);
    await expect(page.getByRole("heading", { name: "Program library" })).toBeVisible();

    // AI Coach opens the conversation screen with a way back (only where AI is released; see aiReleased above).
    await page.goto("/faith");
    if (aiReleased) {
      await page.locator("header").getByRole("link", { name: "AI Coach", exact: true }).click();
      await page.waitForURL(/\/coach/);
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.waitForURL(/\/faith/);
    }

    // The You tab returns to the last You screen used (Notifications, from the search above); a second tap, from
    // inside the section, goes to its root, like a native tab bar.
    await tabs.filter({ hasText: "You" }).click();
    await page.waitForURL(/\/profile\/notifications/);
    await tabs.filter({ hasText: "You" }).click();
    await page.waitForURL(/\/profile$/);
    await expect(page.getByRole("heading", { level: 1, name: "You" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Your sections" }).getByRole("link")).toHaveText([/My Progress/, /Badges/, /Sleep & Recovery/, /Goals & training preferences/, /Notifications/, /Plans & billing/, /Customize Home/]);
    // Customize Home (its own screen under You). The verse of the day cannot be hidden (Phase 2: faith is part of the
    // app for every member); it can still be moved. Another module can be hidden, and Home drops it; reset brings it back.
    await page.getByRole("navigation", { name: "Your sections" }).getByRole("link", { name: /Customize Home/ }).click();
    await page.waitForURL(/\/profile\/customize/);
    await expect(page.getByRole("button", { name: "Hide Verse of the day on Home" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Hide Today's workout on Home" })).toBeDisabled();
    await expect(page.getByText(/Always shown · Today's Scripture/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Move Verse of the day (up|down)$/ }).first()).toBeVisible();
    await saved(page.getByRole("button", { name: "Hide Faith today on Home" }), "layout");
    await page.goto("/home");
    await expect(page.getByRole("heading", { name: "Faith today" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Verse of the day/ })).toBeVisible();
    // Train and Nutrition sections can be hidden and reordered too; reset puts everything back.
    await page.goto("/profile/customize");
    await saved(page.getByRole("button", { name: "Hide Run & walk on Train" }), "layout");
    await saved(page.getByRole("button", { name: "Move More tools up" }), "layout");
    await saved(page.getByRole("button", { name: "Hide Water on Nutrition" }), "layout");
    await page.goto("/train");
    await expect(page.getByRole("navigation", { name: "Training sections" }).getByRole("link")).toHaveText([/Program library/, /Build my program/, /Exercise library/, /Workout history/, /Personal records/, /Training calendar/]);
    await page.goto("/nutrition");
    await expect(page.getByRole("heading", { name: "Water", exact: true })).toHaveCount(0);
    // "More tools" moved up one place: it now comes before "Saved meals" under More.
    const groupIds = await page.locator("main details[id]").evaluateAll((els) => els.map((e) => e.id));
    expect(groupIds.indexOf("tools")).toBeGreaterThanOrEqual(0);
    expect(groupIds.indexOf("tools")).toBeLessThan(groupIds.indexOf("saved"));
    await page.goto("/profile/customize");
    await saved(page.getByRole("button", { name: "Reset to the default for my goal" }), "layout");
    await page.goto("/home");
    await expect(page.getByRole("link", { name: /^Verse of the day/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Faith today" })).toBeVisible();
    await page.goto("/train");
    await expect(page.getByRole("navigation", { name: "Training sections" }).getByRole("link")).toHaveText([/Program library/, /Build my program/, /Exercise library/, /Workout history/, /Personal records/, /Run & walk/, /Training calendar/]);
    await page.goto("/nutrition");
    await expect(page.getByRole("heading", { name: "Water", exact: true })).toBeVisible();
    await page.goto("/profile");

    // Text size applies immediately and persists across reloads.
    await saved(page.getByRole("radio", { name: "Large", exact: true }), "textSize");
    await expect(page.locator("html")).toHaveAttribute("data-text-size", "large");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-text-size", "large");
    await expect(page.getByRole("radio", { name: "Large", exact: true })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: "Default", exact: true }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-text-size", /.+/);

    // There is no switch that takes Scripture off Home any more: the verse and the Faith tab are always there.
    await expect(page.getByRole("switch", { name: "Scripture card on Home" })).toHaveCount(0);
    await page.goto("/home");
    await expect(page.getByRole("link", { name: /^Verse of the day/ })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main sections" }).last().getByRole("link", { name: "Faith" })).toBeVisible();
  });
});
