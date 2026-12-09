// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import type { Topic } from "@/lib/biblical-ai/topic-index";
import { crossReferenceConsensus, fuseCandidates, nameChapters, topicNeighbours } from "@/server/bible/candidate-expansion";
import { getPassage } from "@/server/bible/text";
import { verseIds, versesEchoed } from "@/server/bible/verse-index";
import { RETRIEVAL_LIMITS, retrieveScripture } from "@/server/services/biblical-ai-retrieval";

/**
 * Retrieval round 2 (docs/phase-5/BIBLICAL-RETRIEVAL-ROUND-2.md): verses a question repeats without naming them, further
 * candidates ranked together (weighted reciprocal rank fusion), the curated index's neighbours of the passages chosen,
 * the chapters of a person or place of the Bible, and cross references the chosen passages agree on. Synthetic
 * examples only; none is an evaluation question.
 */

const ref = (r: string): ScriptureRef => parseReference(r)!;
const refs = (...rs: string[]) => rs.map(ref);
const f = (r: ScriptureRef) => formatReference(r);
const ids = (r: string) => new Set(verseIds(ref(r)));

describe("verses a question repeats without naming them", () => {
  it("finds a verse quoted word for word, from the BSB or in the older pronouns", () => {
    expect(versesEchoed("thy word is a lamp unto my feet, what is that psalm about").map((e) => f(e.ref))).toEqual(["Psalm 119:105"]);
    expect(versesEchoed("i can do all things through christ who gives me strength - is that about sport?").map((e) => f(e.ref))).toEqual(["Philippians 4:13"]);
    expect(versesEchoed("They are new every morning; great is Your faithfulness. Can I hold onto that?").map((e) => f(e.ref))).toEqual(["Lamentations 3:23"]);
    // Words the search leaves out as too common still pick a saying out when it is quoted whole.
    expect(versesEchoed("In the beginning was the Word. What does that mean?").map((e) => f(e.ref))).toEqual(["John 1:1"]);
    expect(versesEchoed("thy word is a lamp unto my feet")[0]!.sure).toBe(true);
  });

  it("finds a verse quoted in other words: its meaningful words in order, close together", () => {
    const e = versesEchoed("someone said the wages of sin are death, but God's free gift is eternal life. Where's that?");
    expect(e.map((x) => f(x.ref))).toContain("Romans 6:23");
  });

  it("finds nothing in everyday wording, and nothing in a saying that many verses share", () => {
    for (const q of [
      "My husband and I have been married for ten years and I feel like we are drifting apart.",
      "What do you want me to do with my life? I don't know what to do.",
      "How can I pray better when I am tired after work?",
      // In more verses than a quotation can pick out (Leviticus, the Gospels, Romans, Galatians, James).
      "love your neighbor as yourself",
      "constructor prototype toString",
    ])
      expect(versesEchoed(q), q).toEqual([]);
  });

  it("is retrieved almost as a reference, in context, and never twice when the question also names it", () => {
    const r = retrieveScripture("Thy word is a lamp unto my feet. How do I make reading it a habit?", { depth: "standard", areas: ["scripture", "personal"] });
    const i = r.references.findIndex((x) => /^Psalm 119:10[3-5]/.test(x));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(r.sources![i]).toBe("echo");
    const named = retrieveScripture("Psalm 119:105 says thy word is a lamp unto my feet. What does it mean?", { depth: "standard", areas: ["scripture"] });
    expect(named.sources!.filter((s) => s === "echo")).toEqual([]);
    expect(named.references[0]).toBe("Psalm 119:105");
  });
});

describe("ranking the further candidates together", () => {
  it("adds each list's weight by place, so a passage two sources propose comes before one either proposes alone", () => {
    const fused = fuseCandidates([
      { name: "a", weight: 1, refs: refs("Romans 5:1-5", "John 3:16") },
      { name: "b", weight: 1, refs: refs("Ephesians 2:8-9", "Romans 5:1") },
    ]);
    expect(fused.map((c) => f(c.ref))).toEqual(["Romans 5:1–5", "Ephesians 2:8–9", "John 3:16"]);
    expect(fused[0]!.from.sort()).toEqual(["a", "b"]);
  });

  it("weighs the more reliable list more, leaves out what is already chosen and can keep a few per book", () => {
    const lists = [
      { name: "weak", weight: 0.2, refs: refs("Genesis 1:1", "Genesis 2:7", "Genesis 3:15") },
      { name: "strong", weight: 1, refs: refs("Isaiah 53:5", "Isaiah 40:31", "Isaiah 6:8", "Micah 5:2") },
    ];
    const fused = fuseCandidates(lists, { exclude: ids("Isaiah 53:5"), perBook: 2 }).map((c) => f(c.ref));
    expect(fused).not.toContain("Isaiah 53:5");
    expect(fused.slice(0, 2)).toEqual(["Isaiah 40:31", "Isaiah 6:8"]);
    expect(fused.filter((r) => r.startsWith("Isaiah")).length).toBe(2);
    expect(fused).toContain("Micah 5:2");
    expect(fused.filter((r) => r.startsWith("Genesis")).length).toBe(2);
    expect(fuseCandidates(lists, { max: 3 })).toHaveLength(3);
    expect(fuseCandidates([{ name: "off", weight: 0, refs: refs("John 1:1") }])).toEqual([]);
  });
});

describe("the curated index's neighbours of the passages chosen", () => {
  const topic = (id: string, passages: string[], group: Topic["group"] = "Salvation"): Topic => ({ id, title: id, group, aliases: [id], passages });
  const topics = [
    topic("small", ["Romans 3:21-26", "Romans 3:23", "Titus 3:4-7"]),
    topic("large", ["Romans 3:21-26", "John 1:1", "John 1:14", "Hebrews 1:1-3", "Colossians 1:15-20", "Philippians 2:5-11"]),
    topic("unrelated", ["Proverbs 6:6-8", "Proverbs 10:4"]),
    topic("overview", ["Romans 3:21-26", "Romans 16:25-27"], "Book overview"),
  ];

  it("proposes what stands beside them in a topic, a short topic most of which was chosen first", () => {
    const got = topicNeighbours(ids("Romans 3:21-26"), { topics }).map(f);
    expect(got[0]).toBe("Titus 3:4–7");
    expect(got).toContain("John 1:1");
    // Overlapping the anchor (Romans 3:23 is within it), unrelated, or only a book's landmark: not proposed.
    expect(got).not.toContain("Romans 3:23");
    expect(got).not.toContain("Proverbs 6:6–8");
    expect(got).not.toContain("Romans 16:25–27");
  });

  it("proposes nothing without anchors, and nothing already chosen", () => {
    expect(topicNeighbours(new Set(), { topics })).toEqual([]);
    expect(topicNeighbours(ids("Romans 3:21-26"), { topics, exclude: ids("Titus 3:4-7") }).map(f)).not.toContain("Titus 3:4–7");
  });
});

describe("the chapters of a person or place of the Bible the question names", () => {
  it("the chapters that mention them most, in whichever books they are", () => {
    const herod = nameChapters("Which Herod was which? I keep mixing them up");
    expect(herod.map((r) => r.bookId)).toEqual(expect.arrayContaining(["MAT", "ACT"]));
    for (const r of herod) expect(getPassage(r).some((v) => /Herod/.test(v.text))).toBe(true);
    // A story told in one book is not cut to one chapter of it.
    const barnabas = nameChapters("What do we know about Barnabas?");
    expect(barnabas.filter((r) => r.bookId === "ACT").length).toBeGreaterThanOrEqual(3);
    expect(new Set(barnabas.map((r) => `${r.bookId} ${r.chapter}`)).size).toBe(barnabas.length);
  });

  it("two people named get both, interleaved", () => {
    const got = nameChapters("What did Nicodemus and Zacchaeus have in common?");
    expect(got.some((r) => r.bookId === "JHN")).toBe(true);
    expect(got.some((r) => r.bookId === "LUK" && r.chapter === 19)).toBe(true);
  });

  it("leaves out names of God, book names, names everywhere in Scripture and names members use as ordinary words", () => {
    for (const q of ["Is Jesus the Christ?", "What is Matthew about?", "Tell me about Moses and David.", "I'm a Christian studying Greek and Hebrew."]) expect(nameChapters(q), q).toEqual([]);
  });
});

describe("cross references the chosen passages agree on", () => {
  it("ranks a passage several of them point to, or another source proposes, before the rest", () => {
    const from = refs("Romans 3:23", "Romans 6:23");
    const plain = crossReferenceConsensus(from).map(f);
    expect(plain.length).toBeGreaterThan(3);
    const last = plain.at(-1)!;
    const supported = crossReferenceConsensus(from, { support: ids(last.replace("–", "-")) }).map(f);
    expect(supported.indexOf(last)).toBeLessThan(plain.indexOf(last));
  });

  it("never proposes what is excluded", () => {
    const from = refs("John 3:16");
    const first = crossReferenceConsensus(from)[0]!;
    expect(crossReferenceConsensus(from, { exclude: new Set(verseIds(first)) }).map(f)).not.toContain(f(first));
  });
});

describe("retrieval with the further candidates", () => {
  it("keeps every limit at every depth, and sends no verse twice", () => {
    for (const depth of ["quick", "standard", "deep"] as const) {
      for (const q of ["Which Herod killed James, and which one met Jesus?", "Why did Paul and Barnabas split up?", "What does it mean to fear God?"]) {
        const r = retrieveScripture(q, { depth, areas: ["scripture"] });
        const all = [...r.passages, ...r.crossReferences].flatMap((p) => verseIds(parseReference(p.reference)!));
        expect(new Set(all).size, q).toBe(all.length);
        expect(all.length, q).toBeLessThanOrEqual(RETRIEVAL_LIMITS[depth].verses);
        expect(r.passages.length, q).toBeLessThanOrEqual(RETRIEVAL_LIMITS[depth].passages);
        expect(r.crossReferences.length, q).toBeLessThanOrEqual(RETRIEVAL_LIMITS[depth].crossRefs);
      }
    }
  });

  it("a question about people of the Bible reaches the chapters of more than one book that tell of them", () => {
    const r = retrieveScripture("Tell me about the different Herods in the New Testament.", { depth: "standard", areas: ["scripture"] });
    const herod = r.passages.filter((p) => /Herod/.test(p.text)).map((p) => p.reference.split(" ")[0]);
    expect(new Set(herod).size).toBeGreaterThanOrEqual(2);
    expect(r.sources).toContain("expansion");
    // The plural is the BSB's name in another form.
    expect(nameChapters("the Samaritans").some((x) => x.bookId === "JHN" && x.chapter === 4)).toBe(true);
  });

  it("the curated index off (measurement only) still leaves the search and the names to fill the places", () => {
    const r = retrieveScripture("What happened to Eglon king of Moab?", { depth: "standard", areas: ["scripture"], useTopics: false });
    expect(r.references.some((x) => x.startsWith("Judges 3"))).toBe(true);
    expect(r.sources!.every((s) => s !== "topic")).toBe(true);
  });
});
