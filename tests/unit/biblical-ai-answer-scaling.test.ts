// @vitest-environment node
import { describe, it } from "vitest";
import { rawAnswerSchema, validateAnswer, type ValidationDeps } from "@/lib/biblical-ai/answer";
import { passageText } from "@/server/bible/text";
import { verseHasStrong, wordFor } from "@/server/services/biblical-ai-retrieval";
import { compileRegExpsUnoptimised, expectScaling, fresh } from "../support/timing";

// Read with regular expressions compiled the way V8 compiles them in a long-running process (tests/support/timing.ts).
compileRegExpsUnoptimised();

/**
 * Guards for the time the answer checks take on long text of many quotations, each timed as tests/support/timing.ts
 * describes (the fastest of three readings at n / 2 and at n; twice the text in under ten times the time; the limit
 * multiplied by the machine factor). The limit is the guard: each is at least about 1.5 times the slowest time read on
 * the development machine under load 4 to 9 (December 2026), and under the time read with the change it guards undone.
 * Read at n / 2, not n / 4: at a quarter of the text these inputs read 5 to 7 times faster even as they are now, and
 * under heavy load that came within reach of ten. Each input has a number no other reading uses, so nothing kept from
 * an earlier text is reused.
 */
const deps = (retrieved: string[]): ValidationDeps => ({ passageText, verseHasStrong, wordFor, documents: new Map(), retrieved });
/** `unit` repeated to `len` characters after the number `k`. */
const repeat = (unit: string, len: number, k: number) => {
  let s = `${k} `;
  while (s.length + unit.length <= len) s += unit;
  return s.trim();
};
/** An answer whose main field is `text`, past the field's cap when asked (to read how the time grows). */
const withAnswer = (text: string, refs: string[]) => ({ ...rawAnswerSchema.parse({ answer: "x", scripture: refs.map((reference) => ({ reference })) }), answer: text });

describe("answer checks on long text of quotations take time that grows with the text", () => {
  it("failing quotations, one to a sentence, at four times the answer's cap: each is removed from the text without rebuilding all of it (under 250 ms)", async () => {
    // A failing quotation's sentence was removed by building the whole text again, and reading all of it for its
    // letters, once per quotation; at 24,000 characters these read 463 to 1,229 ms that way, and 49 to 100 ms now (178
    // ms under heavy load, at a machine factor of 1.76).
    const shapes: [string, string, string[]][] = [
      ["credited by a dash", '"ab cd" — Jesus. ', ["John 3:16"]],
      ["Jesus said, one sentence each", 'Jesus said, "Fear not." ', ["Romans 8:28"]],
      ["the Bible says, one sentence each", 'The Bible says "ab cd ef". ', ["John 3:16"]],
    ];
    for (const [label, unit, refs] of shapes) {
      await expectScaling(`failing quotations: ${label}`, 24_000, (len) => {
        const a = withAnswer(repeat(unit, len, fresh()), refs);
        return () => validateAnswer(a, deps(refs), "standard", { question: "What does the Bible say about this?" });
      }, 250, { divisor: 2 });
    }
  }, 300_000);

  it("every field at its cap, of short quotations: the clause before each is read within its window, and a speaker's patterns only where their verb is (under 1,500 ms and 700 ms)", async () => {
    // Every field of the answer at its cap (n = 6,000, the main field's cap) or at half of it, filled with `unit`.
    const all = (unit: string, size: number) => {
      const k = fresh();
      const share = size / 6000;
      const f = (cap: number) => repeat(unit, Math.round(cap * share), k) || "x";
      return {
        ...rawAnswerSchema.parse({ answer: "x", scripture: [{ reference: "John 3:16" }] }),
        answer: f(6000), context: f(4000), application: f(3000), uncertainty: f(1500),
        scripture: Array.from({ length: 20 }, (_, i) => ({ reference: i === 0 ? "John 3:16" : `John 3:${i + 1}`, note: f(600) })),
        history: Array.from({ length: 10 }, () => ({ claim: f(1200), evidence: "disputed" as const })),
        reflection_questions: Array.from({ length: 8 }, () => f(400)),
        further_study: Array.from({ length: 8 }, () => f(200)),
      };
    };
    // Quotations inside quotations: 698 to 906 ms now; 1,836 to 2,561 ms with the speaker patterns tried at every place
    // (no prefilter).
    await expectScaling("every field: quotations inside quotations", 6000, (size) => {
      const a = all(`'ab "cd" ef' `, size);
      return () => validateAnswer(a as never, deps(["John 3:16"]), "deep", { question: "What does the Bible say about this?" });
    }, 1_500, { divisor: 2 });
    // A teacher asked about, "He said" before each quotation: 381 to 449 ms now; 875 to 1,195 ms with the whole sentence
    // read before each quotation (leadOf without its window).
    await expectScaling("every field: He said, a teacher asked about", 6000, (size) => {
      const a = all('He said "ab cd ef" and ', size);
      return () => validateAnswer(a as never, deps(["John 3:16"]), "deep", { question: "What does John Piper say about grace?" });
    }, 700, { divisor: 2 });
  }, 300_000);
});
