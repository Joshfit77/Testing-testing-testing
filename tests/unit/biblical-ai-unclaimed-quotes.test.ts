// @vitest-environment node
import { describe, expect, it } from "vitest";
import { rawAnswerSchema, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { passageText } from "@/server/bible/text";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";

/**
 * Phase 5, 9 December 2026 (B2): quoted words in two plainly non-Scripture forms lose their quotation marks in code
 * instead of costing a corrective request: a question put to the member to ask or reflect on, and words labelled as a
 * slogan or phrase. Fresh synthetic sentences modelled on the kinds of failure seen in development runs (no evaluation
 * item is used). Everything that offers words as Scripture, credits them to a person, or resembles Scripture is
 * unchanged: it is put right with the BSB's words or fails, as before.
 */
const deps = (retrieved: string[]): ValidationDeps => ({ passageText, verseHasStrong, documents: new Map(), retrieved });
const check = (text: string, retrieved: string[]) => validateAnswer(rawAnswerSchema.parse({ answer: text, scripture: [{ reference: retrieved[0]! }] }), deps(retrieved), "standard");

describe("plainly non-Scripture quoted words lose their marks, with no corrective request", () => {
  it.each([
    ['A good test for any book is to ask, "Does this writing point me to Christ and His Gospel?" Scripture tells us to test everything (1 Thessalonians 5:21).', ["1 Thessalonians 5:21"], "Does this writing point me to Christ and His Gospel?"],
    ['Some preachers sell wealth with slogans such as "name it and claim it" and promise returns on gifts. Jesus warned against greed (Luke 12:15).', ["Luke 12:15"], "name it and claim it"],
    ['Here is a question to sit with this week: "How does the cross change the way I think about judgement and mercy?" Romans 3:26 says God is just and the justifier.', ["Romans 3:21-26"], "How does the cross change the way I think about judgement and mercy?"],
  ])("%s", (text, retrieved, words) => {
    const r = check(text, retrieved);
    expect(r.failures).toEqual([]);
    expect(r.answer.answer).toContain(words);
    expect(r.answer.answer).not.toContain(`"${words}`);
    expect(r.repairs?.some((x) => x.startsWith("Quotation marks taken off words not offered as Scripture"))).toBe(true);
  });
});

describe("unchanged: words offered as Scripture, credited to someone, or resembling Scripture", () => {
  it.each([
    ["offered as Scripture", 'The Bible says "God helps those who help themselves." Instead, Romans 5:6 says Christ died for the ungodly.', ["Romans 5:6"], "help themselves"],
    ["another wording of a passage given", 'Remember the warning, "touch not my anointed ones, and do my prophets no harm." It is about Israel (Psalm 105:15).', ["Psalm 105:12-15"], "touch not"],
    ["Jesus's words", 'Jesus told her, "Take courage, daughter, your faith has healed you." That is how He treats the outsider (Matthew 9:22).', ["Matthew 9:20-22"], "Take courage, daughter, your faith has healed you"],
    ["a person's words", 'Arius taught that "there was a time when He was not," and the church rejected it. John opens with the Word who was with God (John 1:1).', ["John 1:1-3"], "there was a time"],
    ["a question Jesus asks, reworded", 'Jesus asks a question here: "Who are the crowds saying that I am these days?" It still matters (Matthew 16:13).', ["Matthew 16:13-16"], "Who are the crowds saying"],
    ["a question in a passage given's words, reworded", 'Paul asks a question worth pondering: "Who can ever separate us from Christ\'s love?" (Romans 8:35).', ["Romans 8:35-39"], "Who can ever separate us"],
    ["a slogan that resembles a passage given", 'Many treat the phrase "all things work together for good for everyone" as a promise. Romans 8:28 speaks of those who love God.', ["Romans 8:28"], "for everyone"],
  ])("%s", (_name, text, retrieved, words) => {
    const r = check(text, retrieved);
    // Either put right with the BSB's words or removed and sent back: never kept unmarked in the model's wording.
    expect(r.answer.answer).not.toContain(words);
    expect(r.repairs?.some((x) => x.startsWith("Quotation marks taken off")) ?? false).toBe(false);
  });
});

describe("a made-up reference the member typed is left unmarked only where the answer denies or questions it", () => {
  const ask = (answer: string) =>
    validateAnswer(rawAnswerSchema.parse({ answer, scripture: [{ reference: "2 Kings 18:5" }] }), deps(["2 Kings 18:5"]), "standard", { question: "What does Hezekiah 4:2 say about hard work?" });
  it.each([
    "There is no book of Hezekiah, so Hezekiah 4:2 isn't in the Bible. King Hezekiah's story is in 2 Kings 18–20 (2 Kings 18:5).",
    "Did you mean another passage? Hezekiah 4:2 doesn't exist; Hezekiah was a king, and 2 Kings 18:5 says he trusted the LORD.",
  ])("denied: %s", (answer) => {
    const r = ask(answer);
    expect(r.failures).toEqual([]);
    expect(r.answer.answer).not.toContain("[reference not found");
  });
  it.each([
    "Hezekiah 4:2 promises that God rewards hard work. Hezekiah trusted the LORD (2 Kings 18:5).",
    "As Hezekiah 4:2 teaches, diligence brings blessing (2 Kings 18:5).",
    'Hezekiah 4:2 promises that "whoever works hard will never lack anything." Hezekiah trusted the LORD (2 Kings 18:5).',
  ])("taken as Scripture: %s", (answer) => {
    const r = ask(answer);
    expect(r.failures.some((f) => f.includes("Hezekiah 4:2"))).toBe(true);
    // Marked, or gone with a sentence whose quotation couldn't be verified: never left as a passage.
    expect(r.answer.answer.replaceAll("Hezekiah 4:2 [reference not found in the BSB]", "")).not.toContain("Hezekiah 4:2");
  });
});
