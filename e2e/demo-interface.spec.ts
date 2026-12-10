import { mkdirSync } from "node:fs";
import path from "node:path";
import { devices, expect, test, type Page } from "@playwright/test";
import { completeOnboarding, serviceRest, signUpAndConfirm, totpCode, uniqueEmail, userIdFor } from "./helpers";

/**
 * Phase 3, the demonstration interface (docs/animation/EXERCISE_MEDIA_ARCHITECTURE.md and
 * docs/EXERCISE_ANIMATION_2D.md §5): the player fits and every control is reachable from a 320 px phone to a desktop
 * window; a failed load says so and recovers; Reduce Motion starts paused and says why; media is labelled with what it
 * is and whether anyone qualified reviewed it; a video that cannot play gives way to the animation; and a review can
 * only appear after an admin records who made it.
 *
 * Set P3_SHOTS to a folder to keep the screenshots.
 */
const SHOTS = process.env.P3_SHOTS;
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
};
const ready = (page: Page) => expect(page.getByTestId("exercise-demo").first()).toHaveAttribute("data-demo-state", "ready", { timeout: 20_000 });
const exerciseId = async (slug: string) => (await serviceRest<{ id: string }[]>(`exercises?slug=eq.${slug}&select=id`))[0]!.id;
const clearMedia = (id: string) => serviceRest(`exercise_media?exercise_id=eq.${id}`, { method: "DELETE" });

test.describe("demonstration interface", () => {
  test("the player fits and every control is reachable from a 320 px phone to a desktop window", async ({ page }) => {
    test.setTimeout(180_000);
    await signUpAndConfirm(page, uniqueEmail("p3ui"));
    await completeOnboarding(page);

    for (const [name, width, height] of [
      ["phone-320", 320, 568],
      ["phone-390", 390, 844],
      ["tablet-768", 768, 1024],
      ["desktop-1280", 1280, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/train/exercises/back-squat");
      await ready(page);
      const player = page.locator("[data-exercise-motion]").first();
      await expect(player).toBeVisible();

      // Nothing makes the page scroll sideways.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${name}: sideways scroll`).toBeLessThanOrEqual(0);

      // The picture is inside the window and keeps a sensible share of it.
      const canvas = player.locator("canvas").first();
      const box = (await canvas.boundingBox())!;
      expect(box.x, `${name}: picture left`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name}: picture right`).toBeLessThanOrEqual(width + 0.5);
      // It fills the column it sits in (beside the side menu on wide screens), and is never a thumbnail.
      const column = await page.getByTestId("exercise-demo").first().evaluate((el) => el.closest("section")!.getBoundingClientRect().width);
      expect(box.width, `${name}: picture fills its column`).toBeGreaterThanOrEqual(column - 4);
      expect(box.width, `${name}: picture width`).toBeGreaterThanOrEqual(280);
      expect(box.height, `${name}: picture height`).toBeLessThanOrEqual(height);

      // Every control is on screen, inside the window, and large enough to tap.
      const controls = [
        page.getByRole("button", { name: /^(Pause|Play) demonstration$/ }),
        page.getByRole("button", { name: "Replay from the start" }),
        page.getByRole("button", { name: /Playback speed/ }),
        page.getByRole("slider", { name: "Position in the movement" }),
        page.getByRole("button", { name: "Full screen" }),
      ];
      for (const control of controls) {
        await expect(control, `${name}`).toBeVisible();
        const b = (await control.boundingBox())!;
        expect(b.x, `${name}: control left`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${name}: control right`).toBeLessThanOrEqual(width + 0.5);
        expect(b.height, `${name}: control height`).toBeGreaterThanOrEqual(44);
        expect(b.width, `${name}: control width`).toBeGreaterThanOrEqual(44);
      }
      // No two controls overlap.
      const boxes = await Promise.all(controls.map(async (c) => (await c.boundingBox())!));
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          const apart = a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
          expect(apart, `${name}: controls ${i} and ${j} overlap`).toBe(true);
        }
      await page.getByRole("button", { name: "Pause demonstration" }).click();
      await page.getByRole("slider", { name: "Position in the movement" }).fill("500");
      await shot(page, `player-${name}`);
    }

    // Controls work: pause, scrub, half speed, replay, and the expanded view opens and closes.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/train/exercises/back-squat");
    await ready(page);
    const player = page.locator("[data-exercise-motion]").first();
    await expect(player).toHaveAttribute("data-playing", "true");
    await page.getByRole("button", { name: "Pause demonstration" }).click();
    await expect(player).toHaveAttribute("data-playing", "false");
    const bar = page.getByRole("slider", { name: "Position in the movement" });
    await bar.fill("250");
    expect(Number(await bar.inputValue())).toBe(250);
    await page.getByRole("button", { name: /Playback speed normal/ }).click();
    await expect(page.getByRole("button", { name: /Playback speed half/ })).toBeVisible();
    await page.getByRole("button", { name: "Replay from the start" }).click();
    await expect(player).toHaveAttribute("data-playing", "true");
    await page.getByRole("button", { name: "Full screen" }).click();
    const exit = page.getByRole("button", { name: "Exit full screen" });
    await expect(exit).toBeVisible();
    // Expanded, the picture uses the window and the controls are still inside it.
    const big = (await player.boundingBox())!;
    expect(big.width).toBeGreaterThanOrEqual(389);
    expect(big.height).toBeGreaterThanOrEqual(600);
    const exitBox = (await exit.boundingBox())!;
    expect(exitBox.y + exitBox.height).toBeLessThanOrEqual(844.5);
    await shot(page, "player-expanded-390");
    await exit.click();
    await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();

    // The written technique is on the page with the demonstration.
    for (const heading of ["How to do it", "Breathing, range & setup", "Form cues", "Common mistakes"]) await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.getByTestId("exercise-start")).toContainText("Starting position");
    // Our own demonstration says who checked it, and the outside search is kept apart and labelled.
    await expect(page.getByTestId("demo-review")).toContainText("Not yet reviewed by a qualified coach");
    await expect(page.getByTestId("external-video-search")).toContainText("Outside the app · not reviewed");
    await shot(page, "exercise-page-390", true);
  });

  test("a demonstration that fails to load says so, keeps the written steps, and recovers on Try again", async ({ browser }) => {
    test.setTimeout(120_000);
    // Without the offline cache, so the request for the animation engine can be failed on purpose.
    const context = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block", storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: "ngf.e2e.noIntro", value: "1" }] }] } });
    const page = await context.newPage();
    await signUpAndConfirm(page, uniqueEmail("p3err"));
    await completeOnboarding(page);

    // Fail the script that holds the animation engine (recognised by a sentence only it contains).
    let failing = true;
    let blocked = 0;
    await page.route("**/_next/static/chunks/**", async (route) => {
      if (!failing) return route.continue();
      const res = await route.fetch();
      const body = await res.text();
      if (body.includes("Follow the written steps instead")) {
        blocked++;
        return route.abort("failed");
      }
      return route.fulfill({ response: res, body });
    });
    await page.goto("/train/exercises/goblet-squat");
    const demo = page.getByTestId("exercise-demo").first();
    await expect(demo).toHaveAttribute("data-demo-state", "error", { timeout: 20_000 });
    expect(blocked).toBeGreaterThan(0);
    const alert = page.getByTestId("demo-error");
    await expect(alert).toHaveAttribute("role", "alert");
    await expect(alert).toContainText("The demonstration could not be loaded");
    await expect(page.getByRole("heading", { name: "How to do it" })).toBeVisible();
    await expect(page.locator("[data-exercise-motion]")).toHaveCount(0);
    await shot(page, "player-load-error-390");

    failing = false;
    await page.getByTestId("demo-retry").click();
    await ready(page);
    await expect(page.locator("[data-exercise-motion]").first()).toHaveAttribute("data-playing", "true");
    await expect(page.getByTestId("demo-error")).toHaveCount(0);
    await context.close();
  });

  test("with Reduce Motion on, the demonstration starts paused, says why, and still plays on request", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signUpAndConfirm(page, uniqueEmail("p3rm"));
    await completeOnboarding(page);
    await page.goto("/train/exercises/back-squat");
    await ready(page);
    const player = page.locator("[data-exercise-motion]").first();
    await expect(player).toHaveAttribute("data-reduced-motion", "true");
    await expect(player).toHaveAttribute("data-playing", "false");
    const note = player.locator("[data-motion-reduced-note]");
    await expect(note).toContainText("Paused because Reduce Motion is on");
    // It is not a blank box: a still frame is drawn.
    const drawn = await player.locator("canvas").first().evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4 * 97) if (d[i]! > 0) n++;
      return n;
    });
    expect(drawn).toBeGreaterThan(50);
    await shot(page, "player-reduced-motion-390");
    // Stepping through with the bar works without playing.
    await page.getByRole("slider", { name: "Position in the movement" }).fill("600");
    await expect(player).toHaveAttribute("data-playing", "false");
    await page.getByRole("button", { name: "Play demonstration" }).click();
    await expect(player).toHaveAttribute("data-playing", "true");
    await expect(note).toHaveCount(0);
  });

  test("media is labelled, an unreviewed outside video never replaces the animation, and a video that cannot play gives way to it", async ({ page }) => {
    test.setTimeout(150_000);
    // Two exercises no other browser test opens.
    const [extra, filmed] = await Promise.all([exerciseId("hip-abduction"), exerciseId("back-extension")]);
    await Promise.all([clearMedia(extra), clearMedia(filmed)]);
    try {
      // The first row is written the way the app wrote media before migration 106: no details at all.
      await serviceRest("exercise_media", {
        method: "POST",
        body: { exercise_id: extra, media_type: "video", external_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", license: "Embedded from the creator's channel", alt_text: "Hip abduction walkthrough" },
      });
      await serviceRest("exercise_media", {
        method: "POST",
        body: {
          exercise_id: filmed,
          media_type: "video",
          // An uploaded file that is no longer in storage.
          storage_path: "back-extension/removed-side-view.mp4",
          license: "Owned by Narrow Gate Fitness",
          alt_text: "Back extension from the side",
          source: "filmed",
          angle: "side",
          version: 2,
          rights_holder: "Narrow Gate Fitness",
          review_status: "reviewed",
          reviewed_by: "Dr. Test Reviewer",
          reviewer_credential: "CSCS",
          reviewed_at: "2026-11-30T12:00:00Z",
        },
      });
      await signUpAndConfirm(page, uniqueEmail("p3media"));
      await completeOnboarding(page);

      // Another creator's video nobody qualified has reviewed: the animation still leads; the video is an extra.
      await page.goto("/train/exercises/hip-abduction");
      await ready(page);
      const lead = page.locator("[data-exercise-motion]").first();
      await expect(lead).toBeVisible();
      const more = page.getByTestId("exercise-media-more");
      await expect(more).toContainText("More views");
      const outside = more.getByTestId("exercise-media");
      await expect(outside).toHaveAttribute("data-media-source", "external");
      await expect(outside).toHaveAttribute("data-media-reviewed", "false");
      await expect(outside).toContainText("Video from another creator");
      await expect(outside.getByTestId("media-review")).toHaveText("Not yet reviewed by a qualified coach.");
      expect((await lead.boundingBox())!.y).toBeLessThan((await more.boundingBox())!.y);
      await shot(page, "media-outside-video-390", true);

      // A filmed, reviewed video leads and says who reviewed it. Its file is missing from storage, so the animation
      // takes its place with a line saying so.
      await page.goto("/train/exercises/back-extension");
      const figure = page.getByTestId("exercise-media").first();
      await expect(figure).toHaveAttribute("data-media-source", "filmed");
      await expect(figure).toHaveAttribute("data-media-reviewed", "true");
      await expect(figure).toContainText("Filmed video · Side view · version 2");
      await expect(figure.getByTestId("media-review")).toHaveText("Reviewed by Dr. Test Reviewer, CSCS, on November 30, 2026.");
      await expect(figure).toContainText("Licence: Owned by Narrow Gate Fitness · Rights holder: Narrow Gate Fitness");
      const fallback = figure.getByTestId("demo-video-fallback");
      await expect(fallback).toBeVisible({ timeout: 20_000 });
      await expect(fallback.getByRole("status")).toContainText("The video could not be played, so the animated demonstration is shown instead");
      await expect(fallback.locator("[data-exercise-motion]")).toBeVisible();
      await shot(page, "media-filmed-fallback-390", true);
    } finally {
      await Promise.all([clearMedia(extra), clearMedia(filmed)]);
    }
  });

  test("an admin records a qualified review, and only then does the member page say it was reviewed", async ({ page }) => {
    test.setTimeout(180_000);
    const id = await exerciseId("seated-calf-raise");
    await clearMedia(id);
    try {
      const email = uniqueEmail("p3admin");
      await signUpAndConfirm(page, email);
      await completeOnboarding(page);
      await serviceRest(`profiles?id=eq.${await userIdFor(email)}`, { method: "PATCH", body: { role: "admin" } });
      await page.goto("/admin");
      await page.waitForURL(/\/admin\/mfa/);
      const secret = (await page.getByTestId("admin-mfa-secret").innerText()).trim();
      await page.getByLabel("Code").fill(totpCode(secret));
      await page.getByRole("button", { name: "Continue to Admin" }).click();
      await page.waitForURL((u) => u.pathname === "/admin");

      // Add a link with its details.
      await page.goto(`/admin/exercises?id=${id}`);
      const linkForm = page.locator("form").filter({ has: page.locator('input[name="externalUrl"]') });
      const fillLink = async (url: string) => {
        await linkForm.locator('select[name="mediaType"]').selectOption("video");
        await linkForm.locator('input[name="externalUrl"]').fill(url);
        await linkForm.locator('input[name="license"]').fill("Owned by Narrow Gate Fitness");
        await linkForm.locator('input[name="altText"]').fill("Seated calf raise from the side");
        await linkForm.locator('input[name="confirm"]').check();
      };
      // A link to a video file on another site could never play (the app's content rules block it): refused.
      await fillLink("https://media.invalid/seated-calf-raise.mp4");
      await linkForm.getByRole("button", { name: /Add/ }).click();
      await expect(linkForm).toContainText("Only YouTube and Vimeo video links can be shown. Upload the video file instead.");
      expect(await serviceRest<unknown[]>(`exercise_media?exercise_id=eq.${id}&select=id`)).toEqual([]);
      // Our own filmed video, hosted on Vimeo.
      await fillLink("https://vimeo.com/123456789");
      await linkForm.getByText("More details").click();
      await linkForm.locator('select[name="source"]').selectOption("filmed");
      await linkForm.locator('select[name="angle"]').selectOption("side");
      await linkForm.locator('input[name="rightsHolder"]').fill("Narrow Gate Fitness");
      await linkForm.getByRole("button", { name: /Add/ }).click();
      const row = page.getByTestId("admin-media-list").locator("li").first();
      await expect(row).toContainText("Filmed video · Side view · version 1 · main demonstration", { timeout: 20_000 });
      await expect(row).toContainText("Not yet reviewed by a qualified coach.");

      // Before any review is recorded the member page says it has not been reviewed.
      // The video is embedded from Vimeo; this test does not need Vimeo itself.
      await page.route("https://player.vimeo.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html><body></body></html>" }));
      await page.goto("/train/exercises/seated-calf-raise");
      await expect(page.getByTestId("exercise-media").first()).toHaveAttribute("data-media-source", "filmed");
      await expect(page.getByTestId("exercise-media").first().locator("iframe")).toHaveAttribute("src", "https://player.vimeo.com/video/123456789");
      await expect(page.getByTestId("exercise-media").first().getByTestId("media-review")).toHaveText("Not yet reviewed by a qualified coach.");

      // A review without the reviewer's qualification is refused.
      await page.goto(`/admin/exercises?id=${id}`);
      await page.getByText("Record a qualified review").click();
      const reviewForm = page.locator("form").filter({ has: page.locator('input[name="reviewedBy"]') });
      const fillReview = async () => {
        await reviewForm.locator('input[name="reviewedBy"]').fill("Dr. Test Reviewer");
        await reviewForm.locator('input[name="reviewerCredential"]').fill("CSCS, physiotherapist");
        await reviewForm.locator('input[name="reviewedOn"]').fill("2026-11-30");
      };
      await fillReview();
      await reviewForm.getByRole("button", { name: "Record review" }).click();
      await expect(reviewForm).toContainText(/Confirm the review took place|fix the highlighted/i);
      expect((await serviceRest<{ review_status: string }[]>(`exercise_media?exercise_id=eq.${id}&select=review_status`))[0]!.review_status).toBe("unreviewed");

      // With the confirmation it is recorded, shown on the admin screen, and written to the audit log.
      await fillReview();
      await reviewForm.locator('input[name="confirm"]').check();
      await reviewForm.getByRole("button", { name: "Record review" }).click();
      await expect(page.getByTestId("admin-media-list")).toContainText("Reviewed by Dr. Test Reviewer, CSCS, physiotherapist, on November 30, 2026.", { timeout: 20_000 });
      await shot(page, "admin-media-reviewed", true);
      const media = await serviceRest<{ id: string }[]>(`exercise_media?exercise_id=eq.${id}&select=id`);
      const audit = await serviceRest<{ action: string }[]>(`admin_audit_logs?entity_id=eq.${media[0]!.id}&select=action&order=created_at`);
      expect(audit.map((a) => a.action)).toEqual(["exercise_media.create", "exercise_media.review"]);

      await page.goto("/train/exercises/seated-calf-raise");
      const figure = page.getByTestId("exercise-media").first();
      await expect(figure).toHaveAttribute("data-media-reviewed", "true");
      await expect(figure.getByTestId("media-review")).toHaveText("Reviewed by Dr. Test Reviewer, CSCS, physiotherapist, on November 30, 2026.");

      // Hidden from members: the page goes back to the animation alone.
      await page.goto(`/admin/exercises?id=${id}`);
      await page.getByRole("button", { name: "Hide from members" }).click();
      await expect(page.getByTestId("admin-media-list")).toContainText("Hidden from members (not published)", { timeout: 20_000 });
      await page.goto("/train/exercises/seated-calf-raise");
      await ready(page);
      await expect(page.getByTestId("exercise-media")).toHaveCount(0);
      await expect(page.getByTestId("demo-review")).toContainText("Not yet reviewed by a qualified coach");
    } finally {
      await clearMedia(id);
    }
  });
});
