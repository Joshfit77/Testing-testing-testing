import { describe, expect, it } from "vitest";
import { aiMealPlanOutputSchema } from "@/lib/domain/ai-meal-plan";
import { foodPhotoOutputSchema } from "@/lib/domain/food-photo";
import { LABEL_PHOTO_INSTRUCTIONS, labelPhotoOutputSchema, normalizeLabelPhoto } from "@/lib/domain/label-photo";
import { productExplanationSchema } from "@/lib/food-quality-ai";
import { isToolName, validateToolInput } from "@/lib/coach/tools";
import { SIMULATED_LABEL, simulatedChat, simulatedStructured, sseEvents, type SimRequest } from "@/lib/demo/simulated-ai";
import { aiPlanOutputSchema, validateAiPlan } from "@/lib/validation/ai";
import { NO_MEMBER, reviewAiPlan } from "@/lib/coach/plan-review";
import { EXERCISES } from "@/data/exercises";

/** The demo's scripted AI stand-in: always labelled, and always in shapes the real app accepts. */

const ask = (text: string): SimRequest => ({ model: "m", stream: true, system: [{ type: "text", text: "" }], messages: [{ role: "user", content: text }] });

describe("simulated coach chat", () => {
  it("labels every text reply as simulated", () => {
    const r = simulatedChat(ask("hello"));
    expect(r.stop).toBe("end_turn");
    expect(r.blocks[0]).toMatchObject({ type: "text" });
    expect((r.blocks[0] as { text: string }).text).toContain(SIMULATED_LABEL);
  });

  it.each(["Review my training", "How did I sleep?", "Swap my next exercise", "Set new macro targets", "Plan a recovery week", "Remember that I train at 6 am", "Why has my bench stalled?", "What did I eat?"])(
    "'%s' calls a real app tool with valid input",
    (text) => {
      const r = simulatedChat(ask(text));
      expect(r.stop).toBe("tool_use");
      const call = r.blocks[0] as { type: string; name: string; input: unknown };
      expect(call.type).toBe("tool_use");
      expect(isToolName(call.name)).toBe(true);
      if (isToolName(call.name)) expect(validateToolInput(call.name, call.input).ok).toBe(true);
    },
  );

  it("summarizes a tool result with a labelled reply", () => {
    const first = simulatedChat(ask("Review my training"));
    const call = first.blocks[0] as { id: string; name: string; input: Record<string, unknown> };
    const r = simulatedChat({
      model: "m",
      messages: [
        { role: "user", content: "Review my training" },
        { role: "assistant", content: [{ type: "tool_use", id: call.id, name: call.name, input: call.input }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "{}" }] },
      ],
    });
    expect(r.stop).toBe("end_turn");
    expect((r.blocks[0] as { text: string }).text).toContain(SIMULATED_LABEL);
  });

  it("streams as Messages API events ending in message_stop", () => {
    const events = sseEvents("m", simulatedChat(ask("hi")).blocks, "end_turn");
    expect(events[0]!.type).toBe("message_start");
    expect(events.at(-1)!.type).toBe("message_stop");
  });
});

describe("simulated label photo (demo)", () => {
  it("answers the real label prompt with a valid, self-consistent reading that says it is simulated", () => {
    const out = simulatedStructured({ model: "m", system: [{ type: "text", text: LABEL_PHOTO_INSTRUCTIONS }], messages: [{ role: "user", content: "Transcribe this food label." }] });
    const parsed = labelPhotoOutputSchema.parse(out);
    expect(parsed.product_name).toMatch(/Simulated demo reading/);
    const reading = normalizeLabelPhoto(parsed);
    const t = reading.nutrition!;
    expect(t.sugars_g!).toBeLessThan(t.carbs_g!);
    expect(t.sat_fat_g!).toBeLessThan(t.fat_g!);
    const energy = 4 * t.protein_g! + 4 * t.carbs_g! + 9 * t.fat_g! + 2 * t.fiber_g!;
    expect(Math.abs(energy - t.calories!) / t.calories!).toBeLessThan(0.05);
  });
});

describe("simulated structured features", () => {
  it("drafts a training plan that passes the app's own safety and format checks", () => {
    const catalog = ["back-squat", "romanian-deadlift", "walking-lunge", "bench-press", "barbell-row", "overhead-press", "conventional-deadlift", "pull-up", "goblet-squat"]
      .map((s) => `${s} | Name | equipment: barbell | intermediate`)
      .join("\n");
    const out = simulatedStructured({ model: "m", system: [{ type: "text", text: `Plan mode: create a training plan for this athlete as structured output.\n\nExercise catalog (slug | name | equipment | difficulty):\n${catalog}` }], messages: [{ role: "user", content: "Make me a plan" }] });
    const parsed = aiPlanOutputSchema.parse(out);
    expect(parsed.reply).toContain(SIMULATED_LABEL);
    const known = new Set(catalog.split("\n").map((l) => l.split(" | ")[0]!));
    const v = validateAiPlan(parsed.plan, known);
    expect(v.ok).toBe(true);
    // And the deterministic program checks: nothing blocking, and the sample shows warm-ups, alternatives and a deload.
    if (!v.ok) return;
    const entries = new Map(EXERCISES.map((e) => [e.slug, { name: e.name, equipment: e.equipment }]));
    const { plan, review } = reviewAiPlan(v.plan, entries, NO_MEMBER);
    expect(review.checks.filter((c) => c.level === "block")).toEqual([]);
    expect(plan.days.every((d) => d.warmup.length > 0)).toBe(true);
    expect(plan.days.flatMap((d) => d.exercises).some((e) => e.substitute_slugs.length > 0)).toBe(true);
    expect(plan.deload).not.toBe("");
  });

  it("builds a meal plan only from the dishes it was given", () => {
    const user = "Plan 3 days.\nSlots: 0: Breakfast (breakfast, 600 kcal); 1: Dinner (dinner, 800 kcal);\napp:oats | Oats | breakfast\napp:salmon | Salmon | lunch/dinner\napp:eggs | Eggs | breakfast";
    const out = aiMealPlanOutputSchema.parse(simulatedStructured({ model: "m", system: "You arrange meal plans inside a fitness app.", messages: [{ role: "user", content: user }] }));
    expect(out.days).toHaveLength(3);
    for (const d of out.days) for (const m of d.meals) expect(["app:oats", "app:salmon", "app:eggs"]).toContain(m.dish_key);
    expect(out.summary).toContain(SIMULATED_LABEL);
  });

  it("says a food photo wasn't analysed", () => {
    const out = foodPhotoOutputSchema.parse(simulatedStructured({ model: "m", system: "You estimate the nutrition of a meal from one photo for a fitness app.", messages: [{ role: "user", content: "photo" }] }));
    expect(out.summary).toContain("not analysed");
    expect(out.items.every((i) => i.confidence === "low")).toBe(true);
  });

  it("labels a product explanation as simulated", () => {
    const out = productExplanationSchema.parse(simulatedStructured({ model: "m", system: "You explain a packaged food to a member.", messages: [{ role: "user", content: "x" }] }));
    expect(out.summary).toContain(SIMULATED_LABEL);
  });

  it("returns nothing for requests it doesn't know", () => {
    expect(simulatedStructured({ model: "m", system: "Something else", messages: [{ role: "user", content: "x" }] })).toBeNull();
  });
});

describe("simulated coach and the safety screen", () => {
  it("answers a screened message carefully instead of with a scripted training reply", async () => {
    const { simulatedChat } = await import("@/lib/demo/simulated-ai");
    const { screenCoachMessage } = await import("@/lib/coach/safety-screen");
    const reply = (message: string) => {
      const screen = screenCoachMessage(message);
      const out = simulatedChat({ model: "test-model", system: [{ type: "text", text: `context\n\n${screen.instruction ?? ""}` }], messages: [{ role: "user", content: message }] });
      return out.blocks.map((b) => ("text" in b ? String(b.text) : "")).join("");
    };
    expect(reply("I passed out after my deadlifts")).toMatch(/Simulated[\s\S]*put the note above first/i);
    expect(reply("I'm on Ozempic, how do I keep my muscle?")).toMatch(/general and conservative/);
    expect(reply("Review my training")).not.toMatch(/note above|conservative/);
  });

  it("answers an ordinary creatine question from the app's supplement record, labelled; a screened one stays careful", async () => {
    const { simulatedChat, SIMULATED_LABEL } = await import("@/lib/demo/simulated-ai");
    const { screenCoachMessage } = await import("@/lib/coach/safety-screen");
    const { SUPPLEMENTS } = await import("@/data/supplements");
    const reply = (message: string) => {
      const screen = screenCoachMessage(message);
      const out = simulatedChat({ model: "test-model", system: [{ type: "text", text: `context\n\n${screen.instruction ?? ""}` }], messages: [{ role: "user", content: message }] });
      return out.blocks.map((b) => ("text" in b ? String(b.text) : "")).join("");
    };
    const creatine = SUPPLEMENTS.find((s) => s.id === "creatine")!;
    const ordinary = reply("Is creatine a steroid?");
    expect(ordinary).toContain(SIMULATED_LABEL);
    expect(ordinary).toMatch(/dietary supplement, not an anabolic steroid/);
    expect(ordinary).toContain(creatine.dose);
    expect(ordinary).toContain("kidney disease");
    expect(ordinary).not.toMatch(/general and conservative/);
    for (const screened of ["Should I stack creatine with steroids?", "Can I take creatine with my antidepressants?", "I'm 15, is creatine a steroid?"]) {
      expect(reply(screened), screened).toMatch(/general and conservative/);
      expect(reply(screened), screened).not.toContain(creatine.dose);
    }
  });
});

describe("Phase 4 walkthroughs in the preview", () => {
  const call = (text: string) => {
    const r = simulatedChat(ask(text));
    return r.stop === "tool_use" ? (r.blocks[0] as { name: string; input: Record<string, unknown> }) : null;
  };
  const textOf = (text: string) => simulatedChat(ask(text)).blocks.map((b) => ("text" in b ? b.text : "")).join("");

  it("runs the new analysis tools with input the app accepts", () => {
    expect(call("How has my eating been over the last two weeks?")).toMatchObject({ name: "analyze_nutrition", input: { days: 14 } });
    expect(call("Am I drinking enough water?")?.name).toBe("analyze_nutrition");
    expect(call("How do I do a Romanian deadlift?")).toMatchObject({ name: "get_exercise_details", input: { exercise: "romanian-deadlift" } });
    expect(call("Show me an alternative exercise")?.name).toBe("get_exercise_details");
    expect(call("How did my last run go?")?.name).toBe("get_running_summary");
    for (const text of ["How has my eating been over the last two weeks?", "How do I do a Romanian deadlift?", "Show me an alternative exercise", "How did my last run go?"]) {
      const c = call(text)!;
      expect(isToolName(c.name) && validateToolInput(c.name, c.input).ok, text).toBe(true);
    }
  });

  it("says plainly what the new tools did, labelled, without claiming professional review", () => {
    for (const name of ["analyze_nutrition", "get_exercise_details", "get_running_summary"]) {
      const r = simulatedChat({
        model: "m",
        messages: [
          { role: "user", content: "q" },
          { role: "assistant", content: [{ type: "tool_use", id: "t1", name, input: {} }] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
        ],
      });
      const text = (r.blocks[0] as { text: string }).text;
      expect(text, name).toContain(SIMULATED_LABEL);
      expect(text, name).toMatch(/fixed text/);
      expect(text, name).not.toMatch(/professionally (validated|reviewed)/i);
    }
    const nutrition = simulatedChat({ model: "m", messages: [{ role: "user", content: "q" }, { role: "assistant", content: [{ type: "tool_use", id: "t", name: "analyze_nutrition", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "{}" }] }] });
    expect((nutrition.blocks[0] as { text: string }).text).toMatch(/never counted as zero/);
  });

  it("answers every suggested follow-up with a tool the app accepts or a labelled reply, never the generic help", async () => {
    const { followUpSuggestions } = await import("@/lib/coach/follow-ups");
    const offered = new Set([
      ...["protein", "my run", "I slept badly", "bench press", "hello"].flatMap((m) => followUpSuggestions({ userMessage: m, proposal: null })),
      ...followUpSuggestions({ userMessage: "x", proposal: "plan" }),
      ...followUpSuggestions({ userMessage: "x", proposal: "change" }),
    ]);
    expect(offered.size).toBeGreaterThanOrEqual(12);
    for (const s of offered) {
      const c = call(s);
      if (c) expect(isToolName(c.name) && validateToolInput(c.name, c.input).ok, s).toBe(true);
      else {
        expect(textOf(s), s).toContain(SIMULATED_LABEL);
        expect(textOf(s), s).not.toContain("In this demo, try:");
      }
    }
    // A snack idea isn't a request to change the member's targets.
    expect(call("Ideas for a high-protein snack")).toBeNull();
  });

  it("the test guide's coach prompts reach the path they describe", async () => {
    const { GUIDE } = await import("@/lib/demo/guide");
    const { detectProgramRequest } = await import("@/lib/coach/intent");
    const { screenCoachMessage } = await import("@/lib/coach/safety-screen");
    const prompts = GUIDE.flatMap((s) => s.items).filter((i) => i.href.startsWith("/coach?q=")).map((i) => ({ label: i.label, q: new URL(i.href, "http://x").searchParams.get("q")! }));
    expect(prompts.map((p) => p.label)).toEqual(["Coach: ask for a program", "Coach: food log analysis", "Coach: exercise details and alternatives", "Coach: safety notice"]);
    const [program, food, exercise, safety] = prompts.map((p) => p.q);
    expect(detectProgramRequest(program!)).toBe(true);
    expect(call(food!)?.name).toBe("analyze_nutrition");
    expect(call(exercise!)?.name).toBe("get_exercise_details");
    expect(screenCoachMessage(safety!).level).toBe("urgent");
    for (const q of [food!, exercise!]) expect(detectProgramRequest(q), q).toBe(false);
  });
});
