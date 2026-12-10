// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { rawAnswerSchema, normalizeRawAnswer, validateAnswer } from "@/lib/biblical-ai/answer";
import { buildUserMessage, BIBLICAL_AI_SYSTEM, STUDY_PLAN_SYSTEM } from "@/lib/biblical-ai/prompt";
import { rawPlanSchema, validatePlan } from "@/lib/biblical-ai/study-plan";
import { STUDY_DURATIONS } from "@/lib/biblical-ai/config";
import { SIMULATED_STUDY_NOTICE, retrievedReferences, simulatedBiblicalAi, simulatedPlan, simulatedStudy } from "@/lib/demo/simulated-biblical-ai";
import { simulatedResponse } from "@/lib/demo/simulated-ai";
import { parseReference } from "@/lib/bible/reference";
import { getPassage, passageText } from "@/server/bible/text";
import { retrieveScripture, verseHasStrong, wordFor } from "@/server/services/biblical-ai-retrieval";

/**
 * The private preview's Biblical AI (demo mode): the passages are the ones the app really retrieves, the prose is a
 * script's sample that says so, and the result passes the same checks as a live answer. No AI provider is called.
 */
const message = (question: string, depth: "quick" | "standard" | "deep") => {
  const s = retrieveScripture(question, { depth, areas: ["scripture"], passage: null });
  return { text: buildUserMessage({ question, depth, areas: ["scripture"], passages: s.passages, crossReferences: s.crossReferences, words: s.words, documents: [] }), s };
};

describe("simulated Biblical AI answers (demo mode only)", () => {
  // The first retrieval in a process builds the Bible search index: about 3 s on a 4-core machine and more on a busy CI
  // runner, against tens of milliseconds for every later one. Build it here, under its own time limit, so the tests below
  // are timed on their own work with the default 5 s limit. They assert nothing about this call.
  beforeAll(() => {
    retrieveScripture("Who was Barnabas?", { depth: "quick", areas: ["scripture"], passage: null });
  }, 60_000);

  it("builds a labelled sample answer over the retrieved passages that passes every check, at each depth", () => {
    for (const depth of ["quick", "standard", "deep"] as const) {
      const { text, s } = message("What does it mean that God so loved the world in John 3:16?", depth);
      const refs = retrievedReferences(text);
      expect(refs.length).toBeGreaterThan(0);
      expect(s.passages.map((p) => p.reference)).toEqual(expect.arrayContaining(refs.slice(0, 3)));
      const raw = rawAnswerSchema.parse(normalizeRawAnswer(simulatedStudy(text)));
      const checked = validateAnswer(raw, { passageText, verseHasStrong, wordFor, documents: new Map(), retrieved: s.references }, depth, { question: "What does it mean that God so loved the world in John 3:16?" });
      expect(checked.failures).toEqual([]);
      expect(checked.answer.answer).toMatch(/simulated answer for the preview, written by a script and not by an AI model/);
      expect(checked.answer.scripture.length).toBeGreaterThan(0);
      expect(checked.answer.history).toEqual([]);
    }
    expect(SIMULATED_STUDY_NOTICE).toMatch(/Simulated answer for this preview.*not by an AI model/);
  });

  it("answers the study tool, the structured form and the plan tool, and nothing else", () => {
    const { text } = message("Who was Barnabas?", "standard");
    expect(simulatedBiblicalAi({ system: BIBLICAL_AI_SYSTEM, tools: ["submit_study"], userMessage: text })).toMatchObject({ tool: "submit_study" });
    expect(simulatedBiblicalAi({ system: BIBLICAL_AI_SYSTEM, tools: [], userMessage: text })).toHaveProperty("json");
    expect(simulatedBiblicalAi({ system: STUDY_PLAN_SYSTEM, tools: ["submit_plan"], userMessage: text })).toMatchObject({ tool: "submit_plan" });
    expect(simulatedBiblicalAi({ system: "You are the Narrow Gate coach.", tools: ["submit_study"], userMessage: text })).toBeNull();
  });

  it("the stand-in provider returns the study as a tool call", async () => {
    const { text } = message("What is grace?", "standard");
    const res = simulatedResponse({ model: "demo", system: BIBLICAL_AI_SYSTEM, tools: [{ name: "submit_study" }], messages: [{ role: "user", content: text }] });
    const body = (await res.json()) as { stop_reason: string; content: { type: string; name?: string; input?: { answer?: string } }[] };
    expect(body.stop_reason).toBe("tool_use");
    expect(body.content[0]).toMatchObject({ type: "tool_use", name: "submit_study" });
    expect(body.content[0]!.input!.answer).toMatch(/simulated answer/);
  });

  it("a simulated study plan has the requested number of days and passes the plan checks", () => {
    for (const days of STUDY_DURATIONS) {
      const text = `<scripture>\n(none)\n</scripture>\n<question>\nCreate a ${days}-day Bible study on: prayer\n</question>`;
      const raw = rawPlanSchema.parse(simulatedPlan(text));
      const checked = validatePlan(raw, { days, topic: "prayer", verseCount: (r) => getPassage(r).filter((v) => v.text).length });
      expect(checked.failures).toEqual([]);
      expect(checked.plan!.days).toHaveLength(days);
      expect(checked.plan!.objective).toMatch(/simulated study for the preview/);
    }
    expect(parseReference("Psalm 1")).not.toBeNull();
  });
});
