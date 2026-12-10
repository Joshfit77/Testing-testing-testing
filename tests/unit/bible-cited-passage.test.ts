// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseReference } from "@/lib/bible/reference";
import { CITED_PASSAGE_VERSES, citedPassage, getPassage, passageText } from "@/server/bible/text";

/** A passage as an answer shows it (the app's answers and the Phase 5 judge both use citedPassage). */
const text = (reference: string) => passageText(parseReference(reference)!)!;

describe("a cited passage as the answer shows it", () => {
  it("is whole up to 30 verses", () => {
    const p = citedPassage("Philippians 4:4-9")!;
    expect(p).toMatchObject({ reference: "Philippians 4:4–9", truncated: false });
    expect(p.text).toBe(text("Philippians 4:4–9"));
  });

  it("shows the first 30 verses of a long chapter, with the note", () => {
    const p = citedPassage("Psalm 119")!;
    expect(CITED_PASSAGE_VERSES).toBe(30);
    expect(p).toMatchObject({ reference: "Psalm 119", truncated: true });
    expect(p.text).toBe(text("Psalm 119:1–30"));
  });

  it("shows the first 30 verses across a chapter break, not the whole range (Phase 5, Stage B: Isaiah 36–39)", () => {
    expect(getPassage(parseReference("Isaiah 36")!)).toHaveLength(22);
    const p = citedPassage("Isaiah 36–39")!;
    expect(p).toMatchObject({ reference: "Isaiah 36–39", truncated: true });
    expect(p.text).toBe(text("Isaiah 36:1–37:8"));
    expect(p.text.length).toBeLessThan(text("Isaiah 36–39").length / 2);
    expect(p.parts?.map((x) => x.text).join("")).toBe(p.text);
  });

  it("is null for a reference the BSB doesn't have", () => {
    expect(citedPassage("Hezekiah 1:1")).toBeNull();
    expect(citedPassage("John 22:1")).toBeNull();
  });
});
