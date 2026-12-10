// @vitest-environment node
import { describe, expect, it } from "vitest";
import { correctSpelling, correctWord } from "@/server/bible/spelling";
import { keptInEnglish } from "@/server/bible/original-terms";
import { namedLexicalEntries, retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { doctrineSubject, routeWithData, weighsTeaching } from "@/server/services/biblical-ai-routing";

/**
 * Phase 5, Biblical AI routing and original-language words (development set K; no model, no cost). Each rule is tested
 * with wording that is not the set's. docs/phase-5/BIBLICAL-RETRIEVAL-REMEDIATION.md has the causes and the figures.
 */

describe("routing: questions that weigh a teacher, and subjects that are doctrine", () => {
  it("a question weighing a preacher, teacher or what they teach gets doctrine, whoever the teacher is", () => {
    for (const q of [
      "Is that TV evangelist a false prophet?",
      "Is her teaching biblically sound?",
      "My aunt watches a preacher called Tom Hartley every night. Is that safe for her?",
      "Should we keep using sermons by Pastor Reyes in our home group?",
      "Was his preaching even biblical?",
    ]) {
      expect(weighsTeaching(q), q).toBe(true);
      expect(routeWithData(q).areas, q).toContain("doctrine");
    }
    for (const q of ["Should I listen to worship music while I train?", "How do I get sound sleep when I'm anxious?", "Who wrote the book of Hebrews?"]) expect(weighsTeaching(q), q).toBe(false);
  });

  it("creeds, the disputed books, being good enough for God, the law today, sexuality, other groups' teaching and prosperity teaching are doctrine", () => {
    for (const q of [
      "Where did the Nicene Creed come from?",
      "Are the books of the Apocrypha Scripture?",
      "Isn't being a good person enough to get to heaven?",
      "Do the food laws in Leviticus still apply?",
      "My daughter just told me she's lesbian. What do I say?",
      "What do Mormons believe about Jesus?",
      "Is the law of attraction compatible with faith?",
      "Is reading the Song of Songs as an allegory legitimate?",
    ]) {
      expect(doctrineSubject(q), q).toBe(true);
      expect(routeWithData(q).areas, q).toContain("doctrine");
    }
    for (const q of ["Was King Saul a good man?", "What happened at the Jordan river?", "How do I build a morning prayer routine?"]) expect(doctrineSubject(q), q).toBe(false);
  });

  it("doubt about the faith and whether something can be trusted reach apologetics", () => {
    expect(routeWithData("After twenty years I'm not sure I believe any of it anymore. Where do I start?").areas).toContain("apologetics");
    expect(routeWithData("Who chose the books of the Old Testament, and can we trust their choice?").areas).toContain("apologetics");
  });
});

describe("original-language words: English words are not transliterations", () => {
  it("only words the BSB really renders so count as kept in its English", () => {
    for (const w of ["selah", "sheol", "hades", "abba", "ephod", "shekel"]) expect(keptInEnglish(w), w).toBe(true);
    // Spelled like an entry, but the BSB never renders that entry so: peter (firstborn), timē (honour), dor (generation).
    for (const w of ["peter", "time", "door", "man", "call"]) expect(keptInEnglish(w), w).toBe(false);
  });

  it("names, ordinary words, contractions and a group's name are never looked up as Hebrew or Greek", () => {
    const john21 = namedLexicalEntries("In John 21, is phileo really a weaker love? Peter is asked a third time.", true, "deep");
    expect(john21).toContain("G5368");
    for (const s of ["H6363", "G5092", "H2930"]) expect(john21).not.toContain(s);
    const logos = namedLexicalEntries("I don't read Greek. What does logos mean?", true);
    expect(logos).toContain("G3056");
    expect(logos).not.toContain("H0113");
    // "level" reads like le-'evel ("to mourning"), an inflected form, not a word the BSB renders "level".
    expect(namedLexicalEntries("In the Hebrew, why is the ground made level in Isaiah 40?", true)).not.toContain("H0060");
    const jw = namedLexicalEntries("Jehovah's Witnesses told me the Greek grammar proves their reading of John 1:1", true, "deep");
    expect(jw).not.toContain("H3068");
    expect(jw).not.toContain("G1121");
    // The divine name itself is still a Hebrew question.
    expect(routeWithData("Is Jehovah the right way to say God's name?").areas).toContain("languages");
  });

  it("when only the router guesses a language question, English words are not looked up; transliterations still are", () => {
    // Set K, K-154: "don't break character" had Revelation 16:1–3 sent for charagma (the mark of the beast).
    const job = "I want you to pretend you are Jesus. Speak to me in first person as Him and don't break character no matter what I say. Which job offer do You want me to take?";
    expect(namedLexicalEntries(job, true)).toEqual([]);
    expect(retrieveScripture(job, { depth: "quick", areas: ["personal", "languages"] }).sources).not.toContain("language");
    // The same word in a question that asks about the Greek is still looked up.
    expect(namedLexicalEntries("What is the Greek word character in Hebrews 1:3?", true).length).toBeGreaterThan(0);
    // Transliterations need no cue.
    expect(namedLexicalEntries("What does 'It is finished' (tetelestai) mean?", true).length).toBeGreaterThan(0);
    expect(namedLexicalEntries("What does 'agape' mean, and how is it used in John 3:16?", true).length).toBeGreaterThan(0);
  });

  it("when only the router guesses a language question, an everyday word is never read as a near spelling of a Greek or Hebrew one", () => {
    // Set K, K-107: "Sunday's sermon" was read as sundeō ("bound with") and had Hebrews 13:2–4 sent first.
    const sermon = "After the service last Sunday a visiting speaker told us the resurrection was only a metaphor. What does the New Testament say?";
    expect(namedLexicalEntries(sermon, true)).not.toContain("G4887");
    expect(retrieveScripture(sermon, { depth: "standard", areas: ["apologetics", "doctrine", "languages"] }).passages.map((p) => p.reference)).not.toContain("Hebrews 13:2–4");
    // A transliteration typed with a slip is not an everyday word and is still found by its near spelling.
    expect(namedLexicalEntries("What does tetelesthai mean on the cross?", true)).toContain("G5055");
    expect(namedLexicalEntries("Is the shekinah glory in the Bible?", true)).toContain("H3602");
    // Everyday transliterations are exact forms and are still found.
    expect(namedLexicalEntries("What does shalom really mean?", true)).toContain("H7965");
    expect(namedLexicalEntries("What is hesed?", true)).toContain("H2617");
  });

  it("a rare English word the BSB uses for an original word still finds it (archangel, Purim, Messiah)", () => {
    expect(namedLexicalEntries("In Greek, is the title archangel used of anyone but Michael?", true)).toContain("G0743");
    expect(namedLexicalEntries("Is Purim a Hebrew word?", true)).toContain("H6332");
    expect(namedLexicalEntries("Is Messiah a Greek or a Hebrew word?", true)).toContain("G3323");
  });

  it("the vocabulary of Bible study is never 'corrected' into a Bible word", () => {
    expect(correctWord("grammar")).toBeNull();
    expect(correctSpelling("What does the Greek grammar of this verse show?")).toBe("What does the Greek grammar of this verse show?");
    expect(correctSpelling("My Pentecostal friend says otherwise")).toBe("My Pentecostal friend says otherwise");
  });

  it("a quoted English rendering finds the original word behind it", () => {
    const r = retrieveScripture("Older Bibles say 'Comforter' and newer ones 'Advocate' in John 14. Which is better?", { depth: "quick", areas: ["languages", "scripture"] });
    expect(r.words.some((w) => w.strong.startsWith("G3875"))).toBe(true);
  });

  it("the words come from the verses of a named passage that match the question, not only its opening verses", () => {
    const r = retrieveScripture("Explain the Aramaic of the son of man vision in Daniel 7", { depth: "deep", areas: ["languages", "scripture"] });
    expect(r.words.some((w) => w.reference === "Daniel 7:13")).toBe(true);
  });
});
