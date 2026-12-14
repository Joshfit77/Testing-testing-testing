import { describe, expect, it } from "vitest";
import { findReferences } from "@/lib/bible/find-references";
import { formatReference } from "@/lib/bible/reference";

/*
 * Finding Scripture references in text: what Biblical AI's answer checks, routing, retrieval and reader links rely on.
 * These cases were written for the older Bible study helper's module (src/lib/bible/ai.ts) and moved with the code when
 * that helper was retired (E-13b); the behaviour is unchanged.
 */
describe("findReferences", () => {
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
});
