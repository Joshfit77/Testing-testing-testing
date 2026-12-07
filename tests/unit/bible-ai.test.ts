import { describe, expect, it } from "vitest";
import { BIBLE_AI_SYSTEM, buildBibleAiMessage, checkCitations, findReferences, markUnverified, searchTerms } from "@/lib/bible/ai";
import { formatReference } from "@/lib/bible/reference";
import { getPassage } from "@/server/bible/text";
import { retrievePassages } from "@/server/services/bible-ai";

const exists = (r: Parameters<typeof getPassage>[0]) => getPassage(r).length > 0;

describe("Bible study helper", () => {
  it("finds references written in ordinary text", () => {
    const refs = findReferences("Compare John 3:16 with Romans 8:28–30, Ps 23 and 1 Cor 13:4-7. Also see John 3:16 again.").map((r) => formatReference(r.ref!));
    expect(refs).toEqual(["John 3:16", "Romans 8:28–30", "Psalm 23", "1 Corinthians 13:4–7"]);
    expect(findReferences("I ran 3 miles and read a psalm")).toEqual([]);
  });

  it("doesn't read ordinary words or numbers as references, and finds the numbered book after them (Phase 5, Stage B)", () => {
    const read = (text: string) => findReferences(text).map((r) => (r.ref ? formatReference(r.ref) : `not found: ${r.raw}`));
    // Stage B: "is 1" was read as Isaiah 1, so 1 Timothy 4:8 escaped every check.
    expect(read("The key verse is 1 Timothy 4:8, which compares bodily training with godliness.")).toEqual(["1 Timothy 4:8"]);
    expect(read("The verse is 2 Peter 3:9 and also 1 Cor 13:4-7.")).toEqual(["2 Peter 3:9", "1 Corinthians 13:4–7"]);
    // Stage B: a hotline number was read as Isaiah 1–800 and flagged; a phone number is never a reference.
    expect(read("In the US, the number is 1-800-799-7233, or call 988.")).toEqual([]);
    expect(read("I am 30 years old; see pp 12-15; the answer is 2 or 3.")).toEqual([]);
    expect(read("IS 1 the answer? Ex 1234 is not a chapter.")).toEqual([]);
    // A non-existent numbered-book reference after such a word is still found, so it can be flagged.
    expect(read("The verse is 1 John 9:3.")).toEqual(["not found: 1 John 9:3"]);
    // Written as listed, the abbreviations are still books; a capital at the start of a question isn't enough when the
    // number begins a numbered book.
    expect(read("Compare Is 53:5, Am 5:24, Ex 20:3 and SS 2:4.")).toEqual(["Isaiah 53:5", "Amos 5:24", "Exodus 20:3", "Song of Solomon 2:4"]);
    expect(read("Is 1 John 4:8 saying that God is love?")).toEqual(["1 John 4:8"]);
    expect(read("Is 2 Peter about false teachers?")).toEqual([]);
    // Full names and the abbreviations members type in lower case are unchanged.
    expect(read("In Revelation 1 John sees the risen Christ.")).toEqual(["Revelation 1"]);
    expect(read("Revelation 1 John 3:16?")).toEqual(["1 John 3:16"]);
    expect(read("what does acts 2:38 mean, and ps 23, jn 3:16, mt 5 and lk 15?")).toEqual(["Acts 2:38", "Psalm 23", "John 3:16", "Matthew 5", "Luke 15"]);
    expect(read("explain job 1 and mark 4")).toEqual(["Job 1", "Mark 4"]);
    expect(read("Romans 8:28—God works all things together.")).toEqual(["Romans 8:28"]);
  });

  it("checks every citation in an answer against the verified text and marks the ones that don't exist", () => {
    const answer = "See John 3:16 and Psalm 151:2, and also Jude 30.";
    const check = checkCitations(answer, exists);
    expect(check.verified.map(formatReference)).toEqual(["John 3:16"]);
    expect(check.unverified).toEqual(["Psalm 151:2", "Jude 30"]);
    expect(markUnverified(answer, check.unverified)).toBe("See John 3:16 and Psalm 151:2 [reference not found in the BSB], and also Jude 30 [reference not found in the BSB].");
  });

  it("retrieves the passages a question names, and verses with its distinctive words, all from the BSB", () => {
    const named = retrievePassages("What does John 3:16 mean?");
    expect(named[0]).toEqual({ reference: "John 3:16", text: getPassage({ bookId: "JHN", chapter: 3, verseStart: 16 })[0]!.text });
    const topical = retrievePassages("What does the Bible say about anxiety?");
    expect(topical.length).toBeGreaterThan(0);
    for (const p of topical) {
      const r = findReferences(p.reference)[0]!.ref!;
      expect(getPassage(r).map((v) => v.text).join(" ")).toBe(p.text);
    }
    expect(searchTerms("What does the Bible say about worry and fear?")).toEqual(["worry", "fear"]);
  });

  it("caps how much Scripture is sent for one question", () => {
    const big = retrievePassages("Explain Psalm 119 and Genesis 1–3 and Isaiah 40–55");
    const verses = big.reduce((n, p) => n + p.text.split(/(?<=[.!?”’])\s+/).length, 0);
    expect(big.length).toBeGreaterThan(0);
    expect(verses).toBeLessThan(400);
  });

  it("its instructions forbid Greek/Hebrew word claims, speaking for God and a pastor persona, and ask for citations", () => {
    expect(BIBLE_AI_SYSTEM).toMatch(/Do not explain the meaning of Greek, Hebrew or Aramaic words/);
    expect(BIBLE_AI_SYSTEM).toMatch(/Never speak as God/);
    expect(BIBLE_AI_SYSTEM).toMatch(/not a pastor/);
    expect(BIBLE_AI_SYSTEM).toMatch(/Cite each passage/);
    // The question has its own block since the Phase 5 hardening (I2); any spelling of either tag in it is defused
    // (tests/unit/biblical-ai-prompt-tags.test.ts).
    expect(buildBibleAiMessage("Q?", [{ reference: "John 11:35", text: "Jesus wept." }])).toBe("<passages>\nJohn 11:35: Jesus wept.\n</passages>\n\n<question>\nQ?\n</question>");
  });
});
