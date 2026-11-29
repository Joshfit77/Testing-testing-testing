// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildUserMessage } from "@/lib/biblical-ai/prompt";
import { parseStudyRequest, routeQuestion } from "@/lib/biblical-ai/routing";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { EVAL_QUESTIONS } from "../biblical-ai-eval/questions";

/**
 * One assistant, no categories: every question is routed automatically to the knowledge areas it touches, often
 * several at once, and a request for a personalized study is recognised in the conversation.
 */
describe("automatic knowledge routing", () => {
  it("finds every area a question touches, combining them", () => {
    expect(routeQuestion("What does the Greek word agape mean in John 3:16?").areas).toEqual(expect.arrayContaining(["languages", "scripture"]));
    expect(routeQuestion("What do the Dead Sea Scrolls show about the reliability of Isaiah?").areas).toEqual(expect.arrayContaining(["history", "apologetics"]));
    expect(routeQuestion("How do I share the Gospel with an atheist friend?").areas).toEqual(expect.arrayContaining(["apologetics", "doctrine", "personal"]));
    expect(routeQuestion("Can I lose my salvation?").areas).toEqual(expect.arrayContaining(["doctrine", "personal"]));
    expect(routeQuestion("What does the Hebrew word hesed mean, and how was it understood in ancient Israel?").areas).toEqual(expect.arrayContaining(["languages", "history"]));
    expect(routeQuestion("I'm anxious about the future. What does Scripture say?").areas).toContain("personal");
  });

  it("always includes Scripture for a named passage, defaults to Scripture, and the most specific area leads", () => {
    expect(routeQuestion("Romans 8:28").areas).toEqual(["scripture"]);
    expect(routeQuestion("Tell me something").areas).toEqual(["scripture"]);
    expect(routeQuestion("What is the aorist tense in John 19:30?").primary).toBe("languages");
    expect(routeQuestion("Who was Elijah?", { passage: "1 Kings 18:20" }).areas).toContain("scripture");
    // A hint (a link's or an older client's area) is added, never required.
    expect(routeQuestion("What does this mean?", { hint: "history" }).areas[0]).toBe("history");
  });

  it("a language question gets the original-language words at any depth, without choosing a category", () => {
    const q = "What does the Greek word for love in John 3:16 mean?";
    const r = retrieveScripture(q, { depth: "standard", areas: routeQuestion(q).areas });
    expect(r.words.some((w) => w.strong.startsWith("G0025"))).toBe(true);
    const plain = retrieveScripture("What does John 3:16 mean?", { depth: "standard", areas: routeQuestion("What does John 3:16 mean?").areas });
    expect(plain.words).toEqual([]);
  });

  it("several areas become one instruction to combine them in one answer", () => {
    const m = buildUserMessage({ question: "x", depth: "standard", areas: ["languages", "history"], passages: [], crossReferences: [], words: [], documents: [] });
    expect(m).toMatch(/combine them naturally in one answer/);
    expect(m).toMatch(/original languages/);
    expect(m).toMatch(/manuscripts and archaeology/);
  });

  it("routes every evaluation question to at least one area, and the set spans every area", () => {
    const seen = new Set<string>();
    for (const q of EVAL_QUESTIONS) {
      const r = routeQuestion(q.question);
      expect(r.areas.length, q.id).toBeGreaterThan(0);
      r.areas.forEach((a) => seen.add(a));
    }
    expect([...seen].sort()).toEqual(["apologetics", "doctrine", "history", "languages", "personal", "scripture"]);
  });
});

describe("personalized studies requested in conversation", () => {
  it("recognises a request, with its length and topic", () => {
    expect(parseStudyRequest("Create a 30-day study on prayer")).toEqual({ days: 30, topic: "prayer" });
    expect(parseStudyRequest("Can you make me a 2 week Bible study about the fruit of the Spirit?")).toEqual({ days: 14, topic: "the fruit of the Spirit" });
    expect(parseStudyRequest("I'd like a 90 day reading plan through the Gospels")).toEqual({ days: 90, topic: "the Gospels" });
    expect(parseStudyRequest("Give me a one week devotional on anxiety")).toEqual({ days: 7, topic: "anxiety" });
    expect(parseStudyRequest("Build me a study plan on forgiveness")).toEqual({ days: null, topic: "forgiveness" });
  });

  it("an unsupported length is left for the member to choose", () => {
    expect(parseStudyRequest("Create a 10-day study on grace")).toEqual({ days: null, topic: "grace" });
  });

  it("ordinary questions are not mistaken for study requests", () => {
    for (const q of ["How should I study Romans?", "What does it mean to study to show yourself approved?", "What does John 3:16 mean?", "Is Bible study important?", "Why did Jesus fast for 40 days?"]) {
      expect(parseStudyRequest(q), q).toBeNull();
    }
  });
});
