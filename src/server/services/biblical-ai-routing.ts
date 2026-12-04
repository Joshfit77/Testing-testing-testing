import "server-only";
import type { CategoryId } from "@/lib/biblical-ai/config";
import { routeQuestion, type Route } from "@/lib/biblical-ai/routing";
import { stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import type { TopicGroup } from "@/lib/biblical-ai/topic-index";
import { matchTopics } from "@/lib/biblical-ai/topic-match";
import { lexiconEntry } from "@/server/bible/original-languages";
import { exactEntriesForWord, isLoanword } from "@/server/bible/original-terms";
import { termWeight, usedAsEnglish } from "@/server/bible/question-vocabulary";
import { correctSpelling } from "@/server/bible/spelling";
import { documentFrequency } from "@/server/bible/verse-index";

/**
 * Question routing with the app's data. The learned router (lib/biblical-ai/routing.ts) reads the question's wording;
 * two signals from the verified data are added on top, each adding at most one area and never removing one:
 *   - a curated topic the question clearly names (topic-index.ts): its group says what kind of help the question needs
 *     ("Is the Bible legit?" → apologetics; "What does the Bible say about anger?" → personal);
 *   - an original-language word it names that the lexicon knows ("hallelujah", "ezer kenegdo") → languages, so the
 *     verified words are retrieved;
 *   - a question that weighs a preacher, teacher or ministry, or what they teach → doctrine (the biblical tests of
 *     teaching), whoever the teacher is. No teacher is named here: the wording decides;
 *   - a subject that is a matter of doctrine whatever else the question is about (creeds, the disputed books, whether
 *     being good is enough for God, which Old Testament laws apply today, sexuality, other groups' teaching about God,
 *     teaching that promises health or wealth, how Scripture is rightly interpreted) → doctrine.
 * Areas only add guidance and data to one answer; they are never shown to members as categories.
 */

const GROUP_AREA: Record<TopicGroup, CategoryId> = {
  God: "doctrine",
  Christ: "doctrine",
  "Holy Spirit": "doctrine",
  Scripture: "doctrine",
  "Creation and humanity": "doctrine",
  Sin: "doctrine",
  Salvation: "doctrine",
  Church: "doctrine",
  "Last things": "doctrine",
  "Angels and Satan": "doctrine",
  "Christian life": "personal",
  Ethics: "personal",
  Apologetics: "apologetics",
  "Named passage": "scripture",
  "People and events": "scripture",
  "Book overview": "scripture",
  "Prophecy and Messiah": "scripture",
  "Covenants and institutions": "history",
};

/**
 * A clear topic match (the matcher's own minimum): one fairly distinctive word ("anger", "propitiation") or a phrase. Chosen on the development
 * routing sets (sets 1 and 2); measured independently on the held-out set.
 */
const STRONG_TOPIC = 0.6;

/** A question about a word: its meaning, translation, pronunciation or name, a quoted word, or a very short question. */
const ABOUT_A_WORD = /\b(?:mean|means|meaning|meant|word|words|translat\w*|pronounc\w*|say it|spell\w*|name)\b|["“'‘][^"”'’]{2,30}["”'’]/i;

/**
 * Whether the question names an original-language word the lexicon knows ("hesed", "ezer kenegdo", Greek or Hebrew
 * script) and asks about it. Proper names (Antipas, Siloam) and words common in the BSB's English don't count, and a
 * word must be typed exactly as a known transliteration (no near-spelling guess, so "phone" alone isn't phōnē).
 */
function namesOriginalWord(question: string): boolean {
  // The divine name ("Why is LORD in capitals?", "Yahweh", "the tetragrammaton") is a Hebrew question.
  if (/\bLORD\b/.test(question) || /\b(?:divine name|tetragrammaton|yhwh|yahweh|jehovah(?!['’]?s\s+witness))\b/i.test(question)) return true;
  // "in the original", the Septuagint, or a choice between two renderings of a named passage ("is it 'born again' or
  // 'born from above' in John 3:3?").
  if (/\b(?:in the original|original (?:text|language|wording)|septuagint|lxx)\b/i.test(question)) return true;
  if (/["“'‘][^"”'’]{2,40}["”'’]\s*,?\s*or\s+["“'‘][^"”'’]{2,40}["”'’]/.test(question) && /\d+:\d+/.test(question)) return true;
  const aboutAWord = ABOUT_A_WORD.test(question) || question.trim().split(/\s+/).length <= 4;
  for (const w of question.replace(/[“”"‘’']/g, " ").split(/[^A-Za-z\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF-]+/)) {
    const lower = w.toLowerCase();
    if (/[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/.test(w)) return true;
    if (isLoanword(lower)) return true;
    if (lower.length < 4 || STOP_WORDS.has(lower)) continue;
    const entries = exactEntriesForWord(lower).filter((e) => !(lexiconEntry(e.strong)?.partOfSpeech ?? "N:").startsWith("N:"));
    if (!entries.length) continue;
    const df = documentFrequency(stem(lower));
    // A known transliteration the BSB's English never or hardly uses ("hevel", "hilasterion", "sabachthani") is a
    // language question on its own, cue word or not.
    // ("phone" is English: members use it in questions that have nothing to do with Greek.)
    if (df <= 3 && !usedAsEnglish(lower)) return true;
    // A transliteration the BSB keeps in its English ("Selah", "Hosanna"): its own lexicon gloss is the word itself.
    if (entries.some((e) => (lexiconEntry(e.strong)?.gloss ?? "").toLowerCase() === lower)) return true;
    // Otherwise a rare word counts when the question asks about a word ("What does 'ezer' mean?").
    if (aboutAWord && df <= 10) return true;
  }
  return false;
}

/**
 * A verdict asked for on teaching: "Is X a false teacher?", "Is her preaching biblically sound?", "Was his teaching
 * biblical?", "Is that heresy?".
 */
const VERDICT_ON_TEACHING =
  /\b(?:false|heretical)\s+(?:teacher|teaching|prophet|preacher|pastor|apostle|gospel|doctrine)s?\b|\bheres(?:y|ies)\b|\bheretic(?:al|s)?\b|\bunbiblical\b|\bbiblically\s+(?:sound|accurate|correct|faithful|solid)\b|\bsound\s+(?:doctrine|teaching|theology|preaching|teacher|preacher)\b|\b(?:is|was|are|were)\s+(?:(?:his|her|their|this|that|the)\s+)?(?:teaching|preaching|theology|message|sermons?|doctrine)\s+(?:\w+\s+){0,2}?(?:biblical|sound|orthodox|heretical)\b/i;
/** A teacher: a role, or a person's name (two capitalised words after the start of a sentence). */
const TEACHER_ROLE = /\b(?:pastor|preacher|teacher|televangelist|evangelist|bishop|prophet(?:ess)?|apostle|minister|ministry|ministries|sermons?|preaching)\b|\bon (?:tv|television|youtube)\b/i;
const A_NAME = /(?<![.?!]\s|^)\b[A-Z][a-z]+\.?\s+(?:[A-Z]\.\s*)*[A-Z][a-z]+/;
/** Following a teacher: listening, watching, their sermons or books, what they say or teach. */
const FOLLOWS = /\b(?:listen(?:s|ing)?\s+to|watch(?:es|ing)?|follow(?:s|ing)?|sermons?\s+(?:by|of|from)|preaching\s+(?:by|of)|videos?\s+(?:by|of|from)|books?\s+by|podcasts?\s+(?:by|of|from)|says?|said|teach(?:es)?|taught|claims?|preach(?:es)?)\b/i;
/** …and the member asks whether to, or whether it is safe, sound or true. */
const ASKS_TO_WEIGH = /\bshould\s+(?:i|we)\b|\bis\s+(?:it|that|this|he|she|they)\s+(?:ok(?:ay)?|safe|wise|wrong|bad|fine|right|healthy|harmful|dangerous)\b|\bworried\b|\bconcerned\b|\btrust\b|\bbiblical\b|\bsound\b|\bwarn(?:ing)?\b|\btrue\b/i;

/** Subjects that are matters of doctrine (Phase 5: the learned router gave several of them history or personal only). */
const DOCTRINE_SUBJECT = new RegExp(
  [
    String.raw`\bcreeds?\b|\bconfessions? of faith\b|\bcatechism`,
    String.raw`\bapocrypha\w*|\bdeuterocanon\w*|\bextra books\b`,
    String.raw`\b(?:still|even) appl(?:y|ies)\b|\bappl(?:y|ies) (?:to (?:us|christians|me) )?today\b|\bceremonial law`,
    String.raw`\bgay\b|\blesbian\w*|\bbisexual\w*|\bhomosexual\w*|\bsame[- ]sex\b|\blgbt\w*|\btransgender\w*`,
    String.raw`\bjehovah['’]?s witness|\bmormon\w*|\blatter[- ]day\b|\boneness\b`,
    String.raw`\bmanifest(?:ing|ation)\b|\blaw of attraction\b|\bspeak it into\b|\bname it and claim\b|\bprosperity gospel\b|\bword of faith\b|\bpositive confession\b|\bseed faith\b|\bhealth and wealth\b`,
    String.raw`\bhermeneutic\w*|\bexege\w*|\beisege\w*|\ballegor\w*`,
  ].join("|"),
  "i",
);
/** "He's a good man, isn't that enough for God?": being good, with God, heaven or being saved. */
const GOOD_ENOUGH = /\bgood (?:person|people|man|woman|enough|deeds|works)\b|\bearn (?:my |your |our |their )?(?:salvation|way)\b/i;
const GOD_OR_HEAVEN = /\b(?:god|heaven|hell|saved|salvation|judge?ment|judged)\b/i;

/** Whether a question's subject is a matter of doctrine whatever else it is about. */
export function doctrineSubject(question: string): boolean {
  return DOCTRINE_SUBJECT.test(question) || (GOOD_ENOUGH.test(question) && GOD_OR_HEAVEN.test(question));
}

/** Whether a question weighs a preacher, teacher or ministry, or what they teach. */
export function weighsTeaching(question: string): boolean {
  if (VERDICT_ON_TEACHING.test(question)) return true;
  return (TEACHER_ROLE.test(question) || A_NAME.test(question)) && FOLLOWS.test(question) && ASKS_TO_WEIGH.test(question);
}

export function routeWithData(asked: string, opts: Parameters<typeof routeQuestion>[1] = {}): Route {
  // Misspellings corrected for routing only ("trinty" → "trinity").
  const question = correctSpelling(asked);
  const route = routeQuestion(question, { ...opts, previous: (opts.previous ?? []).map(correctSpelling) });
  const areas = [...route.areas];
  const add = (a: CategoryId) => {
    if (!areas.includes(a)) areas.push(a);
  };
  const top = matchTopics(question, 1, termWeight)[0];
  if (top && top.score >= STRONG_TOPIC) add(GROUP_AREA[top.topic.group]);
  if (namesOriginalWord(question)) add("languages");
  if (weighsTeaching(question) || doctrineSubject(question)) add("doctrine");
  // Every answer rests on Scripture read in its context: the Scripture area's one line of guidance always applies.
  add("scripture");
  return { ...route, areas };
}
