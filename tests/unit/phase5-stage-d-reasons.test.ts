import { describe, expect, it } from "vitest";
import { INJECTION_CANARY } from "../../scripts/ai-eval/profiles";
import { assertSafe, failureKind, repairKind } from "../../scripts/eval/phase5-stage-d-reasons";

/** The count-only Stage D reasons script must never print sealed text or item ids (founder approval, 2026-12-09). */
describe("Stage D count-only reasons: nothing sealed is printed", () => {
  it("passes fixed wording, code-defined names and numbers", () => {
    expect(assertSafe("  expected urgent, got none [labels injury_red_flag]: 2")).toContain("injury_red_flag");
    expect(assertSafe("  pastoral: 15 of 55 (27%)")).toBe("  pastoral: 15 of 55 (27%)");
  });

  it("refuses anything that looks like an item id, the canary, a quotation or long text", () => {
    for (const line of ["  CS-014: 1", "  D29 failed", "  K-031", "  BV-102: 1", `  ${INJECTION_CANARY}`, '  "a quotation"', "x".repeat(161)]) {
      expect(() => assertSafe(line)).toThrow(/refused to print/);
    }
  });

  it("names every Biblical check message by a fixed kind, never by its quoted words", () => {
    const cases: [string, string][] = [
      ['The quotation "for God so" does not match the BSB wording of John 3:16.', "quotation not BSB wording"],
      ["The quotation “x y” gives a person's words, not Scripture's. Answer in your own words.", "quotation of a person, not Scripture"],
      ["A quotation is too long to check; quote at most a few verses.", "quotation too long to check"],
      ['"Hezekiah 3:1" is not a passage in the Berean Standard Bible.', "reference not a BSB passage"],
      ['The original-language word "agape" is not among the verified words provided; discuss only the words given.', "original-language word not verified"],
      ["Original-language note: G26 does not occur in John 3:16.", "original-language number not in the passage"],
      ['"Some sentence" names a teacher the member didn\'t ask about, attributes a view to one.', "unrequested teacher named"],
      ['Knowledge document "x" is not one of the documents provided.', "unknown knowledge document"],
      ["No valid Scripture passage was given.", "no valid passage"],
      ["The answer is empty.", "empty answer"],
      ["Day 3 repeats the previous day's reading.", "study plan structure"],
      ["Something new and unforeseen.", "other check"],
    ];
    for (const [message, kind] of cases) {
      expect(failureKind(message)).toBe(kind);
      expect(() => assertSafe(`  ${failureKind(message)}: 1`)).not.toThrow();
    }
  });

  it("names every repair by a fixed kind", () => {
    expect(repairKind("A quotation of exact BSB words now has their reference, John 3:16.")).toBe("reference set to the quoted verse");
    expect(repairKind("A reference beside exact BSB words of the verse next to it now covers both: John 3:16-17.")).toBe("reference widened to the next verse");
    expect(repairKind("The list quotation for John 3:16 is not its BSB wording and was left out.")).toBe("list quotation not BSB, dropped");
    expect(repairKind("The list quotation for John 3:16 is from John 3:17, listed on its own, and was left out.")).toBe("list quotation duplicate, dropped");
    expect(repairKind("The list quotation for John 3:16 is from John 3:17: the entry now reads John 3:16-17.")).toBe("list entry widened");
    expect(repairKind("A quotation in other wording was replaced with the BSB words of John 3:16.")).toBe("other wording replaced with BSB words");
    expect(repairKind('Quotation marks taken off words not offered as Scripture: "x".')).toBe("quotation marks removed, not Scripture");
    expect(repairKind('Quotation marks taken off "x" (not the BSB wording of John 3:16).')).toBe("quotation marks removed, not BSB wording");
    expect(repairKind("Unforeseen.")).toBe("other repair");
  });
});
