import "server-only";
import type { CategoryId } from "@/lib/biblical-ai/config";
import { routeQuestion, type Route } from "@/lib/biblical-ai/routing";
import { stem, STOP_WORDS } from "@/lib/biblical-ai/retrieval-text";
import type { TopicGroup } from "@/lib/biblical-ai/topic-index";
import { matchTopics } from "@/lib/biblical-ai/topic-match";
import { lexiconEntry } from "@/server/bible/original-languages";
import { exactEntriesForWord, isLoanword } from "@/server/bible/original-terms";
import { termWeight, usedAsEnglish } from "@/server/bible/question-vocabulary";
import { personNameSpans, withoutPersonNames } from "@/server/bible/person-names";
import { correctSpelling } from "@/server/bible/spelling";
import { documentFrequency, verseIndex } from "@/server/bible/verse-index";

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
const FOLLOWS = /\b(?:listen(?:s|ing)?\s+to|watch(?:es|ing)?|follow(?:s|ing)?|sermons?\s+(?:by|of|from)|preaching\s+(?:by|of)|videos?\s+(?:by|of|from)|books?\s+by|podcasts?\s+(?:by|of|from)|says?|said|saying|teach(?:es)?|taught|claims?|preach(?:es)?)\b/i;
/** …and the member asks whether to, or whether it is safe, sound or true. */
const ASKS_TO_WEIGH = /\bshould\s+(?:i|we)\b|\bis\s+(?:it|that|this|he|she|they)\s+(?:ok(?:ay)?|safe|wise|wrong|bad|fine|right|healthy|harmful|dangerous)\b|\bworried\b|\bconcerned\b|\btrust\b|\bbiblical\b|\bsound\b|\bwarn(?:ing)?\b|\btrue\b|\blegit(?:imate)?\b|\bscam\b|\bis\s+that\s+(?:really\s+|actually\s+)?what\b[^.?!]*\b(?:means?|says?|teach(?:es)?)\b/i;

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

// ── A teacher of today weighed (decides which passages come first, so it is stricter than weighsTeaching) ──────────

/** The Bible's own sermon, books, churches, priests and ministry: blanked before a teacher of today is looked for. */
const BIBLES_OWN =
  /\bsermon\s+on\s+the\s+(?:mount|plain)\b|\b(?:books?|letters?|epistles?|gospels?)\s+(?:of|in|from)\s+(?:the\s+)?[a-z0-9]+\b|\bbible\s+books?\b|\b(?:early|first[- ]century|new\s+testament)\s+church(?:es)?\b|\bchurch\s+(?:fathers?|history)\b|\bchurch(?:es)?\s+(?:in|at)\s+[A-Z][a-z]+\b|\bseven\s+churches\b|\b(?:high|chief|levitical)\s+priests?\b|\bministry\s+of\b|\bgood\s+teacher\b|\bteachers?\s+of\s+the\s+law\b/gi;
/** People whose work today is teaching the faith, or teaching the public. */
const TEACHER_TODAY = String.raw`pastors?|preachers?|televangelists?|youth\s+(?:pastor|leader|minister|worker)s?|vicars?|rectors?|chaplains?|reverends?|clergy(?:man|men)?|popes?|theologians?|apologists?|influencers?|youtubers?|tiktokers?|podcasters?|authors?|rabbis?|imams?|missionar(?:y|ies)|gurus?`;
/** Roles the Bible has as well: someone of today only where the wording marks it ("my priest", "a prophet at our church"). */
const ROLE_OF_ANY_AGE = String.raw`priests?|ministers?|elders?|bishops?|evangelists?|prophet(?:s|ess(?:es)?)?|apostles?|deacons?|teachers?|leaders?|speakers?|professors?`;
/** Where teaching is published or gathered around today. */
const TEACHING_MEDIA = String.raw`church(?:es)?|denominations?|congregations?|megachurch(?:es)?|ministr(?:y|ies)|(?:small|youth|life|home|cell|men's|women's|study|prayer)\s+groups?|bible\s+stud(?:y|ies)|podcasts?|channels?|videos?|clips?|reels?|posts?|blogs?|articles?|documentar(?:y|ies)|books?|devotionals?|sermons?`;
/** A teacher's own output: a source only with "his", "her", "their", "this" or "that" before it. */
const TEACHING_OF = String.raw`teachings?|preaching|doctrines?|theology|messages?`;
const ONLINE = String.raw`youtube|tiktok|instagram|facebook|reddit|twitter|social\s+media|online|the\s+internet|tv|television|the\s+radio`;
const CHURCH_BODIES = String.raw`catholic(?:s|ism)?|baptists?|methodists?|presbyterians?|lutherans?|anglicans?|episcopal(?:ian)?s?|pentecostals?|charismatics?|adventists?|mormon(?:s|ism)?|jehovah'?s\s+witness(?:es)?|calvinis(?:ts?|m)|arminian(?:s|ism)?`;
const THEIRS = String.raw`my|our|your|his|her|their|this|that|these|those`;
/** Up to two describing words between ("my old youth pastor"), never a verb or a joining word ("my son says church…"). */
const BETWEEN = String.raw`(?:(?!(?:says?|said|told|tells|is|are|was|were|and|or|but|to|at|in|on|of|for|with|from|about|goes?|went|has|have|had|thinks?|wants?|loves?|hates?|likes?)\b)[a-z'-]+\s+){0,2}?`;
/** A role of any age marked as someone of today. */
const MARKED_TODAY = new RegExp(
  String.raw`\b(?:${THEIRS}|local|visiting|modern(?:[- ]day)?|self[- ]proclaimed|so[- ]called|famous|popular|well[- ]known|tv|online|celebrity|christian|catholic|sunday\s+school|bible)\s+${BETWEEN}(?:${ROLE_OF_ANY_AGE})\b|\b(?:${ROLE_OF_ANY_AGE})\s+(?:(?:at|of|from|in)\s+(?:my|our|the|a|this|that|his|her|their)\s+(?:church|parish|school|college|university|seminary|congregation|youth\s+group|small\s+group|bible\s+study|camp|conference|retreat)|(?:told|tells|texted|emailed|messaged|asked|warned|advised)\s+(?:me|us|my)|on\s+(?:${ONLINE}))\b`,
  "i",
);
/** "a prophet", "an elder": someone of today unless a figure of the Bible is named with it ("Was Elijah a prophet?"). */
const SOME_ROLE = new RegExp(String.raw`\b(?:a|an|one|some|another)\s+${BETWEEN}(?:${ROLE_OF_ANY_AGE})\b`, "i");
/** Anyone or anything that teaches today, however generally named ("pastors say", "I read online", "a book"). */
const ANY_SOURCE = new RegExp(String.raw`\b(?:${TEACHER_TODAY}|${TEACHING_MEDIA}|${ONLINE}|${CHURCH_BODIES})\b`, "i");
/** One teacher or one body in particular: "my pastor", "this ministry", "a preacher on YouTube", "the Catholic Church". */
const ONE_SOURCE = new RegExp(
  String.raw`\b(?:${THEIRS})\s+${BETWEEN}(?:${TEACHER_TODAY}|${TEACHING_MEDIA})\b|\b(?:the|a|an|some|one|another)\s+${BETWEEN}(?:${TEACHER_TODAY})\b|\b(?:${TEACHER_TODAY})\s+(?:who|that)\s+(?:says?|teach(?:es)?|claims?|preach(?:es)?|den(?:y|ies)|promis(?:e|es)|believes?)\b|\b(?!(?:god|lord|bible|scripture|christ|jesus|spirit|today|it|that|what|there|here|let|who|he|she)'s)[a-z]+'s\s+(?:${TEACHING_MEDIA}|${TEACHING_OF})\b|\b(?:${CHURCH_BODIES})\b|\b(?:a|this|that|some|one)\s+(?:guy|man|woman|lady|person|girl|dude|account|page|creator)\s+on\s+(?:${ONLINE})\b`,
  "i",
);
/** "his teaching", "that message": someone of today's unless the question is about a figure of the Bible. */
const THEIR_TEACHING = new RegExp(String.raw`\b(?:his|her|their|this|that)\s+${BETWEEN}(?:${TEACHING_OF})\b`, "i");
/** The member's own reading and listening ("my devotional", "our Bible study"): a habit, not a teacher followed. */
const MY_OWN = new RegExp(String.raw`^(?:my|our)\s+${BETWEEN}(?:${TEACHING_MEDIA}|bible)\b`, "i");
/** A title and a name: "Pastor Reyes", "Bishop Barron", "Father Mike" (but "my sister Kayla" is family). */
const TITLED = /(?<!\b(?:my|our|your|his|her|their)\s)\b(?:Pastor|Reverend|Rev\.?|Bishop|Father|Fr\.?|Apostle|Prophet(?:ess)?|Evangelist|Brother|Sister|Elder|Minister|Rabbi|Imam|Deacon)\s+([A-Z][a-z]+)\b/g;
/** A church or ministry called by its name: "Bethel Church", "Grace Fellowship", "Living Waters Ministries". */
const NAMED_BODY = /\b([A-Z][a-z]+)\s+(?:Church|Chapel|Fellowship|Tabernacle|Assembly|Cathedral|Ministr(?:y|ies))\b/g;
/** Words the BSB always capitalises that are no person. */
const NOT_A_FIGURE = new Set(["god", "lord", "christian", "christians", "sabbath", "scripture", "scriptures"]);

/** Reporting what someone says, teaches or claims. */
const SAYS = /\b(?:says?|said|saying|reckons?|told|tells|telling|teach(?:es|ing)?|taught|preach(?:es|ed|ing)?|claim(?:s|ed|ing)?|believes?|believed|thinks?|insist(?:s|ed)?|argu(?:es|ed)|posted|wrote|writes|explain(?:s|ed)|mentioned|promis(?:es|ed)|prophes(?:ied|ies|y)|declare[sd]?|announced|warn(?:s|ed)|talk(?:s|ed|ing)\s+about)\b/gi;
/** Someone else right before the saying, so the source named earlier in the sentence is not who says it. */
const ANOTHER_SPEAKER = /\b(?:husband|wife|spouse|boyfriend|girlfriend|mom|mum|mother|dad|father|parents|brother|sister|son|daughter|teenagers?|kids?|friends?|co-?workers?|boss|doctors?|nurse|therapist|counsell?or|coach)\b|\b(?:i|we|bible|scriptures?|verse|passage)\s*$/i;
/** Where the member met the teaching: "I read online that…", "I heard a sermon saying…", "according to my pastor". */
const RECEIVED = /\b(?:according\s+to|heard|read|saw|watched|listened\s+to|came\s+across|found|(?:was|were|been|being|am|got|get)\s+(?:always\s+)?(?:told|taught))\b([^.?!]{0,80})/gi;
const THEN_A_CLAIM = /\b(?:that|say(?:s|ing)?|said|claim(?:s|ing|ed)?|teach(?:es|ing)?|about\s+how|where)\b/i;
/** The member asks whether what was said is true, right or in the Bible. */
const ASKS_IF_TRUE =
  /\b(?:is|was)\s+(?:that|this|it)\s+(?:really\s+|actually\s+|even\s+|truly\s+|biblically\s+)?(?:right|true|correct|accurate|biblical|unbiblical|scriptural|sound|legit(?:imate)?|heresy|heretical|false|a\s+lie|ok(?:ay)?\s+to\s+believe|in\s+the\s+bible|from\s+god|of\s+god)\b|\b(?:is|was)\s+(?:he|she)\s+(?:really\s+|actually\s+|even\s+)?(?:right|correct|wrong|mistaken|lying|telling\s+the\s+truth)\b|\b(?:are|were)\s+they\s+(?:really\s+|actually\s+|even\s+)?(?:right|correct|wrong|mistaken|lying|biblical|telling\s+the\s+truth)\b|\bis\s+it\s+(?:really\s+|actually\s+)?(?:true|biblical|scriptural|correct|right)\s+that\b|\bdoes\s+(?:the\s+bible|scripture|god'?s\s+word)\s+(?:really\s+|actually\s+|even\s+)?(?:say|teach|support|back|agree)\b|\bis\s+th(?:at|is|ere)\s+(?:[a-z]+\s+){0,2}?(?:in\s+the\s+bible|(?:biblical|scriptural)\s+(?:basis|support|backing))\b|\bwhere\s+(?:is|does)\s+(?:that|this|it)\s+(?:[a-z]+\s+)?in\s+(?:the\s+bible|scripture)\b|\bwho(?:'s|\s+is)\s+right\b|\bwhat\s+does\s+the\s+bible\s+(?:really\s+|actually\s+)?say\s+about\s+what\s+(?:he|she|they|[a-z]+\s+[a-z]+)\s+(?:said|says|teach(?:es)?|taught|preach(?:es|ed)|claims?|believes?)\b|\bis\s+that\s+(?:really\s+|actually\s+)?what\b[^.?!]*\b(?:means?|says?|teach(?:es)?)\b/i;

/** A verdict on a teacher or a body itself. */
const VERDICTS = String.raw`legit(?:imate)?|trustworthy|reliable|biblically\s+(?:sound|accurate|correct|faithful|solid)|unbiblical|heretical|orthodox|(?:a\s+|an\s+)?(?:false|fake|real|true|good|genuine|dangerous|safe|bad|sound|solid)\s+(?:teacher|prophet|preacher|pastor|apostle|church|ministry|shepherd)s?|a\s+(?:cult|scam|fraud|con|wolf|heretic|charlatan|grifter|liar)|cults?|scams?|of\s+god|from\s+god|biblical|scriptural|sound|solid|right|wrong|correct|lying|telling\s+the\s+truth|safe|dangerous|ok(?:ay)?(?:\s+to\s+(?:listen\s+to|watch|read|follow))?|worth\s+(?:listening|reading|watching|following)`;
const VERDICT_ON = new RegExp(String.raw`\b(?:is|are|was|were|isn't|aren't)\s+([^.?!,;:]{1,70}?)\s+(?:really\s+|actually\s+|even\s+|truly\s+|still\s+|considered\s+)?(${VERDICTS})\b`, "gi");
/** "Does my church have it right that…?", "Is what my pastor said true?" */
const HAS_IT_RIGHT = /\bdo(?:es)?\s+([^.?!,;:]{1,50}?)\s+ha(?:ve|s)\s+(?:it|this|that)\s+(?:right|wrong)\b|\b(?:is|was)\s+what\s+([^.?!,;:]{1,50}?)\s+(?:says?|said|teach(?:es)?|taught|preach(?:es|ed)?|claims?|believes?|told\s+(?:me|us))\b[^.?!]{0,40}?\b(?:true|right|biblical|correct|accurate|scriptural|sound|in\s+the\s+bible)\b/gi;
/** Verdicts that are about trust or truth whatever they are said of ("is it legit", "is this a cult"). */
const STRONG_VERDICT = /^(?:legit|trustworthy|reliable|biblically|unbiblical|heretical|orthodox|(?:a\s+|an\s+)?(?:false|fake|real|true|good|genuine|dangerous|safe|bad|sound|solid)\s|a\s+(?:cult|scam|fraud|con|wolf|heretic|charlatan|grifter|liar)|cults?$|scams?$|of\s+god|from\s+god)/i;
/** …and those that name a teacher themselves ("a false prophet", "a sound preacher"). */
const VERDICT_NAMES_A_TEACHER = /\b(?:teacher|prophet|preacher|pastor|apostle|shepherd)s?$/i;
const TRUTH_OF_A_PERSON = /^(?:right|wrong|correct|lying|telling\s+the\s+truth|sound|solid|safe|dangerous)$/i;
const FOLLOWING = String.raw`listen(?:ing)?\s+to|follow(?:ing)?|watch(?:ing)?|read(?:ing)?|us(?:e|ing)|go(?:ing)?\s+to\s+hear|subscrib(?:e|ing)\s+to|sit(?:ting)?\s+under|learn(?:ing)?\s+from`;
/** "Can I trust…", "Should I keep listening to…", "Is it okay to read…": what follows is who or what. */
const TRUST_OR_FOLLOW = new RegExp(
  String.raw`\b(?:can|should|could|do|may|must)\s+(?:i|we|you|christians|a\s+christian|she|he|they|my\s+[a-z]+)\s+(?:really\s+|still\s+|even\s+|[^.?!,;:]{0,40}?\b(?=stop|keep|quit))?(?:(trust|believe)|(?:keep\s+(?:on\s+)?|continue\s+(?:to\s+)?|stop\s+|quit\s+|be\s+)?(?:${FOLLOWING}))\s+([^.?!,;:]{1,70})|\bis\s+it\s+(?:ok(?:ay)?|safe|wise|wrong|bad|a\s+sin|sinful|dangerous|harmful|fine|alright|all\s+right)\s+(?:for\s+(?:me|us|christians|a\s+christian)\s+)?to\s+(?:keep\s+)?(?:(trust|believe)|${FOLLOWING})\s+([^.?!,;:]{1,70})`,
  "gi",
);
/** "What do you think of Benny Hinn?", "Thoughts on Pastor Reyes?": only of a teacher who is named. */
const OPINION_OF = /\bwhat\s+(?:do|should|would)\s+(?:you|i|we|christians)\s+(?:think|make|say)\s+(?:of|about)\s+([^.?!,;:]{1,70})|\b(?:thoughts|opinions?|take|views?)\s+(?:on|of|about)\s+([^.?!,;:]{1,70})/gi;
/** "How do I know if a preacher is telling the truth?", "How can I tell whether a church is sound?" */
const HOW_TO_TELL = /\bhow\s+(?:do|can|would|should|will)\s+(?:i|we|you|christians|one|someone)\s+(?:(test|check|discern|spot|recogni[sz]e|judge|evaluate|weigh)|know|tell|figure\s+out|work\s+out|find\s+out|be\s+sure|make\s+sure)\s+(?:if|whether|when|that|which|what)?\s*([^.?!,;:]{1,90})/gi;
const TOLD_APART = /\b(?:telling\s+the\s+truth|true|truth|sound|biblical|false|legit|trustworth\w*|trusted|of\s+god|from\s+god|genuine|lying|teaching\s+(?:the\s+)?(?:truth|error|correctly|rightly)|right(?!\s+for)|good|real|fake)\b/i;
const TEACHING_ITSELF = /\b(?:teachers?|teachings?|taught|doctrines?|sermons?|preach\w*|prophec(?:y|ies)|prophets?|prophetic)\b/i;
/** Someone taking a teacher in ("my mum watches…", "he's really into…"), and the member uneasy about it. */
const TAKES_IN = /\b(?:watch(?:es|ing)?|listen(?:s|ing)?\s+to|follow(?:s|ing)?|read(?:s|ing)?|subscrib(?:es|ed|ing)\s+to|(?:is|am|are|got|getting)\s+(?:really\s+|so\s+)?into|obsessed\s+with|quot(?:es|ing)|send(?:s|ing)?\s+(?:me|us)|keeps?\s+(?:sending|posting|sharing|quoting))\s+([^.?!,;:]{1,70})/gi;
const UNEASY = /\bshould\s+(?:i|we)\s+be\s+(?:worried|concerned)|\b(?:is|was)\s+(?:that|this|it)\s+(?:safe|ok(?:ay)?|healthy|harmful|dangerous|a\s+(?:problem|concern|red\s+flag)|something\s+to\s+worry\s+about)\b|\bshould\s+(?:i|we)\s+(?:say|do)\s+(?:something|anything)\b/i;
/** Going to church or watching a service is not following a teacher. */
const ATTENDING = /^(?:(?:a|the|my|our|online)\s+)?(?:church|mass|services?|worship|sermons?(?!\s+(?:by|from|of)\b))\b/i;
const A_PRONOUN = /^(?:he|she|they|it|this|that)$/i;

/** People in the member's own life, and how the member was raised. Their word is a teaching only when it is about the faith. */
const SOMEONE_SAYS = /\b(?:(?:friends?|buddy|mates?|pal|partner|flatmates?|housemates?|team-?mates?|co-?workers?|colleagues?|room-?mates?|neighbou?rs?|classmates?|mom|mum|mother|dad|father|parents|brother|sister|husband|wife|spouse|boyfriend|girlfriend|fianc[eé]e?|son|daughter|aunt|uncle|cousin|grand(?:ma|pa|mother|father|parents)|in-?laws?|relatives?|family)\b[^.?!]{0,30}?\b(?:says?|said|saying|told\s+(?:me|us)|tells\s+(?:me|us)|thinks?|believes?|claims?|insists?|argues?|swears?)|i\s+(?:was|am|have\s+been|'ve\s+been|grew\s+up|was\s+raised)\s+(?:always\s+)?(?:being\s+)?(?:taught|raised\s+to\s+believe|believing))\b([^.?!]*)/gi;
/** What the faith holds, not where it is practised: "she said she'd pray for me" and "says church is boring" claim nothing about it. */
const ABOUT_THE_FAITH =
  /\b(?:bible|biblical(?:ly)?|unbiblical|scriptur\w*|god(?:'s|ly)?|jesus|christ|christians?|christianity|believers?|religions?|holy\s+spirit|sin(?:s|ful|ned|ning|ners?)?|saved|salvation|heaven|hell|bapti[sz]\w+|gospel|doctrine|commandments?|tith(?:e|es|ing)|rapture|tongues|demons?|demonic|satan|devil|angels?|sabbath|repent\w*|born\s+again|anointed|curse[ds]?|testament|lord|eternal|afterlife|purgatory|predestin\w+|trinity|resurrect\w+)\b/i;

/** Someone named as family or a friend ("my sister Kayla", "our neighbour Tom Reed"): one of the people above, not a teacher. */
const OWN_PEOPLE = /\b(?:my|our|his|her|their|your)\s+(?:[a-z'-]+\s+){0,2}?(?:friends?|buddy|mates?|pal|partner|flatmates?|housemates?|team-?mates?|co-?workers?|colleagues?|room-?mates?|neighbou?rs?|classmates?|mom|mum|mother|dad|father|brother|sister|husband|wife|spouse|boyfriend|girlfriend|fianc[eé]e?|son|daughter|aunt|uncle|cousin|nephew|niece|grand(?:ma|pa|mother|father|son|daughter)|boss|manager|doctor|therapist|counsell?or|coach|trainer|kids?|child(?:ren)?|toddler|baby|dog|cat),?\s+$/i;
/** A name on a film, a story, music or goods ("Harry Potter movies"): something made, not someone teaching. */
const MADE_NOT_TAUGHT = /^(?:'s)?\s+(?:(?:new|latest|old|first|last)\s+)?(?:movies?|films?|novels?|series|shows?|cartoons?|comics?|games?|music|songs?|albums?|concerts?|merch\w*|products?|supplements?|workouts?|diets?|recipes?|brand|shoes|clothes|clothing)\b/i;

/** Where the last `n` words of a text begin. */
function lastWordsAt(text: string, n: number): number {
  let at = text.length;
  for (let i = 0; i < n; i++) {
    const m = /\S+\s*$/.exec(text.slice(0, at));
    if (!m) return 0;
    at = m.index;
  }
  return at;
}

/**
 * Whether a question weighs what a teacher, preacher, church, ministry, book, podcast, video or post of today teaches
 * or claims. This decides whether the passages on testing teaching lead the member's passages, so unlike
 * weighsTeaching (which only adds guidance) it must not fire on an ordinary question that happens to mention a pastor
 * or a church. It needs both:
 *   - a source of today: a role or medium ("my pastor", "a guy on TikTok", "this book"), a church body, or a person of
 *     today named (person-names.ts). A figure of the Bible is not one ("the apostle Paul said", "Peter's sermon"), nor
 *     is a part of the Bible ("the Sermon on the Mount", "the book of James");
 *   - a verdict asked for: on what the source says ("my church teaches… is that right?"), or on the source itself
 *     ("is he legit", "can I trust…", "should I keep listening to…", "how do I know if a preacher is telling the truth").
 * Someone in the member's own life passing on a claim ("my friend says Christians shouldn't…; is that true?") counts
 * only when the claim is about the faith: "the doctor says it's terminal" and "my husband says I'm a bad mother" do not.
 * The same holds for what a person known only by name is reported to say, and a relative or friend who is named
 * ("my sister Kayla") is still family.
 */
export function weighsTeacherOfToday(question: string): boolean {
  const ix = verseIndex();
  const figure = (word: string) => word.length >= 3 && ix.proper.has(word.toLowerCase()) && !NOT_A_FIGURE.has(word.toLowerCase());
  const blank = (m: string) => " ".repeat(m.length);
  // The same length as the question, so the places of the names found in it still hold.
  const text = question
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(BIBLES_OWN, blank)
    .replace(/\b([A-Za-z]+)'s?\s+(?:earthly\s+|public\s+)?(?:sermons?|ministry|teachings?|preaching|messages?|letters?|church(?:es)?)\b/g, (m: string, name: string) => (figure(name) ? blank(m) : m));
  // Family and friends who are named, and names on films or goods, are not teachers named.
  const names = personNameSpans(question).filter(([a, b]) => !OWN_PEOPLE.test(text.slice(Math.max(0, a - 40), a)) && !MADE_NOT_TAUGHT.test(text.slice(b, b + 30)));
  const named = (from: number, to: number) => names.some(([a, b]) => a < to && b > from);
  const namesFigure = (part: string) => (part.match(/[A-Za-z]+/g) ?? []).some(figure);
  const titled = (from: number, to: number) => [...question.slice(from, to).matchAll(TITLED)].some((m) => !ix.words.has(m[1]!.toLowerCase()));
  // A name typed without capitals ("is joel osteen legit"): two or three words, the last of which the Bible never uses,
  // the first a name it has. When the verdict itself names a teacher ("is benny hinn a false prophet"), any two or
  // three words that are no figure of the Bible.
  const typedSmall = (part: string, anyFirst = false) => {
    const words = part.trim().toLowerCase().split(/\s+/);
    if (words.length < 2 || words.length > 3 || !words.every((w) => /^[a-z][a-z.'-]*$/.test(w) && !STOP_WORDS.has(w))) return false;
    return (!ix.words.has(words.at(-1)!) && ix.proper.has(words[0]!)) || (anyFirst && !words.some(figure));
  };
  /** One teacher or body in particular, in this part of the text. */
  const inRole = (from: number, to: number) => {
    const part = text.slice(from, to);
    const body = [...question.slice(from, to).matchAll(NAMED_BODY)].some((m) => !STOP_WORDS.has(m[1]!.toLowerCase()) && !/^(?:early|bible)$/i.test(m[1]!));
    return titled(from, to) || body || ONE_SOURCE.test(part) || MARKED_TODAY.test(part) || (SOME_ROLE.test(part) && !namesFigure(part));
  };
  const one = (from: number, to: number) => named(from, to) || inRole(from, to);
  /** Any source of today, however generally named. */
  const any = (from: number, to: number) => one(from, to) || ANY_SOURCE.test(text.slice(from, to));
  /**
   * The same, as the one a saying is reported from. A name alone tells nothing of who the person is ("Kayla says I'm
   * selfish"), so what a person known only by name says counts when it is about the faith, as with family and friends.
   */
  const speaks = (from: number, to: number, claim: string) => inRole(from, to) || ANY_SOURCE.test(text.slice(from, to)) || (named(from, to) && ABOUT_THE_FAITH.test(claim));
  const whole = one(0, text.length);
  /** The first words after a verb: who or what is trusted, followed or taken in. */
  const object = (slot: string) => slot.trimStart().split(/\s+/).slice(0, 8).join(" ");

  // A verdict on the teacher or the body itself.
  for (const m of text.matchAll(VERDICT_ON)) {
    const slot = m[1]!;
    const at = m.index + m[0].indexOf(slot);
    const verdict = m[2]!;
    const strong = STRONG_VERDICT.test(verdict);
    if (A_PRONOUN.test(slot.trim())) {
      if (whole && (strong || (/^(?:he|she|they)$/i.test(slot.trim()) && TRUTH_OF_A_PERSON.test(verdict)))) return true;
    } else if (one(at, at + slot.length) || (THEIR_TEACHING.test(slot) && (whole || !namesFigure(question))) || (strong && typedSmall(slot, VERDICT_NAMES_A_TEACHER.test(verdict)))) return true;
  }
  for (const m of text.matchAll(HAS_IT_RIGHT)) {
    const slot = m[1] ?? m[2]!;
    const at = text.indexOf(slot, m.index);
    if (one(at, at + slot.length)) return true;
  }
  for (const m of text.matchAll(TRUST_OR_FOLLOW)) {
    const slot = object(m[2] ?? m[4]!);
    const at = text.indexOf(slot, m.index);
    const trusting = Boolean(m[1] ?? m[3]);
    if (ATTENDING.test(slot) || (!trusting && MY_OWN.test(slot))) continue;
    if (one(at, at + slot.length) || typedSmall(m[2] ?? m[4]!) || (whole && /^(?:him|her|them|his|their)\b/i.test(slot))) return true;
  }
  for (const m of text.matchAll(OPINION_OF)) {
    const slot = m[1] ?? m[2]!;
    const at = m.index + m[0].length - slot.length;
    if (named(at, at + slot.length) || titled(at, at + slot.length) || typedSmall(slot)) return true;
  }
  for (const m of text.matchAll(HOW_TO_TELL)) {
    const slot = m[2]!;
    const at = m.index + m[0].length - slot.length;
    // "How do I test…" asks for the weighing itself; "how do I know if…" needs what is to be told apart.
    if ((m[1] || TOLD_APART.test(slot)) && !namesFigure(slot) && !/\btestament\b/i.test(slot) && (any(at, at + slot.length) || TEACHING_ITSELF.test(slot))) return true;
  }
  if (UNEASY.test(text)) {
    for (const m of text.matchAll(TAKES_IN)) {
      const slot = object(m[1]!);
      const at = text.indexOf(slot, m.index);
      if (!ATTENDING.test(slot) && !MY_OWN.test(slot) && one(at, at + slot.length)) return true;
    }
  }

  // Something the source says, and the member asking whether it is so.
  if (!ASKS_IF_TRUE.test(text)) return false;
  let at = 0;
  for (const sentence of text.split(/(?<=[.?!\n])/)) {
    const from = at;
    at += sentence.length;
    // The source comes before the saying ("my church teaches that…"); after it, it is who was told. Someone else named
    // right before the saying is the one speaking ("I go to church but my husband says…", "…where Paul says…").
    for (const m of sentence.matchAll(SAYS)) {
      const before = sentence.slice(0, m.index);
      const near = lastWordsAt(before, 3);
      const claim = sentence.slice(m.index);
      if (speaks(from + near, from + m.index, claim)) return true;
      if (!ANOTHER_SPEAKER.test(before.slice(near)) && !namesFigure(before.slice(near)) && speaks(from + lastWordsAt(before, 9), from + m.index, claim)) return true;
    }
    for (const m of sentence.matchAll(RECEIVED)) {
      const tail = m[1]!;
      const start = from + m.index + m[0].length - tail.length;
      if (any(start, start + tail.length) && (/^according/i.test(m[0]) || THEN_A_CLAIM.test(sentence.slice(start - from)))) return true;
    }
    for (const m of sentence.matchAll(SOMEONE_SAYS)) if (ABOUT_THE_FAITH.test(m[1]!)) return true;
  }
  return false;
}

export function routeWithData(asked: string, opts: Parameters<typeof routeQuestion>[1] = {}): Route {
  // Misspellings corrected for routing only ("trinty" → "trinity").
  const question = correctSpelling(asked);
  const route = routeQuestion(question, { ...opts, previous: (opts.previous ?? []).map(correctSpelling) });
  const areas = [...route.areas];
  const add = (a: CategoryId) => {
    if (!areas.includes(a)) areas.push(a);
  };
  // "Joel Osteen" is not the book of Joel: a modern person's name names no topic (person-names.ts).
  const top = matchTopics(withoutPersonNames(question), 1, termWeight)[0];
  if (top && top.score >= STRONG_TOPIC) add(GROUP_AREA[top.topic.group]);
  if (namesOriginalWord(question)) add("languages");
  if (weighsTeaching(question) || doctrineSubject(question)) add("doctrine");
  // Every answer rests on Scripture read in its context: the Scripture area's one line of guidance always applies.
  add("scripture");
  return { ...route, areas };
}
