import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { correctSpelling, correctWord, isCommonWord, isKnownWord, soundsLike, spelledAlike } from "@/server/bible/spelling";
import { verseIndex } from "@/server/bible/verse-index";
import { compileRegExpsUnoptimised, expectLatency, fresh, letters } from "../support/timing";

// The timed checks below read regular expressions compiled the way V8 compiles them in a long-running process, whatever
// the order the tests run in (tests/support/timing.ts).
compileRegExpsUnoptimised();

/**
 * The spelling correction that prepares a question for the search (spelling.ts). The Phase 5 review found two faults
 * that pulled against each other: correctly spelled everyday words were "corrected" into Bible words ("rehab" into
 * Rahab, "sodium" into Sodom, "pilates" into Pilate), and the rule written to stop that also stopped real corrections
 * ("devorse", "jelosy", "deciples"). Each rule is tested in both directions. Every input here was written for these
 * tests, apart from the review's own examples, which are marked; none comes from a frozen evaluation set.
 */

const everyday = () => readFileSync(path.join(process.cwd(), "data", "vocabulary", "everyday-english.txt"), "utf8").split("\n").filter(Boolean);

/** The first call reads the Bible and the word lists; later ones take a fraction of a millisecond. */
beforeAll(() => {
  correctSpelling("warm up the vocabulary");
}, 120_000);

describe("everyday words are never turned into Bible words", () => {
  // The review's examples.
  it.each("rehab pilates cardio barbell sodium casein trainer cremation organ karma addict alimony hookah salary makeup deload elevation".split(" "))("%s is left as typed", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  // Written for these tests: fitness, health, money, family and life on a screen.
  it.each(
    "lumbar kombucha ibuprofen hamstring smartwatch nutritionist refinance probation landlord vaping botox crossfit netflix tailgated overslept creatine legacy constructor anime venmo fortnite bestie hangry glutes macros chemo podcast".split(
      " ",
    ),
  )("%s is left as typed", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  it.each([
    "my neighbor is in rehab doing pilates and cardio",
    "Is Elevation Church sound?",
    "is cremation ok or should i be buried",
    "my hamstring cramps at night",
    "does whey bloat you",
    "is kombucha alcohol",
    "my probation officer is a believer",
    "should i refinance to tithe more",
    "i overslept and skipped my workout",
    "my bulking diet is 3500 calories",
    "i got ghosted after three dates",
    "my deadlift stalled at 405",
    "is taking creatine a sin",
    "what will my legacy be",
    "I visited Kenya on a mission trip",
    "My Fitbit says 4000 steps",
    "is a cheat meal gluttony",
    "my landlord is evicting us",
    "is ibuprofen before lifting bad",
    "we tailgated before the game",
    "is plastic surgery vanity",
    "my sponsor says take it one day at a time",
    "Is Maundy Thursday biblical?",
  ])("a correctly spelled question is not changed: %s", (q) => {
    expect(correctSpelling(q)).toBe(q);
  });

  it("the everyday word list is there, in the form the code reads", () => {
    const words = everyday();
    expect(words.length).toBeGreaterThan(30_000);
    expect(words.every((w) => /^[a-z]+$/.test(w))).toBe(true);
    expect(new Set(words).size).toBe(words.length);
    for (const w of ["rehab", "sodium", "trainer", "salary", "karma", "lumbar"]) expect(words).toContain(w);
  });

  it("no word of the everyday list becomes a different-sounding word", () => {
    // What still changes is another country's spelling of a word the Bible has ("favour" → "favor").
    const changed = everyday().flatMap((w) => {
      const c = correctWord(w);
      return c ? [[w, c] as const] : [];
    });
    expect(changed.length).toBeLessThan(200);
    expect(changed.filter(([w, c]) => !soundsLike(w, c))).toEqual([]);
  });

  it("a misspelling is never corrected into a word that is only an everyday word", () => {
    // "salery" has no word of the Bible near it: it stays, and is not made into "salary".
    for (const w of ["salery", "kombuca", "ibuprofin", "smartwach", "nutritionest"]) {
      const c = correctWord(w);
      if (c !== null) expect(verseIndex().words.has(c) || isKnownWord(c)).toBe(true);
      expect(["salary", "kombucha", "ibuprofen", "smartwatch", "nutritionist"]).not.toContain(c);
    }
  });
});

describe("one changed letter", () => {
  it.each([
    // Corrections that worked before the review and must keep working.
    ["trinty", "trinity"],
    ["devorce", "divorce"],
    ["pharoah", "pharaoh"],
    ["habbakuk", "habakkuk"],
    ["phillipians", "philippians"],
    ["ressurection", "resurrection"],
    // Written for these tests.
    ["propitation", "propitiation"],
    ["envey", "envy"],
    ["incarnaton", "incarnation"],
    ["prayrs", "prayers"],
    ["patince", "patience"],
    ["marrage", "marriage"],
    ["ezekial", "ezekiel"],
    ["issac", "isaac"],
    ["christain", "christian"],
    ["athiest", "atheist"],
    ["sabath", "sabbath"],
    ["greif", "grief"],
    ["adultry", "adultery"],
    ["rightousness", "righteousness"],
    ["beleif", "belief"],
    ["recieve", "receive"],
    ["sanctifcation", "sanctification"],
    ["condemed", "condemned"],
    ["gossup", "gossip"],
    ["idoltry", "idolatry"],
    ["repentence", "repentance"],
  ])("%s → %s", (typed, right) => {
    expect(correctWord(typed)).toBe(right);
  });
});

describe("two changed letters, when the word still sounds the same", () => {
  it.each([
    // The corrections the review found had been lost.
    ["devorse", "divorce"],
    ["jelosy", "jealousy"],
    ["glutany", "gluttony"],
    ["deciples", "disciples"],
    ["blasfemy", "blasphemy"],
    ["greatful", "grateful"],
    ["comunian", "communion"],
    ["alchahol", "alcohol"],
    ["babtisim", "baptism"],
    ["bleive", "believe"],
    ["aethist", "atheist"],
    ["wizdum", "wisdom"],
    ["lepracy", "leprosy"],
    ["doctren", "doctrine"],
    ["appostel", "apostle"],
    ["hipocrit", "hypocrite"],
    // Written for these tests.
    ["nazerath", "nazareth"],
    ["jeruselem", "jerusalem"],
    ["bethlaham", "bethlehem"],
    ["galalee", "galilee"],
    ["samaratan", "samaritan"],
    ["forgivness", "forgiveness"],
    ["temtation", "temptation"],
    ["methusala", "methuselah"],
    ["zacheus", "zacchaeus"],
    ["predestinaton", "predestination"],
  ])("%s → %s", (typed, right) => {
    expect(correctWord(typed)).toBe(right);
  });

  it.each([
    // Two letters from a word of the Bible, but a different sound: not that word.
    ["tripaty", "trinity"],
    ["covemart", "covenant"],
    ["baptirl", "baptism"],
    ["gosmet", "gospel"],
    ["prokret", "prophet"],
    ["pentecork", "pentecost"],
    ["tabermable", "tabernacle"],
    ["sacrimise", "sacrifice"],
    ["dawkins", "dawns"],
    ["hitchens", "hatches"],
  ])("%s is not %s", (typed, near) => {
    expect(spelledAlike(typed, near)).toBe(false);
    expect(correctWord(typed)).toBeNull();
  });

  it("measures likeness by letters and by sound", () => {
    expect(soundsLike("habbakuk", "habakkuk")).toBe(true);
    expect(soundsLike("devorse", "divorce")).toBe(true);
    expect(soundsLike("narcan", "nathan")).toBe(false);
    expect(soundsLike("canada", "canaan")).toBe(false);
    expect(spelledAlike("magdelene", "magdalene")).toBe(true);
    expect(spelledAlike("spirt", "spirit")).toBe(true);
    expect(spelledAlike("canada", "canaan")).toBe(false);
    expect(spelledAlike("legacy", "leafy")).toBe(false);
    // A short word is too easily one letter from another.
    expect(spelledAlike("lot", "lots")).toBe(false);
  });

  it("every correction is a word spelled like the typed one", () => {
    const typed = "trinty devorse jelosy glutany deciples blasfemy greatful comunian alchahol babtisim bleive aethist wizdum lepracy doctren appostel hipocrit nazerath jeruselem galalee forgivness temtation propitation incarnaton rightousness".split(" ");
    for (const w of typed) {
      const c = correctWord(w);
      expect(c).not.toBeNull();
      expect(spelledAlike(w, c!)).toBe(true);
    }
  });
});

describe("the closest word is chosen first, then judged", () => {
  it("a word is corrected to its closest word or not at all, never to the next closest", () => {
    // The review's example: "neibor" had become "Nebo".
    expect(correctWord("neibor")).toBe("neighbor");
    expect(correctSpelling("is the neibor in Luke 10 my enemy")).toBe("is the neighbor in Luke 10 my enemy");
    for (const w of ["neibor", "nieghbor", "naybor", "neihbor"]) expect(correctWord(w)).not.toBe("nebo");
  });

  it("of two words as close, the one that sounds the same wins", () => {
    expect(correctWord("barabas")).toBe("barabbas");
  });
});

describe("a word typed with a capital in the middle of a sentence is a name", () => {
  it.each([
    ["Is Pharoah in Exodus?", "Is Pharaoh in Exodus?"],
    ["Was king Soloman wise?", "Was king Solomon wise?"],
    ["Did Jesus grow up in Nazerath?", "Did Jesus grow up in Nazareth?"],
    ["Who was Queen Jezabel?", "Who was Queen Jezebel?"],
    ["Was Mary Magdelene at the tomb?", "Was Mary Magdalene at the tomb?"],
    ["Who is the Holy Spirt?", "Who is the Holy Spirit?"],
    ["What are the Ten Comandments?", "What are the Ten Commandments?"],
    ["Who was the Good Samaratin?", "Who was the Good Samaritan?"],
    ["Where is Mount Sinia?", "Where is Mount Sinai?"],
    ["Who is Archangel Micheal?", "Who is Archangel Michael?"],
    ["Who was King Hezakiah?", "Who was King Hezekiah?"],
    ["Where is the Garden of Gethsemene?", "Where is the Garden of Gethsemane?"],
    ["tell me about Abraham and Issac", "tell me about Abraham and Isaac"],
  ])("a name that sounds like the Bible's is corrected: %s", (q, fixed) => {
    expect(correctSpelling(q)).toBe(fixed);
  });

  it.each([
    "I listen to Dawkins daily",
    "My friend follows Rogan",
    "We read Hitchens in class",
    "I work out to Goggins",
    "my trainer swears by Huberman",
    "I saw Zuckerberg on the news",
  ])("a name of today is not turned into a name from the Bible: %s", (q) => {
    expect(correctSpelling(q)).toBe(q);
  });

  it("without a sentence's lower case around it a capital says nothing, and the word is corrected as any other", () => {
    expect(correctWord("goliah")).toBe("goliath");
    expect(correctWord("goliah", true)).toBeNull();
    // First word of a sentence, and Title Case.
    expect(correctSpelling("Goliah was tall")).toBe("Goliath was tall");
    expect(correctSpelling("Who Was Goliah And Why Did He Lose")).toBe("Who Was Goliath And Why Did He Lose");
  });

  it("a person of today named in the question is left exactly as typed", () => {
    // From the earlier pilot: "Jakes" had become "James".
    expect(correctSpelling("what did T.D. Jakes say about the trinty")).toBe("what did T.D. Jakes say about the trinity");
    expect(correctSpelling("Benny Hinn and the Holy Spirt")).toBe("Benny Hinn and the Holy Spirit");
    expect(correctSpelling("does Jocko Willink pray")).toBe("does Jocko Willink pray");
    expect(correctSpelling("Nabeel Qureshi converted from Islam")).toBe("Nabeel Qureshi converted from Islam");
    expect(correctSpelling("Is Peter Attia right about fasting?")).toBe("Is Peter Attia right about fasting?");
    expect(correctSpelling("my husband Bieber fan loves worship")).toBe("my husband Bieber fan loves worship");
  });
});

describe("what is left as typed whatever its spelling", () => {
  it.each(["Read Deut 6:4", "what does 1 Thess 4:13 mean", "Habak 2:4 says the just live by faith", "Summarize Phil 4:13", "Compare Matt 5:3 and Luke 6:20", "Check Ezek 37 and Dan 12", "Philem 6 is short", "Phillipians 4:13 is my verse"])(
    "a book name, an abbreviation or a word beside a number: %s",
    (q) => {
      expect(correctSpelling(q)).toBe(q);
    },
  );

  it.each("deut philem phil matt ezek obad zeph".split(" "))("the abbreviation %s is not a misspelling", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  it("a misspelled book name away from a number is corrected", () => {
    expect(correctSpelling("what does Phillipians say about joy")).toBe("what does Philippians say about joy");
    expect(correctSpelling("what does Deuteronmy say about food")).toBe("what does Deuteronomy say about food");
  });

  it.each("hesed agape shalom logos ruach pistis charis ekklesia koinonia shekinah".split(" "))("the original-language word %s stays", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  it.each("jehovah yahweh adonai elohim jireh shaddai maranatha".split(" "))("the name of God %s stays", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  it("a known word with a regular ending is that word, not another", () => {
    for (const w of ["herods", "noahs", "pastored", "mentored", "discipling", "deloading", "googled", "texted"]) expect(correctWord(w)).toBeNull();
    expect(correctSpelling("i pastored a church for ten years")).toBe("i pastored a church for ten years");
    // The same word spelled right is still a correction.
    expect(correctWord("commited")).toBe("committed");
    expect(correctWord("forgiveing")).toBe("forgiving");
    expect(correctWord("forgivenes")).toBe("forgiveness");
  });

  it("words shorter than five letters are never changed", () => {
    for (const w of ["flud", "evel", "sinn", "gode", "pray", "lust"]) expect(correctWord(w)).toBeNull();
  });
});

describe("the spelling of another English-speaking country", () => {
  it.each([
    ["saviour", "savior"],
    ["baptised", "baptized"],
    ["centre", "center"],
    ["honour", "honor"],
    ["neighbour", "neighbor"],
    ["judgement", "judgment"],
    ["worshipped", "worshiped"],
    ["counsellor", "counselor"],
    ["fulfil", "fulfill"],
    ["defence", "defense"],
  ])("%s → %s", (typed, bsb) => {
    expect(correctWord(typed)).toBe(bsb);
  });

  it.each("shoes tires wired hopped rapped scrapped canoe zeroed heroes".split(" "))("%s is a plural or a past tense, not such a spelling", (w) => {
    expect(correctWord(w)).toBeNull();
  });

  it("an ordinary sentence is not rewritten", () => {
    const q = "Does Steph Curry write verses on his shoes?";
    expect(correctSpelling(q)).toBe(q);
    expect(correctSpelling("i hopped on the treadmill and my tires were flat")).toBe("i hopped on the treadmill and my tires were flat");
  });
});

describe("the names the Bible index calls names", () => {
  it("are words the Bible writes with a capital almost always", () => {
    const { proper } = verseIndex();
    for (const w of ["jesus", "god", "lord", "christ", "moses", "paul", "mark", "jerusalem", "israel", "satan", "pharaoh", "nazareth"]) expect(proper.has(w), w).toBe(true);
  });

  it("are not words that only begin sentences, lines or titles", () => {
    const { proper, capitalised } = verseIndex();
    // The review's examples, and more of the kind.
    for (const w of ["your", "maker", "first", "king", "the", "he", "holy", "father", "then", "blessed", "woe", "behold"]) expect(proper.has(w), w).toBe(false);
    // Whether the Bible ever writes a word with a capital in the middle of a sentence is kept apart.
    for (const w of ["spirit", "holy", "father", "king"]) expect(capitalised.has(w), w).toBe(true);
  });
});

describe("what counts as a known word", () => {
  it("tells ordinary words from names", () => {
    for (const w of ["king", "white", "bell", "rehab", "grace"]) expect(isCommonWord(w), w).toBe(true);
    for (const w of ["osteen", "thompson", "zzyzx"]) expect(isCommonWord(w), w).toBe(false);
    for (const w of ["osteen", "thompson", "canada", "hesed", "trinity", "rehab"]) expect(isKnownWord(w), w).toBe(true);
    for (const w of ["zzyzx", "trinty", "devorse"]) expect(isKnownWord(w), w).toBe(false);
  });

  it("a misspelling in the routing training questions is not taken for a right spelling", () => {
    // Those questions are written as members write. "galations" must still be corrected.
    expect(correctWord("galations")).toBe("galatians");
    expect(correctWord("revalation")).toBe("revelation");
  });
});

describe("it cannot fail or stall", () => {
  it("a word that every object has is an ordinary word", () => {
    // "constructor" made the lookup of original-language words return something that is not an entry.
    for (const w of ["constructor", "prototype", "toString", "hasOwnProperty", "valueOf", "__proto__", "isPrototypeOf"]) expect(() => correctWord(w)).not.toThrow();
    expect(correctSpelling("my constructor uncle is an atheist")).toBe("my constructor uncle is an atheist");
    expect(correctSpelling("the toString of faith and the hasOwnProperty of hope")).toBe("the toString of faith and the hasOwnProperty of hope");
  });

  it("odd input comes back unchanged", () => {
    for (const q of ["", "   ", "?!", "12345", "a b c d", "ééééé ñññññ", "😀😀😀😀😀"]) expect(correctSpelling(q)).toBe(q);
  });

  it("a question takes a few milliseconds at most once the lists are read: under 5 ms on a reference-speed machine", async () => {
    const words = "trinty devorse jelosy rehab pilates Pharoah Soloman neibor creatine legacy salvaton forgivness baptisim rightousness".split(" ");
    // 400 questions never seen before, the fastest of three readings, as in tests/support/timing.ts. Each has two of the
    // misspellings above (corrected once, then remembered) and two words of letters only that no reading has used
    // before (made from a fresh number), so every reading looks up 800 unknown words: a word next to a digit is left as
    // typed without a lookup, which is why the unknown words have none. Measured at about 0.1 ms for a question never
    // seen before (December 2026; 0.02 ms once its words are remembered, so this reads the path that looks words up);
    // the limit leaves room for a busy machine, and is multiplied by the machine factor (1 on a machine at least as fast
    // as the reference, at most 2.5).
    await expectLatency(
      "correctSpelling, 400 questions",
      () => {
        const k = fresh() * 1000;
        const questions = Array.from({ length: 400 }, (_, i) => `what does the bible say about ${words[i % words.length]} and ${words[(i * 7 + 3) % words.length]} zq${letters(k + i)}vexlor mor${letters(k + i)}ning`);
        return () => {
          for (const q of questions) correctSpelling(q);
        };
      },
      5,
      400,
    );
  }, 60_000);
});
