import { normalizeText, stem, STOP_WORDS } from "./retrieval-text";
import { TOPICS, type Topic } from "./topic-index";

/**
 * Which curated topics (topic-index.ts) a question names. An alias matches when every content word of it appears in
 * the question (as a stem); each word counts by how distinctive it is (`weight`, from the BSB's word frequencies on the
 * server: "melchizedek" counts fully, "people" or "god" little), and the whole alias appearing as a phrase counts for
 * more. An alias of only common words matches only as a whole phrase ("read the bible"). The strongest topics are
 * returned, so a question about two subjects gets both.
 */

interface PreparedAlias {
  seq: string[];
  content: string[];
}
interface PreparedTopic {
  topic: Topic;
  aliases: PreparedAlias[];
}

const tokens = (s: string) => normalizeText(s.replace(/'s\b/g, "")).split(" ").filter(Boolean);

let prepared: PreparedTopic[] | null = null;
function topics(): PreparedTopic[] {
  prepared ??= TOPICS.map((topic) => ({
    topic,
    aliases: topic.aliases.map((a) => {
      const t = tokens(a);
      return { seq: t.map(stem), content: [...new Set(t.filter((w) => !STOP_WORDS.has(w)).map(stem))] };
    }),
  }));
  return prepared;
}

function containsSeq(hay: string[], needle: string[]): boolean {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export interface TopicMatch {
  topic: Topic;
  score: number;
}

/** Minimum score for a topic to count: one distinctive word, or a common phrase. */
export const TOPIC_MIN_SCORE = 0.6;

/**
 * The topics a question names, strongest first (at most `max`; weaker ones only if close to the best). `weight` says
 * how distinctive a word stem is (0–1); without it every word counts fully.
 */
export function matchTopics(question: string, max = 3, weight: (s: string) => number = () => 1): TopicMatch[] {
  const t = tokens(question);
  const seq = t.map(stem);
  const content = new Set(t.filter((w) => !STOP_WORDS.has(w)).map(stem));
  const out: TopicMatch[] = [];
  for (const p of topics()) {
    let best = 0;
    for (const a of p.aliases) {
      const phrase = a.seq.length >= 2 && containsSeq(seq, a.seq);
      let score: number;
      if (!a.content.length) {
        if (!phrase) continue;
        score = 0.35 * a.seq.length;
      } else {
        if (!a.content.every((c) => content.has(c))) continue;
        const words = a.content.reduce((s, c) => s + weight(c), 0);
        // An alias of three or more words is a phrase: matched by its words alone only when they are distinctive
        // together ("helps those who help themselves" is not matched by "help").
        if (a.seq.length >= 3 && !phrase && words < 1) continue;
        score = words + (phrase ? 0.5 + 0.25 * (a.seq.length - a.content.length) : 0);
      }
      if (score > best) best = score;
    }
    if (best >= TOPIC_MIN_SCORE) out.push({ topic: p.topic, score: best });
  }
  out.sort((a, b) => b.score - a.score);
  const top = out[0]?.score ?? 0;
  return out.filter((m) => m.score >= top * 0.6).slice(0, max);
}

interface TopicDoc {
  topic: Topic;
  /** Stems of the topic's title and aliases. */
  named: Set<string>;
  /** Stems of the words of its key passages (supplied by the server; empty without it). */
  text: Set<string>;
}
let docs: TopicDoc[] | null = null;

/**
 * Topics ranked by how much of the question's meaningful wording they cover: a word in a topic's title or aliases counts
 * fully, a word in its key passages' text partly, each by how distinctive it is (`weight`). Unlike `matchTopics`, no
 * alias has to appear whole, so "Can I be saved by being a good person?" reaches faith and works through "saved",
 * "good" and "works" in its aliases and passages. Returns topics covering at least `minCoverage` of the question.
 */
export function rankTopics(question: string, weight: (s: string) => number, passageWords: (t: Topic) => string = () => "", max = 3, minCoverage = 0.5): TopicMatch[] {
  docs ??= TOPICS.map((topic) => ({
    topic,
    named: new Set([topic.title, ...topic.aliases].flatMap((a) => tokens(a).filter((w) => !STOP_WORDS.has(w)).map(stem))),
    text: new Set(tokens(passageWords(topic)).filter((w) => !STOP_WORDS.has(w)).map(stem)),
  }));
  const qStems = [...new Set(tokens(question).filter((w) => !STOP_WORDS.has(w)).map(stem))];
  const total = qStems.reduce((s, q) => s + weight(q), 0);
  if (total <= 0) return [];
  const out: TopicMatch[] = [];
  for (const d of docs) {
    let named = 0;
    let all = 0;
    for (const q of qStems) {
      const w = weight(q);
      if (d.named.has(q)) {
        named += w;
        all += w;
      } else if (d.text.has(q)) all += 0.4 * w;
    }
    // At least one distinctive word must be in the topic's own name or aliases, not just its passages.
    if (named < 0.4) continue;
    const coverage = all / total;
    if (coverage >= minCoverage) out.push({ topic: d.topic, score: coverage });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, max);
}
