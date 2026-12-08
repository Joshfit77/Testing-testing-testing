/**
 * Text handling shared by Scripture retrieval: tokens, a light English stemmer (the same on the Bible text and on
 * questions, so "loved", "loving" and "loves" meet), stop words, and how people's modern wording maps onto the BSB's
 * vocabulary ("worry" → anxious, "kids" → children). Pure; no theology here: which passages answer which doctrine is in
 * topic-index.ts, under theological review.
 */
import { ownEntry } from "@/lib/own-entry";

const IRREGULAR: Record<string, string> = {
  children: "child", men: "man", women: "woman", feet: "foot", teeth: "tooth", brethren: "brother", brothers: "brother",
  sisters: "sister", people: "people", gave: "give", given: "give", gives: "give", giving: "give", went: "go", gone: "go",
  goes: "go", came: "come", comes: "come", coming: "come", spoke: "speak", spoken: "speak", spake: "speak", said: "say",
  says: "say", saying: "say", taught: "teach", teaches: "teach", teaching: "teach", knew: "know", known: "know", knows: "know",
  sought: "seek", saw: "see", seen: "see", sees: "see", wrote: "write", written: "write", ate: "eat", eaten: "eat",
  rose: "rise", risen: "rise", arose: "rise", raised: "raise", fell: "fall", fallen: "fall", forgave: "forgive",
  forgiven: "forgive", forgiveness: "forgive", forgiving: "forgive", chose: "choose", chosen: "choose", choice: "choose",
  died: "die", dies: "die", dying: "die", dead: "dead", death: "death", lives: "life", lived: "live", living: "live",
  believed: "believe", believes: "believe", believing: "believe", belief: "believe", believers: "believer",
  sins: "sin", sinned: "sin", sinning: "sin", sinful: "sin", sinner: "sinner", sinners: "sinner",
  wept: "weep", weeping: "weep", slew: "slay", slain: "slay", fought: "fight", led: "lead", fled: "flee", built: "build",
  bore: "bear", born: "born", borne: "bear", began: "begin", begun: "begin", begotten: "beget", thought: "think",
  bought: "buy", brought: "bring", caught: "catch", stood: "stand", understood: "understand", told: "tell", sold: "sell",
  held: "hold", kept: "keep", left: "leave", lost: "lose", heard: "hear", sent: "send", sat: "sit", met: "meet",
  angry: "anger", angered: "anger", afraid: "fear", feared: "fear", fearful: "fear", fears: "fear", fearing: "fear",
  holy: "holy", holiness: "holy", righteousness: "righteous", wickedness: "wicked", humble: "humble", humility: "humble",
  humbled: "humble", proud: "pride", gracious: "grace", merciful: "mercy", mercies: "mercy", faithful: "faith",
  faithfulness: "faith", glorious: "glory", glorified: "glorify", glorify: "glorify", baptized: "baptize",
  baptizing: "baptize", baptism: "baptize", resurrection: "resurrection", crucified: "crucify", crucifixion: "crucify",
  prophecy: "prophesy", prophesied: "prophesy", prophecies: "prophesy", prophets: "prophet", apostles: "apostle",
  disciples: "disciple", angels: "angel", demons: "demon", nations: "nation", gentiles: "gentile", israelites: "israelite",
  pharisees: "pharisee", sadducees: "sadducee", samaritans: "samaritan", psalms: "psalm", commandments: "commandment",
  wives: "wife", husbands: "husband", sons: "son", daughters: "daughter", fathers: "father", mothers: "mother",
  shepherds: "shepherd", sheep: "sheep", oxen: "ox", lice: "louse", mice: "mouse", geese: "goose",
};

/** Lower case, diacritics and curly quotes folded, letters, digits and apostrophes only. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "'ll", "'d", "'ve", "'re", "'m" on the end of a word ("he'll", "we'd", "they've", "you're", "I'm"). */
const CONTRACTION = /'(?:ll|d|ve|re|m)$/;

/** A light suffix stemmer: enough to join inflections, deliberately conservative so distinct words stay apart. */
export function stem(word: string): string {
  // "he'll" is "he", not "hell"; "we'd" is "we", not "wed" (the BSB has no contractions, so only questions change).
  let w = word.replace(CONTRACTION, "").replace(/'s$|'$/g, "").replace(/'/g, "");
  // An irregular form is stemmed as the word it stands for, so that every form of a word has one stem: "forgiving" and
  // "forgave" meet "forgive" and "forgives", "believed" meets "believe" (they did not: the word itself lost its final
  // "e" and its other forms kept it, so a question with "forgive" missed the verses and topics with "forgiving").
  // (ownEntry: a question's word such as "constructor" is no entry of the table; see own-entry.ts.)
  w = ownEntry(IRREGULAR, w) ?? w;
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("ied") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("ness") && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith("ingly") && w.length > 7) w = w.slice(0, -5);
  else if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("edly") && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("ly") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 4 && /(?:ch|sh|x|z|ss)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && w.length > 3 && !/(?:ss|us|is|os)$/.test(w)) w = w.slice(0, -1);
  // Doubled final consonant after stripping ("sinned" handled above; "stopped" → "stop").
  if (/([bdfgmnprt])\1$/.test(w) && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  return w;
}

/** Words that carry no search meaning in a question or a verse. */
export const STOP_WORDS = new Set(
  (
    "a about above according after again against all almost also although am among an and another any anyone anything are aren't as ask asked asking at " +
    "back be became because become been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't done down during " +
    "each either else even ever every exactly explain explained few for from further get gets getting give go going got had hadn't has hasn't have haven't having he he's " +
    "her here hers herself him himself his how however i i'm i've if in into is isn't it it's its itself just know let like make many may me mean meaning means meant " +
    "might mine more most much must my myself need no nor not now of off often on once only or other others our ours ourselves out over own please put quite rather " +
    "really said same say says see seem shall she should shouldn't show since so some someone something still such sure take tell than that that's the their theirs them " +
    "themselves then there there's these they they're thing things think this those though through thus to told too under until up upon us use used very want was wasn't " +
    "we we're were weren't what what's whatever when where where's whether which while who who's whom whose why will with within without won't would wouldn't yes yet you " +
    "you're your yours yourself yourselves bible biblical scripture scriptures verse verses passage passages chapter chapters book books teach teaches taught " +
    "talk talks talking story stories walk walks happened happen happens actually simple simply words word plainly kind sort lot bit well also okay ok"
  ).split(" "),
);

/** Contractions typed without their apostrophe, and other filler of informal writing ("i dont know", "whats the point"). */
const INFORMAL = new Set(
  "dont doesnt didnt cant wont isnt arent wasnt werent hasnt havent hadnt wouldnt couldnt shouldnt im ive youre theyre thats whats hes shes theres wheres whos aint gonna wanna gotta kinda sorta idk tbh lol btw".split(" "),
);

/**
 * Whether a word of a question carries no search meaning: the stop words, any contraction of one ("he'll", "we'd",
 * "mustn't") and contractions typed without the apostrophe ("dont", "im").
 */
export function isStopWord(word: string): boolean {
  if (STOP_WORDS.has(word) || INFORMAL.has(word)) return true;
  if (word.endsWith("n't")) return true;
  const base = word.replace(CONTRACTION, "").replace(/'s$/, "");
  return base !== word && STOP_WORDS.has(base);
}

/** Content tokens of a text: normalized, stop words removed, stemmed. */
export function contentStems(text: string): string[] {
  return normalizeText(text)
    .split(" ")
    .filter((w) => w.length >= 2 && !isStopWord(w) && !/^\d+$/.test(w))
    .map(stem)
    .filter((s) => s.length >= 2);
}

/**
 * Modern wording → the BSB's words (stems), with how strongly each stands in for the original (0–1). Lexical only:
 * "worry" is "anxious" in the BSB; it says nothing about which passages a doctrine rests on.
 */
export const VOCABULARY: Record<string, [string, number][]> = {
  worry: [["anxious", 0.9], ["anxiety", 0.9], ["worry", 1], ["trouble", 0.5]],
  anxious: [["anxious", 1], ["anxiety", 0.9], ["worry", 0.8]],
  anxiety: [["anxious", 0.9], ["anxiety", 1], ["worry", 0.8]],
  stress: [["anxious", 0.7], ["trouble", 0.6], ["burden", 0.5]],
  scared: [["fear", 0.9], ["afraid", 0.9]],
  fear: [["fear", 1], ["afraid", 0.9], ["terror", 0.5]],
  depress: [["downcast", 0.8], ["despair", 0.8], ["soul", 0.4], ["sorrow", 0.6]],
  depression: [["downcast", 0.8], ["despair", 0.8], ["sorrow", 0.6]],
  sad: [["sorrow", 0.8], ["grief", 0.7], ["downcast", 0.6], ["weep", 0.5]],
  grief: [["grief", 1], ["sorrow", 0.9], ["mourn", 0.8], ["weep", 0.6]],
  griev: [["grief", 0.9], ["sorrow", 0.9], ["mourn", 0.8]],
  mourn: [["mourn", 1], ["grief", 0.8], ["sorrow", 0.7]],
  lonely: [["alone", 0.9], ["forsake", 0.7], ["desolate", 0.6]],
  loneliness: [["alone", 0.9], ["forsake", 0.7]],
  alone: [["alone", 1], ["forsake", 0.6]],
  kid: [["child", 0.9], ["son", 0.4], ["daughter", 0.4]],
  parent: [["father", 0.7], ["mother", 0.7], ["child", 0.5]],
  parenting: [["child", 0.8], ["father", 0.6], ["train", 0.5]],
  raise: [["raise", 1], ["train", 0.4]],
  job: [["work", 0.9], ["labor", 0.8], ["toil", 0.6]],
  career: [["work", 0.8], ["labor", 0.7]],
  money: [["money", 1], ["wealth", 0.8], ["rich", 0.7], ["silver", 0.4]],
  rich: [["rich", 1], ["wealth", 0.9], ["riches", 0.9]],
  wealth: [["wealth", 1], ["rich", 0.9]],
  give: [["give", 1], ["offering", 0.5], ["tithe", 0.5]],
  tithe: [["tithe", 1], ["tenth", 0.9], ["offering", 0.6]],
  tithing: [["tithe", 1], ["tenth", 0.9], ["offering", 0.6]],
  health: [["body", 0.7], ["strength", 0.5], ["heal", 0.5]],
  body: [["body", 1], ["flesh", 0.4]],
  exercise: [["train", 0.8], ["discipline", 0.7], ["body", 0.6]],
  fitness: [["train", 0.7], ["body", 0.7], ["discipline", 0.6]],
  angry: [["anger", 1], ["wrath", 0.7]],
  temper: [["anger", 0.9], ["quick", 0.4]],
  mad: [["anger", 0.8]],
  marriage: [["marry", 0.9], ["wife", 0.7], ["husband", 0.7]],
  married: [["marry", 1], ["wife", 0.6], ["husband", 0.6]],
  divorce: [["divorce", 1], ["put", 0.3], ["away", 0.3]],
  sex: [["sexual", 0.9], ["immorality", 0.6], ["marriage", 0.5]],
  guilt: [["guilt", 1], ["guilty", 0.9], ["condemnation", 0.7], ["conscience", 0.6]],
  guilty: [["guilt", 0.9], ["guilty", 1], ["condemnation", 0.7]],
  shame: [["shame", 1], ["ashamed", 0.9], ["disgrace", 0.7]],
  doubt: [["doubt", 1], ["unbelief", 0.8], ["believe", 0.4]],
  doubts: [["doubt", 1], ["unbelief", 0.8]],
  saved: [["save", 1], ["salvation", 0.9]],
  save: [["save", 1], ["salvation", 0.9]],
  salvation: [["salvation", 1], ["save", 0.9]],
  heaven: [["heaven", 1], ["paradise", 0.6]],
  hell: [["hell", 1], ["fire", 0.5], ["punishment", 0.5], ["hades", 0.7]],
  afterlife: [["dead", 0.6], ["resurrection", 0.7], ["life", 0.4]],
  die: [["die", 1], ["death", 0.8], ["dead", 0.7]],
  death: [["death", 1], ["die", 0.8], ["dead", 0.7]],
  dad: [["father", 1]],
  mom: [["mother", 1]],
  mum: [["mother", 1]],
  pray: [["pray", 1], ["prayer", 0.9]],
  prayer: [["prayer", 1], ["pray", 0.9]],
  forgive: [["forgive", 1], ["pardon", 0.6]],
  hurt: [["wrong", 0.6], ["sin", 0.4], ["offend", 0.5]],
  enemy: [["enemy", 1], ["foe", 0.8]],
  enemies: [["enemy", 1], ["foe", 0.8]],
  temptation: [["temptation", 1], ["tempt", 0.9], ["trial", 0.5]],
  tempt: [["tempt", 1], ["temptation", 0.9]],
  addiction: [["slave", 0.6], ["desire", 0.5], ["flesh", 0.5]],
  lust: [["lust", 1], ["desire", 0.7], ["passion", 0.6]],
  pride: [["pride", 1], ["proud", 1], ["arrogant", 0.8], ["haughty", 0.7]],
  proud: [["pride", 1], ["proud", 1], ["arrogant", 0.8]],
  content: [["content", 1], ["contentment", 1]],
  contentment: [["content", 1], ["contentment", 1]],
  decision: [["guide", 0.6], ["counsel", 0.7], ["wisdom", 0.7], ["path", 0.5]],
  guidance: [["guide", 0.9], ["counsel", 0.8], ["path", 0.6], ["direct", 0.6]],
  purpose: [["purpose", 1], ["plan", 0.7]],
  suffering: [["suffer", 1], ["affliction", 0.8], ["trial", 0.7], ["tribulation", 0.6]],
  suffer: [["suffer", 1], ["affliction", 0.8], ["trial", 0.6]],
  pain: [["pain", 1], ["suffer", 0.6], ["affliction", 0.6]],
  evil: [["evil", 1], ["wicked", 0.6]],
  jesus: [["jesus", 1], ["christ", 0.6]],
  christ: [["christ", 1], ["jesus", 0.6]],
  spirit: [["spirit", 1]],
  church: [["church", 1], ["congregation", 0.6], ["body", 0.3]],
  communion: [["bread", 0.7], ["cup", 0.7], ["remembrance", 0.8], ["supper", 0.6]],
  cross: [["cross", 1], ["crucify", 0.8]],
  resurrect: [["resurrection", 1], ["rise", 0.8], ["raise", 0.8]],
  resurrection: [["resurrection", 1], ["rise", 0.8], ["raise", 0.8]],
  rapture: [["caught", 0.8], ["air", 0.5], ["coming", 0.5]],
  "second coming": [["coming", 0.9], ["return", 0.8]],
  return: [["return", 1], ["coming", 0.7]],
  trinity: [["father", 0.5], ["son", 0.4], ["spirit", 0.5]],
  inspired: [["breathe", 0.8], ["inspired", 1], ["scripture", 0.6]],
  homosexuality: [["sexual", 0.8], ["immorality", 0.7], ["nature", 0.4]],
  abortion: [["womb", 0.8], ["form", 0.4], ["knit", 0.6]],
  unborn: [["womb", 0.9]],
  suicide: [["life", 0.5], ["despair", 0.6]],
  government: [["authority", 0.9], ["governing", 0.9], ["ruler", 0.7], ["king", 0.4]],
  taxes: [["tax", 1], ["caesar", 0.6]],
  justice: [["justice", 1], ["just", 0.8], ["righteous", 0.5]],
  poor: [["poor", 1], ["needy", 0.9], ["oppressed", 0.5]],
  poverty: [["poor", 0.9], ["needy", 0.8]],
  creation: [["create", 1], ["made", 0.4], ["heavens", 0.4]],
  evolution: [["create", 0.8], ["kind", 0.5], ["dust", 0.5]],
  universe: [["heavens", 0.8], ["earth", 0.5], ["create", 0.6]],
  miracle: [["sign", 0.8], ["wonder", 0.8], ["miracle", 1]],
  miracles: [["sign", 0.8], ["wonder", 0.8], ["miracle", 1]],
  prophecy: [["prophesy", 1], ["fulfill", 0.7], ["prophet", 0.6]],
  fulfilled: [["fulfill", 1]],
  messiah: [["messiah", 1], ["christ", 0.8], ["anointed", 0.7]],
  gospel: [["gospel", 1], ["good", 0.3], ["news", 0.4]],
  evangelism: [["gospel", 0.8], ["preach", 0.7], ["witness", 0.7]],
  share: [["share", 1], ["preach", 0.4], ["witness", 0.4]],
  witness: [["witness", 1], ["testify", 0.7]],
  sabbath: [["sabbath", 1], ["rest", 0.5]],
  rest: [["rest", 1], ["sabbath", 0.4]],
  holy: [["holy", 1], ["sanctify", 0.6]],
  sanctification: [["sanctify", 1], ["holy", 0.8]],
  justification: [["justify", 1], ["righteous", 0.7]],
  justified: [["justify", 1], ["righteous", 0.6]],
  atonement: [["atonement", 1], ["propitiation", 0.8], ["sacrifice", 0.6], ["blood", 0.4]],
  repentance: [["repent", 1], ["repentance", 1]],
  repent: [["repent", 1], ["repentance", 0.9]],
  grace: [["grace", 1], ["gift", 0.4]],
  idol: [["idol", 1], ["image", 0.5]],
  worship: [["worship", 1], ["praise", 0.6]],
  praise: [["praise", 1], ["worship", 0.6]],
  joy: [["joy", 1], ["rejoice", 0.9], ["glad", 0.6]],
  happy: [["joy", 0.8], ["rejoice", 0.7], ["blessed", 0.6]],
  peace: [["peace", 1]],
  hope: [["hope", 1]],
  patience: [["patient", 1], ["patience", 1], ["endure", 0.6]],
  patient: [["patient", 1], ["patience", 1]],
  kindness: [["kind", 0.9], ["kindness", 1]],
  lie: [["lie", 1], ["deceive", 0.7], ["false", 0.6]],
  lying: [["lie", 1], ["deceive", 0.7], ["false", 0.6]],
  honest: [["truth", 0.8], ["honest", 1]],
  gossip: [["gossip", 1], ["slander", 0.8], ["tongue", 0.6]],
  tongue: [["tongue", 1], ["speech", 0.6], ["mouth", 0.5]],
  friend: [["friend", 1], ["companion", 0.7]],
  friendship: [["friend", 1], ["companion", 0.7]],
  drink: [["drink", 1], ["wine", 0.6], ["drunk", 0.6]],
  alcohol: [["wine", 0.9], ["drunk", 0.9], ["strong", 0.3]],
  drunk: [["drunk", 1], ["wine", 0.6]],
  tattoo: [["mark", 0.6], ["flesh", 0.4]],
  sick: [["sick", 1], ["heal", 0.7], ["ill", 0.7]],
  healing: [["heal", 1], ["sick", 0.6]],
  heal: [["heal", 1], ["sick", 0.6]],
};

/** The vocabulary by the stem of each entry's word ("forgave" has the stem of "forgive"). */
let vocabularyByStem: Map<string, [string, number][]> | null = null;

/** A token's vocabulary expansions, the token itself first. */
export function expandStem(s: string, raw?: string): [string, number][] {
  vocabularyByStem ??= new Map(Object.entries(VOCABULARY).map(([k, x]) => [stem(k), x]));
  const v = ownEntry(VOCABULARY, raw ?? "") ?? ownEntry(VOCABULARY, s) ?? vocabularyByStem.get(s);
  if (!v) return [[s, 1]];
  return v.some(([t]) => t === s) ? v.map(([t, w]) => [stem(t), w] as [string, number]) : [[s, 1], ...v.map(([t, w]) => [stem(t), w] as [string, number])];
}
