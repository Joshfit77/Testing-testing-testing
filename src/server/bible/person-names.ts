import "server-only";
import { findBook } from "@/lib/bible/books";
import { isStopWord, normalizeText } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { BIBLE_GIVEN_NAMES, MODERN_GIVEN_NAMES, PLACES_AND_BRANDS, SURNAMES } from "./name-lists";
import { correctWord, isCommonWord, isKnownWord, isTopicWord, spelledAlike } from "./spelling";
import { verseIndex } from "./verse-index";

/**
 * People of today that a question names: "Joel Osteen", "T.D. Jakes", "Pastor Rick Warren", "my friend Sarah".
 * A modern person's name is who the question is about, not its subject in the Bible. Left in, "Joel Osteen" was read as
 * the book of Joel, "Paul Crouch" as the apostle, "Michael Todd" as the archangel, and the spelling correction turned
 * "Jakes" into "James" (Phase 5 pilot). The names are found here so that retrieval and topic matching can leave them
 * out and the spelling correction can leave them as typed. The model always sees the member's own words; nothing here
 * says anything about the person.
 *
 * Capitalised words are a person only when something says so. That a word is unknown to the Bible is not enough: it
 * took "Holy Spirt", "Read Deut 6:4" and "Jehovah Jireh" for people (Phase 5 review). What says so is one of:
 * - initials before a surname: "T.D. Jakes", "C. S. Lewis", "TD Jakes", "J. Vernon McGee". An abbreviation is not
 *   initials ("KJV", "NT", "US"), unless a surname that is no word of the Bible follows ("NT Wright");
 * - a title of today before a name: "Pastor Rick", "Bishop Jakes", "Dr. Tony Evans", "Rev. Graham". Titles the Bible
 *   gives its own people are not such titles ("King David", "Apostle Paul", "Father Abraham"); "Saint", "Father",
 *   "Mother", "Brother" and "Sister" count only before a name the Bible does not have ("Mother Teresa");
 * - a given name before a surname: "Joyce Meyer", "Joseph Prince", "John Mark Comer", "Corrie ten Boom", "Martin
 *   Luther King Jr.". The surname is a listed surname (even one that is also a word: "White", "Prince", "Bell"),
 *   another given name of today ("Charles Stanley"), or no ordinary word at all ("Osteen"). After a given name from
 *   the Bible it may also be an everyday word the Bible never writes with a capital ("Paul Crouch", "Matthew Henry"),
 *   unless the two words stand together in the Bible or in a topic, an article stands before them, or the word is a
 *   thing named after a person ("Peter, James and John", "the Daniel Fast", "the Peter Principle");
 * - "my" or "our" and a word for someone in the member's life before a name: "my husband Mark", "our pastor John",
 *   "my ex-wife Dana", "my wife Mary Beth". In a question written as a sentence the name may be an ordinary word ("my
 *   daughter Grace"), unless the Bible itself writes that word with a capital ("my helper the Holy Spirit");
 * - two capitalised words that are no words of English, or one before a listed surname: "Zoltan Kowalczyk", "Kanye West".
 *   The first may be spelled like a name in the Bible ("Nabeel Qureshi"), and the second, with a capital in the middle
 *   of a sentence, like an ordinary word the Bible never capitalises ("Jocko Willink").
 * A misspelled word of the Bible after its own neighbour is not a surname ("Mary Magdelene", "Simon Peeter"). A
 * possessive ends a name ("Joel Osteen's Lakewood Church" names Joel Osteen; "Paul's Epistles" names no one today), and
 * what follows a name is not part of it ("Joyce Meyer Ministries" names Joyce Meyer). A book of the Bible with a number
 * after it is a reference ("John 3:16").
 *
 * When the question is written in Title Case a capital says nothing, so less is taken for a name: only a surname that
 * is no ordinary word. Title Case is judged from all the small words of the question (two or more capitalised in the
 * middle of a sentence, and more of them than not), never from one word: "Bible", "Scripture", "Word" and the pronouns
 * for God are capitalised by habit. A question all in capitals names no one.
 *
 * Known limits.
 * - A name typed without capitals, or all in capitals, is not found ("joel osteen").
 * - A lone surname or a lone first name with nothing before it is not found ("Osteen says", "I asked Sarah").
 * - A first name the lists do not hold with a surname that is an ordinary word and not a listed surname is not found
 *   ("Watchman Nee"), nor a surname that is an ordinary word after a given name of today unless it is listed.
 * - After a given name from the Bible, a capitalised everyday word is taken for a surname; the list of things named
 *   after people (TAILS) cannot be complete.
 * - A title of today before a given name is taken for a person of today even when the Bible's own is meant
 *   ("Dr. Luke").
 * - In Title Case a person whose surname is an ordinary word is not found ("What Did Paula White Say").
 * - A phrase of two unknown foreign words is taken for a person ("Analogia Entis"). Unknown words match no
 *   passage or topic, so the search loses nothing.
 * - A first name that is an ordinary word and not in the lists is not found ("Oral Roberts"), nor a name whose last
 *   word is a word of the calendar or of church life ("Billy Sunday" is found as "Billy"), nor one ordinary word after
 *   a title ("Mr. Beast").
 * - An unlisted first name that reads as a misspelled ordinary word, before a surname that is an ordinary word, is not
 *   found ("Brené Brown").
 */

/** Titles of today. One capitalised name after one of these is enough: "Pastor Rick", "Dr. Evans". */
const TITLES = new Set("pastor reverend rev bishop archbishop cardinal pope dr doctor prof professor evangelist mr mrs ms coach president chaplain".split(" "));

/** Titles the Bible's people and the church's saints share with people of today; they count only before a name the Bible lacks. */
const SHARED_TITLES = new Set("saint st father fr mother brother sister".split(" "));

/** Ranks and callings of the Bible's own people. A given name after one is that person ("King James", "Apostle Paul"). */
const BIBLE_RANKS = new Set("king queen prince princess apostle prophet prophetess archangel angel lord pharaoh emperor caesar governor judge priest rabbi patriarch disciple mount mt".split(" "));

/** Words that end in a full stop without ending the sentence. */
const ABBREVIATED = new Set("dr mr mrs ms rev st fr prof jr sr".split(" "));

/** People in the member's own life ("my husband Mark"); "ex-" may stand before any of them and "-in-law" after. */
const RELATIONS = new Set(
  "husband wife spouse friend brother sister son daughter pastor boss coworker colleague neighbor neighbour roommate boyfriend girlfriend fiance fiancee partner mom mum mommy mother dad daddy father uncle aunt auntie cousin nephew niece grandma grandpa grandmother grandfather grandson granddaughter stepdad stepmom stepfather stepmother stepson stepdaughter stepbrother stepsister mentor trainer coach teacher counselor counsellor therapist doctor buddy ex".split(
    " ",
  ),
);

/** A word that may stand between "my" and the person ("my best friend Sarah"). */
const RELATION_ADJECTIVES = new Set("best dear close good old late little big older younger oldest youngest new former".split(" "));

/** Whom "my friend" and "our brother" may name without it being a person of today ("my friend Jesus"). */
const DIVINE = new Set("jesus christ god lord messiah yahweh jehovah".split(" "));

/** Words about church life, the calendar and Bible study that are no one's surname here ("Good Friday", "Roman Catholic"). */
const NOT_SURNAMES = new Set(
  "bible bibles church churches christian christians christianity catholic catholics catholicism protestant protestants orthodox baptist baptists methodist methodists presbyterian presbyterians lutheran lutherans anglican anglicans episcopal pentecostal pentecostals charismatic evangelical evangelicals reformed adventist adventists mormon mormons muslim muslims islam jewish judaism testament gospel gospels trinity christmas easter lent advent pentecost sunday monday tuesday wednesday thursday friday saturday january february march april may june july august september october november december version translation study school group ministry ministries fellowship creed catechism confession reformation calvinism arminianism greek hebrew aramaic latin english spanish america american africa african europe european asia asian fitness gym".split(
    " ",
  ),
);

/** What a person's name may be followed by without it being part of the name ("Paul Crouch Ministries"). */
const ORGANISATIONS = new Set("ministries ministry association foundation church institute university college seminary school academy network show podcast conference crusade center centre".split(" "));

/**
 * Things named after a person, which are not that person's surname: "the Daniel Fast", "Peter Principle", "Jesse Tree",
 * "Isaiah Scroll". Only asked about an everyday word after a given name from the Bible.
 */
const TAILS = new Set(
  "fast fasting diet plan challenge principle complex effect syndrome option tree project generation prayer prayers epistle epistles letter letters scroll scrolls prophecy prophecies vision visions dream dreams commentary commentaries sermon sermons devotional series tribe covenant movie film song songs hymn album musical play novel institute academy college university seminary foundation association society center centre network conference crusade mission missions method program programme workout app game club team award prize bridge street road avenue square building house tower hospital airport station hotel company method rule law test index scale score syndrome disease".split(
    " ",
  ),
);

/**
 * Capital letters that are an abbreviation and not a person's initials: Bible versions, the testaments, eras, countries,
 * bodies and the short forms of fitness, health and messaging.
 */
const ABBREVIATIONS = new Set(
  "kjv nkjv niv esv bsb nlt nas nasb csb amp msg rsv nrsv asv web net ceb gnt tlb ylt lxx ot nt ad bc ce bce am pm us usa uk eu un ai tv pc dc la ny nyc id ok ps nb re faq diy ceo cfo phd md rn pe pr pb hr rm bw lb kg iv er icu hiv std sti dna rna bmi bmr rpe rir pt ed add ocd cbd thc lds sda pca sbc umc ame cog jw aa na ama cdc fda who nfl nba mlb nhl ufc mma wwe fbi cia irs gps sms usb url pdf rip omg lol wtf idk btw fyi tbh imo ii iii vi vii ix xi xii vbs ivf iud uti ibs mri cpr cns acl mcl gi bp it pt".split(
    " ",
  ),
);

/** Little words between a given name and a surname ("Corrie ten Boom", "Dietrich von Hildebrand"). */
const PARTICLES = new Set("de del della der den di da du la le van von ten ter bin ibn al".split(" "));

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

/** Small words every title style writes without a capital; they say nothing about how the question is written. */
const TINY = new Set("a an the of to in and or for on at by as but nor".split(" "));

/** Words many members capitalise by habit: the pronouns for God, and the Bible and its parts. */
const HABIT_CAPITALS = new Set("he him his you your yours me my mine i bible biblical scripture scriptures word words verse verses passage passages chapter chapters book books".split(" "));

/** A capitalised word that can be a name: "Osteen", "McGee", "O'Connor", "Lloyd-Jones", "Brené". */
const NAME = /^\p{Lu}(?:['’]\p{Lu})?\p{L}*\p{Ll}\p{L}*(?:-\p{Lu}\p{L}*\p{Ll}\p{L}*)*$/u;

interface Token {
  /** Where the word starts in the text (after an opening quotation mark or bracket). */
  at: number;
  /** Where it ends: with a possessive ending, without closing punctuation. */
  end: number;
  /** The word without its possessive ending; for dotted initials, the letters ("T.D." → "TD"). */
  word: string;
  /** The word in lower case, apostrophes and accents left out ("O'Connor" → "oconnor", "José" → "jose"). */
  lower: string;
  /** Dotted initials: "T.D.", "C.", "J.R.R.". */
  dotted: boolean;
  /** Has a possessive ending ("Osteen's"). */
  owns: boolean;
  /** Punctuation after it ends the phrase ("Warren," "Osteen?"); the full stop of "Dr." and of initials does not. */
  stops: boolean;
  /** Begins a sentence. */
  start: boolean;
}

/**
 * Whether the word at `offset` begins a sentence: the start of the text or of a line, or after a full stop, a question
 * or exclamation mark, a colon, a semicolon, a dash or an opening quotation mark. Any word is capitalised there, so a
 * capital there says nothing. The full stop of initials and of "Dr." does not end a sentence.
 */
export function startsSentence(text: string, offset: number): boolean {
  let before = text.slice(0, offset);
  if (/(?:^|\s)["“‘']+$/.test(before)) return true;
  before = before.replace(/[([]+$/, "");
  const trimmed = before.trimEnd();
  if (!/[A-Za-z0-9]/.test(trimmed) || /\n\s*$/.test(before)) return true;
  // A dash between words, not a hyphen inside one.
  if (/(?:[—–]|\s-+|--)$/.test(trimmed)) return true;
  const closed = trimmed.replace(/["”’)\]]+$/, "");
  const last = closed.at(-1) ?? "";
  if ("?!:;…".includes(last)) return true;
  if (last !== ".") return false;
  const word = /([A-Za-z.]+)\.$/.exec(closed)?.[1] ?? "";
  return !(ABBREVIATED.has(word.toLowerCase()) || /^(?:[A-Za-z]\.)*[A-Za-z]$/.test(word));
}

function tokenize(text: string): Token[] {
  return [...text.matchAll(/\S+/g)].map((m) => {
    const lead = /^[("'“‘[]*/.exec(m[0])![0].length;
    const body = m[0].slice(lead);
    const at = m.index + lead;
    const start = startsSentence(text, at);
    if (/^(?=.*\.)[A-Z](?:\.[A-Z]){0,3}\.?,?$/.test(body)) {
      const word = body.replace(/[^A-Z]/g, "");
      return { at, end: at + body.replace(/,$/, "").length, word, lower: word.toLowerCase(), dotted: true, owns: false, stops: body.endsWith(","), start };
    }
    let core = body.replace(/[)"”\],;:.?!…]+$/, "");
    // A closing quotation mark, not the possessive of a name that ends in "s" ("Jakes'").
    if (/[^sS]['’]$/.test(core)) core = core.slice(0, -1);
    const tail = body.slice(core.length);
    const word = core.replace(/['’]s?$/, "");
    const lower = word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]/g, "");
    return { at, end: at + core.length, word, lower, dotted: false, owns: word.length < core.length, stops: tail !== "" && !(tail === "." && ABBREVIATED.has(lower)), start };
  });
}

interface Casing {
  /** Written in Title Case: capitals mark nothing. */
  title: boolean;
  /** Written all in capitals. */
  capitals: boolean;
  /** Written as a sentence, with words in lower case in the middle of it: a capital there marks a name. */
  sentence: boolean;
}

function casing(tokens: Token[]): Casing {
  let capitalSmall = 0;
  let lowerSmall = 0;
  let lowerWords = 0;
  let upper = 0;
  let mixed = 0;
  for (const t of tokens) {
    if (t.dotted || !/^[A-Za-z][A-Za-z'’-]+$/.test(t.word)) continue;
    if (/[a-z]/.test(t.word)) mixed++;
    else upper++;
    if (t.start) continue;
    const small = /^[a-z]/.test(t.word);
    if (small && !TINY.has(t.lower)) lowerWords++;
    // "I'm" and "you're" count as their pronoun.
    const base = t.word.toLowerCase().replace(/['’].*$/, "");
    if (!isStopWord(t.word.toLowerCase().replace(/’/g, "'")) || HABIT_CAPITALS.has(base)) continue;
    if (small) {
      if (!TINY.has(t.lower)) lowerSmall++;
    } else if (/^[A-Z][a-z'’]+$/.test(t.word) && base !== "the" && base !== "a") capitalSmall++;
  }
  const title = capitalSmall >= 2 && capitalSmall > lowerSmall;
  const capitals = upper >= 3 && upper >= 0.8 * (upper + mixed);
  return { title, capitals, sentence: !title && !capitals && lowerWords > 0 };
}

/**
 * Whether a capital in the middle of a sentence marks a name in this text: not when it is written in Title Case or all
 * in capitals. (The spelling correction is more careful with a word that is a name.)
 */
export function capitalsMarkNames(text: string): boolean {
  const how = casing(tokenize(text));
  return !how.title && !how.capitals;
}

let neighbours: Map<string, Set<string>> | null = null;
/** The words that stand right after a given name or a relation somewhere in the BSB, punctuation aside. */
function after(word: string): Set<string> | undefined {
  if (!neighbours) {
    neighbours = new Map();
    for (const verse of verseIndex().norm) {
      const words = verse.split(" ");
      for (let i = 0; i + 1 < words.length; i++) {
        const w = words[i]!;
        if (!BIBLE_GIVEN_NAMES.has(w) && !MODERN_GIVEN_NAMES.has(w) && !RELATIONS.has(w)) continue;
        let next = neighbours.get(w);
        if (!next) neighbours.set(w, (next = new Set()));
        next.add(words[i + 1]!);
      }
    }
  }
  return neighbours.get(word);
}

/** Whether two words stand next to each other in the BSB: "Simon Peter", "David king of Israel", "Peter, James and John". */
function togetherInBible(a: string, b: string): boolean {
  return after(a)?.has(b) ?? false;
}

/** Whether a typed word is a misspelling of a word that stands right after `a` in the BSB ("Mary Magdelene"). */
function misspelledNeighbour(a: string, typed: string): boolean {
  for (const w of after(a) ?? []) if (w.length >= 4 && spelledAlike(typed, w)) return true;
  return false;
}

let topicPhrases: string[] | null = null;
/** Whether two words stand next to each other in a curated topic's title or aliases ("Daniel fast"). */
function togetherInTopic(a: string, b: string): boolean {
  topicPhrases ??= TOPICS.flatMap((t) => [t.title, ...t.aliases].map((s) => ` ${normalizeText(s)} `));
  const pair = ` ${a} ${b} `;
  return topicPhrases.some((p) => p.includes(pair));
}

/** The character ranges of the modern personal names in a text, in order. */
export function personNameSpans(text: string): [number, number][] {
  const tokens = tokenize(text);
  const how = casing(tokens);
  if (how.capitals) return [];
  const ix = verseIndex();

  const isName = (t: Token | undefined): t is Token => Boolean(t) && !t!.dotted && NAME.test(t!.word);
  /** Whether the token after `k` belongs to the same phrase. */
  const linked = (k: number) => k + 1 < tokens.length && !tokens[k]!.stops && !tokens[k]!.owns;
  /** "John 3:16", "Mark 5": a book of the Bible with a number after it is a reference, not a person. */
  const reference = (k: number) => Boolean(findBook(tokens[k]!.word)) && linked(k) && /^\d/.test(tokens[k + 1]!.word);
  /** What the spelling correction would make of the word, if anything. */
  const corrected = (t: Token) => correctWord(t.lower, !how.title && !t.start);
  // No ordinary word, listed name or book of the Bible. A surname may be spelled like a Greek or Hebrew word ("Caine",
  // "Hagee") and may be one the routing questions use ("Bonhoeffer"), so those do not make a word known here.
  const foreign = (w: string) => !isCommonWord(w) && !BIBLE_GIVEN_NAMES.has(w) && !MODERN_GIVEN_NAMES.has(w) && !SURNAMES.has(w) && !PLACES_AND_BRANDS.has(w) && !findBook(w);
  const unknown = (w: string) => w.length >= 3 && foreign(w);

  /** The kind of given name a word is, a misspelled one included ("Micheal Todd"). */
  const givenKind = (t: Token): "bible" | "modern" | null => {
    if (BIBLE_GIVEN_NAMES.has(t.lower)) return "bible";
    if (MODERN_GIVEN_NAMES.has(t.lower)) return "modern";
    if (isKnownWord(t.lower)) return null;
    const c = corrected(t);
    return c && BIBLE_GIVEN_NAMES.has(c) ? "bible" : null;
  };

  /** Whether a listed surname may be read as one here. In Title Case one that is also an ordinary word proves nothing. */
  const listed = (k: number) => {
    const w = tokens[k]!.lower;
    if (!SURNAMES.has(w)) return false;
    const common = isCommonWord(w);
    if (how.title && common) return false;
    // "David king of Israel", "Peter, James and John", "Joseph, prince of Egypt".
    return !(common && (togetherInBible(tokens[k - 1]!.lower, w) || (BIBLE_RANKS.has(w) && linked(k) && tokens[k + 1]!.lower === "of")));
  };

  /** Whether the word at `k` can be the surname after the given name at `first`. */
  const surname = (k: number, first: number, kind: "bible" | "modern", titled: boolean): boolean => {
    const t = tokens[k];
    if (!isName(t)) return false;
    const w = t.lower;
    const parts = w.split("-");
    // Each half of a double surname must be a name, and one of them a surname ("Lloyd-Jones").
    if (parts.length > 1) return parts.every((p) => SURNAMES.has(p) || MODERN_GIVEN_NAMES.has(p) || BIBLE_GIVEN_NAMES.has(p) || unknown(p)) && parts.some((p) => SURNAMES.has(p) || unknown(p));
    if (w.length < 2 || isStopWord(w) || NOT_SURNAMES.has(w)) return false;
    if (SURNAMES.has(w)) return listed(k);
    const before = tokens[k - 1]!.lower;
    if (foreign(w)) {
      if (w.length < 3) return false;
      // A misspelled word of the Bible after its own neighbour is not a surname ("Mary Magdelene", "Simon Peeter").
      if (kind === "bible" && misspelledNeighbour(before, w)) return false;
      const c = corrected(t);
      if (!c) return true;
      if (NOT_SURNAMES.has(c)) return false;
      // Where capitals prove nothing, a misspelled ordinary word is not a surname either ("Grant Forgivness To Others").
      return how.sentence || ix.capitalised.has(c);
    }
    const common = isCommonWord(w);
    if (MODERN_GIVEN_NAMES.has(w) && !common) return true;
    const apart = () => !togetherInBible(before, w) && !togetherInTopic(before, w);
    // After a title a second given name is a surname ("Dr. David Jeremiah").
    if (titled && (BIBLE_GIVEN_NAMES.has(w) || MODERN_GIVEN_NAMES.has(w))) return apart();
    if (kind !== "bible" || !how.sentence) return false;
    // After a given name from the Bible, an everyday word with a capital in the middle of a sentence ("Paul Crouch").
    if (w.length < 3 || ix.capitalised.has(w) || isTopicWord(w) || TAILS.has(w) || !apart()) return false;
    if (first > 0 && /^(?:the|a|an)$/.test(tokens[first - 1]!.lower) && !tokens[first - 1]!.stops) return false;
    if (!linked(k)) return true;
    const next = tokens[k + 1]!;
    // "Mary Mother of Jesus", "Paul Missionary Journeys".
    return next.lower !== "of" && !(isName(next) && isCommonWord(next.lower) && !ORGANISATIONS.has(next.lower));
  };

  /** A name may run on over further listed surnames and "Jr." ("Martin Luther King Jr.", "Sarah Jakes Roberts"). */
  const extend = (end: number): number => {
    for (let n = 0; n < 2 && linked(end); n++) {
      const next = tokens[end + 1]!;
      if (SUFFIXES.has(next.lower) && /^[A-Z]/.test(next.word)) return end + 1;
      if (!isName(next) || !listed(end + 1) || reference(end + 1)) break;
      end++;
    }
    return end;
  };

  /** The last word of the name that begins with the given name at `i`, or -1. */
  const fromGiven = (i: number, titled = false): number => {
    const first = tokens[i];
    if (!isName(first) || !linked(i)) return -1;
    const kind = givenKind(first);
    if (!kind) return -1;
    // "King James Onlyism" and "Apostle Paul" are about the James and Paul of the Bible.
    if (kind === "bible" && i > 0 && BIBLE_RANKS.has(tokens[i - 1]!.lower) && !tokens[i - 1]!.stops) return -1;
    let k = i + 1;
    if (!surname(k, i, kind, titled)) {
      // A middle initial, a second given name or a particle may stand before the surname ("John C. Maxwell",
      // "John Mark Comer", "Corrie ten Boom").
      let middles = 0;
      let particle = false;
      while (middles < 2 && linked(k)) {
        const t = tokens[k]!;
        particle = PARTICLES.has(t.word);
        const middle = t.dotted ? t.word.length === 1 : particle || PARTICLES.has(t.lower) || (isName(t) && (BIBLE_GIVEN_NAMES.has(t.lower) || MODERN_GIVEN_NAMES.has(t.lower)));
        if (!middle) return -1;
        k++;
        middles++;
        if (surname(k, i, kind, titled)) break;
        // After a particle in lower case any capitalised word is the rest of the surname ("ten Boom", "van Dyke").
        if (particle && isName(tokens[k]) && !isStopWord(tokens[k]!.lower) && !NOT_SURNAMES.has(tokens[k]!.lower)) return extend(k);
      }
      if (k === i + 1 || !surname(k, i, kind, titled)) return -1;
    }
    const end = extend(k);
    return reference(end) ? -1 : end;
  };

  /** Initials and a surname: "T.D. Jakes", "C. S. Lewis", "TD Jakes", "J. Vernon McGee". */
  const fromInitials = (i: number): number => {
    const t = tokens[i]!;
    let letters = "";
    let k = i;
    if (t.dotted) {
      // "C. S." is typed apart as often as together.
      while (tokens[k]?.dotted && (k === i || !tokens[k - 1]!.stops)) letters += tokens[k++]!.word;
      k--;
    } else if (/^[A-Z]{2,3}$/.test(t.word) && !t.owns && !isStopWord(t.lower) && !(t.word.length === 3 && isKnownWord(t.lower))) letters = t.word;
    else return -1;
    if (!linked(k)) return -1;
    if (letters.length === 1) {
      // One initial is a person only before a given name and a surname ("J. Vernon McGee").
      return t.dotted ? fromGiven(k + 1) : -1;
    }
    const next = tokens[k + 1]!;
    if (letters.length > 3 || !isName(next) || reference(k + 1)) return -1;
    const w = next.lower;
    if (isStopWord(w) || NOT_SURNAMES.has(w)) return -1;
    let fits: boolean;
    if (ABBREVIATIONS.has(letters.toLowerCase())) fits = SURNAMES.has(w) && !ix.words.has(w);
    else if (SURNAMES.has(w)) fits = !(how.title && !t.dotted && isCommonWord(w));
    else if (unknown(w) || (MODERN_GIVEN_NAMES.has(w) && !isCommonWord(w))) fits = true;
    // Dotted initials are initials; undotted capitals before an ordinary word may be anything ("PE Teacher").
    else fits = t.dotted && !ORGANISATIONS.has(w);
    return fits ? extend(k + 1) : -1;
  };

  /** A title of today and a name: "Pastor Rick", "Bishop T.D. Jakes", "Dr. Tony Evans", "Mother Teresa". */
  const fromTitle = (i: number): number => {
    const t = tokens[i]!;
    if (t.dotted || !linked(i) || !/^[A-Za-z]+$/.test(t.word)) return -1;
    const next = tokens[i + 1]!;
    if (SHARED_TITLES.has(t.lower)) {
      if (!/^[A-Z]/.test(t.word) || !isName(next) || ix.words.has(next.lower) || reference(i + 1)) return -1;
      if (!MODERN_GIVEN_NAMES.has(next.lower) && !(unknown(next.lower) && !corrected(next))) return -1;
      const full = fromGiven(i + 1, true);
      return full >= 0 ? full : extend(i + 1);
    }
    if (!TITLES.has(t.lower)) return -1;
    const initials = fromInitials(i + 1);
    if (initials >= 0) return initials;
    const full = fromGiven(i + 1, true);
    if (full >= 0) return full;
    const pair = fromUnknown(i + 1);
    if (pair >= 0) return pair;
    if (!isName(next) || reference(i + 1)) return -1;
    const w = next.lower;
    const fits = BIBLE_GIVEN_NAMES.has(w) || MODERN_GIVEN_NAMES.has(w) || (SURNAMES.has(w) && !(how.title && isCommonWord(w))) || (w.length >= 2 && foreign(w));
    return fits ? extend(i + 1) : -1;
  };

  /** "my husband Mark", "our pastor John", "my best friend Sarah Thompson": the range of the name alone. */
  const fromRelation = (i: number): [number, number] | null => {
    const mine = tokens[i]!.lower;
    if ((mine !== "my" && mine !== "our") || !linked(i)) return null;
    let k = i + 1;
    if (RELATION_ADJECTIVES.has(tokens[k]!.lower) && linked(k)) k++;
    const relation = tokens[k]!;
    const who = relation.lower.replace(/-in-law$/, "").replace(/^ex-(?=.)/, "");
    // A comma may stand before the name ("my husband, Mark, says").
    if (!RELATIONS.has(who) || relation.owns || k + 1 >= tokens.length || /[^,]/.test(text.slice(relation.end, tokens[k + 1]!.at).trim())) return null;
    const name = tokens[++k]!;
    if (!isName(name) || reference(k)) return null;
    const w = name.lower;
    const surnamed = SURNAMES.has(w) && (how.sentence || !isCommonWord(w));
    // In a question written as a sentence, a capital right after "my daughter" marks a name even when the word is an
    // ordinary one ("my daughter Grace", "my friend Faith"). Not a word the Bible itself writes with a capital ("my
    // helper the Holy Spirit"), a title ("my friend Pastor Mike"), or a day, a month or a word of church life.
    const plain = how.sentence && w.length >= 3 && !ix.capitalised.has(w) && !isStopWord(w) && !NOT_SURNAMES.has(w) && !TITLES.has(w) && !SHARED_TITLES.has(w) && !BIBLE_RANKS.has(w) && !RELATIONS.has(w) && !findBook(w);
    if (!BIBLE_GIVEN_NAMES.has(w) && !MODERN_GIVEN_NAMES.has(w) && !surnamed && !(unknown(w) && !corrected(name)) && !(ix.proper.has(w) && !DIVINE.has(w)) && !plain) return null;
    // "our brother Paul" and "our father Abraham" are how the church speaks of the Bible's own people.
    if (mine === "our" && togetherInBible(who, w)) return null;
    const full = fromGiven(k);
    if (full >= 0) return [k, full];
    // A double first name ("my wife Mary Beth", "my son John Paul").
    const second = tokens[k + 1];
    if (linked(k) && isName(second) && (BIBLE_GIVEN_NAMES.has(second.lower) || MODERN_GIVEN_NAMES.has(second.lower)) && (BIBLE_GIVEN_NAMES.has(w) || MODERN_GIVEN_NAMES.has(w)) && !reference(k + 1)) return [k, k + 1];
    return [k, extend(k)];
  };

  /**
   * Two capitalised words that are no words of English: "Zoltan Kowalczyk", or one such word before a listed surname:
   * "Jentezen Franklin", "Kanye West". The first must be known nowhere, the original languages and the routing
   * questions included ("Pistis Christou" is Greek, "Textus Receptus" a text, not a person).
   */
  const fromUnknown = (i: number): number => {
    const a = tokens[i]!;
    const b = tokens[i + 1];
    if (!isName(a) || !linked(i) || !isName(b) || a.lower.length < 3 || isKnownWord(a.lower)) return -1;
    const w = b.lower;
    // A listed surname that is no ordinary word says enough; one that is ("West") needs a sentence's lower case around it.
    const surnamed = SURNAMES.has(w) && (!isCommonWord(w) || (how.sentence && listed(i + 1)));
    if (surnamed && !isCommonWord(w)) return extend(i + 1);
    // A first word that is a misspelled ordinary word is the misspelled start of a sentence ("Explane Molinism"). One
    // spelled like a name in the Bible may be a given name of today ("Nabeel"), but only before a word that is no word.
    const first = corrected(a);
    if (first && (surnamed || !ix.proper.has(first))) return -1;
    if (surnamed) return extend(i + 1);
    // An unknown first name before a given name and a surname ("Jentezen Lee Franklin").
    if (!first && (BIBLE_GIVEN_NAMES.has(w) || MODERN_GIVEN_NAMES.has(w))) return fromGiven(i + 1);
    if (w.length < 3 || isKnownWord(w, false)) return -1;
    // The second word is no word at all, or, with a capital in the middle of a sentence, at most a misspelling of an
    // ordinary word the Bible never writes with a capital ("Jocko Willink" is not "willing"). A misspelled name or
    // title of the Bible is the Bible's own ("Yahweh Sabbaoth").
    const second = corrected(b);
    if (second && (first || !how.sentence || ix.capitalised.has(second) || isTopicWord(second) || NOT_SURNAMES.has(second))) return -1;
    return extend(i + 1);
  };

  const spans: [number, number][] = [];
  let i = 0;
  while (i < tokens.length) {
    let from = i;
    let to = fromTitle(i);
    if (to < 0) to = fromInitials(i);
    if (to < 0) {
      const related = fromRelation(i);
      if (related) [from, to] = related;
    }
    if (to < 0) to = fromGiven(i);
    if (to < 0) to = fromUnknown(i);
    if (to < 0) {
      i++;
      continue;
    }
    spans.push([tokens[from]!.at, tokens[to]!.end]);
    i = to + 1;
  }
  return spans;
}

/** The text with the modern personal names in it taken out (for topic matching and search only). */
export function withoutPersonNames(text: string): string {
  const spans = personNameSpans(text);
  if (!spans.length) return text;
  let out = "";
  let at = 0;
  for (const [a, b] of spans) {
    out += text.slice(at, a);
    at = b;
  }
  return (out + text.slice(at)).replace(/[ \t]{2,}/g, " ");
}
