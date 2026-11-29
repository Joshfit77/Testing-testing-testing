/**
 * Automatic knowledge routing for the one Biblical AI assistant: which knowledge areas a question touches (often
 * several), so retrieval and guidance combine them. Members never choose a category. Pure and deterministic (no AI
 * call, no cost), so every rule is unit-tested; Scripture is always retrieved whatever the areas.
 */
import { findReferences } from "@/lib/bible/ai";
import { STUDY_DURATIONS, type CategoryId, type StudyDuration } from "./config";

export interface Route {
  /** Every area the question touches, most specific first. Never empty. */
  areas: CategoryId[];
  /** The main area (stored with a new conversation and in logs). */
  primary: CategoryId;
}

const PATTERNS: [CategoryId, RegExp][] = [
  ["languages", /\b(greek|hebrew|aramaic|strong'?s|lexicon|lexical|original (?:language|word|text|meaning)|word stud(?:y|ies)|transliterat\w*|morpholog\w*|parsing|tense|aorist|imperfect|perfect tense|participle|imperative|lemma|root (?:word|meaning)|etymolog\w*|[HG]\d{1,4}[A-Za-z]?\b|what (?:does|did) the word|the word ["“'‘]?\w+["”'’]? (?:mean|in)|interlinear|septuagint|lxx)\b/i],
  ["history", /\b(histor\w*|archaeolog\w*|manuscripts?|dead sea|scrolls?|codex|codices|ancient|excavat\w*|inscriptions?|empire|roman|rome|babylon\w*|assyria\w*|persia\w*|egypt\w*|pharaoh|hittites?|canaan\w*|josephus|tacitus|second temple|first century|1st century|when was .{1,40} written|who wrote|authorship|dat(?:e|ing) of|canon\w*|textual (?:criticism|variant)|variants?|culture of|customs?|church history|early church|church fathers?|apostolic fathers|councils?|creeds?|nicene|nicaea|chalcedon|reformation|reformers?|puritans?|great awakening|revivals?|missionar\w*|denomination\w*|catholic\w*|protestant\w*|eastern orthodox|martyrs?|augustine|luther|calvin|wesley|spurgeon)\b/i],
  ["apologetics", /\b(apologetic\w*|prove|proof|evidence|objections?|atheis\w*|agnostic|skeptic\w*|sceptic\w*|muslims?|islam\w*|quran|mormon\w*|jehovah'?s witness\w*|hindu\w*|buddhis\w*|cults?|contradict\w*|reliab\w*|why (?:should i |do you |would anyone )?believe|is (?:god|jesus|the bible) (?:real|true)|exist\w*|defend\w*|evangeli[sz]\w*|share (?:the|my) (?:gospel|faith)|witness\w*|worldview|evolution|science|problem of evil|other religions?|world religions?|resurrection (?:evidence|historical))\b/i],
  ["doctrine", /\b(gospel|salvation|saved|save me|repent\w*|faith|grace|justif\w*|sanctif\w*|glorif\w*|trinity|triune|deity|divinity|incarnation|holy spirit|atonement|propitiation|redemption|sin|sins|sinful|heaven|hell|judg(?:e)?ment|baptism|baptiz\w*|lord'?s supper|communion|predestin\w*|election|elect|free will|eternal security|assurance|church|doctrine\w*|theolog\w*|resurrection|second coming|return of christ|end times|eschatolog\w*|rapture|millennium|covenant\w*|law and gospel|born again|regenerat\w*|spiritual gifts?|tongues|angels?|demons?|satan)\b/i],
  ["personal", /(?:^|\s)(?:i|i'm|i've|i'll|i am|my)\b(?!\s+(?:\w+\s+)?(?:mean|understand)\b)|\b(how (?:do|can|should) (?:i|we)|struggl\w*|anxi\w*|worr\w*|fear\w*|afraid|depress\w*|grie\w*|griev\w*|lonel\w*|marriage|married|spouse|husband|wife|parent\w*|children|dating|forgiv\w*|temptation|tempted|addiction|pray(?:er|ers|ing)?|devotion\w*|quiet time|discipline|fitness|exercise|body|health|spiritual growth|grow (?:in|closer)|purpose|calling|work|money|suffering|doubt\w*|encourag\w*|comfort|disciple\w*|holiness|spiritual disciplines?|fasting|accountability|mentor\w*|christian living|daily walk)\b/i],
  ["scripture", /\b(verse|verses|chapter|passage|book of|gospel of|epistle|psalm|proverb|parable|prophec\w*|mean(?:s|ing)?|interpret\w*|context|explain|summar\w*|overview|outline|structure|cross[- ]?references?)\b/i],
];

/** The knowledge areas a question touches. `hint` (an optional area from a suggested question or a link) is included. */
export function routeQuestion(question: string, opts: { passage?: string | null; hint?: CategoryId | null } = {}): Route {
  const areas = PATTERNS.filter(([, re]) => re.test(question)).map(([id]) => id);
  if ((opts.passage || findReferences(question).length) && !areas.includes("scripture")) areas.push("scripture");
  if (opts.hint && !areas.includes(opts.hint)) areas.unshift(opts.hint);
  if (!areas.length) areas.push("scripture");
  return { areas, primary: areas[0]! };
}

/** A request, in conversation, for a personalized Bible study ("Create a 30-day study on prayer"). */
export interface StudyRequest {
  /** One of the supported lengths, or null when the member didn't give one (or gave another). */
  days: StudyDuration | null;
  topic: string;
}

const STUDY_NOUN = /\b(?:bible )?(?:study|studies|study plan|reading plan|plan|devotional|course)\b/i;
const MAKE_VERB = /\b(?:create|make|build|design|generate|write|give me|put together|set up|start|plan out|i want|i'd like|can you (?:make|create|build|give me|put together))\b/i;

/**
 * Whether a message asks for a personalized study, with its length and topic. Needs a request verb and a study noun
 * (or "N-day/week/month … study"), so ordinary questions about studying ("How should I study Romans?") aren't caught.
 */
export function parseStudyRequest(text: string): StudyRequest | null {
  const t = text.trim();
  if (t.length < 8 || t.length > 400) return null;
  const length = t.match(/\b(\d{1,3}|one|two|three|four|six|eight|twelve)[- ]?(day|week|month)s?\b/i);
  const verb = MAKE_VERB.test(t);
  if (!STUDY_NOUN.test(t) || (!verb && !length)) return null;
  if (/^(?:how|why|what|when|where|who|is|are|does|do|should)\b/i.test(t) && !verb) return null;
  let days: number | null = null;
  if (length) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, six: 6, eight: 8, twelve: 12 };
    const n = Number(length[1]) || words[length[1]!.toLowerCase()] || 0;
    const unit = length[2]!.toLowerCase();
    days = unit === "week" ? n * 7 : unit === "month" ? n * 30 : n;
  }
  const topic = (t.match(/\b(?:on|about|through|for|of|covering|into)\s+(?!a\b|an\b|the\s+next\b|me\b|\d)(.{3,160}?)[.?!]*$/i)?.[1] ?? "")
    .replace(/\b(?:please|thanks|thank you)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { days: (STUDY_DURATIONS as readonly number[]).includes(days ?? -1) ? (days as StudyDuration) : null, topic };
}
