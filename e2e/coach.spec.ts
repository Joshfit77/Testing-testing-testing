import { createServer, type IncomingMessage, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { completeOnboarding, grantPlan, mealPhotoFlag, serviceRest, setMealPhotoFlag, signUpAndConfirm, uniqueEmail, userIdFor } from "./helpers";
import { problems } from "./screen-checks";
import { listenWhenFree } from "./ai-mock-port";

/**
 * AI coach end to end, without a real API key and without ever calling the real API.
 *
 * With E2E_ANTHROPIC_MOCK_PORT set, the app server must be started with
 *   ANTHROPIC_API_KEY=e2e-test-key ANTHROPIC_BASE_URL=http://127.0.0.1:<port>
 * so the Anthropic SDK's standard base-URL setting points at the local mock below, which speaks the
 * Messages API streaming (SSE) format, including tool use. Without it, the test checks the honest
 * "not configured" state instead.
 */
const MOCK_PORT = Number(process.env.E2E_ANTHROPIC_MOCK_PORT ?? 0);

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
interface MockRequest {
  model: string;
  system: { type: string; text: string; cache_control?: unknown }[];
  messages: { role: string; content: string | { type: string; [k: string]: unknown }[] }[];
  tools: { name: string; strict?: boolean }[];
  stream?: boolean;
}

const requests: MockRequest[] = [];
/**
 * The coach's own requests: without the small-model safety check (on by default; src/lib/safety/model-check.ts), which
 * is sent the member's message too and is tested in tests/integration/safety-model-check.test.ts.
 */
const coachRequests = () => requests.filter((r) => !(r.tools ?? []).some((t) => t.name === "report_safety_signals"));

/**
 * The meal-photo journey from the capture screen (plan and both consents already in place): a photo, the estimate,
 * the member's corrections, an added food, and the confirmed meal in the diary.
 */
async function mealPhotoReview(page: Page) {
  await page.getByLabel("Choose a meal photo").setInputFiles("public/icons/icon-512.png");
  await expect(page.getByTestId("food-photo-preview")).toBeVisible();
  await page.getByLabel("Meal", { exact: true }).selectOption("lunch");
  await page.getByLabel(/Anything the photo can't show/).fill("no dressing");
  await page.getByTestId("food-photo-analyze").click();
  await expect(page.getByTestId("food-photo-estimate-note")).toContainText("Estimated from a photo, not measured", { timeout: 30_000 });

  // What went to the (mock) AI: one image, on the fast model, with the member's note.
  const sent = requests.filter((r) => r.system.some((b) => b.text.includes("You estimate the nutrition of a meal from one photo"))).at(-1)!;
  expect(sent.model).toBe("claude-haiku-5-5");
  const content = sent.messages[0]!.content as { type: string; source?: { type: string; media_type: string; data: string }; text?: string }[];
  expect(content[0]!).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
  expect(content[0]!.source!.data.length).toBeGreaterThan(1000);
  expect(content[1]!.text).toContain("no dressing");

  // A dark photo is called out, with a way to try another.
  await expect(page.getByTestId("food-photo-quality")).toContainText("looks dark");

  // Questions about what a photo can't show, including oil and portions the app always adds.
  const questions = page.getByTestId("food-photo-questions");
  await expect(questions).toContainText("Was there any sauce on the chicken?");
  await expect(questions).toContainText("cooked in oil or butter");
  await expect(questions).toContainText("hard to judge");

  const items = page.getByTestId("food-photo-item");
  await expect(items).toHaveCount(3);
  // Matched on the server to the app's USDA foods at the photo's estimated weight (database values, estimated amount).
  const chicken = items.nth(0);
  await expect(chicken).toContainText("Chicken breast, cooked (roasted)");
  await expect(chicken).toContainText("150 g");
  await expect(chicken).toContainText("Amount estimated from the photo");
  await expect(items.nth(1)).toContainText("White rice, cooked");
  // Back to the photo estimate, then halve the weight: calories and macros follow.
  await chicken.getByRole("button", { name: "Back to the photo estimate for Grilled chicken breast" }).click();
  await expect(chicken.getByLabel("kcal")).toHaveValue("248");
  await chicken.getByLabel("Grams").fill("75");
  await expect(chicken.getByLabel("kcal")).toHaveValue("124");
  await expect(chicken.getByLabel("Protein g")).toHaveValue("23");

  // No weight for the broccoli: it stays an estimate, with the database food offered.
  const broccoli = items.nth(2);
  await expect(broccoli).toContainText("Low confidence");
  await expect(broccoli.getByTestId("food-photo-suggestion")).toContainText("Broccoli, cooked");
  await expect(broccoli.getByRole("note")).toContainText("don't match the macros");
  await broccoli.getByLabel("kcal").fill("35");
  await expect(broccoli.getByRole("note")).toHaveCount(0);

  // Add the oil it was cooked in, from the food database.
  await questions.getByRole("button", { name: "Olive oil, 1 tbsp" }).click();
  await expect(items).toHaveCount(4);
  await expect(items.nth(3)).toContainText("Database values");
  await expect(items.nth(3)).toContainText("119 kcal");

  // The meal can still be changed on the review screen.
  await page.getByLabel("Add to").selectOption("dinner");
  await page.getByTestId("food-photo-confirm").click();
  await expect(page.getByTestId("food-photo-done")).toContainText("Added 4 items to dinner.");
  await page.getByRole("link", { name: "Go to my diary" }).click();
  // Photo estimates are marked as estimates; matched foods keep their database values but say the amount was estimated.
  await expect(page.getByRole("button", { name: "Edit Grilled chicken breast" })).toContainText("a palm-sized fillet (estimated from a photo) · 124 kcal");
  await expect(page.getByRole("button", { name: "Edit Broccoli" })).toContainText("35 kcal");
  await expect(page.getByRole("button", { name: "Edit Olive oil" })).toContainText("13.5 g · 119 kcal");
  await expect(page.getByRole("button", { name: /^Edit White rice/ })).toContainText("160 g (amount estimated from a photo)");
  await expect(page.getByText("Includes estimated entries")).toBeVisible();
}

/** While set, messages containing "flaky" get this HTTP error from the mock API (429 rate limit / 500). */
let failMode: 429 | 500 | null = null;
let mock: Server | null = null;
let seq = 0;

function sseEvents(model: string, blocks: Block[], stopReason: string) {
  const events: Record<string, unknown>[] = [
    {
      type: "message_start",
      message: { id: `msg_e2e_${++seq}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
    },
  ];
  blocks.forEach((b, index) => {
    if (b.type === "text") {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const chunk of b.text.match(/[\s\S]{1,24}/g) ?? []) events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: chunk } });
    } else {
      events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
      const json = JSON.stringify(b.input);
      const mid = Math.floor(json.length / 2);
      events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json.slice(0, mid) } });
      events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json.slice(mid) } });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 80 } });
  events.push({ type: "message_stop" });
  return events;
}

function reply(req: MockRequest): { blocks: Block[]; stop: string; delayMs: number } {
  const last = req.messages.at(-1)!;
  const toolResult = Array.isArray(last.content) ? last.content.find((c) => c.type === "tool_result") : undefined;
  if (toolResult) {
    const prev = req.messages.at(-2)!;
    const call = (prev.content as { type: string; id?: string; name?: string }[]).find((c) => c.type === "tool_use" && c.id === toolResult.tool_use_id);
    if (call?.name === "get_training_review") {
      const data = JSON.parse(String(toolResult.content)) as { consistency?: { sessionsLast28: number }; data_gaps?: string[] };
      // Held back like a real model's thinking time, so the "Reviewing…" activity line can be seen.
      return { delayMs: 1500, stop: "end_turn", blocks: [{ type: "text", text: `Review: ${data.consistency?.sessionsLast28 ?? "?"} sessions in 4 weeks. Gaps: ${data.data_gaps?.length ?? 0}.` }] };
    }
    if (call?.name === "get_program_recommendations") {
      const data = JSON.parse(String(toolResult.content)) as { training_programs?: { slug: string }[]; habit_programs?: unknown[] };
      return { delayMs: 0, stop: "end_turn", blocks: [{ type: "text", text: `Found ${data.training_programs?.length ?? 0} training and ${data.habit_programs?.length ?? 0} habit programs. Top: ${data.training_programs?.[0]?.slug ?? "none"}.` }] };
    }
    if (call?.name === "get_exercise_history") {
      const data = JSON.parse(String(toolResult.content)) as { sessions_found?: number; error?: string };
      return {
        delayMs: 1500,
        stop: "end_turn",
        blocks: [
          {
            type: "text",
            text: `**Here's your bench plan.** I checked ${data.sessions_found ?? 0} logged bench sessions.\n\n| Week | Bench |\n|---|---|\n| 1 | 3×5 @ RPE 7 |\n| 2 | 3×3 @ RPE 8 |\n\n- Sleep 7–9 hours\n- Eat at maintenance for two weeks`,
          },
        ],
      };
    }
    return { delayMs: 0, stop: "end_turn", blocks: [{ type: "text", text: "I've put a suggested change below — tap **Confirm** if you want it." }] };
  }
  const text = String(typeof last.content === "string" ? last.content : "").toLowerCase();
  const system = req.system.map((b) => b.text).join("\n");
  if (text.includes("review my training")) {
    return { delayMs: 0, stop: "tool_use", blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "get_training_review", input: {} }] };
  }
  if (text.includes("which program")) {
    return { delayMs: 0, stop: "tool_use", blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "get_program_recommendations", input: {} }] };
  }
  if (text.includes("start that program")) {
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_program", input: { program_slug: "full-body-fitness-foundations", reason: "Three full-body days fit your week." } }],
    };
  }
  if (text.includes("recovery week")) {
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_deload_week", input: { keep_percent_of_sets: 60, rpe_cap: 7, reason: "You asked for a lighter week." } }],
    };
  }
  if (text.includes("remember")) {
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_memory", input: { category: "schedule", content: text.includes("rowing") ? "Likes rowing for cardio." : "Trains at 6 am before work." } }],
    };
  }
  if (text.includes("forget")) {
    const ref = system.match(/\[(m-[0-9a-f]{8})\] Schedule:/)?.[1] ?? "m-00000000";
    return { delayMs: 0, stop: "tool_use", blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_forget_memory", input: { memory_ref: ref } }] };
  }
  if (text.includes("swap")) {
    const from = system.match(/← next: [^[]*\[([a-z0-9-]+)\]/)?.[1] ?? "back-squat";
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [
        { type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_exercise_swap", input: { from_exercise_slug: from, to_exercise_slug: from === "push-up" ? "goblet-squat" : "push-up", scope: "next_workout", reason: "A joint-friendly option for today." } },
      ],
    };
  }
  if (text.includes("targets")) {
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [{ type: "tool_use", id: `toolu_e2e_${++seq}`, name: "propose_nutrition_targets", input: { calories: 2400, protein_g: 180, carbs_g: 260, fat_g: 70, reason: "Fuel your training while you build strength." } }],
    };
  }
  if (text.includes("bench")) {
    return {
      delayMs: 0,
      stop: "tool_use",
      blocks: [
        { type: "text", text: "Let me look at your bench history." },
        { type: "tool_use", id: `toolu_e2e_${++seq}`, name: "get_exercise_history", input: { exercise: "bench-press", sessions: 6 } },
      ],
    };
  }
  return { delayMs: 0, stop: "end_turn", blocks: [{ type: "text", text: "Happy to help with your training." }] };
}

/** Non-streaming structured replies (messages.parse): an AI meal plan from the dish list the app sent. */
function structuredReply(req: MockRequest): Record<string, unknown> | null {
  const system = req.system.map((b) => b.text).join("\n");
  const user = String(typeof req.messages[0]?.content === "string" ? req.messages[0].content : "");
  if (system.includes("Plan mode: create a training plan")) {
    // The latest message decides: "huge" gets a draft the app's checks must block (a 10-exercise, 10-set day).
    const last = req.messages.at(-1)?.content;
    const lastText = typeof last === "string" ? last : JSON.stringify(last ?? "");
    const ex = (exercise_slug: string, sets: number, reps: string, rest_seconds: number, substitute_slugs: string[] = []) => ({ exercise_slug, sets, reps, seconds: null, rest_seconds, rpe: 7, notes: null, substitute_slugs });
    if (/huge/i.test(lastText)) {
      const slugs = ["back-squat", "front-squat", "leg-press", "romanian-deadlift", "hip-thrust", "walking-lunge", "leg-extension", "bench-press", "barbell-row", "overhead-press"];
      return {
        reply: "Here is a very long day.",
        plan: { name: "E2E Huge Draft", summary: "Too long.", weeks: 1, session_minutes: 150, difficulty: "advanced", progression: "Add load every week.", deload: "", days: [{ name: "Everything", focus: "All", warmup: [], exercises: slugs.map((s) => ex(s, 10, "8", 300)) }] },
      };
    }
    return {
      reply: "Here is a three-day strength draft. Skip anything that causes pain.",
      plan: {
        name: "E2E Strength Draft",
        summary: "Three full-body days.",
        weeks: 4,
        session_minutes: 60,
        difficulty: "intermediate",
        progression: "Add a rep each week, then add load at the top of the range.",
        deload: "Week 4: half the sets at RPE 6.",
        days: [
          { name: "Day A", focus: "Squat", warmup: ["Bike 5 minutes", "Squat ramp-up sets"], exercises: [ex("back-squat", 3, "5", 150, ["front-squat", "leg-press"]), ex("barbell-row", 3, "8", 90)] },
          { name: "Day B", focus: "Bench", warmup: ["Rowing 5 minutes", "Bench ramp-up sets"], exercises: [ex("bench-press", 3, "5", 150, ["dumbbell-bench-press"]), ex("romanian-deadlift", 3, "8", 90)] },
          { name: "Day C", focus: "Pull", warmup: [], exercises: [ex("conventional-deadlift", 3, "5", 150), ex("push-up", 3, "10", 60)] },
        ],
      },
    };
  }
  if (system.includes("You explain a packaged food")) {
    return {
      summary: "At 160 kcal and 3 g protein per 40 g serving, this fits as a small pre-workout carb snack rather than a protein source.",
      fits: ["Quick carbohydrates (31 g per serving) before training"],
      watch_outs: ["12 g sugars per serving, a large share of the sugars in your day"],
      uncertainties: ["Added sugars aren't listed separately (not available)"],
    };
  }
  if (system.includes("You transcribe the text printed on a food label")) {
    return {
      is_label: true,
      legibility: "partly",
      product_name: "Cherry Fizz",
      // One word the "AI" couldn't read, for the member to fix before checking.
      ingredients_text: "Carbonated water, sugar, acid: citric acid, colour: E129, sweetener: [?], flavourings.",
      allergen_statement: "May contain milk.",
      nutrition: { basis: "per_100ml", serving_size_grams: 330, calories: 42, protein_g: 0, carbs_g: 10.6, sugars_g: 10.6, fat_g: 0, sat_fat_g: 0, fiber_g: null, salt_g: 0.02, sodium_mg: null },
    };
  }
  if (system.includes("You estimate the nutrition of a meal from one photo")) {
    const it = (name: string, portion: string, grams: number | null, calories: number, p: number, c: number, f: number, confidence: string, search_term: string) => ({
      name,
      visible_ingredients: [name.toLowerCase()],
      portion,
      grams,
      calories,
      protein_g: p,
      carbs_g: c,
      fat_g: f,
      confidence,
      search_term,
    });
    return {
      is_food: true,
      photo_quality: "dark",
      packaged: false,
      summary: "Grilled chicken with white rice and broccoli.",
      items: [
        it("Grilled chicken breast", "a palm-sized fillet", 150, 248, 46, 0, 5.4, "medium", "chicken breast"),
        it("White rice", "about 1 cup", 160, 208, 4.3, 45, 0.4, "medium", "rice"),
        // Calories that don't match the macros: the app must flag them for the member to check.
        it("Broccoli", "a handful", null, 600, 2.5, 6, 0.4, "low", "broccoli"),
      ],
      questions: [{ topic: "sauce", question: "Was there any sauce on the chicken?" }],
    };
  }
  if (!system.includes("You arrange meal plans")) return null;
  const days = Number(user.match(/Plan (\d+) day/)?.[1] ?? 1);
  const slots = [...user.matchAll(/(\d+): [^(;]+\((breakfast|lunch|dinner|snack),/g)].map((m) => ({ index: Number(m[1]), slot: m[2]! }));
  const dishes = user
    .split("\n")
    .filter((l) => /^(app|recipe|meal):/.test(l))
    .map((l) => {
      const [key, , meals] = l.split(" | ");
      return { key: key!, meals: (meals ?? "").split("/") };
    });
  const plan = Array.from({ length: days }, (_, day) => {
    const used = new Set<string>();
    return {
      day_index: day,
      meals: slots.map((s, i) => {
        // The first day's last meal names a dish that doesn't exist: the app must refill it.
        if (day === 0 && i === slots.length - 1) return { slot_index: s.index, dish_key: "app:not-a-real-dish", portion: 1 };
        const options = dishes.filter((d) => d.meals.includes(s.slot) && !used.has(d.key));
        const pick = options[day % Math.max(1, options.length)] ?? options[0];
        if (pick) used.add(pick.key);
        return { slot_index: s.index, dish_key: pick?.key ?? "app:none", portion: 1 };
      }),
    };
  });
  return { summary: "High-protein days built from your dishes.", days: plan, assumptions: ["Quick breakfasts means under ten minutes."] };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

test.beforeAll(async () => {
  if (!MOCK_PORT) return;
  mock = createServer(async (req, res) => {
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
      res.statusCode = 404;
      res.end(JSON.stringify({ type: "error", error: { type: "not_found_error", message: "mock: not found" } }));
      return;
    }
    const body = JSON.parse(await readBody(req)) as MockRequest;
    requests.push(body);
    if (failMode && JSON.stringify(body.messages).includes("flaky")) {
      const type = failMode === 429 ? "rate_limit_error" : "api_error";
      // retry-after-ms keeps the SDK's automatic retries fast.
      res.writeHead(failMode, { "Content-Type": "application/json", "retry-after-ms": "10", "request-id": `req_e2e_fail_${++seq}` });
      res.end(JSON.stringify({ type: "error", error: { type, message: `mock ${failMode}` } }));
      return;
    }
    if (!body.stream) {
      const structured = structuredReply(body);
      if (structured) {
        res.writeHead(200, { "Content-Type": "application/json", "request-id": `req_e2e_${++seq}` });
        res.end(
          JSON.stringify({
            id: `msg_e2e_${seq}`,
            type: "message",
            role: "assistant",
            model: body.model,
            content: [{ type: "text", text: JSON.stringify(structured) }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 900, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          }),
        );
        return;
      }
    }
    const r = reply(body);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "request-id": `req_e2e_${seq}` });
    const events = sseEvents(body.model, r.blocks, r.stop);
    if (r.delayMs) {
      // Send the start, wait (so the UI shows tool activity), then the rest.
      res.write(`event: message_start\ndata: ${JSON.stringify(events[0])}\n\n`);
      await new Promise((resolve) => setTimeout(resolve, r.delayMs));
      events.shift();
    }
    for (const e of events) res.write(`event: ${e.type as string}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
  // Another file may hold the shared stand-in port for a while: wait for it rather than fail.
  test.setTimeout(660_000);
  await listenWhenFree(mock, MOCK_PORT);
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => (mock ? mock.close(() => resolve()) : resolve()));
});

test.describe("AI coach", () => {
  test("says honestly when the coach isn't configured", async ({ page }) => {
    test.skip(Boolean(MOCK_PORT), "the app under test was started with a (mock) AI provider");
    const email = uniqueEmail("coach-off");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await expect(page.getByText("The coach is unavailable right now. Everything else in the app works normally.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  });

  test("emergency and crisis numbers are one tap from the coach, on a page with no AI in it", async ({ page }) => {
    const email = uniqueEmail("coach-help");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await page.goto("/coach");
    // Whatever state the coach is in (open, closed to members or unavailable), the link is there exactly once.
    await expect(page.getByRole("link", { name: /^Need help now\?/ })).toHaveCount(1);
    await page.getByRole("link", { name: /^Need help now\?/ }).click();
    await expect(page).toHaveURL(/\/help\/crisis$/);
    await expect(page.getByRole("heading", { level: 1, name: "Need help now?" })).toBeVisible();
    await expect(page.getByRole("link", { name: "988" }).first()).toHaveAttribute("href", "tel:988");
    await expect(page.getByRole("link", { name: "116 123" }).first()).toHaveAttribute("href", "tel:116123");
    await expect(page.getByRole("note")).toContainText("not an emergency service");
  });

  test("the emergency and crisis numbers page opens without signing in", async ({ page }) => {
    await page.goto("/help/crisis");
    await expect(page).toHaveURL(/\/help\/crisis$/);
    await expect(page.getByRole("heading", { level: 1, name: "Need help now?" })).toBeVisible();
    for (const place of ["United States", "United Kingdom", "Ireland", "Australia", "Canada", "European Union"]) {
      await expect(page.getByRole("heading", { level: 3, name: place })).toBeVisible();
    }
    await expect(page.getByText(/findahelpline\.com/)).toBeVisible();
  });

  test("a link to a conversation older than the 30 in History still opens it (O-15)", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-old-chat");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    const uid = await userIdFor(email);
    await serviceRest(`profiles?id=eq.${uid}`, { method: "PATCH", body: { ai_data_consent_at: new Date().toISOString() }, prefer: "return=minimal" });
    const oldId = crypto.randomUUID();
    const recent = Array.from({ length: 30 }, (_, i) => ({ id: crypto.randomUUID(), user_id: uid, title: `Recent chat ${i + 1}`, updated_at: new Date(Date.now() - i * 60_000).toISOString() }));
    await serviceRest("ai_conversations", { method: "POST", body: [{ id: oldId, user_id: uid, title: "The oldest chat", updated_at: "2025-01-05T10:00:00Z" }, ...recent], prefer: "return=minimal" });
    await serviceRest("ai_messages", {
      method: "POST",
      body: [
        { conversation_id: oldId, user_id: uid, role: "user", content: "How should I warm up for squats?", created_at: "2025-01-05T10:00:00Z" },
        { conversation_id: oldId, user_id: uid, role: "assistant", content: "Start with an empty bar and add weight over three sets.", created_at: "2025-01-05T10:00:05Z" },
      ],
      prefer: "return=minimal",
    });
    await page.goto(`/coach?c=${oldId}`);
    await expect(page.getByTestId("coach-reply").getByText("Start with an empty bar and add weight over three sets.")).toBeVisible();
    await expect(page.getByText("How should I warm up for squats?", { exact: true }).first()).toBeVisible();
  });

  test("streams a tool-using answer, persists history and applies a confirmed swap", async ({ page, context }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const email = uniqueEmail("coach");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");

    // Nothing is sent to the AI provider until the user allows it.
    await expect(page.getByRole("heading", { name: /your data and our AI features/ })).toBeVisible();
    await expect(page.getByLabel("Message the AI coach")).toHaveCount(0);
    await page.getByRole("button", { name: "Allow and continue" }).click();

    // Starter questions are built from the user's data (new user with a starter program): beginner-safe, no deload yet.
    const starters = page.getByLabel("Suggested questions");
    await expect(starters.getByRole("button", { name: "How do I start my first week?" })).toBeVisible();
    await expect(starters.getByRole("button", { name: "Plan my deload" })).toHaveCount(0);
    await expect(starters.getByRole("button", { name: /What should I eat before today's .+ workout\?/ })).toBeVisible();

    // A tool-using answer: activity indicator, then markdown (table + list).
    await page.getByLabel("Message the AI coach").fill("Why did my bench stall?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByTestId("coach-activity").getByText("Checking your last 6 bench press sessions…")).toBeVisible();
    const reply = page.getByTestId("coach-reply").last();
    await expect(reply.getByRole("table")).toBeVisible({ timeout: 30_000 });
    await expect(reply.getByRole("cell", { name: "3×5 @ RPE 7" })).toBeVisible();
    await expect(reply.getByText("Here's your bench plan.")).toBeVisible();
    await expect(reply).toContainText("I checked 0 logged bench sessions.");
    await expect(page.getByText("1/150 AI requests this month")).toBeVisible();
    await reply.getByRole("button", { name: "Copy reply" }).click();
    await expect(reply.getByRole("button", { name: "Copied" })).toBeVisible();

    // History is persisted per user: reload the conversation.
    await page.waitForURL(/\/coach\?c=/);
    await page.reload();
    await expect(page.locator("p", { hasText: "Why did my bench stall?" })).toBeVisible();
    await expect(page.getByText("History (1)")).toBeVisible();
    await expect(page.getByTestId("coach-reply").last().getByRole("table")).toBeVisible();

    // A proposed change is NOT applied until the user confirms it.
    await page.getByLabel("Message the AI coach").fill("Please swap my first exercise today");
    await page.getByRole("button", { name: "Send message" }).click();
    const card = page.getByTestId("coach-suggestion").last();
    await expect(card.getByText("Suggested exercise swap")).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText("Next session only")).toBeVisible();
    await page.goto("/home");
    await expect(page.getByText(/^Push-Up ·/)).toHaveCount(0);
    await page.goBack();
    const card2 = page.getByTestId("coach-suggestion").last();
    await card2.getByRole("button", { name: "Confirm" }).click();
    await expect(card2.getByRole("status")).toContainText(/Swapped .+ for Push-Up in your next session\./);
    await expect(card2.getByText("applied", { exact: true })).toBeVisible();
    // Home no longer lists exercises (Stage 1 redesign): the swap shows when the next session starts.
    await page.goto("/home");
    await page.getByRole("link", { name: /^Start (Today's Workout|workout)/i }).click();
    await page.waitForURL(/\/train\/workout/);
    await expect(page.getByText("Push-Up", { exact: true }).first()).toBeVisible();

    // Nutrition targets: dismissing leaves targets unchanged.
    await page.goto("/coach");
    await page.getByLabel("Message the AI coach").fill("Can you set new nutrition targets?");
    await page.getByRole("button", { name: "Send message" }).click();
    const nCard = page.getByTestId("coach-suggestion").last();
    await expect(nCard.getByText("Suggested nutrition targets")).toBeVisible({ timeout: 30_000 });
    await expect(nCard.getByText("2400")).toBeVisible();
    // The chat smooth-scrolls to the newest reply; tap once the scrolling has settled.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let last = -1;
          let still = 0;
          const tick = () => {
            const y = window.scrollY;
            still = y === last ? still + 1 : 0;
            last = y;
            if (still >= 5) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    await nCard.getByRole("button", { name: "Not now" }).click();
    await expect(nCard.getByText("dismissed", { exact: true })).toBeVisible();
    await expect(nCard.getByRole("button", { name: "Confirm" })).toHaveCount(0);

    // What the server sent to the (mock) API.
    // Task-based routing: a "why has it stalled" review goes to the larger model, a simple swap to the fast one.
    const first = coachRequests().find((r) => JSON.stringify(r.messages).includes("Why did my bench stall?"))!;
    expect(first.model).toBe("claude-sonnet-5-5");
    const swap = coachRequests().find((r) => JSON.stringify(r.messages.at(-1)).includes("Please swap my first exercise today"))!;
    expect(swap.model).toBe("claude-haiku-5-5");
    expect(first.stream).toBe(true);
    expect(first.tools.map((t) => t.name)).toEqual([
      "get_recent_workouts",
      "get_exercise_history",
      "get_nutrition_summary",
      "get_program_week",
      "search_exercises",
      "get_food_nutrition",
      "calculate",
      "propose_exercise_swap",
      "propose_nutrition_targets",
      "propose_bodyweight_log",
      "get_training_review",
      "get_sleep_summary",
      "analyze_lift_progress",
      "get_running_summary",
      "get_recovery_summary",
      "recall_conversations",
      "propose_target_load",
      "propose_deload_week",
      "propose_volume_change",
      "propose_memory",
      "propose_forget_memory",
      "get_program_recommendations",
      "propose_program",
      "analyze_nutrition",
      "get_exercise_details",
    ]);
    // Strict schemas within the API's limit of 20 strict tools (src/lib/coach/tools.ts, isStrictTool): every proposal
    // (it becomes a card the athlete confirms) is strict; a read tool with an empty or one-field input is not.
    expect(first.tools.filter((t) => t.strict === true).length).toBeLessThanOrEqual(20);
    expect(first.tools.filter((t) => t.name.startsWith("propose_")).every((t) => t.strict === true)).toBe(true);
    expect(first.tools.find((t) => t.name === "get_training_review")!.strict).toBeUndefined();
    expect(first.system[0]!.cache_control).toEqual({ type: "ephemeral" });
    expect(first.system[0]!.text).toContain("Narrow Gate Fitness coach");
    expect(first.system.at(-1)!.text).toContain("Athlete context");
    // Christian identity is part of every conversation (Phase 2): there is no setting that leaves it out. The
    // instructions keep training answers first and unchanged, allow one fitting verse at most, and name the verses.
    const system = first.system.map((s) => s.text).join("\n");
    expect(system).toContain("Christian identity: Narrow Gate Fitness is a Christian fitness, health and discipline app.");
    expect(system).toContain("Answer the training or nutrition question first");
    expect(system).toContain("Never use guilt, fear or pressure.");
    expect(system).toContain("Galatians 6:9");
    // Sent once, in its own block between the fixed instructions and the athlete's own context.
    expect(first.system.filter((s) => s.text.includes("Christian identity:"))).toHaveLength(1);
  });

  test("a rate limit or service failure keeps the unsent message, survives a reload and offers retry", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-fail");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const question = "A flaky question about squat depth";

    // 429 from the AI service: friendly error, the message goes back in the box, Try again offered.
    failMode = 429;
    await box.fill(question);
    await page.getByRole("button", { name: "Send message" }).click();
    const alert = page.getByRole("alert").filter({ hasText: /busy|try again/i });
    await expect(alert).toBeVisible({ timeout: 30_000 });
    await expect(alert).toContainText("Your message is still in the box below.");
    await expect(box).toHaveValue(question);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

    // Reopen the app: the unsent message is still there.
    await page.waitForTimeout(600);
    await page.reload();
    await expect(box).toHaveValue(question);
    await expect(page.getByTestId("draft-restored")).toBeVisible();

    // 500 from the AI service: same graceful handling.
    failMode = 500;
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /try again/i })).toBeVisible({ timeout: 30_000 });
    await expect(box).toHaveValue(question);

    // The service recovers: Try again sends the same message once, and the draft is gone afterwards.
    failMode = null;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("coach-reply").last()).toContainText("Happy to help with your training.", { timeout: 30_000 });
    await expect(page.locator("p", { hasText: question })).toHaveCount(1);
    await expect(box).toHaveValue("");
    await page.waitForURL(/\/coach\?c=/);
    await page.reload();
    await expect(box).toHaveValue("");
    await expect(page.locator("p", { hasText: question })).toHaveCount(1);
  });

  test("a reply saved while the connection dropped comes back on Try again: one answer, one charge", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-lost");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    const userId = await userIdFor(email);
    const usage = async () => (await serviceRest<unknown[]>(`ai_usage_events?select=id&user_id=eq.${userId}`)).length;
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const question = "How long should I rest between heavy sets today?";
    const asked = () => coachRequests().filter((b) => JSON.stringify(b.messages).includes(question)).length;

    // The server answers and saves the reply, but the connection drops before any of it reaches the phone.
    let drop = true;
    await page.route("**/api/ai/chat", async (route) => {
      if (!drop) return route.continue();
      drop = false;
      await (await route.fetch()).text();
      await route.abort("connectionreset");
    });
    await box.fill(question);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /try again|reach the server/i })).toBeVisible({ timeout: 30_000 });
    await expect(box).toHaveValue(question);
    expect(asked()).toBe(1);
    expect(await usage()).toBe(1);

    // Try again sends the same request: the saved reply comes back, with no second answer and no second charge.
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("coach-reply").last()).toContainText("Happy to help with your training.", { timeout: 30_000 });
    expect(asked()).toBe(1);
    expect(await usage()).toBe(1);
    await page.waitForURL(/\/coach\?c=/);
    await page.reload();
    await expect(page.locator("p", { hasText: question })).toHaveCount(1);
    await expect(page.getByTestId("coach-reply")).toHaveCount(1);
  });

  test("coaching memory: off until turned on, saved only when approved, used in later chats, and forgettable", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-memory");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const systemOf = (needle: string) => coachRequests().filter((r) => JSON.stringify(r.messages).includes(needle)).at(-1)!.system.map((b) => b.text).join("\n");
    // The box restores drafts as the page hydrates, which can clear text typed a moment too early: retype until it sticks.
    const sendMessage = async (text: string) => {
      await expect(async () => {
        await box.fill(text);
        await page.waitForTimeout(250);
        await expect(box).toHaveValue(text, { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
    };

    // Memory is off by default: the coach is told not to offer, and there's no per-chat switch.
    await sendMessage("Hello coach, memory check one");
    await expect(page.getByTestId("coach-reply").last()).toContainText("Happy to help", { timeout: 30_000 });
    expect(systemOf("memory check one")).toContain("Coaching memory: switched off by the athlete");
    await expect(page.getByLabel("Coach may suggest things to remember from this chat")).toHaveCount(0);

    // Turn it on and add a note by hand.
    await page.getByRole("link", { name: "Memory" }).first().click();
    await expect(page.getByRole("heading", { name: "Memory is off" })).toBeVisible();
    await page.getByRole("button", { name: "Turn memory on" }).click();
    await expect(page.getByRole("heading", { name: "Memory is on" })).toBeVisible();
    await page.getByLabel("Type").selectOption("coaching_style");
    await page.getByLabel("What should the coach remember?").fill("Wants short, direct answers.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByTestId("coach-memory").filter({ hasText: "Wants short, direct answers." })).toBeVisible();

    // The coach suggests a memory; the member edits it before saving.
    await page.goto("/coach");
    await expect(page.getByLabel("Coach may suggest things to remember from this chat")).toBeChecked();
    await sendMessage("Please remember I train at 6 am");
    const card = page.getByTestId("coach-suggestion").last();
    await expect(card.getByText("Remember this?")).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText("Trains at 6 am before work.")).toBeVisible();
    await card.getByRole("button", { name: "Edit" }).click();
    await card.getByLabel("Note").fill("Trains at 6:30 am before work.");
    await card.getByRole("button", { name: "Save to memory" }).click();
    await expect(card.getByRole("status")).toHaveText("Saved to your coaching memory.");
    await expect(card.getByText("saved", { exact: true })).toBeVisible();

    // Both notes reach the coach in a new conversation (another device would see the same).
    await page.goto("/coach");
    await sendMessage("Hello again, memory check two");
    await expect(page.getByTestId("coach-reply").last()).toContainText("Happy to help", { timeout: 30_000 });
    const sys = systemOf("memory check two");
    expect(sys).toContain("Trains at 6:30 am before work.");
    expect(sys).toContain("Wants short, direct answers.");
    expect(sys).not.toContain("Trains at 6 am before work.");

    // Asking the coach to forget something.
    await sendMessage("Please forget my training time");
    const forget = page.getByTestId("coach-suggestion").last();
    await expect(forget.getByText("Forget this memory?")).toBeVisible({ timeout: 30_000 });
    await forget.getByRole("button", { name: "Forget" }).click();
    await expect(forget.getByRole("status")).toHaveText("Forgotten.");
    await page.goto("/coach/memory");
    await expect(page.getByTestId("coach-memory")).toHaveCount(1);
    await expect(page.getByText("Trains at 6:30 am before work.")).toHaveCount(0);

    // A change the member confirms is noted (with memory on), so the coach knows later what changed and why.
    await page.goto("/coach");
    await sendMessage("Please swap my first exercise today");
    const swap = page.getByTestId("coach-suggestion").last();
    await expect(swap.getByText("Suggested exercise swap")).toBeVisible({ timeout: 30_000 });
    await swap.getByRole("button", { name: "Confirm" }).click();
    await expect(swap.getByRole("status")).toContainText("Swapped");
    await page.goto("/coach/memory");
    await expect(page.getByTestId("coach-memory").filter({ hasText: /approved swapping .+ for .+ \(next session\)/ })).toContainText("a change you confirmed");

    // "Don't remember anything from this chat": the coach's suggestion is refused on the server, so no card.
    await page.goto("/coach");
    const chatMemory = page.getByLabel("Coach may suggest things to remember from this chat");
    await expect(async () => {
      await chatMemory.uncheck();
      await page.waitForTimeout(250);
      await expect(chatMemory).not.toBeChecked({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await sendMessage("Please remember I like rowing");
    await expect(page.getByTestId("coach-reply").last()).toContainText("suggested change", { timeout: 30_000 });
    await expect(page.getByText("Remember this?")).toHaveCount(0);
    expect(systemOf("Please remember I like rowing")).toContain("not to remember anything from THIS chat");
    await page.waitForURL(/\/coach\?c=/);
    await page.reload();
    await expect(page.getByLabel("Coach may suggest things to remember from this chat")).not.toBeChecked();

    // Delete one, then the rest, and switch memory off.
    await page.goto("/coach/memory");
    await page.getByRole("button", { name: /^Delete memory: Wants short/ }).click();
    await expect(page.getByTestId("coach-memory")).toHaveCount(1);
    await page.getByRole("button", { name: "Delete all" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete all" }).click();
    await expect(page.getByText("Nothing saved yet.")).toBeVisible();
    await page.getByRole("button", { name: "Turn memory off" }).click();
    await expect(page.getByRole("heading", { name: "Memory is off" })).toBeVisible();
  });

  test("adaptive coaching: reads the training review and applies an approved recovery week that can be undone", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-adaptive");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const sendMessage = async (text: string) => {
      await expect(async () => {
        await box.fill(text);
        await page.waitForTimeout(250);
        await expect(box).toHaveValue(text, { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
    };

    await sendMessage("Can you review my training?");
    await expect(page.getByTestId("coach-activity").getByText("Reviewing your recent training…")).toBeVisible();
    await expect(page.getByTestId("coach-reply").last()).toContainText("Review: 0 sessions in 4 weeks.", { timeout: 30_000 });

    await sendMessage("I'd like a recovery week please");
    const card = page.getByTestId("coach-suggestion").last();
    await expect(card.getByText("Suggested training change")).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(/as a recovery week: 60% of the sets, up to RPE 7/)).toBeVisible();
    await card.getByRole("button", { name: "Modify" }).click();
    await card.getByLabel("Keep % of sets").fill("50");
    await card.getByRole("button", { name: "Apply my version" }).click();
    await expect(card.getByRole("status")).toContainText("is now a recovery week: 50% of the sets");
    await page.goto("/train/review");
    const change = page.getByTestId("training-adjustment").first();
    await expect(change).toContainText("recovery week");
    await expect(change).toContainText("from the AI coach");
    await change.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("status")).toContainText("Undone:");
  });

  test("programs: the coach recommends from the app's ranking and a program starts only when the member taps Start", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-program");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const sendMessage = async (text: string) => {
      await expect(async () => {
        await box.fill(text);
        await page.waitForTimeout(250);
        await expect(box).toHaveValue(text, { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
    };

    await sendMessage("Which program should I follow?");
    await expect(page.getByTestId("coach-reply").last()).toContainText(/Found [1-9]\d* training and 7 habit programs/, { timeout: 30_000 });

    await sendMessage("OK, start that program");
    const card = page.getByTestId("coach-suggestion").last();
    await expect(card.getByTestId("program-proposal")).toContainText("Full Body Fitness Foundations", { timeout: 30_000 });
    // The onboarding starter plan is active, so the card says it would be paused, not deleted.
    await expect(card.getByTestId("program-proposal")).toContainText("would be paused, never deleted");
    // Nothing has started yet: the member has no run of that program.
    const uid = await userIdFor(email);
    const runs = () => serviceRest<{ status: string; program: { slug: string } }[]>(`user_programs?user_id=eq.${uid}&select=status,program:training_programs(slug)`);
    expect((await runs()).some((r) => r.program.slug === "full-body-fitness-foundations")).toBe(false);
    await card.getByRole("button", { name: "Start program" }).click();
    await expect(card.getByRole("status")).toContainText("Started Full Body Fitness Foundations");
    await expect(card.getByRole("status")).toContainText("paused with all its history");
    // The new program is active and the starter plan is paused, not deleted.
    const after = await runs();
    expect(after.find((r) => r.program.slug === "full-body-fitness-foundations")?.status).toBe("active");
    expect(after.filter((r) => r.program.slug !== "full-body-fitness-foundations").every((r) => r.status === "paused" || r.status === "saved")).toBe(true);
    expect(after.length).toBeGreaterThanOrEqual(2);
    await page.goto("/home");
    await expect(page.getByTestId("home-workout")).toContainText(/Full Body Fitness Foundations|Day 1/);
  });

  test("program drafts: typed request, the app's checks and estimated times on the card, saved only when asked; a draft that fails the checks isn't shown", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-draft");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const sendMessage = async (text: string) => {
      await expect(async () => {
        await box.fill(text);
        await page.waitForTimeout(250);
        await expect(box).toHaveValue(text, { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
    };

    // No category to choose: the member just asks. While they type it, the screen says what a draft costs.
    await expect(async () => {
      await box.fill("Build me a 3 day strength program");
      await page.waitForTimeout(250);
      await expect(box).toHaveValue("Build me a 3 day strength program", { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    await expect(page.getByTestId("advanced-notice")).toHaveText("Generating a program uses 1 advanced request: 10 of 10 left this month.");
    await page.getByRole("button", { name: "Send message" }).click();
    const preview = page.getByTestId("plan-preview").last();
    await expect(preview).toContainText("E2E Strength Draft", { timeout: 30_000 });
    await expect(preview).toContainText(/~\d+(–\d+)? min \(estimated\)/);
    await expect(preview).toContainText("Warm-up: Bike 5 minutes · Squat ramp-up sets");
    await expect(preview.getByRole("link", { name: "Barbell Front Squat" })).toHaveAttribute("href", "/train/exercises/front-squat");
    await expect(preview.getByTestId("plan-checks")).toContainText("Weekly hard sets");
    await expect(preview.getByTestId("plan-checks")).toContainText("not a review by a qualified coach");
    await expect(preview).toContainText("Deload: Week 4: half the sets at RPE 6.");
    const uid = await userIdFor(email);
    const saved = () => serviceRest<{ id: string; session_minutes: number }[]>(`training_programs?owner_id=eq.${uid}&name=eq.E2E%20Strength%20Draft&select=id,session_minutes`);
    expect(await saved()).toHaveLength(0);
    await preview.getByRole("button", { name: "Save for later" }).click();
    await expect(preview.getByRole("status")).toContainText("Plan saved to My programs.");
    const rows = await saved();
    expect(rows).toHaveLength(1);
    // The saved program carries the alternatives as a note on the exercise.
    const notes = await serviceRest<{ notes: string | null }[]>(`program_exercises?select=notes,day:program_days!inner(week:program_weeks!inner(program_id))&day.week.program_id=eq.${rows[0]!.id}&notes=not.is.null`);
    expect(notes.some((n) => n.notes?.startsWith("Alternatives: Barbell Front Squat"))).toBe(true);

    await sendMessage("Build me a huge 1 day program");
    await expect(page.getByTestId("coach-reply").last()).toContainText("didn't pass our checks", { timeout: 30_000 });
    await expect(page.getByTestId("coach-reply").last()).toContainText("longest session we allow is 150");
    await expect(page.getByTestId("plan-preview")).toHaveCount(1);
  });

  test("follow-ups and the safety screen: suggested questions send on tap; an urgent message gets the fixed notice first and no suggestions", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("coach-followups");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const box = page.getByLabel("Message the AI coach");
    const sendMessage = async (text: string) => {
      await expect(async () => {
        await box.fill(text);
        await page.waitForTimeout(250);
        await expect(box).toHaveValue(text, { timeout: 500 });
      }).toPass({ timeout: 15_000 });
      await page.getByRole("button", { name: "Send message" }).click();
    };

    await sendMessage("How much protein should I eat?");
    await expect(page.getByTestId("coach-reply").last()).toContainText("Happy to help with your training.", { timeout: 30_000 });
    const chips = page.getByTestId("coach-follow-ups");
    await expect(chips.getByRole("button")).toHaveText(["How has my eating been over the last two weeks?", "Ideas for a high-protein snack", "Am I drinking enough water?"]);
    await chips.getByRole("button", { name: "Ideas for a high-protein snack" }).click();
    await expect(page.getByTestId("coach-reply")).toHaveCount(2, { timeout: 30_000 });
    await expect(page.getByText("Ideas for a high-protein snack", { exact: true }).first()).toBeVisible();
    await expect(chips).toHaveCount(1);

    await sendMessage("I passed out after deadlifts yesterday");
    const urgent = page.getByTestId("coach-reply").last();
    await expect(urgent).toContainText("Safety first.", { timeout: 30_000 });
    expect((await urgent.innerText()).trimStart().startsWith("Safety first.")).toBe(true);
    await expect(urgent).toContainText("911");
    await expect(page.getByTestId("coach-reply")).toHaveCount(3);
    await expect(page.getByTestId("coach-follow-ups")).toHaveCount(0);
    await expect(page.getByTestId("plan-preview")).toHaveCount(0);
  });

  test("AI meal plan: drafts from the member's dishes, the app computes the numbers, nothing saved until approved; ingredients can be replaced", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    const email = uniqueEmail("ai-meals");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    await expect(page.getByLabel("Message the AI coach")).toBeVisible();

    await page.goto("/nutrition/planner");
    // "Generate a week" is the planner's primary action; the AI draft opens on demand.
    await page.getByTestId("ai-plan-disclosure").locator("summary").click();
    const panel = page.getByRole("region", { name: "AI meal plan" });
    await panel.getByLabel("Days").selectOption("3");
    await panel.getByLabel("Focus").selectOption("high_protein");
    await panel.getByLabel("Notes (optional)").fill("quick breakfasts");
    await panel.getByRole("button", { name: "Draft my plan" }).click();
    await expect(panel.getByRole("status")).toContainText("Draft ready. 1 meal was filled or adjusted by the regular planner.", { timeout: 30_000 });
    const draft = panel.getByTestId("ai-plan-draft");
    await expect(draft.getByTestId("ai-plan-day")).toHaveCount(3);
    await expect(draft.getByText("(filled by the planner)")).toHaveCount(1);
    await expect(draft.getByText(/g per kg of bodyweight/)).toBeVisible();
    await expect(draft.getByText("Assumed: Quick breakfasts means under ten minutes.")).toBeVisible();
    await expect(draft.getByText("Not saved yet")).toBeVisible();
    // Nothing is a plan yet.
    await expect(page.getByTestId("plan-day")).toHaveCount(0);

    // What went to the (mock) AI: the dish list and targets, on the fast model, as one structured request.
    const sent = requests.find((r) => r.system.some((b) => b.text.includes("You arrange meal plans")))!;
    expect(sent.model).toBe("claude-haiku-5-5");
    const userText = String(sent.messages[0]!.content);
    expect(userText).toContain("Focus: High protein.");
    // The member's notes arrive inside <member_notes>, marked as data (M0 prompt hardening).
    expect(userText).toContain("Member's notes:\n<member_notes>\nquick breakfasts\n</member_notes>");
    expect(userText).toMatch(/app:[a-z0-9-]+ \| .+ \| (breakfast|lunch|dinner|snack)/);

    await draft.getByRole("button", { name: "Approve & save plan" }).click();
    await expect(page.getByTestId("plan-day")).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByTestId("ai-plan-draft")).toHaveCount(0);

    // Replace an ingredient in the first planned meal with a food from the database.
    const meal = page.getByTestId("plan-meal").first();
    const before = await meal.getByTestId("plan-meal-name").innerText();
    await meal.getByRole("button", { name: /^Replace an ingredient in/ }).click();
    await page.getByRole("dialog").getByRole("button").first().click();
    const picker = page.getByRole("dialog");
    await picker.getByPlaceholder("e.g. chicken, rice, olive oil").fill("banana");
    await picker.getByRole("region", { name: "Food database results" }).getByRole("button").first().click();
    await picker.getByRole("button", { name: "Use this instead" }).click();
    await expect(meal.getByRole("status")).toContainText(/Replaced .+ with .+\. Saved as your recipe/, { timeout: 30_000 });
    await expect(page.getByTestId("plan-meal").first().getByTestId("plan-meal-name")).not.toHaveText(before);
    await expect(page.getByTestId("plan-meal").first()).toContainText("Your recipe");
  });
  // Meal photo is behind the strict `meal_photo` flag, off by default (migration 102). Both tests below switch it on
  // for as long as they run and put back what was there; they are in this one file so they never overlap.
  test("meal photos: hidden while the flag is off; with it on, Pro only, separate consent, an estimate to correct and confirm, then the diary", async ({ page }) => {
    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    test.setTimeout(180_000);
    const email = uniqueEmail("meal-photo");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    const flagBefore = await mealPhotoFlag();
    try {
      // Off: nothing leads to it (not the logging tiles, More tools or Search), its screen doesn't exist, and its route
      // refuses a Pro member before reading the upload.
      await setMealPhotoFlag(false);
      await page.goto("/nutrition");
      const tiles = page.getByTestId("log-actions");
      await expect(tiles.getByRole("button", { name: "Add food" })).toBeVisible();
      await expect(tiles.getByRole("button", { name: "Scan barcode" })).toBeVisible();
      await expect(page.locator('a[href^="/nutrition/photo"]')).toHaveCount(0);
      await expect(page.getByTestId("group-tools")).not.toContainText(/meal photo/i);
      expect((await page.goto("/nutrition/photo"))?.status()).toBe(404);
      // Sent as the app's own screen sends it (with its Origin): a signed-in request from anywhere else is refused
      // as cross-site (403) before the feature's switch is even looked at.
      const refused = await page.request.post("/api/ai/food-photo", {
        headers: { origin: new URL(page.url()).origin },
        multipart: { photo: { name: "meal.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]) } },
      });
      expect(refused.status()).toBe(404);
      expect(await refused.json()).toEqual({ error: "not_available", message: "Meal photo isn't available." });
      await page.goto("/search?q=meal+photo");
      await expect(page.locator('a[href^="/nutrition/photo"]')).toHaveCount(0);

      // On: as before, starting with the plan.
      await setMealPhotoFlag(true);
      await grantPlan(email, "plus");
      await page.goto("/nutrition");
      await expect(page.getByTestId("log-actions").getByTestId("meal-photo-tile")).toBeVisible();
      await page.getByRole("link", { name: "Meal photo" }).first().click();
      await expect(page.getByText("Included with Pro")).toBeVisible();

      await grantPlan(email, "pro");
      await page.reload();
      // The general AI consent first, then a separate one for photos.
      await page.getByRole("button", { name: "Allow and continue" }).click();
      const consent = page.getByTestId("food-photo-consent");
      await expect(consent).toContainText("doesn't store the photo");
      await expect(consent.getByRole("button", { name: "Agree and continue" })).toBeDisabled();
      await consent.getByRole("checkbox").check();
      await consent.getByRole("button", { name: "Agree and continue" }).click();
      await expect(page.getByLabel("Choose a meal photo")).toBeAttached();
      // This screen left the shared screen sweeps when it went behind the flag (it doesn't exist while the flag is
      // off), so its layout is checked here at the same phone widths, and that a normal server shows no demo markup.
      const viewport = page.viewportSize()!;
      for (const [width, height] of [[320, 568], [375, 667], [393, 852], [440, 956]] as const) {
        await page.setViewportSize({ width, height });
        expect(await problems(page, width), `meal photo at ${width} pt`).toEqual([]);
      }
      await page.setViewportSize(viewport);
      await expect(page.locator('[data-testid^="demo-"]')).toHaveCount(0);
      await mealPhotoReview(page);
    } finally {
      await setMealPhotoFlag(flagBefore);
    }
  });
  test("label photo: Pro reads a label with the AI, the member corrects it, the app's own rules check it", async ({ page }) => {

    test.skip(!MOCK_PORT, "set E2E_ANTHROPIC_MOCK_PORT and start the app with ANTHROPIC_BASE_URL pointing at it");
    test.setTimeout(120_000);
    const email = uniqueEmail("label-photo");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/nutrition/label");
    // Both consents first (typing works without them).
    await page.getByRole("button", { name: "Allow and continue" }).click();
    const consent = page.getByTestId("food-photo-consent");
    await expect(consent).toContainText("label photo");
    await consent.getByRole("checkbox").check();
    await consent.getByRole("button", { name: "Agree and continue" }).click();
    await expect(page.getByRole("button", { name: "Photograph the label" })).toBeVisible();

    await page.getByLabel("Choose a label photo").setInputFiles("public/icons/icon-512.png");
    await expect(page.getByTestId("label-photo-note")).toContainText("check every word against the label");
    await expect(page.getByTestId("label-photo-note")).toContainText("[?]");
    // What went to the (mock) AI: one image, on the fast model, to transcribe only.
    const sent = requests.filter((r) => r.system.some((b) => b.text.includes("You transcribe the text printed on a food label"))).at(-1)!;
    expect(sent.model).toBe("claude-haiku-5-5");
    expect((sent.messages[0]!.content as { type: string; source?: { media_type: string } }[])[0]).toMatchObject({ type: "image", source: { media_type: "image/jpeg" } });

    // The transcription is editable: fix the unreadable word, then check with the app's own rules.
    const ingredients = page.getByRole("textbox", { name: "Ingredients" });
    await expect(ingredients).toHaveValue(/sweetener: \[\?\]/);
    await expect(page.getByTestId("label-unreadable")).toBeVisible();
    await ingredients.fill("Carbonated water, sugar, acid: citric acid, colour: E129, sweetener: aspartame, flavourings.");
    await expect(page.getByTestId("label-unreadable")).toHaveCount(0);
    await expect(page.getByLabel("Values are per")).toHaveValue("100ml");
    await page.getByTestId("label-check").click();
    const result = page.getByTestId("label-result");
    await expect(result.getByTestId("alert-e129")).toContainText("Synthetic colour");
    await expect(result.getByTestId("alert-e129").getByTestId("additive-origin")).toContainText("A synthetic azo dye");
    await expect(result.getByTestId("alert-e129").getByTestId("evidence-strength")).toContainText("Limited or conflicting");
    await expect(result.getByTestId("alert-e951")).toContainText("Aspartame");
    await expect(result.getByTestId("label-allergens")).toContainText("May contain: Milk");
  });
  test("Food IQ: Pro sees how a product fits their own targets and can ask the AI about it, from known data only", async ({ page }) => {
    test.skip(!MOCK_PORT || !process.env.E2E_OFF_MOCK_PORT, "needs the mock Anthropic and Open Food Facts servers");
    const email = uniqueEmail("quality-pro");
    await signUpAndConfirm(page, email);
    await completeOnboarding(page);
    await grantPlan(email, "pro");
    await page.goto("/coach");
    await page.getByRole("button", { name: "Allow and continue" }).click();
    await expect(page.getByLabel("Message the AI coach")).toBeVisible();

    await page.goto("/nutrition/product/5000000000012");
    // Fits your goals: a 40 g serving against this member's own targets (set during onboarding).
    const fit = page.getByTestId("fits-your-goals");
    await expect(fit).toContainText("For one serving (40 g)");
    await expect(fit.getByTestId("goal-calories")).toContainText(/152 kcal · \d+% of your daily calories/);
    await expect(fit.getByTestId("goal-protein")).toContainText(/3.2 g · \d+% of your protein target/);
    await expect(fit.getByTestId("goal-sodium")).toContainText("112 mg · 5% of the 2,300 mg daily limit");

    const explain = page.getByTestId("product-explain");
    await explain.getByRole("radio", { name: "Compare with alternatives" }).click();
    await explain.getByRole("button", { name: "Ask AI about this food" }).click();
    const out = page.getByTestId("product-explanation");
    await expect(out).toContainText("based only on the data shown", { timeout: 30_000 });
    await expect(out).toContainText("fits as a small pre-workout carb snack");
    await expect(out).toContainText("Added sugars aren't listed separately");

    const sent = requests.filter((r) => r.system.some((b) => b.text.includes("You explain a packaged food"))).at(-1)!;
    expect(sent.model).toBe("claude-haiku-5-5");
    expect(sent.system.map((b) => b.text).join("\n")).toContain("repeat only what the \"Ingredient evidence\" lines say");
    const text = String(sent.messages[0]!.content);
    expect(text).toContain("Product: Honey Crunch (Morning Co)");
    expect(text).toContain("Nutri-Score: D");
    expect(text).toContain("added sugars (g): not available");
    expect(text).toContain("Daily targets:");
    // Only the app's reviewed evidence, real alternatives from the same category, and the chosen focus.
    expect(text).toContain("- E951 Aspartame: Established concern under specified conditions; Evidence mixed or limited.");
    expect(text).toContain("Alternatives in the same category (real products from Open Food Facts):\n- Oat Hoops (Morning Co)");
    expect(text).toContain("\n- Rice Flakes (Morning Co)");
    expect(text).toContain("Focus: how this product compares with the listed alternatives");
  });
});
