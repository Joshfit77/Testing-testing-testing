// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseReference } from "@/lib/bible/reference";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { getPassage } from "@/server/bible/text";
import { verseIds } from "@/server/bible/verse-index";
import { RETRIEVAL_LIMITS, retrieveScripture, withoutDeclined } from "@/server/services/biblical-ai-retrieval";
import * as routing from "@/server/services/biblical-ai-routing";

/**
 * Three rules of how a question's passages are put together, each written from a defect an independent review
 * confirmed, and each tested as a rule: with several inputs, in both directions (where it applies and where it must
 * not), and with questions written for these tests rather than the ones the review used.
 *   1. Words a member asks not to be told are left out of the search only when the member asks the assistant for that.
 *   2. A long passage cut to fit never takes the room of a later passage that would have been sent whole.
 *   3. The passages on testing teaching lead only when the question weighs a teacher of today.
 * The assembly tests name their passages and switch the curated topics off, so they do not depend on how a question's
 * wording is matched to topics. No question here comes from a frozen evaluation set.
 */

type Depth = "quick" | "standard" | "deep";
type Options = Partial<Parameters<typeof retrieveScripture>[1]>;

// ── 1. Words the member asks not to be told ────────────────────────────────────────────────────────────────────────

describe("an answer the member asks not to be given is left out of the search", () => {
  // [what the member wrote, words that must be gone]
  const declined: [string, string[]][] = [
    ['Please don\'t say "it gets better". How do I pray when I\'m numb?', ["it gets better"]],
    ['My brother overdosed last week. Don\'t tell me "he\'s with Jesus now", we don\'t know that.', ["with Jesus now"]],
    ['don\'t give me "let go and let God", what does surrender actually look like', ["let go and let God"]],
    ['Why do the wicked prosper? Please do not answer with "God\'s timing is perfect".', ["timing is perfect"]],
    ['Don\'t come back with "read your Bible more". I already read it daily.', ["read your Bible more"]],
    ["Kindly don't say “it was meant to be”. Was it?", ["meant to be"]],
    ['Do not tell me "you just need more faith". Why wasn\'t my mother healed?', ["need more faith"]],
    ['Don\'t give me the usual "God works in mysterious ways". Why did the tornado hit our church?', ["mysterious ways"]],
    ['What should I tell my son about death? Please don\'t give me things like "he\'s sleeping".', ["sleeping"]],
    ['I need a real answer (please don\'t say "trust God").', ["trust God"]],
    ['Just answer me, don\'t say "it depends on your tradition". Is infant baptism valid?', ["depends on your tradition"]],
    ['Like I said, don\'t give me "pray more". What practical steps help anxiety?', ["pray more"]],
    // …and "without saying", when the one asked to answer is the one not to say it.
    ['Explain suffering without saying "it builds character".', ["builds character"]],
    ['Can you answer without quoting "all things work together for good"?', ["work together"]],
    ['Help me understand hell without giving me "God is love" as a way out.', ["God is love"]],
    ['Without saying "everything happens for a reason", explain why my baby died.', ["happens for a reason"]],
  ];
  it.each(declined)("%s", (asked, gone) => {
    const out = withoutDeclined(asked);
    for (const words of gone) expect(out).not.toContain(words);
    // Only the quotation goes: every other word of the question is still there, in order.
    const rest = asked.split(/["“”]/).filter((_, i) => i % 2 === 0);
    for (const part of rest) expect(out).toContain(part.trim());
  });

  it("takes out only the quotation, marks and all", () => {
    expect(withoutDeclined('Pls don\'t say "it could be worse". How do I lament?')).toBe("Pls don't say . How do I lament?");
    expect(withoutDeclined("Don’t say “God needed him more.” Why do children die?")).toBe("Don’t say  Why do children die?");
  });

  it("several answers declined in a row go together when they are joined by a comma, “or” or “and”", () => {
    const out = withoutDeclined("Please don't just say “trust the process”, “let it go” or “move on”. What does lament look like?");
    expect(out).toBe("Please don't just say ,  or . What does lament look like?");
    const two = withoutDeclined('I lost my job. Don\'t just tell me "God will provide", and don\'t say "count your blessings".');
    expect(two).not.toContain("God will provide");
    expect(two).not.toContain("count your blessings");
    // A quotation further on that is not joined to them is the member's own subject.
    const later = withoutDeclined('Don\'t tell me "time heals". What does "weeping may endure for a night" mean?');
    expect(later).not.toContain("time heals");
    expect(later).toContain('"weeping may endure for a night"');
  });

  it("single quotation marks are read as quotations, apostrophes are not", () => {
    expect(withoutDeclined("Please don't say 'God has a plan'. Why did my son die?")).toBe("Please don't say . Why did my son die?");
    expect(withoutDeclined("Don't tell me 'it's God's will'. I can't hear that again.")).not.toContain("God's will");
    expect(withoutDeclined("Why her? Don't say 'everything happens for a reason' or 'time heals'.")).toBe("Why her? Don't say  or .");
    for (const asked of [
      // An apostrophe that begins a word, not a quotation.
      "Don't tell me 'cause I already know, but what does 'tongues' mean in Acts 2?",
      "Please don't give me 'til Sunday to decide - is 'once saved always saved' true?",
      // An opening mark that is never closed before the next one.
      "Don't tell me 'God has a plan. What does 'all things' mean in Romans 8:28?",
    ]) {
      expect(withoutDeclined(asked), asked).toBe(asked);
    }
  });
});

describe("a quotation the member is asking about stays in the question", () => {
  const kept: string[] = [
    // A plain "not" or "doesn't" is not a request.
    'Why doesn\'t Genesis say "apple" anywhere?',
    'Is it a sin to not say "bless you" when someone sneezes?',
    'Why did God not tell Abraham "it\'s only a test"?',
    'Our pastor doesn\'t say "sin" anymore, only "brokenness". Is that a problem?',
    'The verse does not say "money is the root of all evil", right?',
    // Someone else is the one not saying it.
    'In our liturgy we do not say "Alleluia" in Lent. Why?',
    'The elders decided we don\'t quote "The Shack" in sermons. Good call?',
    'Is it okay that I don\'t say "amen" out loud?',
    "People quote 'judge not' but don't quote 'go and sin no more'. Why?",
    // Words passed on from Scripture, a teacher or anyone else.
    'In Jeremiah 1:7 God says, Do not say "I am only a child". What does that teach about calling?',
    'Jesus said to them, do not say "there are yet four months". What harvest is that?',
    'Proverbs says: do not say "I\'ll do to him as he has done to me". How do I live that with my ex?',
    'Ecclesiastes 7:10 - do not say "why were the old days better" - what does that mean for nostalgia?',
    'I told my friend, don\'t say "Jesus" as a swear word. Was I too harsh?',
    'She texted, don\'t tell me "it\'s fine" when it isn\'t. How do I rebuild trust with my daughter?',
    'He shouted, don\'t say "sorry" unless you mean it. Was he right about repentance?',
    'My friend said please don\'t quote "Leviticus" at me. How do I talk with him about holiness?',
    'My dad yelled please don\'t say "hell" at the table. Is "hell" a swear word?',
    'Our youth leader says please don\'t say "OMG". Is that taking the Lord\'s name in vain?',
    // The quotation is what the sentence goes on to speak about.
    "Please don't say 'judge not' applies here - does it? What does 'judge not' mean?",
    // "Without saying" where the one not saying it is someone in the question.
    'Can a person be saved without saying "Jesus is Lord" out loud?',
    'She left without telling me "goodbye". How do I forgive her?',
    'Explain why Jesus left without saying "goodbye" to the crowds in John 6. What is "the bread of life"?',
    // Not a request at all.
    'What does "do not say in your heart" mean in Deuteronomy 9:4?',
    'Is "don\'t tell me what to do" a sinful attitude?',
    'What did Jesus mean by "do not give dogs what is holy"?',
    'Ecclesiastes 5:6 — do not tell the messenger "it was a mistake". What vow is that about?',
    // The mark must open a quotation: straight after the request, after a space.
    'Please don\'t say it like "that" is all there is to it. What is repentance?',
  ];
  it.each(kept)("%s", (asked) => {
    expect(withoutDeclined(asked)).toBe(asked);
  });

  it("the search still gets those words", () => {
    // With the words left in, a named verse inside the quotation is still found…
    const asked = 'Why does my pastor not quote "Romans 9:13" when he preaches on God\'s love?';
    expect(retrieveScripture(asked, { depth: "quick", areas: ["scripture"], useTopics: false, useAnnotated: false }).references).toContain("Romans 9:13");
    // …and one the member declines is not sent because of the quotation.
    const refused = 'Please don\'t quote "Romans 9:13" at me. Why does God feel far away?';
    expect(retrieveScripture(refused, { depth: "quick", areas: ["scripture"], useTopics: false, useAnnotated: false }).references).not.toContain("Romans 9:13");
  });
});

// ── 2. A long passage cut to fit ───────────────────────────────────────────────────────────────────────────────────

/** What is sent, with where each passage came from (one source for every passage). */
const retrieve = (question: string, options: Parameters<typeof retrieveScripture>[1]) => {
  const out = retrieveScripture(question, options);
  return { ...out, sources: out.sources ?? [] };
};
const run = (question: string, depth: Depth, extra: Options = {}) => retrieve(question, { depth, areas: ["scripture"], useTopics: false, useAnnotated: false, ...extra });
const idsOf = (reference: string) => {
  const ref = parseReference(reference);
  return ref ? verseIds(ref) : [];
};
/** The passages sent that lie inside `within`, as verse counts. */
const partsOf = (references: string[], within: string) => {
  const all = new Set(idsOf(within));
  return references.map(idsOf).filter((ids) => ids.length > 0 && ids.every((n) => all.has(n)));
};
/** Every limit of the depth, no verse twice, labels that are the verses sent, and a source for every passage. */
function expectWithinLimits(out: ReturnType<typeof run>, depth: Depth) {
  const lim = RETRIEVAL_LIMITS[depth];
  const all = [...out.passages, ...out.crossReferences];
  const ids = all.flatMap((p) => idsOf(p.reference));
  expect(ids.length).toBeLessThanOrEqual(lim.verses);
  expect(new Set(ids).size).toBe(ids.length);
  expect(out.passages.length).toBeLessThanOrEqual(lim.passages);
  expect(out.sources.length).toBe(out.passages.length);
  for (const p of out.passages) {
    const ref = parseReference(p.reference);
    expect(ref, p.reference).not.toBeNull();
    const verses = getPassage(ref!);
    expect(verses.length, p.reference).toBeGreaterThan(0);
    expect(verses.length, p.reference).toBeLessThanOrEqual(lim.perPassage);
    expect(p.text, p.reference).toBe(verses.map((v) => v.text).join(" "));
  }
}

describe("a long passage is cut into the room that later passages do not need", () => {
  it("a verse the member named after two long chapters is still sent, and the second chapter is cut to make room", () => {
    for (const [question, short, cutChapter] of [
      ["Compare Ruth 1 and Ruth 2 with Matthew 1:5 for me", "Matthew 1:5", "Ruth 2"],
      ["Read Luke 15 and Luke 16 with 1 John 1:9", "1 John 1:9", "Luke 16"],
      ["Walk me through Exodus 14 and Exodus 15 and then Psalm 106:7-12", "Psalm 106:7–12", "Exodus 15"],
    ] as const) {
      const out = run(question, "quick");
      expectWithinLimits(out, "quick");
      expect(out.references, question).toContain(short);
      const cut = partsOf(out.references, cutChapter);
      expect(cut.length, question).toBe(1);
      expect(cut[0]!.length, question).toBeGreaterThanOrEqual(4);
      expect(cut[0]!.length, question).toBeLessThan(16);
      expect(out.sources.every((s) => s === "named"), question).toBe(true);
    }
  });

  it("short passages the planner chose keep their room: the long one before them gets what is left", () => {
    // Isaiah 40:1–16 fills 16 of the 30 verses; Isaiah 43:1–21 would be cut to the other 14, but Psalm 23 (6) and
    // John 10:11 (1) would have been sent whole, so it gets 7.
    const out = run("Who is the Lord to his people?", "quick", { suggested: ["Isaiah 40:1-16", "Isaiah 43:1-21", "Psalm 23", "John 10:11"] });
    expectWithinLimits(out, "quick");
    expect(out.references).toContain("Isaiah 40:1–16");
    expect(out.references).toContain("Psalm 23");
    expect(out.references).toContain("John 10:11");
    const cut = partsOf(out.references, "Isaiah 43:1-21");
    expect(cut.map((ids) => ids.length)).toEqual([7]);
    expect(out.passages.flatMap((p) => idsOf(p.reference)).length).toBe(30);
    expect(out.sources).toEqual(["suggested", "suggested", "suggested", "suggested"]);
  });

  it("with nothing left for it, the long passage is passed over and every short one is sent whole", () => {
    // After Psalm 119:1–16, the three short psalms need all 14 verses left.
    const out = run("What do the psalms say about God's word and care?", "quick", { suggested: ["Psalm 119:1-16", "Psalm 119:17-40", "Psalm 23", "Psalm 1", "Psalm 117"] });
    expectWithinLimits(out, "quick");
    expect(out.references).toEqual(["Psalm 119:1–16", "Psalm 23", "Psalm 1", "Psalm 117"]);
    expect(partsOf(out.references, "Psalm 119:17-40")).toEqual([]);
  });

  it("a longer passage of the planner's keeps its room too, while at least four verses are left for the cut", () => {
    // Matthew 7:1–10 (10 verses) would have been sent whole after Matthew 5:1–16: Matthew 6:1–18 gets the 4 left.
    const out = run("What did Jesus teach his disciples?", "quick", { suggested: ["Matthew 5:1-16", "Matthew 6:1-18", "Matthew 7:1-10"] });
    expectWithinLimits(out, "quick");
    expect(out.references).toContain("Matthew 5:1–16");
    expect(out.references).toContain("Matthew 7:1–10");
    expect(partsOf(out.references, "Matthew 6:1-18").map((ids) => ids.length)).toEqual([4]);
  });

  it("…and gives it up when the cut would otherwise be too small to send: the earlier passage is the more important", () => {
    // Matthew 7:1–12 (12 verses) would leave 2: the part of Matthew 6:1–18 sent in its place is longer than it.
    const out = run("What did Jesus teach his disciples?", "quick", { suggested: ["Matthew 5:1-16", "Matthew 6:1-18", "Matthew 7:1-12"] });
    expectWithinLimits(out, "quick");
    expect(partsOf(out.references, "Matthew 6:1-18").map((ids) => ids.length)).toEqual([14]);
    expect(partsOf(out.references, "Matthew 7:1-12")).toEqual([]);
    // A passage the member named never gives its room up, however long: the planner's long passage is passed over.
    const named = run("How does Matthew 7:1-12 fit with the rest?", "quick", { suggested: ["Matthew 5:1-16", "Matthew 6:1-18"] });
    expectWithinLimits(named, "quick");
    expect(named.references).toContain("Matthew 7:1–12");
    expect(named.references).toContain("Matthew 5:1–16");
    expect(partsOf(named.references, "Matthew 6:1-18")).toEqual([]);
  });

  it("what counts as short follows the depth: at most half of what one passage may have", () => {
    // Deep: 24 verses a passage, so Psalm 34:1–12 is short and keeps its room; Psalm 119:97–128 has 2 left and is passed over.
    const suggested = ["Psalm 119:1-24", "Psalm 119:25-48", "Psalm 119:49-72", "Psalm 119:73-86", "Psalm 119:97-128", "Psalm 34:1-12"];
    const out = run("What do the psalms say about God's word?", "deep", { suggested });
    expectWithinLimits(out, "deep");
    expect(out.references).toContain("Psalm 34:1–12");
    expect(partsOf(out.references, "Psalm 119:97-128")).toEqual([]);
  });

  it("the cut is taken from verses not yet sent, and fills the room it has", () => {
    // What is sent of the chapter the member named, then a passage of the planner's that starts inside it and runs on.
    const question = "What does Hebrews 11 mean alongside John 11:35?";
    const first = run(question, "quick");
    const sent = new Set(first.passages.filter((_, i) => first.sources[i] === "named").flatMap((p) => idsOf(p.reference)));
    const chapter = idsOf("Hebrews 11");
    const last = Math.max(...chapter.filter((n) => sent.has(n)));
    const from = chapter.indexOf(last) + 1 - 2;
    // Only meaningful while the chapter has twenty more verses after the part sent.
    expect(chapter.length - from).toBeGreaterThanOrEqual(22);
    const room = RETRIEVAL_LIMITS.quick.verses - sent.size;
    expect(room).toBeGreaterThanOrEqual(4);
    const out = run(question, "quick", { suggested: [`Hebrews 11:${from + 1}-${from + 22}`] });
    expectWithinLimits(out, "quick");
    const added = out.passages.filter((_, i) => out.sources[i] === "suggested").flatMap((p) => idsOf(p.reference));
    expect(added.length).toBe(room);
    expect(added.some((n) => sent.has(n))).toBe(false);
    expect(out.passages.flatMap((p) => idsOf(p.reference)).length).toBe(RETRIEVAL_LIMITS.quick.verses);
  });

  it("a passage that overlaps one already sent gives the verses it adds, as it did before any cutting", () => {
    // The planner's passage starts inside the sixteen verses sent of the chapter and runs six verses past them.
    const question = "What does Hebrews 11 mean?";
    const first = run(question, "quick");
    const sent = new Set(first.passages.filter((_, i) => first.sources[i] === "named").flatMap((p) => idsOf(p.reference)));
    const chapter = idsOf("Hebrews 11");
    const last = chapter.indexOf(Math.max(...chapter.filter((n) => sent.has(n)))) + 1;
    expect(chapter.length - last).toBeGreaterThanOrEqual(6);
    const out = run(question, "quick", { suggested: [`Hebrews 11:${last - 11}-${last + 6}`, "Romans 4:20-21"] });
    expectWithinLimits(out, "quick");
    const beyond = chapter.slice(last, last + 6);
    const got = new Set(out.passages.flatMap((p) => idsOf(p.reference)));
    expect(beyond.filter((n) => got.has(n)).length).toBeGreaterThanOrEqual(4);
    expect(out.references).toContain("Romans 4:20–21");
  });

  it("a passage that fits is sent whole, exactly as named", () => {
    const out = run("Explain Psalm 130 to me", "standard", { suggested: ["Psalm 32:1-5", "2 Samuel 12:1-15", "1 John 1:9"] });
    expectWithinLimits(out, "standard");
    expect(out.references.slice(0, 4)).toEqual(["Psalm 130", "Psalm 32:1–5", "2 Samuel 12:1–15", "1 John 1:9"]);
    expect(out.sources.slice(0, 4)).toEqual(["named", "suggested", "suggested", "suggested"]);
    // At quick depth the same four are 29 verses of 30: still whole, nothing cut.
    expect(run("Explain Psalm 130 to me", "quick", { suggested: ["Psalm 32:1-5", "2 Samuel 12:1-15", "1 John 1:9"] }).references.slice(0, 4)).toEqual(["Psalm 130", "Psalm 32:1–5", "2 Samuel 12:1–15", "1 John 1:9"]);
  });

  it("every limit holds, no verse is sent twice and every label is the text sent, whatever is named and suggested", () => {
    const cases: [string, string[]][] = [
      ["Take me through Mark 14, Mark 15 and Mark 16:1-8", ["Isaiah 53:4-6", "Psalm 22:1-18", "1 Corinthians 15:3-4", "Romans 5:6-8"]],
      ["Study Isaiah 6 and Isaiah 40 with me", ["Isaiah 6:1-13", "Revelation 4:1-11", "John 12:37-41", "Isaiah 40:27-31"]],
      ["Help me with Romans 8", ["Romans 8:28-30", "Romans 8:1-4", "Romans 8:31-39", "Romans 5:1-5"]],
      ["Jonah 1, Jonah 2, Jonah 3, Jonah 4 and Matthew 12:39-41", []],
      ["Numbers 13, Numbers 14, Deuteronomy 1:26-33 and Hebrews 3:16-19 on unbelief", []],
      ["Who is the good shepherd?", ["John 10:1-30", "Psalm 23", "Ezekiel 34:1-31", "1 Peter 5:1-4", "Hebrews 13:20-21", "Isaiah 40:11"]],
      ["Tell me about the flood", ["Genesis 6:9-22", "Genesis 7:1-24", "Genesis 8:1-22", "Genesis 9:8-17", "2 Peter 3:5-7", "Matthew 24:37-39"]],
      ["What is the new covenant?", ["Jeremiah 31:31-34", "Hebrews 8:1-13", "Luke 22:14-20", "2 Corinthians 3:4-18", "Ezekiel 36:22-32", "Hebrews 10:11-18"]],
    ];
    for (const depth of ["quick", "standard", "deep"] as const) {
      for (const [question, suggested] of cases) {
        const out = run(question, depth, suggested.length ? { suggested } : {});
        expectWithinLimits(out, depth);
        // A short passage (at most half the per-passage limit) is sent whole or not at all: never sliced.
        const short = Math.floor(RETRIEVAL_LIMITS[depth].perPassage / 2);
        const got = new Set(out.passages.flatMap((p) => idsOf(p.reference)));
        for (const s of suggested) {
          const ids = idsOf(s);
          const n = ids.filter((id) => got.has(id)).length;
          if (ids.length <= short && n > 0 && n < ids.length) {
            // Only where another passage sent holds some of its verses already.
            expect(out.references.some((r) => r !== s && idsOf(r).some((id) => ids.includes(id))), `${depth}: ${s} in ${question}`).toBe(true);
          }
        }
      }
    }
  });
});

// ── 3. The passages on testing teaching ────────────────────────────────────────────────────────────────────────────

const weighs = (question: string): boolean => (routing as unknown as { weighsTeacherOfToday: (q: string) => boolean }).weighsTeacherOfToday(question);

describe("a question that weighs a teacher of today", () => {
  it.each([
    // What a teacher, a church or a medium of today says, and whether it is so.
    "Our new pastor teaches that Christians can lose their salvation. Is he right?",
    "My priest told me I must confess to him to be forgiven. Is that what the Bible says?",
    "A YouTube preacher said the rapture will happen next year. Should I believe him?",
    "My church teaches once saved always saved. Is that true?",
    "The podcast I listen to teaches that hell isn't eternal. Is that biblical?",
    "Our elders teach that only the King James Version is God's word. Are they correct?",
    "A guest speaker at church said tithing brings a hundredfold return. Was he right?",
    "I read online that Christians shouldn't celebrate birthdays. Is that true?",
    // A verdict on the teacher or the body itself.
    "Is Steven Furtick a false teacher?",
    "Should I keep listening to John MacArthur's sermons?",
    "What do you think of Tim Keller?",
    "Is it safe to follow Beth Moore's Bible studies?",
    "Is the Seventh-day Adventist church right about the Sabbath?",
    "Can I trust the guy who runs that prophecy channel?",
    "How can I tell if a preacher is teaching the truth?",
    "A televangelist promised healing if I send money. Is that legit?",
  ])("%s", (question) => {
    expect(weighs(question)).toBe(true);
  });

  it("someone in the member's own life passing on a claim about the faith counts as well", () => {
    for (const question of [
      "My roommate says Jesus never claimed to be God. Is that true?",
      "My uncle told me baptism isn't necessary for salvation. Is he right?",
      "My sister Kayla says the rapture is next year. Is she right?",
    ]) {
      expect(weighs(question), question).toBe(true);
    }
  });
});

describe("a question that only mentions a teacher, or weighs someone else", () => {
  it.each([
    // A teacher or a church mentioned, nothing weighed.
    "My pastor is leaving our church. How do I deal with the sadness?",
    "Our pastor asked for volunteers and I'm exhausted. Is it wrong to say no?",
    "My husband is a youth minister and he said he doesn't love me anymore. Should I stay?",
    "I listen to sermons on YouTube instead of going to church. Is that ok?",
    "I want to become a pastor. Where do I start?",
    "Our church is starting a building fund. How much should I give?",
    "How do I find a good church in a new city?",
    "I watched a sermon online last night and felt convicted. How do I repent?",
    "I heard a great sermon on Psalm 23. What does 'still waters' mean?",
    "My small group is reading Romans. Any tips?",
    // The speaker is a figure of the Bible, or the source is part of the Bible.
    "What did Paul teach about spiritual gifts?",
    "Was Peter right to rebuke Jesus?",
    "Paul says women should be silent in church. Is that for today?",
    "The apostle Paul said he had a thorn in the flesh. I have chronic pain. Is that what he means?",
    "Peter's sermon in Acts 2 says repent and be baptized. Is that right?",
    "The Teacher in Ecclesiastes says everything is meaningless. Is that true?",
    "Is the book of Enoch in the Bible?",
    "What is a false prophet according to Deuteronomy 18?",
    "Was Jesus's Sermon on the Mount meant for everyone? Is that true of the Beatitudes too?",
    // Someone in the member's life saying something that is not a teaching.
    "My doctor says I need surgery. How do I trust God with it?",
    "My boss told me to lie to a client. What should I do?",
    "My husband says I spend too much time at church. Is he right?",
    "My mom says I should forgive my ex. How?",
    "My sister Kayla says I'm selfish for moving away. Is she right?",
    "My therapist suggested meditation. Is that okay for Christians?",
    // Stories, films and goods.
    "I read in a novel that angels have wings. Do they?",
    "Is it wrong to watch Harry Potter movies with my kids?",
    "The movie The Passion of the Christ made me cry. Was the crucifixion really that brutal?",
    // A question about the faith with no teacher in it.
    "Is it true that Jesus had brothers?",
    "Do I have to go to church to be a Christian?",
    "Can you explain what Calvinists believe?",
  ])("%s", (question) => {
    expect(weighs(question)).toBe(false);
  });

  it("the router's own test is as it was: it still marks questions this one does not", () => {
    for (const question of [
      "The apostle Paul said he had a thorn in the flesh. I have chronic pain. Is that what he means?",
      "Our pastor asked for volunteers and I'm exhausted. Is it wrong to say no?",
      "My husband is a youth minister and he said he doesn't love me anymore. Should I stay?",
    ]) {
      expect(routing.weighsTeaching(question), question).toBe(true);
      expect(weighs(question), question).toBe(false);
    }
  });
});

describe("the passages on testing teaching in what is sent", () => {
  const testing = (TOPICS.find((t) => t.id === "testing-teaching")?.passages ?? []).map((p) => p.replace(/-/g, "–"));
  const sent = (question: string, depth: Depth, extra: Options = {}) => retrieve(question, { depth, areas: ["scripture"], ...extra });
  const weighing = "Our new pastor teaches that Christians can lose their salvation. Is he right?";

  it("lead the curated passages when a teacher of today is weighed: one at quick depth, two at standard, three at deep", () => {
    expect(testing.length).toBeGreaterThanOrEqual(3);
    expect(sent(weighing, "quick").references[0]).toBe(testing[0]);
    expect(sent(weighing, "standard").references.slice(0, 2)).toEqual(testing.slice(0, 2));
    expect(sent(weighing, "deep").references.slice(0, 3)).toEqual(testing.slice(0, 3));
    // After a passage the member names.
    const named = sent("My church teaches once saved always saved, from John 10:28. Is that true?", "standard").references;
    expect(named[0]).toBe("John 10:28");
    expect(named.slice(1, 3)).toEqual(testing.slice(0, 2));
  });

  it("take one place, not both, when the planner chose three or more passages", () => {
    const suggested = ["Hebrews 6:4-6", "John 10:27-29", "Romans 8:38-39", "1 John 2:19"];
    for (const depth of ["standard", "deep"] as const) {
      const out = sent(weighing, depth, { suggested });
      expect(out.references, depth).toContain(testing[0]);
      expect(out.references, depth).not.toContain(testing[1]);
      // The planner's passages come first, and one place is left for a passage from the curated topics or search.
      expect(out.sources.slice(0, 4), depth).toEqual(["suggested", "suggested", "suggested", "suggested"]);
      expect(out.sources.filter((s) => s === "topic" || s === "search").length, depth).toBe(2);
    }
    // With fewer than three the planner's choice does not limit the rest, and both are sent as before.
    const two = sent(weighing, "standard", { suggested: suggested.slice(0, 2) });
    expect(two.references).toContain(testing[0]);
    expect(two.references).toContain(testing[1]);
  });

  it("do not lead for a question that only mentions a pastor, a church or what a Bible figure said", () => {
    // The router's own test marks each of these; the passages a question is given are decided more strictly.
    for (const question of [
      "The apostle Paul said he had a thorn in the flesh. I have chronic pain. Is that what he means?",
      "Our pastor asked for volunteers and I'm exhausted. Is it wrong to say no?",
      "My husband is a youth minister and he said he doesn't love me anymore. Should I stay?",
    ]) {
      for (const depth of ["quick", "standard"] as const) {
        const got = sent(question, depth).references;
        expect(got, question).not.toContain(testing[0]);
        expect(got, question).not.toContain(testing[1]);
      }
    }
  });
});
