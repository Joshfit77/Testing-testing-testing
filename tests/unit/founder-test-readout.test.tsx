import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FounderTestReadout } from "@/lib/ai/founder-test";
import { FounderAnswerChip, FounderTestTotals, founderChipText, founderTotalsText } from "@/components/ai/founder-test-readout";

/*
 * Founder live testing (migration 134): every founder answer says plainly whether it was live or simulated, what it cost,
 * and how much of the approved total and daily caps is used. Members never get a readout, so nothing is shown without one.
 */

afterEach(cleanup);

const readout = (r: Partial<FounderTestReadout>): FounderTestReadout => ({
  source: "live",
  answerMicros: 12_345,
  totalMicros: 412_000,
  totalCapMicros: 2_000_000,
  dayMicros: 41_200,
  dayCapMicros: 1_000_000,
  ...r,
});

describe("the per-answer label", () => {
  it("a live answer says Live and its cost", () => {
    expect(founderChipText(readout({}))).toBe("Live · $0.0123");
  });

  it("a simulated answer says Simulated, with no cost", () => {
    expect(founderChipText(readout({ source: "simulated", answerMicros: 0 }))).toBe("Simulated");
  });

  it("an answer from the local test stand-in says so (never Live)", () => {
    expect(founderChipText(readout({ source: "stand_in", answerMicros: 30_000 }))).toBe("Test stand-in · $0.0300");
  });

  it("is rendered next to the answer", () => {
    render(<FounderAnswerChip readout={readout({})} />);
    expect(screen.getByTestId("founder-answer-chip")).toHaveTextContent("Live · $0.0123");
  });
});

describe("the running totals", () => {
  it("says what has been spent against the total and daily caps", () => {
    expect(founderTotalsText(readout({}))).toBe("Founder testing: $0.41 of $2.00 approved · today $0.04 of $1.00");
  });

  it("totals it couldn't read are said to be unknown, never zero", () => {
    expect(founderTotalsText(readout({ totalMicros: null, totalCapMicros: null, dayMicros: null, dayCapMicros: null }))).toBe("Founder testing: totals unavailable");
  });

  it("shows the notice (a cap reached, no approval) above the totals", () => {
    const notice = "Founder live testing has reached its approved $2.00; replies are simulated now.";
    render(<FounderTestTotals readout={readout({ source: "simulated", answerMicros: 0, notice })} />);
    const box = screen.getByTestId("founder-test-totals");
    expect(box).toHaveTextContent(notice);
    expect(box).toHaveTextContent("Founder testing: $0.41 of $2.00 approved");
  });
});
