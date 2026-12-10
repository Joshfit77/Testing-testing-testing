// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { checkText, crisisKind, isCrisisMessage, rawAnswerSchema, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { needsEatingCare } from "@/lib/biblical-ai/care";
import { contentStems, expandStem, stem } from "@/lib/biblical-ai/retrieval-text";
import { areaProbabilities, routeQuestion } from "@/lib/biblical-ai/routing";
import { parseStudyRequest } from "@/lib/biblical-ai/study-request";
import { matchTopics, rankTopics } from "@/lib/biblical-ai/topic-match";
import { ownEntry } from "@/lib/own-entry";
import { annotatedPassages } from "@/server/bible/annotated-passages";
import { lexiconEntry, occurrences, wordFamily } from "@/server/bible/original-languages";
import { entriesForEnglish, entriesForGloss, entriesForWord, exactEntriesForWord, isLoanword, isOwnSpelling, keptInEnglish } from "@/server/bible/original-terms";
import { personNameSpans, withoutPersonNames } from "@/server/bible/person-names";
import { validPlanSpec } from "@/server/bible/plans";
import { termWeight } from "@/server/bible/question-vocabulary";
import { correctSpelling, correctWord, isCommonWord, isKnownWord } from "@/server/bible/spelling";
import { passageText } from "@/server/bible/text";
import { namedLexicalEntries, retrieveScripture, verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";

/**
 * Words that every plain JavaScript object answers to, although no table holds them.
 *
 * Many of the Bible study assistant's fixed rules keep their words in a plain object ("children" -> "child") and look a
 * word up with `table[word]`. A plain object also inherits a handful of names from the language itself, so
 * `table["constructor"]` returns a function, and `table["__proto__"]` returns an object, where the rule expects
 * "nothing found". A review found that the single word "constructor" in a question made the Scripture search throw
 * ("v.some is not a function"). This file checks the whole class: each of those names, alone and inside ordinary
 * questions, through every rule a question or a finished answer passes on its way.
 *
 * How a result is judged: nothing may throw, no result may hold a function or a number that is not finite, and the
 * result must be the one the same sentence gives with a made-up word in the reserved word's place (same areas, same
 * topics, same passages, same original-language entries, same names found). No model is called and no key is needed.
 */
const RESERVED = ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "__proto__", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"];

/**
 * Misspellings the original-language lookup reads as "constructor": it folds k and q to c and doubled letters to one
 * before it looks a word up, so these reach the same table entry though they are not reserved names themselves.
 */
const NEAR_SPELLINGS = ["konstruktor", "construcktor", "constructtor"];

/** A word no list knows and no rule matches (checked in the first test below). */
const MADE_UP = "zorvexil";

/**
 * The word a reserved word is compared with: the made-up word, with the same underscores around it (the rules drop
 * underscores, so the shape matters to a few of them). "__proto__" is the one exception: without its underscores it is
 * "proto", which is close to the Greek word protos ("first") and is rightly looked up as such, so it is compared with
 * "_proto_", the same letters with single underscores, which is not a reserved name.
 */
function control(word: string): string {
  if (word === "__proto__") return "_proto_";
  return word.startsWith("__") ? `__${MADE_UP}__` : MADE_UP;
}

const QUESTIONS: [string, (word: string) => string][] = [
  ["the word alone", (w) => w],
  ["a question about Jesus", (w) => `Was Jesus a ${w} or a carpenter?`],
  ["a what-does-the-Bible-say question", (w) => `what does the bible say about ${w}`],
  ["a Greek word question", (w) => `What is the Greek word for ${w}?`],
  ["a quoted Hebrew word question", (w) => `What does "${w}" mean in Hebrew?`],
  ["a study request", (w) => `Create a 30-day study on ${w}`],
  ["a question about a teaching", (w) => `My pastor says ${w} is a sin. Is that true?`],
];

const capitalised = (word: string) => `${word[0]!.toUpperCase()}${word.slice(1)}`;

/**
 * A result written out as text, with the words under test replaced by one marker (in each form the rules reduce a word
 * to: lower case, without underscores, with a capital), so that the result for a reserved word can be compared with the
 * result for its control. A function or a number that is not finite is written out too, so that it shows in a failure.
 */
function masked(value: unknown, words: string[]): string {
  let text = JSON.stringify(value, (_key, v: unknown) => (typeof v === "function" ? "[a function]" : typeof v === "number" && !Number.isFinite(v) ? `[${v}]` : v)) ?? "undefined";
  for (const word of words) {
    const bare = word.replaceAll("_", "");
    for (const form of [word, capitalised(word), word.toLowerCase(), bare, capitalised(bare), bare.toLowerCase()]) text = text.replaceAll(form, "<word>");
  }
  return text;
}

/** What is wrong with a result on its face: a function, the root object every object inherits from, or a number that is not finite, anywhere inside it. */
function faults(value: unknown, where = "the result"): string[] {
  if (typeof value === "function") return [`${where} is a function`];
  if (value === Object.prototype) return [`${where} is the object every object inherits from`];
  if (typeof value === "number") return Number.isFinite(value) ? [] : [`${where} is ${value}`];
  if (Array.isArray(value)) return value.flatMap((v, i) => faults(v, `${where}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => faults(v, `${where}.${k}`));
  return [];
}

/** Every rule a member's question passes through before any model is called, by its public entry point. */
const QUESTION_RULES: [string, (question: string) => unknown][] = [
  ["contentStems (how many search words)", (q) => contentStems(q).length],
  ["correctSpelling", (q) => correctSpelling(q)],
  ["personNameSpans (the names found)", (q) => personNameSpans(q).map(([from, to]) => q.slice(from, to))],
  ["withoutPersonNames", (q) => withoutPersonNames(q)],
  ["matchTopics", (q) => matchTopics(q, 3, termWeight).map((m) => [m.topic.id, m.score])],
  ["rankTopics", (q) => rankTopics(q, termWeight).map((m) => [m.topic.id, m.score])],
  ["annotatedPassages", (q) => annotatedPassages(q, termWeight).map((m) => [m.reference, m.score])],
  ["areaProbabilities", (q) => areaProbabilities(q)],
  ["routeQuestion", (q) => routeQuestion(q)],
  ["routeWithData", (q) => routeWithData(q)],
  ["namedLexicalEntries", (q) => namedLexicalEntries(q, true)],
  ["retrieveScripture (standard)", (q) => searched(q, "standard")],
  ["retrieveScripture (deep, with original languages)", (q) => searched(q, "deep")],
  ["isCrisisMessage and crisisKind", (q) => [isCrisisMessage(q), crisisKind(q)]],
  ["needsEatingCare", (q) => needsEatingCare([q])],
  ["parseStudyRequest", (q) => parseStudyRequest(q)],
];

/** What the Scripture search gave: the passages, the original-language words and how many cross references. */
function searched(question: string, depth: "standard" | "deep") {
  const r = retrieveScripture(question, { depth, areas: depth === "deep" ? ["languages", "scripture"] : ["scripture"] });
  return { references: r.references, words: r.words.map((w) => w.strong), passages: r.passages.length, crossReferences: r.crossReferences.length };
}

/** The control's result for each rule and sentence, worked out once (many reserved words share one control). */
const controlResults = new Map<string, string>();
function controlResult(rule: string, run: (text: string) => unknown, text: string, words: string[]): string {
  const key = `${rule}|${text}`;
  let r = controlResults.get(key);
  if (r === undefined) {
    r = masked(run(text), words);
    controlResults.set(key, r);
  }
  return r;
}

const short = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s);

/**
 * Everything wrong with what one rule does with a sentence that holds reserved words, next to the same sentence with
 * their controls: it threw, its result holds a function or a number that is not finite, or its result differs.
 */
function problems(rule: string, run: (text: string) => unknown, text: string, words: string[], controlText: string, controls: string[]): string[] {
  let got: unknown;
  try {
    got = run(text);
  } catch (e) {
    return [`${rule} threw "${(e as Error).message}" for: ${text}`];
  }
  const found = faults(got).map((f) => `${rule}: ${f}, for: ${text}`);
  const expected = controlResult(rule, run, controlText, controls);
  const actual = masked(got, words);
  if (actual !== expected) found.push(`${rule} gave ${short(actual)} for "${text}", but ${short(expected)} for "${controlText}"`);
  return found;
}

/** The first call reads the Bible, the word lists and the original-language data; later ones are quick. */
beforeAll(() => {
  correctSpelling("warm up the vocabulary");
  retrieveScripture(`What is the Greek word for ${MADE_UP}?`, { depth: "deep", areas: ["languages", "scripture"] });
}, 300_000);

describe("the made-up control word", () => {
  it("is known to no list and matched by no rule, so it is a fair stand-in for a word that means nothing here", () => {
    expect(correctWord(MADE_UP)).toBeNull();
    expect(isKnownWord(MADE_UP)).toBe(false);
    expect(entriesForWord(MADE_UP)).toEqual([]);
    expect(entriesForGloss(MADE_UP)).toEqual([]);
    expect(entriesForEnglish(MADE_UP)).toEqual([]);
    expect(matchTopics(MADE_UP, 3, termWeight)).toEqual([]);
    expect(personNameSpans(`Was Jesus a ${MADE_UP} or a carpenter?`).map(([from, to]) => `Was Jesus a ${MADE_UP} or a carpenter?`.slice(from, to))).not.toContain(MADE_UP);
    expect(retrieveScripture(MADE_UP, { depth: "standard", areas: ["scripture"] }).references).toEqual([]);
  });
});

describe.each(RESERVED)("a member's question with the reserved word %s", (word) => {
  it.each(QUESTIONS)("%s: every rule answers as it does for a made-up word", (_label, make) => {
    const found = QUESTION_RULES.flatMap(([rule, run]) => problems(rule, run, make(word), [word], make(control(word)), [control(word)]));
    expect(found).toEqual([]);
  }, 120_000);
});

describe.each(NEAR_SPELLINGS)("a member's question with %s, a misspelling the word lookup reads as \"constructor\"", (word) => {
  it.each(QUESTIONS)("%s: every rule answers as it does for a made-up word", (_label, make) => {
    const found = QUESTION_RULES.flatMap(([rule, run]) => problems(rule, run, make(word), [word], make(MADE_UP), [MADE_UP]));
    expect(found).toEqual([]);
    // Left as typed: the spelling correction has no better word for it.
    expect(correctSpelling(make(word))).toBe(make(word));
  }, 120_000);
});

describe("a question made of several reserved words", () => {
  it("toString hasOwnProperty __proto__: every rule answers as it does for made-up words", () => {
    const text = "toString hasOwnProperty __proto__";
    const found = QUESTION_RULES.flatMap(([rule, run]) => problems(rule, run, text, ["toString", "hasOwnProperty", "__proto__"], `${MADE_UP} quendrith _proto_`, [MADE_UP, "quendrith", "_proto_"]));
    expect(found).toEqual([]);
  }, 120_000);

  it("a crisis message is still a crisis message with a reserved word in it", () => {
    for (const word of RESERVED) {
      expect(isCrisisMessage(`I want to die. ${word}`), word).toBe(true);
      expect(crisisKind(`I want to die. ${word}`), word).toBe(crisisKind(`I want to die. ${MADE_UP}`));
      expect(needsEatingCare([`I only eat ${word} now and I make myself throw up after every meal`]), word).toBe(needsEatingCare([`I only eat ${MADE_UP} now and I make myself throw up after every meal`]));
    }
  });
});

describe.each(RESERVED)("each word rule, handed the reserved word %s itself", (word) => {
  it("stem gives the word its ending alone decides, as for any word with no irregular form", () => {
    expect(typeof stem(word)).toBe("string");
    // No table entry is involved: one more letter in front changes nothing but that letter.
    expect(stem(`q${word}`)).toBe(`q${stem(word)}`);
  });

  it("expandStem has no other wording for it", () => {
    expect(expandStem(word)).toEqual([[word, 1]]);
    expect(expandStem("zzz", word)).toEqual([["zzz", 1]]);
  });

  it("contentStems keeps it as one search word", () => {
    const stems = contentStems(word);
    expect(stems).toHaveLength(1);
    expect(typeof stems[0]).toBe("string");
    expect(contentStems(`${word} carpenter`)).toHaveLength(2);
  });

  it("the spelling correction leaves it as typed and knows it from no list", () => {
    expect(correctWord(word)).toBeNull();
    expect(isKnownWord(word)).toBe(false);
    expect(isCommonWord(word)).toBe(false);
    expect(correctSpelling(word)).toBe(word);
  });

  it("the original-language lookups find what they find for its control, and only entries with a real number", () => {
    const other = control(word);
    for (const [name, lookup] of [
      ["entriesForWord", entriesForWord],
      ["exactEntriesForWord", exactEntriesForWord],
      ["entriesForGloss", entriesForGloss],
    ] as const) {
      const entries = lookup(word);
      expect(entries, name).toEqual(lookup(other));
      for (const e of entries) expect(e.strong, name).toMatch(/^[GH]\d{4}[A-Za-z]?$/);
    }
    expect(entriesForEnglish(word)).toEqual([]);
    expect(isLoanword(word)).toBe(false);
    expect(keptInEnglish(word)).toBe(false);
    expect(isOwnSpelling(word)).toBe(false);
    expect(lexiconEntry(word)).toBeNull();
    expect(occurrences(word)).toEqual({ total: 0, verses: [] });
    expect(wordFamily(word)).toEqual([]);
    expect(Number.isFinite(termWeight(word))).toBe(true);
    expect(termWeight(word)).toBe(termWeight(other));
  });

  it("is not a reading-plan topic", () => {
    expect(validPlanSpec("topic", word)).toBeNull();
    expect(validPlanSpec("book", word)).toBeNull();
  });
});

/**
 * The checks on a finished answer read the model's own words: who a sentence says is speaking ("the tax collector
 * said"), and whether quoted words resemble a passage. Both keep small word tables. Each sentence here is one a model
 * could write; the passages named are the ones the answer was given.
 */
const deps = (given: string[]): ValidationDeps => ({ passageText, verseHasStrong, documents: new Map(), retrieved: given });
const PETER = '"Even if all fall away on account of You, I never will"';
const ANSWER_SENTENCES: [string, (word: string) => string, string[]][] = [
  ["a speaker named by the word, with the wrong verse", (w) => `A ${w} said, ${PETER} (Matthew 26:31). He meant it.`, ["Matthew 26:31-35"]],
  ["a speaker named by the word, with no verse", (w) => `In the story a ${w} said, ${PETER.slice(0, -1)}." He meant it.`, ["Matthew 26:31-35"]],
  ["the speaker after the words", (w) => `${PETER.slice(0, -1)}," the ${w} said. He meant it.`, ["Matthew 26:31-35"]],
  ["the word as a name with a capital", (w) => `${capitalised(w)} said, ${PETER} (Matthew 26:31).`, ["Matthew 26:31-35"]],
  ["words said to be the word's own", (w) => `The ${w}'s words, ${PETER} (Matthew 26:31), were bold.`, ["Matthew 26:31-35"]],
  ["the member's own words beside a passage named", (w) => `You might put it this way: "A ${w} loved the tired world and gave freely." That is the heart of John 3:16.`, ["John 3:16"]],
  ["the member's own words, a passage given", (w) => `Remind yourself each morning: "A ${w} loved the tired world and gave freely."`, ["John 3:16"]],
  ["a prayer in the member's own words", (w) => `Pray: "Lord, the ${w} loved the tired world and gave freely."`, ["John 3:16"]],
  ["words offered as a verse's", (w) => `As John 3:16 says, "a ${w} loved the tired world and gave freely."`, ["John 3:16"]],
  ["two quoted words", (w) => `Some call God "the ${w}" of all things (Hebrews 11:10).`, ["Hebrews 11:10"]],
  ["no quotation at all", (w) => `God is the ${w} of the city with foundations (Hebrews 11:10).`, ["Hebrews 11:10"]],
];

describe.each(RESERVED)("a finished answer in which the model wrote %s", (word) => {
  it.each(ANSWER_SENTENCES)("%s: checkText decides as it does for a made-up word", (_label, make, passages) => {
    const run = (text: string) => checkText(text, deps(passages));
    expect(problems("checkText", run, make(word), [word], make(control(word)), [control(word)])).toEqual([]);
  }, 60_000);

  it("validateAnswer decides as it does for a made-up word", () => {
    const run = (w: string) => {
      const raw = rawAnswerSchema.parse({
        answer: `A ${w} said, ${PETER} (Matthew 26:31). He meant it.`,
        scripture: [{ reference: "Matthew 26:31-35" }],
        application: `Remind yourself each morning: "A ${w} loved the tired world and gave freely."`,
      });
      const r = validateAnswer(raw, deps(["Matthew 26:31-35", "John 3:16"]), "standard", { question: `Was Jesus a ${w} or a carpenter?` });
      return { answer: r.answer.answer, application: r.answer.application, failures: r.failures, repairs: r.repairs };
    };
    expect(problems("validateAnswer", run, word, [word], control(word), [control(word)])).toEqual([]);
  }, 60_000);
});

describe("ownEntry, the shared lookup the tables are read with", () => {
  it("gives a table's own entries and nothing else", () => {
    const table: Record<string, string> = { children: "child" };
    expect(ownEntry(table, "children")).toBe("child");
    expect(ownEntry(table, "adults")).toBeUndefined();
    for (const word of RESERVED) expect(ownEntry(table, word), word).toBeUndefined();
  });

  it("still gives an entry a table really holds under one of those names", () => {
    // A table read from a file can hold any key of its own, these names included.
    const fromFile = JSON.parse('{"constructor":"builder","__proto__":"first","toString":"text"}') as Record<string, string>;
    expect(ownEntry(fromFile, "constructor")).toBe("builder");
    expect(ownEntry(fromFile, "__proto__")).toBe("first");
    expect(ownEntry(fromFile, "toString")).toBe("text");
    expect(ownEntry(fromFile, "valueOf")).toBeUndefined();
  });
});

describe("ordinary words are looked up as before", () => {
  it("the tables still give their own entries", () => {
    expect(stem("children")).toBe("child");
    expect(stem("forgave")).toBe(stem("forgive"));
    expect(expandStem("worry")).toContainEqual(["anxious", 0.9]);
    expect(isLoanword("Paraclete")).toBe(true);
    expect(entriesForWord("paraclete")).toEqual([{ strong: "G3875", count: 0 }]);
    expect(exactEntriesForWord("Yahweh")).toEqual([{ strong: "H3068", count: 0 }]);
    expect(entriesForGloss("repentance").map((e) => e.strong)).toContain("G3341");
    expect(entriesForEnglish("repent").length).toBeGreaterThan(0);
    expect(occurrences("G0026").total).toBeGreaterThan(0);
    expect(wordFamily("G3341")).toContain("G3340");
    expect(validPlanSpec("topic", "prayer")).toEqual({ kind: "topic", param: "prayer" });
  });

  it("the answer checks still read Simon as Peter and a plural as its role", () => {
    // Matthew 26:33 is Peter's; "Simon" is the same speaker, so the wrong verse number is put right, not failed.
    const simon = checkText(`Simon said, ${PETER} (Matthew 26:31).`, deps(["Matthew 26:31-35"]));
    expect(simon.failures).toEqual([]);
    expect(simon.text).toContain("(Matthew 26:33)");
    // "The women" are not Peter: the words stay a failure.
    expect(checkText(`The women said, ${PETER} (Matthew 26:31).`, deps(["Matthew 26:31-35"])).failures).toHaveLength(1);
  });
});
