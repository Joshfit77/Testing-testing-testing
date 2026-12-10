import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { completeOnboarding, grantPlan, serviceRest, signUpAndConfirm, uniqueEmail, userIdFor } from "./helpers";
import { listenWhenFree } from "./ai-mock-port";

/**
 * Narrow Gate Biblical AI in the browser, against the production build with a local stand-in for the AI API (port
 * E2E_ANTHROPIC_MOCK_PORT, shared with the other AI specs). One flow, so the global `biblical_ai` flag is on only while
 * it runs; it is switched off again at the end.
 */
const MOCK_PORT = Number(process.env.E2E_ANTHROPIC_MOCK_PORT ?? 4777);
const ANSWER = {
  title: "God's love in John 3:16",
  answer: "John 3:16 shows that God loved the world by giving His Son, so that whoever believes in Him has eternal life. Compare Romans 5:8.",
  scripture: [{ reference: "John 3:16", quote: "For God so loved the world" }, { reference: "Romans 5:8" }],
  context: "Jesus speaks with Nicodemus about the new birth (John 3:1-15).",
  application: "Trust Christ, and thank God for His love.",
  reflection_questions: ["What does it mean to believe in Him?"],
};
const PLAN = {
  title: "Learning to pray",
  objective: "Learn to pray as Jesus taught.",
  days: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, title: `Day ${d}`, readings: [d % 2 ? "Matthew 6:5-15" : "Luke 11:1-13"], explanation: "Jesus teaches His disciples to pray.", questions: ["What does this teach about prayer?"] })),
};

async function setFlag(on: boolean) {
  await serviceRest("feature_flags?key=eq.biblical_ai", { method: "PATCH", body: { enabled: on } });
}

test.describe.configure({ mode: "serial" });

test.describe("Narrow Gate Biblical AI", () => {
  test("hidden while off; with it on: one chat (no categories), verified Scripture, save, report, reader peek, studies from the chat, history, word study", async ({ page }) => {
    // Up to 10 minutes waiting for the shared AI stand-in port, then the test itself.
    test.setTimeout(900_000);
    const seen: { tool_choice?: { name: string }; messages: { content: unknown }[] }[] = [];
    const mock = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const parsed = JSON.parse(body);
        seen.push(parsed);
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            id: `msg_bai_${seen.length}`,
            type: "message",
            role: "assistant",
            model: "claude-haiku-5-5",
            content: [{ type: "tool_use", id: `toolu_${seen.length}`, name: parsed.tool_choice?.name ?? "submit_study", input: parsed.tool_choice?.name === "submit_plan" ? PLAN : ANSWER }],
            stop_reason: "tool_use",
            stop_sequence: null,
            usage: { input_tokens: 1200, output_tokens: 200 },
          }),
        );
      });
    });
    // Another file may hold the shared stand-in port for a while: wait for it (never skip silently).
    await listenWhenFree(mock, MOCK_PORT);

    const email = uniqueEmail("bai");
    try {
      await setFlag(false);
      await signUpAndConfirm(page, email);
      await completeOnboarding(page);

      // Off: nothing of Biblical AI shows, and its pages don't exist.
      await page.goto("/faith");
      await expect(page.getByTestId("biblical-ai-card")).toHaveCount(0);
      const off = await page.goto("/faith/biblical-ai");
      expect(off?.status()).toBe(404);

      await setFlag(true);
      await page.goto("/faith");
      const card = page.getByTestId("biblical-ai-card");
      await expect(card).toBeVisible();
      await expect(card).toContainText("Rooted in Scripture. Centered on Christ.");

      // One chat: no study areas or categories to choose; consent first, on the same screen.
      await page.goto("/faith/biblical-ai");
      await expect(page.getByRole("heading", { name: "Narrow Gate Biblical AI", level: 1 })).toBeVisible();
      await expect(page.locator('[data-testid^="category-"]')).toHaveCount(0);
      await expect(page.getByText("Study areas")).toHaveCount(0);
      await expect(page.getByTestId("biblical-ai-consent")).toBeVisible();
      await expect(page.getByLabel("Your question")).toHaveCount(0);
      await page.getByRole("button", { name: "Allow and continue" }).click();
      await expect(page.getByTestId("biblical-ai-remaining")).toHaveText("3 questions left today");
      await expect(page.getByTestId("biblical-ai-toolbar")).toBeVisible();

      // Optional suggested questions fill the box; nothing is sent until Ask. Free members aren't offered studies.
      const suggestions = page.getByTestId("biblical-ai-suggestions");
      await expect(suggestions).toBeVisible();
      await expect(suggestions).not.toContainText("Create a 14-day Bible study");
      await suggestions.getByRole("button").first().click();
      await expect(page.getByLabel("Your question")).toHaveValue("What is the Gospel, according to 1 Corinthians 15:1–4?");
      expect(seen.length).toBe(0);

      // Free: Deep study is Pro.
      await expect(page.getByRole("radio", { name: /Deep study · Pro/ })).toBeDisabled();
      await page.getByLabel("Your question").fill("What does John 3:16 mean?");
      await page.getByRole("button", { name: "Ask" }).click();
      const answer = page.getByTestId("biblical-ai-answer").last();
      await expect(answer).toContainText("God loved the world by giving His Son");
      // Scripture shown from the BSB, not from the AI.
      const scripture = answer.getByTestId("biblical-ai-scripture");
      await expect(scripture).toContainText("Scripture · Berean Standard Bible");
      await expect(scripture).toContainText("For God so loved the world that He gave His one and only Son");
      await expect(scripture).toContainText("But God proves His love for us in this");
      await expect(page.getByTestId("biblical-ai-remaining")).toHaveText("2 questions left today");
      await expect(page).toHaveURL(/\/faith\/biblical-ai\?c=[0-9a-f-]{36}$/);
      await expect(page.getByTestId("biblical-ai-welcome")).toHaveCount(0);
      // What the AI received: a forced tool call and the verified passage; nothing about the account. The question
      // was routed by the server (no category was sent by the screen).
      const sent = seen.at(-1)!;
      expect(sent.tool_choice?.name).toBe("submit_study");
      expect(JSON.stringify(sent.messages.at(-1)!.content)).toContain("John 3:16: For God so loved the world");
      expect(JSON.stringify(sent)).not.toMatch(/@example|journal/i);

      // Regression (UX review H1): following a reference before anything else, then going back, shows the same
      // conversation with its answer (it used to show an empty chat, and the next question started a new one).
      await scripture.getByRole("link", { name: "Romans 5:8" }).click();
      await page.waitForURL(/\/faith\/bible\/romans\/5\?v=8&from=ai/);
      await page.goBack();
      await page.waitForURL(/\/faith\/biblical-ai\?c=[0-9a-f-]{36}$/);
      await expect(page.getByTestId("biblical-ai-answer")).toHaveCount(1);
      await expect(page.getByTestId("biblical-ai-welcome")).toHaveCount(0);

      // Sections fold; save; report (an inaccuracy report says what is sent).
      await answer.getByTestId("section-context").locator("summary").click();
      await expect(answer.getByTestId("section-context")).toContainText("Nicodemus");
      await answer.getByRole("button", { name: "Save" }).click();
      await expect(answer.getByRole("button", { name: "Saved" })).toBeVisible();
      await answer.getByRole("button", { name: "Report" }).click();
      await expect(page.getByText(/Your question and this answer will be sent to the Narrow Gate team/)).toBeVisible();
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByText("Thank you. Your report was sent.")).toBeVisible();

      // A reference opens the reader in peek mode: a way back, and the reading position isn't moved.
      const userId = await userIdFor(email);
      const before = await serviceRest<{ book_id: string; chapter: number }[]>(`bible_reading_state?user_id=eq.${userId}&select=book_id,chapter`);
      await scripture.getByRole("link", { name: "Romans 5:8" }).click();
      await page.waitForURL(/\/faith\/bible\/romans\/5\?v=8&from=ai/);
      await expect(page.getByRole("link", { name: "Back to your study" })).toBeVisible();
      await page.waitForTimeout(1600);
      const after = await serviceRest<{ book_id: string; chapter: number }[]>(`bible_reading_state?user_id=eq.${userId}&select=book_id,chapter`);
      expect(after).toEqual(before);
      await page.getByRole("link", { name: "Back to your study" }).click();
      await page.waitForURL(/\/faith\/biblical-ai\?c=/);
      await expect(page.getByTestId("biblical-ai-answer")).toHaveCount(1);

      // A personalized study asked for in the chat. Free: offered as part of Pro, and nothing is sent to the AI.
      const before2 = seen.length;
      await page.getByLabel("Your question").fill("Create a 7-day Bible study on prayer");
      await page.getByRole("button", { name: "Ask" }).click();
      const offer = page.getByTestId("biblical-ai-study-offer");
      await expect(offer).toContainText("included with Pro All Access");
      expect(seen.length).toBe(before2);
      await offer.getByRole("button", { name: "Edit my message" }).click();
      await expect(page.getByLabel("Your question")).toHaveValue("Create a 7-day Bible study on prayer");

      // Pro: confirm the topic and length, and the study is created from the conversation.
      await grantPlan(email, "pro");
      await page.reload();
      await page.getByLabel("Your question").fill("Create a 7-day Bible study on prayer");
      await page.getByRole("button", { name: "Ask" }).click();
      await expect(offer.getByLabel("Topic")).toHaveValue("prayer");
      await expect(offer.getByRole("radio", { name: "7 days" })).toBeChecked();
      await offer.getByRole("button", { name: "Create study" }).click();
      const created = page.getByTestId("biblical-ai-study-created");
      await expect(created).toContainText("Learning to pray");
      expect(seen.at(-1)!.tool_choice?.name).toBe("submit_plan");
      await created.getByRole("link", { name: "Open the study" }).click();
      await page.waitForURL(/\/faith\/biblical-ai\/studies\/[0-9a-f-]{36}$/);
      await expect(page.getByRole("heading", { name: "Learning to pray" })).toBeVisible();

      // Saved studies.
      await page.goto("/faith/biblical-ai/saved");
      await expect(page.getByTestId("saved-studies")).toContainText("God's love in John 3:16");
      await expect(page.getByTestId("saved-studies")).toContainText("Learning to pray");

      // The reader's Study actions prepare a question about the selected passage (nothing is sent until Ask).
      const calls = seen.length;
      await page.goto("/faith/bible/john/3");
      await page.locator("#v16 button").first().click();
      await page.getByRole("toolbar", { name: "Actions for John 3:16" }).getByRole("button", { name: "Study" }).click();
      await expect(page.getByTestId("study-actions")).toBeVisible();
      await page.getByTestId("study-actions").getByRole("link", { name: "Explain this passage" }).click();
      await page.waitForURL(/\/faith\/biblical-ai\?/);
      await expect(page.getByLabel("Your question")).toHaveValue("Explain John 3:16 in its context.");
      expect(seen.length).toBe(calls);
      // New conversation starts clean: the passage it was opened with is no longer attached.
      await expect(page.getByTestId("biblical-ai-header")).toContainText("Studying John 3:16");
      await page.getByTestId("biblical-ai-new").click();
      await page.waitForURL(/\/faith\/biblical-ai$/);
      await expect(page.getByTestId("biblical-ai-header")).not.toContainText("Studying");
      await expect(page.getByLabel("Your question")).toHaveValue("");
      await expect(page.getByTestId("biblical-ai-suggestions")).toBeVisible();

      // The former Ask screen's links still work: they open the chat.
      await page.goto("/faith/biblical-ai/ask?q=Who%20was%20Moses%3F&category=history");
      await page.waitForURL(/\/faith\/biblical-ai\?q=/);
      await expect(page.getByLabel("Your question")).toHaveValue("Who was Moses?");

      // Word study: Greek for John 3:16, Hebrew right to left for Genesis 1:1.
      await page.goto("/faith/bible/words/john/3/16");
      await expect(page.getByTestId("words-original")).toHaveAttribute("lang", "grc");
      await expect(page.getByTestId("words-list").getByRole("listitem").first()).toBeVisible();
      await page.goto("/faith/bible/words/genesis/1/1");
      await expect(page.getByTestId("words-original")).toHaveAttribute("dir", "rtl");
      await expect(page.getByTestId("words-original")).toContainText("בָּרָ֣א");
      await page.goto("/faith/bible/words/mark/16/9");
      await expect(page.getByTestId("words-disputed")).toContainText("main critical text");

      // History, from the chat: rename and delete.
      await page.goto("/faith/biblical-ai");
      await page.getByTestId("biblical-ai-history").click();
      const panel = page.getByTestId("biblical-ai-history-panel");
      const list = panel.getByTestId("biblical-ai-conversations");
      await expect(list).toContainText("God's love in John 3:16");
      await list.getByRole("button", { name: /^Rename/ }).first().click();
      await panel.getByLabel(/^New title for/).fill("John 3 study");
      await panel.getByRole("button", { name: "Save title" }).click();
      await expect(list).toContainText("John 3 study");
      await list.getByRole("button", { name: "Delete John 3 study" }).click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(panel.getByText("Your conversations will appear here.")).toBeVisible();
    } finally {
      await setFlag(false);
      await new Promise((r) => mock.close(r));
    }
  });
});
