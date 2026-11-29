import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { listenWhenFree } from "./ai-mock-port";
import { completeOnboarding, grantPlan, serviceRest, signUpAndConfirm, uniqueEmail, userIdFor } from "./helpers";
import { problems, watch } from "./screen-checks";

/**
 * Every Biblical AI screen at phone and tablet sizes (the main sweep can't reach them: the feature is off by default),
 * with the same checks as the phone sweep: loads, no script error or blocked script, no crash screen, nothing scrolls
 * sideways, the end of the page clears the tab bar. Widths: 320 pt (SE with Display Zoom), 375 (SE), 393 (iPhone
 * 15), 440 (Pro Max), 768 (iPad portrait), then the largest in-app text size with reduced motion. Also checks the
 * history panel and the study card at the smallest width. Automated layout checks, not physical-device testing.
 */
const MOCK_PORT = Number(process.env.E2E_ANTHROPIC_MOCK_PORT ?? 4777);
const ANSWER = {
  title: "God's love",
  answer: "God loved the world and gave His Son (John 3:16). This is a longer paragraph so the layout is tested with real text: the Gospel is the good news that Christ died for our sins and rose again (1 Corinthians 15:3-4).",
  scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }, { reference: "1 Corinthians 15:3-4" }],
  context: "Jesus speaks with Nicodemus about the new birth (John 3:1-15).",
  application: "Trust Christ.",
  reflection_questions: ["What does it mean to believe?"],
};
const PLAN = {
  title: "Learning to pray",
  objective: "Learn to pray as Jesus taught.",
  days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Matthew 6:5-15" : "Luke 11:1-13"], explanation: "Jesus teaches His disciples to pray.", questions: ["What does this teach about prayer?"] })),
};

test("Biblical AI screens fit every phone and tablet width, with the largest text", async ({ page }) => {
  // Up to 10 minutes waiting for the shared AI stand-in port, then the screens themselves.
  test.setTimeout(1_020_000);
  const mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const parsed = JSON.parse(body);
      const tool = parsed.tool_choice?.name ?? (JSON.stringify(parsed.tools ?? []).includes("submit_plan") ? "submit_plan" : "submit_study");
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: "msg_dev", type: "message", role: "assistant", model: parsed.model, content: [{ type: "tool_use", id: "toolu_dev", name: tool, input: tool === "submit_plan" ? PLAN : ANSWER }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 200 } }));
    });
  });
  // Another file may hold the shared stand-in port for a while: wait for it (never skip silently).
  await listenWhenFree(mock, MOCK_PORT);
  const email = uniqueEmail("bai-dev");
  await serviceRest("feature_flags?key=eq.biblical_ai", { method: "PATCH", body: { enabled: true } });
  try {
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/faith/biblical-ai");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    await page.getByLabel("Your question").fill("What does John 3:16 mean?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByTestId("biblical-ai-answer")).toBeVisible();
    await page.waitForURL(/\?c=/);
    const conversation = page.url().replace(/^https?:\/\/[^/]+/, "");
    await page.getByTestId("biblical-ai-answer").getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("biblical-ai-answer").getByRole("button", { name: "Saved" })).toBeVisible();
    await page.getByLabel("Your question").fill("Create a 7-day study on prayer");
    await page.getByRole("button", { name: "Ask" }).click();
    await page.getByTestId("biblical-ai-study-offer").getByRole("button", { name: "Create study" }).click();
    await page.getByTestId("biblical-ai-study-created").getByRole("link", { name: "Open the study" }).click();
    await page.waitForURL(/\/studies\//);
    const study = page.url().replace(/^https?:\/\/[^/]+/, "");
    await page.goto("/faith/biblical-ai/saved");
    const savedAnswer = await page.getByTestId("saved-studies").getByRole("link", { name: /God's love/ }).getAttribute("href");

    const pages = ["/faith", "/faith/biblical-ai", conversation, "/faith/biblical-ai/saved", savedAnswer!, study, "/faith/bible/words/genesis/1/1", "/faith/bible/john/3?v=16&from=ai&back=%2Ffaith%2Fbiblical-ai"];
    const errors = await watch(page);
    const found: string[] = [];
    const visit = async (label: string, width: number) => {
      for (const path of pages) {
        errors.length = 0;
        const res = await page.goto(path);
        if ((res?.status() ?? 0) >= 400) found.push(`${label} ${path}: HTTP ${res?.status()}`);
        await page.waitForLoadState("networkidle").catch(() => null);
        for (const p of [...(await problems(page, width)), ...errors]) found.push(`${label} ${path}: ${p}`);
      }
    };
    for (const [width, height] of [[320, 568], [375, 667], [393, 852], [440, 956], [768, 1024]] as const) {
      await page.setViewportSize({ width, height });
      await visit(`${width} pt`, width);
    }

    // The history panel and a study card at the smallest width: nothing wider than the screen.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/faith/biblical-ai");
    await page.getByTestId("biblical-ai-history").click();
    await expect(page.getByTestId("biblical-ai-history-panel").getByTestId("biblical-ai-conversations")).toBeVisible();
    const panel = await page.getByTestId("biblical-ai-history-panel").boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(321);
    await page.keyboard.press("Escape");
    await page.getByLabel("Your question").fill("Create a 30-day study on the book of James");
    await page.getByRole("button", { name: "Ask" }).click();
    const card = await page.getByTestId("biblical-ai-study-offer").boundingBox();
    expect(card!.x + card!.width).toBeLessThanOrEqual(321);
    for (const p of await problems(page, 320)) found.push(`320 pt study card: ${p}`);

    // The largest in-app text size with reduced motion.
    const id = await userIdFor(email);
    await serviceRest(`profiles?id=eq.${id}`, { method: "PATCH", body: { text_size: "xlarge", reduce_motion: true } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/faith/biblical-ai");
    await expect(page.locator("html")).toHaveAttribute("data-text-size", "xlarge");
    await visit("375 pt, largest text", 375);

    expect(found, found.join("\n")).toEqual([]);
  } finally {
    await serviceRest("feature_flags?key=eq.biblical_ai", { method: "PATCH", body: { enabled: false } });
    await new Promise((r) => mock.close(r));
  }
});
