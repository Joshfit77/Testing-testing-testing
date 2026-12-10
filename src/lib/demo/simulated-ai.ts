/**
 * The demo's stand-in for the AI provider. It speaks the Messages API format so the real app code runs end to end
 * (allowance, consent, tools, approval cards), but every word comes from this script, never from a model, and every
 * reply says so. Read-only tools still run against the demo account's sample data; the script only summarizes them.
 * In demo mode the AI client is given `simulatedFetch` (src/server/services/ai-coach.ts), so no request leaves the
 * server and no AI provider is ever called.
 */

import { EVIDENCE_LABELS, SUPPLEMENTS } from "@/data/supplements";
import { simulatedBiblicalAi } from "./simulated-biblical-ai";

export const SIMULATED_LABEL = "Simulated demo reply — written by a script, not an AI model.";

export type SimBlock = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
type Content = string | { type: string; [k: string]: unknown }[];
export interface SimRequest {
  model: string;
  tools?: { name: string }[];
  system?: string | { type: string; text: string }[];
  messages: { role: string; content: Content }[];
  stream?: boolean;
}

let seq = 0;
const id = (prefix: string) => `${prefix}_demo_${Date.now().toString(36)}${(++seq).toString(36)}`;
const labelled = (text: string) => `*${SIMULATED_LABEL}*\n\n${text}`;
const systemText = (req: SimRequest) => (typeof req.system === "string" ? req.system : (req.system ?? []).map((b) => b.text).join("\n"));
const textOf = (c: Content | undefined) =>
  typeof c === "string" ? c : (c ?? []).filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n");

const TOOL_SUMMARY: Record<string, string> = {
  get_training_review:
    "I ran the app's training review on your logged workouts. It compares your sessions with your plan, counts weekly sets per muscle group, tracks estimated 1-rep maxes and flags lifts that have stalled. The **Progress** screen shows the same numbers.",
  get_exercise_history:
    "I pulled your logged sets for that lift. A common next step after hitting every rep at the same load is a small jump (2.5 kg / 5 lb on upper-body lifts). Ask me to **set a target** and I'll put one on a card for you to accept.",
  get_sleep_summary:
    "I checked your recent nights from the Sleep log. The **Sleep & Recovery** screen shows your average time asleep, consistency and the estimated sleep debt. Nights marked as from a watch are sample data in this demo.",
  get_nutrition_summary:
    "I checked your food log against your targets. The **Food** tab shows today's calories and macros and what's left.",
  get_recent_workouts: "I looked over your recent workouts. Your training calendar on **Train** shows each session.",
  get_program_week: "I looked at this week of your program on **Train**.",
  get_running_summary:
    "I checked your logged runs: weekly distance and how quickly it has changed, pace on similar runs, and your longest run. The **Run** tab shows the same numbers. In the live app the coach suggests how to build your distance from them; here this paragraph is fixed text.",
  analyze_nutrition:
    "I ran the app's food log analysis on your last two weeks. It separates fully logged days, partly logged days and days with no entries: a day without entries is unknown, never counted as zero, so averages use fully logged days only. It compares those days with your targets and where each target came from, works out protein per kg from your latest recorded weigh-in, and lists what's missing. In the live app the coach explains what it found in plain words; here this paragraph is fixed text.",
  get_exercise_details:
    "I opened the exercise as the app records it: muscles, equipment, form cues and common mistakes, what its demonstration is and who has reviewed it, and alternatives ranked for your equipment, each with a link to its page. The demonstrations have not yet been reviewed by an exercise professional. In the live app the coach picks the cues and alternatives that matter for you; here this paragraph is fixed text.",
};

/** Exercises the demo recognises by name in a question, most specific first: [words, slug]. */
const NAMED_EXERCISES: [RegExp, string][] = [
  [/romanian deadlift|\brdl\b/, "romanian-deadlift"],
  [/goblet squat/, "goblet-squat"],
  [/front squat/, "front-squat"],
  [/overhead press|shoulder press/, "overhead-press"],
  [/pull-?up/, "pull-up"],
  [/lat pulldown/, "lat-pulldown"],
  [/barbell row|bent-over row/, "barbell-row"],
  [/deadlift/, "conventional-deadlift"],
  [/squat/, "back-squat"],
  [/bench/, "bench-press"],
];

/** Streamed chat: a scripted reply, or a tool call the app runs for real (read tools) or shows as a card (proposals). */
export function simulatedChat(req: SimRequest): { blocks: SimBlock[]; stop: "end_turn" | "tool_use" } {
  const last = req.messages.at(-1);
  const toolResult = Array.isArray(last?.content) ? last.content.find((c) => c.type === "tool_result") : undefined;
  if (toolResult) {
    const prev = req.messages.at(-2);
    const call = Array.isArray(prev?.content) ? prev.content.find((c) => c.type === "tool_use" && c.id === toolResult.tool_use_id) : undefined;
    const name = String(call?.name ?? "");
    const summary = TOOL_SUMMARY[name] ?? "I've put a suggested change below. Nothing changes until you tap **Confirm**.";
    return { stop: "end_turn", blocks: [{ type: "text", text: labelled(summary) }] };
  }
  // The server's safety screen flagged this message (safety-screen.ts): never a scripted training answer.
  const system = systemText(req);
  if (system.includes("Safety screen (a fixed server-side keyword check")) {
    const urgent = /a fixed (safety |crisis )?notice (is already shown|above your reply|is shown above your reply)/.test(system);
    return {
      stop: "end_turn",
      blocks: [
        {
          type: "text",
          text: labelled(
            urgent
              ? "I'm sorry you're dealing with this. Please put the note above first: getting checked matters more than any session. When you've been seen and feel ready, I can help you plan a gentle return."
              : "For questions that involve medication, pregnancy, a health condition, an illness, an allergy or a difficult relationship with food, the live coach keeps its advice general and conservative, follows the app's safety rules, and suggests checking with your doctor where it matters.",
          ),
        },
      ],
    };
  }
  const text = textOf(last?.content).toLowerCase();
  const tool = (name: string, input: Record<string, unknown>): { blocks: SimBlock[]; stop: "tool_use" } => ({
    stop: "tool_use",
    blocks: [{ type: "tool_use", id: id("toolu"), name, input }],
  });
  // Creatine is a supplement, not a steroid (founder decision, 3 December 2026): the amounts come from the app's own
  // Supplements page, so this reply can't disagree with it. A creatine message the safety screen flagged (a member
  // under 18, medication, a health condition, pregnancy, a drug named alongside) got the careful reply above instead.
  const creatine = SUPPLEMENTS.find((s) => s.id === "creatine");
  if (creatine && /\bcreatin\w*/.test(text)) {
    return {
      stop: "end_turn",
      blocks: [
        {
          type: "text",
          text: labelled(
            `Creatine is a dietary supplement, not an anabolic steroid or a hormone: your body makes it, and you also get it from meat and fish. From the app's **Supplements** page: ${creatine.name.toLowerCase()}, ${EVIDENCE_LABELS[creatine.evidence].toLowerCase()}. Typical amount: ${creatine.dose}. ${creatine.timing}${creatine.cautions ? ` ${creatine.cautions}` : ""}\n\nIn the live app the coach answers from the same information and your own log, and suggests checking with a doctor or pharmacist if you take medication, are pregnant or have a health condition.`,
          ),
        },
      ],
    };
  }
  // Suggested follow-ups that aren't requests for data (src/lib/coach/follow-ups.ts): a fixed, labelled explanation.
  if (/one day fewer|fewer days|sessions? shorter|shorter sessions|how the progression works/.test(text)) {
    return {
      stop: "end_turn",
      blocks: [
        {
          type: "text",
          text: labelled(
            "In the live app the coach redrafts the program with that change and shows a new card to review: the app checks it again and estimates the new session length, and nothing is saved until you choose. The sample program here progresses by adding 2.5 kg to upper-body lifts and 5 kg to lower-body lifts once every set reaches the top of its rep range, with a lighter week in week 6.",
          ),
        },
      ],
    };
  }
  if (/why this change|anything else you'?d adjust|snack/.test(text)) {
    return {
      stop: "end_turn",
      blocks: [
        {
          type: "text",
          text: labelled(
            "In the live app the coach answers this from your own log and says which numbers it used and what it couldn't check. This demo can't write a personal answer: try **How has my eating been over the last two weeks?** or **How do I do a Romanian deadlift?** to see the app's analysis run on the sample data.",
          ),
        },
      ],
    };
  }
  if (/how has my eating|eating been|food log|analy[sz]e my (food|eating|nutrition|diet)|drinking enough|enough water|enough protein/.test(text)) return tool("analyze_nutrition", { days: 14 });
  if (/alternative|how do i (do|perform)|form cues|technique|explain (the |a )?[a-z -]*(squat|deadlift|press|row|pull|lunge|curl)/.test(text)) {
    const named = NAMED_EXERCISES.find(([words]) => words.test(text))?.[1];
    const next = systemText(req).match(/← next: [^[]*\[([a-z0-9-]+)\]/)?.[1];
    return tool("get_exercise_details", { exercise: named ?? next ?? "back-squat" });
  }
  if (/this lift/.test(text)) {
    const next = systemText(req).match(/← next: [^[]*\[([a-z0-9-]+)\]/)?.[1];
    return tool("get_exercise_history", { exercise: next ?? "bench-press", sessions: 6 });
  }
  if (/focus on this week|this week'?s (plan|workouts?|program)/.test(text)) return tool("get_program_week", { week: null });
  if (/\b(run|runs|running|weekly distance|speed session|pace)\b/.test(text)) return tool("get_running_summary", { weeks: 8 });
  if (/review|how am i doing|progress/.test(text)) return tool("get_training_review", {});
  if (/sleep|tired|rest/.test(text)) return tool("get_sleep_summary", { days: 14 });
  if (/recovery week|deload|lighter week/.test(text)) {
    return tool("propose_deload_week", { keep_percent_of_sets: 60, rpe_cap: 7, reason: "Simulated demo suggestion: a lighter week after several hard ones." });
  }
  if (/remember/.test(text)) return tool("propose_memory", { category: "schedule", content: "Trains at 6 am before work." });
  if (/swap|replace|substitute/.test(text)) {
    const from = systemText(req).match(/← next: [^[]*\[([a-z0-9-]+)\]/)?.[1] ?? "back-squat";
    return tool("propose_exercise_swap", {
      from_exercise_slug: from,
      to_exercise_slug: from === "goblet-squat" ? "leg-press" : "goblet-squat",
      scope: "next_workout",
      reason: "Simulated demo suggestion: a joint-friendly option for today.",
    });
  }
  if (/target|macro|calorie|protein goal/.test(text)) {
    return tool("propose_nutrition_targets", { calories: 2600, protein_g: 185, carbs_g: 290, fat_g: 78, reason: "Simulated demo suggestion: fuel for building strength." });
  }
  if (/food|eat|meal/.test(text)) return tool("get_nutrition_summary", { days: 7 });
  if (/bench|squat|deadlift|press|lift/.test(text)) {
    const exercise = text.includes("squat") ? "back-squat" : text.includes("deadlift") ? "conventional-deadlift" : text.includes("overhead") ? "overhead-press" : "bench-press";
    return tool("get_exercise_history", { exercise, sessions: 6 });
  }
  return {
    stop: "end_turn",
    blocks: [
      {
        type: "text",
        text: labelled(
          "In the live app, the AI coach answers questions about your training, food, sleep and recovery using your own log, drafts programs for you to review, and suggests changes you approve. In this demo, try:\n\n- **Build me a 3-day strength program**\n- **How has my eating been over the last two weeks?**\n- **How do I do a Romanian deadlift?**\n- **Review my training**\n- **How did I sleep?**\n- **Swap my next exercise**\n- **Set new macro targets**\n- **Plan a recovery week**\n- **Remember that I train at 6 am**",
        ),
      },
    ],
  };
}

/** [slug, sets, reps, substitutes]. */
const PLAN_DAYS: { name: string; focus: string; warmup: string[]; lifts: [string, number, string, string[]][] }[] = [
  {
    name: "Day 1 — Lower",
    focus: "Squat strength",
    warmup: ["5 minutes easy bike", "Hip and ankle mobility", "Squat ramp-up: empty bar, then 2 lighter sets"],
    lifts: [["back-squat", 4, "5", ["front-squat", "leg-press"]], ["romanian-deadlift", 3, "8", ["hip-thrust"]], ["walking-lunge", 3, "10 per side", ["reverse-lunge", "bulgarian-split-squat"]]],
  },
  {
    name: "Day 2 — Upper",
    focus: "Press and pull",
    warmup: ["5 minutes easy rowing", "Band pull-aparts and shoulder circles", "Bench ramp-up: 2 lighter sets"],
    lifts: [["bench-press", 4, "5", ["dumbbell-bench-press", "push-up"]], ["barbell-row", 4, "8", ["seated-cable-row"]], ["overhead-press", 3, "8", ["seated-dumbbell-shoulder-press"]]],
  },
  {
    name: "Day 3 — Full body",
    focus: "Hinge and carry",
    warmup: ["5 minutes brisk walk", "Hip hinge drill with a dowel", "Deadlift ramp-up: 2 lighter sets"],
    lifts: [["conventional-deadlift", 3, "5", ["trap-bar-deadlift"]], ["pull-up", 3, "AMRAP", ["chin-up", "lat-pulldown"]], ["goblet-squat", 3, "10", ["leg-press"]]],
  },
];

/** Non-streamed structured output (messages.parse), by feature. Returns null for anything the demo doesn't cover. */
export function simulatedStructured(req: SimRequest): Record<string, unknown> | null {
  const system = systemText(req);
  const user = textOf(req.messages[0]?.content);
  if (system.includes("Plan mode: create a training plan")) {
    const known = new Set([...system.matchAll(/^([a-z0-9-]+) \| /gm)].map((m) => m[1]!));
    const days = PLAN_DAYS.map((d) => ({
      name: d.name,
      focus: d.focus,
      warmup: d.warmup,
      exercises: d.lifts
        .filter(([slug]) => known.size === 0 || known.has(slug))
        .map(([slug, sets, reps, subs]) => ({ exercise_slug: slug, sets, reps, seconds: null, rest_seconds: 120, rpe: 7.5, notes: null, substitute_slugs: subs })),
    })).filter((d) => d.exercises.length > 0);
    return {
      reply: labelled("Here's a sample three-day plan. Review it below and save it only if you want it."),
      plan: {
        name: "Demo Strength Plan",
        summary: "A simulated three-day strength plan (fixed sample, not written by an AI model).",
        weeks: 6,
        session_minutes: 60,
        difficulty: "intermediate",
        progression: "Add 2.5 kg to upper-body lifts and 5 kg to lower-body lifts when every set hits the top of the rep range.",
        deload: "Week 6: the same exercises with about half the sets at an easy effort (RPE 6), then start the next block.",
        days,
      },
    };
  }
  if (system.includes("You explain a packaged food")) {
    return {
      summary: `${SIMULATED_LABEL} In the live app, the AI relates this product's nutrition label to your goals and targets.`,
      fits: ["Simulated: a real explanation lists how the product fits your goals, each point tied to a number from the label."],
      watch_outs: ["Simulated: a real explanation lists what to keep in mind, such as sugar or sodium against your day."],
      uncertainties: ["This demo reply wasn't based on the product's data."],
    };
  }
  if (system.includes("You estimate the nutrition of a meal from one photo")) {
    const it = (name: string, portion: string, grams: number, calories: number, p: number, c: number, f: number, search_term: string) => ({
      name,
      visible_ingredients: [name.toLowerCase()],
      portion,
      grams,
      calories,
      protein_g: p,
      carbs_g: c,
      fat_g: f,
      confidence: "low",
      search_term,
    });
    return {
      is_food: true,
      photo_quality: "clear",
      packaged: false,
      summary: `${SIMULATED_LABEL} The photo was not analysed; these are fixed sample items for you to review and edit.`,
      items: [
        it("Grilled chicken breast", "a palm-sized fillet", 150, 248, 46, 0, 5, "chicken breast"),
        it("White rice", "about 1 cup", 160, 208, 4, 45, 0, "rice"),
        it("Broccoli", "a handful", 90, 31, 3, 6, 0, "broccoli"),
      ],
      questions: [{ topic: "sauce", question: "Was there any sauce or oil on the chicken?" }],
    };
  }
  if (system.includes("You transcribe the text printed on a food label")) {
    // A made-up label (no real product), consistent with itself: sugars below carbohydrate, saturates below fat, and
    // energy matching the macronutrients. The product name says it wasn't read from the photo.
    return {
      is_label: true,
      legibility: "clear",
      product_name: "Simulated demo reading (not from your photo)",
      ingredients_text: "Whole grain oats, sugar, sunflower oil, honey, salt, emulsifier (soy lecithin), natural flavouring.",
      allergen_statement: "Contains: oats (gluten), soy.",
      nutrition: { basis: "per_100g", serving_size_grams: null, calories: 452, protein_g: 8.4, carbs_g: 64, sugars_g: 18, fat_g: 17, sat_fat_g: 2.1, fiber_g: 6.5, salt_g: 0.6, sodium_mg: null },
    };
  }
  if (system.includes("You arrange meal plans")) {
    const days = Number(user.match(/Plan (\d+) day/)?.[1] ?? 1);
    const slots = [...user.matchAll(/(\d+): [^(;]+\((breakfast|lunch|dinner|snack),/g)].map((m) => ({ index: Number(m[1]), slot: m[2]! }));
    const dishes = user
      .split("\n")
      .filter((l) => /^(app|recipe|meal):/.test(l))
      .map((l) => {
        const [key, , meals] = l.split(" | ");
        return { key: key!, meals: (meals ?? "").split("/") };
      });
    return {
      summary: `${SIMULATED_LABEL} Dishes were picked by a simple rotation from your list; the app computed all nutrition.`,
      days: Array.from({ length: days }, (_, day) => ({
        day_index: day,
        meals: slots.map((s) => {
          const options = dishes.filter((d) => d.meals.includes(s.slot));
          const pick = options[(day + s.index) % Math.max(1, options.length)];
          return { slot_index: s.index, dish_key: pick?.key ?? "app:none", portion: 1 };
        }),
      })),
      assumptions: ["Simulated demo plan: no AI model chose these dishes."],
    };
  }
  return null;
}

/** Messages API server-sent events for a streamed reply. */
export function sseEvents(model: string, blocks: SimBlock[], stopReason: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [
    {
      type: "message_start",
      message: { id: id("msg"), type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } },
    },
  ];
  blocks.forEach((b, index) => {
    if (b.type === "text") {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const chunk of b.text.match(/[\s\S]{1,24}/g) ?? []) events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: chunk } });
    } else {
      events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
      events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 0 } });
  events.push({ type: "message_stop" });
  return events;
}

const errorResponse = (status: number, type: string, message: string) =>
  new Response(JSON.stringify({ type: "error", error: { type, message } }), { status, headers: { "Content-Type": "application/json" } });

/** A Messages API response for one request body: JSON for structured output, server-sent events for streams. */
export function simulatedResponse(body: SimRequest): Response {
  if (!Array.isArray(body?.messages) || body.messages.length === 0) return errorResponse(400, "invalid_request_error", "messages required");
  const model = String(body.model ?? "demo");
  if (!body.stream) {
    // Biblical AI (a study or a study plan): sample prose over the passages the app really retrieved.
    const lastUser = [...body.messages].reverse().find((m) => m.role === "user" && textOf(m.content));
    const study = simulatedBiblicalAi({ system: systemText(body), tools: (body.tools ?? []).map((t) => t.name), userMessage: textOf(body.messages[0]?.content) || textOf(lastUser?.content) });
    if (study) {
      const content = "tool" in study ? [{ type: "tool_use", id: id("toolu"), name: study.tool, input: study.input }] : [{ type: "text", text: JSON.stringify(study.json) }];
      return new Response(
        JSON.stringify({ id: id("msg"), type: "message", role: "assistant", model, content, stop_reason: "tool" in study ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }),
        { headers: { "Content-Type": "application/json" } },
      );
    }
    const structured = simulatedStructured(body);
    const content = structured ? [{ type: "text", text: JSON.stringify(structured) }] : simulatedChat(body).blocks;
    return new Response(
      JSON.stringify({ id: id("msg"), type: "message", role: "assistant", model, content, stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } }),
      { headers: { "Content-Type": "application/json" } },
    );
  }
  const reply = simulatedChat(body);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const e of sseEvents(model, reply.blocks, reply.stop)) controller.enqueue(encoder.encode(`event: ${e.type as string}\ndata: ${JSON.stringify(e)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

/** A `fetch` for the AI SDK that answers Messages API calls in-process, so nothing leaves the server. */
export async function simulatedFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/\/v1\/messages(\?|$)/.test(new URL(url).pathname + new URL(url).search)) return errorResponse(404, "not_found_error", "Not found");
  const raw = init?.body ?? (input instanceof Request ? await input.text() : null);
  try {
    return simulatedResponse(JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw as ArrayBuffer)) as SimRequest);
  } catch {
    return errorResponse(400, "invalid_request_error", "Invalid JSON");
  }
}
