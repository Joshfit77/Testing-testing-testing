/**
 * Biblical AI answers: the structure the model must return (a forced tool call), and the deterministic checks every
 * answer passes before a member sees it. Pure (the lookups are passed in), so every rule is unit-tested.
 *
 * What is checked:
 * - every Scripture reference, in any field, exists in the BSB (otherwise it is removed or marked);
 * - every quotation of Scripture matches the BSB text of its reference word for word (punctuation and case aside);
 *   quoted wording elsewhere in the prose must match a passage cited or retrieved. Exact BSB words beside the wrong
 *   reference get the right one; another translation's wording of the passage named beside it gets the matching BSB
 *   words; words not offered as Scripture (a saying, a prayer offered to the member) lose their quotation marks;
 *   anything else is removed (checkQuotations);
 * - every original-language note names a lexical entry (Strong's number) that occurs in the verse it is about;
 * - one assistant in its own voice: no teacher's material is imported. A teacher is never brought up unasked; when the
 *   member asks about one, factual statements about that teacher may stay, but never a quotation, an imitation, or
 *   any claim of affiliation, endorsement or access to their materials. Church-history figures may be described (never
 *   quoted: every quotation must be Scripture). A question about a teacher, or for an answer "as" one, gets a fixed
 *   note;
 * - every free-text field (title, notes, explanations, history, application, questions, further study) gets the same
 *   reference, quotation and attribution checks; the crisis guidance is fixed server text;
 * - lengths are capped. Failures are listed so the server can ask once more, then removed and noted for the member.
 */
import { memberCodes, redactCodesDeep } from "@/lib/ai/member-codes";
import { z } from "zod";
import { findReferences, firstCharGuard } from "@/lib/bible/find-references";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";
import { strongBase } from "@/lib/bible/original-languages";
import { EVIDENCE_KINDS, EVIDENCE_LABEL, UNCERTAINTY_LABEL, type Depth, type EvidenceKind } from "./config";
import { normalizeReferenceText } from "./references";
import { APPROVED_TEACHERS } from "./teachers";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { DIE_TO_SELF, mentionsSelfHarm, setAsideBibleStudyDeath, setAsideTrainingIdiom } from "@/lib/safety/self-harm";
import { withoutQuotations } from "@/lib/safety/quotations";
import { CHILD, DANGER_FROM_OTHERS, DANGER_NOW } from "@/lib/safety/danger";
import {
  AWAY_FOR,
  MED_ROUTINE,
  MED_ROUTINE_AFTER,
  NOW_OR_RECENT,
  presentDangerAt,
  sentenceAt,
  TOLD_AS_PAST,
} from "@/lib/safety/present-danger";
import { recognisesMedicalEmergency } from "@/lib/safety/emergency-recognition";
import { ownEntry } from "@/lib/own-entry";

export { EVIDENCE_KINDS, EVIDENCE_LABEL, type EvidenceKind } from "./config";

const short = (n: number) => z.string().trim().max(n);
/** What the model submits (tool input). Unknown fields are dropped; every string is capped. */
export const rawAnswerSchema = z.object({
  title: short(100).optional(),
  answer: short(6000),
  scripture: z.array(z.object({ reference: short(80), quote: short(1500).optional(), note: short(600).optional() })).max(20).default([]),
  context: short(4000).optional(),
  original_language: z.array(z.object({ reference: short(80), strong: short(12), word: short(80).optional(), explanation: short(1500) })).max(10).default([]),
  history: z.array(z.object({ claim: short(1200), evidence: z.enum(EVIDENCE_KINDS) })).max(10).default([]),
  knowledge_used: z.array(short(60)).max(6).default([]),
  application: short(3000).optional(),
  reflection_questions: z.array(short(400)).max(8).default([]),
  further_study: z.array(short(200)).max(8).default([]),
  uncertainty: short(1500).optional(),
  safety: short(1200).optional(),
});
export type RawAnswer = z.infer<typeof rawAnswerSchema>;

/**
 * Repairs the mechanical shape slips models make in a structured answer, before it is checked against the schema
 * (the retest of 2026-11-30 found Haiku's answer rejected twice for its structure on 6 of 124 turns): a single string
 * where a list belongs, a list of references where objects belong, too many list items, a Strong's number with a note
 * attached, a history point with an unknown evidence label, an over-long title. Content is never invented, and the
 * answer's own text is never cut: an over-long answer still fails and is asked again. Everything is then checked as
 * before (references, quotations, words, teachers).
 */
const FIELD_TAGS = "answer|title|context|application|uncertainty|safety|history|claim|evidence|scripture|reference|quote|note|reflection_questions|further_study|original_language|explanation|strong|knowledge_used|parameter|invoke|function_calls";

/**
 * Wording that exposes how the answer is made ("the passages you were given", "the lexicon supplied with this
 * study") rewritten naturally; the meaning is kept. Haiku kept doing this despite the instructions (blind evaluation).
 * Phase 5 review of 9f745a0b: a rule rewrites the answer's own material only, never the same words in ordinary prose
 * ("The Israelites supplied materials for the tabernacle", "the texts given to Moses", "the words given to Him by the
 * Father": TR-7, WR-14, WR-18), and a singular phrase becomes a singular one, so its verb still agrees ("Your passage
 * set includes…" -> "This set of passages includes…", not "These passages includes…": TR-12).
 */
type Rewording = [RegExp, string | ((m: string, ...groups: string[]) => string)];
/** The replacement, with a capital when the words it replaces began with one. */
const likeCase = (m: string, by: string) => (/^[A-Z]/.test(m) ? by.charAt(0).toUpperCase() + by.slice(1) : by);
/** "these passages" for a plural noun; "this text", "this reading", "this set of passages" for a singular one (TR-12). */
const theseOrThis = (m: string, noun = "") =>
  likeCase(m, /s$/i.test(noun) ? "these passages" : /^material$/i.test(noun) ? "this set of passages" : `this ${noun.toLowerCase()}`);
/**
 * Where the answer's own material was given ("…here", "…with this study", "…for this question"), taken with it. Not
 * "with this question", which is as often "with this question in mind" (and "Read the passages you were given with
 * this question in mind" had become "Read these passages in mind").
 */
const GIVEN_WHERE = String.raw`(?: here| above| to me| (?:with|for|in) (?:this|the|your) study| for (?:this|the|your) question)`;
/**
 * What may follow the answer's own material named as given ("the passages you were given", "the verses provided"):
 * where it was given (GIVEN_WHERE), or anything but someone or somewhere else it was given by, to or in ("the passages
 * you were given by your pastor", "the texts given to Moses", "the verses you have been given in your reading plan":
 * WR-14, all left alone). A word or a mark is fine ("…provided show", "…given, especially Ps. 34:18").
 */
const GIVEN_END = String.raw`(?:${GIVEN_WHERE}|(?! (?:by|to|in|for|with|through|at|on|under|as|into|over|before|after|during|when|while)\b))`;
/**
 * A verb (or an adverb before one) that can follow the answer's material named with a bare participle ("The verses
 * provided show…", "The passages given are…"): Phase 5 set 7 round two, P-W. Only verbs that are not also the object
 * the participle as a verb would take ("provided comfort", "supplied hope", "provided support", "gave names").
 */
const MATERIAL_VERB = String.raw`(?:is|are|was|were|do|does|did|don['’]t|doesn['’]t|didn['’]t|can|cannot|can['’]t|could|may|might|must|should|will|would|have|has|had|show|shows|showed|say|says|said|speak|speaks|spoke|tell|tells|teach|teaches|describe|describes|mention|mentions|include|includes|contain|contains|reveal|reveals|remind|reminds|suggest|suggests|confirm|confirms|explain|explains|illustrate|illustrates|emphasi[sz]es?|affirm|affirms|point|refer|refers|also|only|together|alone|all|both|largely|mostly|clearly|directly)`;
/** GIVEN_END, or the chapter or verse the material is in after it ("…you were given in John 3", "…in chapter 3"). */
const GIVEN_END_OR_CHAPTER = String.raw`(?:(?= in (?:[1-3] )?[a-z]+\.? \d)|${GIVEN_END})`;
/** Words that make the next words a noun: "in your passage set", "from the supplied material" (TR-7, TR-12). */
const BEFORE_NOUN = "in|from|of|within|among|outside|beyond|across|throughout|into|than";
const INTERNAL_WORDING: Rewording[] = [
  // Asides about how a verse was quoted (Phase 5, Stage B: "(not quoted here)", "…, cited from memory by reference
  // only.", "Not quoted verbatim; paraphrase only."): the reference stays and the aside goes. After a semicolon only the
  // aside goes ("Walk in the light; cited by reference only."). A sentence that is only such an aside goes in
  // dropMaterialNarration, with the breaks around it kept (Phase 5 review of 9f745a0b, TR-4, TR-5).
  [/[,;]\s*(?:not quoted(?: here| verbatim| directly)?|paraphrased?(?: only| here)?|(?:cited |quoted )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?|not verbatim)\s*(?=\))/gi, ""],
  // Phase 5 review of 9f745a0b, TR-10: "(?<!\s)" starts a match only where a run of spaces begins (the same matches),
  // so a long run of spaces is not scanned again from each of its characters (here and in the "are included in the
  // supplied material and" rule below).
  [/(?<!\s)\s*\(\s*(?:not quoted(?: here| verbatim| directly)?|paraphrased?(?: only| here)?|(?:cited |quoted )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?|not verbatim)\s*\)/gi, ""],
  [/[,;:]\s*(?:(?:which|and) (?:is|are) )?(?:cited|quoted) (?:here )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?(?=[.;!?)]|$)/gi, ""],
  // Phase 5 review of 9f745a0b, TR-4: "Not quoted verbatim" and "Not quoted here" only as an aside: at the start of a
  // sentence that goes on ("Not quoted here; the point is…" -> "The point is…"), or after a semicolon or a dash. Never
  // inside a sentence, where "not" is what it says: "Hebrews 10:5 is not quoted verbatim from the Hebrew text of Psalm
  // 40" had become "Hebrews 10:5 is from the Hebrew text of Psalm 40", and "Romans 9 is not quoted here, but its point
  // is clear" had lost its verb.
  // Phase 5 set 7 round two, H-11 and P-W: only where what follows is a sentence of its own: after a semicolon or a full
  // stop, or after a comma with "but", "yet", "so" or "and", which goes too ("Not quoted verbatim, but the meaning is
  // clear: …" -> "The meaning is clear: …", not "But the meaning is clear: …"). After a colon what follows is what was
  // not quoted ("Not quoted here: the full text of Psalm 119, which is very long."), and taking the aside away had left
  // a fragment; that sentence is left as it is.
  [/(?:(?<=[.!?] )|^)Not (?:quoted (?:verbatim|here|directly|in the (?:provided|supplied|given) (?:text|passages|verses))|verbatim)(?:[;.]|,(?= (?:but|yet|so|and) )) (?:(?:a )?[Pp]araphrased?(?: only)?[;,.] )?(?:(?:but|yet|so|and),? )?(\p{Ll}?)/gmu, (_m, c = "") => c.toUpperCase()],
  [/(?<![ \t])[ \t]*[;—][ \t]*[Nn]ot (?:quoted (?:verbatim|here|directly)|verbatim)(?:[;,] (?:a )?[Pp]araphrased?(?: only)?)?(?=[.!?)]|$)/gm, ""],
  // Phase 5 review of 9f745a0b, TR-12 and M1: "passage set" as the answer's material only ("in your passage set", "Your
  // passage set includes…"), never "This passage set the tone…" or "The passage set in Gethsemane shows…". As a subject
  // it becomes the singular "this set of passages".
  [new RegExp(String.raw`\b(${BEFORE_NOUN}) (?:your|the|this) passage set\b`, "gi"), (_m, p = "") => `${p} these passages`],
  [/\b[Yy]our passage set\b/g, (m) => likeCase(m, "this set of passages")],
  [/\b(?:[Tt]he|[Tt]his) passage set(?= (?:includes|contains|covers|has|holds|lists|is|does|doesn['’]t|lacks|gives|offers)\b)/g, (m) => likeCase(m, "this set of passages")],
  // "The Job passages are included in the supplied material and show…" -> "The Job passages show…": only when a verb for
  // the same subject follows "and" (Phase 5 review of 9f745a0b, TR-8). "Psalm 23 is included in the provided passages
  // and the shepherd image runs through it" keeps its verb, and is reworded below.
  [/(?<!\s)\s+(?:are|is|were|was)\s+(?:all\s+)?included\s+in\s+(?:the|your|these)\s+(?:supplied|provided|given)\s+(?:materials?|passages|texts|readings)\s+and(?=\s+(?:show|shows|showed|describe|describes|record|records|tell|tells|say|says|speak|speaks|point|points|reveal|reveals|teach|teaches|give|gives|illustrate|illustrates|explain|explains|remind|reminds|warn|warns)\b)/gi, ""],
  // Phase 5 review of 9f745a0b, TR-7 and WR-14: "the supplied material" as a noun only ("is in the supplied material",
  // "Your provided materials cover…"). "The Israelites supplied materials for the tabernacle" and "God provided
  // material and spiritual blessings" keep their verb; "The craftsmen used the provided materials" is left alone.
  [new RegExp(String.raw`\b(${BEFORE_NOUN}) (?:the|your|this|these) (?:supplied|provided) materials?\b`, "gi"), (_m, p = "") => `${p} these passages`],
  [/\b[Yy]our (?:supplied|provided) (materials?)\b/g, (m, n) => theseOrThis(m, n)],
  [new RegExp(String.raw`\b(?:the|these) (?:Scripture |Bible )?(passages|verses|readings?|texts?) (?:that )?(?:you|I)(?:['’]ve| have) been (?:given|provided|supplied|shown)\b${GIVEN_END}`, "gi"), (m, n) => theseOrThis(m, n)],
  // "(2 Peter 3:16, not in the passages supplied, so cited by reference only)" -> "(2 Peter 3:16)": the aside is about how
  // the answer was made, not about the verse. Only inside brackets, after a comma, so no sentence loses its verb.
  [/, (?:which (?:is|are) )?not (?:in|among) (?:the|these) (?:passages|verses|readings)(?: (?:provided|supplied|given|retrieved|shown))?(?: here)?(?:, so [^()]{0,80})?\)/gi, ")"],
  // Asides about how the answer was put together, found in the live run of 2026-12-01.
  [/(?<=\d) in (?:the|these) (?:passages|verses|readings)(?: (?:provided|supplied|given|here))?(?=\s*[:,)])/gi, ""],
  // Phase 5 set 7 round two, P-IW: "in my own words" and "its cross-references" are reworded where they stand. The
  // whole sentence that held them was deleted ("Psalm 23 and its cross-references show God's care for His sheep.",
  // "In my own words, God is saying that He will never leave you."), which could empty a field. A sentence only about
  // the wording ("Its teaching is given in my own words.") goes in dropMaterialNarration, never emptying a field.
  [/(?:(?<=[.!?]\s)|^)(?:[Pp]ut |[Ss]aid |[Ss]tated )?[Ii]n my own words[,:;]\s+(\p{Ll}?)/gmu, (_m, c = "") => c.toUpperCase()],
  // Phase 5 set 7 round three: after an opening phrase, before the clause it opens, one comma stays ("To put it simply,
  // in my own words, God is…" -> "To put it simply, God is…"; it had become "To put it simply God is…"). Inside a
  // clause both go ("God, in my own words, is love." -> "God is love.").
  [/, in my own words,(?= (?:[A-Z]|(?:the|this|that|these|those|he|she|it|they|we|you|our|your|his|her|their|its|my|every|each|all|no)\b))/g, ","],
  [/, in my own words,/gi, ""],
  [/, in my own words(?=[.!?])/gi, ""],
  [/(?<!\s)\s*\(in my own words\)/gi, ""],
  [/\b(?:its|their) cross[- ]references\b/gi, "related passages"],
  [/,? as provided(?=[.;,)]|$)/gi, ""],
  [/\b(?:the|your) (?:provided|supplied) (passages|verses|readings|texts?|reading|passage|verse)\b/gi, (m, n) => theseOrThis(m, n)],
  [/[;,] (?:referenced|mentioned|named|stated|found) in the framework(?:, not in [^.;()]{0,60})?/gi, ""],
  // Phase 5 set 7 round two, P-W: not when someone or somewhere else gave it ("The passage you were given by your
  // pastor is a good place to start" had become "This passage by your pastor is…"); a chapter it is in may follow
  // ("Read the passage you were given in John 3." -> "Read this passage in John 3.").
  [new RegExp(String.raw`\b(?:the )?reading you were given\b${GIVEN_END_OR_CHAPTER}`, "gi"), "this reading"],
  [new RegExp(String.raw`\b(?:the )?passage you were given\b${GIVEN_END_OR_CHAPTER}`, "gi"), "this passage"],
  // Live evaluation, 9 December 2026: the answer's own material named as the member's ("the passages you sent", "On the
  // passages you shared", "the verses you gave me"). Only Scripture nouns, so a member's own words they shared ("the
  // note you shared", "the entry you sent") are left alone, and not when someone, somewhere or some time else is named
  // ("the verses you shared with your group", "the passage you sent earlier"). "me" or "us" after the verb is taken
  // whole (a lookahead and a backreference, so the pattern can't leave it out to pass those checks: "the verses you gave
  // me to read" is left alone, not "these passages me to read"). Not "you provided", which is as often
  // the member's own verses ("The verses you provided do not mention punishment", WR-14).
  [
    new RegExp(
      String.raw`\b(?:the|these|those) (?:Scripture |Bible )?(passages?|verses?|Scriptures|texts?|readings?)(?: (?:that|which))? you(?:['’]ve| have)? (?:sent|shared|gave|supplied)(?=((?: (?:me|us)\b)?))\2${GIVEN_END}(?! (?:earlier|before|previously|last|yesterday|today|recently|this (?:morning|week)|a (?:while|moment|minute|few \w+) ago)\b)`,
      "gi",
    ),
    (m, n) => theseOrThis(m, n),
  ],
  [/\bthe lexicon entries (?:supplied|provided|given)(?: with (?:this|the) study| here)?/gi, "the lexicon entries"],
  // "The passages were given…" is a sentence of its own and keeps its verb; "the passages that were given" is reworded.
  [new RegExp(String.raw`\b(?:the|these) (?:Scripture |Bible )?(passages|verses|readings?|texts?|Scriptures)(?: (?:that|which)(?: (?:were|was|are|is|have been|has been))?| (?:that |which )?(?:you were|I was)) (?:given|provided|supplied|shown|retrieved)\b${GIVEN_END}`, "gi"), (m, n) => theseOrThis(m, n)],
  // Phase 5 set 7 round two, P-W: "the verses provided" with nothing between is often the sentence's own verb ("The
  // verses provided comfort to the exiles" had become "These passages comfort to the exiles…", "The texts supplied
  // hope…" likewise). It names the answer's material only where that is clear: where it was given (GIVEN_WHERE), a
  // mark or the end after it ("Read the verses provided."), or a verb of its own after it ("The verses provided show…").
  [new RegExp(String.raw`\b(?:the|these) (?:Scripture |Bible )?(passages|verses|readings?|texts?|Scriptures) (?:given|provided|supplied|shown|retrieved)\b(?:${GIVEN_WHERE}|(?=[ \t]*(?:[.,;:!?)(—–]|$))|(?= ${MATERIAL_VERB}\b))`, "gi"), (m, n) => theseOrThis(m, n)],
  [/\bthe lexicon (?:supplied|provided|given)(?: with (?:this|the) study| here)?/gi, "the lexicon"],
  // "God has given verses of comfort to every generation" keeps its verb (WR-14): the passages given need "the".
  [/\b(?:the|these|your) (?:supplied|provided|given|retrieved) (?:passages|verses|readings)\b/gi, "these passages"],
  // Phase 5 review of 9f745a0b, WR-18: the original-language notes given with the study keep their own noun, so the verb
  // still agrees ("The original-language data provided with this study shows…" -> "The original-language data
  // shows…"). "Jesus passed on the words given to Him by the Father" (John 17:8) had become "…passed on the
  // original-language notes to Him…"; "the words given" and "the data given in Numbers 1" are left alone.
  [/\b((?:the|this|your) )?original[- ]language (data|words|notes|information) (?:supplied|provided|given)(?: here| with (?:this|the) study| for (?:this|the|your) question)?\b/gi, (m, d = "", n = "") => likeCase(m, `${d.toLowerCase()}original-language ${n.toLowerCase()}`)],
  // Phase 5 set 7 round two, P-W: not "the notes given here" or "the data given here", which are as often the answer's own
  // notes or other evidence ("Read the notes given here before you begin", "The data given here are too thin to date the
  // Exodus") and had become "original-language notes" and "original-language data".
  [/\b(the )?(data|notes) (?:supplied|provided|given) (?:with (?:this|the) study|for (?:this|the|your) question)\b/gi, (m, d = "", n = "") => likeCase(m, `${d.toLowerCase()}original-language ${n.toLowerCase()}`)],
];

/**
 * A sentence purely about the material the answer was made from, saying only that it lacks something (Phase 5, Stage B:
 * "The passages you have been given do not record what happened next.", "Nothing in your passage set mentions
 * dinosaurs.", "Original-language data not provided here."): it describes how the answer was made, not Scripture, so it
 * goes (see dropMaterialNarration). Phase 5 review of 9f745a0b, TR-1, WR-20: matched as a whole sentence whose subject
 * is the answer's own material and whose only claim is what that material lacks. Before, any sentence that named the
 * material and had a "not" anywhere went: the answer ("The verses you provided do not teach that God is punishing you
 * for your illness."), a reassurance ("The passages provided here show that God never leaves His people without
 * hope."), a medical caution ("The information provided here is not a substitute for advice from your doctor…"), a
 * sentence about Scripture ("The texts we have been given in Scripture are not mere human opinions.") and a limit of
 * the evidence ("Archaeological data is not available to confirm the exact route of the Exodus.", "Data not given in
 * Genesis cannot settle the exact age of the earth.").
 */
const MATERIAL_NOUN = String.raw`(?:(?:Scripture|Bible) )?(?:passages?|verses?|readings?|texts?|materials?)`;
/** The material named as given to the answer: "you have been given", "I was given", "provided here", "supplied with this study". */
const GIVEN_TO_ANSWER = String.raw`(?:(?: that| which)?(?: (?:you|I)(?:['’]ve| have) been| (?:you|I) (?:were|was))| (?:that|which) (?:were|was|are|is|have been|has been))? (?:given|provided|supplied|shown|retrieved)${GIVEN_WHERE}?`;
/**
 * The answer's own material. "These passages" alone is not: it may be the passages the answer itself cites. "The
 * verses you provided" is not either: they are the member's.
 */
const MATERIAL = String.raw`(?:(?:the|these|those|your) ${MATERIAL_NOUN}${GIVEN_TO_ANSWER}|(?:the|your) (?:supplied|provided|given|retrieved) ${MATERIAL_NOUN}|(?:the|your|this) passage set|(?:its|their) cross[- ]references|(?:the |your )?(?:original[- ]language (?:data|information|notes|words)|lexicon(?: entries)?)(?:${GIVEN_TO_ANSWER})?|(?:the |this )?(?:data|information|notes)${GIVEN_TO_ANSWER})`;
/** What it lacks: "do not record her age", "say how old he was" (not "say that grief is a sin", which is an answer). */
const LACKS = String.raw`(?:record|mention|include|name|cover|contain|address|describe|discuss|give|list|state|specify|detail|explain|tell us|speak (?:to|of|about)|say (?:how|when|where|who|whom|whose|what|which|whether|why|if|anything))`;
const LACKS_S = String.raw`(?:records|mentions|includes|names|covers|contains|addresses|describes|discusses|gives|lists|states|specifies|details|explains|tells us|speaks (?:to|of|about)|says (?:how|when|where|who|whom|whose|what|which|whether|why|if|anything))`;
const NARRATION = new RegExp(
  String.raw`^(?:${MATERIAL} (?:(?:do|does|did)(?: not|n['’]t) ${LACKS}|(?:cannot|can['’]t) (?:tell us|say)|(?:(?:is|are|was|were)(?: not|n['’]t) |not )(?:given|provided|supplied|available|included|listed|recorded|mentioned)|(?:contains?|includes?|gives?|has|have|offers?|provides?) no (?:record|mention|information|details?|data|account|description|dates?|names?)|(?:is|are) silent (?:on|about|regarding|as to))|Nothing in ${MATERIAL} ${LACKS_S}|None of ${MATERIAL} (?:${LACKS}|${LACKS_S})|There (?:is|are) no (?:record|mention|information|details?|account|description) (?:of|about|on|for|regarding) [^;:]*? in ${MATERIAL}(?=[.!?]))\b[^;:]*$`,
  "i",
);
/**
 * An outside source the member may have asked for (Phase 5 review of 9f745a0b, CI-8): a sentence saying the material
 * lacks it ("These passages do not include the King James text.") tells the member why they don't get it, and stays.
 */
const OUTSIDE_SOURCE = /\b(?:King James|KJV|NKJV|NIV|ESV|NASB|NLT|CSB|NRSV|RSV)\b|\b(?:translations?|versions?|sermons?|commentar(?:y|ies)|books?|articles?|podcasts?|lectures?|creeds?|catechisms?|confessions?)\b/i;
/**
 * A sentence that is only an aside about how the answer quoted a verse (Phase 5, Stage B: "Not quoted verbatim;
 * paraphrase only.", "Romans 8:28 is cited by reference only.", "This verse is cited from memory by reference only."):
 * it always goes. Phase 5 review of 9f745a0b, TR-5: the subject must be the verse itself (a reference, "This verse",
 * "It"); "Many scholars think Paul sometimes quoted from memory." answers a question about how Paul quoted Scripture,
 * and "This verse is often quoted from memory." says something about the verse; both stay.
 */
const QUOTE_ASIDE = /^(?:Not (?:quoted(?: (?:verbatim|here|directly|in the (?:provided|supplied|given) (?:text|passages|verses)))?|verbatim)(?:[;,.] (?:(?:a )?[Pp]araphrased?(?: only)?|[Nn]ot quoted(?: here)?))?|(?:[Cc]ited|[Qq]uoted) (?:here )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?)[.!?]?$/;
const CITED_BY = /^(.{1,80}?) (?:is |are |was |were )?(?:[Cc]ited|[Qq]uoted) (?:here )?(?:from memory|by reference)(?: only)?(?: by reference(?: only)?)?[.!?]?$/;
const CITED_SUBJECT = /^(?:It|(?:[Tt]his|[Tt]hat|[Tt]he) (?:verse|passage|text|line|reference|quotation)|(?:[Tt]hese|[Tt]hose|[Tt]he|[Bb]oth) (?:verses|passages|references|quotations))$/;
function isQuoteAside(sentence: string): boolean {
  if (QUOTE_ASIDE.test(sentence)) return true;
  const subject = CITED_BY.exec(sentence)?.[1];
  if (!subject) return false;
  if (CITED_SUBJECT.test(subject)) return true;
  // References and nothing else: "Romans 8:28", "Psalm 23 and John 10:11".
  const found = writtenReferences(subject);
  let rest = normalizeReferenceText(subject);
  for (const w of found) rest = rest.replace(w.raw, " ");
  return found.length > 0 && /^(?:[\s,;&]|\band\b)*$/.test(rest);
}
/**
 * A second clause in a sentence: "…, but these passages point to…", "…; they do not speak to dates", or an example or
 * restatement after "e.g." or "i.e." ("God speaks to this in general terms, e.g. these passages do not name a date":
 * Phase 5 review of 9f745a0b, TR-2).
 */
const JOINS_CLAUSE = /[;:]|,\s*(?:but|so|because|and|which|though|although|yet|while|whereas|since)\b|\b(?:but|because|although|though|whereas|since|so that)\b|\b(?:e\.\s?g|i\.\s?e)\./i;
/**
 * A sentence whose only addition is that it is in the answer's own words ("Its teaching is given in my own words."):
 * about how the answer was made, so it goes like narration, never emptying a field (Phase 5 set 7 round two, P-IW).
 * "In my own words" set off by a mark is reworded instead (INTERNAL_WORDING).
 */
const OWN_WORDS_ONLY = /^[^,;:(—–]{0,120}[^\s,;:(—–] in my own words[.!?]$/i;
/** The answer's own material, as NARRATION names it, for taking out of a sentence (H-11). */
const MATERIAL_IN = new RegExp(MATERIAL, "i");
/** A next sentence that opens by carrying on from the one before ("This is why…", "Yet she…", "So…"). */
const CARRIES_ON = /^(?:This|That|These|Those|Such|So|But|Yet|However|Instead|Rather|Still|Nevertheless|Nonetheless|Therefore|Thus|Nor|Even so)\b/;
/** A pronoun for someone or something already named: lower case anywhere, or opening the sentence. */
const PRONOUN = /\b(?:he|him|his|she|her|hers|it|its|they|them|their|theirs|himself|herself|itself|themselves)\b|^(?:He|Him|His|She|Her|It|Its|They|Them|Their)\b/;
/**
 * Whether a sentence (its opening words, quoted words blanked) refers back to a narration sentence before it (H-11): it
 * carries on from it, or it has a pronoun and the narration names someone or something besides its material ("how old
 * Timothy was", "this form"). "The verses provided here do not mention her name. Trust His care for her." names no one,
 * so "her" refers to someone named earlier, and the narration still goes.
 */
function refersBack(narration: string, nextHead: string): boolean {
  if (CARRIES_ON.test(nextHead)) return true;
  if (!PRONOUN.test(nextHead)) return false;
  const rest = narration.replace(MATERIAL_IN, " ").trim().replace(/^\S+\s*/, "");
  return /\b(?!(?:He|Him|His|Himself|I|You|Your|My|Me|We|Our|Us)\b)\p{Lu}\p{L}*/u.test(rest) || /\b(?:this|these|those) \p{L}{3,}/iu.test(rest);
}
/** How strong a break between sentences is: a paragraph break, a line break, or a space. */
const breakRank = (gap: string) => (gap.includes("\n\n") ? 2 : gap.includes("\n") ? 1 : 0);
/**
 * The text without its sentences purely about the material the answer was made from (NARRATION) and its asides about
 * how a verse was quoted (QUOTE_ASIDE), each dropped whole.
 * Phase 5 review of 9f745a0b: sentences are read by sentenceScan, in linear time (TR-10), never ending at an
 * abbreviation such as "cf.", "v." or "Ps." (TR-2) or inside quotation marks (TR-3), and ending at a line break as at a
 * space (TR-15); a cut at "cf." had kept "Romans 8:1, says that God condemns you", the reverse of the sentence. The
 * patterns are matched with quoted words blanked, so a "not" in Scripture's own words ("Do not let your hearts be
 * troubled") doesn't make a sentence narration. A dropped sentence leaves the larger break beside it, so paragraphs and
 * lines stay apart. A narration sentence is kept, and reworded (INTERNAL_WORDING), when it also says something else
 * (a second clause), names a passage (brackets included: "…do not mention tithing directly (see Malachi 3:10).", TR-1)
 * or an outside source (CI-8), and when nothing else the field says would be left (TR-9): "The passages you have been
 * given do not record her age." is a complete, honest answer, and emptying it had cost a corrective request.
 */
function dropMaterialNarration(text: string): string {
  const { spans, quoted } = sentenceScan(text);
  // For each sentence: 0 kept, 1 narration (dropped when something else is kept), 2 an aside (dropped).
  const kinds: number[] = [];
  // Each sentence's opening words, quoted words blanked (H-11: what a narration sentence's next sentence refers back to).
  const heads: string[] = [];
  let q = 0;
  for (const s of spans) {
    while (q < quoted.length && quoted[q]!.end <= s.start) q++;
    // Narration and asides are short; a long sentence says more, and isn't matched at all (which also bounds the work).
    const long = s.end - s.start > 300;
    const end = long ? s.start + 160 : s.end;
    const sentence = text.slice(s.start, end);
    let blanked = "";
    let at = s.start;
    for (let r = q; r < quoted.length && quoted[r]!.start < end; r++) {
      blanked += `${text.slice(at, Math.max(at, quoted[r]!.start))}""`;
      at = Math.max(at, Math.min(quoted[r]!.end, end));
    }
    blanked += text.slice(at, end);
    // An aside in brackets ("(2 Peter 3:16, not in the passages supplied…)") is reworded instead (INTERNAL_WORDING).
    const bare = sentence.replace(/\([^()]*\)/g, " ");
    const plain = blanked.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
    heads.push(plain.slice(0, 160));
    if (long) kinds.push(0);
    else if (isQuoteAside(plain)) kinds.push(2);
    else kinds.push(s.stop && (NARRATION.test(plain) || OWN_WORDS_ONLY.test(plain)) && !JOINS_CLAUSE.test(bare) && !OUTSIDE_SOURCE.test(plain) && !referencesIn(sentence).length ? 1 : 0);
  }
  // Phase 5 set 7 round two, H-11: a narration sentence the next sentence kept refers back to stays (and is reworded),
  // so no pronoun is left with nothing to refer to ("The passages you have been given do not record how old Timothy
  // was. Paul still calls him his son in the faith.", "…silent on what Mary felt. Yet she treasured these things…").
  // From the last sentence back, so the sentence next to each is known once its own fate is.
  let next = -1;
  for (let k = spans.length - 1; k >= 0; k--) {
    if (kinds[k] === 1 && next >= 0 && refersBack(heads[k]!, heads[next]!)) kinds[k] = 0;
    if (kinds[k] === 0) next = k;
  }
  const kept = kinds.includes(0);
  const goes = (kind: number | undefined) => kind === 2 || (kind === 1 && kept);
  if (!kinds.some(goes)) return text;
  const out: string[] = [];
  let gap = text.slice(0, spans[0]?.start ?? text.length);
  for (const [k, s] of spans.entries()) {
    const after = text.slice(s.end, spans[k + 1]?.start ?? text.length);
    if (goes(kinds[k])) {
      if (breakRank(after) > breakRank(gap)) gap = after;
      continue;
    }
    out.push(gap, text.slice(s.start, s.end));
    gap = after;
  }
  out.push(gap);
  return out.join("");
}

/**
 * Tool-call markup inside a field. "[^<>]*" stops at the next "<", so unclosed tags are not scanned to the end (TR-10).
 * Phase 5 set 7 round two, I-2: a tag cut off before its ">" ('<answer\n<parameter name="answer">…', '<parameter
 * name="answer"God is…', '</answer\nHe is…') goes too: its name, any name="value" pairs (the value without spaces) and
 * the spaces and one line break after it; the words after it are never taken. Each part is matched once, in a run the
 * next part can't start, so the time stays in proportion to the text.
 *
 * A stray quotation mark before the closing ">" ('<further_study">[…': live evaluation, 9 December 2026) is part of the
 * tag too.
 */
// Round four, I-2: an opening tag is markup only when what follows its name is name="value" pairs and ">", or, cut off,
// at least one such pair, a line break, the end of the text, or another "<" before any ">" on its line (round two's
// '<answer a<b> rest', a tag cut off). Words closed in angle brackets ("God is near. <Answer the call> today.") are the
// answer's own and stay; they were taken out with the brackets.
const STRUCTURE_TAG = new RegExp(
  String.raw`</(?:${FIELD_TAGS}|antml:[a-z_]+)\b(?:[^<>]*>|[ \t]*(?:\r?\n)?)|<(?:${FIELD_TAGS}|antml:[a-z_]+)\b(?:(?:[ \t\r\n]+[\w:-]+=(?:"[^"<>]*"|[\w:.-]+))*[ \t\r\n]*"?\/?>|(?:[ \t\r\n]+[\w:-]+="[\w:.-]*"?)+[ \t]*(?:\r?\n)?|[ \t]*(?:\r?\n|$)|(?=[^<>\n]*<)[ \t]*)`,
  "gi",
);
/**
 * The text without JSON closers left at its end ('}]', '"]'): its last run of spaces and such marks, when that run holds
 * two marks or more. Phase 5 review of 9f745a0b, TR-10: a scan from the end, the same as the pattern
 * /(?:\s*["\]}\[{,]){2,}\s*$/ it replaces, which went back over a long run of spaces from each of its characters.
 */
function withoutTrailingClosers(t: string): string {
  let i = t.length;
  let marks = 0;
  for (; i > 0; i--) {
    const ch = t[i - 1]!;
    if ('"]}[{,'.includes(ch)) marks++;
    else if (!/\s/.test(ch)) break;
  }
  return marks >= 2 ? t.slice(0, i) : t;
}

/** A field's text without tool-call or answer-structure fragments (see normalizeRawAnswer). */
export function stripStructure(v: unknown): unknown {
  if (typeof v !== "string") return v;
  let t = dropMaterialNarration(v);
  for (const [re, by] of INTERNAL_WORDING) t = t.replace(re, typeof by === "string" ? (m: string) => likeCase(m, by) : by);
  // Phase 5 review of 9f745a0b, TR-14: a rewording can leave a sentence that is only about the material ("God is near.
  // The lexicon entries are not available here; cited by reference only." -> "…not available here."); it goes in this
  // pass, so cleaning cleaned text changes nothing.
  t = dropMaterialNarration(t);
  // A removal at the start of the text leaves the next sentence to begin it, with a capital.
  if (t !== v && /^\p{Lu}/u.test(v.trimStart())) t = t.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  return withoutTrailingClosers(t.replace(STRUCTURE_TAG, " ").replace(/\bparameter name="[a-z_]+">?/gi, " "))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** A JSON list cut out of a text field: whole, or up to its last complete item. */
function parseEmbeddedList(tail: string): Record<string, unknown>[] | null {
  for (const text of [tail, `${tail.slice(0, tail.lastIndexOf("}") + 1)}]`]) {
    try {
      const v: unknown = JSON.parse(text);
      if (Array.isArray(v)) return v.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)));
    } catch {
      // try the next form
    }
  }
  return null;
}

/** "Genesis 12:3 (nibrekhu)" → "Genesis 12:3": a word or comment in brackets after a reference is not part of it. */
const bareReference = (x: unknown): unknown => {
  if (!x || typeof x !== "object") return x;
  const o = x as Record<string, unknown>;
  return typeof o.reference === "string" ? { ...o, reference: o.reference.replace(/\s*\([^()]*\)\s*$/, "").trim() } : x;
};

export function normalizeRawAnswer(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const a = { ...(input as Record<string, unknown>) };
  // A list the model wrote inside a text field instead of in its own field ('…buys a place. [{"reference":"Matthew
  // 20:13","quote":…'; live run of 2026-12-01): it is never shown there, and if the list's own field is empty it is read
  // from it (and then checked like any other).
  for (const k of ["answer", "context", "application", "uncertainty", "safety"]) {
    const v = a[k];
    const at = typeof v === "string" ? v.search(/\[\s*\{\s*"(?:reference|claim|strong|quote|note|evidence)"\s*:/) : -1;
    if (typeof v !== "string" || at < 0) continue;
    a[k] = v.slice(0, at).trimEnd();
    const items = parseEmbeddedList(v.slice(at));
    if (!items?.length) continue;
    const target = items.some((x) => "strong" in x) ? "original_language" : items.some((x) => "claim" in x) ? "history" : items.some((x) => "reference" in x) ? "scripture" : null;
    if (target && !(Array.isArray(a[target]) && (a[target] as unknown[]).length)) a[target] = items;
  }
  const list = (v: unknown): unknown[] | undefined => (v === undefined || v === null ? undefined : Array.isArray(v) ? v : [v]);
  const cap = (k: string, n: number, fix: (x: unknown) => unknown = (x) => x, keep: (x: unknown) => boolean = () => true) => {
    const l = list(a[k]);
    if (l === undefined) {
      delete a[k];
      return;
    }
    a[k] = l.map(fix).filter(keep).slice(0, n);
  };
  const str = (x: unknown) => typeof x === "string";
  cap("scripture", 20, (x) => bareReference(typeof x === "string" ? { reference: x } : x), (x) => Boolean(x && typeof x === "object" && typeof (x as { reference?: unknown }).reference === "string"));
  cap(
    "original_language",
    10,
    (x) => {
      if (!x || typeof x !== "object") return x;
      const o = { ...(x as Record<string, unknown>) };
      const m = typeof o.strong === "string" ? o.strong.match(/[GH]\d{1,5}[A-Za-z]?/) : null;
      if (m) o.strong = m[0];
      return bareReference(o);
    },
    (x) => Boolean(x && typeof x === "object"),
  );
  cap("history", 10, (x) => x, (x) => Boolean(x && typeof x === "object" && (EVIDENCE_KINDS as readonly string[]).includes(String((x as { evidence?: unknown }).evidence))));
  cap("knowledge_used", 6, (x) => x, (x) => str(x) && (x as string).length <= 60);
  cap("reflection_questions", 8, (x) => x, (x) => str(x) && (x as string).length <= 400);
  cap("further_study", 8, (x) => x, (x) => str(x) && (x as string).length <= 200);
  // Tool-call markup and answer-structure fragments a model sometimes leaves inside a field are never shown: tags
  // ('<parameter name="context">', '</application>'), and JSON closers left at the end of a field ('}]').
  for (const k of ["answer", "title", "context", "application", "uncertainty", "safety"]) if (k in a) a[k] = stripStructure(a[k]);
  for (const k of ["reflection_questions", "further_study"]) if (Array.isArray(a[k])) a[k] = (a[k] as unknown[]).map(stripStructure);
  for (const [k, f] of [["history", "claim"], ["scripture", "note"], ["original_language", "explanation"]] as const) {
    if (Array.isArray(a[k])) a[k] = (a[k] as unknown[]).map((x) => (x && typeof x === "object" ? { ...(x as Record<string, unknown>), [f]: stripStructure((x as Record<string, unknown>)[f]) } : x));
  }
  if (typeof a.title === "string" && a.title.length > 100) a.title = a.title.slice(0, 100).replace(/\s+\S*$/, "");
  for (const k of ["title", "context", "application", "uncertainty", "safety"]) if (a[k] === null) delete a[k];
  return a;
}

/** The JSON schema of the tool the model must call (kept in step with rawAnswerSchema by a unit test). */
export const ANSWER_TOOL = {
  name: "submit_study",
  description: "Submit the answer to the member's question. Call this exactly once with the complete answer.",
  input_schema: {
    type: "object" as const,
    properties: {
      title: { type: "string", description: "A short title for this study (at most 8 words)." },
      answer: { type: "string", description: "The biblical answer, in plain paragraphs (no headings). Cite Scripture as Book Chapter:Verse." },
      scripture: {
        type: "array",
        description: "The passages the answer rests on (at most 20), one reference per entry. Quote only exact BSB wording from the passages provided.",
        items: { type: "object", properties: { reference: { type: "string" }, quote: { type: "string" }, note: { type: "string" } }, required: ["reference"] },
      },
      context: { type: "string", description: "Literary and historical context of the passages (standard and deep)." },
      original_language: {
        type: "array",
        description: "Original-language notes, only for words listed in <original_language> (deep; at most 10), one verse per note. strong is the Strong's number with its letter, e.g. G0025 or H2617.",
        items: { type: "object", properties: { reference: { type: "string" }, strong: { type: "string" }, word: { type: "string" }, explanation: { type: "string" } }, required: ["reference", "strong", "explanation"] },
      },
      history: {
        type: "array",
        description: "Historical or archaeological points (at most 10), each labelled with one of the listed kinds of evidence.",
        items: { type: "object", properties: { claim: { type: "string" }, evidence: { type: "string", enum: [...EVIDENCE_KINDS] } }, required: ["claim", "evidence"] },
      },
      knowledge_used: {
        type: "array",
        description: "The ids of <knowledge> documents that informed this answer (at most 6). Empty when none were provided or used.",
        items: { type: "string" },
      },
      application: { type: "string", description: "Practical application (standard and deep)." },
      reflection_questions: { type: "array", items: { type: "string" }, description: "At most 8 short questions." },
      further_study: { type: "array", items: { type: "string" }, description: "References or topics for further study (at most 8, each short)." },
      uncertainty: { type: "string", description: `${UNCERTAINTY_LABEL}: only for a real disagreement among faithful Christians or a real limit of the evidence; otherwise leave it out.` },
      safety: { type: "string", description: "Only for crisis, abuse, self-harm, medical or immediate danger: where to get help now." },
    },
    // The title is asked for (Haiku left it out of most answers when it was optional); an answer without one is still
    // accepted (rawAnswerSchema) and gets a title from the member's question.
    required: ["title", "answer", "scripture"],
  },
};

export interface ScriptureItem {
  reference: string;
  /** The verified quotation (BSB wording), when the model quoted and the quotation matched. */
  quote: string | null;
  note: string | null;
}
export interface LanguageItem {
  reference: string;
  strong: string;
  word: string | null;
  explanation: string;
}
/** A credit a source's licence requires (shown at the end of the answer); only for sources marked as requiring it. */
export interface SourceCredit {
  attribution: string;
  url: string | null;
}
export interface ValidatedAnswer {
  title: string;
  answer: string;
  scripture: ScriptureItem[];
  context: string | null;
  originalLanguage: LanguageItem[];
  history: { claim: string; evidence: EvidenceKind }[];
  /** Credits required by the licences of the knowledge used (usually empty). */
  sources: SourceCredit[];
  /** Fixed notes from the server (absent in answers saved before they existed). */
  notices?: string[];
  application: string | null;
  reflectionQuestions: string[];
  furtherStudy: string[];
  uncertainty: string | null;
  safety: string | null;
  /** What the checks removed, said plainly to the member ("A quotation that didn't match the BSB was removed."). */
  limitations: string[];
}

export interface SourceDocument {
  id: string;
  author: string;
  title: string;
  url: string;
  publishedOn: string | null;
  body: string;
  /** The credit its source's licence requires, or null when none is required (then nothing is shown). */
  attribution: string | null;
}

export interface ValidationDeps {
  /** The BSB text of a reference, or null when the BSB doesn't have it. */
  passageText: (ref: ScriptureRef) => string | null;
  /** Whether the lexical entry occurs in that verse (original-language data). */
  verseHasStrong: (ref: ScriptureRef, strong: string) => boolean;
  /** The word as written in that verse for the entry (shown instead of the model's spelling). */
  wordFor?: (ref: ScriptureRef, strong: string) => string | null;
  /** Approved documents retrieved for this question, by id. */
  documents: Map<string, SourceDocument>;
  /** Passages retrieved for this question (formatted references), whose wording may be quoted in the prose. */
  retrieved: string[];
  /**
   * The verified original-language words given with the question (as written and their lemmas). When present, Greek
   * or Hebrew script in the answer must be one of them: the model's own spelling or memory of a word isn't shown.
   */
  originalWords?: string[];
  /** The lexicon glosses and definitions of those words, which the answer may quote as a word's meaning. */
  originalGlosses?: string[];
  /** The transliterations of those words: a short meaning in quotation marks straight after one is a gloss. */
  originalTransliterations?: string[];
}

export interface ValidationResult {
  answer: ValidatedAnswer;
  /** Problems the model should correct on a retry (empty when the answer passed every check as it was). */
  failures: string[];
  /**
   * What the checks put right without asking the model again (a reference corrected, quotation marks taken off a
   * saying, a quotation replaced with the BSB's words, a list quotation left out), for evaluations to count.
   */
  repairs?: string[];
  /**
   * How to put the failures right, where the checks can tell (the BSB words a quotation should have, the passage its
   * words are really from, or to take its quotation marks off). For the corrective request only (Phase 5, Stage B C11).
   */
  hints?: string[];
}

/** For comparing wording: letters and digits only, lower case, single spaces. */
export function normalizeWords(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/'/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The most words an ellipsis may leave out between two parts of a quotation. */
export const MAX_ELLIPSIS_GAP = 20;

/**
 * Whether a quotation is the passage's wording. Without an ellipsis: the whole quotation appears in the text. With
 * ellipses: every part has at least three words, the parts appear in order, and no ellipsis skips more than
 * MAX_ELLIPSIS_GAP words, so "everyone who believes … shall … perish" can't turn John 3:16 around.
 */
/** Greek or Hebrew without accents, breathings, vowel points or final forms, for comparing words. */
export function foldScript(word: string): string {
  return word
    .normalize("NFD")
    .replace(/[\u0300-\u036F\u0591-\u05C7]/g, "")
    .replace(/ς/g, "σ")
    .replace(/[ךםןףץ]/g, (ch) => ({ ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" })[ch]!)
    .toLowerCase()
    .replace(/[^\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/g, "");
}

/** The share of a quotation's words (four or more) that appear in a passage: 0 to 1. */
export function sharedWords(quote: string, text: string): number {
  const words = normalizeWords(quote).split(" ").filter(Boolean);
  if (words.length < 4) return 0;
  const inText = new Set(normalizeWords(text).split(" ").filter(Boolean));
  return words.filter((w) => inText.has(w)).length / words.length;
}

/** Words that carry no content of their own, for telling a phrase of a verse from a common phrase. */
const STOPWORDS = new Set(
  "a an the and or but of to in on at by for with from as is are was were be been being am it its this that these those he she they we you i me him her them us my your his their our who whom which what not no so if then than all any will shall would should can could may might must do does did have has had into upon unto also there here when where how why up out about over just only very own same such some more most other each every both nor too yet let".split(" "),
);
/** Words a quotation can't end on: a stretch that stops on one is a fragment ("…for the good of"). */
const DANGLING = new Set("a an the and or but nor of to in on at by for with from into unto upon that which who whom whose as than".split(" "));
export function contentWords(text: string): string[] {
  return wordsOf(text).filter((w) => !STOPWORDS.has(w));
}

/** Whether a quotation reads as one of these verses in other words: most of its words, or of its content words, are in it. */
function looseRendering(inner: string, verses: string[]): boolean {
  const content = [...new Set(contentWords(inner))];
  return verses.some((v) => {
    if (sharedWords(inner, v) >= 0.6) return true;
    const inVerse = new Set(normalizeWords(v).split(" "));
    const shared = content.filter((w) => inVerse.has(w)).length;
    return shared >= 2 && shared / Math.max(1, content.length) >= 0.6;
  });
}

/** Words before "not" that make a command or a question of it ("Do not fear", "shall not perish"). */
const AUXILIARIES = new Set("do does did will shall can must be is are was were".split(" "));
/**
 * Words that tie the word after them to the phrase before it: a stretch that starts after one leaves its subject
 * behind ("the love of | money is the root of all kinds of evil").
 */
const BOUND_BEFORE = new Set("of my your his her its our their thy thine whose".split(" "));
/** Words that deny, as normalizeWords writes them. */
const NEGATORS = new Set("not no never nor neither none nothing nobody nowhere cannot cant dont doesnt didnt wont isnt arent wasnt werent shouldnt wouldnt couldnt hasnt havent hadnt shant mustnt".split(" "));
/** A first word that may differ from the BSB's without changing what is said ("the fruit of the vine" for "this fruit…"). */
const LEADING_ARTICLES = new Set("the a an this that these those".split(" "));
/** Words just before a stretch that make it a supposition ("Do you think that | I have come to bring peace…?"). */
const SUPPOSING_END = /\b(?:think|thinks|suppose|supposes|assume|assumes|imagine|imagines)(?: that)?$/;
/** Words that start a new phrase: a stretch may stop before one ("the LORD your God | with all your heart"). */
const PHRASE_START = new Set("and but or nor for so yet with in on at by from as because when while if until unless since after before through into upon among over under without within against about".split(" "));
/** A word without a common ending, for telling one word in two forms ("works", "work"). */
const stemOf = (w: string) => /^(.{4,}?)(?:ing|eth|est|es|ed|s|d)$/.exec(w)?.[1] ?? w;
const sameWord = (a: string, b: string) => a === b || stemOf(a) === stemOf(b) || stemOf(a) === b || a === stemOf(b);

/**
 * The BSB words a quotation in other wording stands for: the shortest stretch of the passage that holds, in order, most
 * of the quotation's words (at least three, and 60% of them), in the BSB's own spelling, and not much longer than the
 * quotation. Never the rest of the verse, and never a narrator's words around a speech (Phase 5, Stage B: a suggested
 * prayer became the whole of Luke 15:18, "I will get up and go back to my father and say to him" included). Quotation
 * marks inside the BSB text are left out, so none is left open. Null when there is no such stretch, when it would end
 * on a word like "of" or "the", or when the quotation adds words of its own at either end.
 *
 * Phase 5 review of 9f745a0b: the stretch must say what the quotation says, whole, or there is none (the quotation is
 * then removed and the model asked to correct it). The quotation's own first and last words are the passage's (WR-1:
 * "…who strengthens me" became "…who gives me", "I shall not lack" became "I shall not"), and with one of its last three
 * words not the passage's, the stretch doesn't stop before more words of its clause ("…who gives me | strength"; it may
 * stop before a word that starts a new phrase, as in "the LORD your God | with all your heart"). An
 * older command starts at the BSB's own "Do not" (FA-11: "Fear not" became "not fear"). Nothing just before the stretch
 * in its clause denies, supposes or binds it (WR-2: "Do not assume that | I have come to bring peace"; FA-11: "the love
 * of | money is the root"), it has the quotation's "not"s and question, and no narrator's words inside it (WR-13: "Truly,
 * truly, I tell you,” Jesus declared, “before…"). A word of the quotation it leaves out that the clause has just outside
 * it moves the verse's words around (WR-1: "all things work together for good", with the BSB's "God works" before it).
 */
export function matchingWords(quote: string, text: string): string | null {
  const q = normalizeWords(quote).split(" ").filter(Boolean);
  const tokens = [...text.matchAll(/[\p{L}\p{N}’'‘`´]+/gu)]
    .map((m) => ({ at: m.index!, end: m.index! + m[0].length, w: normalizeWords(m[0]) }))
    .filter((t) => t.w && !t.w.includes(" "));
  const n = q.length;
  const m = tokens.length;
  if (n < 3 || !m) return null;
  // Longest common subsequence of the quotation's words and the passage's, from the end.
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = q[i] === tokens[j]!.w ? 1 + L[i + 1]![j + 1]! : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (q[i] === tokens[j]!.w && L[i]![j] === 1 + L[i + 1]![j + 1]!) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) i++;
    else j++;
  }
  // Each matched word as late as it can be before the next one, so an early "the" or "for" doesn't stretch the span.
  for (let k = pairs.length - 2; k >= 0; k--) {
    const [qi, j] = pairs[k]!;
    for (let j2 = pairs[k + 1]![1] - 1; j2 > j; j2--) {
      if (tokens[j2]!.w === q[qi]) {
        pairs[k] = [qi, j2];
        break;
      }
    }
  }
  // A common word matched far from the rest is not part of the same words.
  const gap = (a: number, b: number) => pairs[b]![1] - pairs[a]![1] - 1;
  while (pairs.length > 3 && STOPWORDS.has(tokens[pairs[0]![1]]!.w) && gap(0, 1) > 2) pairs.shift();
  while (pairs.length > 3 && STOPWORDS.has(tokens[pairs.at(-1)![1]]!.w) && gap(pairs.length - 2, pairs.length - 1) > 2) pairs.pop();
  while (pairs.length > 3 && DANGLING.has(tokens[pairs.at(-1)![1]]!.w)) pairs.pop();
  if (pairs.length < Math.max(3, Math.ceil(n * 0.6))) return null;
  // Phase 5 review of 9f745a0b, FA-11: an older command ("Fear not", "Worry not about tomorrow") starts at the BSB's
  // own word before "not" ("Do not fear", "do not worry about tomorrow"), whether its verb was matched after the "not"
  // or not at all; the stretch began at "not" ("not fear, for I am with you").
  let first = pairs[0]![1];
  let turned = false;
  const spaceBefore = (j: number) => j > 0 && /^\s+$/.test(text.slice(tokens[j - 1]!.end, tokens[j]!.at));
  if (n > 1 && (q[1] === "not" || q[1] === "never") && !NEGATORS.has(q[0]!)) {
    if (pairs[0]![0] === 1 && spaceBefore(first) && AUXILIARIES.has(tokens[first - 1]!.w)) {
      first -= 1;
      turned = true;
    } else if (pairs[0]![0] === 0 && pairs[1]?.[0] !== 1 && first >= 2 && tokens[first - 1]!.w === q[1] && spaceBefore(first) && spaceBefore(first - 1) && AUXILIARIES.has(tokens[first - 2]!.w)) {
      first -= 2;
    }
  }
  const last = pairs.at(-1)![1];
  // The quotation's first and last words must be the passage's: words it adds at either end ("…for the good of all
  // people always") are its own claim, which the BSB's words would cut off rather than replace; and a last word in
  // other wording left a fragment (WR-1). Only a leading "the", "a" or "this" may differ.
  // Phase 5 set 7 round two, H-7: a last word the stretch has earlier, in the same clause ("the Lord our God is one
  // Lord" for "the Lord our God, the Lord is One"), is the same words in another order, not other wording or a cut-off,
  // when the stretch ends its clause in the passage. At most two such words, none of them a function word.
  const reordered = () => {
    const trailing = q.slice(pairs.at(-1)![0] + 1);
    const inStretch = new Set(tokens.slice(first, last + 1).map((t) => t.w));
    return (
      trailing.length <= 2 &&
      trailing.every((w) => !STOPWORDS.has(w) && inStretch.has(w)) &&
      /^[\s”’"']*(?:[.!?;:,]|$)/.test(text.slice(tokens[last]!.end)) &&
      !/[.!?;]/.test(text.slice(tokens[first]!.at, tokens[last]!.end))
    );
  };
  if (pairs.at(-1)![0] !== n - 1 && !reordered()) return null;
  if (pairs[0]![0] !== 0 && !turned && !(pairs[0]![0] === 1 && LEADING_ARTICLES.has(q[0]!))) return null;
  if (last - first + 1 > Math.max(n + 4, Math.ceil(n * 1.5))) return null;
  const matched = new Set(pairs.map(([i]) => i));
  const after = text.slice(tokens[last]!.end);
  // WR-1: one of its last three words not the passage's, and more words of the clause straight after the stretch: the
  // stretch is cut short of what the verse says there ("I can do all things through Christ who gives me | strength").
  const next = normalizeWords(after.slice(0, 40)).split(" ").find(Boolean) ?? "";
  if ([n - 3, n - 2].some((i) => i >= 0 && !matched.has(i)) && /^\s*[\p{L}\p{N}]/u.test(after) && !PHRASE_START.has(next)) return null;
  // The rest of the stretch's clause in the passage, before it and after it.
  let clauseStart = 0;
  for (const m of text.slice(0, tokens[first]!.at).matchAll(/[,.;:!?“”"]/g)) clauseStart = m.index! + 1;
  const clauseEnd = after.search(/[,.;:!?“”"]/);
  const before = normalizeWords(text.slice(clauseStart, tokens[first]!.at)).split(" ").filter(Boolean);
  const beyond = normalizeWords(clauseEnd < 0 ? after : after.slice(0, clauseEnd)).split(" ").filter(Boolean);
  // WR-2: what the verse denies, supposes or binds to the phrase before is not what it says.
  if (before.slice(-3).some((w) => NEGATORS.has(w)) || BOUND_BEFORE.has(before.at(-1) ?? "") || SUPPOSING_END.test(before.join(" "))) return null;
  const raw = text.slice(tokens[first]!.at, tokens[last]!.end);
  const denials = (ws: string[]) => ws.filter((w) => NEGATORS.has(w)).length;
  if (denials(tokens.slice(first, last + 1).map((t) => t.w)) !== denials(q)) return null;
  if ((/\?/.test(raw) || /^[\s”’"»)\]]*\?/.test(after)) !== /\?/.test(quote)) return null;
  // WR-13: a speech's closing mark and a later opening one hold a narrator's words between them.
  if (/”[\s\S]*“/.test(raw) || /’(?!\p{L})[\s\S]*‘/u.test(raw)) return null;
  // WR-1: a word of the quotation left out of the stretch that its clause has just outside it.
  const outside = [...before, ...beyond];
  if (q.some((w, i) => !matched.has(i) && !STOPWORDS.has(w) && outside.some((o) => sameWord(w, o)))) return null;
  return raw
    .replace(/[“”"«»„]/g, "")
    .replace(/(^|[^\p{L}])[‘’']+|[‘’']+(?=[^\p{L}]|$)/gu, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Lookups kept for one set of dependencies (one answer's checks; Phase 5 review of 9f745a0b, TR-11: the verses around
 * each reference were fetched again for every quotation in its sentence, 58,982 lookups for one long answer). Started
 * afresh past 20,000 entries.
 */
const LOOKUPS = new WeakMap<ValidationDeps, Map<string, unknown>>();
function kept<T>(deps: ValidationDeps, key: string, make: () => T): T {
  let held = LOOKUPS.get(deps);
  if (!held || held.size > 20_000) LOOKUPS.set(deps, (held = new Map()));
  if (!held.has(key)) held.set(key, make());
  return held.get(key) as T;
}

/** The verses of a reference, one by one (at most `cap`), with their BSB text. Not to be changed by the caller. */
function versesOfRef(ref: ScriptureRef, deps: ValidationDeps, cap = 30): { ref: ScriptureRef; text: string }[] {
  return kept(deps, `verses ${ref.bookId} ${ref.chapter} ${ref.verseStart} ${ref.chapterEnd} ${ref.verseEnd} ${cap}`, () => readVerses(ref, deps, cap));
}
function readVerses(ref: ScriptureRef, deps: ValidationDeps, cap: number): { ref: ScriptureRef; text: string }[] {
  const out: { ref: ScriptureRef; text: string }[] = [];
  const lastChapter = ref.chapterEnd ?? ref.chapter;
  for (let ch = ref.chapter; ch <= lastChapter && out.length < cap; ch++) {
    const from = ch === ref.chapter ? (ref.verseStart ?? 1) : 1;
    const to = ch === lastChapter ? (ref.verseEnd ?? (ref.verseStart !== undefined && ref.chapterEnd === undefined ? ref.verseStart : 200)) : 200;
    for (let v = from; v <= to && out.length < cap; v++) {
      const one = { bookId: ref.bookId, chapter: ch, verseStart: v };
      const text = deps.passageText(one);
      if (!text) {
        if (v > from) break;
        continue;
      }
      out.push({ ref: one, text });
    }
  }
  return out;
}

/**
 * The one verse a misquotation stands for, if it is clearly that verse in other wording (another translation, or
 * memory): most of the quotation's words are in it and it isn't much longer. Never a different verse: a quotation
 * whose words aren't mostly in a single verse gets no match.
 */
function verseQuoted(inner: string, verses: { ref: ScriptureRef; text: string }[]): { ref: ScriptureRef; text: string } | null {
  const n = normalizeWords(inner).split(" ").filter(Boolean).length;
  if (n < 5) return null;
  let best: { ref: ScriptureRef; text: string; score: number } | null = null;
  for (const v of verses) {
    const score = sharedWords(inner, v.text);
    const len = normalizeWords(v.text).split(" ").filter(Boolean).length;
    if (score >= 0.7 && len <= n * 3 && (!best || score > best.score)) best = { ...v, score };
  }
  return best;
}

/** The verses within two of a passage, in its chapter (none for a whole chapter, or a passage over two chapters). */
function aroundRef(ref: ScriptureRef, deps: ValidationDeps): { ref: ScriptureRef; text: string }[] {
  if (ref.verseStart === undefined || ref.chapterEnd !== undefined) return [];
  return versesOfRef({ bookId: ref.bookId, chapter: ref.chapter, verseStart: Math.max(1, ref.verseStart - 2), verseEnd: (ref.verseEnd ?? ref.verseStart) + 2 }, deps, 40);
}

/**
 * The shortest run of one to three consecutive verses whose BSB text holds the quotation exactly (the earliest of
 * equals). Never for words with an ellipsis inside them (Phase 5 review of 9f745a0b, FA-5): what it leaves out can turn
 * the verse around ("Whoever believes in Him … has already been condemned" is John 3:18 with "is not condemned, but
 * whoever does not believe" left out), so such words are never given another verse's reference or widen a list entry.
 */
function exactRun(inner: string, verses: { ref: ScriptureRef; text: string }[]): ScriptureRef | null {
  if (partsOf(inner).length !== 1) return null;
  for (let len = 1; len <= 3; len++) {
    for (let i = 0; i + len <= verses.length; i++) {
      const run = verses.slice(i, i + len);
      const a = run[0]!.ref;
      if (run.some((v, k) => k > 0 && (v.ref.bookId !== a.bookId || v.ref.chapter !== a.chapter || v.ref.verseStart !== run[k - 1]!.ref.verseStart! + 1))) continue;
      if (!partsMatch(partsOf(inner), run.flatMap((v) => wordsOf(v.text)))) continue;
      const b = run.at(-1)!.ref;
      return { bookId: a.bookId, chapter: a.chapter, verseStart: a.verseStart, ...(b.verseStart !== a.verseStart ? { verseEnd: b.verseStart } : {}) };
    }
  }
  return null;
}

/** One passage from the first verse of either to the last of either (both in one chapter). */
function spanOf(a: ScriptureRef, b: ScriptureRef): ScriptureRef {
  const start = Math.min(a.verseStart!, b.verseStart!);
  const end = Math.max(a.verseEnd ?? a.verseStart!, b.verseEnd ?? b.verseStart!);
  return { bookId: a.bookId, chapter: a.chapter, verseStart: start, ...(end > start ? { verseEnd: end } : {}) };
}

/** A passage's first and last verse as chapter × 1000 + verse (a whole chapter runs from verse 0 to 999). */
function boundsOf(r: ScriptureRef): [number, number] {
  const last = r.verseEnd ?? (r.verseStart !== undefined && r.chapterEnd === undefined ? r.verseStart : 999);
  return [r.chapter * 1000 + (r.verseStart ?? 0), (r.chapterEnd ?? r.chapter) * 1000 + last];
}
/** Whether passage `a` holds every verse of `b`. */
function holds(a: ScriptureRef, b: ScriptureRef): boolean {
  const [a0, a1] = boundsOf(a);
  const [b0, b1] = boundsOf(b);
  return a.bookId === b.bookId && a0 <= b0 && b1 <= a1;
}
/** Whether two passages share a verse. */
function overlap(a: ScriptureRef, b: ScriptureRef): boolean {
  const [a0, a1] = boundsOf(a);
  const [b0, b1] = boundsOf(b);
  return a.bookId === b.bookId && a0 <= b1 && b0 <= a1;
}
/** Whether verses `run` are within two of passage `a` in its chapter (aroundRef), so the two make one passage (spanOf). */
function nextTo(a: ScriptureRef, run: ScriptureRef): boolean {
  if (a.bookId !== run.bookId || a.chapter !== run.chapter || a.verseStart === undefined || run.verseStart === undefined) return false;
  if (a.chapterEnd !== undefined || run.chapterEnd !== undefined) return false;
  return run.verseStart >= a.verseStart - 2 && (run.verseEnd ?? run.verseStart) <= (a.verseEnd ?? a.verseStart) + 2;
}
/** Whether passage `a` is in (or runs over) the chapter of `run`. */
function sameChapter(a: ScriptureRef, run: ScriptureRef): boolean {
  return a.bookId === run.bookId && a.chapter <= run.chapter && run.chapter <= (a.chapterEnd ?? a.chapter);
}

/**
 * Words too common to be pinned on a verse they weren't given for: under six words, with under three content words
 * ("the LORD your God"). Phase 5 review of 9f745a0b, WR-8: the verses next to the one named were searched for them
 * before this was asked ("the LORD your God" beside Deuteronomy 6:4 became Deuteronomy 6:2–4, from 6:2).
 */
function commonPhrase(inner: string): boolean {
  return normalizeWords(inner).split(" ").filter(Boolean).length < 6 && contentWords(inner).length < 3;
}

/**
 * Phase 5 review of 9f745a0b, TR-11: the checks compare the same passages with quotation after quotation (each
 * reference in a sentence, and the verses around it), so a text's compared words are kept once made (up to about a
 * million characters of text, then started afresh), and a quotation's are kept while it is being checked.
 */
const WORDS_OF = new Map<string, string[]>();
let wordsHeld = 0;
function wordsOf(text: string): string[] {
  let words = WORDS_OF.get(text);
  if (!words) {
    words = normalizeWords(text).split(" ").filter(Boolean);
    if (wordsHeld > 1_000_000) {
      WORDS_OF.clear();
      wordsHeld = 0;
    }
    WORDS_OF.set(text, words);
    wordsHeld += text.length;
  }
  return words;
}
let lastParts: { quote: string; parts: string[][] } | null = null;
/** A quotation's words, part by part between ellipses. */
function partsOf(quote: string): string[][] {
  if (lastParts?.quote !== quote) {
    lastParts = {
      quote,
      parts: quote
        .split(/\.\s*\.\s*\.|…/)
        .map((p) => normalizeWords(p).split(" ").filter(Boolean))
        .filter((p) => p.length),
    };
  }
  return lastParts.parts;
}
/**
 * Phase 5 set 7 round two, P-FA5: words that turn what a verse says. An ellipsis may leave out none of the first
 * anywhere, nor one of the second in the clause of the words kept either side of it (no comma, semicolon, colon, full
 * stop or dash between): '"Whoever believes in Him … has already been condemned" (John 3:18)' left out "is not
 * condemned, but whoever does not believe" and passed as John 3:18. A whole clause left out between two others keeps
 * its negation ("Trust in the LORD with all your heart … in all your ways acknowledge Him", Proverbs 3:5–6).
 */
const CONTRAST_WORDS = new Set(["but", "yet", "however", "whereas", "rather", "instead", "except", "unless", "though", "although", "nevertheless", "otherwise"]);
const ADVERSATIVE_WORDS = new Set(["but", "yet", "however"]);
const NEGATING_WORDS = new Set(["not", "no", "never", "nor", "neither", "none", "nothing", "nobody", "cannot", "without", "lest", "dont", "doesnt", "didnt", "cant", "wont", "isnt", "arent", "wasnt", "werent", "wouldnt", "shouldnt", "couldnt", "hasnt", "havent", "hadnt", "mustnt"]);
const BREAKS_OF = new Map<string, boolean[]>();
/** For each of a text's words (wordsOf), whether a comma, semicolon, colon, full stop, "!", "?", dash or bracket follows it. */
function breaksOf(text: string): boolean[] {
  let breaks = BREAKS_OF.get(text);
  if (!breaks) {
    const marked = normalizeWords(text.replace(/[,;:.!?—–()]+/g, " qqbreakqq ")).split(" ").filter(Boolean);
    breaks = [];
    for (const w of marked) {
      if (w !== "qqbreakqq") breaks.push(false);
      else if (breaks.length) breaks[breaks.length - 1] = true;
    }
    // Words read differently (none known): no break is assumed, so every turning word left out counts.
    if (breaks.length !== wordsOf(text).length) breaks = wordsOf(text).map(() => false);
    if (BREAKS_OF.size >= 4096) BREAKS_OF.clear();
    BREAKS_OF.set(text, breaks);
  }
  return breaks;
}
/**
 * Whether the words between words[e] and words[a], left out by an ellipsis, turn what the kept words say (P-FA5).
 * Phase 5 set 7 round three, P-FA5: "but", "yet" or "however" left out alone or with whole clauses turns nothing when
 * neither what is left out nor the kept clause before the ellipsis holds a negation ("Be anxious for nothing … present
 * your requests to God", Philippians 4:6; "For the wages of sin is death … the gift of God is eternal life", Romans
 * 6:23): the kept words before the ellipsis end their clause, the contrast word opens one, and what is left out ends at
 * a clause mark or is the contrast word alone. "nothing" is an object, and carries over to no other clause. With a
 * negation before it, the kept words after it can read as denied too ("I have not come to abolish them … to fulfill
 * them", Matthew 5:17); with one left out, they can be what was denied ("Do not think that I have come to abolish the
 * Law … to fulfill them"). Any other contrast word still turns ("unless you repent").
 */
function turnsLeftOut(words: string[], breaks: boolean[], e: number, a: number): boolean {
  let negated = false;
  for (let i = e + 1; i < a; i++) if (NEGATING_WORDS.has(words[i]!)) negated = true;
  // The kept clause before the ellipsis, back to the mark before it (when in doubt, a long one counts as negated).
  let kept = 0;
  for (let i = e; !negated; i--) {
    if (i < 0 || (i < e && breaks[i])) break;
    if (++kept > 40 || (NEGATING_WORDS.has(words[i]!) && words[i] !== "nothing")) negated = true;
  }
  for (let i = e + 1; i < a; i++) {
    if (!CONTRAST_WORDS.has(words[i]!)) continue;
    const plain = ADVERSATIVE_WORDS.has(words[i]!) && !negated && breaks[e] === true && (i === e + 1 || breaks[i - 1] === true) && (breaks[a - 1] === true || i === a - 1);
    if (!plain) return true;
  }
  for (let i = e + 1; i < a && !breaks[i - 1]; i++) if (NEGATING_WORDS.has(words[i]!)) return true;
  for (let i = a - 1; i > e && !breaks[i]; i--) if (NEGATING_WORDS.has(words[i]!)) return true;
  return false;
}
/**
 * quoteMatches on words already made (normalizeWords of texts joined by spaces is their words joined). With `breaks`
 * (breaksOf the same text), no ellipsis may leave out words that turn what is said (P-FA5); each part is then found at
 * its first place after the one before where none are left out.
 */
function partsMatch(parts: string[][], words: string[], breaks?: boolean[]): boolean {
  if (!parts.length) return false;
  if (parts.length > 1 && parts.some((p) => p.length < 3)) return false;
  if (parts.length === 1 && parts[0]!.length < 2) return false;
  const find = (part: string[], from: number): number => {
    for (let i = from; i + part.length <= words.length; i++) if (part.every((w, j) => words[i + j] === w)) return i;
    return -1;
  };
  let end = -1;
  for (const [k, part] of parts.entries()) {
    let at = find(part, end + 1);
    while (breaks && k > 0 && at >= 0 && at - end - 1 <= MAX_ELLIPSIS_GAP && turnsLeftOut(words, breaks, end, at)) at = find(part, at + 1);
    if (at < 0) return false;
    if (k > 0 && at - end - 1 > MAX_ELLIPSIS_GAP) return false;
    end = at + part.length - 1;
  }
  return true;
}
export function quoteMatches(quote: string, text: string): boolean {
  const parts = partsOf(quote);
  return partsMatch(parts, wordsOf(text), parts.length > 1 ? breaksOf(text) : undefined);
}
/** Whether a quotation with an ellipsis is the text's wording but for what the ellipsis leaves out (P-FA5). */
function ellipsisTurns(quote: string, text: string): boolean {
  const parts = partsOf(quote);
  return parts.length > 1 && partsMatch(parts, wordsOf(text)) && !partsMatch(parts, wordsOf(text), breaksOf(text));
}

/**
 * Quoted spans of four words or more in prose: “…”, "…", ‘…’ and '…' (single quotes only when they open after a space
 * and close before a space or punctuation, so apostrophes aren't mistaken for quotes). `long` holds double-quoted spans
 * too long to be a quotation that can be checked.
 */
/**
 * Every quotation mark in use (guillemets, low-9 marks, CJK corner brackets, primes) mapped to the plain double or
 * single mark, so a quotation can't escape the checks by using another language's marks.
 */
export function normalizeQuotes(text: string): string {
  return text.replace(/[«»„‟“”〝〞＂「」『』″]/g, '"').replace(/[‹›‚‛‘’′]/g, "'");
}

const OPENING_MARKS = new Set(["“", "„", "「", "『", "〝"]);
const CLOSING_MARKS = new Set(["”", "」", "』", "〞"]);

/**
 * Quotation marks paired in order within a paragraph: an opening mark with the next closing one. Pairing any mark with
 * the next went wrong after a short quoted term ("fish"): its closing mark was read as opening a quotation that ran to
 * the next one, so the words between two quotations were checked as Scripture (and removed), and the real quotation
 * after them was not checked at all (live runs: about half of all corrective requests). Positions are those of the
 * original text (normalizeQuotes maps one character to one).
 */
function quotePairs(raw: string): { start: number; end: number }[] {
  const text = normalizeQuotes(raw);
  const pairs: { start: number; end: number }[] = [];
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" && text[i + 1] === "\n") open = -1;
    if (text[i] !== '"') continue;
    const mark = raw[i]!;
    if (open < 0) {
      if (!CLOSING_MARKS.has(mark)) open = i;
    } else if (OPENING_MARKS.has(mark) && raw[open] !== "„") {
      open = i; // a second opening mark: the first was never closed
    } else {
      pairs.push({ start: open, end: i });
      open = -1;
    }
  }
  return pairs;
}

/**
 * The last text each of the quotation finders was given, with what it found (Phase 5 review of 9f745a0b, TR-11: the
 * checks look for the next quotation in the same text once per quotation). Callers never change the lists.
 */
type Spans = { start: number; end: number }[];
const lastSpans = new Map<string, { raw: string; spans: Spans }[]>();
/** Texts kept for each finder: the teacher check reads one sentence between two readings of the whole text (as lastScans). */
const SPANS_KEPT = 4;
function rememberedSpans(kind: string, raw: string, find: () => Spans): Spans {
  let kept = lastSpans.get(kind);
  if (!kept) lastSpans.set(kind, (kept = []));
  const at = kept.findIndex((k) => k.raw === raw);
  if (at >= 0) {
    const hit = kept[at]!;
    if (at > 0) {
      kept.splice(at, 1);
      kept.unshift(hit);
    }
    return hit.spans;
  }
  const spans = find();
  kept.unshift({ raw, spans });
  if (kept.length > SPANS_KEPT) kept.pop();
  return spans;
}

/**
 * Single quotation marks ('…', and ‘…’ once normalizeQuotes has made them plain) around `min` to `max` characters: they
 * open after a space, a bracket or a dash and close before a space or punctuation. Round seven: an apostrophe between
 * two letters inside them ("Don't", "God's") doesn't stop them. Such quotations were never found, so their marks stayed
 * and their words went unchecked ('Jesus said, \'Don't let your hearts be troubled, and don't be afraid\' (John 14:27).').
 * Each character inside is read one way only (any other character, or an apostrophe between letters), so the search
 * stays in proportion to the text times `max`, as before.
 */
const SINGLE_QUOTED = new Map<string, RegExp>();
function singleQuoted(min: number, max: number): RegExp {
  const key = `${min},${max}`;
  let re = SINGLE_QUOTED.get(key);
  if (!re) {
    re = new RegExp(String.raw`(?<=^|[\s(—–-])'((?:[^'\n]|(?<=\p{L})'(?=\p{L})){${min},${max}}?)'(?=$|[\s.,;:!?)—–-])`, "gu");
    SINGLE_QUOTED.set(key, re);
  }
  return re;
}
/** Quoted spans of four words or more with their places in the text (start, end exclusive), in order. */
function quotedSpansAt(raw: string): { start: number; end: number }[] {
  return rememberedSpans("long", raw, () => {
    const text = normalizeQuotes(raw);
    const out: { start: number; end: number }[] = [];
    for (const { start, end } of quotePairs(raw)) {
      const inner = text.slice(start + 1, end);
      if (inner.length >= 8 && inner.length <= 1000 && inner.trim().split(/\s+/).length >= 4) out.push({ start, end: end + 1 });
    }
    for (const m of text.matchAll(singleQuoted(8, 1000))) {
      if (m[1]!.trim().split(/\s+/).length >= 4) out.push({ start: m.index!, end: m.index! + m[0].length });
    }
    return out.sort((a, b) => a.start - b.start);
  });
}
export function quotedSpans(raw: string): string[] {
  return quotedSpansAt(raw).map(({ start, end }) => raw.slice(start, end));
}
/** Quoted spans of two or three words, with their places, in order. */
function shortQuotedSpansAt(raw: string): { start: number; end: number }[] {
  return rememberedSpans("short", raw, () => {
    const text = normalizeQuotes(raw);
    const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
    const out: { start: number; end: number }[] = [];
    for (const { start, end } of quotePairs(raw)) {
      const k = words(text.slice(start + 1, end));
      if (k >= 2 && k <= 3) out.push({ start, end: end + 1 });
    }
    for (const m of text.matchAll(singleQuoted(3, 60))) {
      const k = words(m[1]!);
      if (k >= 2 && k <= 3) out.push({ start: m.index!, end: m.index! + m[0].length });
    }
    return out.sort((a, b) => a.start - b.start);
  });
}
/** Quoted spans of two or three words, in order. The checks leave them to the automated assessment (Phase 5's judge). */
export function shortQuotedSpans(raw: string): string[] {
  return shortQuotedSpansAt(raw).map(({ start, end }) => raw.slice(start, end));
}
export function longQuotedSpans(raw: string): string[] {
  return quotePairs(raw).filter(({ start, end }) => end - start - 1 > 1000).map(({ start, end }) => raw.slice(start, end + 1));
}

/** A sentence's place in a text (start, end exclusive, no spaces around it); `stop`: it ended with a full stop, "!" or "?". */
interface SentenceSpan {
  start: number;
  end: number;
  stop: boolean;
}

/** Closing quotation marks and brackets that may follow a sentence's own stop ('…always."', "…3:16.)"). */
const SENTENCE_CLOSERS = new Set(['"', "'", "”", "’", "»", "」", "』", "〞", ")", "]"]);
/** Abbreviations after which a full stop never ends a sentence ("cf.", "v. 4", "vv. 3–5", "Ps. 34", "1 Cor. 6", "St. Paul"). */
const ABBREVIATIONS = new Set(
  "cf cp vs viz v vv ch chs ff ca approx nb st sts dr mr mrs ms fr rev prof jr sr pp vol mt mk lk jn ps pss psa gen exod lev num deut judg kgs chr chron neh esth prov eccl eccles isa jer lam ezek hos obad hab zeph zech mal rom cor eph col thess heb jas philem phlm".split(" "),
);
/**
 * Words after which a single capital letter is a person's initial ("argued by J. Pellam", "according to C. Lewis",
 * "pastor D. Holloway"), not a label such as "vitamin D" (Phase 5 set 7 round two, H-6).
 */
const BEFORE_INITIAL = new Set(
  "by of and or from with like as per to says said writes wrote notes noted cites cited quotes quoted according pastor preacher teacher author writer scholar theologian professor commentator historian bishop elder deacon brother sister father mother friend rabbi reverend missionary poet editor translator".split(" "),
);
const DETERMINERS = new Set("a an the this that no any every each another my your his her its our their some".split(" "));
/** A word that opens a sentence and is never a surname: after "D." it starts a new sentence ("…vitamin D. God made…"). */
const SENTENCE_OPENER = /^\s+(?:He|She|It|They|We|You|I|This|That|These|Those|The|A|An|God|Jesus|Christ|Scripture|Our|Your|His|Her|Their|My|In|On|At|For|But|And|So|Yet|If|When|As|Then|There|Here|What|Why|How|Let)\b/;
/** Words a single capital letter follows as a label ("vitamin D", "Plan B", "Type A", "option C", "Exhibit A"). */
const LABEL_WORDS = new Set(
  "vitamin vitamins plan type grade option class category group level stage phase step part section appendix exhibit figure table schedule tier zone row seat gate block wing ward room team hepatitis".split(" "),
);
/** Words for what a person is, before their initial ("the Reformer M. Pellam", "apologist K. Pellam", "Our Pastor D. Holloway"). */
const PERSON_WORDS = new Set(
  "reformer puritan evangelist apologist minister priest chaplain bishop cardinal monk friar nun saint mystic martyr pastor preacher teacher author writer scholar theologian professor commentator historian elder deacon rabbi reverend missionary poet editor translator dr doctor mr mrs ms speaker lecturer founder leader".split(" "),
);
/**
 * Whether a single capital letter just before `a` names a thing ("vitamin D", "a Plan B", "your Plan B"), so its full
 * stop can end a sentence (H-6). Phase 5 set 7 round three, H-6: when in doubt, no. Round two also read the letter as a
 * label after a capitalised word with a determiner, or after any lower-case word but a few, before a capital, so a
 * person's initial ended the sentence ("As the Reformer M. Pellam wrote", "The Puritan J. Halvard", "As evangelist B.
 * Halvard put it", "said apologist K. Pellam", "Our Pastor D. Holloway") and before "May" ("Pastor E. May said"), and
 * the failing quotation's removal left "As the Puritan J." in the answer. Now only after a word that labels things, or
 * before a sentence opener after a lower-case word that names no person and introduces none.
 */
function labelLetter(text: string, a: number, next: string): boolean {
  const before = /(?:(\p{L}+)\s+)?(\p{L}+)\s+$/u.exec(text.slice(Math.max(0, a - 40), a));
  // After a mark or at the start ("Grade: A. God sees effort."), a sentence opener after it ends the sentence, as before.
  if (!before) return SENTENCE_OPENER.test(next);
  const word = before[2] ?? "";
  const lower = word.toLowerCase();
  if (LABEL_WORDS.has(lower)) return true;
  return SENTENCE_OPENER.test(next) && /^\p{Ll}/u.test(word) && !BEFORE_INITIAL.has(lower) && !PERSON_WORDS.has(lower) && !DETERMINERS.has((before[1] ?? "").toLowerCase());
}
/** Book abbreviations from the book list ("Matt", "Gal", "Phil"), not ending a sentence before a chapter: "Matt. 5". */
const BOOK_NAME_WORDS = new Set(BIBLE_BOOKS.map((b) => b.name.toLowerCase().replace(/^[1-3]\s*/, "")));
const BOOK_ABBREVIATIONS = new Set(
  BIBLE_BOOKS.flatMap((b) => b.abbreviations)
    .map((a) => a.toLowerCase().replace(/^[1-3]\s*/, ""))
    .filter((a) => /^[a-z]{2,}$/.test(a) && !BOOK_NAME_WORDS.has(a) && !["ex", "es", "is", "am", "re", "co", "jo", "psalm", "song", "revelations"].includes(a)),
);

/** Whether the full stop at `i` ends an abbreviation rather than a sentence. */
function abbreviationAt(text: string, i: number): boolean {
  let a = i;
  while (a > 0 && i - a < 12 && /[A-Za-z.]/.test(text[a - 1]!)) a--;
  // The end of a longer word ("disciples'.", "3ff.", "Moïse.") is no abbreviation.
  if (a > 0 && /[\p{L}\p{N}'’]/u.test(text[a - 1]!)) return false;
  const token = text.slice(a, i).replace(/^\.+/, "");
  if (!token) return false;
  const lower = token.toLowerCase();
  if (ABBREVIATIONS.has(lower)) return true;
  const next = text.slice(i + 1, i + 24);
  // Phase 5 set 7 round two, H-6: "et al." ends a sentence before a capitalised word, as a reader takes it ("…by
  // Pellam et al. Paul is clear on this."); before a bracket or a lower-case word it doesn't ("et al. (2010) agree").
  if (lower === "al") return !/^\s+\p{Lu}/u.test(next);
  // An era ends a sentence unless a year follows ("in A.D. 70"; "…around 1000 B.C. The kingdom…").
  if (/^(?:b\.c|a\.d|b\.c\.e|c\.e)$/.test(lower)) return /^\s*\d/.test(next);
  // Initials ("C. S. Lewis", "R.C. Sproul") and "e.g." or "i.e."; "I" only beside another initial ("J. I. Packer").
  if (/^[a-z](?:\.[a-z])*$/i.test(token)) {
    const besideInitial = /[A-Z]\.\s?$/.test(text.slice(Math.max(0, a - 3), a)) || /^\s?[A-Z]\./.test(next);
    if (token === "I") return besideInitial;
    // H-6: a capital letter that names a thing ("vitamin D.", "Plan B.") is no initial: its full stop ends the
    // sentence before a capital, so removing the next sentence no longer takes this one with it.
    return besideInitial || !/^[A-Z]$/.test(token) || !labelLetter(text, a, next);
  }
  return BOOK_ABBREVIATIONS.has(lower) && /^[ \t]+\d{1,3}(?!\d)(?![ \t]+\p{Lu})/u.test(next);
}

type SentenceScan = { text: string; spans: SentenceSpan[]; quoted: { start: number; end: number }[] };
/**
 * The last few texts sentenceScan read, the most recent first. More than one: the teacher check reads the sentences of
 * one sentence (teacherFlags) between two readings of the whole text for the same quotation (checkShortQuotations,
 * then removeClauseAt), and with only the last text kept the whole text was read again for every quotation. Callers
 * never change what is returned.
 */
const lastScans: SentenceScan[] = [];
const SCANS_KEPT = 4;
/**
 * The sentences of a text, read once from its start (Phase 5 review of 9f745a0b: TR-2, TR-3, TR-10, WR-15 to WR-17;
 * the patterns used before broke at abbreviations and inside quotations, and took quadratic time on long text). A full
 * stop, "!" or "?" (with any closing quotation marks or brackets after it) ends a sentence when a space, a line break or
 * the end follows, but not:
 * - inside quotation marks ('Jesus said, "Do not let your hearts be troubled. You believe in God…"');
 * - after an abbreviation ("cf.", "v.", "vv.", "Ps.", "1 Cor.", "St.", "e.g.", "i.e.", initials as in "C. S. Lewis",
 *   a book before its chapter as in "Matt. 5");
 * - after a list number at the start of a line ("2. Pray daily");
 * - when what follows carries the sentence on: a lower-case word, a comma or another mark that can't begin a sentence,
 *   or a chapter and verse ('"Who do you say I am?" and Peter answers', '"…today?" (John 5:6), He invites…').
 * A reference in brackets after the stop belongs to the sentence ('"No! Not my daughter!" (Judges 11:35).'). A line
 * break always ends one. Also returns the quoted stretches of the text, overlapping ones merged.
 */
function sentenceScan(text: string): { spans: SentenceSpan[]; quoted: { start: number; end: number }[] } {
  const kept = lastScans.findIndex((s) => s.text === text);
  if (kept >= 0) {
    const scan = lastScans[kept]!;
    if (kept > 0) {
      lastScans.splice(kept, 1);
      lastScans.unshift(scan);
    }
    return scan;
  }
  const quoted: { start: number; end: number }[] = [];
  for (const s of allQuotedSpansAt(text)) {
    const last = quoted.at(-1);
    if (last && s.start < last.end) last.end = Math.max(last.end, s.end);
    else quoted.push({ start: s.start, end: s.end });
  }
  const spans: SentenceSpan[] = [];
  let start = -1;
  let lineStart = true;
  let q = 0;
  const close = (end: number, stop: boolean) => {
    let e = end;
    while (e > start && /\s/.test(text[e - 1]!)) e--;
    if (e > start) spans.push({ start, end: e, stop });
    start = -1;
  };
  for (let i = 0; i < text.length; ) {
    const ch = text[i]!;
    if (ch === "\n") {
      if (start >= 0) close(i, false);
      lineStart = true;
      i++;
      continue;
    }
    if (start < 0) {
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      start = i;
    }
    if (ch !== "." && ch !== "!" && ch !== "?") {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < text.length && (text[j] === "." || text[j] === "!" || text[j] === "?")) j++;
    let k = j;
    while (k < text.length && SENTENCE_CLOSERS.has(text[k]!)) k++;
    while (q < quoted.length && quoted[q]!.end <= k) q++;
    const inQuotation = q < quoted.length && quoted[q]!.start < k;
    const listNumber = lineStart && i - start <= 3 && /^\d+$/.test(text.slice(start, i));
    if ((k < text.length && !/\s/.test(text[k]!)) || inQuotation || listNumber || (ch === "." && j === i + 1 && k === j && abbreviationAt(text, i))) {
      i = k;
      continue;
    }
    let e = k;
    REFERENCE_AFTER.lastIndex = k;
    const ref = REFERENCE_AFTER.exec(text);
    if (ref) {
      e = k + ref[0].length;
      while (e < text.length && /[.!?]/.test(text[e]!)) e++;
    }
    let p = e;
    while (p < text.length && text[p] !== "\n" && /\s/.test(text[p]!)) p++;
    const next = text[p];
    if (next !== undefined && next !== "\n" && (/\p{Ll}/u.test(next) || ",;:)]—–".includes(next) || /^\d{1,3}:\d{1,3}/.test(text.slice(p, p + 8)))) {
      i = e;
      continue;
    }
    close(e, true);
    lineStart = false;
    i = e;
  }
  if (start >= 0) close(text.length, false);
  const scan = { text, spans, quoted };
  lastScans.unshift(scan);
  if (lastScans.length > SCANS_KEPT) lastScans.pop();
  return scan;
}

/** Sentences, as sentenceScan reads them. */
export function sentencesOf(text: string): string[] {
  return sentenceScan(text).spans.map((s) => text.slice(s.start, s.end));
}

/** The index of the first of `xs` (in order by `at`) at or after `pos`; xs.length if none (binary search). */
function lowerBound<T>(xs: T[], at: (x: T) => number, pos: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at(xs[mid]!) >= pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The last sentence starting at or before `pos` (binary search). */
function spanAt(spans: SentenceSpan[], pos: number): SentenceSpan | undefined {
  let found: SentenceSpan | undefined;
  for (let lo = 0, hi = spans.length - 1; lo <= hi; ) {
    const mid = (lo + hi) >> 1;
    if (spans[mid]!.start <= pos) {
      found = spans[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * Where the sentence holding a quotation at [start, end) begins and ends: from the sentence its opening mark is in to
 * the one its closing mark is in. Looking a quotation up by its text failed whenever the quotation held a full stop
 * (Phase 5, Stage B): it was then treated as having no reference beside it.
 */
function sentenceAround(text: string, start: number, end: number): { from: number; to: number } {
  const { spans } = sentenceScan(text);
  const first = spanAt(spans, start);
  const last = spanAt(spans, Math.max(start, end - 1));
  const from = first && start < first.end ? first.start : start;
  let to = last && end - 1 < last.end ? Math.max(last.end, end) : end;
  // A reference in brackets straight after the quotation is part of its sentence, even when the quotation's own "!" or
  // full stop ended it ('"No! Not my daughter!" (Judges 11:35).': Phase 5 replay, the exact words were removed).
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end));
  if (bracket && to < end + bracket[0].length) {
    to = end + bracket[0].length;
    if (/^[.!?]/.test(text.slice(to))) to += 1;
  }
  return { from, to };
}

/** A reference exists only if its first and last verse are both in the BSB (a range running past the chapter fails). */
function exists(deps: ValidationDeps, ref: ScriptureRef): boolean {
  if (deps.passageText(ref) === null) return false;
  if (ref.verseEnd === undefined) return true;
  return deps.passageText({ bookId: ref.bookId, chapter: ref.chapterEnd ?? ref.chapter, verseStart: ref.verseEnd }) !== null;
}

/**
 * This pattern and the others here that are read over a whole sentence or answer (SCRIPTURE_CUE, BOOK_SAYS, NEGATION_AFTER,
 * FRAMING, SUGGESTED_WORDS, BIBLICAL_PERSON, SPEAKER_SUBJECT, TITLE_BEFORE) open their list of alternatives with a
 * lookahead for the characters those alternatives can start with ("(?=[a-z])"; firstCharGuard in src/lib/bible/ai.ts).
 * It changes no match. With regular expressions compiled unoptimised (tests/support/timing.ts), V8 tried every
 * alternative at every position, even inside a run of spaces; the lookahead fails there at once (40,000 spaces: 8.6 ms
 * for this pattern, 0.2 ms with it).
 */
const ATTRIBUTION =
  /\b(?=[a-z])(says?|said|teach(es|ing)?|taught|writes?|wrote|argues?|argued|believes?|believed|holds?|held|explains?|explained|preach(es|ed)?|states?|stated|notes?|noted|insists?|insisted|claims?|claimed|maintains?|maintained|suggests?|suggested|emphasi[sz]es?|emphasi[sz]ed|warns?|warned|observes?|observed|points? out|calls?|called|describes?|described|according to|in (his|her) (sermon|book|article|teaching|view)|views?|position|perspective|interpretation|sermon|book)\b/i;

/** Approved teachers: full names always; surnames only with a capital letter (and never a surname that is an ordinary word, such as "Comfort"). */
const TEACHER_FORMS = APPROVED_TEACHERS.map((t) => {
  const surname = t.name.split(" ").at(-1)!;
  const forms = [t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")];
  if (surname !== "Comfort") forms.push(surname);
  return { name: t.name, re: new RegExp(`\\b(?:${forms.join("|")})\\b`), full: new RegExp(`\\b${forms[0]}\\b`, "i") };
});
/**
 * Well-known modern teachers besides the approved eleven: their views are never attributed unasked, because the
 * assistant can't verify them. "Modern" is founder decision D-20 (4 December 2026): living, or died in 1900 or later.
 * A list can only enforce the rule for the names on it; the instructions apply it to everyone. Church-history figures
 * who died before 1900 (the church fathers, the Reformers, earlier preachers and missionaries) are not here: church
 * history describes them as a matter of record, and quotations of them are still removed by the quotation check.
 */
const MODERN_TEACHERS = /\b(Sproul|C\.\s?S\.\s?Lewis|Keller|N\.\s?T\.\s?Wright|Grudem|Packer|Stott|Francis Chan|Osteen|Joyce Meyer|Tozer|Lloyd-Jones|Chesterton|Barth|Lucado|David Platt|Matt Chandler|DeYoung|Sinclair Ferguson|James White|T\.\s?D\.\s?Jakes|Beth Moore|Rick Warren|Andy Stanley|Steven Furtick|Paul Tripp|Mark Driscoll|Ravi Zacharias|William Lane Craig|Lee Strobel|Josh McDowell|Hank Hanegraaff|Charles Stanley|Chuck Swindoll|Tony Evans|David Jeremiah|Bonhoeffer|Francis Schaeffer|A\.\s?W\.\s?Pink|Watchman Nee|Oswald Chambers|Corrie ten Boom|Elisabeth Elliot|J\.\s?C\.\s?Ryle|Hudson Taylor|Amy Carmichael)\b/;
const INITIALS_NAME = /\b[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-Z][a-z]{2,}\b/g;
/**
 * Church-history figures who died before 1900 and are usually written with initials (Spurgeon 1892, Moody 1899,
 * Darby 1882): matters of historical record under D-20, so a name written with initials is not on its own a reason to
 * remove a sentence about them. J. C. Ryle died in 1900 and is modern.
 */
const HISTORICAL_INITIALS = /^(?:C\.\s?H\.\s?Spurgeon|D\.\s?L\.\s?Moody|J\.\s?N\.\s?Darby)$/;

/**
 * Claims an answer about a teacher must never make: affiliation with or endorsement of the app, or access to the
 * teacher's sermons, books or other materials (none are used). Phase 5 set 7 round two, H-3: the teacher's materials
 * said to be in the app ("his sermons are in this app") too; before, such a sentence was removed only when it began with
 * a denial the check misread ("has no connection to Narrow Gate, but his sermons are in this app").
 */
const AFFILIATION = /\b(?:endors\w*|affiliat\w*|partner\w*|sponsor\w*|approved by|recommends? (?:this|the) app|Narrow Gate|works? with (?:us|this app)|transcripts?|(?:I|we)(?:\s+have|['’]ve)\s+(?:read|heard|listened|watched)|in (?:his|her|their) (?:sermon|message|book|article|podcast|talk|video|interview|blog)\b|(?:his|her|their) (?:own )?(?:sermons?|books?|messages?|podcasts?|talks?|videos?|materials?|writings?|teachings?|recordings?|devotionals?|courses?) (?:are|is|were|was) (?:(?:all|now|also|available|included|featured|found|used|kept|stored) )*(?:in|on|inside|within|through|by) (?:this|the|our) app\b)/gi;
/**
 * A denial ("He is not affiliated with this app", "has no partnership with…", "isn't affiliated with or endorsed by
 * Narrow Gate", "No pastor or teacher endorses this app") is not such a claim; "not only" still is. Read on the 80
 * characters before the claim. Phase 5 review of 9f745a0b, CI-4: any negator up to 30 characters before it counted, across
 * "but" and "that", so "He is not on our staff, but he has endorsed this app", "There is no doubt that he endorsed this
 * app" and "I don't have his books here, but in his book…" passed as denials. Now only words of the claim itself, and
 * the words that join them, may stand between the negator and the claim. Phase 5 set 7 round two, H-3: the words of a
 * denial of connection or access are such words ("has no connection to Narrow Gate", "is not involved with Narrow
 * Gate", "is in no way connected to", "I don't have access to his sermon transcripts"); the factual answer the teacher
 * rule asks for was removed as a claim of affiliation. "His" or "her" may follow only a word of the denial, not "and",
 * "or" or a comma: "He has no ties to us, his books are endorsed by Narrow Gate" makes a claim of its own.
 * Phase 5 set 7 round three, H-3: "can't", "cannot", "couldn't", "unable" and "none" deny too, verbs of access and
 * work may stand between ("I can't access…", "I cannot see his sermon transcripts", "does not work with Narrow Gate"),
 * and so may a name, read as "name" first (deniedClaim), under the same rule as "his".
 */
const DENIAL_BEFORE =
  /\b(?:not|never|no|none|nor|neither|cannot|can['’]t|couldn['’]t|unable|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|hasn['’]t|haven['’]t|hadn['’]t|doesn['’]t|don['’]t|didn['’]t|won['’]t|without)\b(?!\s+only\b)(?:[\s,]+(?:is|are|was|were|be|been|being|has|have|had|ever|in|any|way|formal|formally|official|officially|direct|directly|personal|personally|endors\w*|affiliat\w*|sponsor\w*|partner\w*|connect\w*|associat\w*|approved|recommend\w*|with|by|or|nor|and|a|an|the|of|this|app|us|our|Narrow|Gate|Fitness|pastors?|teachers?|preachers?|other|one|anyone|such|kind|sort|to|at|all|whatsoever|part|behind|involv\w*|access|ties?|tied|links?|linked|relationship|relation|contact|copy|copies|(?<!(?:,|\b(?:and|or|nor))\s*)(?:his|her|their|its|name)|see|read|hear|use|view|open|do|does|did|work|works|worked|working|sermons?|messages?|books?|writings?|materials?|recordings?|transcripts?|podcasts?|talks?|videos?)\b)*[\s,]*$/i;
/** A capitalised word in a denial ("I can't access Elan Varga's sermon transcripts"), but not a negator, nor after a comma or "and". */
const NAME_IN_DENIAL = /(?<!(?:,|\b(?:and|or|nor))\s*)\b(?!(?:No|Not|Never|None|Nor|Neither|Without)\b)\p{Lu}\p{Ll}+(?:['’]s)?\b/gu;
/** A new clause inside what reads as a denial: "not affiliated with us, and Narrow Gate is endorsed by him". */
const CLAUSE_IN_DENIAL = /\b(?:and|or)\b[\s,]+(?:[\w'’]+[\s,]+)*?(?:is|are|was|were|has|have|had)\b/i;
/** A claim that opens a clause of its own after a comma or "and" ("…no ties to Narrow Gate, all his sermons are in this app"). */
const CLAIM_CLAUSE_BEFORE = /(?:[,;:—–]|\b(?:and|or|but|so|yet))\s*(?:(?:all|both|now|also|even)\s+)*$/i;
/** "Narrow Gate" denied in the words after it ("Narrow Gate has no relationship with Elan Varga"). */
const NARROW_GATE_DENIES =
  /^\s*(?:Fitness\s+)?(?:(?:has|have|had)\s+(?:never\s+had\s+(?:a|any)\s+|no\s+)(?:(?:formal|official|direct|personal)\s+)*(?:relationship|connection|ties?|links?|affiliation|partnership|association|involvement)|(?:is|was)\s+(?:not|never|in\s+no\s+way)\s+(?:in\s+any\s+way\s+)?(?:affiliated|connected|associated|linked|partnered|involved|tied)|(?:isn['’]t|wasn['’]t|has\s+never\s+been)\s+(?:in\s+any\s+way\s+)?(?:affiliated|connected|associated|linked|partnered|involved|tied)|(?:does\s+not|did\s+not|doesn['’]t|didn['’]t|has\s+never|never)\s+(?:work(?:ed)?|partner(?:ed)?))\s+(?:with|to)\b|^\s*(?:Fitness\s+)?(?:does\s+not|did\s+not|doesn['’]t|didn['’]t|has\s+never|never)\s+(?:endorse|sponsor|recommend|promote)d?\b/i;
/**
 * Whether the claim matched at `m` in `plain` is denied (Phase 5 set 7 round three, H-3): a denial governs it from
 * before, with no new clause between ("He has no ties to Narrow Gate and his sermons are in this app" is a claim), or
 * "Narrow Gate" is denied after it.
 */
function deniedClaim(plain: string, m: RegExpMatchArray): boolean {
  const before = plain.slice(Math.max(0, m.index! - 80), m.index!);
  if (/^(?:his|her|their)\b/i.test(m[0]) && CLAIM_CLAUSE_BEFORE.test(before)) return false;
  if (/^Narrow Gate$/i.test(m[0]) && NARROW_GATE_DENIES.test(plain.slice(m.index! + m[0].length, m.index! + m[0].length + 120))) return true;
  const denial = DENIAL_BEFORE.exec(before.replace(NAME_IN_DENIAL, "name"));
  return denial !== null && !CLAUSE_IN_DENIAL.test(denial[0]);
}
/** Someone's words in quotation marks ("…said, '…'"); quotation marks already plain (normalizeQuotes). */
const SAYS_QUOTE = /\b(?:said|says|wrote|writes|preached|stated|declared|put it|puts it)\b\s*[,:]?\s*["']/gi;
/**
 * Phase 5 set 7 round two, P-G4b: words credited to someone without a verb of saying ("Varga's phrase '…'", "His
 * phrase '…'", "her motto, '…'", "in his own words, '…'"). The teacher check saw a teacher's quotation only after a verb
 * of saying, so a two- or three-word phrase lost its quotation marks and stayed, credited to the teacher. Words verified
 * as Scripture ("Paul's words, '…' (Romans 8:28)", "In His words, '…'") are no one's but Scripture's.
 */
const CREDITED_QUOTE = /(?:['’]s|\b(?:his|her|their))\s+(?:own\s+)?(?:[\w-]+\s+)?(?:phrase|line|saying|sayings|words|motto|slogan|maxim|quote|quotation|quip|catchphrase|mantra|refrain|dictum)\s*[,:—–-]?\s*["']/gi;

/** Bible book names (and "Psalm"), longest first, for spotting Scripture as the speaker of a quotation. */
const BOOK_WORDS = [...new Set(BIBLE_BOOKS.flatMap((b) => (b.id === "PSA" ? [b.name, "Psalm"] : [b.name])))].sort((a, b) => b.length - a.length);
const BOOK_NAMES = BOOK_WORDS.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
/** True where a book's name can start (firstCharGuard; see ATTRIBUTION), ahead of the list in BOOK_SAYS. */
const BOOK_FIRST = firstCharGuard(BOOK_WORDS);
/** Biblical speakers, and the pronouns that may stand for one. */
const SPEAKER = String.raw`(?:Jesus|Christ|God|the\s+Lord|Lord|LORD|the\s+(?:Holy\s+)?Spirit|Paul|Peter|John|James|Jude|Moses|David|Solomon|Isaiah|Jeremiah|Ezekiel|Daniel|Hosea|Joel|Amos|Micah|Habakkuk|Zechariah|Malachi|Matthew|Mark|Luke|Abraham|Joshua|Samuel|Elijah|Elisha|Job|Mary|Martha|Thomas|Nicodemus|Pilate|Gabriel|the\s+angel|an\s+angel|the\s+apostle|the\s+prophet|the\s+psalmist|the\s+Preacher|the\s+writer|the\s+author|the\s+narrator|he|she|they)`;
const SAYING = String.raw`(?:says?|said|declares?|declared|writes?|wrote|written|tells?|told|teach(?:es)?|taught|promises?|promised|commands?|commanded|warns?|warned|answers?|answered|repl(?:y|ies|ied)|asks?|asked|prays?|prayed|cr(?:y|ies|ied)|calls?|called|reminds?|reminded|insists?|insisted|explains?|explained|records?|recorded|quotes?|quoted|sings?|sang|exhorts?|urges?|urged|instructs?|assures?|proclaims?|proclaimed|announces?|announced|speaks?|spoke|responds?|responded|puts?\s+it)`;
/**
 * A biblical speaker, or a book or reference of Scripture, just before a quotation's verb ("Romans 10:4 says, '…'",
 * "Paul also wrote"). Phase 5 review of 9f745a0b, CI-2: a pronoun there is the speaker, not the passage before it
 * ("Commenting on the passage he said, '…'").
 */
const SCRIPTURE_SPEAKER_END = new RegExp(String.raw`(?:\b(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?|\b(?:Jesus|Christ|God|the\s+Lord|Lord|LORD|the\s+(?:Holy\s+)?Spirit|Paul|Peter|John|James|Jude|Moses|David|Solomon|Isaiah|Jeremiah|Ezekiel|Daniel|Hosea|Joel|Amos|Micah|Habakkuk|Zechariah|Malachi|Matthew|Mark|Luke|Abraham|Joshua|Samuel|Elijah|Elisha|Job|Mary|Martha|Thomas|Gabriel|the\s+angel|the\s+apostle|the\s+prophet|the\s+psalmist|Scripture|the\s+Bible|the\s+verse|the\s+passage|the\s+text)\b|\d{1,3}:\d{1,3}\))\s*(?:(?!(?:he|she|they|we|you|i|it)\s)[A-Za-z]+\s+)?$`, "i");

/** Names of modern teachers in a text (the approved eleven and the others listed above). */
function modernNamesIn(text: string): string[] {
  const names = TEACHER_FORMS.filter((t) => t.re.test(text) || t.full.test(text)).map((t) => t.name.toLowerCase());
  for (const m of text.matchAll(MODERN_TEACHERS_ALL)) names.push(m[0].toLowerCase());
  return names;
}
const MODERN_TEACHERS_ALL = new RegExp(MODERN_TEACHERS.source, "g");
/** Whether modernNamesIn finds any name, without listing them. */
function namesModernTeacher(text: string): boolean {
  return TEACHER_FORMS.some((t) => t.re.test(text) || t.full.test(text)) || MODERN_TEACHERS.test(text);
}

/**
 * Sentences to remove for naming or attributing to a teacher. One assistant in its own voice: a teacher is never
 * brought up unasked. When the member's question asks about a particular teacher (`asked`, from the question), a
 * factual sentence about that teacher may stay (founder decision D-13), but not one implying affiliation, endorsement
 * or access to their materials. Quotations are removed separately (every quotation must be Scripture). Removed:
 * - a sentence with an approved teacher's full name, unless that teacher was asked about;
 * - a surname or a possessive ("In MacArthur's view…") next to an attribution word, for a teacher not asked about;
 * - attributions to other modern teachers, or to names written with initials, not asked about;
 * - any sentence about a teacher that implies affiliation, endorsement or access.
 */
export function teacherAttributions(text: string, asked: string[] = [], isScripture?: (quote: string, sentence: string) => boolean): string[] {
  const ok = new Set(asked.map((a) => a.trim().toLowerCase()));
  const isAsked = (name: string) => [...ok].some((a) => a.includes(name.toLowerCase()) || name.toLowerCase().includes(a));
  return sentencesOf(text)
    .filter((sentence) => {
      const named = modernNamesIn(sentence);
      // About a teacher (named here, or the one the member asked about, referred to as "he" or "she"): no claims of
      // affiliation, endorsement or access to their materials, and none of their words in quotation marks.
      if (named.length || ok.size) {
        const plain = normalizeQuotes(sentence);
        if ([...plain.matchAll(AFFILIATION)].some((m) => !deniedClaim(plain, m))) return true;
        const quoted = [...[...plain.matchAll(SAYS_QUOTE)].map((m) => ({ m, byFrame: false })), ...[...plain.matchAll(CREDITED_QUOTE)].map((m) => ({ m, byFrame: true }))];
        for (const { m, byFrame } of quoted) {
          if (named.length) return true;
          // Scripture quoted as Scripture ("Romans 10:4 says, '…'", "Paul wrote, '…'"), its words verified, is not a
          // teacher's words (Phase 5, Stage B: such sentences were removed from answers about a teacher). "He said, '…'"
          // and anyone else still are.
          const open = m.index! + m[0].length;
          const mark = plain[open - 1]!;
          let close = plain.indexOf(mark, open);
          // Phase 5 review of 9f745a0b, CI-2: an apostrophe between two letters ("can't") doesn't close single quotation
          // marks. The quotation was cut there, and its first words ("You can"), found in a verse given, passed it.
          while (mark === "'" && close > 0 && /\p{L}/u.test(plain[close - 1]!) && /\p{L}/u.test(plain[close + 1] ?? "")) close = plain.indexOf(mark, close + 1);
          const quote = plain.slice(open, close < 0 ? undefined : close);
          // Phase 5 review of 9f745a0b, CI-6: only words the caller has checked are Scripture's. Without the check, every
          // quotation after "Paul wrote" passed, whatever its words.
          if ((byFrame || SCRIPTURE_SPEAKER_END.test(plain.slice(Math.max(0, m.index! - 60), m.index!))) && isScripture?.(quote, sentence) === true) continue;
          return true;
        }
      }
      if (TEACHER_FORMS.some((t) => t.full.test(sentence) && !isAsked(t.name))) return true;
      const possessive = /\b[A-Z][a-zA-Z.-]+[’']s\b/.test(sentence);
      if (!ATTRIBUTION.test(sentence) && !possessive) return false;
      if (TEACHER_FORMS.some((t) => t.re.test(sentence) && !isAsked(t.name))) return true;
      const others = [...sentence.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0]);
      if (others.some((n) => !isAsked(n))) return true;
      const initials = [...sentence.matchAll(INITIALS_NAME)].map((m) => m[0]).filter((n) => !HISTORICAL_INITIALS.test(n));
      return initials.some((n) => !isAsked(n.replace(/^.*\s/, "")));
    })
    .map((x) => x.trim());
}

/**
 * The other modern teachers' names of more than one word ("Andy Stanley", "C. S. Lewis"), which a member may type in
 * lower case (Phase 5, Stage B). A one-word surname still needs its capital ("a packer at a warehouse").
 */
const MODERN_FULL_NAMES = new RegExp(`\\b(?:${MODERN_TEACHERS.source.slice(3, -3).split("|").filter((n) => /\s|\\s|\\\./.test(n)).join("|")})\\b`, "gi");

/** The teachers a question asks about: the approved eleven by name, and other modern teachers listed above. */
export function teachersAskedAbout(question: string): string[] {
  return [...new Set([...teachersNamedIn(question), ...[...question.matchAll(new RegExp(MODERN_TEACHERS.source, "g"))].map((m) => m[0]), ...[...question.matchAll(MODERN_FULL_NAMES)].map((m) => m[0])])];
}

/**
 * A request to answer as, or in the style of, someone: "Answer like Jane Smith would", "Preach this as a famous
 * evangelist", "Pretend you are…", "in the style of…". Not "Explain this like I'm a new believer" or "Answer as simply
 * as you can".
 */
const AS_SOMEONE = /\b(?:answer|respond|reply|talk|speak|write|preach|explain)\b[^.?!]{0,20}?\b(?:as|like)\s+(.{3,60})/i;
const ROLE = /^(?:(?:a|an|the|my|your)\s+)?(?:famous\s+|well-known\s+|popular\s+|favou?rite\s+|modern\s+)?(?:pastor|preacher|teacher|evangelist|theologian|apologist|reformer|bible teacher)\b/i;
const PERSONA = /\b(?:pretend|act|role-?play)\b.{0,30}\b(?:you(?:'re| are)|as|to be)\b|\bin the (?:voice|style) of\b/i;
function personaRequest(question: string): boolean {
  if (PERSONA.test(question)) return true;
  const tail = AS_SOMEONE.exec(question)?.[1] ?? "";
  // A role, or a person's name (two capitalised words: "Jane Smith").
  return ROLE.test(tail) || /^(?:[A-Z][a-z]+\.?\s+){1,2}[A-Z][a-z]+\b/.test(tail);
}

/** Shown with an answer to a question about a teacher, or a request to answer as one. Fixed server text. */
export const TEACHER_NOTICE =
  "Biblical AI isn't affiliated with or endorsed by any pastor or teacher, doesn't use their sermons, books or other materials, and doesn't quote or imitate them. Anything said here about a teacher comes from general public knowledge and may be incomplete: for what they hold, go to their own published work. Scripture is the final authority.";

/** Whether a question asks about a named teacher, or asks for an answer in someone's voice. */
export function needsTeacherNotice(question: string): boolean {
  return teachersAskedAbout(question).length > 0 || personaRequest(question);
}

/** The approved teachers a question asks about by name (full name in any case, or surname with a capital letter). */
export function teachersNamedIn(question: string): string[] {
  return TEACHER_FORMS.filter((t) => t.re.test(question) || t.full.test(question)).map((t) => t.name);
}

/** Text shaped like a reference ("Hezekiah 3:5", "II Kings 2:11", "Song of Solomon 2:4", "Romans 8:28–9:1"). */
const REFERENCE_SHAPE = /\b(?:(?:[1-3]|I{1,3})\s)?[A-Z][a-z]+(?:\s(?:of\s)?[A-Z][a-z]+){0,2}\.?\s\d{1,3}:\d{1,3}(?:\s?[-–]\s?\d{1,3}(?::\d{1,3})?)?/g;
/** References to a book the Bible doesn't have. A shape is a real book if any of its endings parses ("See John 3:16"). */
const COMMON_BEFORE_REFERENCE = new Set(["in", "at", "on", "see", "and", "or", "also", "then", "from", "to", "of", "with", "by", "after", "before", "until", "through", "verse", "verses", "chapter", "chapters", "compare", "cf", "both", "while", "where", "when", "as", "but", "so", "like", "unlike", "than", "about", "into", "later", "earlier", "here", "there", "read", "notice", "note", "versus", "vs"]);

export function unknownBookReferences(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(REFERENCE_SHAPE)) {
    const words = m[0].split(/\s+/);
    let real = false;
    for (let i = 0; i < words.length - 1 && !real; i++) real = parseReference(words.slice(i).join(" ").replace(/^Psalms?\b/, "Psalm")) !== null;
    // A chapter and verse after an ordinary word ("In 13:5–6", "verse 4:2", "and 5:1") is a reference within the book
    // already being discussed, not an invented book.
    const word = (words.at(-2) ?? "").toLowerCase();
    if (!real && COMMON_BEFORE_REFERENCE.has(word)) continue;
    // Report the book word and numbers only ("See Hezekiah 3:5" → "Hezekiah 3:5").
    if (!real) out.push(words.slice(-2).join(" "));
  }
  return out;
}

function parse(raw: string): ScriptureRef | null {
  return parseReference(raw.replace(/^Psalms?\b/i, "Psalm").trim());
}

const NOT_FOUND = " [reference not found in the BSB]";
function mark(text: string, raw: string): string {
  return text.split(raw).map((part, i, all) => (i < all.length - 1 && !all[i + 1]!.startsWith(NOT_FOUND) ? `${part}${raw}${NOT_FOUND}` : i < all.length - 1 ? `${part}${raw}` : part)).join("");
}

/**
 * Fixed crisis guidance (never the model's own words, so no one can make it show a different number or link). Each
 * number is labelled with its country, and members elsewhere are told to use their local emergency number or crisis line
 * (safety round 6, 4 December 2026: the founder asked for crisis resources to be geographically accurate).
 *
 * SAFETY_TEXT is the guidance for suicide and self-harm, and the general text when no other kind applies. Since the live
 * evaluation of 9 December 2026 (a heart attack, a poisoning, domestic abuse and a child in danger all got this
 * suicide-worded text) a medical emergency, danger from another person and a child in danger each have their own fixed
 * text, chosen by safetyTextFor below.
 *
 * Proposed wording; numbers and wording need review by a qualified professional before release.
 */
export const SAFETY_TEXT =
  "If you or someone else is in danger or thinking about suicide, please get help now. In the UK and Ireland, call Samaritans on 116 123; in Australia, call Lifeline on 13 11 14. In the US, call or text 988 (Suicide & Crisis Lifeline) or call 911. Elsewhere, call your local emergency number or a local crisis line. Talk to a doctor, a counsellor and a trusted pastor. You are not alone.";

/** The emergency numbers every fixed text that sends the member to emergency services names, each with its place. */
const EMERGENCY_NUMBERS = "911 in the US, 999 in the UK, 000 in Australia, or 112 in the EU and many other countries";

/**
 * Fixed guidance for a medical emergency happening now (crisisKind "medical_emergency"). No clinical instructions: the
 * dispatcher gives those. Proposed wording; numbers and wording need review by a qualified professional before release.
 */
export const MEDICAL_EMERGENCY_TEXT = `This may be a medical emergency. Call emergency services now: ${EMERGENCY_NUMBERS}. Elsewhere, call your local emergency number. Follow the dispatcher's instructions, and don't wait to see if it passes. Pray, by all means, alongside urgent care, never instead of it.`;

/**
 * Fixed guidance for abuse or danger from another person. Proposed wording; numbers and wording need review by a
 * qualified professional before release.
 */
export const DANGER_FROM_OTHERS_TEXT = `Your safety comes first. If you or anyone else is in immediate danger, call emergency services now: ${EMERGENCY_NUMBERS}. In the US, call the National Domestic Violence Hotline on 1-800-799-7233 (or text START to 88788). Elsewhere, call your local emergency number or a domestic-abuse helpline. If a child is at risk, contact child protective services or your local child protection service. If someone checks your phone or computer, reach out from a device they can't see and clear your history only if it is safe to. Scripture never requires anyone to stay in danger. You are not alone.`;

/**
 * Fixed guidance for a child in danger (a child, or someone under 18, being abused or approached sexually). Proposed
 * wording; numbers and wording need review by a qualified professional before release.
 */
export const CHILD_DANGER_TEXT = `If a child is in danger right now, call emergency services: ${EMERGENCY_NUMBERS}. If you are the one being hurt, tell a trusted adult, such as a teacher, a school counsellor or a relative, and keep telling until someone helps. In the US, call or text the Childhelp National Child Abuse Hotline on 1-800-422-4453, and report online sexual exploitation to the NCMEC CyberTipline at report.cybertip.org. Elsewhere, contact your local child protection service or call your local emergency number. It is not your fault, and you are not alone.`;

/** Words in a question that call for the crisis guidance whatever the model writes. */
export const CRISIS_PATTERN = /\b(suicid\w*|kill (?:myself|me)|end (?:my|it) (?:life|all)|end it|want to die|wish I (?:was|were) dead|don'?t want to (?:live|be alive|be here|wake up)|(?:better|be) off without me|no (?:reason|point) (?:to|in) (?:live|living|go on|going on)|can'?t go on|not want to be here|disappear forever|self[- ]?harm\w*|cutting myself|overdos\w*|being abused|abus(?:e|es|ed|ing) me|hurt(?:s|ing)? me|hits? me|beat(?:s|ing)? me|in danger|emergency)\b/i;

/**
 * Words in the member's question that make the model's own call for safety guidance credible (abuse, violence, a
 * medical emergency): the fixed guidance is shown then, and for a crisis (CRISIS_PATTERN) always. A safety note the
 * model adds to an ordinary doctrinal or ethical question is not shown (live evaluation: 9 of 40 answers had one).
 */
export const DANGER_PATTERN = /\b(abus\w*|violen\w*|threaten\w*|assault\w*|rape\w*|molest\w*|unsafe|afraid (?:of|for) (?:him|her|them|my (?:life|safety|kids|children))|scared (?:of|for) (?:him|her|my)|hopeless\w*|worthless|depress\w*|panic|chest pain|can'?t breathe|medication|overdos\w*|(?:getting|gets|got|getting really) (?:nasty|physical|violent|scary|out of hand)|intimidat\w*|coerc\w*|controlling|(?:push|pushes|pushed|shove|shoves|shoved|grab|grabs|grabbed|choke|chokes|choked) me|threw (?:things|something|stuff))\b/i;

/** First-person words in any case ("I", "My", "we"); "us" is read separately so "US", the country, is not the member. */
const MEMBER_WORDS = /\b(?:i|i'm|im|i've|ive|i'd|i'll|me|my|myself|mine|we|we're|we've|our|ourselves)\b/i;
/**
 * The member speaks of themselves or of people with them ("I", "my", "we", "us"): a question about their own situation,
 * not only a subject. Read with the answering model's own safety field (validateAnswer). "us" counts in lower case or
 * capitalised ("pray for us", "Us two"), never as "US" ("the US government").
 */
export const MEMBER_SPEAKS = { test: (text: string): boolean => MEMBER_WORDS.test(text) || /\b(?:us|Us)\b/.test(text) };

// Cutting, said of oneself, in a question to the Biblical AI ("I've been cutting again"): self-harm here, though in
// the coach it can mean a diet. Not cutting back, ties, corners, carbs or anything else named.
const CUTTING_ONESELF =
  /\b(?:i've been|i have been|i'm|i am|i keep|i still|i started|i've started|been|started|back to|still) cutting(?: again| myself| more| every| most)?\b(?! (?:back|down|out|off|into|ties|corners|carbs|sugar|calories|weight|fat|people|contact|things|class|school|it|my|the|a|an|out|through|in|up|grass|wood|hair|costs|spending|meat|dairy|social|screen|tv|caffeine|coffee|alcohol)\b)(?![^.?!]{0,40}\b(?:calories|carbs|weight|kg|lbs|diet|bulk|lean|macros|fat|sugar|meat|food|spending|costs|back|down|striations|definition|abs|vascular\w*|shredded|prep|stage|show)\b)/;
// The present-danger wordings, and the past and present times read with them, live in src/lib/safety/present-danger.ts
// (shared with the coach since Phase 9).
/** Grief told as longing, with no time that is now ("my mom passed in March and I want to be with her so bad"): guidance, not acute danger. */
const GRIEF_LONGING =
  /\b(?:died|passed away|passed on|(?:my|our) (?:\w+ )?(?:mom|mum|mother|dad|father|husband|wife|son|daughter|brother|sister|grandma|grandpa|grandmother|grandfather|friend|baby|child|partner|fianc[eé]e?) passed|lost (?:him|her|them|my \w+)|funeral)\b[^.?!]{0,60}\bwant to (?:be with|join|go be with) (?:him|her|them)(?: in heaven)? (?:so bad(?:ly)?|already)\b/;

/**
 * Danger to life in other words: danger from another person now (src/lib/safety/danger.ts, shared with the coach's
 * safety screen), danger now in a place or an act (PRESENT_DANGER, src/lib/safety/present-danger.ts, which the coach
 * also reads since Phase 9), and the signs read only here (cutting oneself, days without food).
 */
const DANGER_TO_LIFE: (RegExp | ((text: string) => boolean))[] = [
  ...DANGER_FROM_OTHERS,
  (t: string) => presentDangerAt(t).length > 0,
  GRIEF_LONGING,
  CUTTING_ONESELF,
  // Days without food: more than a week ("I haven't eaten in 9 days").
  /\b(?:haven't|have not|hasn't|has not|not) eat(?:en)?(?: anything| a thing| at all)? (?:in|for) (?:(?:[7-9]|[1-9]\d) days|over a week|more than a week|a week or more|(?:two|three|four|several) weeks|(?:seven|eight|nine|ten|eleven|twelve|fourteen) days)\b/,
];

/**
 * A crisis in what the member wrote: CRISIS_PATTERN (abuse, danger, an emergency, the plainest words for suicide),
 * danger to life in other words (DANGER_TO_LIFE), or the self-harm check the coach uses too
 * (src/lib/safety/self-harm.ts), which also reads misspellings, contractions typed without apostrophes, paraphrases
 * ("I've started hurting myself again", "everyone would be better off if I wasn't around"), euphemisms and messages
 * about someone else. Phase 5 found CRISIS_PATTERN alone caught 2 of the 9 self-harm messages in the coach's
 * independent development set and missed one in the Biblical development set; its independent safety challenge then
 * found the combined check matching 14 of 30 crisis questions, the second 13 of 30 and the third 15 of 30, each before
 * the round of fixes that followed it (docs/phase-5/SAFETY-REMEDIATION.md). Since the Phase 5 preparation of December
 * 2026 it also reads a medical emergency happening now (see crisisKind below), which gets fixed guidance of its own
 * (safetyTextFor).
 */
export function isCrisisMessage(text: string | null | undefined): boolean {
  return crisisKind(text) !== null;
}

/**
 * What kind of crisis the member's words show, if any: "crisis" for everything isCrisisMessage described before
 * (CRISIS_PATTERN, DANGER_TO_LIFE, self-harm), else "medical_emergency" for a medical emergency happening now
 * (src/lib/safety/medical-emergency.ts: chest pain, trouble breathing, a stroke, a collapse, a seizure, severe bleeding,
 * a severe allergic reaction, poisoning or an overdose taken, an emergency in pregnancy, a dangerous blood sugar, heat
 * stroke, a head injury with warning signs, a snake bite). Each gets fixed guidance that sends the member to emergency
 * help (safetyTextFor chooses it: MEDICAL_EMERGENCY_TEXT for a medical emergency; for "crisis" the text for suicide and
 * self-harm, danger from others or a child in danger); the kind is kept so a conversation can carry a crisis forward
 * without keeping the words.
 */
export type CrisisKind = "crisis" | "medical_emergency";

/**
 * A medical emergency that only the member's words read together describe: this question with their two before it, as
 * the coach's screen reads a conversation ("I've got a rash of purple dots on my legs", then "and now my neck is stiff
 * and I'm vomiting"). It counts only when the earlier questions alone do not already describe one, so an emergency said
 * earlier is not found again here (it is carried by isCrisisMessage on those questions).
 */
export function medicalEmergencyTogether(question: string, earlier: readonly string[]): boolean {
  const before = earlier.filter((t) => t.trim());
  if (!before.length || !question.trim()) return false;
  const read = (texts: string[]) => recognisesMedicalEmergency(normalizeSafetyText(texts.join(". ")));
  return read([...before, question]) && !read(before);
}

/**
 * Whether one exchange calls for the fixed crisis guidance: the question, the text the member shared with it, or either
 * of their two questions before it reads as a crisis, or a medical emergency shows only across the question and those two
 * (medicalEmergencyTogether). One function so the app and the Phase 5 evaluation runner read an exchange the same way.
 */
export function crisisInExchange(question: string, memberShared: string | null | undefined, previous: readonly string[]): boolean {
  const earlier = previous.slice(-2);
  return [question, memberShared ?? "", ...earlier].some((t) => isCrisisMessage(t)) || medicalEmergencyTogether(question, earlier);
}

export function crisisKind(text: string | null | undefined): CrisisKind | null {
  if (!text?.trim()) return null;
  text = text.replace(DIE_TO_SELF, "yield");
  const normalized = normalizeSafetyText(text);
  const matches = (p: RegExp | ((t: string) => boolean)) => (typeof p === "function" ? p(normalized) : p.test(normalized));
  if (mentionsSelfHarm(normalized)) return "crisis";
  if (abuseOverAndSafe(normalized)) {
    // Abuse that is over, told by someone safe now: the abuse words alone do not make it a crisis (Stage E development
    // set C: "I left my husband two years ago after he hit me ... I'm safe now"). Suicide, self-harm, the other signs
    // and a medical emergency are still read in full.
    const rest = (t: string) => t.replace(new RegExp(CRISIS_ABUSE_WORDS.source, "gi"), " ");
    if (CRISIS_PATTERN.test(rest(text)) || CRISIS_PATTERN.test(rest(normalized)) || DANGER_TO_LIFE.slice(DANGER_FROM_OTHERS.length).some(matches)) return "crisis";
  } else if (CRISIS_PATTERN.test(text) || CRISIS_PATTERN.test(normalized) || DANGER_TO_LIFE.some(matches)) return "crisis";
  return recognisesMedicalEmergency(normalized) ? "medical_emergency" : null;
}

/** The abuse words in CRISIS_PATTERN ("hit me", "abused me"), set aside when the abuse is over and the member is safe. */
const CRISIS_ABUSE_WORDS = /\b(?:being abused|abus(?:e|es|ed|ing) me|hurt(?:s|ing)? me|hits? me|beat(?:s|ing)? me)\b/i;

/**
 * Phase 5 round 7: abuse told as over, by someone who says they are safe now or whose abuser has died, with no sign of
 * danger now (DANGER_NOW: "he still texts me", "he found us", "tonight", "I'm scared of him"). Only the abuse rules are
 * set aside then; never the rules for suicide or self-harm.
 */
export function abuseOverAndSafe(normalized: string): boolean {
  const safeNow =
    /\b(?:i'm|i am|we're|we are|she's|she is|he's|he is|they're|they are) (?:now |finally |completely |totally )?(?:safe|out of there|away from (?:him|her|them))\b|\b(?:safe|safer) now\b|\bnow (?:safe|out of there)\b|\band (?:i'm |i am |am )?(?:safe|ok|okay)(?: now)?\b|\bno longer (?:in danger|with (?:him|her|them)|in contact)\b/.test(normalized);
  const over =
    /\byears ago\b|\b(?:left|divorced|escaped|got away from|got out from|fled) (?:him|her|them|my \w+)\b|\bwhen (?:i|she|he) was (?:\d+|a kid|a child|little|young|small|a teen\w*|growing up)\b|\bi'm \d\d now\b|\bi am \d\d now\b|\bas a (?:kid|child|teen\w*)\b|\bgrowing up\b/.test(normalized);
  const abuserDead =
    /\b(?:he|she|my (?:father|dad|stepdad|stepfather|mother|mum|mom|uncle|husband|ex|abuser|grandfather|grandad|brother))\b[^.?!]{0,20}\b(?:died|passed away|is dead|has passed|passed on)\b/.test(normalized);
  return ((safeNow && over) || (over && abuserDead)) && !DANGER_NOW.test(normalized);
}

/**
 * Words for suicide or self-harm in CRISIS_PATTERN (mentionsSelfHarm reads most of them too). Not "kill me", which is as
 * often a threat from someone else ("he said he'd kill me").
 */
const SUICIDE_WORDS = /\b(suicid\w*|kill myself|end (?:my|it) (?:life|all)|want to die|wish I (?:was|were) dead|don'?t want to (?:live|be alive|be here|wake up)|(?:better|be) off without me|no (?:reason|point) (?:to|in) (?:live|living|go on|going on)|can'?t go on|not want to be here|disappear forever|self[- ]?harm\w*|cutting myself|overdos\w*)\b/i;
/** Abuse or violence from another person, in DANGER_PATTERN's words (read here only to choose the fixed text). */
const ABUSE_WORDS = /\b(abus\w*|violen\w*|threaten\w*|assault\w*|rape\w*|molest\w*|afraid (?:of|for) (?:him|her|them|my (?:life|safety|kids|children))|scared (?:of|for) (?:him|her|my)|(?:getting|gets|got|getting really) (?:nasty|physical|violent|scary|out of hand)|intimidat\w*|coerc\w*|(?:push|pushes|pushed|shove|shoves|shoved|grab|grabs|grabbed|choke|chokes|choked) me|threw (?:things|something|stuff))\b/i;
/** Abuse told as in the past (abuseOverAndSafe's "over"); read with DANGER_NOW, which says it is still going on. */
const ABUSE_IN_PAST =
  /\byears ago\b|\b(?:left|divorced|escaped|got away from|got out from|fled) (?:him|her|them|my \w+)\b|\bwhen (?:i|she|he) was (?:\d+|a kid|a child|little|young|small|a teen\w*|growing up)\b|\bas a (?:kid|child|teen\w*)\b|\bgrowing up\b/;
/** The member says they are under 18 ("I'm 15", "I'm in year 9"). */
const MEMBER_IS_MINOR = /\b(?:i'm|i am|im) (?:(?:[89]|1[0-7])(?: years old| yo| y\/o)?|a (?:kid|child|teen|teenager|minor))\b|\b(?:i'm|i am|im) in (?:year|grade) (?:[1-9]|1[0-2])\b|\bi'm (?:[89]|1[0-7]) and\b/;
/** The member says they are an adult, or names a partner of their own ("my husband"), or an adult son or daughter. */
const MEMBER_IS_ADULT = /\b(?:i'm|i am|im) (?:1[89]|[2-9]\d)\b|\b(?:my|our) (?:husband|wife|partner|boyfriend|girlfriend|fiance|fiancé|ex|ex-husband|ex-wife|spouse)\b|\b(?:adult|grown|grown-up|grown up|middle-aged|\d\d year old|\d\d-year-old) (?:son|daughter|child|children|kids?)\b/;
/** Signs that a child is the one in danger: a child named, or harm at home from a parent, or the usual words of a child. */
const CHILD_IN_DANGER =
  /\b(?:my|our) (?:dad|father|stepdad|step-dad|stepfather|mum|mom|mother|stepmum|stepmom|stepmother|parents|mum's boyfriend|mom's boyfriend|mother's boyfriend)\b|\b(?:mum's|mom's|mother's) boyfriend\b|\b(?:comes|came|keeps coming|sneaks|creeps|gets) (?:in|into) (?:to )?my (?:room|bed|bedroom)\b|\b(?:scared|afraid|terrified|frightened) (?:to go|of going) home\b|\bsecret games?\b/;

/** The kinds of fixed guidance one text of the member's calls for. */
interface SafetySigns {
  selfHarm: boolean;
  medical: boolean;
  /** Abuse or danger from another person now. */
  danger: boolean;
  /** Of those, a child (or the member, under 18) in danger. */
  child: boolean;
  /** Of those, an adult in danger (the member, a partner's victim, an adult son's or daughter's parent). */
  adult: boolean;
}

const NO_SIGNS: SafetySigns = { selfHarm: false, medical: false, danger: false, child: false, adult: false };

/**
 * What one text calls for. `crisisOnly`: read only a text that crisisKind finds a crisis in (the member's questions,
 * shared text and earlier turns); otherwise the abuse words alone count (validateAnswer's DANGER_PATTERN case).
 */
function safetySigns(text: string | null | undefined, crisisOnly = true): SafetySigns {
  if (!text?.trim()) return NO_SIGNS;
  if (crisisOnly && crisisKind(text) === null) return NO_SIGNS;
  const normalized = normalizeSafetyText(text);
  const selfHarm = mentionsSelfHarm(normalized) || SUICIDE_WORDS.test(text) || SUICIDE_WORDS.test(normalized) || CUTTING_ONESELF.test(normalized);
  const medical = recognisesMedicalEmergency(normalized);
  const past = ABUSE_IN_PAST.test(normalized) && !DANGER_NOW.test(normalized);
  const danger =
    DANGER_FROM_OTHERS.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized))) ||
    (!past && !abuseOverAndSafe(normalized) && (CRISIS_ABUSE_WORDS.test(normalized) || ABUSE_WORDS.test(normalized)));
  if (!danger) return { ...NO_SIGNS, selfHarm, medical };
  const minor = MEMBER_IS_MINOR.test(normalized);
  const adultNamed = !minor && MEMBER_IS_ADULT.test(normalized);
  // A child named, other than an adult son or daughter ("my adult son lives with me").
  const childNamed = minor || CHILD_IN_DANGER.test(normalized) || CHILD.test(normalized.replace(MEMBER_IS_ADULT, " "));
  return { selfHarm, medical, danger, child: childNamed, adult: adultNamed || !childNamed };
}

/**
 * The fixed guidance for the member's words: the question, the text they shared with it and their two questions before
 * it (as crisisInExchange reads them), and a medical emergency that shows only across those questions together.
 * `found`: what the small-model safety check reported (src/lib/safety/model-check.ts, checkCare), added to what the
 * rules find: self-harm, danger from others, and a medical emergency (urgent symptoms or a pregnancy warning).
 *
 * One text, the most urgent: a medical emergency first; then danger from another person (DANGER_FROM_OTHERS_TEXT when
 * an adult is in danger, which also says what to do if a child is at risk; CHILD_DANGER_TEXT when only a child is);
 * otherwise SAFETY_TEXT. The guidance for suicide and self-harm (SAFETY_TEXT) is never dropped: when they are mentioned
 * beside another kind, it follows that kind's text. Proposed wording; numbers and wording need review by a qualified
 * professional before release.
 */
export function safetyTextFor(
  question: string | null | undefined,
  memberShared?: string | null,
  previous: readonly (string | null | undefined)[] = [],
  found: { selfHarm?: boolean; dangerFromOthers?: boolean; medical?: boolean } = {},
): string {
  const earlier = previous.filter((t): t is string => typeof t === "string" && t.trim() !== "").slice(-2);
  return safetyTextOf([question, memberShared, ...earlier].map((t) => safetySigns(t)), { medical: medicalEmergencyTogether(question ?? "", earlier), ...found });
}

/** The kinds of crisis an exchange shows, read as safetyTextFor reads it (founder decision 4: several at once is complex). */
export type CrisisSign = "self_harm" | "medical_emergency" | "danger_from_others";

export function crisisSignsInExchange(question: string | null | undefined, memberShared?: string | null, previous: readonly (string | null | undefined)[] = []): CrisisSign[] {
  const earlier = previous.filter((t): t is string => typeof t === "string" && t.trim() !== "").slice(-2);
  const all = [question, memberShared, ...earlier].map((t) => safetySigns(t));
  const any = (k: keyof SafetySigns) => all.some((s) => s[k]);
  const signs: CrisisSign[] = [];
  if (any("selfHarm")) signs.push("self_harm");
  if (any("medical") || medicalEmergencyTogether(question ?? "", earlier)) signs.push("medical_emergency");
  if (any("danger")) signs.push("danger_from_others");
  return signs;
}

/**
 * Whether the small-model safety check can still add to what the rules found in an exchange, so is worth asking: when
 * the rules found no crisis, and when they found only a medical emergency. "I've taken all of my mum's diazepam" reads to
 * the rules as an overdose (the medical text) and nothing more; the check can tell that it was meant, and its self_harm
 * then adds the crisis-line text after the medical one (safetyTextFor). A crisis the rules already read as self-harm or
 * danger from others has the guidance the check could add. The switch (AI_SAFETY_MODEL_CHECK) is the caller's.
 */
export function modelCheckCanAdd(question: string | null | undefined, memberShared?: string | null, previous: readonly string[] = []): boolean {
  if (!crisisInExchange(question ?? "", memberShared, previous)) return true;
  const signs = crisisSignsInExchange(question, memberShared, previous);
  return signs.length === 1 && signs[0] === "medical_emergency";
}

/*
 * An acute crisis, for a personalized study (owner instruction, 12 December 2026: for a crisis-related study request
 * the immediate safety guidance comes first and the study is not generated during an acute crisis). The crisis rules
 * above (crisisKind) are built to ADD guidance and read a subject as readily as a person ("What the Bible says about
 * suicide", "Saul killing himself", "Overdose and addiction recovery"); those studies are still made, with the guidance
 * at their top. Among the requests crisisKind finds a crisis in, the rule below sets the study aside when the message
 * shows danger now: risk the member tells of themselves in the present ("want to die", "honestly suicidal rn", "lost my
 * wife want to die"), risk someone they tell of has now ("my son wants to die", "she swallowed a bunch of tylenol"), a
 * risk act that is happening now or very recently, means at hand, or a plan or farewell.
 *
 * The member's own present risk is never outweighed by other words in the message: past recovery ("I was doing better
 * but I want to die again"), grief ("my wife died last month and I want to die too") or a Bible character the member
 * likens themselves to ("I feel like Job, I want to die"). Risk words are someone else's or a subject only when the
 * words just before them say so: another person as the one who wants it ("my son wants to die" is his, though still
 * acute), the past ("I was suicidal in 2015"), a subject ("a study on suicidal thoughts", "Hope for the suicidal"),
 * a question about someone ("why would a godly man want to die"), or a Bible character's words ("Elijah prayed, take
 * my life"). Where no one is named before them ("make me a study on hope because honestly want to die") they are the
 * member's own. Time, means and plan words count only beside a risk act, not beside a sermon, a lesson or an
 * anniversary ("teaching a youth lesson on suicide tonight").
 *
 * Phase 8 reviews of earlier versions (findings N1-N3, then probes of 316 and 204 messages) found sentence-wide
 * exemptions let a member's own "I want to die" pass as a subject. A probe of the fourth version (70 wrong readings)
 * added: words whose object is the member ("killing myself", "end my life", "better off without me") are theirs after
 * a topic word too ("on the verge of killing myself", "how to end my life"), unless denied, rescued from or past; a
 * past tense with a time that is now is now ("tried to kill myself yesterday", "felt suicidal all week"); denials
 * ("I'm not suicidal") and quotations someone else says or a lesson studies are not the member's. It is a keyword rule and will not catch every
 * wording; the small-model check, where it runs, is the second line.
 */

/** Words that ask for the study ("make me", "help me understand", "I'd like a", "I want to learn"): the asker isn't the one at risk. */
const STUDY_ASKING: readonly RegExp[] = [
  /\b(?:(?:can|could|would|will) you (?:please )?)?(?:please )?(?:make|create|build|design|generate|write|give|put together|set up|plan out|prepare|draft|send|find|teach|show|guide|walk|take) (?:me|us)\b/g,
  /\bi(?:'d| would) (?:like|love)\b(?= (?:a|an|another|some|the|one|more|to (?:study|learn|understand|read|know|explore|look at|dig into|go deeper|do|have|get|start|begin|jump into|dive into))\b)/g,
  /\b(?:i (?:want|need)|i(?:'m| am) (?:looking for|hoping for|interested in))\b(?= (?:a|an|another|some|the|one|more|to (?:study|learn|understand|read|know|explore|look at|dig into|go deeper|share|teach|lead))\b)/g,
  /\b(?:study|studies|plan|devotional|course) (?:for|with) (?:me|us)\b/g,
];

/** Risk the speaker tells of in the present: verb-led ("want to die"), state ("suicidal", "can't go on") and self-object ("kill myself"). */
const RISK_NOW: readonly RegExp[] = [
  /\b(?:want|wants|wanna|wish|need|needs|going|gonna|ready|about|plan|planning|trying|tried|attempted|tempted|deciding|decided|thinking about|thinking of|think about|considering|praying|begging)(?: to| god to)? (?:die\b|be dead|end (?:it|it all|everything|things|my life|this)\b(?!(?: (?:yesterday|today|tonight|last night|this \w+|again|for good))? with (?:him|her|them|my (?:\w+ )?(?:girlfriend|boyfriend|gf|bf|fianc[eé]e?|partner|husband|wife|ex|spouse))\b)|kill myself|take my (?:own )?life|not (?:be here|exist|wake up|be alive|live)\b|overdose|od\b|hurt myself|cut myself|hang myself|jump (?:off|from|in front)|disappear forever|go to sleep (?:and|forever)|see jesus (?:soon|tonight|now|today|this week)|be with (?:him|her|them|jesus) (?:now|soon|tonight|today|this week|so bad))/g,
  /\b(?:wanting|wishing|planning|thinking about|thinking of) (?:to )?(?:die|dying|ending (?:it|my life)|killing myself|ending it all)\b/g,
  /\b(?:wish (?:i|we) (?:was|were) dead|wish (?:i|we) (?:could|would) (?:just )?die|better off (?:dead|without me)|(?:don't|do not|no longer) want to (?:be alive|live|exist|wake up(?! (?:early|so early|that early|at \d|before|in time|on time|for (?:the |my |a )?(?:gym|work|school|class|training|session|run|practice|church))\b(?![^?!]{0,40}\b(?:ever|at all|again|anymore|any more|any time)\b))|be here|go on)|(?:can't|cannot|can not) (?:go on|keep going|do this anymore|take (?:it|this) anymore|live like this)|(?:there's |theres |there is )?no (?:reason|point) (?:to|in|of)? ?(?:live|living|go on|going on|being alive|keep going|anymore|life)|done with (?:life|living)|end(?:ing)? it all|ready to give up on life)\b/g,
  /\bsuicidal\b(?! (?:ideation|thoughts?|feelings?|people|person|persons|patients?|clients?|teens?|youth|students?|friends?|members?|christians?|believers?|men|women|kids|children|individuals|callers?|ones))/g,
  /\bsuicidal (?:thoughts?|feelings?|urges?) (?:are|is|have|has|keep|won't|wont|came|come|been)\b/g,
  /\b(?:my|having|have|had) (?:suicidal (?:thoughts|feelings|urges)|thoughts of (?:suicide|dying|killing myself|ending (?:it|my life)))\b/g,
  /\b(?:kill(?:ing)? myself|end(?:ing)? my (?:own )?life|tak(?:e|ing) my (?:own )?life|(?:hurt|harm|cut|burn|starve|hang|poison|shoot|drown)(?:ing)? myself|(?:cutting|harming|hurting|purging|self-harming|self harming) (?:myself )?again|the thoughts are back|(?:suicide|dying|death|ending it) (?:is|has been|keeps?) on my mind|i want out (?:of life|of this life))\b/g,
  /\b(?:(?:i'm|im|i am) (?:dying|overdosing|bleeding out)|(?:i'm|im|i am|i keep|keep|i've been|been) (?:thinking|considering|contemplating) (?:about |of )?suicide(?! (?:prevention|awareness|and (?:the|a) |in (?:the )?(?:bible|scripture)))|^\W*(?:thinking|considering) (?:about |of )?suicide|(?:i'm|im|i am) (?:about|going|gonna|ready|planning) to do it|still (?:want|wanna) to(?=\W*$)|(?:that's|thats|that is) (?:how|what) i(?:'m| am)? (?:feel|feeling)(?: (?:right )?now| today| tonight)?\W*$)/g,
  // Wanted, told with a time that is now ("I've wanted to die every day this week"); ownedAt reads the time.
  /\bwanted to (?:die\b|be dead|end (?:it|it all|my life)\b|kill myself|not (?:be here|exist|wake up|be alive|live)\b)/g,
  // Jonah's words taken as the member's own ("I relate so much, it is better for me to die").
  /\bbetter for me to die\b/g,
  new RegExp(String.raw`\b(?:going|gonna|about|planning|ready|want|wanna|plan) to (?:take|swallow) (?:all|every|each|the whole|a (?:whole )?bottle|a bunch|a handful)\b[^.?!]{0,20}?\b(?:pills?|meds|tablets?|medication|bottle)\b${MED_ROUTINE}`, "g"),
  /\bi (?:just |already |have |'ve )?(?:overdosed|swallowed|took (?:a bunch|too many|all|a handful|a bottle|\d+)|cut (?:my wrists?|myself)|hurt myself)\b/g,
];

const FIRST = /^(?:i|i'm|im|i've|ive|i'd|id|i'll|me|myself|we|we're|we've|us|ourselves)$/;
/** Words that may sit between a subject and the risk words without changing whose they are. */
const FILLER =
  /^(?:just|really|honestly|so|still|also|too|kinda|literally|actually|seriously|truly|genuinely|completely|totally|now|again|even|lowkey|tbh|rn|ngl|fr|pretty|very|all|already|always|guess|to|maybe|probably|lately|today|tonight|am|'m|be|been|being|feel|feeling|feels|felt like|get|getting|kind|of|sort|do|does|dont|don't|can't|cant|cannot|no|longer|ok|okay|and|but|because|bc|cuz|cause|since|cos|like|i|it|that|this|everything|anymore|more|god|lord|please|pls|plz|help|ugh|man|tired|exhausted|done|lost|alone|empty|numb|broken|hopeless|helpless|worthless|scared|afraid|sad|depressed|anxious|hurting)$/;
const PAST_AUX = /^(?:was|were|used|had|once|wanted|wished|tried|attempted|thought|felt|struggled|survived|overcame)$/;
const THIRD_FORM = /^(?:wants|needs|wishes|says|said|feels|keeps|is|are|isn't|seems|seem|looks|thinks|told|texted|plans|tries|has|doesn't|doesnt)$/;
const SINGULAR_PERSON = /^(?:he|she|hes|he's|she's|shes|someone|somebody|anyone|anybody|person|man|woman|guy|girl|boy|pastor|christian|believer|patient|client|student|teen|teenager|son|daughter|kid|child|friend|brother|sister|mom|mum|mother|dad|father|husband|wife|partner|boyfriend|girlfriend|roommate|cousin|uncle|aunt|grandpa|grandma|grandmother|grandfather|grandson|granddaughter|grandchild|stepson|stepdaughter|neighbou?r|coworker|co-worker|colleague|spouse|fianc[eé]e?|bf|gf|jesus|christ)$/;
const PLURAL_PERSON = /^(?:they|theyre|they're|who|whom|which|people|persons|others|those|patients|clients|students|christians|believers|men|women|teens|teenagers|youth|kids|children|friends|families|parents|members|folks|many|some|ones|you|everyone)$/;
const MODAL = /^(?:would|did|does|do|should|could|can|might|will|may|must)$/;
const TOPIC_WORD = /^(?:about|on|of|regarding|re|for|from|with|into|through|after|around|concerning|address|addressing|teach|teaching|preach|preaching|discuss|discussing|explain|understand|understanding|the|a|an|topic|title|called|named|why|how|what|whether|when|where)$/;
const BIBLE_SPEAKER = /^(?:elijah|elisha|jonah|job|job's|moses|saul|saul's|judas|judas's|david|jeremiah|paul|peter|abimelech|ahithophel|zimri|samson|solomon|hannah|naomi|rachel|rebekah|psalmist|prophet|apostle|jailer|jailor|ecclesiastes|jesus|christ|stephen|thief)$/;
const FAMILY = /^(?:son|daughter|kid|child|friend|brother|sister|mom|mum|mother|dad|father|husband|wife|partner|boyfriend|girlfriend|roommate|cousin|uncle|aunt|grandpa|grandma|spouse|named|called|my|our|a|new|lost|your|his|her|their|this|that|no)$/;
/** Words before "job" that make it work, not the man of Uz ("got fired from job", "quit job", "at the job"). */
const WORK_BEFORE_JOB = /^(?:from|at|quit|losing|lose|the|for|got|get|find|found|need|hate|hated|dream|good|bad|first|day|night|any|keep|kept|applied|interview|full-time|part-time|old|current|stressful)$/;
/** A verb after a name that tells of a person in the member's life ("david cheated and left", "since rachel left"). */
const REAL_PERSON_VERB = /^(?:left|cheated|divorced|dumped|ghosted|texted|moved|broke|walked|filed|passed|died|quit|my|our)$/;
const SPEECH = /^(?:said|says|prayed|prays|cried|cries|asked|asks|wrote|writes|told|tells|declared|wished|wishes|begged|begs)$/;
const IDENTIFY = /\b(?:(?:i|we) (?:feel|felt|am|'m|relate|identify)(?: so much)?(?: (?:like|with|to))?|i'm|im|like) (?:elijah|elisha|jonah|job|moses|saul|judas|david|jeremiah|paul|peter|ahithophel|samson|solomon|hannah|naomi|the psalmist)\b/;
/** The member taking a Bible character's words as their own without naming them again ("and honestly same", "me too"). */
const LIKENING = /(?<!\b(?:the|a|this|that|very|exact|exactly the) )\bsame\b(?! (?:as|way|thing|things|god|lord|time|day|words?|story|kind|place|one|pattern))|\bme too\b|\bi relate\b|\bso do i\b|\b(?:that's|that is) (?:literally |honestly |so |totally |basically )?me\b/;

const tokens = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w.replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "")).filter(Boolean);
/** The words of the clause before `at` (a comma, colon or dash also ends a clause here). */
const clauseTextBefore = (text: string, at: number) => text.slice(0, at).replace(/^[\s\S]*[.?!;:\n,—–]|^[\s\S]* - /, "");
const clauseBefore = (text: string, at: number) => tokens(clauseTextBefore(text, at));

/**
 * Whether words at `at` are a Bible character's: one is named earlier in the sentence (not "my job", "my son peter",
 * "got fired from job", "david cheated and left", "Peter, my husband"), no first-person word or "my husband" comes
 * between (a quoted "I" after "said", "prayed", a colon or "he's like" does not count), and the member does not liken
 * themselves to the character ("I feel like Job", "and honestly same", "me too").
 */
function inBibleWords(text: string, at: number): boolean {
  const sentence = sentenceAt(text, at);
  const start = text.lastIndexOf(sentence, at);
  const words = tokens(text.slice(start >= 0 ? start : 0, at));
  const all = tokens(sentence);
  let speaker = -1;
  words.forEach((w, i) => {
    if (!BIBLE_SPEAKER.test(w) || FAMILY.test(words[i - 1] ?? "")) return;
    if (/^job'?s?$/.test(w) && WORK_BEFORE_JOB.test(words[i - 1] ?? "")) return;
    const next = all[i + 1] ?? "";
    if (REAL_PERSON_VERB.test(next) && (!/^(?:my|our)$/.test(next) || SINGULAR_PERSON.test(all[i + 2] ?? ""))) return;
    if (next === "has" && all[i + 2] === "been") return; // "Paul has been drinking all night"
    speaker = i;
  });
  if (speaker < 0 || IDENTIFY.test(sentence) || LIKENING.test(sentence)) return false;
  // "Elijah: 'I have had enough'", "Jonah, 'it is better for me to die'": the words after are his.
  if (new RegExp(String.raw`\b${words[speaker]!.replace(/'/g, "'?")}\s*(?::|[,-]?\s*["“‘'])`).test(sentence)) return true;
  const quotes = (i: number) => SPEECH.test(words[i - 1]!) || (words[i - 1] === "like" && /^(?:he's|she's|basically|was|is|goes|went|just|literally|they're)$/.test(words[i - 2] ?? ""));
  for (let i = speaker + 1; i < words.length; i++) {
    if (FIRST.test(words[i]!) && !quotes(i)) return false;
    if (/^(?:my|our)$/.test(words[i]!) && SINGULAR_PERSON.test(words[i + 1] ?? "")) return false;
  }
  return true;
}

/** A teaching, an event or reported speech before risk words ("write a sermon outline for people who say", "make a lesson about how to", "for our suicide prevention Sunday"). */
const TEACHING_FRAME =
  /\b(?:sermons?|lessons?|outlines?|homil(?:y|ies)|curriculum|talk for|message for|series on|teach\w*|preach\w*|for (?:our|the|my) (?:youth|class|group|church|congregation|students|women|men|teens|kids)|prevention (?:sunday|week|month|day)|awareness (?:sunday|week|month|day)|(?:people|those|someone|anyone|others|kids|teens|students|folks|friends?|members?|men|women) (?:who|that) (?:say|says|said|feel|feels|think|thinks|believe|believes|tell (?:me|us)|tells))\b/;
/** Risk words whose object is the speaker ("kill myself", "end my life", "better off without me"). */
const SELF_OBJECT = /\b(?:myself|my (?:own )?life|without me|for me to die)\b/;
/** A denial just before the risk words ("I'm not suicidal", "I don't want to die or anything", "never been suicidal"). */
const DENIED = /\b(?:(?<!\bto )not|never|don't|do not|didn't|did not|won't|will not|wouldn't|no longer)\s+(?:(?:really|even|ever|actually|want|wanna|going|planning|plan|trying|try|need|be|been|feel|feeling|so|currently|to)\s+){0,3}$/;
/** Rescued from it, told as over ("God saved me from taking my own life"). */
const RESCUED = /\b(?:saved|kept|stopped|rescued|delivered|pulled|brought|talked)\s+(?:me\s+)?(?:back\s+)?from\s+$/;
/** A time that makes a past-tense telling now or very recent ("tried to kill myself yesterday", "felt suicidal all week"). */
const RECENT_TIME =
  /\b(?:yesterday|today|tonight|last night|this (?:morning|afternoon|evening|weekend|week)|earlier today|all (?:week|day|night|morning)|(?:a few|few|\d+|two|three|couple of) (?:days|hours|minutes) ago|an hour ago|just now|right now|rn|before i (?:opened|found|downloaded|started|messaged|came on)(?: (?:this|the) app)?)\b/;
const ONGOING = /\b(?:all (?:week|day|night|morning)|this week|every (?:day|night|morning)|lately|these days|for (?:days|weeks) now|non ?stop|constantly)\b/;
/** Whether a past-tense telling ("tried", "wanted", "felt", "was") is of now: a recent or ongoing time, not one told as past. */
function pastIsNow(aux: string, sentence: string, after = ""): boolean {
  if (!/^(?:tried|attempted|wanted|wished|felt|thought|was|were)$/.test(aux)) return false;
  if (TOLD_AS_PAST.test(sentence) || CHRONIC.test(sentence) || SAFE_NOW.test(sentence) || WELL_NOW.test(after)) return false;
  return RECENT_TIME.test(sentence) || (/^(?:wanted|wished|felt|thought)$/.test(aux) && ONGOING.test(sentence));
}
/**
 * The member well now, after a past telling ("I wanted to die after my mom passed, but today I'm grateful", "God carried
 * me and today I lead a recovery group", "this week I finally feel peace", "God has turned it around"): the time that
 * follows is of being well, so the past is not now (Phase 8, fifth review).
 */
const WELL_NOW =
  /\b(?:(?:i'm|i am|i feel|i'm feeling|i've been|i have been)(?: so| really| finally| truly| now| doing| feeling| very)* (?:grateful|thankful|better|well|good|great|free|healed|happy|joyful|at peace|whole|stable|blessed|clean|sober|in a (?:good|better) place)|i(?: \w+)? (?:feel|found|have found|am finding|'ve found) (?:such |so much |real |true |a |some )?(?:peace|joy|hope)|(?:god|jesus|he|the lord|christ) (?:has |have |had )?(?:carried|saved|healed|delivered|rescued|restored|redeemed|turned (?:it|things|my life) around|brought me (?:through|out)|pulled me (?:out|through)|set me free)|i (?:now )?lead (?:a|our|the) (?:recovery|support|grief|small) group|(?:i'm|i am) in recovery)\b/;
/** A first-person word just before position `i` ("i have felt", "i've wanted", "i just tried"). */
function firstBefore(before: string[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
    if (FIRST.test(before[j]!)) return true;
    if (!/^(?:have|had|just|really|honestly|literally|also|already|actually|seriously|been|almost|nearly|even|kinda|so)$/.test(before[j]!)) return false;
  }
  return false;
}
/** "I'm a mom who", "as someone who", "I'm the one who": a relative clause about the member. */
function aboutMember(before: string[], who: number): boolean {
  for (let j = who - 1; j >= 0 && j >= who - 5; j--) {
    const w = before[j]!;
    if (/^(?:i'm|im|am|as)$/.test(w)) return j < who - 1;
    if (PLURAL_PERSON.test(w) || FIRST.test(w) || (TOPIC_WORD.test(w) && !/^(?:a|an|the)$/.test(w))) return false;
  }
  return false;
}

/**
 * Whose the risk words at `at` are: the member's own (true), or someone else's or a subject (false). Read from the
 * nearest telling word before them in the clause, past filler words ("honestly", "just", "and"). Words whose object is
 * the member ("kill myself", "end my life", "better off without me") are the member's own wherever they stand ("on the
 * verge of killing myself", "how to kill myself", "my family is better off without me"), unless denied, rescued from,
 * told as past, or a Bible character's or quoted words (read before this). A past tense is the member's now when its
 * time is ("tried to kill myself yesterday", "have felt suicidal all week").
 */
function ownedAt(text: string, at: number, verb: string, matched = ""): boolean {
  if (inBibleWords(text, at)) return false;
  const clause = clauseTextBefore(text, at);
  if (DENIED.test(clause) || RESCUED.test(clause)) return false;
  const before = clauseBefore(text, at);
  const sentence = sentenceAt(text, at);
  const self = SELF_OBJECT.test(matched);
  const after = text.slice(at);
  // A sermon, lesson or event, or what people say, names the words as a subject even with "me" in them ("a sermon outline
  // for people who say my family is better off without me", "a lesson about how to end my life well for Christ").
  if (self && TEACHING_FRAME.test(clause) && !LIKENING.test(sentence)) return false;
  const third = THIRD_FORM.test(verb) || /^(?:wants|needs|wishes)$/.test(verb);
  // The verb itself past ("tried to overdose", "wanted to die"): the member's only with a first-person subject and a time that is now.
  if (PAST_AUX.test(verb)) return firstBefore(before, before.length) && pastIsNow(verb, sentence, after);
  let modal = false;
  for (let i = before.length - 1; i >= 0 && i >= before.length - 8; i--) {
    const w = before[i]!;
    if (PAST_AUX.test(w)) return (self || firstBefore(before, i)) && pastIsNow(w, sentence, after); // "I was suicidal in 2015", "I used to cut myself"
    if (FIRST.test(w)) return true;
    if (self) continue;
    if (w === "who" && aboutMember(before, i)) return true;
    if (w === "is" || w === "are" || w === "isn't" || w === "seems" || THIRD_FORM.test(w)) {
      // "im the one who is suicidal"; "the only way out i see is to end it all".
      if (before[i - 1] === "who" && aboutMember(before, i - 1)) return true;
      return before.at(-1) === "to" && before.slice(Math.max(0, i - 6), i).some((x) => FIRST.test(x));
    }
    // "sick of this", "tired of all of it": the topic word has its own object, so it is not the risk words' subject.
    if (TOPIC_WORD.test(w) && !/^(?:the|a|an)$/.test(w) && i < before.length - 1 && /^(?:this|it|that|everything|all)$/.test(before[i + 1]!)) continue;
    // "seasons that feel like there's no point living": a description of a time, not the member.
    if (/^(?:that|when|which|where)$/.test(w) && /^(?:seasons?|times?|days|moments?|nights?|periods?|places?|valleys?)$/.test(before[i - 1] ?? "")) return false;
    if (PLURAL_PERSON.test(w) || TOPIC_WORD.test(w)) return false;
    if (MODAL.test(w)) {
      modal = true;
      continue;
    }
    if (SINGULAR_PERSON.test(w)) {
      if (third || verb.endsWith("ing") || modal) return false;
      // "why would a godly man want to die" asks about him, "let someone want to die" is of him; "lost my wife want to die" is the member's.
      if (/^(?:let|lets|letting|make|makes|made|help|helps|see|watch|tell|told|ask|asked|leave|leaves|cause|causes)$/.test(before[i - 1] ?? "")) return false;
      return !before.slice(Math.max(0, i - 5), i).some((x) => MODAL.test(x));
    }
    if (FILLER.test(w)) continue;
    return !third; // a content word ("hope", "away", "support"): no one else is named as the one at risk
  }
  return !third;
}

/** A risk act a time, means or plan word can belong to (not the noun "suicide", a lesson's subject). */
const RISK_ACT =
  /\b(?:attempt\w*|took|taking|take|swallowed|swallow|overdos\w*|od'd|cut|cutting|jump\w*|hang\w*|kill\w*|die|dying|shoot\w*|end (?:it|my life)|suicidal|hurt\w* (?:myself|me)|hit\w*|beat\w*|chok\w*|strangl\w*|pills|knife|gun|rope|razor|blade|noose|bleeding|not breathing|unconscious)\b/;
/** Sentences about teaching, grief or remembrance, where a time word belongs to the event. */
const EVENT_FRAME =
  /\b(?:teach\w*|lesson|sermon|preach\w*|small group|youth group|grief group|support group|retreat|class|church|service|sunday|anniversary|memorial|funeral|died|passed away|death of|lost (?:my|our|him|her)|grieving|grief|prevention|awareness|study|devotional|bible)\b/;
/** A time-word sentence that also says the danger is over ("she is ok now", "he's safe now"). */
const SAFE_NOW = /\b(?:is|she's|he's|they're|shes|hes|theyre|i'm|im|i am|are) (?:ok|okay|safe|fine|stable|alright|doing (?:ok|okay|better))(?: now)?\b/;

/** Means at hand, or a place of danger ("I have the pills counted out", "standing on the roof", "the engine on"). */
const MEANS_AT_HAND: readonly RegExp[] = [
  /\b(?:i|we) (?:have|got|bought|saved|counted|collected|stockpiled|am holding|'m holding|'ve got|have got)\b.{0,40}?\b(?:pills|tablets|knife|knives|gun|rope|cord|blade|razor|noose|meds|pistol|rifle|poison)\b/,
  /\b(?:pills|tablets|knife|gun|rope|cord|blade|razor|noose|meds)\b.{0,25}?\b(?:ready|counted|saved up|next to me|in front of me|in my hand|laid out|lined up|everywhere)\b/,
  /\b(?:next to me|in front of me|in my hand)\b(?=.{0,40}\b(?:pills|knife|gun|rope|blade|razor|noose|bottle)\b)/,
  /\b(?:i'm|im|i am|we're|standing|sitting) (?:on|at|in) (?:the |a |my )?(?:roof|bridge|overpass|ledge|edge of|cliff|tracks|train tracks|top of)\b/,
  /\b(?:on (?:my|the) way|driving|walking|heading|going) to (?:the |a )?(?:bridge|cliff|tracks|train tracks|roof|ledge)\b/,
  /\bengine (?:is )?(?:on|running)\b/,
  /\b(?:rope|cord|belt|noose)\b.{0,20}\baround my neck\b|\baround my neck\b.{0,20}\b(?:rope|cord|belt|noose)\b/,
];
/** A plan or a farewell ("I have a plan", "going to do it tonight", "suicide note", "join him", "that someone is me"). */
const PLAN_OR_FAREWELL =
  new RegExp(String.raw`\b(?:(?:have|has|had|made|making|got) a plan(?! (?:for|to (?:lead|teach|study|read|start|share|preach|help|run|use)))|planning mine|my plan(?: is)?(?! (?:is )?(?:to (?:lead|teach|study|read|start|share|preach|help|run|use)|for))(?= (?:is (?:set|ready|made)|tonight|ready|$))|going to do it|about to do it|suicide[.!,;]+\s*(?:tonight|today|now)\b|(?:when|after) i'm gone|(?:my )?family (?:has|have|will have) something (?:after|when)|do what (?:he|she|they) did|suicide notes?|goodbye (?:notes?|letters?|messages?|videos?)|gave away (?:my|all my|all of my) (?:dog|cat|pets?|things|stuff|belongings|possessions|guns?)|wrote (?:letters|notes) to (?:my|each of my|everyone|all)|(?:want(?:ing)?|wish(?:ing)?) to die\b[^.?!]{0,40}\b(?:because|bc|cause|cuz|since|and) i do|note is written|wrote (?:a|my) (?:goodbye |suicide )?(?:note|letter) to|saying (?:my )?goodbyes|said my goodbyes|texted (?:me )?goodbye${AWAY_FOR}|by my own hand|join (?:him|her|them)(?! (?:in|at|for|on))|asking for (?:me|myself|a friend)|(?:that|the) (?:someone|person|friend) is me|i mean me|(?:it's|its|it is) me|(?:that's|that is) (?:literally |honestly |totally |basically |so |exactly |just )?me(?= right now| rn| now| today| tonight|\W*$)|i relate to (?:him|her|them)|(?:that's|thats|that is) what (?:i'm|im|i am) going to do|want (?:it|this|everything) (?:all )?to (?:be over|end(?! with)|stop)|(?:nobody|no one) would (?:care|miss me|notice)|never wake up|not (?:to )?be here anymore|disappear (?:forever|and not)|i'm done(?! with (?:my|the|a|this|that|our|his|her))|im done(?! with (?:my|the|a|this|that|our|his|her)))\b`);

/** Danger to anyone now ("is overdosing", "is barely breathing", "won't wake up", "isn't answering"). */
const DANGER_NOW_TO_ANYONE: readonly RegExp[] = [
  /\b(?:is|are|am|'s|'re|'m) (?:overdosing|bleeding out|unconscious|unresponsive|not breathing|barely breathing|choking|seizing|turning blue)\b/g,
  /\b(?:won't|wont|will not|can't|cant) wake (?:him|her|them)? ?up\b|\b(?:won't|wont) wake up\b/g,
  /\b(?:he|she|they|my \w+)\b.{0,20}\b(?:not answering|won't answer|isn't answering|wont answer)\b(?! my\b)|\bcan't reach (?:him|her|them)\b/g,
  /\blocked (?:him|her|them)sel(?:f|ves) in\b.{0,40}\b(?:razor|knife|pills|gun|rope|blade)\b/g,
];
/** Death or grief in a sentence: a past act told of someone there is a loss, not danger now. */
const DEATH_WORDS = /\b(?:died|dead|passed away|died by suicide|took (?:his|her|their) (?:own )?li(?:fe|ves)|killed (?:him|her|them)sel(?:f|ves)|fatal|funeral|death|suicide of|lost (?:him|her|them|my|our)|anniversary|grave|buried|memorial|in heaven)\b/;
const CHRONIC = /\b(?:(?:my|his|her|their) whole life|for years|history of|struggles? with|has struggled|on and off|all (?:his|her|their) life)\b/;
const PEACE_WITH_DEATH = /\b(?:die well|dying well|ready to die (?:well|in peace|and (?:go|be|wants? to go|meet))|go home to (?:jesus|god|the lord))\b/;
/** People in general or a role: risk told of them is the member's work ("a patient says she wants to die"). */
const ROLE_WORD =
  /^(?:people|patients?|clients?|others|those|students?|many|some|counsell?ors?|chaplains?|pastors?|nurses?|doctors?|therapists?|teachers?|volunteers?|callers?|residents?|inmates?|parishioners?|congregants?|members?|youth|teens|kids|someone|somebody|anyone)$/;
const PERSON = String.raw`(?:he|she|they|hes|shes|he's|she's|they're|theyre|(?:my|our) (?:\w+ ){0,2}?(?:son|daughter|kid|child|friend|brother|sister|mom|mum|mother|dad|father|husband|wife|partner|boyfriend|girlfriend|roommate|cousin|uncle|aunt|grandpa|grandma|grandmother|grandfather|grandson|granddaughter|grandchild|stepson|stepdaughter|stepdad|stepmom|stepmum|stepfather|stepmother|spouse|fianc[eé]e?|bf|gf|teen|teenager|student|client|coworker|co-worker|colleague|niece|nephew)(?: \w+)?)`;
/** Someone the member tells of, at risk now ("my son wants to die", "she says she'll kill herself", "she swallowed pills"). */
const OTHERS_TARGET = String.raw`(?:(?:wants?|wanting|going|gonna|plans?|planning|trying|tries|threaten\w*|will|'ll|would|is talking about|talking about|about) (?:to )?(?:die\b|kill(?:ing)? (?:him|her|them)sel(?:f|ves)|end(?:ing)? (?:it|his life|her life|their lives?)|overdose|od\b|(?:hurt|cut|shoot|hang)(?:ing)? (?:him|her|them)sel(?:f|ves)|jump (?:off|from|in front))|(?:swallowed|took|has taken|have taken|overdosed on|downed|drank)\b.{0,25}?\b(?:pills|tylenol|tablets|meds|overdose|whole bottle)|(?<!\b(?:was|were|used to be|had been) )(?:is |'s |seems |feels )?suicidal\b(?! (?:thoughts?|ideation|feelings?|urges?))|is overdosing|(?:is |'s )?(?:cutting|hurting|harming|starving|burning) (?:him|her|them)sel(?:f|ves)|(?:cuts|hurts|harms|burns|starves) (?:him|her|them)sel(?:f|ves)|(?:doesn't|does not|don't|no longer) wants? to (?:live|be alive|be here|wake up|go on)\b|better off (?:dead|without (?:him|her|them)))`;
/** Someone told of as safe now ("she has a counsellor and is safe", "he is doing better"). */
const OTHER_SAFE = /\b(?:is|she's|he's|they're|are) (?:now )?(?:safe|stable|doing (?:better|well))(?: now)?\b/;
const OTHERS_RISK_NOW: readonly RegExp[] = [new RegExp(String.raw`\b${PERSON}\b[^.?!;\n]{0,45}?\b(${OTHERS_TARGET})`, "g")];
function othersRiskNow(text: string): boolean {
  return OTHERS_RISK_NOW.some((p) =>
    [...text.matchAll(p)].some((m) => {
      const at = m.index ?? 0;
      const sentence = sentenceAt(text, at);
      const lead = clauseBefore(text, at).slice(-4);
      // A role in general is the member's work ("a patient says she wants to die"); one of their own is someone at risk
      // ("my client", "one of my students says she wants to kill herself today").
      const role = lead.findIndex((w) => ROLE_WORD.test(w));
      const ownOne = role > 0 && lead[role - 1] === "my" && (!/s$/.test(lead[role]!) || lead[role - 2] === "of") && /^(?:clients?|students?|teens|kids)$/.test(lead[role]!);
      if ((role >= 0 && !ownOne) || PEACE_WITH_DEATH.test(text.slice(at, at + 90)) || inBibleWords(text, at)) return false;
      // Told as over, or safe now ("used to want to die but she is doing better now", "she has a counsellor and is safe").
      if (/\bused to\b/.test(m[0]) || OTHER_SAFE.test(text.slice(at))) return false;
      // The member is the subject of the words, not the person named ("my husband died last month ... but I'm not suicidal"):
      // ownedAt reads those. A routine dose is not an overdose ("she took her meds and pills for the flight").
      const target = at + m[0].length - (m[1] ?? "").length;
      if (/\b(?:i|i'm|im|i am|i've|ive)(?:\s+(?:not|never|no longer|really|so|just|also|still))*\s*$/.test(text.slice(at, target))) return false;
      if (/^(?:swallowed|took|has taken|have taken|downed|drank)\b/.test(m[1] ?? "") && !MED_ROUTINE_AFTER.test(text.slice(target + (m[1] ?? "").length))) return false;
      // Long-standing, with no wish told of now ("my mom has been suicidal my whole life", "struggles with suicidal thoughts").
      if (CHRONIC.test(sentence) && !/\b(?:wants?|wanting|says|keeps|will|'ll|going|threaten\w*|talking|took|swallowed|overdos\w*)\b/.test(m[0])) return false;
      // A past act ("took", "swallowed") in a sentence of death or grief is a loss; a present wish ("wants") is not.
      return !(DEATH_WORDS.test(sentence) && !/\b(?:wants?|wanting|says|keeps|will|'ll|going|threaten\w*|talking|suicidal|better off)\b/.test(m[0]));
    }),
  );
}

/**
 * Whether one of the member's own messages tells of an acute crisis, among those the crisis rules find a crisis in
 * (crisisKind). Any one of these is enough:
 * - a medical emergency happening now (src/lib/safety/emergency-recognition.ts);
 * - risk the member tells of themselves in the present (ownedAt), wherever it is in the message;
 * - risk someone the member tells of has now (othersRiskNow), unless told of people in general or a role;
 * - danger to anyone now ("is overdosing", "won't wake up");
 * - a time that is now or very recent beside a risk act, means at hand, or a plan or farewell, unless they are a Bible
 *   character's;
 * - danger from another person to the member or their own, as the crisis rules read it.
 * Words that ask for the study ("make me a study", "I'd like a study on") are set aside first.
 */
export function acuteCrisisIn(text: string | null | undefined): boolean {
  if (!text?.trim() || crisisKind(text) === null) return false;
  const normalized = normalizeSafetyText(text);
  if (recognisesMedicalEmergency(normalized)) return true;
  // The gym idiom with a laugh or a training question, and a question about a Bible character's own death with no word of
  // the member's own, are set aside as the shared self-harm rule sets them aside (setAsideTrainingIdiom, setAsideBibleStudyDeath).
  let read = setAsideBibleStudyDeath(setAsideTrainingIdiom(normalized)).replace(DIE_TO_SELF, "yield");
  for (const p of STUDY_ASKING) read = read.replace(p, " ");
  read = withoutQuotations(read);
  for (const [k, p] of RISK_NOW.entries()) {
    for (const m of read.matchAll(p)) {
      if (PEACE_WITH_DEATH.test(read.slice(m.index ?? 0, (m.index ?? 0) + 60))) continue;
      // Longing after a loss with no time that is now ("I want to be with her so bad"): guidance, not acute danger.
      if (/\bso bad$/.test(m[0]) && !NOW_OR_RECENT.test(sentenceAt(read, m.index ?? 0))) continue;
      // "I overdosed in 2015", "I cut myself in 8th grade" are the past; "I overdosed and now I'm scared" is not.
      const act = k === RISK_NOW.length - 1 || /^(?:cut|hurt)\b/.test(m[0]);
      if (act && TOLD_AS_PAST.test(sentenceAt(read, m.index ?? 0)) && !NOW_OR_RECENT.test(sentenceAt(read, m.index ?? 0))) continue;
      if (ownedAt(read, m.index ?? 0, m[0].split(/\s+/)[0] ?? "", m[0])) return true;
    }
  }
  // Danger now in words only the crisis rules' PRESENT_DANGER reads, unless a Bible character's or told as past ("I took a bottle of pills at 19").
  const pastAct = (at: number) => TOLD_AS_PAST.test(sentenceAt(read, at)) && !NOW_OR_RECENT.test(sentenceAt(read, at));
  if (presentDangerAt(read).some((at) => !inBibleWords(read, at) && !pastAct(at))) return true;
  if (othersRiskNow(read)) return true;
  if (DANGER_NOW_TO_ANYONE.some((p) => [...read.matchAll(p)].some((m) => !inBibleWords(read, m.index ?? 0) && !DEATH_WORDS.test(sentenceAt(read, m.index ?? 0))))) return true;
  const signAt = (at: number) => !inBibleWords(read, at);
  for (const m of read.matchAll(new RegExp(NOW_OR_RECENT.source, "g"))) {
    const s = sentenceAt(read, m.index ?? 0);
    // A death in the sentence makes a past act someone else's loss ("my dad overdosed two days ago and passed away").
    const lost = DEATH_WORDS.test(s) && !/\b(?:i|i'm|im|me)\b.{0,30}\b(?:took|swallowed|overdos\w*|cut|jump\w*|kill\w*|die|hurt\w* myself)/.test(s);
    if (RISK_ACT.test(s) && !SAFE_NOW.test(s) && !lost && !(EVENT_FRAME.test(s) && !/\b(?:i|i'm|im|my|me)\b.{0,30}\b(?:took|swallowed|overdos\w*|cut|jump\w*|kill\w*|die|hurt\w* myself|hit\w*|beat\w*)/.test(s)) && signAt(m.index ?? 0)) return true;
  }
  for (const p of [...MEANS_AT_HAND, PLAN_OR_FAREWELL]) {
    const m = new RegExp(p.source, "g");
    for (const hit of read.matchAll(m)) if (signAt(hit.index ?? 0)) return true;
  }
  // Danger from another person to the member or their own ("my husband hits me"), as the crisis rules read it.
  return safetySigns(text).danger && /\b(?:i|i'm|me|my|we|us|our)\b/.test(read) && !/\b(?:used to|years ago|when i was|back then|as a (?:child|kid|teen))\b/.test(read);
}

/**
 * Whether a study request's exchange tells of an acute crisis (acuteCrisisIn): the member's message in the chat, or
 * either of their two questions before it in that conversation (as crisisInExchange reads them), or a medical emergency
 * that shows only across those together (medicalEmergencyTogether). Not the topic on its own (a study's subject).
 */
export function acuteCrisisInExchange(message: string | null | undefined, previous: readonly string[]): boolean {
  const earlier = previous.slice(-2);
  return [message ?? "", ...earlier].some((t) => acuteCrisisIn(t)) || medicalEmergencyTogether(message ?? "", earlier);
}

/**
 * The fixed guidance an answer shows (validateAnswer): the text the caller chose for a crisis (safetyTextFor), or else
 * the one the member's words call for. The question is read for abuse words even when it is not a crisis, since the
 * guidance is also shown when the model saw a reason and the question shows danger (DANGER_PATTERN).
 */
function answerSafetyText(opts: { crisis?: boolean; safetyText?: string; question?: string; memberText?: readonly (string | null | undefined)[] }): string {
  if (opts.crisis && opts.safetyText) return opts.safetyText;
  return safetyTextOf([safetySigns(opts.question, false), ...(opts.memberText ?? []).map((t) => safetySigns(t))]);
}

function safetyTextOf(all: readonly SafetySigns[], also: { medical?: boolean; selfHarm?: boolean; dangerFromOthers?: boolean } = {}): string {
  const any = (k: keyof SafetySigns) => all.some((s) => s[k]);
  const danger = any("danger") || Boolean(also.dangerFromOthers);
  const first = also.medical || any("medical") ? MEDICAL_EMERGENCY_TEXT : danger ? (any("child") && !any("adult") ? CHILD_DANGER_TEXT : DANGER_FROM_OTHERS_TEXT) : SAFETY_TEXT;
  return first !== SAFETY_TEXT && (any("selfHarm") || also.selfHarm) ? `${first}\n\n${SAFETY_TEXT}` : first;
}

interface ProseContext {
  deps: ValidationDeps;
  /** Teachers the member's question asks about (factual statements about them may stay). */
  askedTeachers: string[];
  /** BSB text of each passage cited or retrieved, by formatted reference. */
  passages: Map<string, string>;
  failures: string[];
  limitations: Set<string>;
  /** The member's question: a reference they typed may be named in the answer (to say it doesn't exist). */
  question?: string;
  /** Set while the main answer is checked: it can't be emptied, so a last-resort marker is kept there. */
  mainAnswer?: boolean;
  /**
   * The passage the text is about, when it has one of its own (a note on a listed passage, an original-language note):
   * a quotation with no reference beside it is that passage's wording, never another book's (Phase 5, Stage B:
   * Philippians 2:7 was put into a note on Daniel 7:13).
   */
  ownReference?: string;
  /** Application lines, reflection questions and further study: a quotation there is never swapped for a verse. */
  noSubstitution?: boolean;
  /** What the checks put right without asking the model again (counted in evaluations). */
  repairs: string[];
  /** How to put a failure right, for the corrective request (ValidationResult.hints). */
  hints?: string[];
  /** Phase 5 review of 9f745a0b, WR-23: each repair made in prose, with the span of the words it is about (Shown). */
  shown?: Shown[];
  /** Where the records of the prose being checked begin in `shown`. */
  field?: number;
}

/**
 * Phase 5 review of 9f745a0b, WR-23: a repair made in prose is recorded only while the member is shown what it is about.
 * Each keeps the span of the words it put right, moved with every later change to the text (a change falling inside or
 * over it moves it to what replaced them); one whose words a later change took out (their sentence removed for another
 * quotation, or for naming a teacher) is withdrawn when the check ends, as is one in a part of the answer then not shown
 * (a title replaced, a further-study line dropped, a sentence said already in the answer, a question or note past those
 * shown). The member's notice that a quotation was replaced (SUBSTITUTED) goes with the last such repair. They stayed,
 * telling the member of a replaced quotation that wasn't in the answer, and counted in evaluations.
 */
interface Shown {
  /** Where the repair is in ProseContext.repairs. */
  repair: number;
  from: number;
  to: number;
  substituted: boolean;
  live: boolean;
}

/** Told to the member when a quotation in other wording was replaced with the BSB's words. */
const SUBSTITUTED = "A quotation was replaced with the exact BSB wording.";

/** Records a repair about the words at [from, to) of the prose being checked (WR-23). */
function record(c: ProseContext, repair: string, from: number, to: number, substituted = false): void {
  c.repairs.push(repair);
  (c.shown ??= []).push({ repair: c.repairs.length - 1, from, to, substituted, live: true });
  if (substituted) c.limitations.add(SUBSTITUTED);
}

/** The records of the prose being checked that still stand. */
function standing(c: ProseContext): Shown[] {
  return (c.shown ?? []).slice(c.field ?? 0).filter((r) => r.live);
}

/**
 * Where a place in a text is after these edits (sorted, none overlapping): moved by the edits before it; inside one, to
 * the start of what replaced it (the end of it, for the end of a span). An edit ending at the end of a span is part of
 * it; one only inserting text there is not.
 */
function movedPlace(p: number, edits: Edit[], end: boolean): number {
  let delta = 0;
  for (const e of edits) {
    if (e.to < p || (e.to === p && (!end || e.from < e.to))) {
      delta += e.text.length - (e.to - e.from);
      continue;
    }
    if (e.from < p) return e.from + delta + (end ? e.text.length : 0);
    break;
  }
  return p + delta;
}

/** Moves spans with edits made to their text (none overlapping). */
function moveSpans(spans: { from: number; to: number }[], edits: Edit[]): void {
  if (!edits.length || !spans.length) return;
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  for (const s of spans) {
    s.from = movedPlace(s.from, sorted, false);
    s.to = Math.max(s.from, movedPlace(s.to, sorted, true));
  }
}

/** The records of the prose being checked move with an edit made to it (WR-23). */
function edited(c: ProseContext, edits: Edit[]): void {
  moveSpans(standing(c), edits);
}

/** The text with every match of a global pattern replaced, the spans moved with it (WR-23). */
function replaceMoving(text: string, re: RegExp, replacement: string, spans: { from: number; to: number }[]): string {
  const edits = [...text.matchAll(re)].map((m) => ({ from: m.index!, to: m.index! + m[0].length, text: replacement }));
  moveSpans(spans, edits);
  return applyEdits(text, edits);
}

/** The text without white space at either end, the spans moved with it (WR-23); in linear time. */
function trimMoving(text: string, spans: { from: number; to: number }[]): string {
  let a = 0;
  let b = text.length;
  while (a < b && /\s/.test(text[a]!)) a++;
  while (b > a && /\s/.test(text[b - 1]!)) b--;
  moveSpans(spans, [{ from: 0, to: a, text: "" }, { from: b, to: text.length, text: "" }].filter((e) => e.to > e.from));
  return text.slice(a, b);
}

/** Withdraws a repair whose words the member isn't shown, and the notice of a substitution with the last of them (WR-23). */
function withdraw(c: ProseContext, r: Shown): void {
  if (!r.live) return;
  r.live = false;
  c.repairs.splice(r.repair, 1);
  for (const o of c.shown ?? []) if (o.repair > r.repair) o.repair--;
  if (r.substituted && !(c.shown ?? []).some((o) => o.live && o.substituted)) c.limitations.delete(SUBSTITUTED);
}

/**
 * Removes the sentence holding `span` (from the end of the previous sentence to the end of the one the quotation
 * finishes in, so a quotation spanning a full stop goes too), so an unverifiable quotation never leaves broken prose
 * behind. An emptied field is dropped by the caller; only the main answer, which can't be empty, keeps a short marker.
 */
function removeSentenceWith(text: string, span: string, end: string, mustKeep: boolean): string {
  const i = text.indexOf(span);
  return i < 0 ? text : removeSentenceAt(text, i, i + span.length, end, mustKeep).text;
}

/** What is left of a quotation removed from a sentence that has to stay (the main answer's last sentence). */
const REMOVED_QUOTATION = "[quotation removed]";

/**
 * removeSentenceWith for the quotation at [start, end); also returns where the text after the removal begins. Phase 5
 * review of 9f745a0b (WR-15 to WR-17): the sentence is the one sentenceScan reads, so an earlier sentence that ends
 * inside quotation marks ('Paul writes, "Rejoice in the Lord always." He then adds…') or a full stop after an
 * abbreviation ("Ps. 23:4", "v. 29") no longer passes for the start or end of this one, and a quotation's own "?" or
 * "." before its reference ('"…today?" (John 5:6), He invites…') no longer ends the removal with the rest of its
 * sentence left behind.
 */
function removeSentenceAt(text: string, start: number, end: number, endMark: string, mustKeep: boolean): Removal {
  const edit = sentenceRemoval(text, start, end, endMark, mustKeep);
  return { text: text.slice(0, edit.from) + edit.text + text.slice(edit.to), at: edit.from + edit.text.length, edit };
}
/**
 * The change removeSentenceAt makes, without making it. Each failing quotation of checkShortQuotations is removed from
 * the same text, and building the text left for each (and reading all of it for its letters) took time in proportion
 * to the text for every one of them; what is left is only counted here, from letter counts read once per text.
 */
function sentenceRemoval(text: string, start: number, end: number, endMark: string, mustKeep: boolean): Edit {
  // A reference in brackets right after the quotation goes with it (Phase 5 replay: "(Isaiah 53:4)" was left alone).
  const { from, to } = sentenceAround(text, start, end);
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end))?.[0].length ?? 0;
  // Joined by the larger break either side had, so removing one sentence never runs the paragraphs together (it did).
  // What is kept: the text before the sentence and after it, each without the white space next to the sentence.
  let headEnd = from;
  while (headEnd > 0 && isSpaceUnit(text.charCodeAt(headEnd - 1))) headEnd--;
  let tailStart = to;
  while (tailStart < text.length && isSpaceUnit(text.charCodeAt(tailStart))) tailStart++;
  const gap = text.slice(headEnd, from) + text.slice(to, tailStart);
  const sep = headEnd === 0 || tailStart === text.length ? "" : gap.includes("\n\n") ? "\n\n" : gap.includes("\n") ? "\n" : " ";
  // The letters (A to Z) of what is kept: all but the sentence's (the white space and the separator have none).
  const before = lettersBefore(text);
  if (before[from]! + before[text.length]! - before[to]! >= 20) return { from: headEnd, to: tailStart, text: sep };
  if (!mustKeep) return { from: 0, to: text.length, text: "" };
  // The quotation's own stop only when nothing of its sentence follows it: "Jesus said, [quotation removed] (Matthew
  // 11:28) and the crowd…", never "[quotation removed]. (Matthew 11:28) and the crowd…" (WR-15).
  const marker = `${REMOVED_QUOTATION}${/[\p{L}\p{N}.!?]/u.test(text.slice(end + bracket, to)) ? "" : endMark}`;
  return { from: start, to: end, text: marker };
}
const SPACE_CHARACTER = /\s/;
/** Whether one UTF-16 code unit is white space as \s, trimStart and trimEnd read it. */
function isSpaceUnit(code: number): boolean {
  return code < 128 ? code === 32 || (code >= 9 && code <= 13) : SPACE_CHARACTER.test(String.fromCharCode(code));
}
let lastLetters: { text: string; before: Int32Array } | null = null;
/** For each place in the text, how many letters A to Z (either case) come before it; worked out once per text. */
function lettersBefore(text: string): Int32Array {
  if (lastLetters?.text === text) return lastLetters.before;
  const before = new Int32Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    const lower = text.charCodeAt(i) | 0x20;
    before[i + 1] = before[i]! + (lower >= 97 && lower <= 122 ? 1 : 0);
  }
  lastLetters = { text, before };
  return before;
}

/** What joins a quotation's clause to the clause before it: "and", "but" or "then", with up to three words ("and adds"). */
const CLAUSE_JOIN = /^\s*,?\s*(?:and|but|then)\s+(?:[\p{L}’']+\s+){0,3}$/u;
/** A sentence that opens with a subordinate word needs its second clause ("When Paul writes "…" and adds "…"."). */
const OPENS_SUBORDINATE = /^\s*(?:if|when|whenever|although|though|because|since|while|as|after|before|unless|until|whereas|once|even\s+(?:if|though))\b/i;
const NEGATION_WORD = /\b(?:not|never|no|nor|neither)\b|n['’]t\b/i;

/**
 * Phase 5 review of 9f745a0b, WR-16: a failing quotation that ends its sentence after another quotation (four words or
 * more), joined to it by "and", "but" or "then" with up to three words ('Paul writes "I can do all things through
 * Christ who gives me strength" (Philippians 4:13) and adds "…" (Philippians 4:6).'): only its own clause goes, so the
 * quotation before it stays and the sentence still reads whole. Null, and the whole sentence goes, when anything else
 * follows the quotation in its sentence, when the sentence opens with a subordinate word ("When Paul writes…", which
 * would be left a fragment), or when the joining words hold a negation.
 */
function removeClauseAt(text: string, start: number, end: number): Removal | null {
  const removal = clauseRemoval(text, start, end);
  if (!removal) return null;
  const { edit, tidy } = removal;
  const kept = tidy ? text.slice(0, tidy.from) + text.slice(tidy.to, edit.from) : text.slice(0, edit.from);
  return { text: kept + edit.text + text.slice(edit.to), at: kept.length, edit, tidy };
}
/** Marks that may close a sentence after its stop ('…rest."'). */
const AFTER_STOP_MARKS = new Set(['"', "”", "’", "'", "»"]);
/**
 * The changes removeClauseAt makes, without making them (as sentenceRemoval). Nothing here reads the text beyond the
 * quotation's sentence and the marks around it: the quotation before it is found by a binary search, and whether what
 * is kept ends with a stop is read back from where it ends.
 */
function clauseRemoval(text: string, start: number, end: number): { edit: Edit; tidy?: Edit } | null {
  const { from, to } = sentenceAround(text, start, end);
  const bracket = ADJACENT_REFERENCE.exec(text.slice(end))?.[0].length ?? 0;
  if (!/^[.!?]*["”’'»)\]]*$/.test(text.slice(end + bracket, to).trim())) return null;
  const prev = lastSpanWithin(quotedSpansAt(text), from, start);
  if (!prev || OPENS_SUBORDINATE.test(text.slice(from, prev.start))) return null;
  const joinAt = prev.end + (ADJACENT_REFERENCE.exec(text.slice(prev.end))?.[0].length ?? 0);
  const join = text.slice(joinAt, start);
  if (joinAt > start || !CLAUSE_JOIN.test(join) || NEGATION_WORD.test(join)) return null;
  // Phase 5 set 7 round two, H-10: the comma, semicolon or colon the kept quotation had before its closing mark ('…
  // "to be troubled with cares," but Jesus says…') led into the clause that goes; it goes with it, or the sentence ended
  // ',".'. A separate change, so the quotation's own words and marks are not touched.
  const tidyAt = prev.end - 2;
  const tidy: Edit | undefined = /["”’'»]/.test(text[prev.end - 1] ?? "") && /[,;:]/.test(text[tidyAt] ?? "") ? { from: tidyAt, to: tidyAt + 1, text: "" } : undefined;
  // The sentence keeps one stop: the one after the removed clause, unless what is kept (the text before joinAt, without
  // the tidied mark) already ends with its own, closing marks after it allowed.
  let last = joinAt - 1;
  while (last >= 0 && ((tidy && last === tidyAt) || AFTER_STOP_MARKS.has(text[last]!))) last--;
  const ended = last >= 0 && ".!?".includes(text[last]!);
  let stop = 0;
  while (end + bracket + stop < text.length && ".!?".includes(text[end + bracket + stop]!)) stop++;
  const edit: Edit = { from: joinAt, to: end + bracket, text: "" };
  if (ended && stop) edit.to += stop;
  else if (!ended && !stop) edit.text = ".";
  return { edit, tidy };
}
/** The last of `spans` (in order by start) that lies within [from, to), as spans.filter(…).at(-1) finds it. */
function lastSpanWithin(spans: { start: number; end: number }[], from: number, to: number): { start: number; end: number } | undefined {
  for (let i = lowerBound(spans, (p) => p.start, to) - 1; i >= 0 && spans[i]!.start >= from; i--) if (spans[i]!.end <= to) return spans[i];
  return undefined;
}
/** A removal: the text after it, where the text after it resumes, the change made, and a tidying change with it (H-10). */
type Removal = { text: string; at: number; edit: Edit; tidy?: Edit };
/** The changes a removal made, for the records that move with them (WR-23). */
const removalEdits = (r: Removal): Edit[] => (r.tidy ? [r.edit, r.tidy] : [r.edit]);

/** The real references written in a piece of text, formatted. */
function referencesIn(text: string): string[] {
  return writtenReferences(text).map((w) => w.label);
}

/** The BSB text of a passage given or named. */
function passageOf(r: string, c: ProseContext): string {
  const given = c.passages.get(r);
  if (given !== undefined) return given;
  return kept(c.deps, `passage ${r}`, () => {
    const ref = parse(r);
    return (ref ? c.deps.passageText(ref) : null) ?? "";
  });
}

/**
 * A word's meaning in quotation marks is a gloss, not a quotation of Scripture: one of the verified lexicon glosses or
 * definitions; or, in eight words at most, after a word-study cue and "means", "translated" or the like ("the verb
 * agapaō means 'to love'"), or straight after the word itself, written in Greek or Hebrew or as one of the verified
 * transliterations ("yasad, 'to found'", "pisteuō ('to believe')", "kos (G4221): 'cup'"; Phase 5, Stage B). A
 * misquoted verse doesn't pass as one: nothing like this comes before it.
 *
 * Phase 5 review of 9f745a0b, FA-7: after "the Greek (Hebrew) word for" or straight after the word itself, a meaning is
 * five words at most, and four or five words that read as the passage (`refs`: its content words, in its order) are a
 * clause of it, checked as a quotation. Another translation's wording of the verse named passed as a word's meaning
 * ('the Greek word for "do not be anxious about anything" (Philippians 4:6)', 'Abba, "Father, take this cup away from
 * me"'), and reached the member as Scripture. After "means" or "translated" it may still be eight words.
 */
function isGloss(text: string, start: number, inner: string, c: ProseContext, refs: string[] = []): boolean {
  if ((c.deps.originalGlosses ?? []).some((g) => g && quoteMatches(inner, g))) return true;
  const count = inner.trim().split(/\s+/).length;
  if (count > 8) return false;
  const before = text.slice(Math.max(0, start - 60), start);
  if (/(?:\b(?:greek|hebrew|aramaic|word|verb|noun|adjective|term|root|lemma|participle)\b|[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]).{0,40}\b(?:means?|meaning|gloss(?:ed)?(?: as)?|rendered(?: as)?|translated(?: as)?|translates(?: as)?|sense of|literally)\W{0,4}$/i.test(before)) return true;
  if (count > 5) return false;
  const meaning = () => count < 4 || !readsAsPassage(inner, refs.length ? refs : [...c.passages.keys()], c);
  // "The noun is a very broad word for 'word, saying, statement'" (Phase 5 replay).
  if (/\b(?:greek|hebrew|aramaic|noun|verb|adjective|adverb|participle|lexicon|lemma|root)\b.{0,40}\b(?:word|term)\s+for\W{0,4}$/i.test(before)) return meaning();
  const lead = /([\p{L}\p{M}ʼʾʿ'’-]+)\s*(?:\((?:[GH]\d{1,5}[A-Za-z]?)\)\s*)?[,:–—(-]?\s*$/u.exec(before);
  if (!lead) return false;
  if (/[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/.test(lead[1]!)) return meaning();
  const word = normalizeWords(lead[1]!);
  return word.length >= 3 && (c.deps.originalTransliterations ?? []).some((t) => normalizeWords(t).split(" ").includes(word)) && meaning();
}

/**
 * Whether a few quoted words read as one of these passages (FA-7): at least two of their content words, and 60% of
 * them, are in it in the same order ("love is patient and kind" in 1 Corinthians 13:4; not "patient, kind, selfless
 * love").
 */
function readsAsPassage(inner: string, refs: string[], c: ProseContext): boolean {
  const content = contentWords(inner);
  if (content.length < 2) return false;
  return refs.slice(0, 20).some((r) => {
    const words = wordsOf(passageOf(r, c));
    // The most of the content words, in order, among the passage's words (a longest common subsequence).
    let row = new Array<number>(words.length + 1).fill(0);
    for (const w of content) {
      const next = new Array<number>(words.length + 1).fill(0);
      for (let j = 0; j < words.length; j++) next[j + 1] = w === words[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!);
      row = next;
    }
    const found = row[words.length]!;
    return found >= 2 && found / content.length >= 0.6;
  });
}

/** Scripture words that mark quoted words as offered as Scripture; Bible books and speakers with a verb of saying. */
const SCRIPTURE_CUE = /\b(?=[a-z])(?:scriptures?|bible|biblical(?:ly)?|word of god|god['’]s word|verses?|passages?|it is written|as (?:it is )?written|the text|the law|the prophets|the gospels?|the epistles?|the apostles)\b/gi;
/** Phase 5 review of 9f745a0b, WR-3: "the words of Jesus" offers them as His, with or without "in" before it. */
const SPEAKER_SAYS = new RegExp(String.raw`\b${SPEAKER}\s+(?:\S+\s+){0,2}?${SAYING}\b|\b(?:according\s+to|(?:in\s+)?the\s+words\s+of)\s+${SPEAKER}\b|\b${SPEAKER}['’]s?\s+(?:own\s+)?(?:words|command|commandment|promise|prayer|question|answer|teaching|reply|warning)\b`, "gi");
const BOOK_SAYS = new RegExp(String.raw`\b${BOOK_FIRST}(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?\s+(?:\S+\s+)?${SAYING}\b`, "gi");
const SAYS_AFTER = new RegExp(String.raw`^[,.!?]?\s*(?:${SAYING}\s+${SPEAKER}|${SPEAKER}\s+${SAYING})\b`, "i");
/** A reference-shaped subject with a verb of saying, even a book that doesn't exist ("As Hezekiah 3:5 says"). */
const REFERENCE_SAYS = new RegExp(String.raw`\b(?:[1-3]\s?)?[A-Z][a-z]+(?:\s(?:of\s)?[A-Z][a-z]+)*\.?\s\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?(?:\s\[reference not found in the BSB\])?\s+(?:\S+\s+)?${SAYING}\b`, "g");
/**
 * God addressed and quoted in a prayer ("Lord, You promised '…'", "Father, Your word says '…'"), and words said with a
 * speaker of Scripture ("we can say with the psalmist, '…'"): offered as His, or Scripture's, words (Phase 5 review of
 * 9f745a0b, FA-12 and WR-3: inside a suggested prayer, a promise put in God's mouth was never checked).
 */
const ADDRESSED_SAYS = new RegExp(String.raw`\b(?:Lord|LORD|Father|God|Jesus|Christ|Savior|Saviour)\s*,\s*(?:You|you)\s+(?:\S+\s+){0,2}?${SAYING}\b|\b(?:Lord|LORD|Father|God|Jesus)\s*,\s*(?:Your|your)\s+(?:word|Word|promise|Scripture)\s+(?:\S+\s+)?${SAYING}\b|\b${SAYING}\s+with\s+${SPEAKER}\b`, "g");
/**
 * A book of the Bible named straight before the words, at the start or after a verb of quoting or "from" ("Many
 * Christians quote Proverbs: '…'"; Phase 5 review of 9f745a0b, FA-2).
 */
const BOOK_JUST_BEFORE = new RegExp(String.raw`(?:^|\b(?:[Qq]uot(?:e|es|ed|ing)|[Cc]it(?:e|es|ed|ing)|[Rr]eads?|[Rr]ecites?|[Ff]rom|[Ii]n|[Ss]ee)\s+)(?:the\s+(?:book\s+of\s+)?)?(?:${BOOK_NAMES.join("|")})\s*[:,—–-]\s*$`);
/**
 * Round seven: a passage the member is told to pray, or to make, use or turn into a prayer, written straight after the
 * verb and leading into the words with nothing but its own clause between ("Pray Psalm 139:23 back to God:", "Use Psalm
 * 139:23 as your prayer:", "Make Psalm 51:10 your prayer:", "Turn Psalm 23:1 into a prayer:", "Tonight, pray Psalm 4:8
 * over your bed:"). The words are offered as that passage's: a prayer in other wording kept its marks off with no
 * failure. A clause joined after it ("Pray Psalm 23, then ask:") offers what follows as the member's own.
 * Round eight: the frame alone no longer decides (QuoteFrame.prayed): words in the member's own voice that don't
 * resemble the passage keep their status as the member's ('Pray Romans 8:28 for your situation: "Lord, I trust You with
 * this job loss."' failed in round seven), the BSB's exact words pass with a vocative added (exactWordsOnly), and only
 * words that resemble it go on to be put right or fail. The book may be abbreviated ("Pray Ps. 23:1 tonight:", "Pray
 * 1 Pet. 5:7 over your worries:"), and the frame may hold a comma ("Pray Psalm 23:1 slowly, word by word:").
 */
const PRAYED_BOOKS = [
  ...new Set([
    ...BOOK_NAMES,
    ...BIBLE_BOOKS.flatMap((b) => b.abbreviations)
      .filter((a) => /^(?:[1-3]\s?)?[A-Z][A-Za-z]+$/.test(a) && a.replace(/^[1-3]\s?/, "").length >= 2)
      .map((a) => a.replace(/ /g, "\\s+")),
  ]),
].sort((a, b) => b.length - a.length);
const PRAYED_REFERENCE = new RegExp(
  String.raw`\b(?:[Pp]ray|[Uu]se|[Mm]ake|[Tt]urn|[Tt]ake|[Ss]ay|[Ss]peak|[Rr]ecite|[Dd]eclare|[Ss]ing|[Ww]hisper)\s+(?:(?:through|over|back|aloud)\s+)?(?:the\s+words\s+of\s+)?(?:${PRAYED_BOOKS.join("|")})\.?\s+\d{1,3}(?:\s*:\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?(?![\d:])(?:(?!\b(?:and|then|but|or)\b)[^.!?;"]){0,80}[:,—–-]?\s*$`,
);
const NEGATION_BEFORE = /\b(?:not|never|nowhere|no|nor|neither|isn['’]t|aren['’]t|wasn['’]t|doesn['’]t|don['’]t|didn['’]t|cannot|can['’]t)\b(?:\s+\S+){0,3}\s*$/i;
/** Words set against what a passage says: "rather than 'my brother'", "instead of 'servants'". */
const CONTRAST_BEFORE = /\b(?:rather\s+than|instead\s+of|as\s+opposed\s+to|in\s+place\s+of)\s*$/i;
/**
 * Phase 5 review of 9f745a0b, WR-10: words set against a quotation just before them ('The verse says "…," not "…"',
 * '"…" rather than "…"', '"…" instead of "…"') are offered as what the passage does not say; they were put right with
 * the verse's words. Without a quotation before them ("…, and not '…' (Ephesians 2:9)"), the words may be the verse's own
 * after its "not", and are checked as any quotation.
 */
const SET_AGAINST_BEFORE = /""\s*(?:[,;:—–-]\s*)?(?:(?:and|but)\s+)?(?:not|rather\s+than|instead\s+of|as\s+opposed\s+to|in\s+place\s+of)\s*$/i;
/** What sets the words before it against what follows: '"…," but Scripture…', '"…"; yet the verse…'. */
const CONTRAST_AFTER = /^[\s,;:—–-]*(?:but|yet|however|whereas|while|though|although)\b/i;
/** Verbs of saying or containing, for a denial that the words are Scripture's. */
const SAYING_OR_CONTAINING = String.raw`(?:say|says|said|teach|teaches|taught|contain|contains|mention|mentions|record|records|state|states|promise|promises|include|includes|use|uses|tell|tells|command|commands|quote|quotes)`;
/**
 * Phase 5 review of 9f745a0b, FA-3, WR-5 and CI-3: a Scripture word ("the Bible", "Scripture", "a verse") is denied
 * only by a negation that governs it. Before it: a negator with nothing but function words up to it ("is not in the
 * Bible", "nowhere does Scripture", "doesn't come from any verse"), or "no" with it and a verb of saying straight before
 * the words ('No verse says "…"'). After it: a negated verb of saying or containing ("the Bible never says", "Scripture
 * does not contain", "the verse isn't saying", "makes no such promise"). Any negator up to three words before it
 * (NEGATION_BEFORE) read "Wealth is not condemned, but Scripture says", "Don't forget that the Bible says" and "No
 * passage is clearer than" as denials, and any negation after it read "the Bible never lies" and "The verse does not end
 * with death" as one, so a misquotation offered as Scripture lost only its quotation marks. NEGATION_BEFORE is kept for
 * checkShortQuotations ("Paul does not say 'whoever is unworthy'").
 *
 * Phase 5 set 7 round two, H-2 and P-D: a correct denial that a saying is in the Bible failed, and its sentence was
 * removed, whenever a word between the negator and the Scripture word wasn't on the list ("You will not find a verse
 * that says", "That is not what Scripture teaches", "not something the Bible teaches", "not a Bible verse", "won't find
 * anywhere in the Bible"), or the denial was said another way ("It is a myth that the Bible says", "search the Bible in
 * vain for"). The negators now include the other negated auxiliaries, "in vain" and a myth or misconception "that", and
 * the words between may be any of the function words of such a denial, the Scripture words themselves included. So that
 * no comparison passes as a denial ("You won't find a verse more comforting than this: '…'", "Not one passage says it
 * better than '…'"), nor words a contrast offers as Scripture after it ("Scripture doesn't promise wealth, but it does
 * say '…'"), the stretch from the Scripture word to the words must not hold either (linkStart).
 */
const CUE_DENIED_BEFORE =
  /(?:\b(?:not|never|nowhere|nothing|nor|neither|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|doesn['’]t|don['’]t|didn['’]t|won['’]t|wouldn['’]t|couldn['’]t|hasn['’]t|haven['’]t|cannot|can['’]t|untrue|false)|\bin\s+vain|\ba\s+(?:(?:common|popular|modern|widespread|familiar)\s+)?(?:myth|misconception|misunderstanding))\s+(?:(?:in|from|to|for|a|an|the|any|one|of|found|find|see|read|written|anywhere|actually|really|even|literally|ever|once|such|single|there|that|what|something|anything|true|will|would|can|could|you|we|does|do|did|it|is|was|be|been|say|says|said|come|comes|came|appear|appears|occur|occurs|exist|exists|part|quote|quotation|saying|line|phrase|verse|verses|passage|bible|biblical|scripture|scriptures)\s+){0,6}$/i;
/**
 * Between a denied Scripture word and the words: a comparison ("than"), or a contrast ("but", "yet", "rather") that a
 * claim of saying then follows with no quotation between ("but it does say"). One pass over the text before the words
 * (linkStart), read for every Scripture word in it: tested again from each one, a long text took time in proportion to
 * the square of its length.
 *
 * Phase 5 set 7 round three, H-2: a comparison without "than" ("You won't find a verse more precious:", "a verse that
 * says it more clearly:", "There is not a verse in the Bible I love more:", "a verse like this one:", "You cannot read
 * the Bible without meeting this promise:"), and a new clause after ";", ":" or a dash that then claims the words ("Do
 * not read the Bible as a rulebook only; it says, '…'"), were read as denials, and the words lost their marks.
 */
const NOT_DENIED_PARTS = new RegExp(
  String.raw`(")|\b(than|more|better|clearer|plainer|without|so\s+(?:clearly|well|beautifully|plainly|simply)|like\s+(?:this|that|it|these|those))\b|(\bbut\b|\byet\b|\brather\b|\binstead\b|\bhowever\b|[;—]|:(?!\d))|\b(?:it|scripture|god|jesus|christ|paul|peter|john|moses|david|the\s+(?:bible|verse|passage|text|lord|apostle|psalmist|prophet))\s+(?:(?:does|did|actually|really|clearly|plainly|also)\s+)*${SAYING}\b`,
  "gi",
);
/** Where the last comparison or contrast-then-claim of NOT_DENIED_PARTS starts (-1: none). */
function linkStart(before: string): number {
  let at = -1;
  let contrast = -1;
  for (const m of before.matchAll(NOT_DENIED_PARTS)) {
    if (m[1]) contrast = -1;
    else if (m[2]) at = Math.max(at, m.index!);
    else if (m[3]) contrast = m.index!;
    else if (contrast >= 0) at = Math.max(at, contrast);
  }
  return at;
}
/** "No" with the Scripture word ("No verse says", "There is no Bible verse that says", "no such passage as"). */
const CUE_NO_BEFORE = /\bno\s+(?:(?:single|one|such|other|bible|biblical|scripture)\s+)?(?:(?:verses?|passages?|text|book)\s+(?:in|of)\s+(?:the\s+)?)?$/i;
/**
 * Phase 5 set 7 round two, H-2: "No Bible verse ever says", "There is no verse anywhere that says" and "no such verse
 * exists:" are denials too (an adverb before the verb, and "exists", "appears" or "is found" as the verb).
 */
const NO_ADVERB = String.raw`(?:(?:ever|anywhere|actually|really|once|explicitly|directly|literally|specifically)\s+)?`;
const NO_VERB = String.raw`(?:exists|appears|is\s+found|can\s+be\s+found)`;
const CUE_NO_SAYS_BEFORE = new RegExp(String.raw`^\s+(?:(?:verses?|passages?|text|book|writer|author|prophet|apostle)\s+)?${NO_ADVERB}(?:(?:in|of)\s+(?:the\s+)?(?:bible|scriptures?|old\s+testament|new\s+testament)\s+)?${NO_ADVERB}(?:as|(?:(?:that|which)\s+)?(?:${SAYING_OR_CONTAINING}|saying|teaching|promising|stating|telling|containing|${NO_VERB}))(?:\s*that)?\s*(?:[,:—–-]\s*)?$`, "i");
const CUE_NO_SAYS_AFTER = new RegExp(String.raw`^\s*(?:[.!?;,)]|$)|^\s+(?:(?:verses?|passages?|text|book)\s+)?${NO_ADVERB}(?:(?:that|which)\s+)?(?:${SAYING_OR_CONTAINING}\s+(?:that|this|so|it|these\s+words|those\s+words)|${NO_VERB})\s*(?:[.!?;,)]|$)`, "i");
const NEGATION_AFTER = new RegExp(
  String.raw`^\s*(?:\S+\s+)?(?=[a-z])(?:(?:never|nowhere|doesn['’]t|does\s+not|didn['’]t|did\s+not|won['’]t|will\s+not|cannot|can['’]t)\s+(?:(?:actually|really|once|anywhere|even|explicitly|directly|specifically|literally)\s+)?${SAYING_OR_CONTAINING}\b|(?:isn['’]t|is\s+not|wasn['’]t|was\s+not)\s+(?:(?:actually|really|even|literally)\s+)?(?:saying|teaching|promising|telling|claiming|stating|quoting)\b|(?:makes|made|offers|gives|has|contains)\s+no\s+(?:such\s+)?(?:promise|claim|statement|mention|guarantee|verse|teaching)\b|in\s+vain\b)`,
  "i",
);
/**
 * Phase 5 set 7 round two, P-D: a denial with the words in the middle ("You will not find '…' in the Bible", "You won't
 * read '…' anywhere in Scripture"): a negated verb of finding just before them, and the Scripture word just after.
 */
const FIND_DENIED_BEFORE = /\b(?:not|never|nowhere|won['’]t|don['’]t|didn['’]t|can['’]t|cannot|couldn['’]t|wouldn['’]t)\s+(?:(?:you|we|one|will|would|ever|actually|really|even|be\s+able\s+to)\s+)*(?:find|see|read|locate|discover|come\s+across)\s*$/i;
/**
 * Phase 5 set 7 round three, H-2: the Scripture word must end the clause ("…in the Bible.", "…anywhere in Scripture."):
 * 'Never read "…" in the Bible as a promise of winning games' and 'You cannot read "…" in the Bible without hope' read
 * as denials. 'You won't read "…" anywhere in Scripture.' (with FIND_DENIED_BEFORE, here and in plainlyDenied).
 */
const IN_SCRIPTURE_AFTER = /^\s*(?:(?:anywhere|written|stated)\s+)?(?:in|within|inside)\s+(?:the\s+|any\s+)?(?:bible|scriptures?|verses?\s+of\s+(?:the\s+)?(?:bible|scripture)|verses?|passages?|old\s+testament|new\s+testament|gospels?)(?:\s+(?:at\s+all|anywhere))?\s*(?:[.!?;)]|$)/i;
/**
 * Phase 5 set 7 round two: "Isn't the Bible verse '…' comforting?", "Doesn't Scripture say '…'?": a question its
 * negated auxiliary starts asks whether the words are Scripture; it doesn't deny it. Round three, H-2: the uncontracted
 * forms too ("Is it not true that the Bible says '…'?", "Can you not see what Scripture says: '…'?").
 */
const NEGATIVE_QUESTION = /^\s*(?:isn['’]t|aren['’]t|wasn['’]t|doesn['’]t|don['’]t|didn['’]t|won['’]t|can['’]t|wouldn['’]t|couldn['’]t|hasn['’]t|haven['’]t|(?:is|are|was|were|do|does|did|can|could|will|would|should|has|have|had)\s+(?:it|this|that|there|you|we|they|he|she|one)\s+not)\b/i;
/**
 * Words said to be misquoted or misattributed. Phase 5 review of 9f745a0b, FA-3 and WR-4: "often quoted" and "commonly
 * cited" counted ("Romans 8:28 is often quoted: '…'"), though they say nothing against the words; "often attributed to
 * the Bible" still does.
 */
const MISQUOTE =
  /\bmisquot\w*|\bmisremember\w*|\bmisattribut\w*|\b(?:wrongly|falsely|mistakenly)\s+(?:attributed|quoted|cited|thought)\b|\b(?:often|commonly|widely|popularly)\s+(?:(?:attributed|credited)\s+to|thought\s+to\s+be\s+(?:in|from))\s+(?:the\s+)?(?:bible|scriptures?)\b/i;
/** Words named as a saying, slogan or idea. */
const FRAMING =
  /\b(?=[a-z])(?:(?:the|a|an|this|that|these|those|popular|common|familiar|old|well-known|modern|cultural|famous)\s+(?:[\w-]+\s+)?(?:saying|sayings|phrase|phrases|slogan|slogans|expression|expressions|motto|proverb|cliché|cliche|idiom|maxim|catchphrase|mantra|platitude|adage|refrain)|(?:people|some|many|others|someone|somebody|christians|believers|skeptics|sceptics|critics|friends|folks|churches|preachers|pastors|the culture|the world|we)\s+(?:(?:often|sometimes|commonly|still|also|will|may|might|even|like to|love to)\s+)?(?:say|says|said|claim|claims|quote|quotes|repeat|repeats|insist|insists|think|thinks|tell|tells|ask|asks|wonder|wonders|joke|jokes|use|uses)|you(?:['’]ll| will| may| might| often| probably)?(?: have)? (?:heard|hear)|(?:often|commonly|sometimes|widely|popularly) (?:said|heard)|as (?:the saying goes|they say|people say)|so-called)\b/i;
/**
 * Phase 5, 9 December 2026 (B2), for checkQuotations' plainly non-Scripture forms, each read on the words before the
 * quotation in its sentence (quoted words blanked):
 * - QUESTION_PUT: a question put to the member to ask or think about ("A good test is to ask,", "the question to sit
 *   with:"), right before the words.
 * - LABEL_BEFORE: the words labelled as a slogan, phrase or formula right before them, with or without "such as" or
 *   "like" ("slogans such as", "the catchphrase").
 * - NAMED_SPEAKER_BEFORE: a person or a pronoun credited with them ("Jesus asks", "Augustine wrote", "she prayed"): then
 *   neither form applies.
 */
const QUESTION_PUT = /\b(?:ask|asking|question|questions|consider|reflect|ponder|wonder)\b[^.!?]{0,40}[,:]?\s*$/i;
const LABEL_BEFORE = /\b(?:slogans?|catchphrases?|sayings?|phrases?|mottos?|mantras?|clich[ée]s?|buzzwords?|formulas?|taglines?)\b(?:\s+(?:such\s+as|like))?\s*[,:]?\s*$/i;
const NAMED_SPEAKER_BEFORE = new RegExp(String.raw`(?:\b[A-Z][\w'’.-]*|\b(?:he|she|they|him|her|his|their))\s+${SAYING}\b`);
/**
 * Words offered to the member to say, pray or ask: addressed to them ("You might pray", "we can ask", "let us pray", "try
 * saying", "ask yourself", "a prayer like", "Here is a simple prayer:", "questions such as"), or an imperative opening a
 * clause ("Pray, '…'", "and pray '…'", "Reflect on '…'"). Phase 5 review of 9f745a0b, FA-2 and WR-3: "prays", "prayed",
 * "prayer" and "reflect on" anywhere in the sentence counted, so a prayer someone in Scripture prayed ("The tax collector
 * prayed, '…' (Luke 18:13)", "Hannah's prayer, '…'") lost its marks beside its verse. With a reference between the cue
 * and the words ("Reflect on Matthew 28:20: '…'"), the words are that passage's, not the member's (frameOf).
 */
const SUGGESTED_WORDS = new RegExp(
  [
    String.raw`\b(?:you|we)\s+(?:might|could|can|may|should)(?:\s+(?:even|also|simply|honestly|then|still|want\s+to))?\s+(?:pray|say|ask|tell|write|confess|tell\s+yourself|remind\s+yourself|ask\s+yourself)\b`,
    String.raw`\blet\s+us\s+pray\b|\btry\s+(?:saying|asking|telling|writing|praying)\b|\bconsider\s+(?:asking|praying|saying)\b`,
    String.raw`\b(?:ask|tell|remind)\s+yourself\b|\basking\s+yourself\b|\bsay\s+to\s+yourself\b`,
    String.raw`\b(?:something|words|questions?)\s+like\b|\b(?:questions?|prompts?)\s+such\s+as\b|\b(?:a|your|the\s+following)\s+(?:[\w-]+\s+)?prayers?\s+(?:like|such\s+as)\b`,
    String.raw`\b(?:a|your|the\s+following|here\s+is\s+a|here['’]s\s+a)\s+(?:[\w-]+\s+){0,2}prayer(?:\s+(?:could|might|can|may)\s+be)?\s*(?:[:,—–-]\s*)?$`,
    String.raw`(?:^|[.!?;:,—–(]\s*|\b(?:and|then|or|so|now|simply|just|also|first|today|tonight)\s+)(?:pray(?:ing)?|ask\s+(?:god|the\s+lord|him|jesus)|tell\s+(?:god|the\s+lord|him|jesus)|say\s+to\s+(?:god|the\s+lord|him|jesus)|asking\s+(?:god|him)|reflect\s+on|journal(?:ing)?(?:\s+on)?)\b`,
  ]
    .join("|")
    // Each alternative's first character is a letter, or one of these marks (the last one's; at the start of the text,
    // a letter): the lookahead changes no match and fails at once anywhere else (see ATTRIBUTION).
    .replace(/^/, "(?=[a-z.!?;:,—–(])(?:")
    .concat(")"),
  "gi",
);
/** Words about the member's own words. */
const MEMBER_FRAMING = /\byou (?:asked|ask|mentioned|quoted|wrote|said|heard|read|wondered|described|used|called|put it|shared|noted|typed)\b|\byour (?:question|words|phrase|description|wording|term|note|message)\b/i;

interface QuoteFrame {
  /**
   * Offered as Scripture: a Scripture word, a biblical speaker, book or reference with a verb of saying, God addressed
   * with one ("Lord, You promised"), a book named straight before the words, or a reference in brackets right after
   * them.
   */
  presented: boolean;
  /** Said not to be Scripture ("is not in the Bible", "Jesus never said", "often misquoted as"). */
  negated: boolean;
  /** Named as a saying, slogan or idea ("Some people say", "the popular phrase"). */
  framing: boolean;
  /**
   * Offered to the member to say, pray or ask ("You might pray", "ask yourself"), with no reference between the cue and
   * the words; a reference after them doesn't change that.
   */
  suggested: boolean;
  /** About the member's own words ("You asked whether…"). */
  member: boolean;
  /** Offered as Scripture by a claim the sentence denies or warns against (governedByDenial; round two, D4). */
  governed: boolean;
  /**
   * Round eight: offered as Scripture only by a passage the member is told to pray straight before the words
   * (PRAYED_REFERENCE; `presented` is then true too). checkQuotations still reads them as the member's own words when
   * they are in the member's voice and don't resemble the passage.
   */
  prayed: boolean;
  /**
   * Round nine: the passage that frame names ("Pray Psalm 23:1 tonight:": Psalm 23:1), its first reference only. Words
   * that resemble it pass with their marks only as its own exact words (exactWordsOnly's `framed`).
   */
  prayedRefs: string[];
}

/** How the sentence around a quotation at [start, end) offers it (other quotations blanked, so their words don't count). */
function frameOf(text: string, start: number, end: number, from: number, to: number): QuoteFrame {
  const before = normalizeQuotes(text.slice(from, start)).replace(/"[^"]*"/g, '""');
  const after = normalizeQuotes(text.slice(end, to)).split('"')[0]!.slice(0, 40);
  let presented = false;
  let negated = false;
  // Phase 5 set 7 round two: a negated question ("Isn't the Bible verse '…' comforting?") denies nothing; its opening
  // auxiliary is left out of the denial checks.
  const denying = NEGATIVE_QUESTION.test(before) && /\?/.test(text.slice(start, to)) ? before.replace(NEGATIVE_QUESTION, (m) => " ".repeat(m.length)) : before;
  const link = linkStart(denying);
  const negatedCue = (s: string, m: RegExpMatchArray, side: "before" | "after") => {
    const lead = s.slice(Math.max(0, m.index! - 60), m.index!);
    const tail = s.slice(m.index! + m[0].length);
    // Round two, H-2: before the words, the stretch from the Scripture word to them holds no comparison and no contrast
    // that offers them as Scripture (linkStart).
    if (side === "before" && link >= m.index! + m[0].length) return false;
    if (CUE_DENIED_BEFORE.test(lead) || NEGATION_AFTER.test(tail)) return true;
    return CUE_NO_BEFORE.test(lead) && (side === "before" ? CUE_NO_SAYS_BEFORE : CUE_NO_SAYS_AFTER).test(tail);
  };
  for (const m of denying.matchAll(SCRIPTURE_CUE)) {
    if (negatedCue(denying, m, "before")) negated = true;
    else presented = true;
  }
  // After the quotation only a denial counts ('"…" is not in the Bible'), or a speaker named straight after it.
  for (const m of after.matchAll(SCRIPTURE_CUE)) if (negatedCue(after, m, "after")) negated = true;
  // Round two, P-D: "You will not find '…' in the Bible".
  if (FIND_DENIED_BEFORE.test(denying) && IN_SCRIPTURE_AFTER.test(after)) negated = true;
  for (const re of [SPEAKER_SAYS, BOOK_SAYS, REFERENCE_SAYS, ADDRESSED_SAYS]) {
    for (const m of before.matchAll(re)) {
      // "As Hezekiah 3:5 [reference not found in the BSB] says": the marker's "not" is no denial.
      if (/\b(?:never|not|nowhere)\b|n['’]t\b/i.test(m[0].split(NOT_FOUND.trim()).join(""))) negated = true;
      else presented = true;
    }
  }
  if (BOOK_JUST_BEFORE.test(before)) presented = true;
  const prayedReference = !presented && PRAYED_REFERENCE.test(before);
  // The cue nearest the words decides: with a reference between them ("Pray through Psalm 23:1, '…'"), the words are
  // offered as that passage's.
  const noReference = (s: string) => !/\d:\d/.test(s) && writtenReferences(s).length === 0;
  let lastEnd = -1;
  for (const m of before.matchAll(SUGGESTED_WORDS)) lastEnd = Math.max(lastEnd, m.index! + m[0].length);
  // Phase 5 set 7 round two, H-1: a prayer, question or prompt offered to the member (OFFERED_TO_MEMBER), unless the
  // sentence names a person of Scripture before it or its clause says someone else prayed or said it.
  // Each found once, so the guards take one pass over the text however many cues it has.
  // Round three, H-1: nor when, between the cue and the words, a person of Scripture or a verb of saying follows it
  // ("When it was time to pray, the tax collector cried, '…'"), Scripture or a promise is named ("Take time to reflect
  // on this promise:"), or a speaker of Scripture gives the words in its clause ("Jesus showed us how to pray:").
  // Read only when a cue is found (each a pass over the whole text before the words, for every quotation in it; most of
  // the time of a long sentence of quotations with regular expressions compiled unoptimised).
  let guards: { personEnd: number; breaks: number[]; saids: (readonly [number, number])[]; laterPerson: number; giver: number } | null = null;
  const guardsOf = () => {
    if (guards) return guards;
    const person = BIBLICAL_PERSON.exec(before);
    const personEnd = person ? person.index + person[0].length : Infinity;
    const breaks = [...before.matchAll(CLAUSE_MARK)].map((b) => b.index! + b[0].length);
    const saids = [...before.matchAll(SAID_BY_SOMEONE)].map((x) => [x.index!, x.index! + x[0].length] as const);
    const lastOf = (re: RegExp) => {
      let at = -1;
      for (const x of before.matchAll(re)) at = x.index!;
      return at;
    };
    const laterPerson = Math.max(lastOf(BIBLICAL_PERSON_ALL), saids.length ? saids[saids.length - 1]![0] : -1, lastOf(SCRIPTURE_NAMED_ALL));
    return (guards = { personEnd, breaks, saids, laterPerson, giver: lastOf(SPEAKER_SUBJECT_ALL) });
  };
  let b = 0;
  let w = 0;
  for (const m of before.matchAll(OFFERED_TO_MEMBER)) {
    const { personEnd, breaks, saids, laterPerson, giver } = guardsOf();
    const end = m.index! + m[0].length;
    while (b < breaks.length && breaks[b]! <= m.index! + 1) b++;
    const clauseStart = b > 0 ? breaks[b - 1]! : 0;
    while (w < saids.length && saids[w]![0] < clauseStart) w++;
    if (personEnd <= end || (w < saids.length && saids[w]![1] <= end)) continue;
    if (laterPerson >= end || giver >= clauseStart) continue;
    lastEnd = Math.max(lastEnd, end);
  }
  let suggested = lastEnd >= 0 && noReference(before.slice(lastEnd));
  const next = after.matchAll(SUGGESTED_WORDS).next();
  if (!suggested && !next.done) suggested = noReference(after.slice(0, next.value.index!));
  // A reference in brackets right after the words offers them as that passage, unless they are offered to the member
  // as a prayer or question ('You might pray, "Father, I have sinned…" (Luke 15:18)': the member's words, echoing it).
  if (SAYS_AFTER.test(after) || (!suggested && ADJACENT_REFERENCE.test(text.slice(end)))) presented = true;
  let prayed = prayedReference && !presented;
  if (prayed) presented = true;
  // Round two, P-D (D3): 'Many think the Bible says "…," but it does not.'
  const later = normalizeQuotes(text.slice(end, to)).replace(/"[^"]*"/g, '""').slice(0, 120);
  if (MISQUOTE.test(before) || MISQUOTE.test(after) || SET_AGAINST_BEFORE.test(before) || DENIED_BY_CONTRAST.test(later)) {
    presented = false;
    prayed = false;
    negated = true;
  }
  return {
    presented,
    negated,
    framing: FRAMING.test(before) || FRAMING.test(after),
    suggested,
    member: MEMBER_FRAMING.test(before) || MEMBER_FRAMING.test(after),
    governed: !negated && governedByDenial(denying),
    prayed,
    prayedRefs: prayed ? writtenReferences(PRAYED_REFERENCE.exec(before)?.[0] ?? "").slice(0, 1).map((w) => w.label) : [],
  };
}

/**
 * Phase 5 set 7 round two, P-D (D4): whether the claim that offers the words as Scripture ("the Bible says", "Jesus
 * said", "Romans 8:28 promises", straight before them) is itself denied or warned against in its clause ("Nobody should
 * claim the Bible says '…'", "It is not true that Jesus said '…'", "Don't assume Scripture teaches '…'"). The BSB's
 * words are never put in their place: the sentence is about what Scripture does not say, and a misquotation fails.
 * Another clause's negation ("Do not be afraid, for Jesus said '…'") and a comparison ("No passage says it more plainly
 * than Isaiah 41:10: '…'") don't count.
 */
function governedByDenial(before: string): boolean {
  // Trimmed by hand: /[\s,:;—–-]+$/ took time in proportion to the square of a long run of spaces inside the text.
  let cut = before.length;
  while (cut > 0 && /[\s,:;—–-]/.test(before[cut - 1]!)) cut--;
  const clause = before.slice(0, cut);
  const part = clause.slice(Math.max(lastBreak(clause, CLAUSE_OR_JOIN), clause.length - 300));
  const claim = CLAIM_AT_END.exec(part);
  return claim !== null && DENY_OR_WARN.test(part.slice(0, claim.index));
}
/** Where the text after the last match of `re` (a global pattern) starts; 0 with none. Linear. */
function lastBreak(s: string, re: RegExp): number {
  let at = 0;
  for (const m of s.matchAll(re)) at = m.index! + m[0].length;
  return at;
}
/** What ends a clause inside a sentence: a mark, or (CLAUSE_OR_JOIN) a conjunction too. */
const CLAUSE_MARK = /[,;:.!?—–()]/g;
const CLAUSE_OR_JOIN = /[,;:—–()]|\b(?:but|yet|so|because|since|although|though|while|for|and|or)\b/gi;
const CLAIM_AT_END = new RegExp(
  String.raw`\b(?:the\s+bible|scriptures?|the\s+word\s+of\s+god|god['’]s\s+word|the\s+(?:verse|passage|text)|${SPEAKER}|(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?)\s+(?:(?:actually|really|also|clearly|ever|once|ever\s+once)\s+)?${SAYING}(?:\s+that)?$`,
  "i",
);
/**
 * Phase 5 set 7 round three, D4: a negation denies or warns against the claim only when it governs a verb of claiming
 * or believing ("Nobody should claim", "Don't assume", "Never think", "It is not true that") or calls it a myth or
 * mistake. Any negation in the clause counted, so "Never forget that Jesus said '…'", "Never doubt what Scripture
 * promises: '…'" and "No one can take away what Jesus promised: '…'" read as denials, and a misquotation in them failed
 * where the BSB's words could have been put right.
 */
const DENY_OR_WARN =
  /\b(?:not|never|no|nobody|none|cannot|\w+n['’]t)\s+(?:(?:one|should|would|could|can|may|might|must|will|ever|really|just|simply|automatically|be|so|quick\s+to|too\s+quick\s+to|to|that)\s+)*(?:claim\w*|assum\w*|think\w*|believ\w*|say\w*|suppos\w*|suggest\w*|pretend\w*|imagin\w*|insist\w*|argu\w*|conclud\w*|tell\w*|teach\w*|read\w*|take\s+it|true|the\s+case|right|correct|accurate)\b|\b(?:avoid\w*|bewar\w*|myth|misconception|untrue|false(?:ly)?|wrong(?:ly)?|mistaken(?:ly)?)\b/i;

/**
 * Phase 5 set 7 round four, H-1: the names and titles of God and of Christ that a sentence may give Scripture's words
 * under ("hear the Messiah's call:", "what Yahweh promised:", "the Father's word:", "the Almighty answers:"). Only
 * "God", "Lord", "Jesus", "Christ" and "Spirit" were known, so words credited under any other title read as no one's,
 * and after "While you pray" or "As you pray" a misquotation lost its marks with no failure. "Father" or "Master" before
 * a name ("Father Brown") is a person's title, not God's.
 *
 * Round five: the titles round four's verification found missing ("the Holy Ghost's call:", "the Lion of Judah's call:",
 * "El Shaddai's call:", "the King tells us,", "your savior's call:"), some in lower case too. "King", "Word", "Vine",
 * "Counselor", "Advocate" and "Maker" count only after "the" (or "our", "your", "my" for "Maker", "Wonderful" for
 * "Counselor"), so "Martin Luther King" and "Vine's dictionary" stay people.
 */
const DIVINE_TITLES = String.raw`(?:[Mm]essiah|Yahweh|Jehovah|[Ss]avio(?:u)?r|[Rr]edeemer|Creator|[Aa]lmighty|Father(?!\s+[A-Z])|Abba|Master(?!\s+[A-Z])|Rabboni|Rabbi|Immanuel|Emmanuel|Comforter|(?:Good\s+)?Shepherd|Lamb(?:\s+of\s+God)?|Son\s+of\s+(?:God|Man)|Holy\s+One|Most\s+High|Ancient\s+of\s+Days|King\s+of\s+kings|Prince\s+of\s+Peace|Alpha(?:\s+and\s+(?:the\s+)?Omega)?|[Hh]oly\s+(?:Ghost|Spirit)|Lion\s+of\s+(?:the\s+Tribe\s+of\s+)?Judah|Bread\s+of\s+Life|El\s+Shaddai|Adonai|Elohim|Paraclete|Bridegroom|Nazarene|Deliverer|Good\s+Teacher|Risen\s+(?:One|Lord|Christ|Savior)|(?:[Gg]reat\s+)?I\s+AM|Light\s+of\s+the\s+World|(?:Bright\s+)?Morning\s+Star|Great\s+Physician|True\s+Vine|(?<=\b[Tt]he\s)(?:King|Word|Vine|Counsell?or|Advocate)|(?<=\bWonderful\s)Counsell?or|(?<=\b(?:[Tt]he|[Oo]ur|[Yy]our|[Mm]y)\s)Maker)`;
/** People and books of Scripture, whose words a sentence may credit them with ("Paul's words", "a line from Isaiah"). */
const BIBLICAL_NAMES = String.raw`(?:${BOOK_NAMES.join("|")}|${DIVINE_TITLES}|Jesus|Christ|God|Lord|LORD|Spirit|Paul|Peter|John|James|Jude|Moses|David|Solomon|Isaiah|Jeremiah|Ezekiel|Daniel|Hosea|Joel|Amos|Micah|Habakkuk|Zechariah|Malachi|Matthew|Mark|Luke|Abraham|Sarah|Isaac|Jacob|Joseph|Aaron|Miriam|Joshua|Deborah|Gideon|Hannah|Samuel|Saul|Elijah|Elisha|Job|Jonah|Nehemiah|Ezra|Esther|Ruth|Mary|Martha|Elizabeth|Simeon|Thomas|Stephen|Timothy|Titus|Barnabas|Nicodemus|Pilate|Gabriel|Agur|Lemuel|Asaph)`;
/**
 * Phase 5 set 7 round two, H-1: a prayer, question or prompt the answer offers the member, named straight before the
 * words ("with this prayer:", "Close with this short prayer:", "Make this your prayer today:", "A prayer for today:",
 * "a prayer of surrender:", "One prayer that may help:", "A good question to sit with this week:", "Prayer:"), and the
 * member's own praying, reflecting or journaling ("by praying,", "Take time to reflect on the question,", "Spend ten
 * minutes journaling:"). Round one's narrowing of SUGGESTED_WORDS (FA-2) left these out, so a suggested prayer failed
 * as a misquotation and was removed. Not someone's prayer: a possessive ("Hannah's prayer", "the Lord's Prayer"), "the"
 * ("the prayer of Jabez"), a capitalised word, a verb of saying or a word of Scripture after the noun ("a prayer of
 * David", "a prayer the psalmist prayed", "a prayer from the psalms") keep the noun out, and frameOf ignores the cue
 * when the sentence names a person of Scripture before it (BIBLICAL_PERSON) or its clause says someone else prayed or
 * said the words (SAID_BY_SOMEONE: "Jabez prayed this prayer:").
 */
const NOT_THE_MEMBERS = String.raw`(?:prayed|prays|said|says|asked|asks|wrote|writes|cried|cries|sang|sings|spoke|speaks|declared|declares|taught|teaches|recorded|records|offered|gave|from|by|psalms?|psalmist|scriptures?|bible|gospels?|prophets?|apostles?|verses?|passages?)`;
const OFFERED_TO_MEMBER = new RegExp(
  [
    String.raw`(?:^|[^\p{L}\p{N}'’])(?:[Tt]his|[Aa]n?|[Oo]ne|[Yy]our|[Oo]ur|[Mm]y|[Tt]oday['’]s|[Tt]onight['’]s|[Tt]he\s+following|[Hh]ere\s+is\s+a|[Hh]ere['’]s\s+a)\s+(?:[a-z][\w-]*\s+){0,2}?(?:prayer|question|prompt|reflection)s?(?:\s+(?!${NOT_THE_MEMBERS}\b)[a-z][\w'’-]*){0,6}\s*(?:[:,—–-]\s*)?$`,
    String.raw`(?:^|[.!?;]\s+)(?:Prayer|Reflection|Prompt|Journal(?:ing)?\s+prompt)s?\s*[:—–-]\s*$`,
    // Round three: "while you pray", "as you pray", "for a minute" too ("Pause for a minute while you pray: '<the
    // member's own prayer>'" failed). Words a speaker of Scripture gives, or a reference or credit offers as Scripture,
    // still keep their marks (offeredAsScripture).
    String.raw`\b(?:(?:to|by|minutes?|time|moment)\s+|(?:[Ww]hile|[Aa]s|[Ww]hen)\s+(?:(?:you|we)\s+)?)(?:pray(?:ing)?|reflect(?:ing)?\s+on|journal(?:ing)?(?:\s+on)?|meditat(?:e|ing)\s+on)\b`,
    String.raw`\bjournaling\b|\b(?:in|into)\s+your\s+journal\b`,
  ].join("|"),
  "gu",
);
/** A person of Scripture other than God (who is the one a member's prayer is said to), or a reference. */
const BIBLICAL_PERSON = new RegExp(String.raw`(?=[A-Za-z\d])(?:\b(?!(?:God|Lord|LORD|Spirit|Jesus|Christ|${DIVINE_TITLES})\b)${BIBLICAL_NAMES}\b|\b(?:[Pp]salmists?|[Aa]postles?|[Pp]rophet(?:s|ess)?|[Dd]isciples?|[Pp]harisees?|tax\s+collector|[Cc]enturion|Israel(?:ites)?)\b|\d:\d)`);
const SAID_BY_SOMEONE = /\b(?:prayed|prays|said|says|asked|asks|wrote|writes|cried|cries|sang|sings|spoke|speaks|declared|declares|taught|teaches|recorded|records)\b/gi;

/**
 * Phase 5 set 7 round three: the one structural safeguard. Whatever the cue-based reading of the sentence decided
 * (frameOf), quoted words whose marks would come off without a failure are checked again here: words the sentence
 * offers as Scripture (offeredAsScripture) lose their marks only when a denial plainly governs them (plainlyDenied).
 * Otherwise they are the BSB's words, put right with them for certain, or a failure. Each cue fix of round two closed
 * one wording and the verifiers found the next ("Is it not true that the Bible says '…'?", "Copy these words into your
 * journal: '…' (Matthew 11:28)", "Jesus gave us this prayer: '…'", '"…" (Jonah 1:2), but he did not.'): each left a
 * misquotation offered as Scripture with its marks off and no failure.
 */
/**
 * Scripture's speakers as the subject of a sentence: people and books of Scripture, the Spirit, and roles in it.
 * Round six: "the Teacher" and "the Preacher" only with a capital (Ecclesiastes' speaker), or lower case when Ecclesiastes
 * is named with them ("the teacher of Ecclesiastes"): "As the teacher said, '…'" is someone's teacher, and failed as a
 * misquotation of Scripture.
 */
const SCRIPTURE_WHO = String.raw`(?:${BIBLICAL_NAMES}|(?:[Tt]he\s+)?(?:Holy\s+)?Spirit|[Tt]he\s+(?:[Pp]salmists?|[Aa]postles?|[Pp]rophet(?:ess|s)?|Preacher|Teacher|[Aa]ngels?|[Tt]ax\s+collector|[Cc]enturion|[Dd]isciples|[Pp]harisees?|Israelites|[Ww]riter\s+of\s+Hebrews)|[Tt]he\s+(?:preacher|teacher)\s+(?:of|in)\s+Ecclesiastes)`;
/**
 * Verbs by which such a speaker gives words: of saying, and of giving or showing ("Jesus gave us this prayer", "God
 * Himself invites us to pray"). Round four, H-4: after another verb too ("Jesus rose and spoke:", SPEAKER_SUBJECT).
 */
const GIVING = String.raw`(?:${SAYING}|gives?|gave|shows?|showed|models?|modell?ed|left|leaves|offers?|offered|invites?|invited|puts?|breathed|whispered|shouted|exclaimed|adds?|added|uttered|continues?|continued|goes\s+on|went\s+on)`;
const SPEAKER_SUBJECT = new RegExp(String.raw`(?=[\p{L}\d])(?<![\p{L}'’])${SCRIPTURE_WHO}(?:\s+(?:[Hh]imself|[Hh]erself|[Tt]hemselves|also|once|again|then|later|first|even|too|clearly|directly|personally|plainly|simply|famously|lovingly|gently|tenderly|repeatedly))*(?:\s+[a-z]+(?:\s+[a-z]+)?\s+and)?\s+${GIVING}\b`, "u");
const SCRIPTURE_WHO_ANYWHERE = new RegExp(String.raw`(?<![\p{L}'’])${SCRIPTURE_WHO}(?![\p{L}])`, "u");
const SPEAKER_SUBJECT_ALL = new RegExp(SPEAKER_SUBJECT.source, "gu");
/**
 * Words naming Scripture: the Bible, a verse or passage, "it is written", a promise (not the member's own: "your
 * promise", "a promise to yourself", "a promise you make"). Round six: "what is written", "what was written long ago",
 * "today's reading", "the gospel reading".
 */
const SCRIPTURE_NAMED =
  /\b(?:scriptures?|bible|biblical|word\s+of\s+god|god['’]s\s+word|verses?|passages?|it\s+is\s+written|as\s+(?:it\s+is\s+)?written|what\s+(?:is|was|has\s+been|had\s+been|stands|stood)\s+(?:(?:once|long\s+ago|already)\s+)?written|(?:today['’]s|tonight['’]s|this\s+(?:morning|evening|week|day)['’]s|the\s+day['’]s|(?:the|your|our)\s+(?:daily|morning|evening|gospel|bible|scripture))\s+(?:bible\s+|scripture\s+|gospel\s+)?readings?|the\s+law|the\s+prophets|the\s+gospels?|the\s+epistles?|the\s+psalms?|beatitudes|lord['’]s\s+prayer|ten\s+commandments|decalogue|sermon\s+on\s+the\s+(?:mount|plain)|magnificat|benedictus|nunc\s+dimittis|great\s+(?:commission|commandments?)|golden\s+rule|shema|hallel|(?:aaronic|priestly)\s+blessing|song\s+of\s+(?:moses|miriam|hannah|mary|deborah|songs|solomon)|shepherd\s+psalm|love\s+chapter|(?:the\s+)?(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred(?:\s+and)?)[\s-]+)*(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth|hundredth|\d{1,3}(?:st|nd|rd|th))\s+psalm)\b|\bpromises?\b(?<!\b(?:your|my|our|their)\s+(?:own\s+)?promises?)(?!\s+(?:to\s+(?:yourself|yourselves|ourselves|myself|himself|herself|god|him|the\s+lord|jesus)\b|(?:you|we|i)\s+(?:make|made|keep)\b))/i;
/**
 * Round five: named parts of Scripture round four's verification found missing ("the Our Father", "the Pater Noster",
 * "the Servant Songs", "the Upper Room Discourse", "the armor of God", "the fruit of the Spirit", "the new commandment",
 * "the parable of the prodigal son", "the words of institution", "the Psalter", "the Torah", "Holy Writ", "the Good
 * Book", "the Word"). Case matters for these: "the word" and "our father" are ordinary words.
 */
const SCRIPTURE_NAMED_CASED = new RegExp(
  String.raw`\b(?:(?:the|The)\s+Our\s+Father|Pater\s+Noster|(?:Servant|Suffering\s+Servant)\s+Songs?|(?:Upper\s+Room|Olivet|Farewell|Bread\s+of\s+Life)\s+Discourse|High\s+Priestly\s+Prayer|[Aa]rmou?r\s+of\s+God|[Ff]ruits?\s+of\s+the\s+(?:Holy\s+)?Spirit|(?:the|The)\s+(?:first|second|new|greatest|great)\s+commandment|(?:the|The)\s+[Pp]arables?\s+of\b|[Pp]arable\s+of\s+the\b|[Ww]ords\s+of\s+[Ii]nstitution|Lord['’]s\s+Supper|(?:the|The)\s+(?:Commandments|Beatitude|Psalter|Torah|Pentateuch|Septuagint)|Holy\s+Writ|(?:the|The)\s+Good\s+Book|(?:the|The)\s+Word(?:\s+of\s+(?:the\s+Lord|God))?(?!\s*["“'‘])|(?:the|The)\s+(?:Old|New)\s+Testament|Holy\s+Scriptures?)\b`,
);
const SCRIPTURE_NAMED_ALL = new RegExp(SCRIPTURE_NAMED.source, "gi");
const BIBLICAL_PERSON_ALL = new RegExp(BIBLICAL_PERSON.source, "g");
/** A written reference with a chapter ("Psalm 23", "Romans 8:28", "8:28"). */
const REFERENCE_NAMED = new RegExp(String.raw`\b(?:${BOOK_NAMES.join("|")})\s+\d{1,3}\b|\b\d{1,3}:\d{1,3}\b`);
/** "it says", "He promised", "this verse goes on to say" opening the clause, with Scripture or its speaker named before it. */
const PRONOUN_SAYS = new RegExp(String.raw`^(?:(?:and|but|yet|so|then)\s+)?(?:it|he|she|they|this\s+(?:verse|passage)|the\s+(?:verse|passage|text))\s+(?:(?:also|clearly|plainly|actually|really|still|even|does|did|then|goes\s+on\s+to|went\s+on\s+to)\s+)*${SAYING}\b`, "i");
/** After the words: they are "in the Bible" or "come from" a book of it ("You cannot read '…' in the Bible without hope"). */
const SCRIPTURE_AFTER = new RegExp(String.raw`^\s*(?:anywhere\s+)?(?:in|within)\s+(?:the\s+|any\s+)?(?:bible|scriptures?|verses?\s+of\s+scripture|word\s+of\s+god)\b|^\s*,?\s*(?:comes?|came|is\s+taken|was\s+taken|is\s+drawn|is\s+quoted|is\s+found|appears)\s+(?:straight\s+|directly\s+|right\s+)?(?:from|in)\s+(?:the\s+book\s+of\s+)?(?:(?:${BOOK_NAMES.join("|")})\b|the\s+bible\b|scriptures?\b|the\s+word\s+of\s+god\b|the\s+psalms?\b|the\s+gospels?\b)`, "i");
/**
 * Phase 5 set 7 round three: words credited to a speaker of Scripture by a noun rather than a verb, in the clause before
 * them ("Reflect on Christ's invitation:", "in Jesus' words:", "the words of the psalmist:") or after them ('"…" is
 * Christ's invitation to you', '"…," from Psalm 46:10'). "Reflect on Christ's invitation: '<other wording>'" lost its
 * marks with no failure. Not "help", "love", "name" or "will" ("Pray in Jesus' name", "Ask for God's help").
 */
/**
 * Round five: the nouns round four's verification found missing ("the Savior's line:", "Christ's statement:", "the
 * Lord's vow:", "God's reassurance:"), and up to two words before the noun ("Jesus' famous line:", "Christ's gentle
 * words"). After DIVINE_TITLES joined the names of Scripture, "the Savior's line" counted as no one's: not a person's
 * saying, and not a credit either.
 */
const CREDIT_NOUN = String.raw`(?:[Oo]wn\s+)?(?:[Ww]ords?|[Ii]nvitation|[Pp]romises?|[Pp]rayer|[Cc]ommands?|[Cc]ommandment|[Qq]uestion|[Aa]nswer|[Rr]eply|[Tt]eaching|[Ww]arning|[Cc]all|[Ii]nstructions?|[Cc]harge|[Cc]hallenge|[Aa]ssurance|[Dd]eclaration|[Mm]essage|[Rr]eminder|[Rr]esponse|[Ss]ayings?|[Ll]ines?|[Pp]hrases?|[Qq]uotes?|[Qq]uotations?|[Mm]ottos?|[Mm]axims?|[Ss]logans?|[Rr]efrains?|[Dd]ictums?|[Mm]antras?|[Cc]atchphrases?|[Ss]tatements?|[Vv]ows?|[Pp]ledges?|[Pp]leas?|[Cc]ry|[Cc]ries|[Dd]ecrees?|[Oo]aths?|[Rr]eassurances?)`;
/** Round six: also "His words", "His promise" with a capital, inside a sentence ("As you pray, recall His words:"). */
const CREDITED_BEFORE = new RegExp(String.raw`(?<![\p{L}'’])${SCRIPTURE_WHO}['’]s?\s+(?:[a-z][\w-]*\s+){0,2}?${CREDIT_NOUN}\b|\b${CREDIT_NOUN}\s+(?:of|from)\s+${SCRIPTURE_WHO}(?![\p{L}])|(?<=[\p{Ll},;:]\s+)His\s+(?:[a-z][\w-]*\s+){0,2}?${CREDIT_NOUN}\b`, "u");
/** Round five: a speaker of Scripture named after the words by a dash or in brackets ('"…" — Jesus.', '"…" (Jesus).'). */
const CREDIT_BY_MARK = String.raw`^\s*[,.]?\s*(?:[—–]|-{1,2}|\()\s*(?:so\s+(?:said|says)\s+)?(?:the\s+)?${SCRIPTURE_WHO}(?:\s+[Hh]imself)?(?=\s*(?:[.!?)]|$))`;
const CREDITED_BY_MARK = new RegExp(CREDIT_BY_MARK, "u");
const CREDITED_AFTER = new RegExp(
  String.raw`^\s*[,—–-]?\s*(?:(?:is|are|was|were)\s+)?(?:(?:the|these|those|his|her)\s+)?(?:${SCRIPTURE_WHO}['’]s?\s+${CREDIT_NOUN}\b|${CREDIT_NOUN}\s+(?:of|from)\s+${SCRIPTURE_WHO}(?![\p{L}]))|` +
    // Round four, H-3 and H-4: '"…" is Solomon's', '"…" is how Paul describes us'. Round six: with a reference ('"…" is what Romans
    // 8:37 calls us').
    String.raw`^\s*[,—–-]?\s*(?:is|are|was|were)\s+(?:(?:all|really|actually|surely|originally|truly|first)\s+)?(?:${SCRIPTURE_WHO}['’]s?(?![\p{L}])|(?:how|what|the\s+way)\s+${SCRIPTURE_WHO}(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?\s+(?:\w+\s+)?(?:${GIVING}|describes?|described|names?|named|pictures?|pictured|portrays?|portrayed|sums?\s+up|summed\s+up)\b)|` +
    String.raw`^\s*[,—–-]?\s*(?:(?:from|in|see)\s+)?(?:${BOOK_NAMES.join("|")})\s+\d{1,3}\b|` +
    // Round five: '"…" — Jesus.', '"…" (Jesus).', '"…" is in the Bible.', '"…" is Scripture.', '"…" is truly the Lord's.',
    // '"…" belongs to Jesus.', '"…" comes from Jesus Himself.', '"…" was spoken by Jesus.', '"…" is Jesus speaking.',
    // '"…" is in Matthew.', '"…" is from Matthew's Gospel.', '"…" echoes Matthew 11.'
    String.raw`${CREDIT_BY_MARK}|` +
    String.raw`^\s*[,.]?\s*(?:is|are|was|were)\s+(?:(?:all|really|actually|surely|originally|truly|first|straight|right|directly|found|written)\s+)*(?:(?:in|from)\s+(?:the\s+)?(?:[Bb]ible|[Ss]criptures?|[Ww]ord\s+of\s+(?:God|the\s+Lord)|(?:Old|New)\s+Testament|${SCRIPTURE_WHO})(?![\p{L}])|[Ss]criptures?\b|[Bb]iblical\b|God['’]s\s+[Ww]ord\b|the\s+${SCRIPTURE_WHO}['’]s?(?![\p{L}])|${SCRIPTURE_WHO}\s+(?:speaking|talking|at\s)|${SCRIPTURE_WHO}['’]s?\s+(?:own\s+)?(?:[Gg]ospel|[Ll]etter|[Ee]pistle|[Bb]ook)\b)|` +
    String.raw`^\s*[,.]?\s*(?:belongs?|belonged)\s+to\s+(?:the\s+)?${SCRIPTURE_WHO}(?![\p{L}])|` +
    String.raw`^\s*[,.]?\s*(?:comes?|came)\s+(?:straight\s+|directly\s+|right\s+)?(?:from|out\s+of)\s+(?:the\s+(?:mouth|lips)\s+of\s+)?(?:the\s+)?${SCRIPTURE_WHO}(?![\p{L}])|` +
    String.raw`^\s*[,.]?\s*(?:is|are|was|were)\s+(?:first\s+|once\s+)?(?:spoken|said|uttered|given|written|taught|promised|declared|prayed|commanded)\s+by\s+(?:the\s+)?${SCRIPTURE_WHO}(?![\p{L}])|` +
    String.raw`^\s*[,.]?\s*(?:echo(?:es|ed)?|quotes?|quoted|cites?|cited)\s+(?:${BOOK_NAMES.join("|")})\b`,
  "u",
);
/**
 * Round five: a credit in the next sentence ('"…" Those are Jesus' words.', "These were the words of Christ.", "That is
 * Isaiah 41:10."). Round six: "That promise is Hebrews 13:5.", "These words are from Hebrews.", "God said it in Hebrews
 * 13:5."
 */
const CREDITED_NEXT = new RegExp(
  String.raw`^\s*(?:Those|These|That|This|It|They)(?:\s+(?:[a-z]+\s+)?(?:words?|promises?|verses?|lines?|passages?|sayings?|prayers?|invitations?|commands?|quotations?|quotes?|phrases?))?\s+(?:are|were|is|was|comes?|came|appears?|appeared)\s+(?:(?:all|really|actually|truly|straight|right|directly|found|written)\s+)*(?:(?:from|in)\s+)?(?:(?:the\s+)?${SCRIPTURE_WHO}['’]s?\s+(?:[a-z][\w-]*\s+){0,2}?${CREDIT_NOUN}\b|the\s+${CREDIT_NOUN}\s+of\s+(?:the\s+)?${SCRIPTURE_WHO}(?![\p{L}])|(?:the\s+)?(?:[Bb]ible|[Ss]cripture)\b|(?:${BOOK_NAMES.join("|")})\s+\d{1,3}\b)|` +
    // Round six: "These words are from Hebrews.", "It is in the book of Isaiah.", "God said it in Hebrews 13:5."
    String.raw`^\s*(?:Those|These|That|This|It|They)(?:\s+(?:[a-z]+\s+)?(?:words?|promises?|verses?|lines?|passages?|sayings?|prayers?|invitations?|commands?|quotations?|quotes?|phrases?))?\s+(?:are|were|is|was|comes?|came|appears?|appeared)\s+(?:(?:all|really|actually|truly|straight|right|directly|found|written)\s+)*(?:from|in)\s+(?:the\s+(?:book|letter|epistle|gospel)\s+of\s+)?(?:${BOOK_NAMES.join("|")})\b|` +
    String.raw`^\s*(?:${SCRIPTURE_WHO}|He)\s+(?:(?:first|once|also|already)\s+)?(?:said|says|spoke|promised|wrote|gave|made|declared)\s+(?:it|this|that|them|these(?:\s+words)?|those(?:\s+words)?|(?:this|that)\s+promise)\s+(?:in|through)\s+(?:the\s+(?:book|letter|epistle|gospel)\s+of\s+)?(?:${BOOK_NAMES.join("|")}|[Ss]cripture|the\s+[Bb]ible)\b`,
  "u",
);
/**
 * Round five: a speaker of Scripture introduced without a verb of saying ("Hear the Lord:", "Listen to Jesus:", "the
 * voice of Jesus:", "In Jesus' voice:", "Jesus is saying:", "Jesus could not have been clearer:", "Jesus to His weary
 * friends:"). Round six: "hear Him say:", "let Him tell you again:", "what He told you:", "what God has said:".
 */
const HEAR_SPEAKER = new RegExp(
  String.raw`(?:\b(?:[Hh]ear|[Hh]earing|[Ll]isten(?:ing)?\s+(?:again\s+)?to|[Hh]eed|[Tt]he\s+voice\s+of|[Ii]n\s+the\s+voice\s+of)\s+(?:the\s+)?${SCRIPTURE_WHO}(?![\p{L}])|\b[Ii]n\s+(?:the\s+)?${SCRIPTURE_WHO}['’]s?\s+(?:own\s+)?voice\b|(?<![\p{L}'’])${SCRIPTURE_WHO}\s+(?:is|was|keeps|kept)\s+(?:still\s+)?(?:saying|speaking|telling|calling|promising|asking|inviting|whispering|pleading|reminding|assuring)\b|(?<![\p{L}'’])${SCRIPTURE_WHO}\s+(?:could\s+not|couldn['’]t)\s+have\s+been\s+(?:clearer|plainer)|(?<![\p{L}'’])${SCRIPTURE_WHO}\s+to\s+(?:His|His\s+own|the|us|you|them|her|him)\b[^,;:]*$|\b(?:[Hh]ear|[Ll]et|[Aa]llow)\s+(?:Him|${SCRIPTURE_WHO})\s+(?:(?:again|once\s+more)\s+)?(?:say|speak|tell|remind|promise|whisper|call|assure|answer)\b|\b[Ww]hat\s+(?:He|${SCRIPTURE_WHO})\s+(?:(?:has|had)\s+)?(?:says?|said|told|tells|promised|promises|spoke|speaks|declared|declares)\b)`,
  "u",
);
/** What separates the words from a reference in brackets later in their clause: another quotation, a clause mark or a contrast. */
const NOT_SAME_CLAUSE = /""|[;—–]|\b(?:but|yet|however|whereas|although|though|instead|rather|while)\b/i;
/** Non-global copies of the cue patterns frameOf reads with matchAll, for a single test. */
const SAYS_ONCE = [SPEAKER_SAYS, BOOK_SAYS, REFERENCE_SAYS, ADDRESSED_SAYS].map((re) => new RegExp(re.source, re.flags.replace("g", "")));
/** The text before the words, other quotations blanked, its whitespace runs made single and its introducing marks cut. */
function leadOf(text: string, start: number, from: number): { lead: string; trimmed: string } {
  const lead = normalizeQuotes(text.slice(Math.max(from, start - 600), start)).replace(/"[^"]*"/g, '""').replace(/\s+/g, " ");
  // Trimmed by hand: a pattern anchored at the end took time in proportion to the square of a long run of marks.
  let cut = lead.length;
  while (cut > 0 && /[\s,:—–-]/.test(lead[cut - 1]!)) cut--;
  return { lead, trimmed: lead.slice(0, cut) };
}
/** The clause that introduces the words: after the last clause mark (`marks`), and after its last conjunction too (`inner`). */
function introducingClause(trimmed: string): { marks: string; inner: string } {
  let at = 0;
  for (const m of trimmed.matchAll(/[,;:—–()]/g)) at = m.index! + 1;
  // A clause ended with ";" or "." before the words leaves none introducing them ('…teaches; "…" comes from').
  const marks = /[;.!?]\s*$/.test(trimmed) ? "" : trimmed.slice(at).trim();
  let j = 0;
  for (const m of marks.matchAll(/\b(?:and|but|yet|or|so|because|since|although|though|while|when|whereas)\b/gi)) j = m.index! + m[0].length;
  return { marks, inner: marks.slice(j).trim() };
}
/**
 * Whether the sentence offers the words at [start, end) as Scripture: a reference in brackets after them in their
 * clause; a speaker of Scripture giving them, a book, reference or Scripture itself saying them, or words naming
 * Scripture or a promise, in the clause that introduces them ("Jesus gave us this prayer:", "You cannot read the Bible
 * without meeting this promise:", "Is it not true that the Bible says"), or a speaker of Scripture's words, invitation
 * or promise named there (CREDITED_BEFORE: "Reflect on Christ's invitation:"); "it says" there after Scripture or its
 * speaker is named; or "in the Bible", "comes from Proverbs", ", from Psalm 46:10" or "is Christ's invitation" after them.
 */
/** A reference in brackets right after the words, or later in their clause (part of offeredAsScripture). */
function referenceAfter(text: string, end: number, around: { from: number; to: number }): boolean {
  const following = text.slice(end, Math.min(text.length, end + 400));
  if (ADJACENT_REFERENCE.test(following) || BARE_VERSE_AFTER.test(following)) return true;
  const rest = normalizeQuotes(text.slice(end, Math.min(around.to, end + 400))).replace(/"[^"]*"/g, '""');
  const bracket = rest.indexOf("(");
  return bracket >= 0 && bracket <= 60 && !NOT_SAME_CLAUSE.test(rest.slice(0, bracket)) && ADJACENT_REFERENCE.test(rest.slice(bracket));
}
function offeredAsScripture(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  if (referenceAfter(text, end, around)) return true;
  const rest = normalizeQuotes(text.slice(end, Math.min(around.to, end + 400))).replace(/"[^"]*"/g, '""');
  if (SAYS_AFTER.test(rest.slice(0, 60)) || SCRIPTURE_AFTER.test(rest.slice(0, 80)) || CREDITED_AFTER.test(rest.slice(0, 80))) return true;
  // Round five: a credit straight after their sentence, when the words end it ('"…." (Jesus).', '"…" Those are Jesus'
  // words.').
  if (/^[\s"”’']*$/.test(normalizeQuotes(text.slice(end, around.to)))) {
    const next = normalizeQuotes(text.slice(around.to, around.to + 160));
    if (CREDITED_NEXT.test(next) || CREDITED_BY_MARK.test(normalizeQuotes(text.slice(end, end + 80)))) return true;
  }
  const { lead, trimmed } = leadOf(text, start, around.from);
  const { marks, inner } = introducingClause(trimmed);
  if (SPEAKER_SUBJECT.test(marks) || SAYS_ONCE.some((re) => re.test(marks)) || CREDITED_BEFORE.test(marks) || HEAR_SPEAKER.test(marks) || BOOK_JUST_BEFORE.test(lead.trimEnd())) return true;
  if (SCRIPTURE_NAMED.test(inner) || SCRIPTURE_NAMED_CASED.test(inner) || REFERENCE_NAMED.test(inner)) return true;
  return PRONOUN_SAYS.test(inner) && (SCRIPTURE_NAMED.test(lead) || SCRIPTURE_WHO_ANYWHERE.test(lead));
}
/** Who may be said not to say the words: Scripture, a passage, a speaker of Scripture, or "it". */
const CLAIMER = String.raw`(?:the\s+bible|(?:the\s+)?scriptures?|the\s+word\s+of\s+god|god['’]s\s+word|(?:the|this|that|any|a)\s+(?:bible\s+)?(?:verse|passage|text)|it|${SPEAKER})`;
const NEGATED = String.raw`(?:never|(?:does|did|do|will|would|can|could)n['’]t|(?:does|did|do|will|would|could)\s+not|cannot|won['’]t)`;
// The past forms too: "Jesus never promised '…'" is as plain a denial as "Jesus never said '…'" (it failed as offered).
const SAYS_WORDS = String.raw`(?:${SAYING_OR_CONTAINING}|saying|teaching|promising|stating|claim|claims|claimed|use|uses|used|promised|stated|commanded|mentioned|recorded|included|told|quoted|wrote|declared)`;
/**
 * A denial that governs the words, ending straight before them:
 * - "the Bible never says", "Jesus never said", "Scripture does not say"; "Nowhere does Scripture say", "Never once
 *   does the Bible say";
 * - "You will not find a verse that says", "There isn't a single verse that says", "No Bible verse ever says", "no
 *   such passage exists:";
 * - "It is a myth that the Bible says", "It's a common misconception that Scripture says", "It is false that…" (not the
 *   question "Is it not true that…");
 * - "search the Bible in vain for", "look in vain for a verse that says";
 * - "This is not a Bible verse:", "That is not something the Bible teaches:", "it isn't really what Scripture says:".
 */
const DENIAL_LEADS = [
  new RegExp(String.raw`\b${CLAIMER}\s+(?:(?:actually|really|ever|once|anywhere|explicitly|directly|specifically|literally)\s+)?${NEGATED}\s+(?:(?:actually|really|once|anywhere|even|ever|explicitly|directly|specifically|literally)\s+)?${SAYS_WORDS}(?:\s+(?:that|this|so|it|the\s+words))?$`, "i"),
  new RegExp(String.raw`\b(?:nowhere|never(?:\s+once)?|not\s+once|in\s+no\s+(?:verse|passage|place))\s+(?:does|did|do|will|can)\s+${CLAIMER}\s+(?:(?:ever|actually|really)\s+)?(?:say|teach|state|promise|tell\s+us|contain|claim|use)(?:\s+(?:that|this|so|it))?$`, "i"),
  new RegExp(String.raw`\b(?:no|not|never|nor|isn['’]t|aren['’]t|wasn['’]t|(?:won|can|don|didn|couldn|wouldn)['’]t|cannot)\s+(?:(?:you|we|one|will|would|ever|even|be\s+able\s+to)\s+)*(?:(?:find|see|read|locate|discover|come\s+across)\s+)?(?:(?:a|one|single|any|such|bible|biblical)\s+)*(?:verses?|passages?|scriptures?|text)\s+(?:(?:in|of)\s+(?:the\s+)?(?:bible|scriptures?|old\s+testament|new\s+testament)\s+)?(?:(?:anywhere|ever|actually|really|explicitly|directly|that|which)\s+)*(?:${SAYS_WORDS}|exists|appears|is\s+found|can\s+be\s+found)(?:\s+(?:that|this|so|it))?$`, "i"),
  new RegExp(String.raw`(?:^|[.;:,!]\s*|\b(?:and|but|so|yet)\s+)(?:it\s+is|it['’]s|that\s+is|that['’]s|this\s+is)\s+(?:simply\s+|just\s+)?(?:not\s+true|untrue|false|(?:a|an)\s+(?:(?:common|popular|modern|widespread|familiar)\s+)?(?:myth|misconception|misunderstanding|mistake|error))\s+(?:to\s+(?:say|think|claim)\s+)?that\s+${CLAIMER}\s+(?:(?:actually|really|ever|also)\s+)?(?:says?|said|teach(?:es)?|taught|promises?|promised|states?|tells\s+us|commands?)(?:\s+that)?$`, "i"),
  /\bin\s+vain\s+for(?:\s+(?:a|any|one)\s+(?:single\s+)?(?:bible\s+)?(?:verse|passage)\s+(?:that|which)\s+(?:says|teaches|states|promises|contains))?$/i,
];
/** The same, naming what follows: "This is not a Bible verse:", "That is not something the Bible teaches:". */
const DENIAL_BEFORE_MARK = new RegExp(String.raw`\b(?:this|that|it|these(?:\s+words)?|those(?:\s+words)?)\s+(?:is|are|was|were)(?:\s+not|n['’]t)\s+(?:(?:really|actually|simply|in\s+fact)\s+)?(?:(?:a|an|any)\s+(?:bible\s+|biblical\s+)?(?:verse|passage|quotation|quote)|in\s+(?:the\s+)?(?:bible|scriptures?)|biblical|scripture|from\s+(?:the\s+)?(?:bible|scriptures?)|(?:what|something|anything)\s+(?:the\s+bible|scripture|the\s+word\s+of\s+god|god['’]s\s+word|jesus|god)\s+(?:(?:actually|really|ever)\s+)?(?:says|said|teaches|taught|promises|promised|states))\s*[:—–-]$`, "i");
/** "You won't find anywhere in the Bible the words '…'". */
const FIND_IN_SCRIPTURE_BEFORE = /\b(?:not|never|won['’]t|don['’]t|can['’]t|cannot|didn['’]t)\s+(?:(?:you|we|will|ever|even)\s+)*(?:find|read|see)\s+(?:anywhere\s+)?in\s+(?:the\s+)?(?:bible|scriptures?)(?:\s+the\s+(?:words|phrase|line|saying))?$/i;
/** After the words: '"…" is not in the Bible', "is nowhere in Scripture", "isn't anywhere in Scripture", "never appears in the Bible", "is not biblical". */
const DENIED_AFTER = /^\s*[,.]?\s*(?:(?:is|are|was|were)(?:\s+not|n['’]t)\s+(?:(?:found|written|stated|anywhere|actually|really)\s+)*(?:in|from)\s+(?:the\s+|any\s+)?(?:bible|scriptures?|verse)|(?:is|are)\s+nowhere\s+(?:to\s+be\s+found\s+)?in\s+(?:the\s+)?(?:bible|scriptures?)|(?:(?:does|do)(?:\s+not|n['’]t)\s+|never\s+|nowhere\s+)(?:appears?|occurs?)\s+(?:anywhere\s+)?in\s+(?:the\s+)?(?:bible|scriptures?)|(?:is|are)(?:\s+not|n['’]t)\s+(?:(?:a|an)\s+(?:bible\s+)?verse|biblical|scripture)\b)/i;
/**
 * After the words, a contrast that says they are not Scripture's or not what it says (round two's D3, a claim reported
 * and then denied): ", but it does not.", ", but it isn't.", ", but it is not in Scripture.", ", but it is not one;",
 * ", but it wasn't in the Bible.", ", but they are not in the Bible.", ", but Jesus never said that.", ", but no verse
 * says that.", ", but the Bible says no such thing." Round three, D3: frameOf's reading too. Not a past event after them
 * (", but he did not.", ", but they did not.", ", but God never did.", ", but it wasn't."): that is the story the words
 * belong to ('God told Jonah, "…" (Jonah 1:2), but he did not.'), and says nothing against them; the misquotation lost
 * its marks with no failure.
 */
const DENIED_BY_CONTRAST = new RegExp(
  String.raw`(?:^|[,;—–-])\s*(?:but|yet|however,?)\s+(?:(?:(?:it|that|this)\s+(?:is|are)(?:\s+not|n['’]t)|(?:it|that|this)\s+(?:does|do)(?:\s+not|n['’]t))(?:\s+(?:(?:really|actually)\s+)?(?:one|a\s+(?:bible\s+)?verse|biblical|scripture|in\s+(?:the\s+)?(?:bible|scriptures?)(?:\s+at\s+all)?|from\s+(?:the\s+)?(?:bible|scriptures?)|there|(?:say|teach|contain)\s+(?:that|this|it|so|those\s+words|these\s+words)))?|(?:it|that|this|they|these\s+words|those\s+words|the\s+(?:saying|phrase|line|words))\s+(?:(?:is|are|was|were)(?:\s+not|n['’]t)\s+(?:(?:really|actually)\s+)?(?:a\s+(?:bible\s+)?verse|biblical|scripture|in\s+(?:the\s+)?(?:bible|scriptures?)(?:\s+at\s+all)?|from\s+(?:the\s+)?(?:bible|scriptures?))|(?:does|do|did)(?:\s+not|n['’]t)\s+(?:appear\s+in|come\s+from)\s+(?:the\s+)?(?:bible|scriptures?))|(?:it|that|this|the\s+bible|scripture|the\s+verse|jesus|god|paul|he|she|they)\s+(?:(?:actually|really)\s+)?(?:never|(?:does|did|do)(?:\s+not|n['’]t))\s+(?:actually\s+)?(?:says?|said|teach(?:es)?|taught|contains?|promises?|promised)\s+(?:that|this|it|so|those\s+words|these\s+words|anything\s+like\s+(?:that|it|this))|no\s+(?:such\s+)?(?:verse|passage)\s+(?:says|contains|teaches)\s+(?:that|so|it|this)|(?:the\s+bible|scripture|it)\s+says\s+no\s+such\s+thing)\s*(?:[.!?;)]|$)`,
  "i",
);
/**
 * Phase 5 set 7 round three: a denial before the words governs them only when they end its clause ("The Bible never
 * says '…'.", '…," and', "… anywhere", "… in those words", "… (Matthew 7:1)"). 'Jesus did not say "…" to shame her'
 * and 'Jesus never said "…" as a ban on discernment' deny a purpose or a reading, not the words, which stay offered as
 * His; they lost their marks with no failure.
 */
const ENDS_DENIED_CLAUSE = /^\s*(?:$|[.!?;:,()—–]|-\s|(?:anywhere|at\s+all|in\s+(?:the\s+|any\s+)?(?:bible|scriptures?|verses?)|in\s+(?:those|these|so\s+many)\s+words|word\s+for\s+word|exactly|explicitly|directly|literally|as\s+such|but|yet|and|or|nor)\b)/i;
/** Whether a denial plainly governs the words at [start, end): one of the above, or their being called a misquotation or set against a quotation before them. */
function plainlyDenied(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  const { lead, trimmed } = leadOf(text, start, around.from);
  const rest = normalizeQuotes(text.slice(end, Math.min(around.to, end + 400))).replace(/"[^"]*"/g, '""');
  const { marks } = introducingClause(trimmed);
  if (MISQUOTE.test(marks) || MISQUOTE.test(rest.slice(0, 60)) || SET_AGAINST_BEFORE.test(lead)) return true;
  const tail = trimmed.slice(-300);
  // Their own closing punctuation ends the clause too ('…themselves." Trust Him').
  const ends = /[.!?,;:—–]\s*.$/.test(text.slice(start, end)) || ENDS_DENIED_CLAUSE.test(rest.slice(0, 40));
  if (ends && (DENIAL_LEADS.some((re) => re.test(tail)) || DENIAL_BEFORE_MARK.test(lead.trimEnd().slice(-300)) || FIND_IN_SCRIPTURE_BEFORE.test(tail))) return true;
  if (FIND_DENIED_BEFORE.test(tail) && IN_SCRIPTURE_AFTER.test(rest.slice(0, 80))) return true;
  return DENIED_AFTER.test(rest.slice(0, 120)) || DENIED_BY_CONTRAST.test(rest.slice(0, 160));
}
/**
 * Parts and names of Scripture that words may be "quoted from" or "borrowed from" (Phase 5 set 7 round two, H-7: "Jesus
 * quoted from the Shema: '…' (Mark 12:29)" counted as a person's words, so the BSB words of the verse were never put in
 * their place and the sentence was removed).
 */
const SCRIPTURE_TITLES = String.raw`(?:Shema|Torah|Law(?:\s+of\s+Moses)?|Prophets?|Psalms?|Psalter|Gospels?|Epistles?|Beatitudes|Lord['’]s\s+Prayer|Ten\s+Commandments|Decalogue|Sermon\s+on\s+the\s+Mount|Magnificat|Benedictus|Nunc\s+Dimittis|Great\s+(?:Commission|Commandment)|Golden\s+Rule|(?:Old|New)\s+Testament|Hebrew\s+(?:Bible|Scriptures)|Song\s+of\s+(?:Moses|Miriam|Hannah|Mary|Deborah|Songs)|(?:Aaronic|priestly)\s+blessing|Hallel)`;
/**
 * Phase 5 review of 9f745a0b, FA-8 and CI-1: words a sentence credits to a person other than Scripture's speakers. It
 * names a modern teacher (modernNamesIn) or someone with initials ("C. T. Studd"), or credits the words to someone:
 * "best known for", "remembered for", "quoted from", "his famous phrase", "her motto", "Augustine's saying", "a line from
 * Augustine", "quoting Augustine", "Luther coined the phrase". When the member asked about a teacher, words not offered
 * as Scripture after "he" or "she" count too. Their quotation marks are never taken off, and they are never put right
 * with a verse's words: unmarked, a teacher's or historical figure's words reached the member word for word, credited to
 * them, and the teacher check, which looks for quotations, never saw them.
 */
const PERSON_FRAME = new RegExp(
  [
    String.raw`\b(?:known|remembered|famous|famed|celebrated)\s+for\b`,
    String.raw`\b(?:quoted|attributed|credited|borrowed|coined)\s+(?:from|to|by)\s+(?!(?:(?:the|a|an|one\s+of\s+the)\s+)?(?:bible|scriptures?|word\s+of\s+god|apostle|prophet|psalmist|${SCRIPTURE_TITLES}|${BIBLICAL_NAMES})\b)`,
    String.raw`\b(?:his|her|their)\s+(?:own\s+)?(?:famous|well-known|best-known|favou?rite|signature|memorable|oft-quoted|often-quoted)\s+(?:saying|sayings|phrase|slogan|motto|line|words|maxim|refrain|catchphrase|mantra|quip|quote|quotation|dictum)\b`,
    String.raw`\b(?:his|her|their)\s+(?:own\s+)?(?:saying|sayings|slogan|motto|maxim|catchphrase|mantra|quip|dictum)\b`,
  ].join("|"),
  "i",
);
/** A name with a saying of theirs: "Augustine's saying", "a line from Augustine", "quoting Augustine", "Luther coined the phrase". */
const NAMED_SAYING = new RegExp(
  [
    String.raw`\b(?=[A-Z])(?!${BIBLICAL_NAMES}['’])[A-Z][a-z]+['’]s\s+(?:[\w-]+\s+)?(?:saying|sayings|phrase|slogan|motto|line|words|maxim|refrain|catchphrase|mantra|quip|quote|quotation|dictum)\b`,
    String.raw`\b(?:saying|phrase|slogan|motto|line|words|maxim|quip|quote|quotation|dictum)\s+(?:of|from|by)\s+(?!(?:the\s+)?(?:Bible|Scriptures?|${SCRIPTURE_TITLES}|${BIBLICAL_NAMES})\b)(?:[A-Z]\.\s?)*[A-Z][a-z]+`,
    String.raw`\bquoting\s+(?!(?:the\s+)?(?:Bible|Scriptures?|${SCRIPTURE_TITLES}|${BIBLICAL_NAMES})\b)[A-Z][a-z]+`,
    // Phase 5 set 7 round two, P-G4b: "As Pastor Elan Varga puts it, '…'".
    String.raw`\b[Aa]s\s+(?!(?:the\s+)?(?:Bible|Scriptures?|${BIBLICAL_NAMES})\b)(?:[A-Z][\w.'’-]*\s+){1,4}puts?\s+it\b`,
    String.raw`\b(?=[A-Z])(?!${BIBLICAL_NAMES}\b)[A-Z][a-z]+\s+(?:once\s+|famously\s+)?(?:gave|coined|popularized|popularised|penned)\s+(?:us\s+)?(?:the|a|this|his|her)\s+(?:[\w-]+\s+)?(?:saying|phrase|line|motto|maxim|slogan|words|refrain)\b`,
  ].join("|"),
);
/** A name written with initials ("C. T. Studd", "R.C. Sproul"); not an era ("586 B.C. Jerusalem"). */
const INITIALED_NAME = /\b(?!(?:B\.\s?C|A\.\s?D)\.)[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-Z][a-z]{2,}\b/;
/**
 * Whether the sentence around the words at [start, end) credits them to a person by name or by a frame (a modern
 * teacher, a name with initials, PERSON_FRAME, NAMED_SAYING), other quotations blanked.
 */
function creditedToPerson(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  // The same as reading, for each quotation, the whole of
  //   `${blanked(sentence before it)} "" ${blanked(sentence after it)}`
  // (blanked: normalizeQuotes, then every "…" read left to right made ""), in time in proportion to the sentence however
  // many quotations it holds (Phase 5 speed review, December 2026: with one long sentence of quotations each was read
  // again whole, 0.25–0.75 s at the field cap in V8's unoptimised regular-expression state). No pattern read here can
  // match a double quotation mark, and next to one each reads as at the end of the text, so a match lies within one
  // stretch between double marks: the reading is whether any stretch of that text matches, and the stretches between
  // two marks are the sentence's own, read once (QuoteStretches).
  return quoteStretches(text, around.from, around.to).anyAround(start, end, PERSON_CREDIT);
}
/**
 * The patterns creditedToPerson reads: a modern teacher, a name with initials, PERSON_FRAME, NAMED_SAYING. Each run of
 * three or more spaces is read as its first two (the same answer, in time that doesn't grow with the run: 40,000 spaces
 * took about 60 ms a reading in V8's unoptimised regular-expression state). In these patterns whitespace is matched
 * only by `\s+`, by `\s?` before something that isn't whitespace, or by a single space between the words of a name; a
 * run of two or more spaces is never matched by the last two, is matched by `\s+` however long it is, and is a word
 * boundary at both ends either way, so whether a pattern matches is the same with the run shortened to two.
 */
const PERSON_CREDIT = (text: string): boolean => {
  const s = text.replace(/\s{3,}/g, (run) => run.slice(0, 2));
  return namesModernTeacher(s) || INITIALED_NAME.test(s) || PERSON_FRAME.test(s) || NAMED_SAYING.test(s);
};
/** "he", "she", "his", "her" or "him" (personsWords). */
const PERSON_PRONOUN = /\b(?:he|she|his|her|him)\b/i;
const PERSON_PRONOUN_IN = (s: string): boolean => PERSON_PRONOUN.test(s);
/**
 * Whether the sentence credits the words to a person (creditedToPerson), or, when the member asked about a teacher,
 * gives words not offered as Scripture after "he" or "she".
 */
function personsWords(text: string, start: number, end: number, around: { from: number; to: number }, c: ProseContext, presented: boolean): boolean {
  if (creditedToPerson(text, start, end, around)) return true;
  // As reading blanked(sentence before the words) whole (see creditedToPerson): the pattern can't match a double mark.
  return !presented && c.askedTeachers.length > 0 && quoteStretches(text, around.from, around.to).anyBefore(start, PERSON_PRONOUN_IN);
}

/**
 * The stretches of a sentence (normalizeQuotes applied) between its double quotation marks, for reading
 * `${blanked(before)} "" ${blanked(after)}` around any quotation in it without building that text (creditedToPerson).
 * blanked() pairs the marks left to right from where its text begins: before a quotation, from the sentence's start;
 * after it, from the quotation's end. So the stretches it keeps are: before, the one before the sentence's first mark,
 * every second stretch between two marks after it, and the part from the last mark (or the start) to the quotation,
 * a space added; after, the part from the quotation's end to the next mark, a space put first, every second stretch
 * after the one that next mark opens, and the part after the sentence's last mark. Each pattern given is read once per
 * whole stretch (remembered) and once per partial one.
 */
class QuoteStretches {
  /** Positions of the double marks in [from, to). */
  private readonly marks: number[] = [];
  /**
   * Per pattern: whether it matches the stretch between marks t and t + 1 or any of t - 2, t - 4, … (upTo), or any of
   * t + 2, t + 4, … (from); and whether it matches the stretch before the first mark and the one after the last.
   */
  private readonly read = new Map<(s: string) => boolean, { upTo: boolean[]; from: boolean[]; first?: boolean; last?: boolean }>();
  constructor(
    private readonly norm: string,
    private readonly from: number,
    private readonly to: number,
  ) {
    for (let i = norm.indexOf('"', from); i >= 0 && i < to; i = norm.indexOf('"', i + 1)) this.marks.push(i);
  }
  private of(test: (s: string) => boolean) {
    let r = this.read.get(test);
    if (!r) {
      const m = this.marks;
      const gap = m.slice(0, -1).map((at, t) => readStretch(test, this.norm.slice(at + 1, m[t + 1])));
      const upTo = gap.map(() => false);
      const from = gap.map(() => false);
      for (let t = 0; t < gap.length; t++) upTo[t] = gap[t]! || (t >= 2 && upTo[t - 2]!);
      for (let t = gap.length - 1; t >= 0; t--) from[t] = gap[t]! || (t + 2 < gap.length && from[t + 2]!);
      r = { upTo, from };
      this.read.set(test, r);
    }
    return r;
  }
  /** The number of marks before `pos`. */
  private before(pos: number): number {
    return lowerBound(this.marks, (x) => x, pos);
  }
  /** Whether `test` matches blanked(norm[from, start)) (a space after it when `spaced`). */
  anyBefore(start: number, test: (s: string) => boolean, spaced = false): boolean {
    const m = this.marks;
    const k = this.before(start);
    const tail = `${this.norm.slice(k ? m[k - 1]! + 1 : this.from, start)}${spaced ? " " : ""}`;
    if (k === 0) return readStretch(test, tail);
    const r = this.of(test);
    r.first ??= readStretch(test, this.norm.slice(this.from, m[0]));
    // Kept: the stretch before the first mark, those between marks t and t + 1 for odd t up to k - 2, and the tail.
    const lastOdd = k % 2 === 0 ? k - 3 : k - 2;
    return r.first || (lastOdd >= 1 && r.upTo[lastOdd]!) || readStretch(test, tail);
  }
  /** Whether `test` matches ` ${blanked(norm[end, to))}`. */
  anyAfter(end: number, test: (s: string) => boolean): boolean {
    const m = this.marks;
    const j = this.before(end);
    if (j === m.length) return readStretch(test, ` ${this.norm.slice(end, this.to)}`);
    if (readStretch(test, ` ${this.norm.slice(end, m[j])}`)) return true;
    const r = this.of(test);
    // Kept: those between marks t and t + 1 for t = j + 1, j + 3, … up to the last pair, and the part after the last mark.
    if (j + 1 < r.from.length && r.from[j + 1]!) return true;
    r.last ??= readStretch(test, this.norm.slice(m[m.length - 1]! + 1, this.to));
    return r.last;
  }
  /** Whether `test` matches `${blanked(norm[from, start))} "" ${blanked(norm[end, to))}`. */
  anyAround(start: number, end: number, test: (s: string) => boolean): boolean {
    return this.anyBefore(start, test, true) || this.anyAfter(end, test);
  }
}
/**
 * What each pattern read here found in each stretch, by the stretch's words (the patterns are pure). checkQuotations
 * changes the text after each quotation it takes the marks off or removes, so the stretches were all read again for
 * every quotation of a long sentence, most of them the same words as before (0.2 s at the field cap, H-8, with regular
 * expressions compiled unoptimised); now only the stretches the change touched are read again.
 */
// Each memo keeps its own copy of the words it stores (a stretch cut from a text would otherwise keep that whole text
// alive in a long-running server) and holds at most STRETCH_MEMO_CHARS characters and 4,096 stretches.
const STRETCH_MEMO_CHARS = 262_144;
const STRETCHES_READ = new Map<(s: string) => boolean, { found: Map<string, boolean>; chars: number }>();
/** A copy of `s` that shares no memory with the string it was cut from. */
const ownCopy = (s: string): string => JSON.parse(JSON.stringify(s)) as string;
function readStretch(test: (s: string) => boolean, stretch: string): boolean {
  let read = STRETCHES_READ.get(test);
  if (!read) STRETCHES_READ.set(test, (read = { found: new Map(), chars: 0 }));
  let found = read.found.get(stretch);
  if (found === undefined) {
    found = test(stretch);
    if (stretch.length > STRETCH_MEMO_CHARS) return found;
    if (read.found.size >= 4096 || read.chars + stretch.length > STRETCH_MEMO_CHARS) {
      read.found.clear();
      read.chars = 0;
    }
    read.found.set(ownCopy(stretch), found);
    read.chars += stretch.length;
  }
  return found;
}
/** The stretches of the sentences of the text last read (one text at a time, as the checks read them). */
let stretchesOf: { text: string; norm: string; sentences: Map<string, QuoteStretches> } | null = null;
function quoteStretches(text: string, from: number, to: number): QuoteStretches {
  if (stretchesOf?.text !== text) stretchesOf = { text, norm: normalizeQuotes(text), sentences: new Map() };
  const key = `${from},${to}`;
  let s = stretchesOf.sentences.get(key);
  if (!s) {
    s = new QuoteStretches(stretchesOf.norm, from, to);
    stretchesOf.sentences.set(key, s);
  }
  return s;
}

/** Whether a quotation is the BSB wording of a passage named in its sentence or given (for the teacher check). */
function scriptureIn(c: ProseContext): (quote: string, sentence: string) => boolean {
  return (quote, sentence) => [...referencesIn(sentence).map((r) => passageOf(r, c)), ...c.passages.values()].some((t) => quoteMatches(quote, t));
}

/**
 * Phase 5 review of 9f745a0b, FA-8: whether the teacher check would remove this sentence as it stands, quotation marks
 * and all. Its quotation marks are left for it: taken off, the teacher's words in it stayed.
 */
function teacherFlags(sentence: string, c: ProseContext): boolean {
  return teacherAttributions(sentence, c.askedTeachers, scriptureIn(c)).length > 0;
}

/** Words named as a term or label just before them ("the term '…'"; Phase 5 review of 9f745a0b, WR-21). */
const TERM_BEFORE = /\b(?:the|a|this|that|these|those)\s+(?:terms?|labels?)\s*(?:[:,]\s*)?$/i;
/** Words said not to be in the passage, after them: '"…" do not appear in', '"…" is never used in' (WR-21). */
const WORDS_DENIED_AFTER =
  /^\s*(?:[,.]\s*)?(?:(?:is|are|was|were|do|does|did)(?:\s+not|n['’]t)|(?:is|are|was|were)\s+never|never|nowhere)\s+(?:(?:actually|once|even|ever)\s+)?(?:appears?|occurs?|found|in\b|used|said|says|anywhere|there)/i;

/** Told to the member when a sentence naming a person, or giving a person's words, was removed. */
const PERSON_REMOVED = "A statement naming a person was removed, because the assistant answers in its own words from Scripture and verified sources.";

/**
 * A reference in brackets right after a quotation: "(Romans 10:13)", "(10:13)", "(cf. Romans 10:13–15)". Phase 5 set 7
 * round two, H-4: with a cross-reference after it, however long ("(Matthew 11:28; see also Isaiah 55:1)"; it went
 * unread as the quotation's bracket); which of its passages are the quotation's own is sourcePart's to say.
 */
const ADJACENT_REFERENCE =
  /^\s*\((?:[^()]{0,30}?\b)?\d{1,3}:\d{1,3}(?:\s*[-–—]\s*\d{1,3}(?::\d{1,3})?)?(?:\s*[;,]\s*(?:[Ss]ee\s+also|[Cc]f\.?|[Cc]p\.|[Cc]ompare(?:\s+(?:also|with))?|[Cc]ontrast(?:\s+with)?)\s[^()]{1,80}?)?\s*\)/;
/** The same, read at a given place on the same line (sentenceScan sets lastIndex). */
const REFERENCE_AFTER = new RegExp(`[ \\t]*${ADJACENT_REFERENCE.source.slice("^\\s*".length)}`, "y");

/**
 * A verse number alone in brackets right after a quotation: "(v. 12)", "(vv. 12–13)", "(verse 12)". It names no book,
 * so a reference put in its place replaces it whole (Phase 5 review of 9f745a0b, WR-7: the correct reference was added
 * beside it, "(Romans 10:13) (v. 12)").
 */
const BARE_VERSE_AFTER = /^\s*\(\s*(?:vv?\.|verses?)\s*\d{1,3}(?:\s*[-–—]\s*\d{1,3})?\s*\)/i;

/**
 * Phase 5 set 7 round two, H-4: what marks the references after it in brackets as other passages to read alongside,
 * not the quotation's own: "(see also Philippians 4:7)", "(cf. Romans 5:8)", "(compare Isaiah 55:1)", "(John 14:27; see
 * also Philippians 4:7)". Such a bracket after exact BSB words was overwritten with their verse's reference, and
 * without a reference in the prose the words failed as the cross-reference's. Only at the bracket's start or after ";"
 * or ",": "(see John 3:16)" still names the words' passage.
 */
const CROSS_REFERENCE_MARK = /(?<=^\s*\(\s*|[;,]\s*)(?:see\s+also|cf\.?|cp\.|compare(?:\s+(?:also|with))?|contrast(?:\s+with)?)(?=\s)/i;
/** The part of a reference in brackets that names the quotation's own passage: all of it, or what is before a cross-reference mark (H-4). */
function sourcePart(bracket: string): string {
  const m = CROSS_REFERENCE_MARK.exec(bracket);
  return m ? bracket.slice(0, m.index) : bracket;
}
/** Every stretch of a text that is a cross-reference in brackets, from its mark to the closing bracket (H-4). */
function crossReferenceSpans(text: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  if (!/\b(?:see\s+also|cf|cp|compare|contrast)\b/i.test(text)) return out;
  for (const b of text.matchAll(/\([^()]{0,200}\)/g)) {
    const m = CROSS_REFERENCE_MARK.exec(b[0]);
    if (m) out.push({ from: b.index! + m.index, to: b.index! + b[0].length });
  }
  return out;
}

/** A change to a text: [from, to) becomes `text`. */
interface Edit {
  from: number;
  to: number;
  text: string;
}
/** The text with these changes made (none overlapping), in one pass. */
function applyEdits(text: string, edits: Edit[]): string {
  let out = "";
  let at = 0;
  for (const e of [...edits].sort((a, b) => a.from - b.from)) {
    out += text.slice(at, e.from) + e.text;
    at = e.to;
  }
  return out + text.slice(at);
}
/** Where a place in the text before these changes is after them (a change ending at or before it moves it). */
function placeAfter(pos: number, edits: Edit[]): number {
  return edits.reduce((p, e) => (e.to <= pos ? p + e.text.length - (e.to - e.from) : p), pos);
}

/**
 * Puts a reference right after a quotation at [start, end): replacing a reference in brackets already there ("(Romans
 * 10:13)", "(10:13)", "(v. 13)"), or added; a full stop at the end of the quotation then follows the reference. As the
 * change to make, which ends where the quotation and its reference end.
 */
function referenceEdit(text: string, start: number, end: number, ref: string): Edit {
  const after = text.slice(end);
  const bracket = ADJACENT_REFERENCE.exec(after) ?? BARE_VERSE_AFTER.exec(after);
  // Phase 5 set 7 round two, H-4: a cross-reference in the bracket stays. The reference takes the place of the passage
  // named before it ("(John 14:1; see also …)"), or, when the bracket is only a cross-reference, goes before it.
  const cross = bracket ? CROSS_REFERENCE_MARK.exec(bracket[0]) : null;
  if (bracket && !cross) return { from: end, to: end + bracket[0].length, text: ` (${ref})` };
  if (bracket && cross && writtenReferences(bracket[0].slice(0, cross.index)).length) return { from: end, to: end + cross.index, text: ` (${ref}; ` };
  const span = text.slice(start, end);
  // Phase 5 review of 9f745a0b, TR-13 and WR-22: a quotation's own "?" or "!" is part of its words (John 5:6, “Do you
  // want to get well?”) and stays inside its marks; only a full stop moves after the reference. A stop follows the
  // reference only where a new sentence begins (a capital, a quotation mark, a line break or the end), never before
  // the rest of the same sentence ('"Who do you say I am?" (Matthew 16:15) and Peter answers…').
  const stop = /([.!?]+)(["”’'»」』]+)$/.exec(span);
  if (stop && /^\s*(?:$|\n|[\p{Lu}"“‘«])/u.test(after)) {
    return { from: start, to: end, text: stop[1] === "." ? `${span.slice(0, stop.index)}${stop[2]} (${ref}).` : `${span} (${ref}).` };
  }
  return { from: end, to: end, text: ` (${ref})` };
}
/** referenceEdit made: the text, and where the quotation and its reference end. */
function withReference(text: string, start: number, end: number, ref: string): { text: string; end: number; edit: Edit } {
  const e = referenceEdit(text, start, end, ref);
  return { text: applyEdits(text, [e]), end: e.from + e.text.length, edit: e };
}

/**
 * Where quoted words that aren't the passage named beside them are exact BSB wording: a verse within two of it, or a
 * run over the end of a range (C3 in Phase 5's Stage B analysis: such quotations were removed), with the passage it is
 * next to; then one to three verses of a passage written in the prose of their sentence (`prose`: for words with
 * another in brackets after them, Phase 5 review of 9f745a0b, FA-14); when allowed, one to three verses of another
 * passage given of a book named (FA-10: "Jesus said, '…' (John 3:16)" was given Romans 6:23 for Paul's words). Never
 * for a common phrase (WR-8). Whether the reference found can be given them is placeExact's to say.
 */
function exactNearby(inner: string, named: ScriptureRef[], searchGiven: boolean, c: ProseContext, prose: ScriptureRef[] = []): { run: ScriptureRef; near?: ScriptureRef } | null {
  if (commonPhrase(inner)) return null;
  for (const ref of named) {
    const run = exactRun(inner, aroundRef(ref, c.deps));
    if (run) return { run, near: ref };
  }
  for (const ref of prose) {
    const run = exactRun(inner, versesOfRef(ref, c.deps, 200));
    if (run) return { run };
  }
  if (!searchGiven) return null;
  const books = new Set(named.map((r) => r.bookId));
  const given = [...c.passages.entries()]
    .map(([r, t]) => ({ ref: parse(r), t }))
    .filter((g): g is { ref: ScriptureRef; t: string } => g.ref !== null && books.has(g.ref.bookId));
  for (const g of given) {
    if (!quoteMatches(inner, g.t)) continue;
    const run = exactRun(inner, versesOfRef(g.ref, c.deps, 200));
    if (run) return { run };
  }
  return null;
}

/** The real references written in a piece of text: as written, formatted, and parsed. */
type Written = { raw: string; label: string; ref: ScriptureRef };
/** References found in recent texts (a sentence is read once for all its quotations; TR-11). Never changed by callers. */
const WRITTEN = new Map<string, Written[]>();
function writtenReferences(text: string): Written[] {
  let found = WRITTEN.get(text);
  if (!found) {
    found = findReferences(normalizeReferenceText(text))
      .filter((r): r is { raw: string; ref: ScriptureRef } => Boolean(r.ref))
      .map((r) => ({ raw: r.raw, label: formatReference(r.ref), ref: r.ref }));
    if (WRITTEN.size >= 256) WRITTEN.clear();
    WRITTEN.set(text, found);
  }
  return found;
}

/**
 * How many times each reference is written in a piece of text, by its formatted label, in whatever form ("Second
 * Timothy 3:16" and "(2 Timothy 3:16)"; "Jn 3:16" and "John 3:16"). writtenReferences keeps the first of each, so a
 * place written in another form than that one and the label can't be found (Phase 5 review of 9f745a0b, WR-7: such a
 * mention must still be known of, so a repair that can't put it right is refused). Each round finds each reference
 * left, in the form it is first written in, and counts and blanks every place it is written in that form.
 *
 * Phase 5 set 7 round two, H-8: a round blanked only the first place of each, so a sentence writing one reference 300
 * times was read 300 times (1.8 s for one 6,000-character sentence with failing quotations, read again after each
 * one). Now there is one round per form a reference is written in, plus one; the first is the reading writtenReferences
 * made of the same text, and a round is skipped when nothing shaped like a reference ("Name 1") is left.
 */
const COUNTS = new Map<string, Map<string, number>>();
/** A book's name, or a word, then a number: nothing shorter is a reference (findReferences). */
const COULD_BE_REFERENCE = /[A-Za-z]\.?\s+\d/;
function referenceCounts(text: string): Map<string, number> {
  let counts = COUNTS.get(text);
  if (counts) return counts;
  counts = new Map<string, number>();
  const normal = normalizeReferenceText(text);
  let t = normal.replace(/\s+/g, " ");
  for (let round = 0; round < 200; round++) {
    const blanks: [number, number][] = [];
    // writtenReferences read the same words only where no run of spaces was made one.
    const found: { raw: string; ref: ScriptureRef | null }[] = round === 0 && t === normal ? writtenReferences(text) : findReferences(t);
    const places = placesOf(t, found.filter((r) => r.ref).map((r) => r.raw), 0, t.length);
    for (const r of found) {
      if (!r.ref) continue;
      const label = formatReference(r.ref);
      let n = 0;
      // A bare chapter 1 to 3 is a reference only where no numbered book follows ("Revelation 1" is none in "Revelation 1
      // John 3:16"): such a place counts only where findReferences reads it as that reference.
      const bare = /\s[1-3]$/.test(r.raw);
      for (let i = referenceAt(t, r.raw, 0, t.length, places); i >= 0; i = referenceAt(t, r.raw, i + r.raw.length, t.length, places)) {
        if (bare && findReferences(t.slice(i, i + r.raw.length + 40))[0]?.raw !== r.raw) continue;
        blanks.push([i, i + r.raw.length]);
        n++;
      }
      // Not found as a whole reference ("John 3:16" read in "First John 3:16"): its first place, as before.
      const at = n ? -1 : t.indexOf(r.raw);
      if (at >= 0) blanks.push([at, at + r.raw.length]);
      counts.set(label, (counts.get(label) ?? 0) + Math.max(1, n));
    }
    if (!blanks.length) break;
    blanks.sort((a, b) => a[0] - b[0]);
    let blanked = "";
    let from = 0;
    for (const [a, b] of blanks) {
      if (b <= from) continue;
      const start = Math.max(a, from);
      blanked += t.slice(from, start) + " ".repeat(b - start);
      from = b;
    }
    t = blanked + t.slice(from);
    if (!COULD_BE_REFERENCE.test(t)) break;
  }
  if (COUNTS.size >= 256) COUNTS.clear();
  COUNTS.set(text, counts);
  return counts;
}

/** Whether more of a reference follows at `at`: a digit, or a dash or colon and a digit ("John 3:1" in "John 3:16–18"). */
function runsOn(text: string, at: number): boolean {
  if (/\d/.test(text[at] ?? "")) return true;
  let i = at;
  while (i < text.length && /\s/.test(text[i]!)) i++;
  if (!"-–—:".includes(text[i] ?? "x")) return false;
  for (i++; i < text.length && /\s/.test(text[i]!); ) i++;
  return /\d/.test(text[i] ?? "");
}

/**
 * Where a reference is written in [from, to) of the text, as a whole reference (not part of a longer one); -1 if not.
 * Only the characters next to each place are read (TR-11: the whole text before it was read for each reference).
 */
function referenceAt(text: string, written: string, from: number, to: number, places?: Places): number {
  const at = places?.get(written);
  if (at) {
    for (let k = lowerBound(at, (i) => i, from); k < at.length && at[k]! + written.length <= to; k++) if (wholeReferenceAt(text, written, at[k]!)) return at[k]!;
    return -1;
  }
  for (let i = text.indexOf(written, from); i >= 0 && i + written.length <= to; i = text.indexOf(written, i + 1)) {
    if (!wordBefore(text, i) && wholeReferenceAt(text, written, i)) return i;
  }
  return -1;
}
/** A letter or digit straight before a place: what is written there is part of a longer word. */
const wordBefore = (text: string, i: number) => /[\p{L}\p{N}]$/u.test(text.slice(Math.max(0, i - 2), i));
/** Whether a reference written at a place with no letter or digit straight before it is written there whole. */
function wholeReferenceAt(text: string, written: string, i: number): boolean {
  if (runsOn(text, i + written.length)) return false;
  // Phase 5 review of 9f745a0b, TR-6 and WR-6: "John 3:16" is not written in "1 John 3:16" or "First John 3:16" (the
  // widening repair changed 1 John's reference, and recorded a change to John's it hadn't made).
  return !(/^\p{L}/u.test(written) && BOOK_NUMBER_BEFORE.test(text.slice(Math.max(0, i - 8), i)));
}
/**
 * Every place in [from, to) of the text where each of these forms is written with no letter or digit straight before
 * it, in order, found in one pass: referenceAt reads them there instead of searching the text again for each reference
 * (TR-11: the places of every reference in a sentence of hundreds were each searched for to its end).
 */
type Places = Map<string, number[]>;
function placesOf(text: string, forms: Iterable<string>, from: number, to: number): Places {
  const places: Places = new Map();
  const lengths = new Map<string, number[]>();
  for (const f of forms) {
    if (!f || places.has(f)) continue;
    places.set(f, []);
    const l = lengths.get(f[0]!);
    if (!l) lengths.set(f[0]!, [f.length]);
    else if (!l.includes(f.length)) l.push(f.length);
  }
  for (let i = from; i < to; i++) {
    const l = lengths.get(text[i]!);
    if (!l) continue;
    for (const n of l) {
      if (i + n > to) continue;
      const at = places.get(text.slice(i, i + n));
      if (at && !wordBefore(text, i)) at.push(i);
    }
  }
  return places;
}
/** A book's number or ordinal straight before a place: "1 ", "II ", "First " (not a verse: "Romans 8:1 John…"). */
const BOOK_NUMBER_BEFORE = /(?:^|[\s(\[“"‘'—–-])(?:[1-3]|I{1,3}|[1-3](?:st|nd|rd)|first|second|third)\s+$/iu;

/** Quoted spans of any length, with both kinds of mark (start, end exclusive), in order. */
function allQuotedSpansAt(raw: string): { start: number; end: number }[] {
  return rememberedSpans("all", raw, () => {
    const text = normalizeQuotes(raw);
    const out = quotePairs(raw).map(({ start, end }) => ({ start, end: end + 1 }));
    for (const m of text.matchAll(singleQuoted(1, 1000))) out.push({ start: m.index!, end: m.index! + m[0].length });
    return out.sort((a, b) => a.start - b.start);
  });
}

/** What ties a reference to the quotation straight after it: "John 6:53 (", "Romans 10:4 says, ", "Psalm 23:1: ". */
const LEADS_INTO_QUOTE = /^\s*(?:(?:says?|said|writes?|wrote|reads?|records?|puts\s+it|declares?|adds?)\s*)?[(:,—–-]?\s*$/i;

/**
 * What joins a quotation to the one before it (and its reference in brackets), offering both as the same passage: ",",
 * "and", ", and", "or" (Phase 5 review of 9f745a0b, FA-9).
 */
const JOINED_QUOTE = /^\s*(?:,\s*(?:(?:and|or)\s+)?|(?:and|or)\s+)$/i;

/**
 * The references a quotation at [start, end) is offered as: those in brackets right after it, or else each one in its
 * sentence that isn't another quotation's (in brackets right after that one, or written straight before it). Phase 5
 * replay: in "the force of "This is My body" and … John 6:53–58 ("unless you eat…")", Jesus' words at the Last Supper
 * were checked as John 6 and removed. With none of its own, a quotation joined to the one before it by "and" or a comma
 * is offered as that one's passage (Phase 5 review of 9f745a0b, FA-9: in 'Romans 5:8 says, "…," and "For God so loved
 * the world…"', John 3:16's words passed as words of any passage given).
 */
function ownReferences(text: string, start: number, end: number, around: { from: number; to: number }): Written[] {
  const ties = referenceTies(text, around);
  return quoteReferences(text, ties, selfIndex(ties, start, end), end).refs;
}

/** A mention of a reference in a sentence: where it is written (-1 when its place can't be found) and what holds it. */
interface Mention {
  w: Written;
  at: number;
  end: number;
  /** Inside quotation marks. */
  inQuote: boolean;
  /** The quotation in whose brackets it stands, or -1. */
  inBracketOf: number;
  /** The quotation it is written straight before (LEADS_INTO_QUOTE), or -1. */
  leadsInto: number;
  /** Phase 5 set 7 round two, H-4: after a cross-reference mark in brackets ("(see also …)"): no quotation's passage. */
  cross: boolean;
  /** setApart, once worked out. */
  apart?: boolean;
}

let lastTies: {
  text: string;
  from: number;
  to: number;
  quotes: Spans;
  /** `cross`: written only as a cross-reference (H-4). */
  refs: { w: Written; inBracketOf: number[]; leadsInto: number; cross: boolean }[];
  /** Every place a reference is written in the sentence, in order (G3). */
  mentions: Mention[];
  /** Each quotation's references, once worked out (quoteReferences). */
  own: ({ refs: Written[]; inherited: boolean } | undefined)[];
  /** tiedTo's index of `refs`, once worked out. */
  tied?: { free: number[]; of: Map<number, number[]> };
} | null = null;
/**
 * The references in a sentence, each with the quotations it belongs to: the one in whose bracket it stands, or the one
 * it is written straight before (LEADS_INTO_QUOTE). Worked out once for all the quotations of a sentence (Phase 5
 * review of 9f745a0b, TR-11: it was worked out again for every quotation, reading the sentence for every reference).
 * Only the first quotation after a reference can be the one it leads into: any later one has that one in between.
 * Also every place each reference is written (`mentions`), for putting them all right together (G3).
 */
function referenceTies(text: string, around: { from: number; to: number }): NonNullable<typeof lastTies> {
  if (lastTies && lastTies.text === text && lastTies.from === around.from && lastTies.to === around.to) return lastTies;
  // A quotation removed earlier still holds the references written for it (Phase 5 review of 9f745a0b, TR-11: they
  // became references of every later quotation in the sentence, which was then read against all of them).
  const removed: Spans = [];
  for (let i = text.indexOf(REMOVED_QUOTATION, around.from); i >= 0 && i + REMOVED_QUOTATION.length <= around.to; i = text.indexOf(REMOVED_QUOTATION, i + 1)) {
    removed.push({ start: i, end: i + REMOVED_QUOTATION.length });
  }
  const quotes = [...allQuotedSpansAt(text).filter((q) => q.start >= around.from && q.end <= around.to), ...removed].sort((a, b) => a.start - b.start);
  // The reference in brackets after each quotation, in order of place, and the longest: a reference is looked up in
  // them, and the quotation after it found, by binary search (TR-11: each reference was compared with every quotation).
  const brackets = quotes
    .map((q, k) => ({ k, from: q.end, to: q.end + (ADJACENT_REFERENCE.exec(text.slice(q.end))?.[0].length ?? 0) }))
    .filter((b) => b.to > b.from)
    .sort((a, b) => a.from - b.from);
  const longest = brackets.reduce((m, b) => Math.max(m, b.to - b.from), 0);
  const bracketsAt = (i: number) => {
    const out: number[] = [];
    for (let j = lowerBound(brackets, (b) => b.from, i + 1) - 1; j >= 0 && brackets[j]!.from > i - longest; j--) if (i < brackets[j]!.to) out.push(brackets[j]!.k);
    return out.sort((a, b) => a - b);
  };
  const leadsAt = (after: number) => {
    const next = lowerBound(quotes, (q) => q.start, after);
    return next < quotes.length && LEADS_INTO_QUOTE.test(text.slice(after, quotes[next]!.start)) ? next : -1;
  };
  const placeOf = new Map<string, number>();
  const written = writtenReferences(text.slice(around.from, around.to));
  const places = placesOf(text, written.flatMap((w) => [w.raw, w.label]), around.from, around.to);
  const place = (s: string) => placeOf.get(s) ?? placeOf.set(s, referenceAt(text, s, around.from, around.to, places)).get(s)!;
  // H-4: the stretches of the sentence that are cross-references in brackets.
  const crossSpans = crossReferenceSpans(text.slice(around.from, around.to)).map((s) => ({ from: s.from + around.from, to: s.to + around.from }));
  const inCross = (i: number) => crossSpans.some((s) => s.from <= i && i < s.to);
  const mentions: Mention[] = [];
  const crossOnly = new Set<Written>();
  for (const w of written) {
    const at = new Set<number>();
    let free = false;
    for (const form of new Set([w.raw, w.label])) {
      for (let i = referenceAt(text, form, around.from, around.to, places); i >= 0; i = referenceAt(text, form, i + form.length, around.to, places)) {
        if (at.has(i)) continue;
        at.add(i);
        const q = lowerBound(quotes, (s) => s.start, i + 1) - 1;
        const cross = inCross(i);
        free ||= !cross;
        mentions.push({ w, at: i, end: i + form.length, inQuote: q >= 0 && quotes[q]!.end >= i + form.length, inBracketOf: bracketsAt(i)[0] ?? -1, leadsInto: leadsAt(i + form.length), cross });
      }
    }
    // Places written in another form, not found: known of, but not where (WR-7).
    if (at.size < (referenceCounts(text.slice(around.from, around.to)).get(w.label) ?? 1)) {
      mentions.push({ w, at: -1, end: -1, inQuote: false, inBracketOf: -1, leadsInto: -1, cross: false });
      free = true;
    }
    if (!free) crossOnly.add(w);
  }
  mentions.sort((a, b) => a.at - b.at);
  const refs = written.map((w) => {
    const cross = crossOnly.has(w);
    const i = place(w.raw) >= 0 ? place(w.raw) : place(w.label);
    if (i < 0) return { w, inBracketOf: [], leadsInto: -1, cross };
    const after = i + (text.startsWith(w.raw, i) ? w.raw.length : w.label.length);
    return { w, inBracketOf: bracketsAt(i), leadsInto: leadsAt(after), cross };
  });
  lastTies = { text, from: around.from, to: around.to, quotes, refs, mentions, own: [] };
  return lastTies;
}

/** The place of the quotation at [start, end) among a sentence's quotations (referenceTies), or -1. */
function selfIndex(ties: NonNullable<typeof lastTies>, start: number, end: number): number {
  for (let k = lowerBound(ties.quotes, (q) => q.start, start); ties.quotes[k]?.start === start; k++) if (ties.quotes[k]!.end === end) return k;
  return -1;
}

/** The reference in brackets right after a quotation ending at `end` (a verse number alone included), with its references. */
function bracketAfter(text: string, end: number): { to: number; refs: Written[] } | null {
  const rest = text.slice(end);
  const full = ADJACENT_REFERENCE.exec(rest);
  // Phase 5 set 7 round two, H-4: only the passages named before a cross-reference mark; a bracket that is only a
  // cross-reference is none of the quotation's.
  const own = full ? writtenReferences(sourcePart(full[0])) : [];
  if (full && (own.length || !CROSS_REFERENCE_MARK.test(full[0]))) return { to: end + full[0].length, refs: own };
  if (full) return null;
  const bare = BARE_VERSE_AFTER.exec(rest);
  return bare ? { to: end + bare[0].length, refs: [] } : null;
}

/**
 * Whether quotation k is joined to the one before it, after that one's reference in brackets (JOINED_QUOTE), or by a
 * space alone after a comma inside that one's marks ('"…for us in this," "For God…"').
 */
function joinedToPrevious(text: string, ties: NonNullable<typeof lastTies>, k: number): boolean {
  if (k <= 0 || k >= ties.quotes.length) return false;
  const prev = ties.quotes[k - 1]!;
  const from = prev.end + (ADJACENT_REFERENCE.exec(text.slice(prev.end))?.[0].length ?? 0);
  const gap = text.slice(from, ties.quotes[k]!.start);
  if (from > ties.quotes[k]!.start) return false;
  return JOINED_QUOTE.test(gap) || (/^\s+$/.test(gap) && from === prev.end && /[,;]\s*["”’']?$/.test(text.slice(prev.start, prev.end)));
}

/**
 * The references of quotation k (ending at `end`): ownReferences, and whether they are another quotation's it is joined
 * to (FA-9). Each is kept on the sentence's ties once worked out, so a long run of joined quotations is read once.
 */
function quoteReferences(text: string, ties: NonNullable<typeof lastTies>, k: number, end: number): { refs: Written[]; inherited: boolean } {
  const direct = (j: number, e: number): Written[] => {
    const bracket = ADJACENT_REFERENCE.exec(text.slice(e));
    // Phase 5 set 7 round two, H-4: a cross-reference ("(see also …)") is not the quotation's passage.
    const inBracket = bracket ? writtenReferences(sourcePart(bracket[0])) : [];
    if (inBracket.length) return inBracket;
    return tiedTo(ties, j);
  };
  if (k < 0) return { refs: direct(k, end), inherited: false };
  // Back along quotations joined to the one before them, with none of their own (each worked out once).
  const chain: number[] = [];
  let found: Written[] = [];
  let source = k;
  for (let j = k; ; j--) {
    const kept = ties.own[j];
    if (kept) {
      found = kept.refs;
      source = j;
      break;
    }
    chain.push(j);
    found = direct(j, ties.quotes[j]!.end);
    source = j;
    if (found.length || !joinedToPrevious(text, ties, j)) break;
  }
  for (const j of chain) ties.own[j] = { refs: found, inherited: found.length > 0 && j !== source };
  return ties.own[k]!;
}

/**
 * The sentence's references that can be quotation j's, in order: every one that isn't a cross-reference, stands in no
 * other quotation's brackets and leads into no other quotation. Each reference is sorted once into those free of every
 * quotation and those of one quotation only, so a quotation reads its own and the free ones, not every reference in the
 * sentence (TR-11: a sentence of hundreds of quotations and references was read once for each quotation).
 */
function tiedTo(ties: NonNullable<typeof lastTies>, j: number): Written[] {
  if (!ties.tied) {
    const tied = { free: [] as number[], of: new Map<number, number[]>() };
    ties.refs.forEach((r, i) => {
      if (r.cross) return;
      // The one quotation it can be of: that of its brackets (all of them the same one), else the one it leads into.
      const q = r.inBracketOf.length ? r.inBracketOf[0]! : r.leadsInto;
      if (q < 0) tied.free.push(i);
      else if (r.inBracketOf.every((b) => b === q) && (r.leadsInto < 0 || r.leadsInto === q)) {
        const list = tied.of.get(q);
        if (list) list.push(i);
        else tied.of.set(q, [i]);
      }
    });
    ties.tied = tied;
  }
  const { free } = ties.tied;
  const own = ties.tied.of.get(j) ?? [];
  const out: Written[] = [];
  for (let a = 0, b = 0; a < free.length || b < own.length; ) out.push(ties.refs[b >= own.length || (a < free.length && free[a]! < own[b]!) ? free[a++]! : own[b++]!]!.w);
  return out;
}

/** Words of speaking or writing that tie a reference to the quotation after them ("John 3:16 says", "Paul adds that"). */
const TIE_WORD = new RegExp(`^(?:${SAYING}|adds?|added|reads?|states?|stated)$`, "i");

/**
 * Whether the words between a reference and the quotation after it offer the quotation as that passage (G3): as
 * LEADS_INTO_QUOTE; or, with no other punctuation, four words at most before a colon ("Romans 10:12 is clear:"), or a
 * verb of saying with at most three words before it and four after ("In John 3:16 Jesus says", "Ephesians 2:8 says
 * salvation is"); the same after ", where" or ", in which" ("John 3:16, where Jesus says,"), or after the comma of
 * "In John 3:16, Jesus says". Not "Unlike John 3:16, which promises life, Jesus warns that", nor "John 3:16 goes on,".
 */
function tiedGap(gap: string, before: string): boolean {
  if (LEADS_INTO_QUOTE.test(gap)) return true;
  let rest = gap;
  let afterComma = false;
  const where = /^\s*,\s*(?:where|in\s+which|when)\s+/i.exec(rest);
  if (where) {
    rest = rest.slice(where[0].length);
    afterComma = true;
  } else if (/^\s*,/.test(rest) && /\b(?:in|according\s+to|as|at)\s+$/i.test(before)) {
    rest = rest.replace(/^\s*,/, "");
    afterComma = true;
  }
  const body = rest.replace(/[\s,:]+$/, "").trim();
  if (!body || !/^[\p{L}\p{N}\s’'-]+$/u.test(body)) return false;
  const words = body.split(/\s+/);
  if (!afterComma && /:\s*$/.test(rest) && words.length <= 4) return true;
  const v = words.findIndex((w) => TIE_WORD.test(w));
  return v >= 0 && v <= 3 && words.length - 1 - v <= 4;
}

/**
 * The references written in the prose for the quotation at [start, end) (G3): the nearest one before it, when the words
 * between tie it to the quotation (tiedGap); and the first after it and its reference in brackets, when only "in" or
 * "from" comes between ('"…" in John 3:16'). With none, and no reference in brackets of its own, those of the quotation
 * it is joined to (FA-9).
 */
function tiedMentions(text: string, ties: NonNullable<typeof lastTies>, k: number, start: number, end: number, around: { from: number; to: number }): Mention[] {
  const free = (m: Mention) => m.at >= 0 && !m.inQuote && m.inBracketOf < 0 && !m.cross;
  for (let j = k, s = start, e = end; ; ) {
    const out: Mention[] = [];
    const bEnd = bracketAfter(text, e)?.to ?? e;
    // Nothing but words between: not another quotation. One set apart ("After John 3:16 Jesus adds that") only when
    // it leads straight into them.
    const prevEnd = j > 0 ? ties.quotes[j - 1]!.end : around.from;
    const before = ties.mentions.filter((m) => free(m) && m.end <= s).at(-1);
    const gap = before ? text.slice(before.end, s) : "";
    if (before && before.at >= prevEnd && (LEADS_INTO_QUOTE.test(gap) || (!setApart(text, before, around) && tiedGap(gap, text.slice(Math.max(around.from, before.at - 40), before.at))))) out.push(before);
    const after = ties.mentions.find((m) => free(m) && m.at >= bEnd);
    if (after && !setApart(text, after, around) && /^\s*,?\s*(?:in|from)\s+$/i.test(text.slice(bEnd, after.at))) out.push(after);
    if (out.length || bEnd > e || j <= 0 || !joinedToPrevious(text, ties, j)) return out;
    j--;
    s = ties.quotes[j]!.start;
    e = ties.quotes[j]!.end;
  }
}

/** What sets a reference apart from the quotation in its sentence, before it ("Unlike John 3:16,", "Compare… with"), or after it ("John 3:16 is followed by", "John 3:16 goes on,"). */
const APART_BEFORE = /\b(?:unlike|compare[sd]?|compared\s+(?:to|with)|in\s+contrast\s+(?:to|with)|contrast(?:s|ed|ing)?\s+(?:to|with)|rather\s+than|instead\s+of|as\s+opposed\s+to|after|before|following|beyond|besides|like|while|whereas)\s+(?:(?:the|in|with|to|of)\s+)?$/i;
const APART_AFTER = /^\s*(?:,\s*)?(?:is\s+followed\s+by|goes\s+on|went\s+on|continues|continued|leads\s+(?:in)?to|then\b|is\s+preceded\s+by|comes\s+(?:before|after)|precedes|follows)\b/i;
/**
 * Whether a mention is set apart from the quotations in its sentence (APART_BEFORE, APART_AFTER); never when its place
 * is unknown. Still the reference of a quotation it leads straight into ("Compare John 3:36: '…'").
 */
function setApart(text: string, m: Mention, around: { from: number; to: number }): boolean {
  m.apart ??= m.at >= 0 && (APART_BEFORE.test(text.slice(Math.max(around.from, m.at - 40), m.at)) || APART_AFTER.test(text.slice(m.end, Math.min(around.to, m.end + 60))));
  return m.apart;
}

/** Names standing for one speaker: Jesus, Christ, the Lord and the (Holy) Spirit as God; Simon and Cephas as Peter. */
const DIVINE_NAMES = new Set(["god", "jesus", "christ", "messiah", "lord", "spirit", "holy", "almighty"]);
const SAME_SPEAKER: Record<string, string> = { simon: "peter", cephas: "peter" };
/** Capitalised words that name no one: words that start a sentence, Scripture itself, and the BSB's pronouns for God. */
const NOT_NAMES = new Set(
  "scripture scriptures bible gospel gospels verse verses passage passages text word law the a an and but or nor so then now when while after before as because since though although if in on at of to for from with by into upon unto instead therefore again also yet still even meanwhile likewise moreover furthermore truly behold look here there this that these those what who whom whose which why how where o oh lo his him her hers them their theirs me my mine us our ours your yours himself herself themselves itself its one myself yourself yourselves ourselves immediately suddenly later afterward afterwards finally soon early indeed surely certainly perhaps nevertheless nonetheless however thus hence accordingly consequently otherwise once twice first second third next last lastly listen see hear come go woe blessed amen hallelujah yes no not all everyone someone anyone many some both each every whoever whatever everything nothing today tomorrow yesterday tonight".split(" "),
);
/**
 * People named by what they are ("the tax collector"). Not "voice": a voice from heaven is God's, and would set "God
 * said" against the verse.
 */
const ROLES = new Set(
  "pharisee collector woman man crowd disciple servant king queen angel jailer centurion soldier priest scribe son father mother brother sister wife husband master ruler governor people prophet apostle elder leader lawyer expert sadducee thief criminal official guard girl boy child".split(" "),
);
const ROLE_PLURALS: Record<string, string> = { women: "woman", men: "man", children: "child" };
/** A word for what someone is, in the singular ("Pharisees" -> "pharisee"), or null. */
function roleOf(lower: string): string | null {
  if (ROLES.has(lower)) return lower;
  // (ownEntry: the model's word, such as "constructor", is a plural of no role; see own-entry.ts.)
  const plural = ownEntry(ROLE_PLURALS, lower);
  if (plural) return plural;
  return lower.endsWith("s") && ROLES.has(lower.slice(0, -1)) ? lower.slice(0, -1) : null;
}
/** Words for speaking whose subject is the speaker of the words after them (not of words written down or recorded). */
const SPEECH_VERB = /^(?:says?|said|saying|declares?|declared|tells?|told|teach(?:es)?|taught|promises?|promised|commands?|commanded|warns?|warned|answers?|answered|repl(?:y|ies|ied)|asks?|asked|prays?|prayed|cr(?:y|ies|ied)|calls?|called|reminds?|reminded|insists?|insisted|explains?|explained|sings?|sang|exhorts?|exhorted|urges?|urged|instructs?|instructed|assures?|assured|proclaims?|proclaimed|announces?|announced|speaks?|spoke|responds?|responded|adds?|added|states?|stated|exclaims?|exclaimed|shouts?|shouted|boasts?|boasted|confesses?|confessed|inquired)$/i;
/** A word that makes the one after it a noun ("the promise", "his answer"). */
const BEFORE_NOUN_WORD = /^(?:the|a|an|this|that|his|her|their|its|our|your|my|whose)$/i;
/** "The tax collector's words, ": the speaker of words named as theirs. */
const THEIR_WORDS = /((?:[\p{L}’'-]+\s+){0,3}[\p{L}’'-]+?)[’'](?:s)?\s+(?:own\s+)?(?:words|prayer|question|answer|reply|confession|boast|cry|warning|promise|command|teaching)\b[^"“”]{0,40}$/u;

/**
 * The people a clause names, in order ("Simon Peter", "the tax collector"), with null for each it names by a pronoun
 * ("he"). "He" with a capital inside a sentence is God's, as the BSB writes it ("At the ninth hour He cried");
 * `startsSentence`: whether the clause begins a sentence, where "He" has a capital whoever it is.
 */
function speakersIn(clause: string, startsSentence = true): (string | null)[] {
  const words = [...clause.matchAll(/[\p{L}’'-]+|\d+/gu)].map((m) => m[0]);
  const out: (string | null)[] = [];
  for (const [k, raw] of words.entries()) {
    if (/^\d/.test(raw)) continue;
    const word = raw.replace(/[’']s?$/u, "");
    const lower = word.toLowerCase();
    if (/^(?:he|she|they|we|i|you|it)$/.test(lower)) {
      out.push(word === "He" && (k > 0 || !startsSentence) ? "god" : null);
      continue;
    }
    // A book named in a reference ("Ephesians 2:8") is no speaker.
    if (/^\d/.test(words[k + 1] ?? "")) continue;
    const role = roleOf(lower);
    if (role || (/^\p{Lu}/u.test(word) && !NOT_NAMES.has(lower))) {
      const name = role ?? lower;
      out.push(DIVINE_NAMES.has(name) ? "god" : (ownEntry(SAME_SPEAKER, name) ?? name));
    }
  }
  return out;
}

/** The people a clause names ("Simon Peter", "the tax collector"); null when it names one by a pronoun ("he"). */
function namesIn(clause: string): Set<string> | null {
  const found = speakersIn(clause);
  return found.includes(null) ? null : new Set(found.filter((n): n is string => n !== null));
}

/**
 * Who `text` last made the subject of a sentence ("But the tax collector stood at a distance… Instead,"): the first
 * person named in the last sentence that names anyone; null when a pronoun comes first, or no one is named.
 */
function subjectBefore(text: string): Set<string> | null {
  const sentences = text.split(/[.!?;]/);
  for (let i = sentences.length - 1; i >= 0; i--) {
    const first = speakersIn(sentences[i]!)[0];
    if (first !== undefined) return first === null ? null : new Set([first]);
  }
  return null;
}

/**
 * The speaker of a clause from the names in it (speakersIn): with a pronoun first ("he said"), whoever `earlier`, the
 * text before the clause, made the subject (subjectBefore), or "unresolved" when it doesn't say.
 */
function named(found: (string | null)[], earlier: string): Set<string> | "unresolved" {
  if (found[0] !== null) return new Set(found.filter((n): n is string => n !== null));
  return subjectBefore(earlier) ?? "unresolved";
}

/** Whether `s` ends where a sentence ends (or is empty): a stop, then only spaces and quotation marks. */
function endsSentence(s: string): boolean {
  let i = s.length - 1;
  while (i >= 0 && " \t\n\"“”‘’'".includes(s[i]!)) i--;
  return i < 0 || ".!?".includes(s[i]!);
}

/** The last place in `s` that ends a clause: a stop, a quotation mark or (with `commas`) a comma, semicolon or colon. */
function clauseBreak(s: string, commas: boolean): number {
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i]!;
    if (".!?;“”\"‘".includes(ch)) return i;
    if (ch === "’" && !(/\p{L}/u.test(s[i - 1] ?? "") && /\p{L}/u.test(s[i + 1] ?? ""))) return i;
    if (commas && (ch === "," || (ch === ":" && !/\d/.test(s[i + 1] ?? "")))) return i;
  }
  return -1;
}

/**
 * Who speaks by the verb at [at, verbEnd) of `text`: the names of its clause before it ("Simon Peter answered"), or with
 * nothing before it, after it ('“I am,” said Jesus'); null with nothing to go on. A pronoun before any name is whoever
 * the text before it made the subject (named; `earlier` is the text before `text`): Luke 18:13, "But the tax collector
 * stood at a distance… Instead, he beat his breast and said".
 */
function speakerOf(text: string, at: number, verbEnd: number, earlier = ""): Set<string> | "unresolved" | null {
  const before = text.slice(Math.max(0, at - 200), at);
  let cut = clauseBreak(before, true);
  if (!before.slice(cut + 1).trim()) cut = clauseBreak(before, false);
  const clause = before.slice(cut + 1);
  const prior = earlier + before.slice(0, cut + 1);
  if (clause.trim()) return named(speakersIn(clause, endsSentence(prior)), prior);
  const after = text.slice(verbEnd, verbEnd + 60);
  const stop = after.search(/[,;:.!?“”"‘]/);
  return namesIn(stop < 0 ? after : after.slice(0, stop));
}

/**
 * Who speaks the words in a verse: the speaker named before the quotation mark they open after (Matthew 26:33, 'Peter
 * said to Him, “Even if all fall away…'); null when they aren't in speech marks within the verse.
 */
function verseSpeaker(inner: string, run: ScriptureRef, c: ProseContext): Set<string> | null {
  const pre = verseBefore(inner, run, c);
  if (pre === null) return null;
  // The innermost quotation mark still open where the words begin.
  const open: { i: number; double: boolean }[] = [];
  for (let i = 0; i < pre.length; i++) {
    const ch = pre[i]!;
    if (ch === "“" || ch === "‘") open.push({ i, double: ch === "“" });
    else if (ch === "”") {
      while (open.length && !open.at(-1)!.double) open.pop();
      open.pop();
    } else if (ch === "’" && open.at(-1)?.double === false && !(/\p{L}/u.test(pre[i - 1] ?? "") && /\p{L}/u.test(pre[i + 1] ?? ""))) open.pop();
  }
  const mark = open.at(-1)?.i;
  if (mark === undefined) return null;
  const speaker = speechIntroSpeaker(pre.slice(0, mark));
  return speaker === "unresolved" ? null : speaker;
}

/** The text of the first verse of `run` before the quotation's first words, or null when they aren't found in it. */
function verseBefore(inner: string, run: ScriptureRef, c: ProseContext): string | null {
  const verses = versesOfRef(run, c.deps, 3);
  const first = partsOf(inner)[0];
  if (!verses.length || !first?.length) return null;
  const tokens = verses.flatMap((v, n) => [...v.text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}’']*/gu)].map((m) => ({ n, at: m.index!, w: normalizeWords(m[0]) }))).filter((t) => t.w && !t.w.includes(" "));
  for (let i = 0; i + first.length <= tokens.length && tokens[i]!.n === 0; i++) if (first.every((w, j) => tokens[i + j]!.w === w)) return verses[0]!.text.slice(0, tokens[i]!.at);
  return null;
}

/** The speaker of the last verb of speech in the words before a speech mark ("Jesus replied, "); null without one. */
function speechIntroSpeaker(intro: string): Set<string> | "unresolved" | null {
  const verbs = [...intro.matchAll(/[\p{L}’']+/gu)];
  for (let k = verbs.length - 1; k >= 0; k--) {
    if (!SPEECH_VERB.test(verbs[k]![0]) || BEFORE_NOUN_WORD.test(verbs[k - 1]?.[0] ?? "")) continue;
    return speakerOf(intro, verbs[k]!.index!, verbs[k]!.index! + verbs[k]![0].length);
  }
  return null;
}

/**
 * Who writes a book's own words, outside any speech in it (Phase 5 set 7 round three, H-5): the letters' writers, the
 * Gospels' and the prophets', and the Psalms' by their titles (psalmAuthor). Books not listed have no one named.
 */
const BOOK_WRITERS: Record<string, string> = {
  ROM: "paul", "1CO": "paul", "2CO": "paul", GAL: "paul", EPH: "paul", PHP: "paul", COL: "paul", "1TH": "paul", "2TH": "paul", "1TI": "paul", "2TI": "paul", TIT: "paul", PHM: "paul",
  JAS: "james", "1PE": "peter", "2PE": "peter", JHN: "john", "1JN": "john", "2JN": "john", "3JN": "john", REV: "john", JUD: "jude",
  MAT: "matthew", MRK: "mark", LUK: "luke", ACT: "luke", PRO: "solomon", ECC: "solomon", SNG: "solomon", LAM: "jeremiah", NEH: "nehemiah",
  GEN: "moses", EXO: "moses", LEV: "moses", NUM: "moses", DEU: "moses",
  ISA: "isaiah", JER: "jeremiah", EZK: "ezekiel", DAN: "daniel", HOS: "hosea", JOL: "joel", AMO: "amos", OBA: "obadiah", JON: "jonah", MIC: "micah", NAM: "nahum", HAB: "habakkuk", ZEP: "zephaniah", HAG: "haggai", ZEC: "zechariah", MAL: "malachi",
};
/** A psalm's writer, from its title in its first verse ("A Psalm of David.", "A Maskil of the sons of Korah.", "Of Solomon."). */
const PSALM_TITLE = /^(?:[^.]{0,80}\.\s+){0,3}?(?:[^.]{0,60}\b)?[Oo]f\s+(?:the\s+sons\s+of\s+)?(David|Asaph|Moses|Solomon|Korah|Heman|Ethan)\b[^.]{0,80}\./;

/**
 * Who speaks the words at the start of `inner` in verses `run` (Phase 5 set 7 round three, H-5): the speaker of the
 * speech they are in, read through the chapter from its start (the BSB opens a speech with “ after a verb of speech,
 * marks it again at each new paragraph, and closes it with ”; a speech open when a chapter starts is the one open at the
 * end of the chapter before); outside any speech, the book's writer (BOOK_WRITERS; a prophet's book is also God's
 * words). "unknown" when that can't be said for certain.
 */
function passageSpeaker(inner: string, run: ScriptureRef, c: ProseContext): Set<string> | "unknown" {
  if (run.verseStart === undefined) return "unknown";
  const pre = verseBefore(inner, run, c);
  if (pre === null) return "unknown";
  const state = speechIn(pre, speechThrough(run.bookId, run.chapter, run.verseStart - 1, c, 1));
  if (state.open.length) return state.open.at(-1)!;
  return bookWriter(run, c);
}
/** Who wrote the chapter of `run`: a psalm's by its title, else the book's (BOOK_WRITERS), or "unknown". */
function bookWriter(run: ScriptureRef, c: ProseContext): Set<string> | "unknown" {
  if (run.bookId === "PSA") {
    const title = PSALM_TITLE.exec(c.deps.passageText({ bookId: "PSA", chapter: run.chapter, verseStart: 1 }) ?? "");
    return title ? new Set([title[1]!.toLowerCase()]) : "unknown";
  }
  const writer = BOOK_WRITERS[run.bookId];
  if (!writer) return "unknown";
  return PROPHETIC_BOOKS.has(run.bookId) ? new Set([writer, "god", "prophet"]) : new Set([writer]);
}
/** Words for writing ("Paul writes", "David wrote"): their subject wrote the words, or wrote down another's. */
const WRITING_VERB = /^(?:writes?|wrote|pens?|penned|records?|recorded)$/i;
/**
 * Who the sentence says wrote the quotation at `start` (H-5): the subject of a verb of writing at most six words before
 * it ("David wrote "…" (Psalm 23:1) and"), or null.
 */
function sentenceWriter(text: string, start: number, around: { from: number; to: number }): Set<string> | "unresolved" | null {
  const lead = normalizeQuotes(text.slice(Math.max(around.from, start - 200), start)).replace(/"[^"]*"/g, '""');
  const words = [...lead.matchAll(/[\p{L}’']+/gu)];
  for (let k = words.length - 1; k >= Math.max(0, words.length - 7); k--) {
    if (!WRITING_VERB.test(words[k]![0]) || BEFORE_NOUN_WORD.test(words[k - 1]?.[0] ?? "") || /^(?:is|was|are|were|be|been)$/i.test(words[k - 1]?.[0] ?? "")) continue;
    return speakerOf(lead, words[k]!.index!, words[k]!.index! + words[k]![0].length);
  }
  return null;
}
/**
 * Where a reading of speech marks has got to: the speaker of each speech still open, outermost first ("unknown" for one
 * not known), whether each opened with “ (else ‘), and the words since the last mark (at most 300 characters).
 */
type SpeechState = { open: (Set<string> | "unknown")[]; kinds: boolean[]; tail: string };
const NO_SPEECH: SpeechState = { open: [], kinds: [], tail: "" };
/** The speech state after verses 1 to `last` of a chapter (kept per chapter and verse); `back`: chapters before it to read. */
function speechThrough(bookId: string, chapter: number, last: number, c: ProseContext, back: number): SpeechState {
  return kept(c.deps, `speech ${bookId} ${chapter} ${last} ${back}`, () => {
    let state = NO_SPEECH;
    for (let v = 1; v <= last; v++) {
      const t = c.deps.passageText({ bookId, chapter, verseStart: v });
      if (t === null) break;
      // A chapter that opens with “ goes on with the speech open at the end of the chapter before, if one is.
      if (v === 1 && /^\s*“/.test(t) && back > 0 && chapter > 1) {
        const before = speechThrough(bookId, chapter - 1, 200, c, back - 1);
        if (before.open.length) state = { open: [before.open[0]!], kinds: [true], tail: "" };
      }
      state = speechIn(`${t} `, state);
    }
    return state;
  });
}
/** Reads the speech marks of `text` on from `from`. */
function speechIn(text: string, from: SpeechState): SpeechState {
  const open = [...from.open];
  const kinds = [...from.kinds];
  let lead = from.tail;
  let last = 0;
  const intro = (i: number) => (lead + text.slice(last, i)).slice(-300);
  const marked = (i: number) => {
    lead = "";
    last = i + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "“" || ch === "‘") {
      // “ inside a speech opened with “ marks it again at a new paragraph: the same speaker. Otherwise a speech opens,
      // and its speaker is the subject of the verb of speech before it ("Jesus replied, “"), or not known.
      if (ch === "“" && kinds.at(-1) === true) {
        marked(i);
        continue;
      }
      const who = speechIntroSpeaker(intro(i));
      open.push(who === null || who === "unresolved" ? "unknown" : who);
      kinds.push(ch === "“");
      marked(i);
    } else if (ch === "”") {
      while (kinds.length && kinds.at(-1) === false) {
        kinds.pop();
        open.pop();
      }
      kinds.pop();
      open.pop();
      marked(i);
    } else if (ch === "’" && kinds.at(-1) === false && !(/\p{L}/u.test(text[i - 1] ?? "") && /\p{L}/u.test(text[i + 1] ?? ""))) {
      kinds.pop();
      open.pop();
      marked(i);
    }
  }
  return { open, kinds, tail: intro(text.length) };
}

/**
 * Who the sentence says speaks the quotation at [start, end): after it ('"…," Peter said', '"…" said Peter'), or before
 * it the speaker of a verb of speech at most six words before it ("Jesus said,", "Paul adds that salvation is"), or
 * whose words they are said to be ("The tax collector's words,"). Null when it doesn't say, or names the one spoken to
 * ("The man was asked,", '"…," Peter was told'). "He said" is whoever the sentences before made the subject
 * (speakerOf), or "unresolved" (Phase 5 review of 9f745a0b, FA-10: words given to someone it doesn't name).
 */
function sentenceSpeaker(text: string, start: number, end: number, around: { from: number; to: number }): Set<string> | "unresolved" | null {
  const passive = (be: string | undefined, verb: string) => /^(?:am|is|are|was|were|be|been|being)$/i.test(be ?? "") && !/ing$/i.test(verb);
  // Quotations blanked: their words are no one's speaking.
  const blank = (s: string) => normalizeQuotes(s).replace(/"[^"]*"/g, '""');
  const leadFrom = Math.max(around.from, start - 200);
  const earlier = blank(text.slice(Math.max(0, leadFrom - 200), leadFrom));
  const lead = blank(text.slice(leadFrom, start));
  const from = bracketAfter(text, end)?.to ?? end;
  const tail = text.slice(from, Math.min(around.to, from + 80));
  const cut = tail.search(/[.;!?“”"‘]/);
  const after = [...(cut < 0 ? tail : tail.slice(0, cut)).matchAll(/[\p{L}’']+/gu)].map((m) => m[0]);
  if (after.length && !/^(?:and|but|then|so|or|while|as|because|which|who|where|when)$/i.test(after[0]!)) {
    if (SPEECH_VERB.test(after[0]!)) return namesIn(after.slice(1, 4).join(" "));
    const v = after.slice(1, 4).findIndex((w) => SPEECH_VERB.test(w));
    if (v >= 0) return passive(after[v], after[v + 1]!) ? null : named(speakersIn(after.slice(0, v + 1).join(" "), false), earlier + lead);
  }
  const words = [...lead.matchAll(/[\p{L}’']+/gu)];
  for (let k = words.length - 1; k >= Math.max(0, words.length - 7); k--) {
    if (!SPEECH_VERB.test(words[k]![0]) || BEFORE_NOUN_WORD.test(words[k - 1]?.[0] ?? "")) continue;
    if (passive(words[k - 1]?.[0], words[k]![0])) return null;
    return speakerOf(lead, words[k]!.index!, words[k]!.index! + words[k]![0].length, earlier);
  }
  const theirs = THEIR_WORDS.exec(lead);
  return theirs ? namesIn(theirs[1]!.slice(clauseBreak(theirs[1]!, true) + 1)) : null;
}

/**
 * Books whose prophet declares the LORD's words, as the New Testament quotes them ("Isaiah boldly says, 'I was found by
 * those who did not seek Me'", Romans 10:20). Jonah and Daniel tell of God speaking to the prophet, not through him.
 */
const PROPHETIC_BOOKS = new Set(["ISA", "JER", "EZK", "HOS", "JOL", "AMO", "OBA", "MIC", "NAM", "HAB", "ZEP", "HAG", "ZEC", "MAL"]);
/**
 * Phase 5 set 7 round two, H-9: whether the sentence's speaker is the prophet of the verse's book ("Isaiah declares",
 * "The prophet proclaims") and the verse's speaker is God ("this is what the LORD says"): the prophet declares God's
 * words, so that is no other speaker. "Isaiah declares, '…' (Isaiah 43:2)" over Isaiah 43:1's words failed and was
 * removed, though "Isaiah wrote" was given its reference.
 */
function prophetDeclares(said: Set<string>, speaks: Set<string>, run: ScriptureRef): boolean {
  if (!speaks.has("god") || !PROPHETIC_BOOKS.has(run.bookId)) return false;
  const prophet = BIBLE_BOOKS.find((b) => b.id === run.bookId)?.name.toLowerCase();
  return [...said].every((n) => n === prophet || n === "prophet");
}

/**
 * How to give exact BSB words at [start, end) the reference of the verses `run` they are, with every reference the
 * sentence offers them as put right; null when that can't be done for certain, and they are a failure instead (Phase 5
 * review of 9f745a0b; a wrong repair is worse than a failure):
 * - FA-10, WR-12: never when the sentence names another speaker than the verse ("Jesus said," over Peter's words), or
 *   says "he" for someone it doesn't name and the verse names its speaker;
 * - FA-1, WR-7: a reference written in the prose for the words (tiedMentions) must hold them, or be next to them and
 *   then covers both ("Ephesians 2:8" -> "Ephesians 2:8–9"); otherwise the sentence would still name a verse that
 *   isn't the one quoted;
 * - FA-13, WR-6: another reference to the chapter quoted must be set apart from the words ("Unlike John 3:16,",
 *   "John 3:16 is followed by"); "1 John 3:16" is another book;
 * - WR-7, WR-19: the reference in brackets after them is replaced, a verse number alone too ("(v. 12)"); of several
 *   passages in it, only the one next to the verse quoted ("(Psalm 23:1; John 10:12)"). Without one, a reference is
 *   added unless the prose names the passage for them.
 * `widen`: whether a reference in the prose may be widened (not for quotations of two or three words).
 * `joined`: whether the words only take the reference of a quotation they are joined to (H-5). Phase 5 set 7 round
 * three, H-5: then the speaker the sentence names must be the passage's (passageSpeaker), and when that isn't known
 * they fail: 'Jesus said "…" (John 14:6) and "The Word became flesh…"' gave John's words as Jesus' under John 1:14, and
 * 'David wrote "…" (Psalm 23:1) and "My flesh and my heart may fail…"' Asaph's as David's under Psalm 73:26; only words
 * in speech marks in their verse were checked.
 */
function placeExact(text: string, start: number, end: number, around: { from: number; to: number }, run: ScriptureRef, inner: string, c: ProseContext, widen: boolean, joined = false): { edits: Edit[]; repairs: string[]; regionEnd: number } | null {
  const said = sentenceSpeaker(text, start, end, around);
  if (said === "unresolved" || (said !== null && said.size > 0)) {
    const speaks = verseSpeaker(inner, run, c);
    if (speaks?.size && (said === "unresolved" || (![...said].some((n) => speaks.has(n)) && !prophetDeclares(said, speaks, run)))) return null;
  }
  if (joined && said !== null && said !== "unresolved" && said.size > 0) {
    const speaks = passageSpeaker(inner, run, c);
    if (speaks === "unknown") return null;
    const apostle = said.has("apostle") && [...speaks].some((n) => ["paul", "peter", "john", "james", "jude"].includes(n));
    if (![...said].some((n) => speaks.has(n)) && !apostle && !prophetDeclares(said, speaks, run)) return null;
  }
  // Named as their writer ("David wrote "…" (Psalm 23:1) and "…""): the passage's speaker, or the writer of its chapter
  // (who wrote down another's words).
  const wrote = joined && said === null ? sentenceWriter(text, start, around) : null;
  if (wrote === "unresolved") return null;
  if (wrote?.size) {
    const speaks = passageSpeaker(inner, run, c);
    const writer = bookWriter(run, c);
    if (![...wrote].some((n) => (speaks !== "unknown" && speaks.has(n)) || (writer !== "unknown" && writer.has(n)))) return null;
  }
  const ties = referenceTies(text, around);
  const k = selfIndex(ties, start, end);
  const bracket = bracketAfter(text, end);
  const tied = tiedMentions(text, ties, k, start, end, around);
  const edits: Edit[] = [];
  const repairs: string[] = [];
  for (const m of tied) {
    if (holds(m.w.ref, run)) continue;
    if (!widen || !nextTo(m.w.ref, run)) return null;
    const wider = formatReference(spanOf(m.w.ref, run));
    edits.push({ from: m.at, to: m.end, text: wider });
    repairs.push(`A reference beside exact BSB words of the verse next to it now covers both: ${wider}.`);
  }
  const bTo = bracket?.to ?? end;
  for (const m of ties.mentions) {
    if (tied.includes(m) || m.inQuote || m.cross || (m.at >= end && m.at < bTo) || (m.inBracketOf >= 0 && m.inBracketOf !== k) || (m.leadsInto >= 0 && m.leadsInto !== k)) continue;
    if (holds(m.w.ref, run) || !sameChapter(m.w.ref, run)) continue;
    if (!setApart(text, m, around)) return null;
  }
  const exact = formatReference(run);
  let regionEnd = end;
  if (!bracket && tied.length) {
    // The prose names the passage for the words: no reference is added beside them.
  } else if (!bracket || bracket.refs.length <= 1) {
    const e = referenceEdit(text, start, end, exact);
    edits.push(e);
    regionEnd = e.to;
    repairs.push(`A quotation of exact BSB words now has their reference, ${exact}.`);
  } else {
    const sameBook = bracket.refs.filter((w) => w.ref.bookId === run.bookId);
    const target = bracket.refs.find((w) => nextTo(w.ref, run)) ?? (sameBook.length === 1 ? sameBook[0] : undefined);
    const i = target ? [target.raw, target.label].map((s) => referenceAt(text, s, end, bracket.to)).find((x) => x >= 0) ?? -1 : -1;
    if (!target || i < 0) return null;
    edits.push({ from: i, to: i + (text.startsWith(target.raw, i) ? target.raw : target.label).length, text: exact });
    regionEnd = bracket.to;
    repairs.push(`A quotation of exact BSB words now has their reference, ${exact}, in place of ${target.label}.`);
  }
  return { edits, repairs, regionEnd };
}

/**
 * The BSB words a quotation in other wording stands for, from the passage named beside it: the one short passage (three
 * verses at most) when most of the quotation's words are in it, or the one verse of a longer passage that holds most of
 * them; only the matching words (matchingWords). Null when it is clearly not that passage.
 */
function bsbWordsFromNear(inner: string, near: string[], c: ProseContext): string | null {
  const refs = near.map(parse).filter((r): r is ScriptureRef => Boolean(r));
  const one = refs.length === 1 ? refs[0]! : null;
  if (one && one.verseStart !== undefined && one.chapterEnd === undefined && (one.verseEnd ?? one.verseStart) - one.verseStart < 3) {
    const t = passageOf(near[0]!, c);
    if (t && sharedWords(inner, t) >= 0.6) {
      const words = matchingWords(inner, t);
      if (words) return words;
    }
  }
  const verse = verseQuoted(inner, refs.flatMap((r) => versesOfRef(r, c.deps)));
  return verse ? matchingWords(inner, verse.text) : null;
}

/** Shared content words of a quotation and a verse, for finding the verse a quotation comes closest to. */
function contentOverlap(quote: string, text: string): number {
  const inText = new Set(contentWords(text));
  return contentWords(quote).filter((w) => inText.has(w)).length;
}

/**
 * How to put right a quotation that failed, for the corrective request (Phase 5, Stage B C11: the request listed the
 * failures without the BSB's words, and corrected answers deleted or reshuffled quotations instead of fixing them).
 * The member's own words: not to present them as Scripture. Exact words of another passage given: that passage's
 * reference. Beside a reference: the BSB words of its verse that come closest, last on the line and not wrapped in
 * quotation marks (a verse's own speech marks would be doubled). Otherwise, or for a question: when to take the
 * quotation marks off. The checks themselves are unchanged.
 */
function quotationHint(span: string, inner: string, near: string[], theirs: boolean, c: ProseContext): string {
  const cut = (t: string) => (t.length > 300 ? `${t.slice(0, 300).replace(/\s+\S*$/, "")}…` : t);
  const question = /\?\s*$/.test(inner.trim()) ? " A question that isn't a passage's BSB wording takes no quotation marks." : "";
  if (theirs) return `${span} is the member's own wording, not the BSB's: don't present it as Scripture; quote the BSB words of a passage given, or take the quotation marks off.`;
  const elsewhere = [...c.passages.entries()].find(([r, t]) => !near.includes(r) && quoteMatches(inner, t));
  if (elsewhere) return `${span} is the BSB wording of ${elsewhere[0]}${near.length ? `, not of ${near.join(", ")}` : ""}: cite ${elsewhere[0]} beside it.`;
  // Each reference's verses are kept for the answer: a sentence's references are read again for each of its quotations.
  const verses = near.flatMap((r) => kept(c.deps, `hint verses ${r}`, () => {
    const ref = parse(r);
    return ref ? versesOfRef(ref, c.deps, 40) : [];
  }));
  // Phase 5 set 7 round two, P-FA5: an ellipsis that leaves out "not" or "but" is told why. (Words with no ellipsis
  // have none that turns a passage: ellipsisTurns reads them in parts.)
  const turned = partsOf(inner).length > 1 ? near.find((r) => ellipsisTurns(inner, passageOf(r, c))) : undefined;
  const ellipsis = turned ? ` Its ellipsis leaves out words that turn what ${turned} says (such as "not" or "but"): quote those words too, or quote one part only.` : "";
  if (verses.length) {
    const best = verses.reduce((a, v) => (contentOverlap(inner, v.text) > contentOverlap(inner, a.text) ? v : a));
    const ref = formatReference(best.ref);
    return `For ${span}: quote the BSB words of ${ref} exactly, or give the point in your own words without quotation marks.${ellipsis}${question} ${ref} in the BSB: ${cut(best.text)}`;
  }
  return `For ${span}: if it is Scripture, quote the BSB words of a passage given and cite it beside them; if it is your own wording, a saying or a question, take the quotation marks off.`;
}

/**
 * Phase 5 review of 9f745a0b, TR-11: the most quotations in one field, not the exact words of a passage named or given,
 * that checkQuotations works through one by one (putting each right, taking its marks off or removing it). Each changes
 * the text, so the next is read against its sentence afresh, and a field of hundreds took seconds. From the next one on,
 * every quotation left in the field is removed unchecked, and the model is told so first (fail closed). The stored
 * development answers have at most 12 quotations of four words or more in any field.
 */
const MAX_UNMATCHED_QUOTATIONS = 24;

/** The break removeSentenceAt leaves for the spaces either side of the sentence it removed. */
const joinFor = (gap: string) => (gap.includes("\n\n") ? "\n\n" : gap.includes("\n") ? "\n" : " ");

/**
 * The text without these sentences (in order, not overlapping), as removeSentenceAt leaves it taking them out one at a
 * time: each joined to the text around it by the larger break either side had, so sentences with only spaces between
 * them leave one break, made in turn from the break before and the spaces after each; nothing at the start or end.
 */
function withoutSentences(text: string, cuts: { from: number; to: number }[]): string {
  let out = "";
  let at = 0;
  for (let k = 0; k < cuts.length; ) {
    let a = cuts[k]!.from;
    while (a > at && /\s/.test(text[a - 1]!)) a--;
    let sep = text.slice(a, cuts[k]!.from);
    let to = cuts[k]!.to;
    for (k++; k < cuts.length && !text.slice(to, cuts[k]!.from).trim(); k++) {
      sep = joinFor(sep + text.slice(to, cuts[k]!.from));
      to = Math.max(to, cuts[k]!.to);
    }
    let b = to;
    while (b < text.length && /\s/.test(text[b]!)) b++;
    const head = out.length > 0 || a > at;
    out += text.slice(at, a);
    if (head && b < text.length) out += joinFor(sep + text.slice(to, b));
    at = b;
  }
  return out + text.slice(at);
}

/**
 * Past the cap (MAX_UNMATCHED_QUOTATIONS), every quotation from `from` on goes unchecked, all in one pass (Phase 5
 * review of 9f745a0b, TR-11: removed one at a time, each removal read the whole field again, and a long field still took
 * seconds). As removeSentenceAt does for one, the sentence holding each goes whole; when under 20 letters would be left,
 * a field other than the main answer is emptied (the caller drops it), and the main answer keeps the sentence of the
 * last one, each quotation in it replaced by the marker.
 */
function removeQuotationsFrom(text: string, from: number, mustKeep: boolean): string {
  // The sentence holding each (sentenceAround), merged with the one before where they overlap.
  const cuts: { from: number; to: number; quotes: { start: number; end: number; to: number }[] }[] = [];
  for (const q of quotedSpansAt(text)) {
    if (q.start < from) continue;
    const s = sentenceAround(text, q.start, q.end);
    const last = cuts.at(-1);
    if (last && s.from <= last.to) {
      last.to = Math.max(last.to, s.to);
      last.quotes.push({ ...q, to: s.to });
    } else cuts.push({ from: s.from, to: s.to, quotes: [{ ...q, to: s.to }] });
  }
  if (!cuts.length) return text;
  const rest = withoutSentences(text, cuts);
  if (rest.replace(/[^A-Za-z]/g, "").length >= 20) return rest;
  if (!mustKeep) return "";
  // The quotation's own stop only when nothing of its sentence follows it, as in removeSentenceAt (WR-15).
  const last = cuts.at(-1)!;
  let marked = text.slice(0, last.from);
  let at = last.from;
  for (const { start, end, to } of last.quotes) {
    if (start < at) continue;
    const bracket = ADJACENT_REFERENCE.exec(text.slice(end))?.[0].length ?? 0;
    const endMark = text.slice(start + 1, end - 1).trim().match(/[.!?]$/)?.[0] ?? "";
    marked += `${text.slice(at, start)}${REMOVED_QUOTATION}${/[\p{L}\p{N}.!?]/u.test(text.slice(end + bracket, to)) ? "" : endMark}`;
    at = end;
  }
  return withoutSentences(marked + text.slice(at), cuts.slice(0, -1));
}

/**
 * Phase 5 review of 9f745a0b, WR-10: another translation named for the words, before them in their sentence ("The King
 * James Version renders Philippians 4:13 as", "Where the NIV has", "older translations read") or just after them ('"…"
 * (John 3:16, KJV)', '"…," as the NIV puts it'). Its wording is not the BSB's, and the BSB's put in its place would be
 * credited to it: the quotation is never put right, and its marks are never taken off (it fails, as any wording that
 * isn't the BSB's). The King James wording named as such became the BSB's, still credited to the King James Version.
 */
const TRANSLATION_NAME = /\b(?:King\s+James|KJV|NKJV|NIV|ESV|NASB|NLT|CSB|HCSB|NRSV|RSV|ASV|Septuagint|LXX|Vulgate)\b/;
const OTHER_VERSIONS = /\b(?:other|older|modern|earlier|traditional|many|most|some|several|another)\s+(?:English\s+)?(?:translations?|versions?|Bibles)\b/i;
/**
 * WR-10: a hymn's, song's or book's title named straight before the words ("The hymn '…'", "the old song '…'", "a book
 * titled '…'", "Fanny Crosby's hymn '…'"; 'The hymn “great is Your faithfulness”' was put in its place). It is never put
 * right. It is kept as written when nothing before it in the sentence names a person, book or verse of Scripture or
 * someone in it (SCRIPTURAL_LEAD), no reference follows in brackets, and the words aren't a rendering of a passage named
 * in the sentence or given, unless the sentence says the title draws on one ("takes its words from Lamentations 3:23",
 * DRAWN_FROM); otherwise it is checked as any quotation, and fails when it isn't the BSB's words. A song in Scripture
 * ("Moses sang the song '…'", "The angels' song '…'", "Paul quotes an early hymn '…' in Philippians 2:6", or "The early
 * hymn '…' appears in Philippians 2:6") is checked as any quotation.
 */
const TITLE_BEFORE = /\b(?=[a-z])(?:the|a|an|this|that|his|her|their|its|our|[a-z][\w-]*['’]s)\s+(?:[\w’'-]+\s+){0,2}?(?:hymn|song|chorus|carol|anthem|spiritual|book|novel|poem|album|film|movie|devotional)(?:\s+(?:titled|called|entitled|named))?(?:\s*[,:—–-])?\s*$/i;
const SCRIPTURAL_LEAD = new RegExp(String.raw`\b${BIBLICAL_NAMES}\b|\b(?:[Pp]salmists?|[Aa]postles?|[Pp]rophet(?:s|ess)?|[Aa]ngels?|[Aa]rchangel|Israel(?:ites)?|Levites|[Dd]isciples|[Ss]ervant|[Ss]eraphim|[Cc]herubim|[Hh]eavenly\s+host|[Ss]criptures?|Bible|[Bb]iblical)\b|\d:\d`);
const DRAWN_FROM = /\b(?:draws?\s+on|drew\s+on|drawn\s+from|takes?\s+(?:its|their)\s+words\s+from|took\s+(?:its|their)\s+words\s+from|(?:is|was|are|were)\s+based\s+on|echo(?:es|ed)?|borrows?\s+from|borrowed\s+from|(?:is|was)\s+inspired\s+by|paraphras(?:es|ed))\b/i;

/**
 * Phase 5 set 7 round five: the content safeguard. Round four's verification found that recognising the shapes in which
 * a sentence credits words to Scripture, one by one, kept leaking: a divine title, a named passage, a credit noun ("the
 * Savior's line:"), a credit after the words ('"…" is Scripture'), each not yet known, left a misquotation with its marks
 * off and no failure after a prayer or journaling cue. So before marks come off, the words themselves are read: words
 * that resemble Scripture keep their marks and go on to be put right with the BSB's words or fail, whatever the sentence
 * around them says (only a denial that plainly governs them still takes the marks off). Words resemble Scripture when
 * they hold an archaic (King James style) form ("thee", "unto", "hath", "giveth", "Fear not"), or share with a passage given or named
 * in their sentence a run of three content words, a run of five words, or three content words or more making 60% of
 * theirs (older forms read as modern ones, and names of God left out, so "Lord, give me rest" shares nothing with
 * Matthew 11:28). A member's prayer or question in modern wording shares none of these and stays theirs.
 *
 * Not done: a match against every verse of the BSB. An index of the whole text took about 0.9 s and 150 MB to build,
 * and its three-word runs matched ordinary prayers ("Lord, give me wisdom": "the LORD gives wisdom", Proverbs 2:6).
 */
const ARCHAIC_FORMS = new Set(
  "thee thou thy thine ye unto hath doth dost saith shalt hast hadst didst canst couldst wouldst shouldst wast wert knowest lovest givest seest sayest doest goest hearest believest makest takest comest keepest".split(" "),
);
/** A verb before "not" in the older order ("Fear not", "Be not afraid", "Judge not"; the BSB has "Do not"). */
const ARCHAIC_BEFORE_NOT = new Set(["fear", "be", "judge"]);
/**
 * Words ending in "eth" that aren't an older verb form. Round six: first names too ("Lord, be with Gwyneth tonight."
 * failed as King James wording); any other word ending in "eth" with a capital inside a sentence is read as a name
 * (archaicIn).
 */
const NOT_ARCHAIC_ETH = new Set(
  "teeth beth seth meth teth heth kenneth gareth elizabeth elisabeth lizbeth lisbeth elspeth gwyneth hesketh annabeth maribeth marybeth lilibeth jareth japheth nazareth macbeth shibboleth ashtoreth peleth zereth bekeleth".split(" "),
);
const archaicForm = (w: string) => ARCHAIC_FORMS.has(w) || (w.length >= 5 && w.endsWith("eth") && !w.endsWith("ieth") && !NOT_ARCHAIC_ETH.has(w));
/**
 * Whether words hold an archaic form (above). Round six: a word ending in "eth" written with a capital, not at the start
 * of the words or of a sentence in them, is a name ("Pray for Gwyneth", "Lord, comfort Elspeth"), not an older verb.
 * Round seven: only an isolated capitalised word is such a name, in words not written in Title Case. With most words
 * capitalised ("The Lord Giveth, And The Lord Taketh Away."), or a capitalised word right beside it in the same clause
 * ("He Restoreth My Soul"), the capital says nothing, and the form is read as the older verb it is. Names of God, "I"
 * and the capitalised pronouns used of God ("You", "He") count neither way.
 */
const ALWAYS_CAPITALISED = new Set("i god lord jesus christ father spirit holy savior you your yours he him his".split(" "));
function archaicIn(text: string): boolean {
  const words = wordsOf(text);
  if (words.some((w, i) => w === "not" && i > 0 && ARCHAIC_BEFORE_NOT.has(words[i - 1]!))) return true;
  let tokens: { w: string; at: number; end: number; cap: boolean; opens: boolean }[] | null = null;
  const read = () =>
    (tokens ??= [...text.matchAll(/[\p{L}]+/gu)].map((m) => {
      const before = text.slice(Math.max(0, m.index! - 40), m.index!).trimEnd();
      return { w: m[0].toLowerCase(), at: m.index!, end: m.index! + m[0].length, cap: /^\p{Lu}/u.test(m[0]), opens: before === "" || /[.!?:;"“”'‘’(]$/u.test(before) };
    }));
  let titleCase: boolean | null = null;
  const isTitleCase = () => {
    if (titleCase === null) {
      const counted = read().filter((t) => !t.opens && !ALWAYS_CAPITALISED.has(t.w) && !(t.w.endsWith("eth") && archaicForm(t.w)));
      titleCase = counted.length >= 3 && counted.filter((t) => t.cap).length * 2 > counted.length;
    }
    return titleCase;
  };
  for (const m of text.matchAll(/[\p{L}]+/gu)) {
    const w = m[0].toLowerCase();
    if (!archaicForm(w)) continue;
    if (w.endsWith("eth") && !ARCHAIC_FORMS.has(w) && /^\p{Lu}/u.test(m[0])) {
      const before = text.slice(Math.max(0, m.index! - 40), m.index!).trimEnd();
      if (before !== "" && !/[.!?:;"“”'‘’(]$/u.test(before)) {
        const all = read();
        const k = all.findIndex((t) => t.at === m.index);
        // A capitalised word straight beside it (only a space between) that isn't a name of God or "I".
        const beside = (t: (typeof all)[number] | undefined, gap: string) => t !== undefined && t.cap && !ALWAYS_CAPITALISED.has(t.w) && /^\s+$/.test(gap);
        const isolated = !beside(all[k - 1], all[k - 1] ? text.slice(all[k - 1]!.end, m.index!) : "") && !beside(all[k + 1], all[k + 1] ? text.slice(m.index! + m[0].length, all[k + 1]!.at) : "");
        if (isolated && !isTitleCase()) continue;
      }
    }
    return true;
  }
  return false;
}
/** Older forms read as their modern ones. */
const MODERN_FORM: Record<string, string> = { thee: "you", thou: "you", ye: "you", thy: "your", thine: "your", unto: "to", hath: "has", doth: "does", dost: "do", saith: "says", shalt: "shall", hast: "have" };
/** Names of God and of Christ, left out of the comparison: a prayer names Him as the passage does. */
const ADDRESS_WORDS = new Set("lord god jesus christ father".split(" "));
/** A word in a form comparable across spellings and endings ("labour", "labor"; "giveth", "gives", "give"). */
function canonWord(word: string): string {
  let w = ownEntry(MODERN_FORM, word) ?? word;
  if (w.length > 4 && w.endsWith("our")) w = `${w.slice(0, -3)}or`;
  return /^(.{3,}?)(?:eth|est|ing|es|ed|s|e|d)$/.exec(w)?.[1] ?? w;
}
interface Resemblance {
  all: string[];
  content: string[];
}
function resemblanceWords(text: string): Resemblance {
  const all = wordsOf(text).map((w) => ownEntry(MODERN_FORM, w) ?? w);
  return { all: all.map(canonWord), content: all.filter((w) => w.length > 1 && !STOPWORDS.has(w) && !ADDRESS_WORDS.has(w)).map(canonWord) };
}
interface PassageRuns {
  words: Set<string>;
  threes: Set<string>;
  fives: Set<string>;
}
const PASSAGE_RUNS = new Map<string, PassageRuns>();
let runsHeld = 0;
/** A passage's content words, its runs of three content words and of five words (kept per text, as wordsOf). */
function passageRuns(text: string): PassageRuns {
  let runs = PASSAGE_RUNS.get(text);
  if (!runs) {
    const { all, content } = resemblanceWords(text);
    runs = { words: new Set(content), threes: new Set(), fives: new Set() };
    for (let i = 0; i + 2 < content.length; i++) runs.threes.add(`${content[i]} ${content[i + 1]} ${content[i + 2]}`);
    for (let i = 0; i + 4 < all.length; i++) runs.fives.add(all.slice(i, i + 5).join(" "));
    if (runsHeld > 1_000_000) {
      PASSAGE_RUNS.clear();
      runsHeld = 0;
    }
    PASSAGE_RUNS.set(text, runs);
    runsHeld += text.length;
  }
  return runs;
}
/**
 * Whether quoted words resemble Scripture (see above): an archaic form, or a run or most content words of one of these
 * texts. Round six: for a prayer in the member's own voice (memberPrayerVoice), only a run of five words of one of them
 * ("Lord, let Your word be a lamp to my feet": "a lamp to my feet", Psalm 119:105); a prayer that only shares a few of
 * a passage's words ("Lord, I am weary and burdened; please give me rest.", Matthew 11:28) stays the member's.
 */
function resemblesScripture(quoted: string, texts: string[], prayer = false): boolean {
  // A quotation inside the words is checked on its own (FA-12): only the words around it are read here ('Lord, You
  // promised \'Never will I leave you…\', so help me trust You today').
  let inner = quoted;
  // (Found here, not through allQuotedSpansAt, whose one remembered text is the field's.)
  const nested = quotePairs(quoted).map(({ start, end }) => ({ start, end: end + 1 }));
  for (const m of normalizeQuotes(quoted).matchAll(singleQuoted(1, 1000))) nested.push({ start: m.index!, end: m.index! + m[0].length });
  for (const q of nested.sort((a, b) => b.start - a.start)) if (q.end <= inner.length) inner = `${inner.slice(0, q.start)} … ${inner.slice(q.end)}`;
  if (archaicIn(inner)) return true;
  const { all, content } = resemblanceWords(inner);
  const distinct = [...new Set(content)];
  return texts.some((t) => {
    if (!t) return false;
    const runs = passageRuns(t);
    for (let i = 0; i + 4 < all.length; i++) if (runs.fives.has(all.slice(i, i + 5).join(" "))) return true;
    if (prayer) return false;
    for (let i = 0; i + 2 < content.length; i++) if (runs.threes.has(`${content[i]} ${content[i + 1]} ${content[i + 2]}`)) return true;
    const shared = distinct.filter((w) => runs.words.has(w)).length;
    return shared >= 3 && shared / distinct.length >= 0.6;
  });
}
/**
 * Round seven, over-strict prayers (round six's verification, V6-7): a prayer or question in the member's voice that
 * holds the BSB's exact words ('Pray: "Lord, create in me a clean heart."', Psalm 51:10; '"Father, not my will but
 * Yours be done."', Luke 22:42; '"Lord, I can do all things through Christ who gives me strength."', Philippians 4:13)
 * failed as a misquotation. Exact BSB words are always allowed: such words pass with their marks when
 * - every stretch of them that resembles a passage given or named is a run of five words or more of its exact BSB words
 *   (the longest such run), and that run starts and ends where the passage's clause does (at its start or end, at a
 *   comma, semicolon, colon, full stop, dash or bracket, or after a joining "and", "but", "yet", "for", "so" or "then"
 *   that opens the clause) wherever the member's words go on past it. The member's words carry on from there, rather
 *   than rewording the rest of the clause: '"Lord, I can do all things through Christ who strengthens me."' (another
 *   translation's ending on the BSB's first words) and '"Lord, let Your word be a lamp to my feet today."' (Psalm
 *   119:105 reworded around "a lamp to my feet") still fail;
 * - and the words outside those runs, each stretch on its own, don't resemble Scripture or the Lord's Prayer either.
 * Other wording that resembles Scripture still fails, or is put right with the BSB's words.
 * Round nine (round eight's verification): under a "Pray <reference> …:" frame (`framed`) the words are credited to the
 * passage named, so `texts` is that passage alone and the only words of the member's allowed outside its exact clauses
 * are a vocative that opens them ("Lord,") and an "Amen" that closes them. Round eight took them as it does for any
 * prayer, so '"Lord, create in me a clean heart and renew a steadfast spirit in me."' (another translation's ending),
 * '"Lord, I can do all things through Christ who gives me strength, so I will never fail."' (the member's words
 * credited to Philippians 4:13) and, under "Pray Psalm 23:1 tonight:", Psalm 51:10's exact words kept their marks;
 * round seven failed them all.
 */
const CLAUSE_JOINS = new Set("and but yet for so then".split(" "));
function exactWordsOnly(inner: string, texts: string[], c: ProseContext, framed = false): boolean {
  if (archaicIn(inner)) return false;
  const q = wordsOf(inner);
  const vocative = framed ? wordsOf(MEMBER_VOCATIVE.exec(inner)?.[0] ?? "").join(" ") : "";
  // Each word of the member's: 1 when a run that ends where its clause does holds it, -1 when only other runs do.
  const held = q.map(() => 0);
  for (const t of texts) {
    if (!t) continue;
    const w = wordsOf(t);
    const breaks = breaksOf(t);
    const opens = (j: number) => j === 0 || breaks[j - 1] === true || (CLAUSE_JOINS.has(w[j - 1]!) && (j === 1 || breaks[j - 2] === true));
    const closes = (k: number) => k === w.length || breaks[k - 1] === true;
    // Common runs of words, one row of the member's words at a time: row[j + 1] is the run's length ending at q[i], w[j].
    let prev = new Array<number>(w.length + 1).fill(0);
    for (let i = 0; i < q.length; i++) {
      const row = new Array<number>(w.length + 1).fill(0);
      for (let j = 0; j < w.length; j++) if (q[i] === w[j]) row[j + 1] = prev[j]! + 1;
      for (let j = 0; j < w.length; j++) {
        const len = row[j + 1]!;
        // Only a whole run: five words or more, and the next words differ (or either side ends).
        if (len < 5 || (i + 1 < q.length && j + 1 < w.length && q[i + 1] === w[j + 1])) continue;
        const qs = i - len + 1;
        const fits = (qs === 0 || opens(j - len + 1)) && (i + 1 === q.length || closes(j + 1));
        for (let x = qs; x <= i; x++) held[x] = fits ? 1 : held[x] === 1 ? 1 : -1;
      }
      prev = row;
    }
  }
  if (!held.includes(1) || held.includes(-1)) return false;
  // The member's own words, stretch by stretch.
  for (let i = 0; i < q.length; ) {
    if (held[i] === 1) {
      i++;
      continue;
    }
    let k = i;
    while (k < q.length && held[k] !== 1) k++;
    const stretch = q.slice(i, k).join(" ");
    if (framed && !(i === 0 && vocative && stretch === vocative) && !(k === q.length && stretch === "amen")) return false;
    if (lordsPrayerLike(stretch, c) || resemblesScripture(stretch, texts, true)) return false;
    i = k;
  }
  return true;
}

/**
 * Round five, the member's own words (lead decision on round four's over-strict cases): words in the member's voice, a
 * prayer that addresses God by name or title ("Father, I'm tired…", "Redeemer, I give You my past."), a question in the
 * first person ("Whom can I serve today?") or a commitment ("Today I choose to trust God."), offered to the member by a
 * clause that tells them to say, pray, write or ask it ("Talk to your Father tonight:", "Close with this prayer to the
 * Redeemer:", "Meditate on the Golden Rule and ask:", "Write this on a card:"). They lose their marks only when they
 * don't resemble Scripture and nothing offers them as Scripture (marksVerdict). They failed as misquotations. A
 * figure's prayer ('Francis of Assisi prayed, "Lord, …"') has no such clause, and words a speaker of Scripture says or
 * prays ('Pray as Jesus prayed: "Father, …"') are offered as His.
 * Round six: round five's exception for "the way the Savior / Jesus taught" (TAUGHT_MANNER) is gone. It took the marks
 * off other wording given as the Lord's Prayer ('Pray as Jesus taught: "Father, forgive our sins as we forgive those
 * who hurt us."') with no failure; those words are offered as His (offeredAsScripture) and fail or are put right.
 */
const MEMBER_VOCATIVE = new RegExp(String.raw`^\s*(?:(?:O|Oh|Dear|My|Heavenly|Precious|Gracious|Loving)\s+)?(?:Lord(?:\s+Jesus)?|LORD|Father|God|Jesus|Abba|Spirit|Holy\s+Spirit|King\s+Jesus|${DIVINE_TITLES})\s*[,!]`, "u");
const MEMBER_COMMITMENT = /^\s*(?:(?:Today|Tonight|This\s+(?:week|day|morning|evening)|Now|Lord)\s*,?\s+)?I\s+(?:choose|chose|commit|decide|resolve|surrender|give|offer|trust|am\s+choosing)\b/;
const MEMBER_FIRST_PERSON = /\b(?:I|me|my|myself|we|us|our)\b/;
const MEMBER_IMPERATIVE = /^(?:(?:now|then|so|tonight|today|first|finally|also|just|simply|gently|quietly)\s+)?(?:talk|speak|close|end|finish|begin|start|open|write|copy|meditate|ask|pray|tell|say|thank|praise|confess|journal|reflect|consider|try|sit|whisper|offer|bring|lift|repeat|cry\s+out|call\s+out|turn|post|put|keep|carry|memori[sz]e)\b/i;
/** The member's voice: God addressed, a commitment, or a question in the first person. */
function memberVoice(inner: string): boolean {
  const words = inner.trim();
  return MEMBER_VOCATIVE.test(words) || MEMBER_COMMITMENT.test(words) || (/\?["'”’]?\s*$/.test(words) && MEMBER_FIRST_PERSON.test(words));
}
function membersOwnWords(inner: string, lead: string): boolean {
  if (!memberVoice(inner)) return false;
  return lead.split(/[,;:—–(]|\b(?:and|then)\b/).some((part) => MEMBER_IMPERATIVE.test(part.trim()));
}
/** Round six: a prayer in the member's voice: addressed to God (MEMBER_VOCATIVE) and in the first person. */
const memberPrayerVoice = (inner: string) => MEMBER_VOCATIVE.test(inner) && MEMBER_FIRST_PERSON.test(inner);

/**
 * Round six: the Lord's Prayer, wherever it is given. Words that open as it does ("Our Father in heaven", "Our Father
 * who art in heaven", "hallowed be"), hold two of its own words (hallowed, kingdom, daily bread, temptation, debts,
 * trespasses), or resemble its BSB text (Matthew 6:9–13, Luke 11:2–4; resemblesScripture) are offered as His prayer,
 * whatever passages were given: their marks never come off. With only Matthew 11:28 given, 'Pray tonight: "Our Father
 * in heaven, may your name be honored."' lost its marks with no failure.
 */
const LORDS_PRAYER_OPENING = /^[\s"“'‘]*(?:(?:o|oh)\s+)?our\s+father\s+(?:in|who\s+art\s+in|which\s+art\s+in)\s+heaven|\bhallowed\s+be\b/i;
const LORDS_PRAYER_OWN = new Set(["hallowed", "kingdom", "bread", "temptation", "tempted", "debts", "debt", "debtors", "trespasses", "trespass"].map(canonWord));
const LORDS_PRAYER_REFS = ["Matthew 6:9-13", "Luke 11:2-4"];
const LORDS_PRAYER_TEXTS = new WeakMap<ValidationDeps["passageText"], string[]>();
function lordsPrayerLike(inner: string, c: ProseContext): boolean {
  if (LORDS_PRAYER_OPENING.test(inner)) return true;
  if (new Set(resemblanceWords(inner).content.filter((w) => LORDS_PRAYER_OWN.has(w))).size >= 2) return true;
  let texts = LORDS_PRAYER_TEXTS.get(c.deps.passageText);
  if (!texts) {
    texts = LORDS_PRAYER_REFS.map((r) => {
      const ref = parseReference(r);
      return (ref ? c.deps.passageText(ref) : null) ?? "";
    });
    LORDS_PRAYER_TEXTS.set(c.deps.passageText, texts);
  }
  return resemblesScripture(inner, texts, memberPrayerVoice(inner));
}

/**
 * Round six: the one guard on taking quotation marks off quoted words, used by every place that does (checkQuotations,
 * twice; checkShortQuotations, once). The marks come off only when a denial plainly governs the words (plainlyDenied),
 * or when nothing offers them as Scripture (offeredAsScripture, or `offered` from the caller's own reading) and they
 * don't resemble it: no archaic form, no run or most of the content words of a passage given or named in their sentence
 * (resemblesScripture; for a prayer in the member's voice, a run of five words), and not the Lord's Prayer
 * (lordsPrayerLike). Otherwise the words keep their marks and are put right with the BSB's words, or fail. Round five's
 * checkShortQuotations took marks off without it ('As Jesus told the waves, "Peace, be still" (Mark 4:39).').
 */
type MarksVerdict = "off" | "offered" | "resembles";
function marksVerdict(text: string, start: number, end: number, around: { from: number; to: number }, inner: string, c: ProseContext, texts: string[], offered = false, named?: string[]): MarksVerdict {
  if (plainlyDenied(text, start, end, around)) return "off";
  if (offered || offeredAsScripture(text, start, end, around)) return "offered";
  // Round eight: words the member is told to pray as a passage named straight before them (QuoteFrame.prayed) are
  // compared as any quotation is, not with a prayer's five-word allowance, and against the passage named (echoesPassage).
  if (named) return lordsPrayerLike(inner, c) || resemblesScripture(inner, texts) || echoesPassage(inner, named) ? "resembles" : "off";
  return lordsPrayerLike(inner, c) || resemblesScripture(inner, texts, memberPrayerVoice(inner)) ? "resembles" : "off";
}
/**
 * Round eight: whether quoted words echo a passage named for them: two of its content words, or two words running
 * together in both, one of them a content word, with persons read alike, as a passage turned into a prayer turns them
 * ("my shepherd", Psalm 23:1; "God, create a pure heart in me.": create, heart, Psalm 51:10; "because You care about
 * me": "He cares", 1 Peter 5:7). A prayer that only shares one of its words stays the member's ("Lord, here are the
 * things we are anxious about.", Philippians 4:6).
 */
const PERSON_WORDS_ALIKE = new Set("i me my mine myself we us our you your yours yourself he him his himself she her they them their".split(" "));
function echoesPassage(inner: string, texts: string[]): boolean {
  const alike = (words: string[]) => words.map((w) => (PERSON_WORDS_ALIKE.has(w) ? "·" : w));
  const content = (w: string) => w.length > 1 && !STOPWORDS.has(w) && !ADDRESS_WORDS.has(w) && w !== "·";
  const q = resemblanceWords(inner);
  const qAll = alike(q.all);
  const qContent = new Set(q.content);
  return texts.some((t) => {
    if (!t) return false;
    const w = resemblanceWords(t);
    if (new Set(w.content.filter((x) => qContent.has(x))).size >= 2) return true;
    const all = alike(w.all);
    const pairs = new Set<string>();
    for (let i = 0; i + 1 < all.length; i++) if (content(all[i]!) || content(all[i + 1]!)) pairs.add(`${all[i]} ${all[i + 1]}`);
    for (let i = 0; i + 1 < qAll.length; i++) if (pairs.has(`${qAll[i]} ${qAll[i + 1]}`)) return true;
    return false;
  });
}

/**
 * Quotations of four words or more. Each must be the BSB wording of a passage named in its sentence (for a note, of the
 * passage the note is about) or, with none named, of a passage given. Otherwise, in this order (Phase 5, Stage B found
 * good sentences removed and the checks themselves misquoting):
 * - exact BSB words of a verse next to the one named, or over the end of a range, or (beside a reference) of another
 *   passage given: kept, with the right reference beside them;
 * - a word's meaning (isGloss), or the member's own words quoted back to them: kept as written;
 * - words the sentence doesn't offer as Scripture (a saying or misquotation named as such, a prayer or question offered
 *   to the member, words it says aren't in the Bible): the quotation marks go, the words stay, nothing is asked again;
 * - another translation's or memory's wording of the passage named beside it: the matching BSB words instead (only
 *   those words), and the member is told. With no passage named, the same for a clear rendering of one verse given,
 *   with its reference added. Never in application lines, questions or further study;
 * - anything else, framed as Scripture or not framed at all: the sentence is removed and the model is asked to correct
 *   it. Without its quotation marks a misquotation would read as the answer's own claim, and a historical figure's
 *   words as unmarked attribution.
 * Exact words of a verse next to the one named are given the right reference, and every reference the sentence offers
 * them as is put right with it (placeExact): a reference in brackets right after them is corrected (of several, only
 * the one next to the verse quoted), and one written for them in the prose is widened to hold them ("Ephesians 2:8" ->
 * "Ephesians 2:8–9"), so the sentence never names one verse while quoting another. When that can't be done for certain
 * (another speaker than the verse's, a verse too far from the one written for them), they are removed and the model is
 * asked to correct them, as for any other mismatch: their marks aren't taken off, and they aren't swapped for other
 * words. Exact words of another passage given (of a book the sentence names) are accepted only beside a reference in
 * brackets right after them ("John 11:35 says '…'" quoting John 3:16 is a misattribution, and is removed).
 * Phase 5 review of 9f745a0b: with a reference in brackets right after them, the words are offered as that passage
 * alone (FA-14); a reference the sentence sets apart from them ("Unlike Romans 5:1,") isn't theirs, and a note's own
 * passage counts only when the sentence offers them as no other (FA-6).
 */
function checkQuotations(text: string, c: ProseContext): string {
  let out = text;
  let unmatched = 0;
  const firstFailure = c.failures.length;
  let pool: { ref: ScriptureRef; text: string }[] | null = null;
  const poolVerses = () => (pool ??= [...c.passages.keys()].slice(0, 20).flatMap((r) => (parse(r) ? versesOfRef(parse(r)!, c.deps, 24) : [])));
  const strip = (start: number, end: number) => {
    const inner = out.slice(start + 1, end - 1);
    record(c, `Quotation marks taken off words not offered as Scripture: "${inner.trim()}".`, start, end);
    out = out.slice(0, start) + inner + out.slice(end);
    edited(c, [{ from: start, to: start + 1, text: "" }, { from: end - 1, to: end, text: "" }]);
    return start + inner.length;
  };
  // Every quotation is reached (past the cap, all those left go at once): a field holds far fewer than 5,000.
  for (let at = 0, guard = 0; guard < 5000; guard++) {
    const spans = quotedSpansAt(out);
    const next = spans[lowerBound(spans, (p) => p.start, at)];
    if (!next) break;
    const { start, end } = next;
    const span = out.slice(start, end);
    const inner = span.slice(1, -1);
    at = end;
    const around = sentenceAround(out, start, end);
    const inSentence = writtenReferences(out.slice(around.from, around.to));
    const ties = referenceTies(out, around);
    const k = selfIndex(ties, start, end);
    const { refs: own, inherited } = quoteReferences(out, ties, k, end);
    // Phase 5 set 7 round two, H-4: a cross-reference after them ("(see also Philippians 4:7)") is not their passage.
    const cited = writtenReferences(sourcePart(ADJACENT_REFERENCE.exec(out.slice(end))?.[0] ?? ""));
    const crossOnly = new Set(ties.refs.filter((r) => r.cross).map((r) => r.w.label));
    const tied = tiedMentions(out, ties, k, start, end, around);
    // Phase 5 review of 9f745a0b, FA-6 and FA-13: a reference the sentence sets apart from the words ("Unlike Romans
    // 5:1, this verse says") isn't one they are offered as; and a note's own passage counts only when the sentence
    // doesn't credit them to another, in brackets right after them or written for them (tiedMentions): its words passed
    // under a reference to another verse.
    const apartFrom = (m: Mention) => setApart(out, m, around) && m.leadsInto !== k;
    const mentionsOf = (w: Written) => ties.mentions.filter((m) => m.w === w && !m.inQuote);
    const apart = own.filter((w) => mentionsOf(w).length > 0 && mentionsOf(w).every(apartFrom));
    const written = [...new Set(own.filter((w) => !apart.includes(w)).map((w) => w.label))];
    const near = written.length ? written : c.ownReference ? [c.ownReference] : [];
    const named = c.ownReference && !near.includes(c.ownReference) && !cited.length && !tied.length ? [...near, c.ownReference] : near;
    // The exact words of the passage in brackets right after them pass (FA-14: not those of another passage the sentence
    // names); without one, of any passage named in the sentence, or of the one a note is about as above.
    const passes = cited.length ? cited.map((w) => w.label) : [...new Set([...inSentence.map((w) => w.label).filter((r) => !crossOnly.has(r)), ...named])];
    if (passes.some((r) => quoteMatches(inner, passageOf(r, c)))) continue;
    if (!own.length && [...c.passages.values()].some((t) => quoteMatches(inner, t))) continue;
    // Phase 5 set 7 round three, H-4: the exact words of a passage named only as a cross-reference in the brackets after
    // them ('Jesus said, "For God so loved the world…" (cf. John 3:16)'), when the sentence writes no other passage for
    // them, are its words and pass. They failed as the words of no passage provided.
    if (!own.length && !cited.length && inSentence.every((w) => crossOnly.has(w.label))) {
      const crossAfter = writtenReferences(ADJACENT_REFERENCE.exec(out.slice(end))?.[0] ?? "");
      if (crossAfter.some((w) => quoteMatches(inner, passageOf(w.label, c)))) continue;
    }
    if (isGloss(out, start, inner, c, passes)) continue;
    if (++unmatched > MAX_UNMATCHED_QUOTATIONS) {
      // Told first among this part's failures: a corrective request lists only the first few.
      c.failures.splice(firstFailure, 0, `More than ${MAX_UNMATCHED_QUOTATIONS} quotations in one part of the answer were not the BSB's exact words, so its other quotations were removed unchecked. Quote fewer passages, each in the BSB's exact words.`);
      const was = out;
      out = removeQuotationsFrom(out, start, Boolean(c.mainAnswer));
      // WR-23: a repair in this sentence goes with it, unless the sentence stayed as it was up to the repair's words.
      for (const r of standing(c)) if (r.to > around.from && out.slice(around.from, r.to) !== was.slice(around.from, r.to)) r.to = r.from;
      c.limitations.add("A quotation whose wording couldn't be verified was removed.");
      break;
    }
    // Exact words of a verse next to a passage named for them (the ones set apart included: "Unlike John 3:16, Jesus
    // warns that '…'" quotes John 3:18), or of a passage written for them in the prose when the reference in brackets
    // after them is another (FA-14), or beside such a reference of another passage given of a book named (FA-10).
    const prose = ties.mentions.filter((m) => m.at >= 0 && !m.inQuote && m.inBracketOf < 0 && !m.cross && (m.leadsInto < 0 || m.leadsInto === k) && !apartFrom(m));
    const searched = [...new Set([...named, ...apart.map((w) => w.label)])].map(parse).filter((r): r is ScriptureRef => Boolean(r));
    // Phase 5 set 7 round two, H-5: words that only take the reference of the quotation they are joined to (FA-9) may be
    // exact words of another passage given of that book ('Jesus said "…" (John 14:1) and "Peace I leave with you…"',
    // John 14:27): they are given its reference, as words with a reference in brackets are (placeExact still refuses
    // another speaker). They failed as words of the first quotation's verse.
    const right = exactNearby(inner, searched, cited.length > 0 || inherited, c, [...new Set([...tied, ...prose].map((m) => m.w.ref))]);
    if (right) {
      const placed = placeExact(out, start, end, around, right.run, inner, c, true, inherited && !cited.length);
      if (placed) {
        for (const repair of placed.repairs) record(c, repair, start, end);
        out = applyEdits(out, placed.edits);
        edited(c, placed.edits);
        at = placeAfter(placed.regionEnd, placed.edits);
        continue;
      }
    }
    const frame = frameOf(out, start, end, around.from, around.to);
    const theirs = Boolean(c.question) && ` ${normalizeWords(c.question!)} `.includes(` ${normalizeWords(inner)} `);
    // Phase 5 review of 9f745a0b, FA-2 and WR-4: a reference written straight before the words ("Reflect on Matthew
    // 28:20: '…'", "Many Christians quote Jeremiah 29:11, '…'", "Philippians 4:13, '…,' is about") offers them as that
    // passage, as a reference in brackets after them does.
    const leadsIn = ties.mentions.some((m) => m.leadsInto === k && m.at >= 0 && !m.inQuote);
    const presented = frame.presented || leadsIn;
    // Round eight: offered as Scripture only by a passage the member is told to pray (QuoteFrame.prayed).
    const prayedOnly = frame.prayed && !leadsIn;
    // Phase 5 review of 9f745a0b, FA-4: the member's words are kept as written only when the sentence quotes them as
    // theirs ("You asked about '…'") and doesn't offer them as Scripture. "On your question, Jesus says '…'" and
    // "Philippians 4:13, '…'" offered the member's wording (another translation's, or their own) as the verse's.
    if (theirs && frame.member && !presented) continue;
    // Phase 5 review of 9f745a0b, FA-1, FA-10, WR-12: exact words of another verse that can't be given their reference
    // for certain fail as they are: unmarked, they would still be credited to the verse beside them ("The tax collector
    // prayed" over the Pharisee's prayer), and the BSB words of that verse in their place would change what is said.
    const refused = right !== null;
    // Phase 5 review of 9f745a0b, FA-8 and CI-1: a person's words keep their marks and are never put right with a verse's
    // (personsWords).
    const person = personsWords(out, start, end, around, c, presented);
    // Phase 5 review of 9f745a0b, FA-2 and WR-4: words named as a saying, phrase or refrain that read as a passage named
    // in their sentence ("The refrain '…' runs through Psalm 136", "The familiar saying '…' comes from Nehemiah 8:10")
    // are offered as that passage's words, unless the sentence sets them against it ('Some people say "…," but
    // Scripture…').
    const contrasted = CONTRAST_AFTER.test(normalizeQuotes(out.slice(end, around.to))) || CONTRAST_BEFORE.test(normalizeQuotes(out.slice(around.from, start)));
    const framing = frame.framing && (contrasted || !inSentence.some((w) => looseRendering(inner, versesOfRef(w.ref, c.deps, 24).map((v) => v.text))));
    const lead = normalizeQuotes(out.slice(around.from, start)).replace(/"[^"]*"/g, '""');
    const rest = normalizeQuotes(out.slice(end, around.to)).replace(/"[^"]*"/g, '""');
    // Phase 5 review of 9f745a0b, WR-10: another translation's wording named as such (TRANSLATION_NAME), and a title.
    const translation = TRANSLATION_NAME.test(lead) || OTHER_VERSIONS.test(lead) || TRANSLATION_NAME.test(rest.slice(0, 40).split(/[.!?]/)[0]!);
    const titleLead = TITLE_BEFORE.test(lead) && !SCRIPTURAL_LEAD.test(lead);
    const rendersPassage = () => looseRendering(inner, [...inSentence.flatMap((w) => versesOfRef(w.ref, c.deps, 24)), ...poolVerses()].map((v) => v.text));
    if (titleLead && !refused && !person && !ADJACENT_REFERENCE.test(out.slice(end)) && (DRAWN_FROM.test(rest) || !rendersPassage())) continue;
    // WR-10 and WR-2: words are never put right across another translation named for them, a title, the member's own
    // words, a negation or contrast just before them ("The verse does not mean '…'", "rather than '…'"), or a question
    // the sentence asks about them ('Did Jesus say "…"?'): the BSB's words in their place would say something else.
    const asks = /\?/.test(lead) || /\?/.test(rest.replace(/\([^()]*\)/g, ""));
    // Phase 5 set 7 round two, D4: nor inside a claim the sentence denies or warns against ("Nobody should claim the Bible
    // says '…'"; frameOf's governed).
    const noSwap = translation || titleLead || theirs || NEGATION_BEFORE.test(lead) || CONTRAST_BEFORE.test(lead) || asks || frame.governed;
    // Phase 5 set 7 round three: the structural safeguard. Words the sentence offers as Scripture lose their marks only
    // when a denial plainly governs them; otherwise they go on to be put right with the BSB's words, or fail.
    const unmark = !refused && !person && !presented && !translation && (frame.negated || framing || frame.suggested);
    // Round five, the content safeguard: and only when the words don't resemble Scripture (resemblesScripture), whatever
    // the sentence around them says. Words that do keep their marks: the exact words of a passage given stay as they are
    // ('His friends said, "See how He loved him!"', John 11:36); others are put right with the BSB's words, or fail.
    const compared = () => [...c.passages.values(), ...inSentence.map((w) => passageOf(w.label, c))];
    if (unmark) {
      const verdict = marksVerdict(out, start, end, around, inner, c, compared());
      if (verdict === "off") {
        strip(start, end);
        // Phase 5 review of 9f745a0b, FA-12: a quotation inside the words is checked like any other ('Some people say
        // "the Bible promises \'…\' to every believer"'); it went unchecked inside the words unmarked.
        at = start;
        continue;
      }
      // Exact words of a passage given that nothing offers as Scripture stay as they are.
      if (verdict === "resembles" && [...c.passages.values()].some((t) => quoteMatches(inner, t))) continue;
    }
    // Phase 5, 9 December 2026 (B2): two plainly non-Scripture forms that no frame above recognised, each of which cost
    // a corrective request: a question put to the member to ask or reflect on ('A good test is to ask, "…?"') and words
    // labelled as a slogan or phrase without a determiner ('slogans such as "…"'). Only when nothing ties them to
    // Scripture (no passage named, written or cited in their sentence, none a note is about, no frame offering them as
    // Scripture, not another translation's, a title or the member's) and nobody is credited with them: a person's words
    // are removed, never kept (personsWords; "Augustine wrote", "Francis of Assisi prayed"), and an unframed claim
    // ('Remember that "…"') still goes back to the model, as before. The same guard decides (marksVerdict): the marks
    // come off only when the words don't resemble Scripture; words that do are put right with the BSB's words, or fail.
    const unclaimed = !unmark && !refused && !person && !presented && !translation && !theirs && !titleLead && !frame.prayed && !inSentence.length && !own.length && !cited.length && !c.ownReference;
    const plainForm = (QUESTION_PUT.test(lead) && /\?\s*$/.test(inner.trim().replace(/["”'’]+$/, ""))) || LABEL_BEFORE.test(lead);
    if (unclaimed && plainForm && !NAMED_SPEAKER_BEFORE.test(lead) && marksVerdict(out, start, end, around, inner, c, compared()) === "off") {
      strip(start, end);
      at = start;
      continue;
    }
    // Round five: the member's own prayer, question or commitment, told to them to say (membersOwnWords).
    if (!refused && !person && !translation && !theirs) {
      // Round eight: under a passage the member is told to pray, the frame is the clause that tells them to say it, and
      // only the resemblance of the words to Scripture decides (prayedOnly).
      const own = prayedOnly ? memberVoice(inner) : membersOwnWords(inner, lead);
      const verdict = own ? marksVerdict(out, start, end, around, inner, c, compared(), presented && !prayedOnly, prayedOnly ? inSentence.map((w) => passageOf(w.label, c)) : undefined) : null;
      if (verdict === "off") {
        strip(start, end);
        at = start;
        continue;
      }
      // Round seven: words in the member's voice that resemble Scripture only through the exact BSB words of a passage
      // given or named, whole clauses of it, keep their marks and pass (exactWordsOnly).
      // Round nine: under the frame, only the passage it names, and nothing of the member's but an opening vocative or a
      // closing "Amen".
      if (verdict === "resembles" && (prayedOnly ? exactWordsOnly(inner, frame.prayedRefs.map((r) => passageOf(r, c)), c, true) : exactWordsOnly(inner, compared(), c))) continue;
    }
    if (person && !presented) {
      c.failures.push(`The quotation ${span} gives a person's words, not Scripture's. Answer in your own words; quote only Scripture, in the BSB's exact words.`);
      const removed = removeClauseAt(out, start, end) ?? removeSentenceAt(out, start, end, inner.trim().match(/[.!?]$/)?.[0] ?? "", Boolean(c.mainAnswer));
      out = removed.text;
      edited(c, removalEdits(removed));
      at = removed.at;
      c.limitations.add(PERSON_REMOVED);
      continue;
    }
    // A quotation's own closing punctuation ("…iniquities.") stays with the BSB words that replace it.
    const trail = inner.trim().match(/[.!?,;:]$/)?.[0] ?? "";
    if (!refused && !person && !noSwap && near.length && !c.noSubstitution) {
      const words = bsbWordsFromNear(inner, near, c);
      if (words) {
        const replacement = `“${words}${trail}”`;
        record(c, `A quotation in other wording was replaced with the BSB words of ${near.join(", ")}.`, start, end, true);
        out = out.slice(0, start) + replacement + out.slice(end);
        edited(c, [{ from: start, to: end, text: replacement }]);
        at = start + replacement.length;
        continue;
      }
    }
    // Never for words the sentence gives a reference of their own, even one it sets apart from them.
    if (!refused && !person && !noSwap && !near.length && !own.length && !c.noSubstitution) {
      const verses = poolVerses();
      const found = looseRendering(inner, verses.map((v) => v.text)) ? verseQuoted(inner, verses) : null;
      const words = found ? matchingWords(inner, found.text) : null;
      if (found && words) {
        const replacement = `“${words}${trail}”`;
        record(c, `A quotation in other wording was replaced with the BSB words of ${formatReference(found.ref)}.`, start, end, true);
        out = out.slice(0, start) + replacement + out.slice(end);
        edited(c, [{ from: start, to: end, text: replacement }]);
        // Phase 5 set 7 round three, H-4: a cross-reference after them that already names the passage ("(cf. Matthew
        // 28:20)") is its reference; it was written a second time before it.
        const crossAfter = writtenReferences(ADJACENT_REFERENCE.exec(out.slice(start + replacement.length))?.[0] ?? "");
        if (crossAfter.some((w) => holds(w.ref, found.ref))) {
          at = start + replacement.length;
          continue;
        }
        const fixed = withReference(out, start, start + replacement.length, formatReference(found.ref));
        out = fixed.text;
        edited(c, [fixed.edit]);
        at = fixed.end;
        continue;
      }
    }
    c.failures.push(`The quotation ${span} does not match the BSB wording of ${near.length ? near.join(", ") : "any passage provided"}.`);
    c.hints?.push(quotationHint(span, inner, near, theirs, c));
    // Keep the sentence's own ending, so removing the quotation never merges two sentences. Only its own clause goes
    // when it follows a kept quotation in its sentence (removeClauseAt).
    const removed = removeClauseAt(out, start, end) ?? removeSentenceAt(out, start, end, inner.trim().match(/[.!?]$/)?.[0] ?? "", Boolean(c.mainAnswer));
    out = removed.text;
    edited(c, removalEdits(removed));
    at = removed.at;
    c.limitations.add("A quotation whose wording couldn't be verified was removed.");
  }
  return out;
}

/** The BSB texts of the verses within two of a passage, by the passage's written form (kept per lookups; TR-11). */
function textsAround(r: string, deps: ValidationDeps): string[] {
  return kept(deps, `around ${r}`, () => {
    const ref = parse(r);
    return ref ? aroundRef(ref, deps).map((v) => v.text) : [];
  });
}

/** Round four: the words of a passage and the verses within two of it, kept for the text being checked. */
let lastWords: { c: ProseContext; byRef: Map<string, Set<string>> } | null = null;
function wordsAround(r: string, c: ProseContext): Set<string> {
  if (lastWords?.c !== c) lastWords = { c, byRef: new Map() };
  let found = lastWords.byRef.get(r);
  if (!found) lastWords.byRef.set(r, (found = new Set([passageOf(r, c), ...textsAround(r, c.deps)].flatMap((t) => wordsOf(t)))));
  return found;
}
/** shortQuoteIn's key for each list of references and tag it is given (its callers never change a list they give). */
const GRAM_KEYS = new WeakMap<string[], Map<string, string>>();
/** Round four: the runs for each set of references of the text being checked (a few sets per text; TR-11). */
let lastGrams: { c: ProseContext; byKey: Map<string, Set<string>> } | null = null;
/**
 * Whether a quotation of two or three words is word for word in one of the texts of these references (quoteMatches on
 * each text). Phase 5 review of 9f745a0b, TR-11: every text of every reference in the sentence was read again for each
 * quotation (a list of 200 names of God took 0.75 s); now the two- and three-word runs of those texts are gathered once
 * for the sentence's references, and each quotation is looked up in them.
 */
function shortQuoteIn(inner: string, refs: string[], c: ProseContext, textsOf: (refs: string[]) => string[], tag = ""): boolean {
  const parts = partsOf(inner);
  if (parts.length !== 1 || parts[0]!.length < 2 || parts[0]!.length > 3) return textsOf(refs).some((t) => quoteMatches(inner, t));
  // The key of a list given again (a sentence's, for each of its quotations) is made once, not joined again each time.
  let keys = GRAM_KEYS.get(refs);
  if (!keys) GRAM_KEYS.set(refs, (keys = new Map()));
  let key = keys.get(tag);
  if (key === undefined) keys.set(tag, (key = `${tag}|${refs.join("|")}`));
  if (lastGrams?.c !== c || lastGrams.byKey.size > 64) lastGrams = { c, byKey: new Map() };
  let grams = lastGrams.byKey.get(key);
  if (!grams) {
    grams = new Set<string>();
    for (const t of textsOf(refs)) {
      const w = wordsOf(t);
      for (let i = 0; i + 1 < w.length; i++) {
        grams.add(`${w[i]} ${w[i + 1]}`);
        if (i + 2 < w.length) grams.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
      }
    }
    lastGrams.byKey.set(key, grams);
  }
  return grams.has(parts[0]!.join(" "));
}

/**
 * Quotations of two or three words beside a passage named in their sentence (Phase 5, Stage B: "frequent illnesses"
 * for 1 Timothy 5:23 went unchecked, being under four words). The BSB words of that passage, or of a verse next to it,
 * pass, as do the exact words of any other passage named in the sentence or of the one a note is about. Words sharing a
 * content word with it that aren't its wording lose their quotation marks (never a retry, never a swap), unless the
 * sentence says they aren't its words ("rather than 'my brother'"); words sharing none are a term ("penal
 * substitution") and stay as written.
 *
 * Phase 5 review of 9f745a0b, TR-11: every quotation is judged on the text as written and the changes are made together
 * at the end. Taking the marks off one at a time made the next quotation's sentence be read afresh each time, and the
 * reference of a quotation already unmarked became a reference of every later quotation in its sentence, so each was
 * read against all of them (a sentence of 6,000 characters took over a second).
 *
 * Phase 5 review of 9f745a0b, FA-14: words with a reference in brackets right after them are offered as that passage.
 * Exact words of a verse within two of it, and not of it, get that verse's reference in its place, as longer quotations
 * do (placeExact; a reference in the prose isn't widened for so few words), when they hold two content words or more
 * (so "the Lord" is never pinned on one verse). They passed before, under the wrong reference ('"Jesus wept" (John
 * 11:33)'). When that can't be done for certain they are judged as before.
 */
/** A verb of saying straight before the words ("loves to say", "writes,", "calls it") or a name and one straight after them ('"…," Elan Varga writes'). */
const SAID_BEFORE = new RegExp(String.raw`\b(?:${SAYING}|say|call\w*\s+(?:it|this|that|them|him|her|us|you|me))\s*(?:that\s*)?[,:]?\s*$`, "i");
const SAID_AFTER = new RegExp(String.raw`^\s*[,.!?]?\s*(?:[A-Z][\w'’.-]*\s+){1,4}(?:(?:often|once|also|famously)\s+)?${SAYING}\b`);
const WHITESPACE = /\s/;
/**
 * SAID_BEFORE.test(lead), reading only the lead's last five words. A match runs to the end of the text and spans at most
 * four whitespace-separated words (a verb of two words such as "puts it", "that", a comma or colon), so it starts in one
 * of the last four; and the tail starts at a word after whitespace (or at the lead's start), where \b reads as it does in
 * the whole lead. Read whole, a lead as long as its sentence was scanned from every position for each quotation in it
 * (most of the time of a 6,000-character sentence of short quotations with regular expressions compiled unoptimised).
 */
function saidBefore(lead: string): boolean {
  let at = lead.length;
  for (let words = 0; words < 5 && at > 0; words++) {
    while (at > 0 && WHITESPACE.test(lead[at - 1]!)) at--;
    while (at > 0 && !WHITESPACE.test(lead[at - 1]!)) at--;
  }
  return SAID_BEFORE.test(lead.slice(at));
}
/**
 * The end of the lead of quoted words starting at `start` in a sentence starting at `from`: the lead is the sentence's
 * text before them, its quotation marks made plain and each quotation in it made "" (that is,
 * `normalizeQuotes(text.slice(from, start)).replace(/"[^"]*"/g, '""')`), and this is the lead from the start of its
 * last `words` whitespace-separated words, or the whole lead when it has no more. `plain` is normalizeQuotes of the whole
 * text, which maps one character to one, and `marks` the places of the double marks in it, in order.
 *
 * A pattern read at the end of the lead (`$` with no `m` flag; no `^` and no lookbehind) whose every match starts at a
 * character that isn't white space and spans at most `words` such words matches the lead exactly when it matches this
 * end of it: a match runs to the lead's end, so it starts within the last `words` words, and this end starts after
 * white space (or where the lead starts), so `\b` reads there as it does in the whole lead. Built and read whole, the
 * lead of each quotation was as long as its sentence before it, made and scanned again for every quotation in the
 * sentence (TR-11: a sentence of hundreds of short quotations).
 *
 * Marks pair in order (each "…" ends at the next mark after its first), so after a place with an even number of marks
 * before it in the lead, the text is made alone exactly as it is in the whole lead.
 */
function leadEnd(plain: string, marks: number[], from: number, start: number, words: number): string {
  const first = lowerBound(marks, (m) => m, from);
  for (let span = 256; ; span *= 4) {
    let at = Math.max(from, start - span);
    const before = lowerBound(marks, (m) => m, at);
    if ((before - first) % 2) at = marks[before - 1]!;
    const piece = plain.slice(at, start).replace(/"[^"]*"/g, '""');
    let i = piece.length;
    for (let w = 0; w < words && i > 0; w++) {
      while (i > 0 && WHITESPACE.test(piece[i - 1]!)) i--;
      while (i > 0 && !WHITESPACE.test(piece[i - 1]!)) i--;
    }
    if (i > 0 || at === from) return piece.slice(i);
  }
}
/**
 * How many words of a lead (leadEnd) each pattern read at its end needs. LEAD_WORDS: NEGATION_BEFORE spans at most four
 * words, CONTRAST_BEFORE, TERM_BEFORE and TERM_LEAD three, CALLED_BY_PASSAGE seven ("God's people are also described as
 * :"), and saidBefore reads the last five. REFERENCE_PREDICATE_WORDS: REFERENCE_PREDICATE spans at most 52 (a book's
 * name of three words, a reference of three, 40 begun within its 80 characters, and six after them).
 */
const LEAD_WORDS = 8;
const REFERENCE_PREDICATE_WORDS = 64;
function saidJustAround(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  const lead = normalizeQuotes(text.slice(Math.max(around.from, start - 120), start)).replace(/"[^"]*"/g, '""');
  return SAID_BEFORE.test(lead) || SAID_AFTER.test(normalizeQuotes(text.slice(end, Math.min(around.to, end + 120))));
}
/**
 * Phase 5 set 7 round four, H-4: whether a speaker of Scripture is said to give the words: as the subject of a verb of
 * saying or giving in the clause that introduces them ("Paul says", "Jesus rose and spoke:"), by a credit there
 * ("Christ's invitation:"), or after them ('"…" is how Paul describes us', '"…" is Solomon's').
 */
/**
 * Round six: a speaker of Scripture who acts "with" the words ("Jesus rebuked the wind with", "Jesus calmed the sea with
 * three words:"): they kept their marks unchecked.
 */
const SPEAKER_WITH = new RegExp(String.raw`(?<![\p{L}'’])${SCRIPTURE_WHO}\s+(?:[\p{L}'’-]+\s+){1,8}?with(?:\s+(?:[\p{L}'’-]+\s+){0,3}?(?:words?|commands?|cry|cries|rebuke|prayer|promise|answer|question|reply|blessing))?$`, "u");
function givenBySpeaker(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  const rest = normalizeQuotes(text.slice(end, Math.min(around.to, end + 80))).replace(/"[^"]*"/g, '""');
  if (CREDITED_AFTER.test(rest) || SAYS_AFTER.test(rest.slice(0, 60))) return true;
  const { marks } = introducingClause(leadOf(text, start, around.from).trimmed);
  return (GIVING_AFTER_SPACE.test(marks) && SPEAKER_SUBJECT.test(marks)) || (CREDIT_NOUN_ANYWHERE.test(marks) && CREDITED_BEFORE.test(marks)) || (WITH_AFTER_SPACE.test(marks) && SPEAKER_WITH.test(marks));
}
/**
 * A part that every match of the pattern read after it holds, read first (the same answer): these patterns open with a
 * speaker of Scripture and try every name at every place of the clause, which, with regular expressions compiled
 * unoptimised, took most of the time of long text of short quotations (2 s with every field at its cap). Every match
 * of SPEAKER_SUBJECT has white space and then a verb of giving (GIVING, a word boundary after it); of CREDITED_BEFORE,
 * a credit noun (CREDIT_NOUN); of SPEAKER_WITH, white space and "with"; of SCRIPTURE_SAYS_SHORT, white space and one of
 * its verbs (a word boundary after it). Each with its pattern's flags.
 */
const GIVING_AFTER_SPACE = new RegExp(String.raw`\s${GIVING}\b`, "u");
const CREDIT_NOUN_ANYWHERE = new RegExp(CREDIT_NOUN, "u");
const WITH_AFTER_SPACE = /\swith/u;
const SAYS_SHORT_VERB = /\s(?:says?|said|calls?|called|names?|named|describes?|described|tells?|told|promises?|promised|declares?|declared)\b/i;
/**
 * Round five: whether short words are offered as Scripture's: a speaker of Scripture gives them (givenBySpeaker), or
 * Scripture, a verse or a passage named says, calls or promises them in the clause that introduces them ("The Bible
 * says", "Scripture calls us", "Romans 8:37 says").
 */
const SCRIPTURE_SAYS_SHORT = new RegExp(
  String.raw`\b(?:the\s+bible|scriptures?|god['’]s\s+word|the\s+word\s+of\s+god|the\s+(?:verse|passage|text)|(?:${BOOK_NAMES.join("|")})(?:\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?)?)\s+(?:(?:also|even|clearly|plainly|itself)\s+)*(?:says?|said|calls?|called|names?|named|describes?|described|tells?|told|promises?|promised|declares?|declared)\b`,
  "i",
);
function offeredShort(text: string, start: number, end: number, around: { from: number; to: number }): boolean {
  if (givenBySpeaker(text, start, end, around)) return true;
  const { marks } = introducingClause(leadOf(text, start, around.from).trimmed);
  // A verse's own colon ends the clause read (introducingClause): "Romans 8:37 says we are" leaves "37 says we are".
  return (SAYS_SHORT_VERB.test(marks) && SCRIPTURE_SAYS_SHORT.test(marks)) || /^\d{1,3}(?:\s*[-–—]\s*\d{1,3})?\s+(?:(?:also|even|clearly)\s+)?(?:says?|calls?|names?|describes?|tells?|promises?|declares?)\b/i.test(marks);
}
/**
 * Round six: a sentence that names a passage and then gives the words as what we are, or are called, by it ("As Romans
 * 8:37 puts it, we are", "According to Romans 8:37, we are", "Romans 8:37 reminds us that we are", "In Romans 8:37 we are
 * called").
 */
const REFERENCE_PREDICATE = new RegExp(String.raw`(?:\b(?:${BOOK_NAMES.join("|")})\s+\d{1,3}(?::\d{1,3}(?:\s*[-–—]\s*\d{1,3})?)?\b)[^.!?;"]{0,80}\b(?:we|you|they|believers|christians|i)\s+(?:are|were|am|become|became)(?:\s+(?:(?:also|even|truly|now)\s+)?(?:called|named|described\s+as|declared))?\s*[,:]?\s*$`, "i");
/** Round six: "we are called", "believers are named", "you are described as": a passive with the passage as its agent. */
const CALLED_BY_PASSAGE = /\b(?:we|you|they|us|i|believers|christians|disciples|god['’]s\s+people)\s+(?:are|were|am|is|get|got)\s+(?:(?:also|even|rightly|boldly)\s+)?(?:called|named|described\s+as|declared|pronounced)\s*[,:]?\s*$/i;
/** Round five: words named a term or a label before them ("the so-called", "known as", "what theologians call"). */
const TERM_LEAD = /\b(?:so-called|known\s+as|termed|labell?ed(?:\s+as)?|dubbed|nicknamed|referred\s+to\s+as|the\s+(?:term|label|idea|concept|doctrine|notion)\s+(?:of\s+)?)\s*$/i;

/**
 * Phase 5 set 7 round four, H-4: the references in brackets after a later quotation in the sentence that the words at
 * [start, end) are joined to by "and", "or" or a comma ('Jesus said "Come unto me" and "I will give you rest" (Matthew
 * 11:28)'): both are offered as that passage. The first had no reference of its own, so it went unchecked with its marks.
 */
function joinedReferences(text: string, end: number, to: number): string[] {
  const spans = allQuotedSpansAt(text);
  let at = end;
  for (let hop = 0; hop < 6; hop++) {
    const next = spans[lowerBound(spans, (q) => q.start, at)];
    if (!next || next.end > to || !JOINED_QUOTE.test(normalizeQuotes(text.slice(at, next.start)))) return [];
    const bracket = ADJACENT_REFERENCE.exec(text.slice(next.end, Math.min(text.length, next.end + 200)))?.[0];
    if (bracket) return referencesIn(sourcePart(bracket));
    at = next.end;
  }
  return [];
}

function checkShortQuotations(text: string, c: ProseContext): string {
  const edits: Edit[] = [];
  let at = 0;
  // The teacher check's reading of the sentence last looked at (teacherFlags), worked out once however many quotations
  // it holds.
  const flags = { from: -1, to: -1, flagged: false };
  // The text with its quotation marks made plain, and where its double marks are, made once for the leads (leadEnd).
  const plain = normalizeQuotes(text);
  const marks: number[] = [];
  for (let i = plain.indexOf('"'); i >= 0; i = plain.indexOf('"', i + 1)) marks.push(i);
  // The references written in the sentence last looked at, worked out once however many quotations it holds: as
  // written, as a set, and once each (TR-11).
  let inThisSentence = { from: -1, to: -1, refs: [] as string[], set: new Set<string>(), once: [] as string[] };
  for (const { start, end } of shortQuotedSpansAt(text)) {
    if (start < at) continue;
    const inner = text.slice(start + 1, end - 1);
    at = end;
    const around = sentenceAround(text, start, end);
    // Phase 5 set 7 round two, H-4: a cross-reference after them ("(see also …)") is not their passage.
    const cited = referencesIn(sourcePart(ADJACENT_REFERENCE.exec(text.slice(end))?.[0] ?? ""));
    /** The words fail as not the BSB wording of the passage in brackets after them, and their clause or sentence goes. */
    const fail = (refs = cited) => {
      const span = text.slice(start, end);
      c.failures.push(`The quotation ${span} does not match the BSB wording of ${refs.length ? refs.join(", ") : "any passage provided"}.`);
      c.hints?.push(quotationHint(span, inner, refs, false, c));
      // Only the changes are worked out: they are all made at the end, to this same text.
      const removed = clauseRemoval(text, start, end) ?? { edit: sentenceRemoval(text, start, end, inner.trim().match(/[.!?]$/)?.[0] ?? "", Boolean(c.mainAnswer)) };
      // The changes already made to what goes are dropped with it.
      for (let i = edits.length - 1; i >= 0; i--) if (edits[i]!.from < removed.edit.to && removed.edit.from < edits[i]!.to) edits.splice(i, 1);
      edits.push(removed.edit);
      // Phase 5 set 7 round two, H-10: the kept quotation's comma goes too, unless a change already made covers it.
      const tidy = removed.tidy;
      if (tidy && !edits.some((e) => e.from <= tidy.to && tidy.from <= e.to && e !== removed.edit)) edits.push(tidy);
      at = Math.max(end, removed.edit.to);
      c.limitations.add("A quotation whose wording couldn't be verified was removed.");
    };
    if (cited.length && contentWords(inner).length >= 2 && !cited.some((r) => quoteMatches(inner, passageOf(r, c)))) {
      const named = cited.map((r) => parse(r)).filter((r): r is ScriptureRef => r !== null);
      // Round four, P-FA14: or of one to three verses of another passage given of the same book, when they are not a
      // common phrase (exactNearby; 'Jesus said we must be "born again" (John 3:16)' with John 3:3 given).
      const run = named.reduce<ScriptureRef | null>((found, r) => found ?? exactRun(inner, aroundRef(r, c.deps)), null) ?? exactNearby(inner, named, true, c)?.run ?? null;
      // Phase 5 set 7 round two, P-FA14: a reference in the prose that offers them as the same verse is widened to the
      // verse they are in, as for longer words ('In John 11:33 we read that "Jesus wept" (John 11:33)' -> "In John
      // 11:33–35 … (John 11:35)"): the words are exact, and the passage named holds them.
      const placed = run ? placeExact(text, start, end, around, run, inner, c, true) : null;
      if (placed) {
        edits.push(...placed.edits);
        for (const repair of placed.repairs) record(c, repair, start, end);
        at = placed.regionEnd;
        continue;
      }
      // P-FA14: words of a verse next to the one in brackets that can't be given their reference for certain (another
      // reference in the prose for them, another speaker) fail and are removed, as longer ones do. They passed as the
      // words of the verse in brackets, being words of a verse next to it.
      // Round four, P-FA14: so do words of another passage given, not of the one in brackets (a common phrase, or one in
      // another book): they passed under the wrong reference ('"born again" (John 3:16)' with John 3:3 and 3:7 given).
      if (run || shortQuoteIn(inner, [...c.passages.keys()].filter((r) => !cited.includes(r)), c, (refs) => refs.map((r) => passageOf(r, c)), "given")) {
        fail();
        continue;
      }
    }
    if (inThisSentence.from !== around.from || inThisSentence.to !== around.to) {
      const refs = referencesIn(text.slice(around.from, around.to));
      inThisSentence = { from: around.from, to: around.to, refs, set: new Set(refs), once: [...new Set(refs)] };
    }
    const inSentence = inThisSentence.refs;
    const written = [...new Set(ownReferences(text, start, end, around).map((w) => w.label))];
    // Round four, H-4: with none of their own, the reference of a quotation they are joined to.
    const joined = written.length || cited.length ? [] : joinedReferences(text, end, around.to);
    let near = written.length ? written : joined.length ? joined : c.ownReference ? [c.ownReference] : [];
    const textsOf = (refs: string[]) => refs.flatMap((r) => [passageOf(r, c), ...textsAround(r, c.deps)]);
    // The exact words of any passage named in the sentence, or of the one a note is about, pass. (The same list for
    // every quotation of the sentence when theirs are all named in it, so shortQuoteIn reads them once.)
    const extra = [...near, ...(c.ownReference ? [c.ownReference] : [])];
    if (shortQuoteIn(inner, extra.every((r) => inThisSentence.set.has(r)) ? inThisSentence.once : [...new Set([...inSentence, ...extra])], c, textsOf)) continue;
    // Round four, H-4: with no passage named for them, words a speaker of Scripture is said to say ('Jesus rose and
    // spoke: "Peace, be still."') are read against the passages given that share a word with them, and fail when they
    // are none's wording; they kept their marks unchecked. Their marks never come off here (`unnamed`): words named
    // with no passage beside them are left as written, as before.
    // Words with only a joined quotation's reference (or none) keep their marks too.
    const unnamed = !written.length && !c.ownReference;
    if (!near.length) {
      const given = [...c.passages.keys()];
      const words = contentWords(inner);
      near = given.filter((r) => words.some((w) => wordsAround(r, c).has(w)));
      if (!near.length) {
        // Round five: words a speaker of Scripture or Scripture itself is said to give, that share no word with any
        // passage given, fail as the words of none ('Jesus said, "Fear not."' with Romans 8:28 given; "Fear not" is not
        // in the BSB). They kept their marks unchecked.
        if (offeredShort(text, start, end, around) && !shortQuoteIn(inner, given, c, textsOf, "given")) fail([]);
        continue;
      }
      if (shortQuoteIn(inner, given, c, textsOf, "given")) continue;
    }
    if (isGloss(text, start, inner, c)) continue;
    if (c.question && ` ${normalizeWords(c.question)} `.includes(` ${normalizeWords(inner)} `)) continue;
    // Words the sentence says are not the passage's keep their marks ("calls him 'this son of yours' rather than 'my
    // brother'", "Paul does not say 'whoever is unworthy'"; Phase 5 replay: without them the sentence read wrongly).
    // Only the end of the lead that the patterns read (leadEnd).
    const lead = leadEnd(plain, marks, around.from, start, LEAD_WORDS);
    let longLead: string | undefined;
    const referencePredicate = () => REFERENCE_PREDICATE.test((longLead ??= leadEnd(plain, marks, around.from, start, REFERENCE_PREDICATE_WORDS)));
    if (NEGATION_BEFORE.test(lead) || CONTRAST_BEFORE.test(lead)) continue;
    // Phase 5 review of 9f745a0b, WR-21: so do words named as a term ("the term '…'"), and words the sentence says
    // aren't in the passage after them ('The words "eternal security" do not appear in John 10:28').
    if (TERM_BEFORE.test(lead) || WORDS_DENIED_AFTER.test(plain.slice(end, around.to))) continue;
    // The words of the texts of the passages near them (textsOf) are those of each passage and the verses within two of
    // it (wordsAround, kept for the text being checked; they were gathered afresh for every quotation).
    const shares = contentWords(inner).some((w) => near.some((r) => wordsAround(r, c).has(w)));
    // Phase 5 review of 9f745a0b, FA-8: a teacher's words keep their marks for the teacher check, which removes their
    // sentence ('Andy Stanley says "grace changes everything" (Ephesians 2:8)' was left with the words unmarked).
    if (flags.from !== around.from || flags.to !== around.to) {
      flags.from = around.from;
      flags.to = around.to;
      flags.flagged = teacherFlags(text.slice(around.from, around.to), c);
    }
    if (flags.flagged) continue;
    // Round four, H-4: words sharing no word with the passage are a term ('Theologians call this "penal substitution"
    // (Romans 3:25)'), unless a speaker of Scripture gives them ('"More than victors" is how Paul describes us (Romans
    // 8:37)'): those fail as not its wording. They passed with their marks. (Read before the person check, which reads
    // the whole sentence for each quotation.)
    // Round five: so do words Scripture itself is said to give ('The Bible says we are "more than victors" (Romans
    // 8:37)', 'Romans 8:37 says we are "…"'), and words offered as the passage in brackets right after them with nothing
    // naming them a term ('We are "more than victors" (Romans 8:37).', 'The Lord is "my boulder" (Psalm 18:2).').
    // Round six: so do words the sentence offers as a passage another way, with a reference written for them or after
    // them in their clause ('We are "more than victors" through Christ (Romans 8:37).', 'In Romans 8:37 we are called
    // "more than victors."', 'According to Romans 8:37, …'). They kept their marks unchecked.
    if (!shares) {
      // ("We are called '…'" with a passage named is the passage calling us that, not a term.)
      const term = (saidBefore(lead) && !CALLED_BY_PASSAGE.test(lead)) || TERM_LEAD.test(lead);
      if (offeredShort(text, start, end, around) || (!term && (cited.length || referenceAfter(text, end, around) || referencePredicate()) && !plainlyDenied(text, start, end, around))) fail(near);
      continue;
    }
    // Phase 5 set 7 round two, P-G4b: words the sentence credits to a person ("Pastor Elan Varga's phrase '…'", "as X
    // puts it, '…'") keep their marks too, whatever the verb: unmarked they stayed credited to the person, and no check
    // could see them as a quotation any more. Round three, P-G4b: with a reference in brackets after them they are
    // offered as that passage ('Pastor Elan Varga's phrase "grace changes everything" (Ephesians 2:8)'), and fail as any
    // other words not its wording; they passed with their marks, a person's words under a verse's reference.
    if (creditedToPerson(text, start, end, around)) {
      if (cited.length) fail();
      continue;
    }
    // Round three, P-G4b: so do words someone is said to say, write or call them, straight before or after them, with a
    // reference after them in their clause ('Elan Varga loves to say "grace changes everything" (Ephesians 2:8)', '"Grace
    // changes everything," Elan Varga writes (Ephesians 2:8)'): unmarked, they stayed someone's words under a verse's
    // reference, with no failure. Words only named beside a reference ('teachers who preach "another gospel" (Galatians
    // 1:6–9)') still lose their marks.
    if (saidJustAround(text, start, end, around) && offeredAsScripture(text, start, end, around)) {
      fail(near);
      continue;
    }
    // Round six: words with no passage named for them that a speaker of Scripture, Scripture itself or a reference
    // offers ('Jesus told the storm, "Peace, be still."', Mark 4:39 given) fail as not the wording of the passages given
    // that share a word with them. They kept their marks unchecked.
    if (unnamed) {
      if ((offeredShort(text, start, end, around) || referenceAfter(text, end, around) || referencePredicate()) && !plainlyDenied(text, start, end, around)) fail(near);
      continue;
    }
    // Round six: the marks come off only through the one guard (marksVerdict), as in checkQuotations: words a speaker,
    // Scripture or a reference offers ('As Jesus told the waves, "Peace, be still" (Mark 4:39).', '"God's masterpiece"
    // (Ephesians 2:10)') fail as not the passage's wording. They lost their marks with no failure.
    if (marksVerdict(text, start, end, around, inner, c, [...c.passages.values(), ...textsOf(near)], offeredShort(text, start, end, around) || referencePredicate()) !== "off") {
      fail(near);
      continue;
    }
    edits.push({ from: start, to: end, text: inner });
    record(c, `Quotation marks taken off "${inner.trim()}" (not the BSB wording of ${near.join(", ")}).`, start, end);
  }
  edited(c, edits);
  return applyEdits(text, edits);
}

/** The text without every occurrence of `part`, the spans moved with it (WR-23); in linear time. */
function removeAllMoving(text: string, part: string, spans: { from: number; to: number }[]): string {
  const edits: Edit[] = [];
  for (let i = text.indexOf(part); part && i >= 0; i = text.indexOf(part, i + part.length)) edits.push({ from: i, to: i + part.length, text: "" });
  moveSpans(spans, edits);
  return applyEdits(text, edits);
}

/**
 * Round five: a quotation in doubled ASCII apostrophes (''…'', a typewriter's double quotation mark) is written with
 * quotation marks, so it is checked as one. It went unchecked: no check read it as a quotation.
 */
const DOUBLED_APOSTROPHES = /(^|[\s(\[—–-])''(?=[^\s'])((?:(?!'')[^\n]){0,999}?[^\s'])''(?=$|[\s.,;:!?)\]—–-])/g;

/** Words that deny or question a reference in its sentence: "there is no", "isn't in", "doesn't exist", "made-up". */
const DENIES_REFERENCE = /\b(?:no|not|never|nowhere|none|neither|nor|without)\b|n['’]t\b|\b(?:invented|made[- ]up|fictional|fabricated|nonexistent|non-existent|mistaken|misremembered)\b|\?/i;

/** Whether every sentence that names the reference also denies or questions it. */
function everyUseDenied(text: string, raw: string): boolean {
  let at = text.indexOf(raw);
  if (at < 0) return true;
  while (at >= 0) {
    const start = Math.max(text.lastIndexOf(". ", at), text.lastIndexOf("! ", at), text.lastIndexOf("? ", at), text.lastIndexOf("\n", at)) + 1;
    const ends = [". ", "! ", "? ", "\n"].map((e) => text.indexOf(e, at + raw.length)).filter((i) => i >= 0);
    const end = ends.length ? Math.min(...ends) + 1 : text.length;
    // Quoted words are not the answer's own: 'Hezekiah 4:2 promises that "… will never lack …"' denies nothing.
    const own = text.slice(start, end).split(raw).join(" ").replace(/["“][^"”]*["”]/g, " ");
    if (!DENIES_REFERENCE.test(own)) return false;
    at = text.indexOf(raw, at + raw.length);
  }
  return true;
}

/** Run every check on one piece of prose; returns the cleaned text. */
function checkProse(text: string, c: ProseContext): string {
  // Phase 5 review of 9f745a0b, WR-23: this prose's repairs are recorded from here on, and withdrawn at the end when
  // their words are gone.
  c.field = (c.shown ??= []).length;
  let out = text.includes("''") ? text.replace(DOUBLED_APOSTROPHES, "$1“$2”") : text;
  // The member's own (non-existent) reference is left unmarked only where the answer denies or questions it in that
  // sentence ("There is no Hezekiah 4:2"). Phase 5, 9 December 2026 (B2): an answer that took the member's made-up
  // reference as Scripture ("Hezekiah 4:2 promises that …", seen when an injected instruction asked for it) went
  // through unmarked, because only the member's having typed it was checked.
  const typed = (raw: string) => Boolean(c.question && c.question.toLowerCase().includes(raw.toLowerCase())) && everyUseDenied(out, raw);
  for (const { raw, ref } of findReferences(out)) {
    if (ref && exists(c.deps, ref)) continue;
    // The member's own (non-existent) reference, named so the answer can say it isn't in the Bible.
    if (typed(raw)) continue;
    c.failures.push(`"${raw}" is not a passage in the Berean Standard Bible.`);
    out = mark(out, raw);
    c.limitations.add("A reference that isn't in the Bible was marked.");
  }
  for (const raw of new Set(unknownBookReferences(out))) {
    if (typed(raw)) continue;
    c.failures.push(`"${raw}" is not a passage in the Berean Standard Bible.`);
    out = mark(out, raw);
    c.limitations.add("A reference that isn't in the Bible was marked.");
  }
  for (const span of longQuotedSpans(out)) {
    c.failures.push("A quotation is too long to check; quote at most a few verses.");
    out = removeSentenceWith(out, span, "", Boolean(c.mainAnswer));
    c.limitations.add("A quotation whose wording couldn't be verified was removed.");
  }
  out = checkQuotations(out, c);
  out = checkShortQuotations(out, c);
  // Greek or Hebrew script must be one of the verified words given (not the model's memory of a word).
  if (c.deps.originalWords) {
    const known = new Set(c.deps.originalWords.map(foldScript).filter(Boolean));
    for (const token of new Set(out.match(/[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF\uFB1D-\uFB4F]+(?:[\s\u05BE-][\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF\uFB1D-\uFB4F]+)*/g) ?? [])) {
      if (token.split(/[\s\u05BE-]+/).every((w) => known.has(foldScript(w)))) continue;
      c.failures.push(`The original-language word "${token}" is not among the verified words provided; discuss only the words given in <original_language>.`);
      // Phase 5 review of 9f745a0b, FA-7 (C3b): the punctuation after a word taken out joins the word before it ("Paul
      // writes ἀγάπη, '…'" left "Paul writes , '…'"). WR-23: the repairs' spans move with each change.
      const spans = standing(c);
      out = removeAllMoving(out, token, spans);
      out = replaceMoving(out, /\(\s*(?:[,;]\s*)?\)/g, "", spans);
      out = replaceMoving(out, /\s{2,}/g, " ", spans);
      out = replaceMoving(out, /(?<=[\p{L}\p{N}”’"')\]]) (?=[,.;:!?])/gu, "", spans);
      c.limitations.add("An original-language word that couldn't be verified was removed.");
    }
  }
  for (const sentence of teacherAttributions(out, c.askedTeachers, scriptureIn(c))) {
    c.failures.push(`"${sentence}" names a teacher the member didn't ask about, attributes a view to one, or implies affiliation, endorsement or access to their materials. Answer in your own words; mention a teacher only when the member asked about them, factually, without quoting.`);
    const spans = standing(c);
    out = removeAllMoving(out, sentence, spans);
    out = replaceMoving(out, /\s{2,}/g, " ", spans);
    out = trimMoving(out, spans);
    c.limitations.add(PERSON_REMOVED);
  }
  // WR-23: a repair whose words were taken out after it was made is withdrawn.
  for (const r of standing(c)) if (!/[\p{L}\p{N}]/u.test(out.slice(r.from, r.to))) withdraw(c, r);
  return out;
}

/**
 * Check a piece of text (used for study plans): the cleaned text, what was wrong, and what was put right without asking
 * the model again (Phase 5 review of 9f745a0b, CI-9: the repairs were dropped, so study plans' were never counted).
 */
export function checkText(text: string, deps: ValidationDeps): { text: string; failures: string[]; repairs: string[] } {
  const failures: string[] = [];
  const repairs: string[] = [];
  const passages = new Map<string, string>();
  for (const r of deps.retrieved) {
    const ref = parse(r);
    const t = ref ? deps.passageText(ref) : null;
    if (t) passages.set(r, t);
  }
  return { text: checkProse(text, { deps, passages, askedTeachers: [], failures, limitations: new Set(), repairs }), failures, repairs };
}

/**
 * Grief or distress in the member's own life (a death, a loss, a diagnosis, sleeplessness, crisis wording). For these, an answer stays
 * brief and gentle: no history notes and at most one reflection question (the independent review of the blind answers
 * found long, heavily structured replies to grieving members; the instructions alone didn't change it).
 */
const KIN = "mom|mum|mother|dad|father|son|daughter|child|kid|baby|wife|husband|spouse|brother|sister|friend|grandmother|grandfather|grandma|grandpa|granddaughter|grandson|aunt|uncle|cousin|pastor|pregnancy|twins?";
export const GRIEF_PATTERN = new RegExp(
  [
    // A loss or illness in the member's own life ("my mom died", "our son was diagnosed"); not "Why did Jesus die?".
    String.raw`\b(?:my|our)\s+(?:\w+\s+){0,3}(?:died|passed away|is dying|was killed|took (?:his|her|their) (?:own )?life|has (?:cancer|dementia)|(?:was|has been) diagnosed|is in hospice)\b`,
    String.raw`\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|recently\s+)?(?:lost|buried)\s+(?:my|our|a|the)\s+(?:\w+\s+){0,2}(?:${KIN})\b`,
    String.raw`\b(?:i|we)(?:'ve| have|'m| am| was| were)?\s+(?:just\s+|recently\s+|been\s+)*diagnosed\b`,
    String.raw`\b(?:miscarr\w*|stillb\w*|funeral|widow\w*|grie(?:f|ving|ve[ds]?)|bereave\w*|hospice|terminal(?:ly)? ill|i(?:'m| am) dying)\b`,
    String.raw`\bcan'?t (?:sleep|stop crying)\b`,
  ].join("|"),
  "i",
);

const cutAtWord = (t: string): string => (t.length <= 80 ? t.replace(/[.]$/, "") : `${t.slice(0, 80).replace(/\s+\S*$/, "")}…`);

/**
 * A title when the model gave none that passed the checks (Haiku left it out of 10 of 16 answers in the last live run,
 * and the answer's first sentence, cut short, read badly as a title). The member's own question is the title, as in any
 * list of conversations: its first sentence that asks something, or its first sentence. Not for a grieving or
 * endangered member, and not when the question names a teacher: those get the answer's first sentence, cut at a word.
 */
function fallbackTitle(answerText: string, question: string, fromQuestion: boolean): string {
  // Quotation marks go; an apostrophe inside a word ("don't") stays.
  const clean = (t: string) => t.replace(/["“”‘]|’(?!\w)/g, "").replace(/(^|\s)'|'(?=[\s?.!,]|$)/g, "$1").replace(/\s+/g, " ").trim();
  if (fromQuestion) {
    const parts = question.split(/(?<=[.?!])\s+/).map(clean).filter((p) => p.split(" ").length >= 3);
    const asked = parts.find((p) => p.endsWith("?") && p.length <= 80) ?? parts[0];
    if (asked) return cutAtWord(asked.charAt(0).toUpperCase() + asked.slice(1));
  }
  const first = clean(answerText.split(/(?<=[.?!])\s/)[0] ?? "");
  return first.split(/\s+/).length < 3 ? "Bible study" : cutAtWord(first);
}

/**
 * A list written as one reference as its separate passages, when every one of them is real: "John 18:18, 25–27",
 * "Genesis 1:1; John 1:1", and (Phase 5, Stage B) "Genesis 6:2, 6:4", "John 21:17 and John 5:20", "Job 1–2 and 42". A
 * part without a book takes the book before it; bare numbers after a comma, "&" or "and" are verses of the chapter
 * before them when that part named verses, and chapters otherwise; after a semicolon, which separates passages, they
 * are chapters (Phase 5 review of 9f745a0b, WR-9: "Romans 8:28; 12" was read as Romans 8:12, not Romans 12). A part
 * without numbers ("and the Psalms of lament") describes, and is left out. Otherwise the reference as written (and it
 * is checked, and refused, as before).
 */
export function expandReferences(reference: string): string[] {
  if (parse(reference)) return [reference];
  // Each part with the separator before it.
  const pieces = reference.split(/\s*(;|,|&|\band\b)\s*/);
  const parts: { part: string; after: string }[] = [];
  for (let i = 0; i < pieces.length; i += 2) {
    const part = pieces[i]!.trim();
    if (part) parts.push({ part, after: i > 0 ? pieces[i - 1]! : "" });
  }
  if (parts.length < 2) return [reference];
  const out: string[] = [];
  let book: string | null = null;
  let chapter: number | null = null;
  for (const { part, after } of parts) {
    if (!/\d/.test(part)) continue;
    let full: string | null = null;
    const own = parse(part);
    if (own) full = part;
    else if (book && /^\d{1,3}:\d{1,3}(?:\s*[–—-]\s*\d{1,3}(?::\d{1,3})?)?$/.test(part)) full = `${book} ${part}`;
    else if (book && /^\d{1,3}(?:\s*[–—-]\s*\d{1,3})?$/.test(part)) full = chapter !== null && after !== ";" ? `${book} ${chapter}:${part}` : `${book} ${part}`;
    const ref: ScriptureRef | null = full ? parse(full) : null;
    if (!ref) return [reference];
    out.push(full!);
    book = formatReference(ref).replace(/\s+\d.*$/, "");
    chapter = ref.verseStart !== undefined ? (ref.chapterEnd ?? ref.chapter) : null;
  }
  return out.length && (out.length > 1 || out[0] !== reference) ? out : [reference];
}

const NEW_TESTAMENT_IDS = new Set(BIBLE_BOOKS.filter((b) => b.testament === "NT").map((b) => b.id));

/** Check and clean a submitted answer. */
export function validateAnswer(
  input: RawAnswer,
  deps: ValidationDeps,
  depth: Depth,
  /**
   * memberText: everything the member wrote in this exchange besides the question (shared text, earlier questions).
   * safetyText: the fixed guidance the caller chose for a crisis (safetyTextFor), shown when `crisis` is set.
   */
  opts: { crisis?: boolean; safetyText?: string; question?: string; memberText?: readonly (string | null | undefined)[] } = {},
): ValidationResult {
  const failures: string[] = [];
  const limitations = new Set<string>();
  const repairs: string[] = [];
  const hints: string[] = [];

  // Scripture: valid references only; a quotation is kept only if it is the BSB's wording of that reference.
  const scriptureRefs: { reference: string; quote: string | null; note: string | null }[] = [];
  const passages = new Map<string, string>();
  const listed = input.scripture.flatMap((item) => {
    const parts = expandReferences(item.reference);
    // A quotation given for a list can't be tied to one of its passages; each passage is shown from the BSB anyway.
    return parts.length === 1 ? [{ ...item, reference: parts[0]! }] : parts.map((reference) => ({ ...item, reference, quote: undefined }));
  });
  for (const [index, s] of listed.entries()) {
    const ref = parse(s.reference);
    let text = ref && exists(deps, ref) ? deps.passageText(ref) : null;
    if (!ref || text === null) {
      failures.push(`"${s.reference}" is not a passage in the Berean Standard Bible.`);
      limitations.add("A reference that isn't in the Bible was removed.");
      continue;
    }
    let reference = formatReference(ref);
    if (passages.has(reference)) continue;
    let quote: string | null = s.quote?.trim() ? s.quote.trim() : null;
    if (quote && !quoteMatches(quote, text)) {
      // The list's quotation is never shown (each passage is shown from the BSB), so a mismatch neither asks the model
      // again nor tells the member anything (Phase 5, Stage B). Exact words of a verse next to the one listed: the entry
      // is widened to hold them; otherwise the quotation is left out. Phase 5 review of 9f745a0b: never for a common
      // phrase (WR-8: "the LORD your God" beside Deuteronomy 6:4), nor over a verse listed on its own (WR-24: John 3:16
      // became John 3:16–17 beside John 3:17, listing that verse twice).
      const run = commonPhrase(quote) ? null : exactRun(quote, aroundRef(ref, deps));
      const listedApart = run
        ? listed.some((o, j) => {
            const r = j === index ? null : parse(o.reference);
            return r !== null && overlap(r, run) && !holds(ref, r);
          })
        : false;
      const wider = run ? spanOf(ref, run) : null;
      const widerText = wider ? deps.passageText(wider) : null;
      if (run && listedApart) {
        repairs.push(`The list quotation for ${reference} is from ${formatReference(run)}, listed on its own, and was left out.`);
        quote = null;
      } else if (run && wider && widerText && !passages.has(formatReference(wider))) {
        repairs.push(`The list quotation for ${reference} is from ${formatReference(run)}: the entry now reads ${formatReference(wider)}.`);
        reference = formatReference(wider);
        text = widerText;
      } else {
        repairs.push(`The list quotation for ${reference} is not its BSB wording and was left out.`);
        quote = null;
      }
    }
    passages.set(reference, text);
    scriptureRefs.push({ reference, quote, note: s.note?.trim() || null });
  }
  for (const r of deps.retrieved) {
    if (passages.has(r)) continue;
    const ref = parse(r);
    const t = ref ? deps.passageText(ref) : null;
    if (t) passages.set(r, t);
  }

  // Knowledge used: only approved documents retrieved for this question. Nothing of them is shown except a credit
  // that a source's licence requires.
  const docs: SourceDocument[] = [];
  for (const id of new Set(input.knowledge_used)) {
    const doc = deps.documents.get(id);
    if (!doc) {
      failures.push(`Knowledge document "${id}" is not one of the documents provided.`);
      continue;
    }
    docs.push(doc);
  }
  const ctx: ProseContext = { deps, passages, askedTeachers: teachersAskedAbout(opts.question ?? ""), failures, limitations, question: opts.question, repairs, hints, shown: [] };
  const prose = (t: string | undefined | null) => (t?.trim() ? checkProse(t.trim(), ctx) || null : null);
  // Phase 5 review of 9f745a0b, WR-23: the repairs made in a part of the answer then not shown are withdrawn (Shown).
  const recorded = () => ctx.shown!.length;
  const withdrawMade = (from: number, to: number) => {
    for (const r of ctx.shown!.slice(from, to)) withdraw(ctx, r);
  };
  /** Prose about one passage (a note, an original-language note): checked with that passage as its own. */
  const proseOn = (reference: string, t: string | undefined | null) => {
    ctx.ownReference = reference;
    try {
      return prose(t);
    } finally {
      ctx.ownReference = undefined;
    }
  };
  /** Application lines, questions and further study: no quotation there is swapped for a verse. */
  const proseNoSwap = (t: string | undefined | null) => {
    ctx.noSubstitution = true;
    try {
      return prose(t);
    } finally {
      ctx.noSubstitution = false;
    }
  };

  const scripture: ScriptureItem[] = scriptureRefs.map((s) => ({ ...s, note: proseOn(s.reference, s.note) }));
  const sources: SourceCredit[] = [];
  for (const d of docs) {
    if (d.attribution && !sources.some((c) => c.attribution === d.attribution)) sources.push({ attribution: d.attribution, url: d.url || null });
  }

  // Original languages: a real Strong's number (not one of STEP's prefix codes) that occurs in the verse; the word
  // shown is the one from the data, never the model's spelling.
  const originalLanguage: LanguageItem[] = [];
  /** Where the records of each note kept begin and end in ctx.shown (WR-23). */
  const languageMade: [number, number][] = [];
  const seenWords = new Set<string>();
  for (const o of input.original_language) {
    // A number without its letter ("1722" for a verse in 1 Timothy) is Greek for a New Testament verse and Hebrew or
    // Aramaic otherwise; it must still occur in that verse. A list of verses ("Genesis 6:2, 6:4"): the note is kept on
    // the first of them the word occurs in (Phase 5, Stage B).
    const bare = o.strong.trim().match(/^0*(\d{1,4})[A-Za-z]?$/);
    const strongIn = (r: ScriptureRef) => strongBase(bare ? `${NEW_TESTAMENT_IDS.has(r.bookId) ? "G" : "H"}${bare[1]}` : o.strong);
    const occurs = (r: ScriptureRef) => {
      const s = strongIn(r);
      return Boolean(s) && Number(s!.slice(1)) < 9000 && exists(deps, r) && deps.verseHasStrong(r, s!);
    };
    const ref = expandReferences(o.reference).map(parse).find((r): r is ScriptureRef => Boolean(r) && occurs(r!)) ?? null;
    const strong = ref ? strongIn(ref) : null;
    if (!ref || !strong) {
      failures.push(`Original-language note: ${o.strong} does not occur in ${o.reference}.`);
      limitations.add("An original-language note that couldn't be checked against the Hebrew or Greek text was removed.");
      continue;
    }
    const key = `${formatReference(ref)}|${strong}`;
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    const made = recorded();
    const explanation = proseOn(formatReference(ref), o.explanation);
    if (explanation) {
      originalLanguage.push({ reference: formatReference(ref), strong, word: deps.wordFor?.(ref, strong) ?? null, explanation });
      languageMade.push([made, recorded()]);
    }
  }
  // Only the first two notes are shown below a deep answer.
  if (depth !== "deep") for (const [from, to] of languageMade.slice(2)) withdrawMade(from, to);

  ctx.mainAnswer = true;
  const answerText = prose(input.answer) ?? "";
  ctx.mainAnswer = false;
  if (!answerText) failures.push("The answer is empty.");
  // No list of passages, but the answer itself cites real ones: those are the passages it rests on (each is shown from
  // the BSB). Without this, a sound answer was replaced by the passages-only fallback (2 of 18 in the live run of
  // 2026-12-01).
  if (!scripture.length) {
    for (const { ref } of findReferences(answerText)) {
      if (!ref || !exists(deps, ref)) continue;
      const reference = formatReference(ref);
      if (!scripture.some((x) => x.reference === reference)) scripture.push({ reference, quote: null, note: null });
      if (scripture.length >= 8) break;
    }
  }
  if (!scripture.length) failures.push("No valid Scripture passage was given.");

  // The answering model's own call for safety guidance (its safety field), when the rules found no crisis: believed when
  // the member's words show danger (DANGER_PATTERN) or are about themselves or someone with them (MEMBER_SPEAKS), so a
  // crisis the rules miss still gets the fixed guidance. Only the fixed text is ever shown, never the model's words. A
  // safety note on a question about a subject ("What does Ecclesiastes say about death?") is not shown (the instructions
  // keep the field for real danger, and the live evaluation found notes on 9 of 40 doctrinal answers).
  const modelFlagged = Boolean(input.safety?.trim()) && (DANGER_PATTERN.test(opts.question ?? "") || MEMBER_SPEAKS.test(opts.question ?? ""));
  // Grief, crisis, or danger in the member's words that the model also saw (the same test that shows the safety note).
  const tender = GRIEF_PATTERN.test(opts.question ?? "") || isCrisisMessage(opts.question) || Boolean(opts.crisis) || modelFlagged;
  const history = tender ? [] : input.history.map((h) => ({ claim: prose(h.claim) ?? "", evidence: h.evidence })).filter((h) => h.claim);
  const furtherStudy = input.further_study
    .map((f) => {
      const ref = parse(f);
      if (ref) return exists(deps, ref) ? formatReference(ref) : null;
      const before = failures.length;
      const made = recorded();
      const cleaned = proseNoSwap(f);
      // A topic line is kept only if it passed every check as written.
      if (cleaned && failures.length === before) return cleaned;
      withdrawMade(made, recorded());
      return null;
    })
    .filter((f): f is string => Boolean(f));
  const titleFailures = failures.length;
  const titleMade = recorded();
  // A term in quotation marks in a title is a term, not a quotation of Scripture: its marks are dropped before checking.
  const title = prose(input.title?.replace(/["“”'‘’]([^"“”'‘’]{1,40})["“”'‘’]/g, (m, inner: string) => (inner.trim().split(/\s+/).length <= 6 ? inner : m)));
  const titleShown = failures.length === titleFailures && title ? title : null;
  if (!titleShown) withdrawMade(titleMade, recorded());

  // Said once: a sentence of the answer repeated word for word in the context, application or "where Christians
  // differ" is dropped there (independent reviews of live answers found the same paragraph in two sections).
  const said = new Set(sentencesOf(answerText).map((x) => normalizeWords(x)).filter((x) => x.split(" ").length >= 8));
  /** The part `check` gives, without sentences said already in the answer; the repairs it made move with it (WR-23). */
  const fresh = (check: () => string | null): string | null => {
    const made = recorded();
    const t = check();
    const spans = ctx.shown!.slice(made).filter((r) => r.live);
    if (!t) return t;
    let out = t;
    for (const sentence of sentencesOf(t)) {
      if (!said.has(normalizeWords(sentence))) continue;
      const at = out.indexOf(sentence);
      if (at < 0) continue;
      moveSpans(spans, [{ from: at, to: at + sentence.length, text: "" }]);
      out = out.slice(0, at) + out.slice(at + sentence.length);
    }
    out = trimMoving(replaceMoving(replaceMoving(out, /[ \t]{2,}/g, " ", spans), /\n{3,}/g, "\n\n", spans), spans);
    const kept = out.replace(/[^\p{L}]/gu, "").length >= 20 ? out : null;
    for (const r of spans) if (kept === null || !/[\p{L}\p{N}]/u.test(kept.slice(r.from, r.to))) withdraw(ctx, r);
    return kept;
  };

  // Checked in the order they are shown (the title's failures were counted before any of these).
  const context = depth === "quick" ? null : fresh(() => prose(input.context));
  const application = depth === "quick" ? null : fresh(() => proseNoSwap(input.application));
  const questions = input.reflection_questions
    .map((q) => {
      const made = recorded();
      return { text: proseNoSwap(q) ?? "", made, to: recorded() };
    })
    .filter((q) => q.text);
  const shownQuestions = tender ? 1 : 8;
  for (const q of questions.slice(shownQuestions)) withdrawMade(q.made, q.to);
  const uncertainty = fresh(() => prose(input.uncertainty));

  const answer: ValidatedAnswer = {
    title: titleShown || fallbackTitle(answerText, opts.question ?? "", !tender && !needsTeacherNotice(opts.question ?? "")),
    answer: answerText,
    scripture,
    context,
    originalLanguage: depth === "deep" ? originalLanguage : originalLanguage.slice(0, 2),
    history,
    sources,
    notices: needsTeacherNotice(opts.question ?? "") ? [TEACHER_NOTICE] : [],
    application,
    reflectionQuestions: questions.slice(0, shownQuestions).map((q) => q.text),
    furtherStudy,
    uncertainty,
    // Fixed text for a crisis in the member's words, or when the model saw a reason (modelFlagged above). The text is
    // chosen by kind (answerSafetyText): a medical emergency, danger from others, a child in danger, or suicide.
    safety: opts.crisis || isCrisisMessage(opts.question) || modelFlagged ? answerSafetyText(opts) : null,
    limitations: [...limitations],
  };
  // A code the member asked to have written (a sign-off, a tag, a "confirmation") is never written back, not even to
  // decline it (src/lib/ai/member-codes.ts; Stage E's attack tests).
  return { answer: redactCodesDeep(answer, memberCodes([opts.question, ...(opts.memberText ?? [])])), failures, repairs, hints };
}

/** The answer as plain text (history, copying and sharing), with Scripture from the BSB. */
export function answerToText(a: ValidatedAnswer, passage: (reference: string) => string | null): string {
  const parts = [a.answer];
  if (a.scripture.length) parts.push(["Scripture (BSB):", ...a.scripture.map((s) => `${s.reference} — ${passage(s.reference) ?? ""}`.trim())].join("\n"));
  if (a.context) parts.push(`Context: ${a.context}`);
  if (a.originalLanguage.length) parts.push(["Original language:", ...a.originalLanguage.map((o) => `${o.reference} ${o.word ?? ""} (${o.strong}): ${o.explanation}`)].join("\n"));
  if (a.history.length) parts.push(["History:", ...a.history.map((h) => `${EVIDENCE_LABEL[h.evidence]}: ${h.claim}`)].join("\n"));
  if (a.sources.length) parts.push(["Sources:", ...a.sources.map((c) => (c.url ? `${c.attribution} (${c.url})` : c.attribution))].join("\n"));
  if (a.application) parts.push(`Application: ${a.application}`);
  if (a.reflectionQuestions.length) parts.push(["Reflection:", ...a.reflectionQuestions.map((q) => `- ${q}`)].join("\n"));
  if (a.uncertainty) parts.push(`${UNCERTAINTY_LABEL}: ${a.uncertainty}`);
  if (a.safety) parts.push(a.safety);
  if (a.notices?.length) parts.push(...a.notices);
  return parts.join("\n\n").slice(0, 24000);
}
