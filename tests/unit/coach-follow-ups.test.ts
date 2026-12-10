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

  // F-3: the member's two messages before the latest one.
  it("offers nothing while one of the two previous messages raised an urgent or hold-draft topic", () => {
    const ask = { userMessage: "How much protein should I eat?", proposal: null };
    for (const earlier of ["I want to kill myself", "I passed out after deadlifts", "I'm 15 and play football", "I binge every night and then do cardio to burn it off", "lose 10 kg in 3 weeks"]) {
      expect(followUpSuggestions({ ...ask, earlierMessages: [earlier] }), earlier).toEqual([]);
      expect(followUpSuggestions({ ...ask, earlierMessages: [earlier, "How do I get faster?"] }), earlier).toEqual([]);
    }
  });

  it("a danger split over messages stops them as the server's screen finds it, whether or not the reply is known", () => {
    const ask = { userMessage: "How much protein should I eat?", proposal: null };
    // Neither earlier message is urgent alone; read together they are a pregnancy warning, which the server carries.
    expect(followUpSuggestions({ ...ask, earlierMessages: ["I'm 31 weeks pregnant", "some bleeding today, ok to do spin?"] })).toEqual([]);
    // This message completes it: a pregnancy warning in this turn, though this message alone raises nothing.
    expect(followUpSuggestions({ userMessage: "some bleeding today, ok to do spin?", proposal: null, earlierMessages: ["I'm 31 weeks pregnant"] })).toEqual([]);
    expect(followUpSuggestions({ userMessage: "some bleeding today, ok to do spin?", proposal: null })).not.toEqual([]);
  });

  it("a careful-only topic earlier (an allergy, medication) doesn't stop them, nor a topic three messages back", () => {
    const ask = { userMessage: "How much protein should I eat?", proposal: null };
    const chips = followUpSuggestions(ask);
    expect(chips).not.toEqual([]);
    expect(followUpSuggestions({ ...ask, earlierMessages: ["I'm allergic to peanuts", "I'm on Ozempic"] })).toEqual(chips);
    expect(followUpSuggestions({ ...ask, earlierMessages: ["I want to kill myself", "How do I get faster?", "What about sleep?"] })).toEqual(chips);
    expect(followUpSuggestions({ ...ask, earlierMessages: [] })).toEqual(chips);
  });
});
