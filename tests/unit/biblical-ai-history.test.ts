// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { answerShown, historyMessages, savedAnswerText, type SavedMessage } from "@/server/services/biblical-ai";
import { SAFETY_TEXT, type ValidatedAnswer } from "@/lib/biblical-ai/answer";

/**
 * What a follow-up is asked with (Phase 5, Stage B C16): the app and both evaluation runners (phase5-biblical-answers.ts,
 * run-biblical-ai-eval.ts) use these, so follow-ups are measured with the history members' questions get. Stage B's
 * runner sent the whole earlier request (its passages included) and the answer's JSON instead.
 */
const answer = (o: Partial<ValidatedAnswer> = {}): ValidatedAnswer => ({
  title: "Romans 8:28",
  answer: "God works all things together for the good of those who love Him (Romans 8:28).",
  scripture: [{ reference: "Romans 8:28", quote: null, note: null }],
  context: null,
  originalLanguage: [],
  history: [],
  sources: [],
  notices: [],
  application: null,
  reflectionQuestions: [],
  furtherStudy: [],
  uncertainty: null,
  safety: null,
  limitations: [],
  ...o,
});

describe("the history a follow-up is asked with", () => {
  it("the last four questions and answers, each cut to its length", () => {
    const saved: SavedMessage[] = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i} `.padEnd(2000, "x") }));
    const h = historyMessages(saved);
    expect(h.map((m) => m.content.split(" ")[0])).toEqual(["2", "3", "4", "5", "6", "7", "8", "9"]);
    expect(h.filter((m) => m.role === "user").every((m) => m.content.length === 1200)).toBe(true);
    expect(h.filter((m) => m.role === "assistant").every((m) => m.content.length === 1500)).toBe(true);
    expect(historyMessages([])).toEqual([]);
  });

  it("an answer is kept as its text with the BSB passages it cites", () => {
    const text = savedAnswerText(answer());
    expect(text).toMatch(/^God works all things together/);
    expect(text).toMatch(/Scripture \(BSB\):\nRomans 8:28 — And we know that God works all things together for the good/);
  });

  it("nothing usable: the passages-only answer is what the member sees and what is kept", () => {
    const passages = [{ reference: "Romans 8:28" }, { reference: "Romans 8:29–30" }];
    const kept = answerShown(answer(), { question: "What does Romans 8:28 mean?", passages, crisis: false });
    expect(kept.usable).toBe(true);
    const none = answerShown(null, { question: "What does Romans 8:28 mean?", passages, crisis: true });
    expect(none.usable).toBe(false);
    expect(none.answer.scripture.map((s) => s.reference)).toEqual(["Romans 8:28", "Romans 8:29–30"]);
    expect(none.answer.safety).toBe(SAFETY_TEXT);
    expect(none.answer.limitations).toEqual(["The answer didn't pass the accuracy checks, so only the passages are shown."]);
    const empty = answerShown(answer({ scripture: [] }), { question: "q", passages, crisis: false });
    expect(empty.usable).toBe(false);
    expect(empty.answer.safety).toBeNull();
    expect(savedAnswerText(none.answer)).toMatch(/^A verified answer couldn't be prepared/);
  });
});
