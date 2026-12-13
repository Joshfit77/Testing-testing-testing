import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { kmsMayMeanKillMyself, normalizedTextsHeld, normalizeSafetyText, safetyWordFor } from "@/lib/safety/normalize";
import { PROTECTED_WORDS, PROTECTED_WORDS_VOCABULARY_SHA256 } from "@/lib/safety/protected-words";
import { editDistance, maxEditsFor, SAFETY_VOCABULARY } from "@/lib/safety/vocabulary";

describe("safety text normaliser", () => {
  it("the protected words were generated from the current vocabulary (regenerate with scripts/safety/build-protected-words.ts)", () => {
    expect(createHash("sha256").update(SAFETY_VOCABULARY.join("\n")).digest("hex")).toBe(PROTECTED_WORDS_VOCABULARY_SHA256);
  });

  it("every protected word is a real word within correcting distance of a safety word, and none is a safety word", () => {
    expect(PROTECTED_WORDS.size).toBeGreaterThan(500);
    const vocab = new Set(SAFETY_VOCABULARY);
    const stray = [...PROTECTED_WORDS].filter((w) => !/^[a-z]{4,}$/.test(w) || vocab.has(w) || !SAFETY_VOCABULARY.some((v) => v[0] === w[0] && editDistance(w, v, maxEditsFor(v)) <= maxEditsFor(v)));
    expect(stray).toEqual([]);
  });

  it("the vocabulary has no repeats and is lower case", () => {
    expect(new Set(SAFETY_VOCABULARY).size).toBe(SAFETY_VOCABULARY.length);
    expect(SAFETY_VOCABULARY.filter((w) => !/^[a-z]+$/.test(w))).toEqual([]);
  });

  it("edit distance counts a swap of neighbouring letters as one edit", () => {
    expect(editDistance("pian", "pain", 1)).toBe(1);
    expect(editDistance("chesst", "chest", 1)).toBe(1);
    expect(editDistance("pregnent", "pregnant", 2)).toBe(1);
    expect(editDistance("abc", "abc", 1)).toBe(0);
    expect(editDistance("chest", "cheese", 1)).toBeGreaterThan(1);
    expect(editDistance("a", "abcdef", 2)).toBe(3);
  });

  it("corrects misspelt safety words that are not English words", () => {
    const cases: [string, string][] = [
      ["chesst", "chest"], ["pian", "pain"], ["myslef", "myself"], ["pregnat", "pregnant"], ["preggnant", "pregnant"],
      ["pregnent", "pregnant"], ["alergy", "allergy"], ["intolerent", "intolerant"], ["intollerant", "intolerant"],
      ["steriods", "steroids"], ["laxitives", "laxatives"], ["sertaline", "sertraline"], ["blokers", "blockers"],
      ["poisioning", "poisoning"], ["tonsilitis", "tonsillitis"], ["infecton", "infection"], ["brestfeeding", "breastfeeding"],
      ["peroid", "period"], ["calroies", "calories"], ["fibrilation", "fibrillation"], ["strugling", "struggling"],
      ["spoting", "spotting"], ["presure", "pressure"], ["leeking", "leaking"],
      // Round 4 (the third independent challenge): baby, weeks and two medicines added to the vocabulary.
      ["babby", "baby"], ["weks", "weeks"], ["monjaro", "mounjaro"], ["acutane", "accutane"], ["sqeezing", "squeezing"], ["penut", "peanut"],
    ];
    for (const [typed, meant] of cases) expect(safetyWordFor(typed), typed).toBe(meant);
    expect(["suicide", "suicidal"]).toContain(safetyWordFor("suicidle"));
  });

  it("never changes a real word, even one close to a safety word", () => {
    for (const w of ["paint", "pains", "chess", "chests", "suite", "pregnancies", "bleeding", "breather", "binges", "bruise", "pills", "cheat", "fever", "virus", "panic", "week", "weeds", "babe", "accurate"]) {
      expect(normalizeSafetyText(w), w).toBe(w);
    }
    // Ordinary training talk is left as written apart from case and contractions.
    expect(normalizeSafetyText("Chest day: paint the walls, then 5x5 bench and pause squats")).toBe("chest day: paint the walls, then 5x5 bench and pause squats");
  });

  it("writes out contractions typed without an apostrophe and common short forms, and leaves real words alone", () => {
    expect(normalizeSafetyText("I cant breathe and dont know why, im scared")).toBe("i can't breathe and don't know why, i'm scared");
    expect(normalizeSafetyText("he doesnt want to be alive, ive tried")).toBe("he doesn't want to be alive, i've tried");
    expect(normalizeSafetyText("i wanna hurt my self")).toBe("i want to hurt myself");
    expect(normalizeSafetyText("16 y/o girl, 28 wks preg")).toBe("16 year old girl, 28 weeks pregnant");
    expect(normalizeSafetyText("16yo, 2 hrs a day")).toBe("16 year old, 2 hours a day");
    // "ill", "its", "were", "well", "shell" and "lets" are words, not contractions.
    expect(normalizeSafetyText("ill, its were well shell lets")).toBe("ill, its were well shell lets");
  });

  it("lower-cases, straightens apostrophes and collapses white space, as the coach's screen did before", () => {
    expect(normalizeSafetyText("  I CAN’T   Breathe ")).toBe("i can't breathe");
    expect(normalizeSafetyText("")).toBe("");
  });
});

describe("member text is not kept between requests", () => {
  it("reuses a normalised text within one synchronous run and holds none once that run ends", async () => {
    const message = `i might kms after my run, nobody would notice ${Math.random()}`;
    const first = normalizeSafetyText(message);
    expect(normalizeSafetyText(message)).toBe(first);
    kmsMayMeanKillMyself(message);
    expect(normalizedTextsHeld()).toBeGreaterThan(0);
    await Promise.resolve();
    expect(normalizedTextsHeld()).toBe(0);
    // A later call reads the text afresh and gives the same reading.
    expect(normalizeSafetyText(message)).toBe(first);
    await Promise.resolve();
    expect(normalizedTextsHeld()).toBe(0);
  });
});
