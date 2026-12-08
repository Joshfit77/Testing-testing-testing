import "server-only";
import { parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { isStopWord, normalizeText, stem } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { describedBy } from "@/lib/biblical-ai/topic-match";
import { getPassage } from "./text";

/**
 * Passage-level search over the curated passages (document expansion). Each passage the topic index lists is described
 * by the titles and aliases of every topic that lists it (how people ask about it) and by its own BSB text, and a
 * question is matched against those descriptions passage by passage. A question that no single topic matches as a
 * whole ("Can I be saved by being a good person?") still finds the passages whose descriptions share its meaning
 * ("saved by works", "good works", "saved by grace"). The index itself is pending theological review.
 */

interface Doc {
  ref: ScriptureRef;
  reference: string;
  /** stem → weight (described: 1; passage text: 0.5) */
  terms: Map<string, number>;
  length: number;
}
let docs: Doc[] | null = null;
let df: Map<string, number> | null = null;
let avg = 0;
/** Below this a word is too common to count as one of the words a passage was found on. */
const COMMON = 0.4;
/**
 * Whom nearly every passage is about. Within the wording that named a topic they say nothing more about which passage
 * is meant ("When Jesus returns" and a passage on returning to God; "the day Jesus was born" and a man born blind);
 * brought in beside it they do ("How was God's glory shown in Jesus?" and the transfiguration).
 */
const DIVINE = new Set(["jesus", "christ", "god", "lord"].map(stem));

const words = (s: string) =>
  normalizeText(s)
    .split(" ")
    .filter((w) => w.length >= 2 && !isStopWord(w))
    .map(stem);

function build(): Doc[] {
  const byRef = new Map<string, { ref: ScriptureRef; described: string[] }>();
  for (const t of TOPICS) {
    for (const p of t.passages) {
      const ref = parseReference(p);
      if (!ref) continue;
      let d = byRef.get(p);
      if (!d) byRef.set(p, (d = { ref, described: [] }));
      // A wording that counts only as written ("manifesting", "sickness") is left out: as a stem it would stand for the
      // everyday word too ("God's love was manifested", "sick of my job"). Phrases are not listed either.
      d.described.push(...describedBy(t));
    }
  }
  df = new Map();
  const out: Doc[] = [];
  for (const [reference, d] of byRef) {
    const terms = new Map<string, number>();
    for (const s of words(d.described.join(" "))) terms.set(s, 1);
    for (const s of words(getPassage(d.ref).slice(0, 12).map((v) => v.text).join(" "))) if (!terms.has(s)) terms.set(s, 0.5);
    for (const s of terms.keys()) df.set(s, (df.get(s) ?? 0) + 1);
    out.push({ ref: d.ref, reference, terms, length: terms.size });
  }
  avg = out.reduce((a, d) => a + d.length, 0) / out.length;
  return out;
}

/**
 * The curated passages that best match a question: each question word counts by how distinctive it is (`weight`) and
 * how rare it is among the passages' descriptions; a passage must match at least two distinctive words, or one fully
 * distinctive word in its description. Returns at most `max`, best first, with scores and the question's words (stems)
 * found in each passage's description (`on`), leaving out words too common to say what a passage is about ("God",
 * "Lord", "people") and, of the words in `worded` (those within the wording that named a topic), the names of God.
 */
export function annotatedPassages(question: string, weight: (s: string) => number, max = 8, worded: ReadonlySet<string> = new Set()): { ref: ScriptureRef; reference: string; score: number; on: string[] }[] {
  docs ??= build();
  const n = docs.length;
  const q = [...new Set(words(question))];
  if (!q.length) return [];
  const scored: { ref: ScriptureRef; reference: string; score: number; described: number; on: string[] }[] = [];
  for (const d of docs) {
    let score = 0;
    let described = 0;
    const on: string[] = [];
    for (const s of q) {
      const w = d.terms.get(s);
      if (!w) continue;
      const idf = Math.log(1 + (n - (df!.get(s) ?? 0) + 0.5) / ((df!.get(s) ?? 0) + 0.5));
      score += w * idf * weight(s) * (1.2 / (1 + 0.2 * (d.length / avg)));
      if (w === 1) {
        described += weight(s);
        if (weight(s) >= COMMON && !(DIVINE.has(s) && worded.has(s))) on.push(s);
      }
    }
    if (score > 0 && (described >= 0.9 || (described >= 0.5 && score >= 2.5))) scored.push({ ref: d.ref, reference: d.reference, score, described, on });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, max).map(({ ref, reference, score, on }) => ({ ref, reference, score, on }));
}
