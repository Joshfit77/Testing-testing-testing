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
