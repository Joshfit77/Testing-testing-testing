/**
 * The hand-written part of question routing: a vocabulary per knowledge area (word stems, synonyms, phrases, with
 * weights) and patterns for references, Bible books and biblical people. Its scores are features of the learned
 * router (routing.ts); they are never shown to members.
 */
import { findReferences } from "@/lib/bible/ai";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import type { CategoryId } from "./config";

/**
 * Vocabulary per area. A plain entry matches a whole word; an entry ending in "*" matches any word starting with it
 * ("repent*": repent, repents, repented, repentance); an entry with a space is a phrase. A weight after "^" overrides
 * the default (words 1, phrases 2): technical terms count more ("aorist^2"), generic ones less ("mean^0.5").
 */
const VOCABULARY: Record<CategoryId, string[]> = {
  languages: [
    "greek^2", "hebrew*^2", "aramaic^2", "koine^2", "septuagint^2", "lxx^2", "interlinear^2", "lexicon*^2", "lexical^2", "strong's^2", "strongs^2",
    "transliterat*^2", "etymolog*^2", "morpholog*^2", "grammar*", "grammatical", "syntax", "tense", "tenses", "aorist^2", "imperfect", "participle*^2",
    "imperative*^2", "subjunctive^2", "infinitive^2", "verb", "verbs", "noun", "nouns", "genitive^2", "lemma^2", "agape^2", "phileo^2", "logos^2", "hesed^2",
    "chesed^2", "shalom^2", "yahweh^2", "elohim^2", "adonai^2", "kurios^2", "pistis^2", "metanoia^2", "dikaiosune^2", "ruach^2", "nephesh^2", "torah",
    "original language", "original languages", "original text", "original word", "original meaning", "literal meaning", "literal sense",
    "literally mean", "word for^1", "the word^1", "root word", "word study", "word studies", "verb form", "translated as^1", "translation of^1",
    "in the greek", "in the hebrew", "in greek", "in hebrew",
  ],
  history: [
    "histor*", "archaeolog*^2", "archeolog*^2", "excavat*^2", "dug up", "inscription*^2", "artifact*", "artefact*", "manuscript*^2", "scroll*",
    "dead sea", "codex^2", "codices^2", "papyr*^2", "ancient", "empire*", "roman empire", "roman rule", "rome", "babylon*", "assyria*", "persia*", "egypt*",
    "pharaoh*", "hittite*", "canaan*", "philistin*", "herod*", "pilate", "caesar*", "augustus", "tiberius", "nero", "josephus^2", "tacitus^2",
    "pliny", "pharisee*", "sadducee*", "essene*", "sanhedrin", "synagogue*", "second temple", "first century", "first-century",
    "1st century", "galilee", "judea", "judaea", "samaria*", "nazareth", "bethlehem", "jerusalem", "culture", "cultural", "custom*",
    "who wrote", "authorship^2", "written when", "when was^1", "date of", "dating", "canon*", "council*", "creed*", "nicene^2", "nicaea^2",
    "chalcedon^2", "church fathers", "early church", "early christians", "church history", "apostolic fathers", "reformation^2", "reformer*^2",
    "luther", "calvin", "augustine", "wesley", "spurgeon", "puritan*", "great awakening", "revival*", "missionar*", "denomination*",
    "catholic*", "protestant*", "orthodox church", "eastern orthodox", "martyr*", "ruled", "king of^1", "lived there", "life like^1",
    "church begin", "church began", "6th century", "century bc", "century ad", "ancient israel", "in israel", "israelites",
  ],
  apologetics: [
    "apologetic*^2", "prove", "proof", "evidence*", "evidential", "objection*", "argument*", "defend*", "defense", "defence",
    "atheis*^2", "agnostic*^2", "skeptic*^2", "sceptic*^2", "unbeliever*", "nonbeliever*", "non-christian*", "muslim*", "islam*", "quran",
    "koran", "mormon*", "jehovah's", "witnesses", "hindu*", "buddhis*", "cult*", "other religions", "world religions", "contradict*",
    "reliab*^2", "trustworthy", "myth*", "legend*", "fairy", "made up", "science", "scientist*", "evolution", "big bang", "age of the earth",
    "worldview*", "problem of evil", "allow suffering", "allow children", "allow evil", "god allow", "why would god", "why does god allow",
    "is god real", "does god exist", "god exist", "existence of god", "really true", "is christianity true", "true religion", "historical",
    "evangeli*^2", "share the gospel", "share my faith", "sharing my faith", "sharing the gospel", "tell my^1", "tell others", "tell people",
    "tell someone", "tell somebody", "witness to", "witnessing", "coworker*", "co-worker*", "neighbour", "neighbor", "friend who^1",
    "my friend^1", "respond to^1", "answer an^1", "answer a^1", "persuade", "convince", "resurrection evidence", "empty tomb",
    "prophec*^0.5", "fulfilled prophecy", "reject*", "athens", "areopagus", "woman at the well", "why do christians believe", "preach*^0.5",
    // Phase 5: doubt about the faith itself, and whether something can be trusted.
    "doubt*", "deconstruct*^2", "not sure i believe", "believe any of it", "believe it anymore", "losing my faith", "lost my faith",
    "crisis of faith", "faith crisis", "can i trust", "can we trust", "should i trust", "should we trust", "why trust", "how do we know",
    "how can we know", "got it right",
  ],
  doctrine: [
    "god^0.5", "god's^0.5", "jesus^0.5", "christ^0.5", "christ's^0.5", "messiah", "lord^0.5", "father^0.5", "son^0.5", "holy spirit", "spirit",
    "trinity^1.5", "triune^1.5", "deity^1.5", "divinity", "divine", "incarnat*^1.5", "virgin birth", "virgin", "crucif*", "cross", "atone*^1.5",
    "propitiat*^1.5", "redeem*", "redemption", "ransom", "sacrifice*", "blood", "gospel", "good news", "salvation^1.5", "saved", "save",
    "savior", "saviour", "repent*^2", "faith", "believe", "believing", "belief", "grace", "mercy", "forgiv*", "forgiven", "justif*^1.5",
    "made right", "righteous*", "sanctif*^1.5", "holiness", "glorif*", "regenerat*^1.5", "born again", "new birth", "convert*", "conversion",
    "elect", "election", "chosen", "predestin*^1.5", "sovereign*", "free will", "eternal", "eternity", "heaven", "hell", "judgment",
    "judgement", "wrath", "sin", "sins", "sinful", "sinner*", "law", "commandment*", "ten commandments", "covenant*", "baptism", "baptis*",
    "baptiz*", "lord's supper", "communion", "church^0.5", "angel*", "demon*", "satan", "devil", "resurrection", "risen", "rose again",
    "second coming", "return of christ", "end times", "rapture", "millennium", "millennial", "tribulation", "after death", "after we die",
    "when we die", "life after", "afterlife", "assurance", "eternal security", "lose my salvation", "inspired", "inspiration", "inerran*",
    "infallib*", "sufficien*", "authority of scripture", "word of god", "tradition", "relevant", "count as scripture", "trust the bible",
    "doctrine*", "theolog*", "obedien*", "good works", "works", "reward*", "perish", "the only way", "disagree*^2", "godly sorrow",
    "worldly sorrow", "examine yourselves", "old self", "new self", "flesh", "perfect", "perfection", "true believer", "seem christian",
    "really saved", "acceptable to god", "die", "died", "death", "human", "humanity", "worship*", "one and three", "exist before",
    "teach^0.5", "teaches^0.5", "teaching about", "god's love", "reject christ", "who is god", "is god", "sexual*", "purity", "church begin",
    "messianic", "the son", "son of god", "son of man", "share the gospel^1", "sharing the gospel^1", "explain the gospel",
    // Phase 5. Creeds and the canon's disputed books state or settle doctrine; whether being good is enough for God;
    // which of the Old Testament's laws still apply; other groups' teaching about God; sexuality; how a passage is
    // rightly read and preached; teaching that promises health, wealth or results for faith.
    "creed*", "confession of faith", "apocrypha*^2", "deuterocanon*^2", "extra books", "good person", "good people", "good man",
    "good woman", "good enough", "good deeds", "get into heaven", "go to heaven", "earn salvation", "earn god's", "still apply",
    "still applies", "apply today", "applies today", "ceremonial", "jehovah's witness", "latter-day", "oneness", "gay", "homosexual*",
    "same-sex", "same sex", "lgbt*", "transgender*", "hermeneutic*^2", "exege*^2", "eisege*^2", "allegor*", "preached^0.5",
    "preaching^0.5", "sermon^0.5", "sermons^0.5", "manifest", "manifesting^2", "manifestation", "law of attraction", "speak it into",
    "name it and claim", "prosperity^2", "word of faith", "positive confession", "seed faith", "health and wealth", "unlocks",
  ],
  personal: [
    "struggl*", "anxi*", "worr*", "fear*", "afraid", "depress*", "grie*", "griev*", "lonel*", "discourag*", "exhausted", "tired", "burnout",
    "marriage", "married", "marry", "spouse*", "husband*", "wife", "wives", "divorce*", "parent*", "kids", "children", "dating", "single*", "sex",
    "sexual*", "conflict*", "purity", "relationship*", "friendship*",
    "lust", "pornograph*", "temptation", "tempted", "addiction*", "addicted", "anger", "angry", "temper", "bitter*", "jealous*", "envy",
    "pride", "proud", "prayer", "prayers", "pray", "praying", "devotion*", "quiet time", "habit*", "routine", "discipline", "self-discipline",
    "fitness", "exercise", "workout*", "athlete*", "competition", "physique", "body", "health", "food", "diet", "rest", "sleep", "purpose",
    "calling", "job", "career", "work life", "money", "debt", "giving", "tithe", "tithing", "generosity", "suffering", "doubt*",
    "encourag*", "comfort", "hope", "disciple*", "spiritual disciplines", "fasting", "accountab*", "mentor*", "christian living",
    "daily walk", "grow in", "grow closer", "spiritual growth", "far from god", "distant from god", "live it out", "apply this",
    "in my life", "tattoo*", "alcohol", "drink", "drinking", "forgive someone", "forgive my", "my struggle", "how do i^1", "how can i^1",
    "how should i^1", "what should i^1",
  ],
  scripture: [
    "verse", "verses", "chapter", "chapters", "passage*", "book of", "gospel of", "epistle*", "letter to", "psalm", "psalms", "proverb*",
    "parable*", "prophec*", "prophet*", "meaning^0.5", "mean^0.5", "means^0.5", "interpret*", "context", "explain^0.5", "summar*", "overview",
    "outline", "structure", "theme*", "cross-reference*", "cross reference*", "story of", "walk me through", "verse by verse", "main point",
    "what happened", "who was^1", "who were^1", "old testament", "new testament", "scripture^0.5", "scriptures^0.5", "bible^0.5",
    "bible say^0.5", "love your enemies", "sermon on the mount", "beatitude*", "ten plagues", "creation account",
  ],
};

/** Biblical people: Scripture (the accounts), and history for rulers and peoples. */
export const BIBLICAL_PEOPLE = /\b(adam|eve|cain|abel|noah|abraham|sarah|isaac|jacob|esau|joseph|moses|aaron|miriam|joshua|gideon|samson|ruth|naomi|boaz|samuel|saul|david|goliath|solomon|elijah|elisha|isaiah|jeremiah|ezekiel|daniel|jonah|esther|nehemiah|ezra|job|mary|martha|lazarus|nicodemus|zacchaeus|peter|andrew|james|thomas|judas|matthew|mark|luke|paul|barnabas|timothy|silas|stephen|lydia|priscilla|aquila|john the baptist)\b/i;
// "Romans" followed by a chapter is the letter, not the people.
export const RULERS_AND_PEOPLES = /\b(pharaoh|nebuchadnezzar|cyrus|darius|herod|pilate|caesar|augustus|tiberius|nero|pharisees|sadducees|samaritans|philistines|romans(?!\s*\d)|babylonians|assyrians|persians)\b/i;
export const BOOK_NAMES = new RegExp(`\\b(${BIBLE_BOOKS.map((b) => b.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|")})\\b`, "i");

/** A message that only makes sense after an earlier one. */
export const FOLLOW_UP_START = /^(?:and|but|so|then|also|or|what about|how about|why|why not|how so|is that|does that|was that|are they|is it|was it|did he|did she|did they|tell me more|more on|say more|go on|continue|explain (?:that|this|it|more)|can you (?:explain|expand|give)|in what way|what if|which one|where is that|and in|and what|okay|ok)\b/i;
export const PRONOUN = /\b(?:it|this|that|these|those|he|she|they|him|her|them|his|its|there)\b/i;

export function words(text: string): string[] {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'\s-]/g, " ").split(/\s+/).filter(Boolean);
}

export function lexiconScores(question: string): Record<CategoryId, number> {
  const ws = words(question);
  const text = ` ${ws.join(" ")} `;
  const out = { scripture: 0, doctrine: 0, apologetics: 0, languages: 0, history: 0, personal: 0 } as Record<CategoryId, number>;
  for (const [area, vocab] of Object.entries(VOCABULARY) as [CategoryId, string[]][]) {
    for (const raw of vocab) {
      const [entry, w] = raw.split("^") as [string, string | undefined];
      const weight = w ? Number(w) : entry.includes(" ") ? 2 : 1;
      if (entry.includes(" ")) {
        if (text.includes(` ${entry.replace(/\*$/, "")}`)) out[area] += weight;
      } else if (entry.endsWith("*")) {
        const stem = entry.slice(0, -1);
        if (ws.some((x) => x.startsWith(stem))) out[area] += weight;
      } else if (ws.includes(entry)) {
        out[area] += weight;
      }
    }
  }
  // First person: a question about the member's own life.
  if (/(?:^|\s)(?:i|i'm|i've|i'll|i am|my)\b/.test(text)) out.personal += 1.5;
  if (findReferences(question).length || BOOK_NAMES.test(question)) out.scripture += 2;
  if (BIBLICAL_PEOPLE.test(question)) out.scripture += 1.5;
  if (RULERS_AND_PEOPLES.test(question)) out.history += 1.5;
  // A quoted word with "mean" is a word study: "What does 'agape' mean?"
  if (/["“'‘][a-z]+["”'’]/i.test(question) && /\bmean|signif|sense\b/i.test(question)) out.languages += 1.5;
  return out;
}

