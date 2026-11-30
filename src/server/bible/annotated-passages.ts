import "server-only";
import { parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { normalizeText, stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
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

const words = (s: string) =>
  normalizeText(s)
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map(stem);

function build(): Doc[] {
  const byRef = new Map<string, { ref: ScriptureRef; described: string[] }>();
  for (const t of TOPICS) {
    for (const p of t.passages) {
      const ref = parseReference(p);
      if (!ref) continue;
      let d = byRef.get(p);
      if (!d) byRef.set(p, (d = { ref, described: [] }));
      d.described.push(t.title, ...t.aliases);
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
 * distinctive word in its description. Returns at most `max`, best first, with scores.
 */
export function annotatedPassages(question: string, weight: (s: string) => number, max = 8): { ref: ScriptureRef; reference: string; score: number }[] {
  docs ??= build();
  const n = docs.length;
  const q = [...new Set(words(question))];
  if (!q.length) return [];
  const scored: { ref: ScriptureRef; reference: string; score: number; described: number }[] = [];
  for (const d of docs) {
    let score = 0;
    let described = 0;
    for (const s of q) {
      const w = d.terms.get(s);
      if (!w) continue;
      const idf = Math.log(1 + (n - (df!.get(s) ?? 0) + 0.5) / ((df!.get(s) ?? 0) + 0.5));
      score += w * idf * weight(s) * (1.2 / (1 + 0.2 * (d.length / avg)));
      if (w === 1) described += weight(s);
    }
    if (score > 0 && (described >= 0.9 || (described >= 0.5 && score >= 2.5))) scored.push({ ref: d.ref, reference: d.reference, score, described });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, max).map(({ ref, reference, score }) => ({ ref, reference, score }));
}
