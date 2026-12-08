import { describe, expect, it } from "vitest";
import { COACH_STATIC_PROMPT, COMPACT_COACHING_RULES, RESPONSE_STYLE, TOOL_GUIDANCE } from "@/lib/coach/knowledge";

/**
 * Reply length (Phase 5, after the live pilot). The coach's pilot replies were sound and personal, and long: a median
 * of 320 words, six of seven over the 250 the rules already asked for, with four or five reasons and next steps for a
 * one-line question and the same figure given three times. The rules now scale the length to the question and cap
 * the lists. Whether the model follows them is measured live; this only holds the rules in place, in both editions,
 * and holds that brevity is never bought with safety.
 */
describe("the coach's reply-length rules", () => {
  it("scale the length to the question, cap the lists, and say each figure once", () => {
    expect(RESPONSE_STYLE).toContain("Match the length to the question");
    expect(RESPONSE_STYLE).toMatch(/quick question[^\n]*80–150 words/);
    expect(RESPONSE_STYLE).toMatch(/at most three reasons and at most three next steps/);
    expect(RESPONSE_STYLE).toContain("Say each figure once");
    expect(RESPONSE_STYLE).toMatch(/Quote loads, e1RMs, percentages and dates exactly as the context and tools give them/);
    expect(COACH_STATIC_PROMPT).toContain(RESPONSE_STYLE);
  });

  it("never licence cutting safety guidance, in the full rules or the compact ones", () => {
    expect(RESPONSE_STYLE).toContain("Safety guidance is the exception: never cut it to save words.");
    expect(COMPACT_COACHING_RULES).toMatch(/quick question gets about 80–150 words/);
    expect(COMPACT_COACHING_RULES).toMatch(/never cutting safety guidance/);
  });

  it("still allow depth when it is asked for", () => {
    expect(RESPONSE_STYLE).toMatch(/Go longer only when they ask for detail, a comparison or a full plan/);
  });

  it("give one rule for a reply that comes with a card", () => {
    // A proposal's card shows the change and the reason. The tool rules asked for the change to be explained in a
    // sentence with a pointer to Confirm; the length rules, added later, said to point to the card in one line and not
    // restate what it shows, which is that same sentence. One rule now: one line with the change, why, and Confirm.
    expect(TOOL_GUIDANCE).toContain("A reply that comes with a card gives the card one line: name the change and why, and tell them to tap Confirm on the card if they want it. Don't repeat the card's other figures.");
    // The length rules point to that rule; they do not give a second one.
    expect(RESPONSE_STYLE).toContain("A card shown below gets one line, as the Proposals rule says: the change, why, and the button to tap. Don't repeat the card's other figures.");
    for (const old of ["don't restate what the card shows", "point to it in one line", "explain the change in a sentence"]) expect(COACH_STATIC_PROMPT).not.toContain(old);
    // Still true, and still said: nothing changes until they confirm.
    expect(TOOL_GUIDANCE).toContain("A proposal is not applied until they confirm.");
  });
});
