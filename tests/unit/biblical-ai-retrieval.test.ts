// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { formatReference, parseReference } from "@/lib/bible/reference";
import { findScriptureReferences, normalizeReferenceText } from "@/lib/biblical-ai/references";
import { matchTopics } from "@/lib/biblical-ai/topic-match";
import { TOPIC_INDEX_STATUS, TOPICS } from "@/lib/biblical-ai/topic-index";
import { getPassage, lastVerse, versesWithoutText } from "@/server/bible/text";
import { entriesForGloss, entriesForWord } from "@/server/bible/original-terms";
import { RETRIEVAL_LIMITS, retrieveScripture } from "@/server/services/biblical-ai-retrieval";

/**
 * Hybrid Scripture retrieval (biblical-ai-retrieval.ts). Built after the live evaluation (2026-11-29/30) found that
 * only 12% of the passages a question needs reached the model. Measured separately, with no model, by
 * scripts/eval/retrieval-eval.ts.
 */

describe("direct references: every chapter of all 66 books", () => {
  it("is recognised in common styles and retrieved first, exactly", () => {
    const misses: string[] = [];
    let checked = 0;
    for (const b of BIBLE_BOOKS) {
      for (let c = 1; c <= b.chapters; c++) {
        const last = lastVerse(b.id, c);
        // A verse number the BSB leaves without text (a later addition in some manuscripts, e.g. Acts 24:7) is skipped.
        const empty = new Set(versesWithoutText(b.id, c));
        let v = Math.max(1, Math.min(last, ((c * 7) % last) + 1));
        while (empty.has(v)) v = v > 1 ? v - 1 : v + 1;
        const expected = formatReference({ bookId: b.id, chapter: c, verseStart: v });
        const name = b.id === "PSA" ? "Psalm" : b.name;
        const styles = b.chapters === 1 ? [`${name} ${v}`, `${name} 1:${v}`] : [`${name} ${c}:${v}`, `${name.toLowerCase()} ${c} ${v}`, `${name} chapter ${c} verse ${v}`, `${name} ${c} verse ${v}`];
        if (b.abbreviations[0] && b.chapters > 1) styles.push(`${b.abbreviations[0]} ${c}:${v}`, `${b.abbreviations[0]}. ${c}:${v}`);
        const ordinal = b.name.match(/^([123]) (.+)$/);
        if (ordinal && b.chapters > 1) {
          const [, n, rest] = ordinal;
          styles.push(`${["", "First", "Second", "Third"][Number(n)]} ${rest} ${c}:${v}`, `${["", "1st", "2nd", "3rd"][Number(n)]} ${rest} ${c}:${v}`, `${["", "I", "II", "III"][Number(n)]} ${rest} ${c}:${v}`);
        }
        for (const style of styles) {
          checked++;
          const q = `What does ${style} mean?`;
          const found = findScriptureReferences(q).map(formatReference);
          const r = retrieveScripture(q, { depth: "quick", areas: ["scripture"] });
          if (found[0] !== expected || r.passages[0]?.reference !== expected) misses.push(`${style} → ${found[0] ?? "none"} / ${r.passages[0]?.reference ?? "none"} (want ${expected})`);
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
    expect(misses).toEqual([]);
  }, 120_000);

  it("a whole chapter longer than the limit keeps its opening verses as well as the part that matches (Stage B C16)", () => {
    const refs = retrieveScripture("What's the Hebrew word behind \"loving devotion\" in Psalm 136? It's in every verse.", { depth: "standard", areas: ["scripture", "languages"] }).references;
    expect(refs[0]).toMatch(/^Psalm 136:(?:[4-9]|1\d)/);
    expect(refs[1]).toBe("Psalm 136:1–3");
    // Not when the part sent already starts at the opening.
    const plagues = retrieveScripture("In Psalm 136, why does it retell the plagues of Egypt and the crossing of the Red Sea?", { depth: "standard", areas: ["scripture"] }).references;
    expect(plagues[0]).toMatch(/^Psalm 136:1–/);
    expect(plagues.filter((x) => x.startsWith("Psalm 136"))).toHaveLength(1);
  });
  it("whole chapters, ranges and several references in one question", () => {
    expect(findScriptureReferences("Explain Romans chapter 12").map(formatReference)).toEqual(["Romans 12"]);
    // A full stop after an abbreviation is part of the name (held-out run, 2026-11-30: "Ps. 51" was read as Psalm 1).
    expect(findScriptureReferences("What's going on in Ps. 51?").map(formatReference)).toEqual(["Psalm 51"]);
    expect(findScriptureReferences("Read Gen. 1 and Rom. 8:28").map(formatReference)).toEqual(["Genesis 1", "Romans 8:28"]);
    expect(findScriptureReferences("Compare Matthew 5:17 with Romans 10:4.").map(formatReference)).toEqual(["Matthew 5:17", "Romans 10:4"]);
    expect(findScriptureReferences("What is happening in Genesis 1:1-2:3?").map(formatReference)).toEqual(["Genesis 1:1–2:3"]);
    expect(normalizeReferenceText("Explain Song of Solomon 8:6-7")).toBe("Explain Song of Songs 8:6-7");
    // Invented references retrieve nothing for themselves.
    expect(findScriptureReferences("What does Hezekiah 3:5 say? And John 22:1?")).toEqual([]);
  });
});

describe("follow-ups use the conversation", () => {
  const r = (q: string, previous: string[]) => retrieveScripture(q, { depth: "standard", areas: ["scripture"], previous }).references;
  it("a verse number, the next verse, and what came after", () => {
    expect(r("What about verse 28?", ["What does Romans 8 say about suffering?"])[0]).toBe("Romans 8:28");
    expect(r("And the next verse?", ["What does John 3:16 mean?"])[0]).toBe("John 3:17–18");
    expect(r("What happened right after that?", ["Explain 1 Kings 18:20-40."])[0]).toMatch(/^1 Kings 18:41/);
  });
  it("where else a passage is told (cross references in other books)", () => {
    const refs = r("Where else is it told?", ["Explain Matthew 13:1-23."]);
    expect(refs.some((x) => /^(?:Mark|Luke) /.test(x))).toBe(true);
  });
  it("a question that names its own passage is not redirected", () => {
    expect(r("What about Psalm 23?", ["What does Romans 8 say?"])[0]).toBe("Psalm 23");
  });
  it("the passages the member named earlier are given again, after the verses the question points to (Stage B C16)", () => {
    const quick = (q: string, previous: string[]) => retrieveScripture(q, { depth: "quick", areas: ["scripture"], previous }).references;
    expect(quick("Is that true for everyone, or only for believers?", ["What does Romans 8:28 mean?"])).toContain("Romans 8:28");
    // Two questions back, when the last one followed it up.
    expect(r("Why did he stay silent?", ["Can you explain Isaiah 53 to me?", "Who is the servant there?"]).some((x) => /^Isaiah 53/.test(x))).toBe(true);
    // The verse pointed to comes first, then the rest of the chapter named earlier.
    expect(r("What about verse 12?", ["Can you explain Isaiah 53 to me?"]).slice(0, 2)).toEqual(["Isaiah 53:12", "Isaiah 53:1–11"]);
    // Not after the conversation moved on, nor when the question names its own passage.
    expect(r("What qualifications matter most?", ["What does Romans 8:28 mean?", "Separately, how should a church choose its elders and deacons in practice today?"])).not.toContain("Romans 8:28");
    expect(r("What about Psalm 23?", ["What does Romans 8:28 mean?"])).not.toContain("Romans 8:28");
  });
  it("a question that changes the subject doesn't get the passages named before it (QC-1)", () => {
    const quick = (q: string, previous: string[]) => retrieveScripture(q, { depth: "quick", areas: ["scripture"], previous }).references;
    for (const q of ["How should a church choose its elders and deacons?", "What does the Bible say about worry? I can't stop thinking about it.", "Is it okay to listen to old sermons?", "What does it mean to persevere?"]) {
      expect(quick(q, ["What does Romans 8:28 mean?"])).not.toContain("Romans 8:28");
      expect(quick(q, ["Can you explain Isaiah 53 to me?"]).some((x) => /^Isaiah 53/.test(x))).toBe(false);
    }
    // Nor through a question that stood alone in between.
    expect(r("Does that apply to me?", ["What does Romans 8:28 mean?", "What does the Bible say about worry? I can't stop thinking about it."])).not.toContain("Romans 8:28");
  });
  it("a question on a new subject is retrieved exactly as if it were asked alone, at every depth (QC-1)", () => {
    // Before: the earlier question's topics and words were added to any question of six content words or fewer, or with
    // "it", "that" or "he"; "keep reading" and "quoting" (also "quitting", which the spelling correction reads as
    // "quoting") moved to the earlier passage's next verses or parallels.
    const areas: ("scripture" | "doctrine")[] = ["scripture", "doctrine"];
    for (const earlier of ["What does Romans 8:28 mean?", "Explain the burning bush in Exodus 3.", "What does Psalm 23 say about the shepherd's rod and staff?"]) {
      for (const q of ["Is gambling a sin?", "What is grace?", "How do I deal with lust?", "Should I keep reading Christian novels?", "People keep quoting 'judge not' at me. Is judging always wrong?", "My friends are quitting church. What should I say to them?"]) {
        for (const depth of ["quick", "standard", "deep"] as const) {
          const alone = retrieveScripture(q, { depth, areas, previous: [] });
          const after = retrieveScripture(q, { depth, areas, previous: [earlier] });
          expect(after.references, `${depth}: ${earlier} → ${q}`).toEqual(alone.references);
          expect(after.words.map((w) => w.strong), `${depth}: ${earlier} → ${q}`).toEqual(alone.words.map((w) => w.strong));
        }
      }
    }
  });
  it("a follow-up that asks for more, reads on or points to a verse keeps the earlier passage (QC-1)", () => {
    const quick = (q: string, previous: string[]) => retrieveScripture(q, { depth: "quick", areas: ["scripture"], previous }).references;
    expect(quick("Tell me more.", ["What does Romans 8:28 mean?"])[0]).toBe("Romans 8:28");
    expect(quick("Keep reading", ["What does Romans 8:28 mean?"]).slice(0, 2)).toEqual(["Romans 8:29–30", "Romans 8:28"]);
    expect(quick("Verse 12?", ["Explain Isaiah 53."])[0]).toBe("Isaiah 53:12");
  });
});

describe("curated topic index (pending theological review)", () => {
  it("is marked pending review and every passage exists in the BSB", () => {
    expect(TOPIC_INDEX_STATUS.status).toBe("pending-review");
    expect(TOPIC_INDEX_STATUS.approvedBy).toBeNull();
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
    const bad = TOPICS.flatMap((t) => t.passages.filter((p) => !getPassage(parseReference(p) ?? { bookId: "", chapter: 0 }).length).map((p) => `${t.id}: ${p}`));
    expect(bad).toEqual([]);
    // A passage never starts or ends on a verse number the BSB leaves without text (e.g. Matthew 17:21).
    const edge = TOPICS.flatMap((t) =>
      t.passages
        .filter((p) => {
          const r = parseReference(p)!;
          return (r.verseStart !== undefined && versesWithoutText(r.bookId, r.chapter).includes(r.verseStart)) || (r.verseEnd !== undefined && versesWithoutText(r.bookId, r.chapterEnd ?? r.chapter).includes(r.verseEnd));
        })
        .map((p) => `${t.id}: ${p}`),
    );
    expect(edge).toEqual([]);
    expect(TOPICS.filter((t) => t.group === "Book overview")).toHaveLength(66);
  });
  it("matches named doctrines and passages; common words alone match nothing", () => {
    expect(matchTopics("Can you walk me through the Shema?")[0]!.topic.id).toBe("np-shema");
    expect(matchTopics("What is propitiation?")[0]!.topic.id).toBe("christ-propitiation");
    expect(matchTopics("Tell me something", 3)).toEqual([]);
    expect(matchTopics("words", 3)).toEqual([]);
  });
  it("retrieval still answers questions outside the index, from all 66 books", () => {
    const r = retrieveScripture("What happened to Eglon king of Moab?", { depth: "standard", areas: ["scripture"], useTopics: false });
    expect(r.references.some((x) => x.startsWith("Judges 3"))).toBe(true);
  });
});

describe("original-language words", () => {
  it("typed transliterations and near spellings resolve to verified lexical entries", () => {
    expect(entriesForWord("tetelestai")[0]!.strong).toBe("G5055");
    expect(entriesForWord("hesed")[0]!.strong).toBe("H2617");
    expect(entriesForWord("chesed")[0]!.strong).toBe("H2617");
    expect(entriesForWord("paraclete")[0]!.strong).toBe("G3875");
    expect(entriesForGloss("repentance")[0]!.strong).toBe("G3341");
  });
  it("a language question gets the verified words of a verse where the word occurs", () => {
    const r = retrieveScripture("What does tetelestai mean?", { depth: "deep", areas: ["languages"] });
    expect(r.references.some((x) => x.startsWith("John 19"))).toBe(true);
    expect(r.words.some((w) => w.strong.startsWith("G5055"))).toBe(true);
  });
});

describe("budget", () => {
  it("never exceeds the verse or passage limits at any depth", () => {
    for (const depth of ["quick", "standard", "deep"] as const) {
      for (const q of ["Explain Psalm 119 and Genesis 1–3 and Isaiah 40–55", "What does the Bible say about grief, anxiety, fear and loneliness?", "Tell me about Abraham, Moses, David and Elijah."]) {
        const r = retrieveScripture(q, { depth, areas: ["scripture", "personal"] });
        const verses = r.passages.reduce((n, p) => n + getPassage(parseReference(p.reference)!).length, 0);
        expect(verses).toBeLessThanOrEqual(RETRIEVAL_LIMITS[depth].verses);
        expect(r.passages.length).toBeLessThanOrEqual(RETRIEVAL_LIMITS[depth].passages);
      }
    }
  });
});

describe("routing with the app's data", () => {
  it("adds the area a clearly named topic needs, and languages for a named original-language word", async () => {
    const { routeWithData } = await import("@/server/services/biblical-ai-routing");
    expect(routeWithData("What does the Bible say about anger?").areas).toContain("personal");
    expect(routeWithData("wat does hallelujah mean").areas).toContain("languages");
    expect(routeWithData("What does 'ezer kenegdo' mean in Genesis 2?").areas).toContain("languages");
    // Names and English words that collide with a transliteration don't add languages.
    expect(routeWithData("Who was Antipas in Revelation 2?").areas).not.toContain("languages");
    expect(routeWithData("I spend too long on my phone. What does the Bible say about self-control?").areas).not.toContain("languages");
    // It only adds: the learned router's areas are kept.
    const { routeQuestion } = await import("@/lib/biblical-ai/routing");
    for (const q of ["Is the Bible legit?", "Explain Romans 8:28", "Who were the Pharisees?"]) {
      for (const a of routeQuestion(q).areas) expect(routeWithData(q).areas).toContain(a);
    }
  });
});

describe("the theological review package", () => {
  it("docs/biblical-ai/TOPIC_INDEX_REVIEW.md lists every topic and passage the app uses", async () => {
    const { readFileSync } = await import("node:fs");
    const doc = readFileSync(`${process.cwd()}/docs/biblical-ai/TOPIC_INDEX_REVIEW.md`, "utf8");
    expect(doc).toMatch(/Status: PENDING-REVIEW/);
    const missing = TOPICS.filter((t) => !doc.includes(`\`${t.id}\``) || !doc.includes(t.passages.join("; ")));
    expect(missing.map((t) => t.id)).toEqual([]);
  });
});

describe("original-language retrieval, second round", () => {
  it("finds every occurrence of an entry the concordance splits by letter (H2617A/B), and the word asked about is never cut", async () => {
    const { occurrencesOfBase } = await import("@/server/bible/original-languages");
    expect(occurrencesOfBase("H2617").total).toBeGreaterThan(200);
    const r = retrieveScripture("What does the Hebrew word hesed mean?", { depth: "deep", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("H2617"))).toBe(true);
    const g = retrieveScripture("What is the Greek word for repentance and what does it imply?", { depth: "deep", areas: ["languages"] });
    expect(g.words.some((w) => w.strong.startsWith("G3340") || w.strong.startsWith("G3341"))).toBe(true);
  });
  it("a passage with the word twice close together is taken whole (John 19:28 and 19:30)", () => {
    const r = retrieveScripture("What does tetelestai mean?", { depth: "deep", areas: ["languages"] });
    expect(r.references.some((x) => /^John 19:2\d–(?:3\d)/.test(x) || x === "John 19:30" || /^John 19:28–31/.test(x))).toBe(true);
  });
  it("Aramaic questions reach Aramaic words, including New Testament Aramaic named in a definition (Abba)", () => {
    const r = retrieveScripture("What Aramaic word did Jesus use for father?", { depth: "standard", areas: ["languages"] });
    expect(r.words.some((w) => /^G0005|^H0002/.test(w.strong))).toBe(true);
  });
  it("a quick language question gets a small amount of verified data; other quick questions get none", () => {
    expect(retrieveScripture("What does shalom mean?", { depth: "quick", areas: ["languages"] }).words.length).toBeGreaterThan(0);
    expect(retrieveScripture("What does shalom mean?", { depth: "quick", areas: ["languages"] }).words.length).toBeLessThanOrEqual(RETRIEVAL_LIMITS.quick.words);
    expect(retrieveScripture("What does the Bible say about forgiveness?", { depth: "quick", areas: ["doctrine"] }).words).toEqual([]);
  });
});

describe("spelling and transliterations", () => {
  it("corrects clear misspellings for retrieval only, and leaves real words, book abbreviations and original-language words alone", async () => {
    const { correctSpelling } = await import("@/server/bible/spelling");
    expect(correctSpelling("is the trinty actually real")).toBe("is the trinity actually real");
    expect(correctSpelling("Is devorce ever allowed?")).toBe("Is divorce ever allowed?");
    expect(correctSpelling("Pharoah hardened his heart")).toBe("Pharaoh hardened his heart");
    expect(correctSpelling("I have anxeity")).toBe("I have anxiety");
    for (const keep of ["explain the beatitudes", "what does agape mean", "Read 1 Thess 4:13", "what does hesed mean", "Explain Romans 8 please"]) expect(correctSpelling(keep)).toBe(keep);
    // The misspelled question still retrieves its passages.
    expect(retrieveScripture("is the trinty in the bible", { depth: "standard", areas: ["doctrine"] }).references.some((r) => r.startsWith("Matthew 28"))).toBe(true);
  });
  it("routes known transliterations to languages without a cue word, and the divine name; English words that collide do not", async () => {
    const { routeWithData } = await import("@/server/services/biblical-ai-routing");
    expect(routeWithData("Thoughts on hevel and futility in Solomon").areas).toContain("languages");
    expect(routeWithData("Why is LORD in capitals in my Bible?").areas).toContain("languages");
    expect(routeWithData("Should a reader pause at Selah?").areas).toContain("languages");
    expect(routeWithData("I spend too long on my phone. What does the Bible say about self-control?").areas).not.toContain("languages");
  });
});

describe("original-language retrieval, third round", () => {
  it("words the lexicon tags as names but which are terms (Sheol, Gehenna, the divine name) are retrieved; people and places only when a name is asked about", async () => {
    const { isPersonOrPlaceName } = await import("@/server/bible/original-languages");
    expect(isPersonOrPlaceName("H7585")).toBe(false); // "hell: Sheol"
    expect(isPersonOrPlaceName("G1067")).toBe(false); // Gehenna (a term)
    expect(isPersonOrPlaceName("H3068")).toBe(false); // the divine name
    expect(isPersonOrPlaceName("G4074")).toBe(true); // Peter
    const r = retrieveScripture("Is Gehenna the same place as Sheol?", { depth: "deep", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("H7585"))).toBe(true);
    expect(r.words.some((w) => w.strong.startsWith("G1067"))).toBe(true);
  });
  it("an English spelling the lexicon gives only as a sense (Tartarus) and the divine name's spellings resolve", () => {
    expect(entriesForWord("tartarus").map((e) => e.strong)).toContain("G5020");
    expect(entriesForWord("Yahweh").map((e) => e.strong)).toEqual(["H3068"]);
    const r = retrieveScripture("Why do some old translations print Jehovah?", { depth: "standard", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("H3068"))).toBe(true);
  });
  it("a word that is its own entry's spelling comes before a look-alike form of another word (Selah, not 'to forgive')", () => {
    expect(entriesForWord("selah")[0]?.strong).toBe("H5542");
    const r = retrieveScripture("Selah?", { depth: "quick", areas: ["languages"] });
    expect(r.words[0]?.strong.startsWith("H5542")).toBe(true);
  });
  it("a short follow-up keeps the word the earlier question asked about", () => {
    const r = retrieveScripture("is it used anywhere else?", { depth: "standard", areas: ["languages"], previous: ["What does the Greek word logos mean?"] });
    expect(r.words.some((w) => w.strong.startsWith("G3056"))).toBe(true);
  });
});

describe("original-language retrieval, fourth round: English words, word families, words in a named verse", () => {
  it("maps an English word to the entries it translates, from the BSB and the tagged text", async () => {
    const { entriesForEnglish } = await import("@/server/bible/original-terms");
    expect(entriesForEnglish("repent", "G")[0]).toBe("G3340");
    expect(entriesForEnglish("atonement", "H")[0]).toBe("H3722");
    expect(entriesForEnglish("covenant", "H")[0]).toBe("H1285");
    const r = retrieveScripture("Which Hebrew word is translated 'atonement' in Leviticus?", { depth: "standard", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("H3722"))).toBe(true);
    // Two words asked about in one question: both are looked up.
    const two = retrieveScripture("Is the Hebrew word for covenant related to the word for cutting?", { depth: "standard", areas: ["languages"] });
    expect(two.words.some((w) => w.strong.startsWith("H1285"))).toBe(true);
    expect(two.words.some((w) => w.strong.startsWith("H3772"))).toBe(true);
  });
  it("finds a word's family in the lexicons: the Greek root and its derivatives, Hebrew origins the lexicon cites, same Hebrew consonants", async () => {
    const { wordFamily } = await import("@/server/bible/original-languages");
    expect(wordFamily("G3341")).toContain("G3340"); // metanoia → metanoeō
    expect(wordFamily("G2435")).toEqual(expect.arrayContaining(["G2433", "G2434"])); // hilastērios → hilaskomai, hilasmos
    expect(wordFamily("G0239")).toEqual(expect.arrayContaining(["H1984", "H3050"])); // hallelujah → halal, Yah
    expect(wordFamily("H5828")).toContain("H5826"); // ezer → azar
    expect(wordFamily("H6666")).toContain("H6664"); // tsedaqah → tsedeq (feminine ending)
    // A personal name that happens to share the spelling of a cited Hebrew word is not given as an origin.
    expect(wordFamily("G5614")).not.toContain("H1954");
    const r = retrieveScripture("Where does the word hallelujah come from?", { depth: "standard", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("H1984"))).toBe(true);
  });
  it("a word or phrase quoted from a named passage comes with its parsing, and a book name is never looked up as a word", () => {
    const r = retrieveScripture("In Daniel 7, what is the Aramaic behind 'son of man'?", { depth: "deep", areas: ["languages"] });
    expect(r.words.some((w) => /^H(?:1247|0606)/.test(w.strong) && w.reference.startsWith("Daniel 7:13"))).toBe(true);
    const g = retrieveScripture("What's the Greek behind 'propitiation' in Romans 3:25?", { depth: "deep", areas: ["languages"] });
    expect(g.words.some((w) => w.strong.startsWith("G2435"))).toBe(true);
    expect(g.words.some((w) => w.strong.startsWith("G4514"))).toBe(false); // "Roman", from the book's name
    const t = retrieveScripture("What tense is 'was' in John 1:1?", { depth: "standard", areas: ["languages"] });
    expect(t.words[0]?.reference).toBe("John 1:1");
    expect(t.words[0]?.parsing).toMatch(/imperfect/i);
  });
});

describe("original-language retrieval, fifth round: equivalents, filtering, cues", () => {
  it("links Hebrew and Greek words the BSB renders with the same English, both ways", async () => {
    const { equivalentsAcrossLanguages } = await import("@/server/bible/original-terms");
    expect(equivalentsAcrossLanguages("H5315")).toContain("G5590"); // nephesh ↔ psychē ("soul")
    expect(equivalentsAcrossLanguages("H7307")).toContain("G4151"); // ruach ↔ pneuma ("spirit")
    const r = retrieveScripture("Is the Hebrew nephesh the same as the Greek word for soul?", { depth: "standard", areas: ["languages"] });
    expect(r.words.some((w) => w.strong.startsWith("G5590"))).toBe(true);
  });
  it("leaves out same-consonant Hebrew words whose meaning is unrelated", async () => {
    const { shareMeaning } = await import("@/server/bible/original-terms");
    expect(shareMeaning("H7356", "H7355")).toBe(true); // womb, to have compassion
    expect(shareMeaning("H7356", "H7360")).toBe(false); // womb, carrion
  });
  it("'in the original' and a choice between two renderings of a named verse are language questions", async () => {
    const { routeWithData } = await import("@/server/services/biblical-ai-routing");
    expect(routeWithData("Does 'be strong' in Joshua 1:9 mean something stronger in the original?").areas).toContain("languages");
    expect(routeWithData("Should Psalm 23:6 say 'follow me' or 'pursue me'?").areas).toContain("languages");
  });
  it("a quoted word is found in the passages retrieved when the question names none", () => {
    const r = retrieveScripture("In the Shepherd Psalm, what is the Hebrew behind 'restores'?", { depth: "standard", areas: ["languages"], suggested: ["Psalm 23:1-6"] });
    expect(r.words.some((w) => w.reference.startsWith("Psalm 23:3") && /restore/i.test(w.gloss))).toBe(true);
  });
});
