import { createServer } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { completeOnboarding, grantPlan, serviceRest, signUpAndConfirm, uniqueEmail } from "./helpers";
import { listenWhenFree } from "./ai-mock-port";

/**
 * Accessibility of the Biblical AI screens, checked with axe-core (WCAG 2.0/2.1 A and AA rules) against the
 * production build: the empty chat, an answer, a study offer, history, saved studies and the word study. axe-core
 * comes from the existing dev dependencies (eslint-plugin-jsx-a11y), so nothing new is installed.
 */
const MOCK_PORT = Number(process.env.E2E_ANTHROPIC_MOCK_PORT ?? 4777);
const AXE = require.resolve("axe-core/axe.min.js");
const ANSWER = {
  title: "God's love",
  answer: "God loved the world and gave His Son (John 3:16).",
  scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }],
  context: "Jesus speaks with Nicodemus.",
  application: "Trust Christ.",
  reflection_questions: ["What does it mean to believe?"],
};

async function audit(page: Page, label: string) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  });
  expect(result, `${label}: accessibility violations`).toEqual([]);
}

test.describe.configure({ mode: "serial" });

test("Biblical AI screens pass the WCAG A and AA checks", async ({ page }) => {
  // Up to 10 minutes waiting for the shared AI stand-in port, then the test itself.
  test.setTimeout(780_000);
  const mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const parsed = JSON.parse(body);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: "msg_a11y", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [{ type: "tool_use", id: "toolu_a11y", name: parsed.tool_choice?.name ?? "submit_study", input: ANSWER }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100 } }));
    });
  });
  // Another file may hold the shared stand-in port for a while: wait for it (never skip silently).
  await listenWhenFree(mock, MOCK_PORT);
  const email = uniqueEmail("bai-a11y");
  await serviceRest("feature_flags?key=eq.biblical_ai", { method: "PATCH", body: { enabled: true } });
  try {
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/faith/biblical-ai");
    await audit(page, "consent");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    await expect(page.getByTestId("biblical-ai-suggestions")).toBeVisible();
    await audit(page, "empty chat");

    await page.getByLabel("Your question").fill("What does John 3:16 mean?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByTestId("biblical-ai-answer")).toBeVisible();
    await page.getByTestId("section-context").locator("summary").click();
    await audit(page, "answer");

    await page.getByLabel("Your question").fill("Create a 14-day study on prayer");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByTestId("biblical-ai-study-offer")).toBeVisible();
    await audit(page, "study offer");

    await page.getByTestId("biblical-ai-history").click();
    await expect(page.getByTestId("biblical-ai-history-panel").getByTestId("biblical-ai-conversations")).toBeVisible();
    await audit(page, "history");
    await page.keyboard.press("Escape");

    await page.goto("/faith/biblical-ai/saved");
    await audit(page, "saved studies");
    await page.goto("/faith/bible/words/genesis/1/1");
    await audit(page, "word study");
  } finally {
    await serviceRest("feature_flags?key=eq.biblical_ai", { method: "PATCH", body: { enabled: false } });
    await new Promise((r) => mock.close(r));
  }
});
