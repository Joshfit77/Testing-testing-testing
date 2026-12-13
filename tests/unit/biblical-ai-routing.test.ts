// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pointsBack } from "@/lib/biblical-ai/follow-up";
import { buildUserMessage } from "@/lib/biblical-ai/prompt";
import { routeQuestion } from "@/lib/biblical-ai/routing";
import { parseStudyRequest } from "@/lib/biblical-ai/study-request";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";
import { routeWithData } from "@/server/services/biblical-ai-routing";
import { readFileSync } from "node:fs";
import { loadCorpus, train } from "../../scripts/routing/train-router";
import { EVAL_QUESTIONS } from "../biblical-ai-eval/questions";
import { ROUTING_CASES } from "../biblical-ai-eval/routing-cases";
import { UNSEEN_CASES, unseenSplit } from "../biblical-ai-eval/routing-unseen";
import { UNSEEN_CASES_2 } from "../biblical-ai-eval/routing-unseen-2";
import { compileRegExpsUnoptimised, expectLatency } from "../support/timing";

// The timed checks below read regular expressions compiled the way V8 compiles them in a long-running process, whatever
// the order the tests run in (tests/support/timing.ts).
compileRegExpsUnoptimised();

type Case = { question: string; must: string[]; ok?: string[]; previous?: string[]; kind: string };
const routed = (c: Case) => routeQuestion(c.question, { previous: c.previous }).areas as string[];
const hit = (c: Case) => c.must.every((m) => routed(c).includes(m));
const rate = (cases: Case[]) => cases.filter(hit).length / cases.length;

/**
 * One assistant, no categories: every question is routed automatically to the knowledge areas it touches, often
 * several at once, and a request for a personalized study is recognised in the conversation.
 */
describe("automatic knowledge routing", () => {
  it("finds every area a question touches, combining them", () => {
    expect(routeQuestion("What does the Greek word agape mean in John 3:16?").areas).toEqual(expect.arrayContaining(["languages", "scripture"]));
    expect(routeQuestion("What do the Dead Sea Scrolls show about the reliability of Isaiah?").areas).toEqual(expect.arrayContaining(["history", "apologetics"]));
    // Evangelism belongs to apologetics in the area definitions (all three training corpora label it so); the Gospel
    // itself is in the framework every answer carries.
    expect(routeQuestion("How do I share the Gospel with an atheist friend?").areas).toContain("apologetics");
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

describe("routing accuracy (no AI call)", () => {
  // Measured 2026-11-29 with the learned router (scripts/eval/routing-accuracy.ts), and again on 2026-12-06 after a
  // question on a new subject in a conversation stopped keeping the earlier question's areas (Phase 5, QC-1; the floors
  // were not changed). The independent sets were written by separate authors who never saw the router, its training
  // data or each other's cases. Floors sit just below the measurements, so a regression fails.

  it("the second independent set, never used for any change to the router: 92% or better (measured 93.6%)", () => {
    expect(rate(UNSEEN_CASES_2)).toBeGreaterThanOrEqual(0.92);
  });

  it("the first independent set: 93% or better overall (measured 93.2%), 90% or better on its held-out half (measured 90.6%)", () => {
    expect(rate(UNSEEN_CASES)).toBeGreaterThanOrEqual(0.93);
    expect(rate(unseenSplit().test)).toBeGreaterThanOrEqual(0.9);
  });

  it("history, archaeology and church history: 95% or better across both independent sets (measured 97.7%)", () => {
    const hist = [...UNSEEN_CASES, ...UNSEEN_CASES_2].filter((c) => ["history", "archaeology", "church-history"].includes(c.kind));
    expect(hist.length).toBeGreaterThan(150);
    expect(rate(hist)).toBeGreaterThanOrEqual(0.95);
  });

  it("follow-ups in a conversation: 93% or better across both independent sets (measured 94.0%)", () => {
    const follow = [...UNSEEN_CASES, ...UNSEEN_CASES_2].filter((c) => c.kind === "follow-up");
    expect(follow.length).toBeGreaterThan(80);
    expect(rate(follow)).toBeGreaterThanOrEqual(0.93);
  });

  it("the earlier routing cases: 90% or better (measured 91.4%)", () => {
    // These were written for, and used to tune, the earlier keyword router (98.6% there, 62% for that router on the
    // first independent set). The learned router was not tuned on them; its floor reflects that.
    const missed = ROUTING_CASES.filter((c) => !hit(c)).map((c) => c.question);
    expect(ROUTING_CASES.length - missed.length, missed.join(" | ")).toBeGreaterThanOrEqual(Math.ceil(ROUTING_CASES.length * 0.9));
    // Every follow-up case keeps its subject.
    for (const c of ROUTING_CASES.filter((x) => x.kind === "follow-up")) expect(routed(c), c.question).toEqual(expect.arrayContaining(c.must));
  });

  it("includes the evaluation questions' intended area at 80% or better (each is labelled with one area; many touch two)", () => {
    const hits = EVAL_QUESTIONS.filter((q) => routeQuestion(q.question).areas.includes(q.category)).length;
    // Measured 2026-11-29: 287 of 352 (81.5%); 73.6% with the scored keyword router, 56.6% with the first one.
    expect(hits / EVAL_QUESTIONS.length).toBeGreaterThanOrEqual(0.8);
  });

  it("recognises synonyms without the technical word, and a follow-up without the earlier question routes on its own", () => {
    expect(routeQuestion("Why did Jesus have to die for our sins?").areas).toContain("doctrine");
    // Known misroute, kept visible rather than removed (2026-11-29): the learned router reads "Messiah ... crucified"
    // as Scripture and history, with doctrine at 0.37, just under the 0.4 threshold. The answer still gets Scripture
    // and the framework (which covers the atonement). If routing changes, update this line. (Phase 5 retraining after
    // the vocabulary additions: the same two areas, history now first.)
    expect(routeQuestion("Why did the Messiah have to suffer and be crucified?").areas).toEqual(["history", "scripture"]);
    expect(routeQuestion("Has anything been dug up that confirms the Bible?").areas).toContain("history");
    expect(routeQuestion("And in John 21:15?").areas).toContain("scripture");
    expect(routeQuestion("And in John 21:15?", { previous: ["What does the Greek word for love in John 3:16 mean?"] }).areas).toContain("languages");
    // A follow-up keeps the word study's original-language area; a longer question on a new subject doesn't get it
    // (Phase 5, QC-1: before, every question after a word study kept it).
    expect(routeQuestion("Is it used anywhere else?", { previous: ["What is the Hebrew word chesed and why is it hard to translate?"] }).areas).toContain("languages");
    for (const q of ["What does born again mean? My coworker asked if I was born again and I said I was raised in church.", "What does repentance mean in everyday life for someone who has been a Christian for a long time?"]) {
      for (const earlier of ["What is the Hebrew word chesed and why is it hard to translate?", "What does the Greek word agape mean?"]) {
        expect(routeQuestion(q, { previous: [earlier] }).areas, `${earlier} → ${q}`).not.toContain("languages");
      }
    }
    // "Romans 12" is the letter, not the Roman Empire.
    expect(routeQuestion("What does Romans 12:1-2 ask of believers?").areas).not.toContain("history");
    // Each part of a question with several is read on its own too.
    expect(routeQuestion("What does the Greek word for love in John 3:16 mean, and how was it understood in the first century?").areas).toEqual(expect.arrayContaining(["languages", "history"]));
  });

  it("stays precise: a modest number of areas, and original-language retrieval only when a language is involved", () => {
    const all = [...UNSEEN_CASES, ...UNSEEN_CASES_2];
    const avg = all.reduce((n, c) => n + routed(c).length, 0) / all.length;
    // Measured 1.98.
    expect(avg).toBeLessThan(2.2);
    // Languages adds retrieval (and input tokens): added where no language was needed or reasonable in at most 2%.
    const unneeded = all.filter((c) => routed(c).includes("languages") && !c.must.includes("languages") && !(c.ok ?? []).includes("languages"));
    expect(unneeded.length / all.length).toBeLessThanOrEqual(0.02);
    for (const q of ["What does John 3:16 mean?", "What does this mean?", "Explain Romans 8:28", "What is the meaning of the parable of the sower?"]) {
      expect(routeQuestion(q).areas, q).not.toContain("languages");
    }
  });

  // Timed as in tests/support/timing.ts: the fastest of three readings of the whole set, under 2 ms per question × the
  // machine factor (1 on a machine at least as fast as the reference, at most 2.5).
  it("is fast: well under a millisecond per question (no AI call), under 2 ms on a reference-speed machine", async () => {
    await expectLatency("routeQuestion, per question", () => () => {
      for (const q of EVAL_QUESTIONS) routeQuestion(q.question);
    }, 2, EVAL_QUESTIONS.length);
  }, 60_000);

  it("the committed model is exactly what the training corpora produce (deterministic; retrain after editing a corpus)", () => {
    const saved = JSON.parse(readFileSync("src/lib/biblical-ai/routing-model.json", "utf8")) as { weights: unknown; examples: number };
    const { train: corpus } = loadCorpus();
    expect(saved.examples).toBe(corpus.length);
    expect(train(corpus)).toEqual(saved.weights);
  }, 120_000);

  it("the training corpora and the independent test sets share no question", () => {
    const norm = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const corpus = new Set([...loadCorpus().train, ...loadCorpus().followUps].map((e) => norm(e.q)));
    const overlap = [...UNSEEN_CASES, ...UNSEEN_CASES_2].filter((c) => corpus.has(norm(c.question))).map((c) => c.question);
    expect(overlap).toEqual([]);
  });
});

/**
 * Phase 5, QC-1 (6 December 2026): in a conversation, a question on a new subject is routed as if it were asked alone,
 * so the earlier subject's guidance and original-language data don't reach it; a follow-up keeps the earlier
 * question's areas. The pairs are phrases written for QC-1; the rates use the retrieval development questions.
 */
describe("earlier questions in a conversation (QC-1)", () => {
  /** Earlier questions on different subjects, written for QC-1. */
  const EARLIER = [
    "What does 1 Corinthians 15:29 mean by being baptized for the dead?",
    "What does the Hebrew word chesed mean?",
    "My mother died last month and I can't stop crying. Where is God in this?",
    "Is there archaeological evidence for King David?",
    "How do I explain the Trinity to a Muslim friend?",
    "What did the early church fathers teach about baptism?",
    "Why did Jonah run from Nineveh in Jonah 1?",
  ];

  it("a question on its own subject gets the areas it gets alone, whatever was asked before it", () => {
    // Before: a possessive ("its elders"), four words or fewer, or an opening such as "why" or "is it" made a question a
    // follow-up, and every other question kept a little of the earlier areas.
    const pairs: [string, string][] = [
      ["Sorry, I meant Romans 8:38.", "How should a church choose its elders and deacons?"],
      ["What does the Hebrew word chesed mean?", "What is grace?"],
      ["Is there archaeological evidence for King David?", "Is it wrong to be cremated?"],
      ["How do I explain the Trinity to a Muslim friend?", "Who was Melchizedek?"],
      ["What did the early church fathers teach about baptism?", "Why did Jesus die?"],
      ["My mother died last month and I can't stop crying. Where is God in this?", "What is the gospel?"],
      ["What does the Greek word agape mean?", "How do I deal with lust?"],
    ];
    for (const [earlier, q] of pairs) {
      expect(routeQuestion(q, { previous: [earlier] }).areas, `${earlier} → ${q}`).toEqual(routeQuestion(q).areas);
      expect(routeWithData(q, { previous: [earlier] }).areas, `${earlier} → ${q} (as the app routes, with its data)`).toEqual(routeWithData(q).areas);
    }
  });

  it("a follow-up still keeps the earlier question's areas", () => {
    const fathers = "What did the early church fathers teach about baptism?";
    expect(routeQuestion("Did they believe that too?").areas).not.toContain("doctrine");
    expect(routeQuestion("Did they believe that too?", { previous: [fathers] }).areas).toContain("doctrine");
    expect(routeQuestion("Is it used anywhere else?", { previous: ["What does the Hebrew word chesed mean?"] }).areas).toContain("languages");
    expect(routeQuestion("And in John 21:15?", { previous: ["What does the Greek word for love in John 3:16 mean?"] }).areas).toContain("languages");
    // A follow-up that only the pronoun rule recognises (follow-up.ts's test, used alone, would drop the earlier area).
    const disagree = "Do Catholics and Baptists still disagree about it?";
    expect(pointsBack(disagree)).toBe(false);
    expect(routeQuestion(disagree).areas).not.toContain("history");
    expect(routeQuestion(disagree, { previous: [fathers] }).areas).toContain("history");
  });

  it("each retrieval development question asked after seven unrelated ones: areas unchanged in 97% of the pairs or more, original-language data added in at most 12 of 2,464", () => {
    let changed = 0;
    let languages = 0;
    for (const { question } of EVAL_QUESTIONS) {
      const alone = routeWithData(question).areas;
      for (const earlier of EARLIER) {
        const after = routeWithData(question, { previous: [earlier] }).areas;
        if (after.some((a) => !alone.includes(a)) || alone.some((a) => !after.includes(a))) changed++;
        if (after.includes("languages") && !alone.includes("languages")) languages++;
      }
    }
    const pairs = EVAL_QUESTIONS.length * EARLIER.length;
    // Measured: 71 of 2,464 (2.9%) and 11. Before QC-1's routing change: 930 (37.7%) and 82.
    expect(pairs).toBe(2464);
    expect(changed / pairs).toBeLessThanOrEqual(0.03);
    expect(languages).toBeLessThanOrEqual(12);
  }, 30_000); // 2,464 routed pairs took 7 s on a 4-core test machine, past the 5 s default; the assertions are unchanged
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
