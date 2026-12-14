/**
 * Features of a question for the learned router, shared by the router (routing.ts) and its trainer
 * (scripts/routing/train-router.ts), so both see exactly the same thing: word stems, pairs of neighbouring stems,
 * the hand-written vocabulary's score per area, and flags for references, Bible books, biblical people, rulers and
 * peoples, first-person wording and quoted words.
 */
import { findReferences } from "@/lib/bible/find-references";
import type { CategoryId } from "./config";
import { BIBLICAL_PEOPLE, BOOK_NAMES, RULERS_AND_PEOPLES, lexiconScores, words } from "./routing-lexicon";

export const AREAS: CategoryId[] = ["scripture", "doctrine", "apologetics", "languages", "history", "personal"];

/** Very small stemmer: enough that "manuscripts", "manuscript" and "councils"/"council" share a feature. */
export function stem(w: string): string {
  let s = w.replace(/'s$/, "").replace(/^'+|'+$/g, "");
  if (s.length > 5 && s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith("es") && !s.endsWith("ses")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us")) s = s.slice(0, -1);
  return s;
}

const STOP = new Set(["the", "a", "an", "of", "to", "in", "on", "and", "is", "it", "that", "this", "for", "be", "was", "are", "with", "as", "at", "by", "or"]);

export function routingFeatures(question: string): Map<string, number> {
  const f = new Map<string, number>();
  const ws = words(question).map(stem).filter(Boolean);
  for (const w of ws) if (!STOP.has(w)) f.set(`w:${w}`, 1);
  for (let i = 0; i + 1 < ws.length; i++) f.set(`b:${ws[i]}_${ws[i + 1]}`, 1);
  const lex = lexiconScores(question);
  for (const a of AREAS) if (lex[a] > 0) f.set(`lex:${a}`, Math.min(lex[a], 8) / 4);
  if (findReferences(question).length) f.set("f:ref", 1);
  if (BOOK_NAMES.test(question)) f.set("f:book", 1);
  if (BIBLICAL_PEOPLE.test(question)) f.set("f:person", 1);
  if (RULERS_AND_PEOPLES.test(question)) f.set("f:ruler", 1);
  // "me" alone isn't first-person life ("Tell me about Ruth").
  if (/(?:^|\s)(?:i|i'm|im|i've|ive|i'll|my)\b/i.test(question)) f.set("f:first", 1);
  if (/["“'‘][a-z]+["”'’]/i.test(question)) f.set("f:quoted", 1);
  if (ws.length <= 6) f.set("f:short", 1);
  f.set("bias", 1);
  return f;
}
