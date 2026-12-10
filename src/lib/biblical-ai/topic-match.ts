import { parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { findScriptureReferences } from "./references";
import { isStopWord, normalizeText, stem } from "./retrieval-text";
import { TOPICS, type Topic } from "./topic-index";

/**
 * Which curated topics (topic-index.ts) a question names. An alias matches when its words appear together in one
 * sentence of the question (as stems); each word counts by how distinctive it is (`weight`, from the BSB's word
 * frequencies on the server: "melchizedek" counts fully, "people" or "god" little), and the alias appearing word for
 * word counts for more. The strongest topics are returned, so a question about two subjects gets both.
 *
 * How an alias is read (Phase 5, after the live pilot and two independent reviews: members write with context, "my
 * friend says…", "our pastor mentioned on Sunday…", and loose readings were matching whole topics by accident):
 * - one word ("sabbath"): the word appears. Someone in the member's life who is only the one who said something, or
 *   whose something it is ("my friend says…", "our pastor mentioned…", "my friend's son"), and the day something
 *   was said or happened ("last Sunday", "in Sunday school"), do not name a topic by themselves: it is who said it or
 *   when, not the subject. "My kids won't listen", "What should a pastor preach about?" and "Can I work on Sundays?"
 *   are still about the kids, the pastor and the day.
 * - one meaningful word with small words that carry its sense ("no friends", "book of joel", "my job"): every word of
 *   it, in order, with at most one other word between ("my new job"), and not a word that is a subject of its own
 *   ("make my marriage work" is not "my work") nor whose something it is ("my dad's job").
 * - several meaningful words ("god good", "lose salvation"): all of them close together in one sentence, in any order
 *   ("God is good and all-powerful"); not one in each of two sentences, and not with a word that is only whose
 *   something it is ("If God is good, why is my best friend's son ill?" is not "good friend").
 * - a phrase: a wording the index lists as one (`phrases`: "my son died", "sow a seed"), or one of three words or more
 *   whose meaningful words are common ones ("right with god", "jesus come back", "father and the son"). Its words in
 *   order, the small words included, since they carry the sense: "right for God to punish" is not "right with God",
 *   "Why did Jesus come to earth?" is not "Jesus comes back", "my father and my son" is not "the Father and the Son",
 *   and "Why did God's Son have to die?" is not "my son died". Small words may come between ("Jesus is coming back"),
 *   and one other word ("my oldest son died"), but not a word that turns it round ("my son almost died").
 * - a wording the index counts only as written (`exact`): a single word in that form only ("singleness", not "every
 *   single morning"), two words or more only side by side and in those forms ("I'm single" is not "I'm a single mom",
 *   and "I'm forgiven" is not "I forgive").
 * - a chapter or verse ("romans 8", "1 timothy 2"): the question names that chapter, and, when it names a verse of
 *   it, a verse the topic's passages include. "John 1:1" is not "1 John"; "3 John 2" is not "2 John".
 * - only small words ("read the bible"): the whole phrase.
 * In every reading a word that is whose something it is cannot end the match: "I lost my wife's trust" is not "lost
 * my wife".
 *
 * The longest reading wins: a topic matched only by words that a stronger match also uses, within a longer wording, is
 * part of that wording, not a second subject. "The fear of the Lord" is not also fear, "my job" is not also Job, "no
 * friends" is not also friendship, and "good and all-powerful" names the problem of evil rather than God's power on its
 * own. This goes by the places in the question, not the words: in "What is grace, and how do law and grace fit
 * together?" the first "grace" still stands by itself, and the "God" of "God's will" is not the "God" of "God is good"
 * a sentence later.
 *
 * A second subject stands beside the first: a topic named by words of its own, elsewhere in the question and not
 * among the first topic's wordings, counts even when the first is named far more strongly ("predestination and free
 * will"). Readings that compete for the same words count only when close to the best.
 */

interface PreparedAlias {
  /** Stems of every word, in order. */
  seq: string[];
  /** The words as the index writes them. */
  raw: string[];
  /** Distinct stems of the meaningful words. */
  content: string[];
  /** Names a number ("666", "10 commandments") or a chapter ("romans 8"): read exactly. */
  digit: boolean;
  /** The chapter or verses the alias names, if it is a reference. */
  ref: ScriptureRef | null;
  /** The topic's own name: its first alias, or its title. */
  primary: boolean;
  /** The word itself, when only this form of it counts (topic-index.ts `exact`). */
  only: string | null;
  /** Listed by the index as a phrase (topic-index.ts `phrases`): every word of it, in order. */
  phrase: boolean;
  /** Two words or more that the index counts only side by side (topic-index.ts `exact`). */
  strict: boolean;
}
interface PreparedTopic {
  topic: Topic;
  aliases: PreparedAlias[];
  /** The topic's passages, parsed (for aliases that are references). */
  passages: ScriptureRef[] | null;
  /** The meaningful words (stems) of its title and of every wording the index lists for it. */
  vocabulary: Set<string>;
}

/** Curly apostrophes as typed on a phone, made straight ("friend’s" is "friend's"). */
const straight = (s: string) => s.replace(/[‘’ʼ]/g, "'");
const words = (s: string) => normalizeText(straight(s).replace(/'s\b/g, "")).split(" ").filter(Boolean);

/** "romans 8", "1 corinthians 13", "jeremiah 29 11", "isaiah 7 14": a book and its numbers, as a reference. */
function aliasReference(alias: string): ScriptureRef | null {
  const m = alias.match(/^((?:[1-3] )?[a-z][a-z ]*?) (\d{1,3})(?: (\d{1,3}))?$/);
  return m ? parseReference(m[3] ? `${m[1]} ${m[2]}:${m[3]}` : `${m[1]} ${m[2]}`) : null;
}

let prepared: PreparedTopic[] | null = null;
/** Stems that are a topic's name by themselves ("marriage", "friend"): a subject of their own wherever they stand. */
let nameStems: Set<string> = new Set();
function topics(): PreparedTopic[] {
  if (prepared) return prepared;
  nameStems = new Set();
  prepared = TOPICS.map((topic) => {
    const title = words(topic.title.replace(/^the /i, "")).join(" ");
    const aliases = [...topic.aliases, ...(topic.phrases ?? [])].map((a, i): PreparedAlias => {
      const t = words(a);
      const stop = t.map(isStopWord);
      const seq = t.map(stem);
      if (t.length === 1 && !stop[0]) nameStems.add(seq[0]!);
      const listed = Boolean(topic.exact?.includes(a));
      return { seq, raw: t, content: [...new Set(seq.filter((_, k) => !stop[k]))], digit: /\d/.test(a), ref: aliasReference(t.join(" ")), primary: i === 0 || t.join(" ") === title, only: t.length === 1 && listed ? t[0]! : null, phrase: i >= topic.aliases.length, strict: t.length > 1 && listed };
    });
    const vocabulary = new Set([...words(topic.title).filter((w) => !isStopWord(w)).map(stem), ...aliases.flatMap((a) => a.content)]);
    return { topic, passages: null, aliases, vocabulary };
  });
  return prepared;
}

/** A word of the question. */
interface QWord {
  /** Its place among the question's words. */
  at: number;
  /** The word as written (lower case). */
  raw: string;
  stem: string;
  stop: boolean;
  sentence: number;
  /**
   * Not one of the subject's words: who said something or whose something it is ("my friend says", "our pastor's"),
   * when it happened ("last Sunday"), or an "ill" that is not how someone is ("ill pray for him").
   */
  framed: boolean;
  /** Whose something it is: the word carries a possessive 's ("my wife's trust", "Ruth's husband"). */
  owner: boolean;
}

/** People in a member's own life, as whose something it is ("my friend's son"). */
const PEOPLE = new Set(
  "friend pastor preacher minister coworker colleague boss manager neighbor neighbour roommate flatmate housemate husband wife spouse mum mom mother dad father son daughter kid child brother sister grandma grandmother granny nan grandpa grandfather grandad aunt auntie uncle cousin nephew niece parent girlfriend boyfriend fiance fiancee mate buddy leader group class"
    .split(" ")
    .map(stem),
);
/**
 * Those of them a member quotes ("my friend says", "our pastor mentioned"). Children are left out: a member's child is
 * theirs to raise, so "my kids think church is boring" is about the kids.
 */
const SPEAKERS = new Set([...PEOPLE].filter((p) => !"son daughter kid child nephew niece".split(" ").map(stem).includes(p)));
const OWNERS = new Set("my our his her their your a an".split(" "));
/** What such a person does when they are the source of what the question is about, as said of one person. */
const REPORTS = new Set(
  "says said tells told thinks thought believes believed mentions mentioned asks asked claims claimed argues argued insists insisted teaches taught preaches preached texted sends sent posts posted shares shared quotes quoted explains explained warns warned reckons reckoned".split(
    " ",
  ),
);
/** The same of several ("my parents say", "our friends think"). Of one person these are what they are to do or may do. */
const REPORTS_PLURAL = new Set("say tell think believe mention ask claim argue insist teach preach text send post share quote explain warn reckon".split(" "));
/** "keeps saying", "was telling me", "is always asking". */
const REPORTING = new Set("saying telling asking insisting texting sending posting quoting preaching claiming arguing teaching mentioning sharing warning".split(" "));
const KEEPS = new Set("keeps kept is was are were been".split(" "));

/** Days and times, as members say when something happened ("last Sunday", "this morning", "in Sunday school"). */
const TIMES = new Set("sunday monday tuesday wednesday thursday friday saturday morning evening night week weekend month year".split(" ").map(stem));
/** One occasion: "last Sunday", "this past week", "one morning". */
const OCCASION = new Set("last this next one that".split(" "));
/** A habit: "on Sunday", "every week". When, only if the sentence is about what someone said then. */
const HABIT = new Set("on every each".split(" "));
/** What a day is the day of ("Sunday school", "Sunday morning", "the Sunday sermon"). */
const DAY_PARTS = new Set("school service services morning night evening afternoon sermon message class dinner lunch brunch best".split(" "));

/**
 * Whether the "ill" at `k` says how someone is: "is ill", "fell ill", "seriously ill", "was still ill", "how ill is
 * she", "my ill mother", "the ill". Anywhere else it is "I'll" typed without its apostrophe ("ill pray for him", "I
 * don't know how ill pay rent") or the "ill" of "speak ill of", and no subject of the question.
 */
const BEING = new Set("'s is am are was were be been being im i'm he's she's hes shes feel feels felt feeling fall falls fell fallen get gets got getting become becomes became taken look looks looked seem seems seemed the".split(" "));
const VERY = new Set("very really seriously terminally chronically critically mentally gravely quite extremely desperately".split(" "));
const SO = new Set("so too still that this".split(" "));
function illSaysHow(raw: string[], k: number): boolean {
  const prev = raw[k - 1] ?? "";
  const next = raw[k + 1] ?? "";
  if (BEING.has(prev) || VERY.has(prev) || PEOPLE.has(stem(prev)) || PEOPLE.has(stem(next)) || next === "health" || next === "people" || next === "person") return true;
  return (SO.has(prev) && BEING.has(raw[k - 2] ?? "")) || (prev === "how" && BEING.has(next));
}
/** What the member is to do toward the one who said it: "I have to obey them", "I should honor her". */
const OWED = /(?:^| )(?:i|we) (?:have to|must|should|need to|ought to|am supposed to|are supposed to|have got to) (?:[a-z']+ ){1,3}(?:them|him|her)(?: |$)/;

/**
 * Whether the person at `k` is quoted: what they said follows within three words ("my friend always says"), and is not
 * what the member is to do toward them.
 */
function quoted(raw: string[], k: number): boolean {
  const several = /[^s]s$/.test(raw[k]!);
  for (let j = k + 1; j < raw.length && j <= k + 3; j++) {
    const w = raw[j]!;
    // "my kids to believe", "our pastor to preach": what they are to do, not what they said.
    if (w === "to") return false;
    const said = REPORTS.has(w) || (several && REPORTS_PLURAL.has(w)) || (REPORTING.has(w) && raw.slice(k + 1, j).some((x) => KEEPS.has(x) || (several && x === "keep")));
    // "My parents say I have to obey them": they are whom the question is about, as well as who said it.
    if (said) return !OWED.test(raw.slice(j + 1).join(" "));
  }
  return false;
}

function questionWords(question: string): QWord[] {
  const out: QWord[] = [];
  straight(question)
    .replace(/'s\b/g, " 's")
    .split(/(?<=[.?!])\s+|\n+/)
    .forEach((sentence, si) => {
      const raw = normalizeText(sentence).split(" ").filter(Boolean);
      const from = out.length;
      const times: number[] = [];
      raw.forEach((w, k) => {
        if (w === "'s") return;
        const s = stem(w);
        const stop = isStopWord(w);
        // "my best friend", "our old Baptist pastor", "my friend's": the owner within the three words before.
        const before = raw.slice(Math.max(0, k - 3), k);
        const possessive = raw[k + 1] === "'s";
        let framed = PEOPLE.has(s) && (possessive || (SPEAKERS.has(s) && before.some((b) => OWNERS.has(b)) && quoted(raw, k)));
        if (w === "ill" && !illSaysHow(raw, k)) framed = true;
        if (TIMES.has(s)) {
          if (possessive || DAY_PARTS.has(raw[k + 1] ?? "")) framed = true;
          else if (before.slice(-2).some((b) => OCCASION.has(b))) {
            framed = true;
            // "What I did last night": the "last" is part of when, and no Last Supper.
            for (const o of out.slice(Math.max(from, out.length - 2))) if (OCCASION.has(o.raw) || o.raw === "past") o.framed = true;
          }
          else if (before.slice(-2).some((b) => HABIT.has(b))) times.push(out.length);
        }
        out.push({ at: out.length, raw: w, stem: s, stop, sentence: si, framed, owner: possessive && !stop });
      });
      // "Our pastor said on Sunday that…": the day is when it was said. "Can I work on Sundays?": the day is the subject.
      if (out.slice(from).some((w) => w.framed && SPEAKERS.has(w.stem) && !w.owner)) for (const i of times) out[i]!.framed = true;
    });
  return out;
}

/** Words that turn a phrase round, so that it cannot be read across them ("my son almost died", "Jesus did not come back"). */
const TURNS = new Set("not never no nor almost nearly hardly barely if unless dont didnt doesnt wont cant isnt wasnt arent werent hasnt havent hadnt wouldnt couldnt shouldnt aint".split(" "));
const turns = (w: QWord) => TURNS.has(w.raw) || w.raw.endsWith("n't");
/** Whose something is: between a phrase's words these change what it says ("the Father and my son"). */
const POSSESSORS = new Set("my our your his her their".split(" "));

/** How far apart the words of an alias may stand. */
interface Reading {
  /** Other words allowed between two neighbouring words of the alias. */
  step: number;
  /** Other words allowed in all. */
  total: number;
  /** Of those, how many may be meaningful words, and which. */
  content: number;
  passes: (w: QWord) => boolean;
}
/** Word for word. */
const EXACT: Reading = { step: 0, total: 0, content: 0, passes: () => false };
/** One meaningful word and its small words: "my new job", "no real friends". */
const CLOSE: Reading = { step: 1, total: 1, content: 1, passes: (w) => !w.owner && !nameStems.has(w.stem) };
/** A phrase: "Jesus is definitely coming back", "my oldest son has just died". */
const PHRASE: Reading = { step: 3, total: 4, content: 1, passes: () => true };

/**
 * Where `needle` stands in `hay`: its words in order in one sentence, as far apart as `r` allows. Small words may be
 * passed over, but not ones that turn the sense round or say whose something is; nothing may be passed over after a
 * word that is whose something it is ("my son's friend died" is not "my son died"), and such a word cannot be the last
 * ("lost my wife's trust" is not "lost my wife").
 */
function inOrder(hay: QWord[], needle: string[], r: Reading): number[] | null {
  for (let i = 0; i < hay.length; i++) {
    if (hay[i]!.stem !== needle[0]) continue;
    const at = [i];
    let cur = i;
    let passed = 0;
    let content = 0;
    let k = 1;
    for (; k < needle.length; k++) {
      let found = -1;
      for (let j = cur + 1; j < hay.length && hay[j]!.sentence === hay[i]!.sentence; j++) {
        const w = hay[j]!;
        if (w.stem === needle[k]) {
          found = j;
          break;
        }
        if (hay[cur]!.owner || j - cur > r.step || ++passed > r.total || turns(w) || (w.stop ? POSSESSORS.has(w.raw) : ++content > r.content || !r.passes(w))) break;
      }
      if (found < 0) break;
      at.push(found);
      cur = found;
    }
    if (k === needle.length && !hay[cur]!.owner) return at;
  }
  return null;
}

/** Where `raw` stands in `hay` as written: the same words, side by side in one sentence, not ending on whose something it is. */
function asWritten(hay: QWord[], raw: string[]): number[] | null {
  for (let i = 0; i + raw.length <= hay.length; i++) {
    if (raw.every((w, k) => hay[i + k]!.raw === w && hay[i + k]!.sentence === hay[i]!.sentence) && !hay[i + raw.length - 1]!.owner) return raw.map((_, k) => i + k);
  }
  return null;
}

/** Where all of `set` stand among `span` consecutive words of one sentence of `hay`, in any order. */
function together(hay: QWord[], set: string[], span: number): number[] | null {
  for (let i = 0; i < hay.length; i++) {
    if (!set.includes(hay[i]!.stem)) continue;
    const seen = new Set<string>();
    const at: number[] = [];
    for (let j = i; j < hay.length && j < i + span && hay[j]!.sentence === hay[i]!.sentence; j++) {
      if (!set.includes(hay[j]!.stem)) continue;
      seen.add(hay[j]!.stem);
      at.push(hay[j]!.at);
    }
    if (seen.size === set.length) return at;
  }
  return null;
}

function sameChapter(a: ScriptureRef, b: ScriptureRef): boolean {
  return a.bookId === b.bookId && a.chapter <= (b.chapterEnd ?? b.chapter) && b.chapter <= (a.chapterEnd ?? a.chapter);
}
/** Whether two references share a verse (a reference without verses is its whole chapter). */
function sharesVerse(a: ScriptureRef, b: ScriptureRef): boolean {
  if (!sameChapter(a, b)) return false;
  if (a.verseStart === undefined || b.verseStart === undefined || a.chapterEnd !== undefined || b.chapterEnd !== undefined) return true;
  return a.verseStart <= (b.verseEnd ?? b.verseStart) && b.verseStart <= (a.verseEnd ?? a.verseStart);
}

export interface TopicMatch {
  topic: Topic;
  score: number;
  /** The question's words (stems) that matched the topic. */
  stems?: string[];
  /** How many words the alias that matched has. */
  words?: number;
  /** Where in the question the alias that matched stands (the places of its words among the question's). */
  at?: number[];
}

/** Minimum score for a topic to count: one distinctive word, or a common phrase. */
export const TOPIC_MIN_SCORE = 0.6;
/** For a topic's own name ("gospel", "heaven", "fear"), which is often a common word. */
const PRIMARY_MIN_SCORE = 0.5;

/**
 * The topics a question names, strongest first (at most `max`; weaker ones only if close to the best). `weight` says
 * how distinctive a word stem is (0–1); without it every word counts fully.
 */
export function matchTopics(question: string, max = 3, weight: (s: string) => number = () => 1): TopicMatch[] {
  const all = topics();
  const q = questionWords(question);
  const content = q.filter((w) => !w.stop);
  // Whoever only said something, or whose something it is, is not one of a subject's words either.
  const free = content.filter((w) => !w.framed);
  let refs: ScriptureRef[] | null = null;
  const out: TopicMatch[] = [];
  const vocabulary = new Map<string, Set<string>>();
  for (const p of all) {
    let best: TopicMatch | null = null;
    for (const a of p.aliases) {
      const exact = a.seq.length < 2 ? null : a.strict ? asWritten(q, a.raw) : inOrder(q, a.seq, EXACT);
      let score: number;
      let at: number[];
      if (a.ref) {
        // A chapter or verse: the question names it, and a verse it names is one the topic's passages include.
        refs ??= findScriptureReferences(question);
        p.passages ??= p.topic.passages.map((x) => parseReference(x)).filter((r): r is ScriptureRef => Boolean(r));
        const named = refs.filter((r) => sameChapter(r, a.ref!));
        if (!named.some((r) => r.verseStart === undefined || (sharesVerse(r, a.ref!) && (a.ref!.verseStart !== undefined || p.passages!.some((t) => sharesVerse(r, t)))))) continue;
        score = a.content.reduce((s, c) => s + weight(c), 0) + 0.5 + 0.25 * (a.seq.length - 1);
        at = [];
      } else if (a.digit || !a.content.length) {
        // A number that is not a chapter ("666", "feeding the 5000"), or small words only: the whole phrase.
        const found = a.seq.length >= 2 ? exact : q.filter((w) => w.stem === a.seq[0]).map((w) => w.at);
        if (!found?.length) continue;
        score = a.content.length ? a.content.reduce((s, c) => s + weight(c), 0) + (exact ? 0.5 + 0.25 * (a.seq.length - a.content.length) : 0) : 0.35 * a.seq.length;
        at = found;
      } else if (a.seq.length === 1) {
        const uses = content.filter((w) => w.stem === a.seq[0] && (!a.only || w.raw === a.only));
        if (!uses.length) continue;
        const subject = uses.filter((w) => !w.framed);
        score = weight(a.seq[0]!) * (subject.length ? 1 : 0.4);
        at = (subject.length ? subject : uses).map((w) => w.at);
      } else if (a.content.length === 1 && !a.phrase) {
        // One meaningful word and the small words that carry its sense: all of it, in order, close together.
        const found = exact ?? (a.strict ? null : inOrder(q, a.seq, CLOSE));
        if (!found || found.some((i) => q[i]!.framed && !q[i]!.stop)) continue;
        score = weight(a.content[0]!) + (exact ? 0.5 + 0.25 * (a.seq.length - 1) : 0.25);
        at = found;
      } else {
        const sum = a.content.reduce((s, c) => s + weight(c), 0);
        // A phrase (listed as one, or three words or more whose meaningful words are common): its words in order.
        const phrase = a.phrase || (a.seq.length >= 3 && sum < 1);
        const found = exact ?? (a.strict ? null : phrase ? inOrder(q, a.seq, PHRASE) : together(free, a.content, a.content.length + 3));
        if (!found) continue;
        // A phrase's small words are part of what was matched ("why did God let this"), a little less than word for word.
        score = sum + (exact ? 0.5 + 0.25 * (a.seq.length - a.content.length) : phrase ? 0.25 + 0.15 * (a.seq.length - a.content.length) : 0);
        at = found;
      }
      if (score < (a.primary && a.seq.length === 1 ? PRIMARY_MIN_SCORE : TOPIC_MIN_SCORE)) continue;
      if (!best || score > best.score) best = { topic: p.topic, score, stems: a.content, words: a.seq.length, at };
    }
    if (best) {
      out.push(best);
      vocabulary.set(p.topic.id, p.vocabulary);
    }
  }
  out.sort((a, b) => b.score - a.score);
  // The longest reading wins: a match that stands only where a stronger match's longer wording stands is dropped.
  const within = (m: TopicMatch, o: TopicMatch) => m.at!.length > 0 && m.at!.every((i) => o.at!.includes(i)) && (m.stems!.length < o.stems!.length || (m.words === 1 && o.words! > 1) || m.at!.length < o.at!.length);
  const kept = out.filter((m) => !out.some((o) => o !== m && o.score > m.score && within(m, o)));
  // Of several readings of the same words, only those close to the best count. A topic named by words of its own, in
  // another place and belonging to none of the stronger topics' wordings, is a second subject however strongly the
  // first is named: "predestination and free will" is about both, though "free will" word for word scores far higher
  // than the one word "predestination".
  const top = kept[0]?.score ?? 0;
  const chosen: TopicMatch[] = [];
  for (const m of kept) {
    const apart = m.at!.length > 0 && chosen.every((o) => !m.at!.some((i) => o.at!.includes(i)) && !m.stems!.some((s) => vocabulary.get(o.topic.id)!.has(s)));
    if (m.score >= top * 0.6 || apart) chosen.push(m);
  }
  return chosen.slice(0, max);
}

/**
 * The question without who said something, whose something it is and when it happened ("our pastor mentioned on
 * Sunday that we should fast" is about fasting): the words to match curated passages by, one by one.
 */
export function subjectText(question: string): string {
  return questionWords(question)
    .filter((w) => !w.framed)
    .map((w) => w.raw)
    .join(" ");
}

/**
 * The words (stems) that stand within a longer wording naming one of the `named` topics: in "Why should I trust the
 * Bible?" the word "trust" belongs to "trust the Bible", and by itself is not also a question about trusting God.
 */
export function withinWordings(question: string, named: readonly TopicMatch[]): Set<string> {
  const at = new Set(named.filter((m) => (m.words ?? 0) > 1).flatMap((m) => m.at ?? []));
  return new Set(
    questionWords(question)
      .filter((w) => at.has(w.at))
      .map((w) => w.stem),
  );
}

/**
 * The wordings a topic is described by where single words are matched (ranking by wording here, and the curated
 * passages matched one by one): its title and aliases, without the wordings the index counts only as written and
 * without the title's own forms of those words. "Dating and singleness" counts "singleness" only as written, so "every
 * single day" is not described by it; "Abuse and violence…" counts "abusive" and "abused me", so "substance abuse" is
 * not. Phrases are not listed either: their words apart say nothing.
 */
export function describedBy(topic: Topic): string[] {
  const exact = topic.exact ?? [];
  const written = new Set(exact.flatMap((a) => words(a).filter((w) => !isStopWord(w)).map(stem)));
  return [words(topic.title).filter((w) => !written.has(stem(w))).join(" "), ...topic.aliases.filter((a) => !exact.includes(a))];
}

interface TopicDoc {
  topic: Topic;
  /** Stems of the topic's title and aliases. */
  named: Set<string>;
  /** Of those, the ones that name the topic by themselves: a word of its title, or an alias that is that one word. */
  names: Set<string>;
  /** Stems of the words of its key passages (supplied by the server; empty without it). */
  text: Set<string>;
}
/** The topics as ranked, built once for each source of passage words (the server's, or none). */
const docsFor = new WeakMap<(t: Topic) => string, TopicDoc[]>();
const noPassageWords = (): string => "";

/** How distinctive what a question says beside the topics it names must be, to be ranked as a second subject. */
const LEFT_OVER_MIN = 1;

/**
 * Topics ranked by how much of the question's meaningful wording they cover: a word in a topic's title or aliases counts
 * fully, a word in its key passages' text partly, each by how distinctive it is (`weight`). Unlike `matchTopics`, no
 * alias has to appear whole, so "Can I be saved by being a good person?" reaches faith and works through "saved",
 * "good" and "works" in its aliases and passages. Returns topics covering at least `minCoverage` of the question.
 *
 * Who said something, whose something it is and when it happened are not wording to rank on ("my daughter's kids" is
 * not about daughters).
 *
 * `named`: the topics the question names (matchTopics). Their words are accounted for: every word of the question
 * that belongs to one of their names or wordings, not only the wording that matched ("Should I keep the Sabbath on
 * Saturday or Sunday?" names the Sabbath, whose wordings include "Sunday"). Only the rest of the question is ranked,
 * and only when enough of it is left to be a second subject: at least two meaningful words, distinctive together, and
 * a topic must cover `minCoverage` of the whole question with them ("Does God allow remarriage after divorce?" names
 * divorce; "God allow" is not then most of the question, and it is not ranked as a question about evil).
 * "How do I become a Christian" names the gospel, and the one word left over does not also make it a question about
 * every topic with "Christian" in its name.
 */
export function rankTopics(question: string, weight: (s: string) => number, passageWords: (t: Topic) => string = noPassageWords, max = 3, minCoverage = 0.5, named: readonly TopicMatch[] = []): TopicMatch[] {
  const content = (s: string) => words(s).filter((w) => !isStopWord(w)).map(stem);
  let docs = docsFor.get(passageWords);
  docs ??= TOPICS.map((topic) => {
    const [title, ...aliases] = describedBy(topic);
    const alone = aliases.filter((a) => words(a).length === 1);
    return { topic, named: new Set([title!, ...aliases].flatMap(content)), names: new Set([title!, ...alone].flatMap(content)), text: new Set(content(passageWords(topic))) };
  });
  docsFor.set(passageWords, docs);
  const known = topics();
  const explained = new Set(named.flatMap((m) => [...(m.stems ?? []), ...(known.find((p) => p.topic.id === m.topic.id)?.vocabulary ?? [])]));
  const said = [...new Set(questionWords(question).filter((w) => !w.stop && !w.framed && !w.owner).map((w) => w.stem))];
  const qStems = said.filter((s) => !explained.has(s));
  const left = qStems.reduce((s, q) => s + weight(q), 0);
  if (left <= 0 || (named.length > 0 && (qStems.length < 2 || left < LEFT_OVER_MIN))) return [];
  // Coverage is of everything the question says, so what the named topics leave must itself be most of the question.
  const total = said.reduce((s, q) => s + weight(q), 0);
  const out: (TopicMatch & { named: number })[] = [];
  for (const d of docs) {
    let own = 0;
    let all = 0;
    const stems: string[] = [];
    for (const q of qStems) {
      const w = weight(q);
      if (d.named.has(q)) {
        own += w;
        all += w;
        stems.push(q);
      } else if (d.text.has(q)) all += 0.4 * w;
    }
    // At least one distinctive word must be in the topic's own name or aliases, not just its passages, and one of the
    // words must name the topic by itself: "speak" does not name the gifts, though "speak in tongues" is one of their
    // wordings; "die" does not name suicide, though "want to die" does; and "Jesus" and "Lord" do not name God's
    // forgiveness, though "Jesus forgive" and "Lord forgive" are among its wordings.
    if (own < 0.4 || !stems.some((s) => d.names.has(s))) continue;
    const coverage = all / total;
    if (coverage >= minCoverage) out.push({ topic: d.topic, score: coverage, stems, named: own });
  }
  // Equal coverage: the topic whose own name holds more of the question first.
  out.sort((a, b) => b.score - a.score || b.named - a.named);
  return out.slice(0, max).map(({ topic, score, stems }) => ({ topic, score, stems }));
}
