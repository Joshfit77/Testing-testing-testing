import { beforeAll, describe, expect, it } from "vitest";
import { capitalsMarkNames, personNameSpans, startsSentence, withoutPersonNames } from "@/server/bible/person-names";
import { correctSpelling } from "@/server/bible/spelling";

/**
 * Which words of a question name a person of today (person-names.ts). The Phase 5 review found that any run of
 * capitalised words the Bible did not know was taken for a person ("Holy Spirt", "Read Deut 6:4", "Jehovah Jireh") and
 * taken out of the search, while real people whose surname is a word were missed ("Joseph Prince", "Paula White"). A
 * person is now found only where something says so. Each rule is tested in both directions: what it finds, and what
 * it must leave alone. Every question here was written for these tests; none comes from a frozen evaluation set.
 */

const names = (q: string) => personNameSpans(q).map(([a, b]) => q.slice(a, b));

/** The first question reads the Bible and the word lists; later ones take a fraction of a millisecond. */
beforeAll(() => {
  personNameSpans("Warm up the lists");
  correctSpelling("warm up the vocabulary");
}, 120_000);

describe("initials before a surname", () => {
  it.each([
    ["What did T.D. Jakes preach?", "T.D. Jakes"],
    ["I read C. S. Lewis every winter", "C. S. Lewis"],
    ["TD Jakes is on tv tonight", "TD Jakes"],
    ["CS Lewis wrote Narnia", "CS Lewis"],
    ["J. Vernon McGee taught through the Bible", "J. Vernon McGee"],
    ["I love R.C. Sproul's teaching", "R.C. Sproul's"],
    ["G.K. Chesterton wrote Orthodoxy", "G.K. Chesterton"],
    ["W.A. Criswell pastored in Dallas", "W.A. Criswell"],
    ["E.M. Bounds wrote on prayer", "E.M. Bounds"],
    ["Is JP Moreland a philosopher?", "JP Moreland"],
    // An abbreviation of the Bible before a surname the Bible does not have is still a person.
    ["Is NT Wright right about Paul?", "NT Wright"],
  ])("%s names %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  it.each([
    "Is the KJV Bible best?",
    "My NIV Study Bible fell apart",
    "ESV Reader edition",
    "BSB Translation notes",
    "The OT Law is hard",
    "NT Greek is hard",
    "The US Army has chaplains",
    "the UK Church is shrinking",
    "Is AI Preaching ok?",
    "Do TV Preachers lie?",
    "My PE Teacher prays before class",
    "What does 1 Tim 4:8 say?",
    "Read 2 Cor 5 with me",
  ])("an abbreviation is not initials: %s", (q) => {
    expect(names(q)).toEqual([]);
  });
});

describe("a title of today before a name", () => {
  it.each([
    ["I heard Pastor Rick say it", "Pastor Rick"],
    ["Pastor Rick Warren wrote it", "Pastor Rick Warren"],
    ["Bishop T.D. Jakes spoke on Sunday", "Bishop T.D. Jakes"],
    ["Dr. Tony Evans preached", "Dr. Tony Evans"],
    ["Rev. Graham spoke at the crusade", "Rev. Graham"],
    ["Reverend Al Sharpton spoke", "Reverend Al Sharpton"],
    ["Evangelist Reinhard Bonnke preached in Africa", "Evangelist Reinhard Bonnke"],
    ["Mrs. Henderson teaches the children", "Mrs. Henderson"],
    ["Mr. Rogers was kind", "Mr. Rogers"],
    ["Ms. Meyer spoke for an hour", "Ms. Meyer"],
    ["Coach Saban demands discipline", "Coach Saban"],
    ["Is Pastor Jamal a good leader?", "Pastor Jamal"],
    // Titles the church shares with the Bible count before a name the Bible does not have.
    ["I admire Mother Teresa", "Mother Teresa"],
    ["Was Saint Augustine right about grace?", "Saint Augustine"],
    ["I read Brother Lawrence on prayer", "Brother Lawrence"],
  ])("%s names %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  it.each([
    "Was King David a good father?",
    "Is the King James Bible accurate?",
    "Tell me about Queen Esther",
    "What did Apostle Paul write?",
    "Was Prophet Elijah afraid?",
    "Was Saint Peter the first Pope?",
    "Tell me about Father Abraham",
    "Who is Archangel Michael?",
    "Where is Mount Sinai?",
    "Is Lord Jesus coming soon?",
    "Did King Saul visit a witch?",
    "Was the Apostle Thomas in India?",
  ])("a rank or calling of the Bible's own people is not a title of today: %s", (q) => {
    expect(names(q)).toEqual([]);
  });
});

describe("a given name before a surname", () => {
  it.each([
    ["Is Joel Osteen a false teacher?", "Joel Osteen"],
    ["I watch Joyce Meyer every morning", "Joyce Meyer"],
    ["Charles Stanley died last year", "Charles Stanley"],
    ["I follow Priscilla Shirer", "Priscilla Shirer"],
    ["I like John Mark Comer", "John Mark Comer"],
    ["I read Corrie ten Boom", "Corrie ten Boom"],
    ["John C. Maxwell teaches leadership", "John C. Maxwell"],
    ["Is Sarah Jakes Roberts good?", "Sarah Jakes Roberts"],
    ["I read Martyn Lloyd-Jones", "Martyn Lloyd-Jones"],
    ["What did Martin Luther King Jr. say?", "Martin Luther King Jr"],
    ["I asked José Martínez about it", "José Martínez"],
    ["Is William Lane Craig convincing?", "William Lane Craig"],
    ["Allie Beth Stuckey talks about politics a lot", "Allie Beth Stuckey"],
  ])("%s names %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  // The review's misses: the surname is a word of the Bible or of everyday English.
  it.each([
    ["Does Joseph Prince teach grace?", "Joseph Prince"],
    ["Is Todd White real?", "Todd White"],
    ["I read Rob Bell in college", "Rob Bell"],
    ["Is Paula White a pastor?", "Paula White"],
    ["John Piper wrote it", "John Piper"],
    ["Billy Graham preached to millions", "Billy Graham"],
    ["Is Ken Ham right about dinosaurs?", "Ken Ham"],
    ["Dr. Michael Brown debates a lot", "Dr. Michael Brown"],
  ])("a listed surname is a surname even when it is also a word: %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  it.each([
    ["Did Paul Crouch found TBN?", "Paul Crouch"],
    ["I use Matthew Henry for study", "Matthew Henry"],
    ["David Goggins says stay hard", "David Goggins"],
    ["James Dobson taught about discipline", "James Dobson"],
  ])("after a given name from the Bible: %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  it.each([
    "Was John Mark a deserter?",
    "Was Mary Magdalene a sinner?",
    "Did Simon Peter deny him?",
    "He took Peter, James and John up the mountain",
    "Tell me about Joseph and Potiphar's wife",
    "Was Mary Mother of Jesus sinless?",
    "Who was Simon the Zealot?",
    "What did John the Baptist eat?",
    "Was Judas Iscariot forgiven?",
    "Who was Herod Antipas?",
    "Was Paul Timothy's mentor?",
  ])("two names of the Bible side by side are the Bible's own: %s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it.each([
    "Should I do the Daniel Fast?",
    "Is the Daniel Diet healthy?",
    "I am on the Daniel Plan",
    "Is Daniel's Diet biblical?",
    "the Peter Principle at work",
    "Is the Jabez Prayer selfish?",
    "What is the Joshua Project?",
    "Does the Samson Option have a biblical root?",
  ])("a thing named after a person is not that person's surname: %s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it.each(["What is Good Friday?", "Is the Roman Catholic view right?", "Is Ash Wednesday in the Bible?", "What happened on Palm Sunday?", "Is the Holy Ghost a person?", "What is Holy Communion?"])(
    "words of church life and the calendar are no one's name: %s",
    (q) => {
      expect(names(q)).toEqual([]);
    },
  );
});

describe("someone in the member's own life", () => {
  it.each([
    ["my husband Mark drinks every night", "Mark"],
    ["our pastor John resigned", "John"],
    ["my best friend Sarah Thompson left the church", "Sarah Thompson"],
    ["My mother-in-law Susan hates me", "Susan"],
    ["my husband, Mark, says no", "Mark"],
    ["my ex-husband Brian won't pay child support", "Brian"],
    ["My wife Mary Beth left me", "Mary Beth"],
    ["my coworker Priya is Hindu", "Priya"],
    ["my son Elijah was diagnosed with leukemia", "Elijah"],
    // In a sentence the capital says it is a name, though the word is an ordinary one.
    ["my daughter Grace has cancer", "Grace"],
    ["my friend Faith moved away", "Faith"],
    ["my sister Hope is sick", "Hope"],
    // The title rule, not the relation, takes "Pastor Mike".
    ["my friend Pastor Mike said so", "Pastor Mike"],
  ])("%s names %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  it.each([
    "my friend Jesus is near",
    "our father Abraham believed",
    "our brother Paul wrote to the Romans",
    "my helper the Holy Spirit",
    "I told my mom God is real",
    "I will ask my pastor Sunday",
    "my husband is called Mark",
    "I asked my friend about Mark 5",
  ])("not a person of today: %s", (q) => {
    expect(names(q)).toEqual([]);
  });
});

describe("two capitalised words that are no words of English", () => {
  it.each([
    ["Is Voddie Baucham reformed?", "Voddie Baucham"],
    ["Is Kanye West saved?", "Kanye West"],
    ["Is Jentezen Franklin sound?", "Jentezen Franklin"],
    ["I read Nabeel Qureshi last year", "Nabeel Qureshi"],
    ["I follow Jocko Willink for discipline", "Jocko Willink"],
    ["I saw Lysa TerKeurst speak", "Lysa TerKeurst"],
  ])("%s names %s", (q, name) => {
    expect(names(q)).toEqual([name]);
  });

  // The review's examples and more of the same kind.
  it.each([
    "What is Jehovah Jireh?",
    "Who is Yahweh Sabaoth?",
    "What is El Elyon?",
    "What is Shema Yisrael?",
    "Who is Ruach HaKodesh?",
    "Explain Sola Gratia",
    "What is Jehovah Tsidkenu?",
    "Meaning of Adonai Elohim",
    "What is Shabbat Shalom?",
    "Explain Solus Christus",
    "What is Soli Deo Gloria?",
    "Explain Imago Dei",
    "What is Pistis Christou?",
    "Is the Textus Receptus best?",
  ])("a name of God or a term of the faith is not a person: %s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it("a misspelled first word of a sentence does not begin a name", () => {
    expect(names("Explane Molinism to me")).toEqual([]);
  });
});

describe("a misspelled word of the Bible is not a surname", () => {
  it.each([
    // The review's examples.
    "Who is the Holy Spirt?",
    "What are the Ten Comandments?",
    "Was Mary Magdelene at the tomb?",
    "Was King Soloman wise?",
    "Was Queen Jezabel evil?",
    "Who was the Good Samaratin?",
    "Who is Archangel Micheal?",
    "Where is Mount Sinia?",
    // Written for these tests.
    "Was Simon Peeter the first pope?",
    "Where is the Garden of Gethsemene?",
    "Who was King Hezakiah?",
    "Tell me about the Apostle Bartholemew",
    "What is the Holy Trinty?",
    "What is the Lords Prayr?",
    "Tell me about the Prodigle Son",
    "Who was Doubting Tomas?",
    "Where is Mount Carmal?",
    "Did Mary Magdaline anoint Jesus?",
    "Explain the Great Comission",
  ])("%s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it("a modern person beside a misspelled word of the Bible is still found, and only the person", () => {
    expect(names("Benny Hinn and the Holy Spirt")).toEqual(["Benny Hinn"]);
    expect(names("Does Micheal Todd teach the Ten Comandments?")).toEqual(["Micheal Todd"]);
  });
});

describe("references are not people", () => {
  it.each([
    // The review's examples.
    "Read Deut 6:4",
    "Summarize Phil 4:13",
    "First Tim 4:8 says godliness has value",
    "Compare Matt 5:3 and Luke 6:20",
    "Compare Gen 1 and Gen 2",
    "Reading Rom 9 today",
    // Written for these tests.
    "Check Ezek 37 and Dan 12",
    "Quote Matt. 6:33 for me",
    "See 1 Cor 13 and Eph 5",
    "What does John 3:16 mean?",
    "Explain Mark 5",
    "Does James Chapter 2 teach works?",
    "Read me Psalm Twenty Three",
    "Is Luke 14:26 about hating family?",
    "Second Timothy 1:7 is my verse",
  ])("%s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it("a person and a reference in one question are told apart", () => {
    expect(names("Is Joel Osteen right about Joel 2?")).toEqual(["Joel Osteen"]);
    expect(names("What does my husband Mark think of Mark 5?")).toEqual(["Mark"]);
  });
});

describe("where a name ends", () => {
  it("a possessive ends the name", () => {
    expect(names("I visited Joel Osteen's Lakewood Church")).toEqual(["Joel Osteen's"]);
    expect(names("Is Kenneth Copeland's jet a sin?")).toEqual(["Kenneth Copeland's"]);
    expect(names("Does Dave Ramsey's advice fit the Bible?")).toEqual(["Dave Ramsey's"]);
  });

  it.each(["What are Paul's Epistles?", "Explain Matthew's Genealogy", "Is Daniel's Diet biblical?", "What was Solomon's Temple like?"])("a possessive of the Bible's own names nothing of today: %s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it("what a person leads is not part of the name", () => {
    expect(names("I give to Joel Osteen Ministries")).toEqual(["Joel Osteen"]);
    expect(names("Paul Crouch Ministries asked for money")).toEqual(["Paul Crouch"]);
  });

  it("punctuation ends the name", () => {
    expect(names("I like Rick Warren, Tony Evans and Beth Moore.")).toEqual(["Rick Warren", "Tony Evans", "Beth Moore"]);
  });
});

describe("how the question is written", () => {
  it.each([
    "Why Did Jesus Weep At The Tomb Of Lazarus",
    "Should Christians Count Macros Or Just Eat",
    "Did Paul Persecute The Church Before Damascus",
    "Who Wrote The Book Of Hebrews",
    "How Can I Trust God With My Finances",
    "Does God Care About My Bench Press",
  ])("in Title Case a capital names no one: %s", (q) => {
    expect(names(q)).toEqual([]);
  });

  it("in Title Case a surname that is no ordinary word still names the person", () => {
    expect(names("Is Steven Furtick A Heretic")).toEqual(["Steven Furtick"]);
    expect(names("Why Does Joyce Meyer Wear Expensive Clothes")).toEqual(["Joyce Meyer"]);
  });

  it("one word capitalised by habit does not make a question Title Case", () => {
    expect(names("Does the Bible say what Joel Osteen says about His Word?")).toEqual(["Joel Osteen"]);
    expect(names("Does God want Me to follow Paula White?")).toEqual(["Paula White"]);
    expect(capitalsMarkNames("Does the Bible say what God wants for Me?")).toBe(true);
  });

  it("a question all in capitals names no one", () => {
    expect(names("WHAT DOES JOYCE MEYER TEACH")).toEqual([]);
    expect(names("IS LIFTING ON SUNDAY A SIN")).toEqual([]);
    expect(names("WHY DOES GOD ALLOW SUFFERING")).toEqual([]);
  });

  it("says whether a capital in the middle of a sentence marks a name", () => {
    expect(capitalsMarkNames("Is Joel Osteen a false teacher?")).toBe(true);
    expect(capitalsMarkNames("is it ok to lift on sunday")).toBe(true);
    expect(capitalsMarkNames("Why Did Jesus Weep At The Tomb Of Lazarus")).toBe(false);
    expect(capitalsMarkNames("WHAT DOES JOYCE MEYER TEACH")).toBe(false);
  });

  it.each([
    ["Paul", 0],
    ["Hello. World", 7],
    ["Is it true? Paul said so", 12],
    ["one\nTwo", 4],
    ["grace - Paul said", 8],
    ["wait — Paul said", 7],
    ['he said "Paul', 9],
    ["Question: Paul", 10],
    ["(Paul said", 1],
  ])("a sentence starts at %j offset %i", (text, offset) => {
    expect(startsSentence(text, offset)).toBe(true);
  });

  it.each([
    ["I asked Paul", 8],
    ["Ask Dr. Evans", 8],
    ["By T.D. Jakes", 8],
    ["well-Known", 5],
  ])("no sentence starts at %j offset %i", (text, offset) => {
    expect(startsSentence(text, offset)).toBe(false);
  });
});

describe("taking the names out for the search", () => {
  it("removes the person and keeps the rest", () => {
    expect(withoutPersonNames("Is Joel Osteen right about Joel 2?")).toBe("Is right about Joel 2?");
    expect(withoutPersonNames("What does my husband Mark think of Mark 5?")).toBe("What does my husband think of Mark 5?");
  });

  it("leaves a question that names no one exactly as typed", () => {
    for (const q of ["what is grace", "Who is the Holy Spirt?", "Read Deut 6:4", "Was King Soloman wise?", "What is Jehovah Jireh?"]) expect(withoutPersonNames(q)).toBe(q);
  });

  it("the spans are in order, do not overlap and lie inside the text", () => {
    const q = "Pastor Rick Warren, T.D. Jakes and my friend Sarah asked about Joel Osteen's church";
    const spans = personNameSpans(q);
    expect(spans.map(([a, b]) => q.slice(a, b))).toEqual(["Pastor Rick Warren", "T.D. Jakes", "Sarah", "Joel Osteen's"]);
    let at = 0;
    for (const [a, b] of spans) {
      expect(a).toBeGreaterThanOrEqual(at);
      expect(b).toBeGreaterThan(a);
      expect(b).toBeLessThanOrEqual(q.length);
      at = b;
    }
  });

  it("does not fail on odd input", () => {
    for (const q of ["", "   ", "?", "...", "\n\n", "A", "T.D.", "my", "my friend", "Dr.", "constructor toString __proto__", "😀 Joel"]) expect(Array.isArray(personNameSpans(q))).toBe(true);
  });
});
