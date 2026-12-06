/**
 * Whether a question in a conversation points back to what came before (Phase 5, QC-1). In retrieval, only a question
 * that points back gets the earlier question's passages, words and topics; a question that changes the subject is
 * retrieved as if it were asked alone. Routing adds one looser rule to this test, a short question with a personal or
 * demonstrative pronoun, to decide whether the earlier question's areas are kept (routing.ts).
 */
import { normalizeText, STOP_WORDS } from "./retrieval-text";

// ── Cues that move from the earlier passage ────────────────────────────────────────────────────────────────────────

/** The verses after it: "the next verse", "keep reading", "what comes next". */
export const NEXT = /\b(?:next|following)\s+(?:verse|verses|line|part)\b|\bverses? after\b|\bkeep reading\b|\bread on\b|\bwhat comes next\b/i;
/** What happened after it: "after that", "what happened next", "then what". */
export const AFTER = /\b(?:right\s+)?after (?:that|this)\b|\bwhat happen(?:ed|s) (?:next|then)\b|\bthen what\b|\bafterwards?\b|\bwhat did (?:he|she|they) do next\b/i;
/** The verses before it: "before that", "the previous verses", "what led up to". */
export const BEFORE = /\bbefore (?:that|this)\b|\b(?:previous|preceding) verses?\b|\bverses? before\b|\bwhat led up to\b/i;
/** Its parallels elsewhere: "where else", "the other gospels", "quoted". */
export const PARALLEL = /\bwhere else\b|\banywhere else\b|\belsewhere\b|\bother gospels?\b|\bparallel\b|\bother accounts?\b|\btold (?:again|elsewhere)\b|\bquote[ds]?\b|\bquoting\b|\bnew testament use\b/i;
/** A verse number with no book: "verse 12", "verses 3–5". */
export const VERSE_N = /\bverses?\s+(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\b/i;
/** A chapter number with no book: "chapter 4". */
export const CHAPTER_N = /\bchapter\s+(\d{1,3})\b/i;

// ── Pointing back ─────────────────────────────────────────────────────────────────────────────────────────────────

/** "It" as a dummy subject ("is it okay to…", "what does it mean to…", "is it true that…"), not pointing back. */
export const DUMMY_IT = /\bit\s+(?:(?:is|was|'s)\s+)?(?:[\w'’-]+\s+){1,4}(?:to|that)\b/i;
/** …but not "is it related to…", "is it used to…": the earlier word or passage, compared with something. */
export const RELATED_TO = /\b(?:related|connected|linked|similar|equivalent|compared|close|tied|used|applied|translated|attached|referring|referred|akin|identical|opposite)\s+to$/i;
/** A conversational opening that carries on from before ("And…", "But…", "Wait,", "Ok so…", "What about…"; not "So many…"). */
const CARRIES_ON = /^(?:and|but|or|then|also|wait|ok(?:ay)?|so(?!\s+(?:many|much|far|often|long)\b)|(?:what|how)\s+about)\b|^in\s+what\s+(?:way|sense)\s*[?.!]*$|^(?:the\s+)?same\s+(?:for|in|with|thing|root|word|here|there|meaning|idea|question)\b|^same\s*[?.!]*$/i;
/** A correction of the earlier question or answer ("No, I meant…", "Sorry, the other one", "Not that verse"). */
const CORRECTS = /^(?:(?:no|nope|sorry)\s*[,.!]|(?:no|sorry)?\s*i\s+meant\b|not\s+that\s+(?:one|verse|passage|part|book|chapter|story)\b|that['’]s\s+not\s+what\s+i\b)/i;
/** Opens with a pronoun that has nothing to stand for in the question ("Does that apply…", "Why did he…", "Explain it"). */
const OPENS_BACK = [
  /^(?:is|was|does|did|do|can|could|would|should|will|are|were|has|have)\s+(?:that|these|those|he|she|they|it)\b/i,
  /^(?:why|how|when|where|who|what|which)\s+(?:did|does|do|is|was|were|are|would|could|should|can|will|has|had)\s+(?:he|she|they|that|these|those|him|her|them|it)\b/i,
  /^(?:what|who|where|when|why|how|which)(?:['’]s|\s+(?:is|was|are|were|does|did|do))\s+(?:its|his|her|their)\b/i,
  /^which\s+one\b(?!\s+of\b)/i,
  /\b(?:quote|quotes|quoted|mean|means|say|says|said|read|apply|use|used|explain|teach|teaches|interpret|understand|translate)\s+(?:it|them|(?:that|this)(?=\s*(?:[?.!,]|$|\s+(?:this|today|tonight|tomorrow|now|here)\b)))\b/i,
];
/** Ends with a pronoun for something not in it ("Who wrote it?", "Why did God allow that?") or adds to it ("Paul too?"). */
const ENDS_BACK = /\b(?:it|them|that|this|him|her|those|these|too|also|as\s+well|either)\s*[?.!]*$/i;
/** Words that ask for more of the same answer, not for a new subject ("elaborate", "another example", "make it shorter"). */
const MORE_OF = new Set(["elaborate", "expand", "continue", "deeper", "example", "examples", "detail", "details", "keep", "clarify", "unpack", "summarize", "summarise", "summary", "simpler", "shorter", "briefly", "again"]);
/** The cues above, all of them, for taking out of the subject words. */
const CUES = new RegExp([NEXT, AFTER, BEFORE, PARALLEL, VERSE_N, CHAPTER_N].map((re) => re.source).join("|"), "gi");
/** Names what came before: "that verse", "the same guy", "the next chapter", "you said", "the meek one", "the servant there". */
const NAMES_BACK = /\b(?:(?:that|this|those|these|the\s+same)\s+(?:verse|verses|passage|passages|chapter|story|psalm|parable|text|guy|man|woman|person|people|book|letter|word|one|law|laws|command(?:ment)?s?)|you\s+(?:said|mentioned|wrote|quoted|meant|mean)|your\s+(?:last\s+)?answer|the\s+(?:next|previous|last|first)\s+(?:verse|chapter|one))\b|^the\s+\w+\s+one\b|\bthe\s+\w+\s+there\s*[?.!]*$/i;

/**
 * A text's own subject words: not stop words, numbers, words that ask for more or follow-up cues ("Tell me more",
 * "Why?", "Verse 12?", "Keep reading", "What happened next?" have none).
 */
function subjectWords(text: string): string[] {
  return normalizeText(text.replace(CUES, " ")).split(" ").filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !MORE_OF.has(w) && !/^\d+$/.test(w));
}

/**
 * A question that points back to the conversation, so it is about what the member asked before: it carries on from
 * it or corrects it; opens with a pronoun that stands for nothing in the question; names what came before; has no
 * subject words of its own ("Tell me more", "Why?", "Keep reading"); or is a short sentence that ends with such a
 * pronoun ("Who wrote it?"). Read in its first sentence, as a question that stands alone often has a second sentence
 * about what the first one named.
 *
 * Measured on development questions only (Phase 5, QC-1): it fires on none of the 352 standalone questions of the
 * retrieval development set; on 2 of set K's 150 standalone questions, both of which name their own passage, so nothing
 * earlier is used; on 9 of K's 10 follow-ups ("Honestly which soil am I?" after the parable of the sower is missed); and,
 * on phrases written for this check, on 54 of 55 follow-ups ("Elaborate on the second point" is missed) and 1 of 50
 * questions on a new subject ("Is it wrong to want this?"). The test retrieval used before, "six content words or fewer,
 * or a word such as it, that or he", passed 95 of the 119 standalone questions of set K that name no passage; the
 * router's, "twelve words or fewer with a pronoun, or four words or fewer", passes 106 of the 502 development questions
 * above.
 */
export function pointsBack(question: string): boolean {
  const q = question.trim().replace(/^["'“‘(\s]+/, "");
  const first = q.split(/(?<=[.?!]["'”’)]?)\s+/)[0] ?? q;
  if (CARRIES_ON.test(q) || CORRECTS.test(q) || NAMES_BACK.test(first) || !subjectWords(q).length) return true;
  if (ENDS_BACK.test(first) && subjectWords(first).length <= 2 && !/["“”]/.test(first)) return true;
  if (!OPENS_BACK.some((re) => re.test(first))) return false;
  const dummy = DUMMY_IT.exec(first);
  return !dummy || RELATED_TO.test(dummy[0]);
}
