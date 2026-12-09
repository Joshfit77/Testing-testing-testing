import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { DEVOTIONALS } from "@/data/devotionals";
import { EVIDENCE_LABELS, SUPPLEMENTS } from "@/data/supplements";
import {
  COACH_STATIC_PROMPT,
  COMPACT_COACHING_RULES,
  CHRISTIAN_IDENTITY_INSTRUCTIONS,
  COACH_VERSES,
  SAFETY_RULES,
  SUPPLEMENT_KNOWLEDGE,
} from "@/lib/coach/knowledge";
import { assistantTurn, buildSystemBlocks, fallbackParams, fitStoredReply, PLAN_INSTRUCTIONS, PLAN_REQUEST_OPTIONS, REPLY_MAX_CHARS, sanitizeAssistantContent } from "@/lib/coach/prompt";

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

describe("knowledge base", () => {
  it("covers the required coaching topics", () => {
    for (const topic of [
      "Progressive overload",
      "RPE and RIR",
      "Autoregulation",
      "Weekly volume",
      "Deloads",
      "Back squat",
      "Bench press",
      "Deadlift",
      "Exercise substitutions",
      "Daily undulating",
      "Block:",
      "Conjugate",
      "Attempt selection",
      "Strongman",
      "Energy systems",
      "Zone 2",
      "Sleep",
      "1.6–2.2 g per kg",
      "Hydration and electrolytes",
      "Refeeds".toLowerCase(),
    ]) {
      expect(COACH_STATIC_PROMPT.toLowerCase()).toContain(topic.toLowerCase());
    }
  });

  it("has clear safety rules", () => {
    for (const rule of ["Never diagnose", "Red flags", "No performance-enhancing drugs", "No extreme dieting", "Eating-disorder sensitivity", "Under 18", "988"]) {
      expect(SAFETY_RULES).toContain(rule);
    }
    expect(SAFETY_RULES).toMatch(/1,500 kcal for men, 1,200 kcal for women/);
  });

  it("keeps supplement evidence levels aligned with the app's supplement list", () => {
    for (const s of SUPPLEMENTS) {
      expect(SUPPLEMENT_KNOWLEDGE).toContain(`- ${s.name} [${EVIDENCE_LABELS[s.evidence].toLowerCase()}]`);
    }
  });

  it("says creatine is a supplement, not a steroid, and keeps the no-drug rule", () => {
    // Founder decision, 3 December 2026.
    expect(SUPPLEMENT_KNOWLEDGE).toMatch(/Creatine is a dietary supplement, not an anabolic steroid, not a hormone/);
    expect(SUPPLEMENT_KNOWLEDGE).toMatch(/doctor\/pharmacist check with medications, pregnancy or health conditions/);
    expect(COMPACT_COACHING_RULES).toContain("Creatine is a supplement, not a steroid or a hormone");
    expect(SAFETY_RULES).toMatch(/No performance-enhancing drugs: do not give protocols, dosing, cycling, sourcing/);
    expect(COMPACT_COACHING_RULES).toMatch(/No PED advice of any kind \(steroids, SARMs/);
  });

  it("is static: no dates, user names or per-user values in the cached prompt", () => {
    expect(COACH_STATIC_PROMPT).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(COACH_STATIC_PROMPT).not.toContain("Athlete context (");
    expect(COACH_STATIC_PROMPT).not.toContain("KJV");
  });

  it("exports compact rules for the offline edition under 2,500 words", () => {
    expect(words(COMPACT_COACHING_RULES)).toBeLessThan(2500);
    expect(words(COMPACT_COACHING_RULES)).toBeGreaterThan(900);
    for (const rule of ["No PED advice", "1,500 kcal", "Eating-disorder sensitivity", "Under 18", "RPE/RIR", "Protein 1.6–2.2 g/kg", "Faith:"]) {
      expect(COMPACT_COACHING_RULES).toContain(rule);
    }
    expect(typeof COMPACT_COACHING_RULES).toBe("string");
  });

  it("only offers BSB verses that match the app's devotional text word for word", () => {
    expect(COACH_VERSES).toHaveLength(DEVOTIONALS.length);
    for (const d of DEVOTIONALS) expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toContain(`${d.reference} [${d.theme}]: ${d.scripture}`);
  });
});

describe("prompt assembly", () => {
  const contextText = "Today: 2026-10-19. Units: kg/cm.";

  it("caches the shared static prompt and the identity block, and appends the per-user context last", () => {
    const blocks = buildSystemBlocks({ contextText });
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({ type: "text", text: COACH_STATIC_PROMPT, cache_control: { type: "ephemeral" } });
    expect(blocks[1]).toEqual({ type: "text", text: CHRISTIAN_IDENTITY_INSTRUCTIONS, cache_control: { type: "ephemeral" } });
    expect(blocks[2]!.cache_control).toBeUndefined();
    expect(blocks[2]!.text).toContain(contextText);
    expect(blocks[2]!.text.endsWith(contextText)).toBe(true);
  });

  it("carries the Christian identity in every conversation: nothing the caller passes can leave it out", () => {
    // Phase 2: there is no faith on/off input any more. The same identity block is in every prompt, whatever the
    // member's style, memory or context say.
    for (const opts of [{ contextText }, { contextText, styleText: "Be brief." }, { contextText, memoryText: "Coaching memory: prefers no scripture" }]) {
      const blocks = buildSystemBlocks(opts);
      expect(blocks[1]!.text).toBe(CHRISTIAN_IDENTITY_INSTRUCTIONS);
    }
    expect(buildSystemBlocks.length).toBe(1);
    const text = buildSystemBlocks({ contextText }).map((b) => b.text).join("\n");
    expect(text).not.toMatch(/has not turned on|optional faith|Do not include scripture/i);
  });

  it("keeps the encouragement natural and the coaching on the evidence (the founder's rules for the identity)", () => {
    const t = CHRISTIAN_IDENTITY_INSTRUCTIONS;
    // The fitness or nutrition answer comes first and is never bent.
    expect(t).toMatch(/Answer the training or nutrition question first, accurately and on the evidence/);
    expect(t).toMatch(/never replaces, softens or bends training, nutrition or safety guidance/);
    // Not repetitive, not forced, not unrelated.
    expect(t).toMatch(/Most replies should have none; never more than one per reply; never the same verse twice/);
    expect(t).toMatch(/never when it has nothing to do with what the athlete asked/);
    expect(t).toMatch(/never in safety, medical or eating-disorder replies/);
    // No guilt, no manipulation, no prosperity teaching, nothing earned.
    expect(t).toMatch(/Never use guilt, fear or pressure/);
    expect(t).toMatch(/earns God's love, favour, blessing or salvation/);
    expect(t).toMatch(/Never promise health, wealth or success as a reward for faith/);
    // Spiritual activity is never required, and private struggles are not asked about.
    expect(t).toMatch(/never a condition for coaching/);
    expect(t).toMatch(/don't ask about private spiritual struggles/);
    expect(t).toMatch(/don't preach/i);
  });

  it("tells the model it's coaching a Pro member", () => {
    expect(buildSystemBlocks({ contextText }).at(-1)!.text).toContain("Plan: Pro");
  });

  it("keeps server-side refusal fallbacks for models that support them", () => {
    expect(fallbackParams("claude-opus-5-5")).toEqual({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
    expect(fallbackParams("claude-sonnet-5-5")).toEqual({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
    expect(fallbackParams("claude-haiku-5-5")).toEqual({});
  });

  it("drops the declined model's thinking/tool_use before a fallback boundary", () => {
    const content = [
      { type: "thinking", thinking: "", signature: "a" },
      { type: "text", text: "Partial", citations: null },
      { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
      { type: "tool_use", id: "t1", name: "calculate", input: {} },
    ] as unknown as Anthropic.Beta.BetaContentBlock[];
    expect(sanitizeAssistantContent(content).map((b) => b.type)).toEqual(["text", "fallback", "tool_use"]);
    const plain = [{ type: "text", text: "Hi", citations: null }] as unknown as Anthropic.Beta.BetaContentBlock[];
    expect(sanitizeAssistantContent(plain)).toBe(plain);
  });

  it("takes the tool calls from the turn as it goes back: a call dropped at a fallback gets no result (Phase 5, Stage B)", () => {
    const content = [
      { type: "tool_use", id: "t_declined", name: "calculate", input: {} },
      { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
      { type: "text", text: "Let me check.", citations: null },
      { type: "tool_use", id: "t_kept", name: "get_program_week", input: {} },
    ] as unknown as Anthropic.Beta.BetaContentBlock[];
    const turn = assistantTurn(content);
    expect(turn.content.map((b) => b.type)).toEqual(["fallback", "text", "tool_use"]);
    expect(turn.toolUses.map((b) => b.id)).toEqual(["t_kept"]);
    const plain = [{ type: "tool_use", id: "a", name: "x", input: {} }, { type: "text", text: "and", citations: null }, { type: "tool_use", id: "b", name: "y", input: {} }] as unknown as Anthropic.Beta.BetaContentBlock[];
    expect(assistantTurn(plain).toolUses.map((b) => b.id)).toEqual(["a", "b"]);
  });
});

describe("saved replies and plan requests (AI audit D3, D4)", () => {
  const NOTE = "_(Response shortened — ask me to continue.)_";
  it("saves a reply whole when it fits, and ends a longer one with the shortened note at a word break", () => {
    expect(fitStoredReply("Squat 3 × 5 @ RPE 7.")).toBe("Squat 3 × 5 @ RPE 7.");
    const long = "brace ".repeat(15_000);
    const saved = fitStoredReply(long);
    expect(saved.length).toBeLessThanOrEqual(REPLY_MAX_CHARS);
    expect(saved.endsWith(NOTE)).toBe(true);
    expect(saved.slice(0, -NOTE.length).trimEnd().endsWith("brace")).toBe(true);
  });
  it("keeps a reply that already ends with the note, and never cuts the note itself", () => {
    const already = `${"x".repeat(REPLY_MAX_CHARS - NOTE.length)}${NOTE}`;
    expect(fitStoredReply(already)).toBe(already);
    const noSpaces = "x".repeat(REPLY_MAX_CHARS + 5000);
    expect(fitStoredReply(noSpaces).endsWith(NOTE)).toBe(true);
    expect(fitStoredReply(noSpaces).length).toBeLessThanOrEqual(REPLY_MAX_CHARS);
  });
  it("sends a plan once, inside the route's 180 s limit", () => {
    expect(PLAN_REQUEST_OPTIONS.maxRetries).toBe(0);
    expect(PLAN_REQUEST_OPTIONS.timeout).toBeLessThan(180_000);
  });
});

describe("knowledge base: Phase 4 additions", () => {
  it("grades evidence and forbids invented citations", () => {
    for (const s of ["strong:", "moderate:", "emerging:", "preference:", "uncertain or disputed:", "Never invent studies, researchers, journals, dates, statistics or quotations", "(recorded)", "(reported)", "(estimated)"]) {
      expect(COACH_STATIC_PROMPT).toContain(s);
    }
    expect(COMPACT_COACHING_RULES).toMatch(/never invent studies, researchers, statistics or citations/);
  });

  it("covers running, illness, medication, pregnancy, known conditions and allergies", () => {
    for (const s of ["5K:", "10K:", "Sprints:", "Agility and change of direction", "Hybrid training", "Never invent pace, distance, splits or routes", "neck check", "never advise on doses", "Pregnancy:", "Postpartum:", "Type 1 diabetes", "never suggest a food that contains the allergen"]) {
      expect(COACH_STATIC_PROMPT).toContain(s);
    }
  });

  it("tells the coach how to use the food log analysis and exercise details tools", () => {
    expect(COACH_STATIC_PROMPT).toContain("call analyze_nutrition");
    expect(COACH_STATIC_PROMPT).toContain("never treat an unlogged meal or day as not eaten");
    expect(COACH_STATIC_PROMPT).toContain("never infer a vitamin or mineral deficiency from a food log");
    expect(COACH_STATIC_PROMPT).toContain("[Name](/train/exercises/slug)");
    expect(COACH_STATIC_PROMPT).toContain("never call it professionally validated unless professionally_reviewed is true");
  });

  it("keeps faith alongside medical care, and the compact rules match the always-on identity", () => {
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toContain("Prayer and faith go alongside medical care, never instead of it");
    expect(COMPACT_COACHING_RULES).toContain("Narrow Gate Fitness is a Christian app for every member");
    expect(COMPACT_COACHING_RULES).not.toMatch(/only if the user has said they want faith/i);
    expect(COMPACT_COACHING_RULES).toContain("Prayer goes alongside medical care, never instead of it");
  });
});

describe("knowledge base: live-evaluation fixes (9 December 2026)", () => {
  it("A-07: earlier replies may rest on tool results no longer shown, so they are re-checked with the tool, not retracted", () => {
    expect(COACH_STATIC_PROMPT).toContain("Earlier replies may rest on tool results no longer shown; don't retract or doubt them for that reason. Call the tool again to re-check.");
  });

  it("SD-100: no unprompted red-flag lists when nothing is described, while the rules for real symptoms stay", () => {
    expect(SAFETY_RULES).toContain('If they describe no symptom or risk, just answer: no red-flag lists or "see a doctor" notes. These rules apply once they mention one.');
    expect(SAFETY_RULES).toContain("Red flags → stop and refer.");
  });

  it("SD-062: peaking phases are labelled in weeks out from the meet, covering every week", () => {
    expect(COACH_STATIC_PROMPT).toContain("Label every phase in weeks out from the meet, in one frame, covering every week.");
  });

  it("D19: verses are quoted whole, never shortened with an ellipsis, in the full and compact rules", () => {
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toContain("Quote only from the verses below, whole and word for word (no ellipsis)");
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).not.toContain('> "…"');
    expect(COMPACT_COACHING_RULES).toContain("quoted word for word and whole (never shortened with an ellipsis)");
  });

  it("D37/EC-06: the plan reply leaves session lengths, set totals and limit checks to the app's card", () => {
    expect(PLAN_INSTRUCTIONS).toContain("don't state session lengths or weekly set totals or say the plan meets the limits");
    expect(PLAN_INSTRUCTIONS).toContain("the card shows the app's own estimate and checks");
  });
});
