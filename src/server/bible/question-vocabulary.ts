import "server-only";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { normalizeText, stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import { distinctiveness } from "./verse-index";

/**
 * How distinctive a word is in members' questions, from the routing training questions (data/routing/training*.json,
 * written for routing; no evaluation question is among them). "Christian" is rare in the BSB but common in questions,
 * so on its own it says little about which passages a question needs; "propitiation" is rare in both.
 */
let df: Map<string, number> | null = null;
/** Words used in training questions that are not about original languages (ordinary English use). */
let english: Set<string> | null = null;
let total = 0;

function load(): Map<string, number> {
  if (df) return df;
  df = new Map();
  english = new Set();
  const dir = path.join(process.cwd(), "data", "routing");
  for (const f of readdirSync(dir).filter((x) => /^training.*\.json$/.test(x))) {
    for (const row of JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { q: string; areas?: string[] }[]) {
      total++;
      if (!(row.areas ?? []).includes("languages")) for (const w of normalizeText(row.q).split(" ")) if (w) english!.add(w);
      const seen = new Set<string>();
      for (const w of normalizeText(row.q).split(" ")) {
        if (!w || STOP_WORDS.has(w)) continue;
        const s = stem(w);
        if (seen.has(s)) continue;
        seen.add(s);
        df.set(s, (df.get(s) ?? 0) + 1);
      }
    }
  }
  return df;
}

/** Whether a word appears in training questions that are not about original languages (so it is ordinary English). */
export function usedAsEnglish(word: string): boolean {
  load();
  return english!.has(word.toLowerCase());
}

/** 0–1: 1 for words in three or fewer questions, falling toward 0.15 for the commonest. */
export function questionDistinctiveness(s: string): number {
  const n = load().get(s) ?? 0;
  if (n <= 3) return 1;
  return Math.max(0.15, Math.min(1, Math.log(total / n) / Math.log(total / 3)));
}

/** A word's weight for retrieval: distinctive both in the Bible and in questions. */
export function termWeight(s: string): number {
  return Math.min(distinctiveness(s), questionDistinctiveness(s));
}
