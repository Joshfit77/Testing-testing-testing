import { describe, expect, it } from "vitest";
import { followUpSuggestions, MAX_FOLLOW_UPS } from "@/lib/coach/follow-ups";

/** Suggested follow-ups under the coach's latest reply: a fixed rule, never after a screened safety topic. */
describe("coach follow-up suggestions", () => {
  it("suggests by topic, at most three", () => {
    expect(followUpSuggestions({ userMessage: "How much protein should I eat?", proposal: null })).toEqual(["How has my eating been over the last two weeks?", "Ideas for a high-protein snack", "Am I drinking enough water?"]);
    expect(followUpSuggestions({ userMessage: "Help me run a faster 5K", proposal: null })[0]).toBe("How should I build my weekly distance?");
    expect(followUpSuggestions({ userMessage: "My bench has stalled", proposal: null })[0]).toBe("How should I progress this lift next week?");
    expect(followUpSuggestions({ userMessage: "Hello", proposal: null })).toEqual(["Review my training", "How has my eating been?", "What should I focus on this week?"]);
    for (const m of ["", "sleep", "squat", "a 10k"]) expect(followUpSuggestions({ userMessage: m, proposal: null }).length).toBeLessThanOrEqual(MAX_FOLLOW_UPS);
  });

  it("after a drafted program or a suggested change, offers ways to adjust it; never asks for a new program", () => {
    expect(followUpSuggestions({ userMessage: "Build me a 4 day split", proposal: "plan" })).toEqual(["Make it one day fewer per week", "Make each session shorter", "Explain how the progression works"]);
    expect(followUpSuggestions({ userMessage: "Swap my squats", proposal: "change" })).toEqual(["Why this change?", "Is there anything else you'd adjust?"]);
    const all = ["protein", "run", "sleep", "bench", "hi"].flatMap((m) => followUpSuggestions({ userMessage: m, proposal: null }));
    expect(all.some((s) => /new program|build me|draft/i.test(s))).toBe(false);
  });

  it("doesn't repeat what was just asked", () => {
    expect(followUpSuggestions({ userMessage: "Review my training", proposal: null })).not.toContain("Review my training");
  });

  it("offers nothing after a message the safety screen flagged", () => {
    for (const m of ["I passed out after deadlifts", "I binge every night and then do cardio to burn it off", "I'm on Ozempic, how much protein?", "I want to kill myself"]) {
      expect(followUpSuggestions({ userMessage: m, proposal: null }), m).toEqual([]);
    }
  });
});
