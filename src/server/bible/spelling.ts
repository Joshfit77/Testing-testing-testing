import "server-only";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { findBook } from "@/lib/bible/books";
import { normalizeText, VOCABULARY } from "@/lib/biblical-ai/retrieval-text";
import { TOPICS } from "@/lib/biblical-ai/topic-index";
import { BIBLE_GIVEN_NAMES, MODERN_GIVEN_NAMES, PLACES_AND_BRANDS, SURNAMES } from "./name-lists";
import { lexiconEntry } from "./original-languages";
import { exactEntriesForWord } from "./original-terms";
import { capitalsMarkNames, personNameSpans, startsSentence } from "./person-names";
import { verseIndex } from "./verse-index";

/**
 * Spelling correction for retrieval and routing (never shown to the member, never sent to the model in place of their
 * words): "is the trinty in the bible" → "trinity", "devorse" → "divorce".
 *
 * Two kinds of words are known. A word of either kind is never changed.
 * - The app's own vocabulary, which a misspelling is corrected INTO: every word of the BSB, the curated topics' names
 *   and aliases, a short list of the vocabulary of Bible study, and the words of the routing training questions that
 *   are not themselves misspellings.
 * - Everyday English, which is only left alone and is never a correction: the words of
 *   data/vocabulary/everyday-english.txt, the words of fitness, health and life today listed below, and common given
 *   names, surnames, places and brands (name-lists.ts). Without these, correctly spelled words became Bible words:
 *   "rehab" was read as Rahab, "sodium" as Sodom, "pilates" as Pilate, "trainer" as "trained" (Phase 5 review).
 *
 * A word of five letters or more that is in neither is corrected when it has one clear closest word in the app's
 * vocabulary. The closest word is chosen first, over the whole vocabulary (the fewest changed letters, a swap of
 * neighbours counting as one; then a word that sounds the same; then the more frequent word), and only then judged:
 * - one changed letter: accepted;
 * - two changed letters (words of six letters or more): accepted only when the typed word still sounds like the
 *   closest word, that is, has the same consonants in the same order ("devorse" and "divorce", "jelosy" and "jealousy",
 *   "Nazerath" and "Nazareth"), and the closest word is a word of the Bible, the topics or Bible study. "Canada" does
 *   not sound like "Canaan", nor "legacy" like "leafy", nor "constructor" like "constructed", so they would stay even
 *   if no list held them. (The sound is no protection for "creatine", which sounds like "creation": the lists of
 *   everyday words are.) This holds for long words too: measured on 488 questions written for the purpose, letting
 *   long words through without it gained no correction and added a wrong one, and allowing any two letters added four
 *   wrong ones for one gained;
 * - a word typed with a capital in the middle of a sentence is a name: it is corrected only when it sounds like the
 *   closest word ("Pharoah", "Soloman"), so that a name of today is not turned into a different name from the Bible
 *   ("Jakes" is not "James").
 * When the closest word is not accepted the answer is "no correction", never the next closest word ("neibor" is
 * "neighbor" or nothing, never "Nebo").
 *
 * Left as typed whatever their spelling: book names and their abbreviations, a word beside a number (a reference), a
 * known word with "s" added ("herods", "noahs"), a known original-language word, and a person of today named in the
 * question (person-names.ts). A known word with "ed", "ing" or "es" added is that word: it is corrected only into the
 * same word spelled right ("commited" → "committed"), never into a different one ("pastored" is not "pastured").
 * A spelling of another English-speaking country becomes the BSB's when the BSB has the word ("saviour" → "savior",
 * "baptised" → "baptized", "centre" → "center"); only the letter patterns that are such a spelling count, so a plural
 * or a past tense is not rewritten ("shoes" is not "shes", "tires" not "tiers", "hopped" not "hoped").
 *
 * Known limits.
 * - A correctly spelled everyday word typed by mistake for a Bible word is left alone ("angles" for "angels",
 *   "dessert" for "desert", "Pilot" for "Pilate").
 * - A word is only corrected into a word the app's vocabulary has ("manditory" stays: the Bible has no "mandatory").
 * - A word must begin with the right letter ("kristian" is not corrected), a word of four letters or fewer is never
 *   corrected ("flud"), and a word of five letters is corrected over one letter only ("wemon" stays).
 * - A name typed with a capital that does not sound like the Bible's spelling is left alone ("Goliah"): the same rule
 *   that keeps "Jakes" from becoming "James".
 * - A misspelling that reads as a Greek or Hebrew word is left alone ("Peeter" reads as peter, "firstborn").
 * - A misspelling one letter from a different word becomes that word ("frute" becomes "flute", not "fruit";
 *   "studyed" becomes "studded", not "studied").
 * - A misspelling in the routing training questions of a word the Bible does not have stays a known word ("wierd").
 * - A lone surname the lists do not hold, typed without a capital, is corrected like any other word.
 */

/**
 * Words members use about studying the Bible that neither the BSB nor the topics contain, so they are never
 * "corrected" into a Bible word (Phase 5: "grammar" had become "gammad", from Ezekiel 27:11).
 */
const STUDY_VOCABULARY = [
  "grammar grammatical syntax tense tenses aorist perfect imperfect pluperfect participle participles imperative imperatives",
  "subjunctive optative infinitive infinitives indicative genitive genitives accusative nominative dative vocative middle passive",
  "lexicon lexicons lexical lemma lemmas interlinear septuagint transliteration transliterations transliterate transliterated",
  "translation translations translator translators manuscript manuscripts textual variant variants etymology etymologies",
  "pentecostal pentecostals charismatic charismatics evangelical evangelicals denomination denominations denominational",
  "theology theological theologian theologians doctrinal hermeneutics hermeneutic exegesis exegetical eisegesis apologetics",
  "eschatology soteriology christology pneumatology ecclesiology trinitarian complementarian egalitarian cessationist continuationist",
].join(" ");

/**
 * Words of fitness, nutrition, health and life today that the everyday word list lacks (it was compiled before many of
 * them were common, and has no abbreviations). Known words only: nothing is ever corrected into one of them.
 */
const LIFE_TODAY = [
  // Training.
  "cardio pilates deload deloading deloaded kettlebell kettlebells dumbbells glutes glute delts lats pecs obliques deltoids",
  "deadlift deadlifts deadlifting deadlifted pushup pushups pullup pullups chinup chinups situp situps burpee burpees",
  "calisthenics plyometrics plyometric isometric isometrics hypertrophy superset supersets dropset dropsets amrap emom",
  "preworkout postworkout warmup warmups cooldown cardiovascular anaerobic bodybuilding bodybuilder bodybuilders",
  "powerlifting powerlifter powerlifters weightlifting weightlifter weightlifters strongman triathlon triathlete",
  "ultramarathon parkour barre elliptical stairmaster smartwatch wearable wearables pedometer fitspo gymnastic",
  // Food and supplements.
  "creatine casein whey collagen electrolyte electrolytes macronutrient macronutrients micronutrient micronutrients",
  "keto ketosis ketogenic ketones paleo veganism pescatarian flexitarian gluten carbs carb probiotic probiotics",
  "prebiotic prebiotics multivitamin multivitamins glutamine taurine bcaa bcaas nootropic nootropics ashwagandha",
  "turmeric melatonin glycogen triglycerides antioxidant antioxidants sucralose aspartame stevia erythritol fructose",
  "lactose biotin smoothie smoothies quinoa tempeh hummus kombucha kefir granola yoghurt macro superfood superfoods",
  // Health and medicine.
  "cortisol testosterone estrogen dopamine serotonin endorphin endorphins catabolic anabolic steroid steroids sarms",
  "peptide peptides semaglutide ozempic ibuprofen acetaminophen tylenol advil narcan naloxone opioid opioids fentanyl",
  "oxycodone adderall xanax prozac zoloft antidepressant antidepressants adhd ptsd bipolar dyslexia alzheimers chemo",
  "chemotherapy biopsy stillbirth infertility perimenopause postpartum prenatal vasectomy hysterectomy mastectomy",
  "endometriosis pcos fibromyalgia tendonitis tendinitis sciatica scoliosis bursitis fasciitis meniscus achilles",
  "physio physiotherapy physiotherapist chiropractor chiropractic detox vape vapes vaping vaped hookah nicotine",
  "cannabis edibles kratom psilocybin ketamine anorexic bulimia bulimic orthorexia dysmorphia dysphoria bingeing",
  "overeating undereating apnea insomnia pandemic covid coronavirus lockdown vaccinated unvaccinated telehealth",
  // Life today.
  "podcast podcasts podcaster selfie selfies texting texted sexting emoji emojis meme memes vlog vlogger influencer",
  "influencers livestream livestreams livestreaming streamer hashtag wifi smartphone smartphones screenshot gamer",
  "esports cryptocurrency crypto bitcoin blockchain chatbot chatgpt deepfake stepdad stepmom fiance fiancee hookup",
  "hookups situationship ghosted ghosting gaslighting gaslight narcissist narcissistic narcissism codependent",
  "codependency burnout mindfulness selfcare lgbt lgbtq transgender nonbinary cisgender pansexual asexual homeschool",
  "homeschooling homeschooled daycare",
  // Slang.
  "rizz bussin skibidi lowkey highkey deadass finna tryna bruh bestie besties hubby wifey doggo preggo wokeism boomer",
  "boomers zoomer zoomers doomscrolling gaslit adulting hangry bougie swole gainz roids tren delulu glowup simping",
  "stanning vibing chillin thicc yolo fomo goated cheugy incel incels femcel tradwife redpill blackpill looksmaxxing",
  "gymbro gymrat fitfam mealprep hiit metcon",
  // Church life and belief that neither the BSB nor the topics name.
  "devotional devotionals megachurch megachurches televangelist televangelists nondenominational deconstruction",
  "deconstructing exvangelical dispensationalism dispensational premillennial postmillennial amillennial preterism",
  "preterist annihilationism universalism universalist molinism monergism synergism creationism creationist reiki",
  "tarot horoscope horoscopes zodiac ouija chakra chakras nirvana halal seder journaling",
  "maundy lenten eucharistic sacramental catechesis novena vespers compline homily homilies offertory chasuble cassock",
  "monstrance thurible sacristy narthex transept vestry archdiocese presbytery prelate monsignor anchorite iconography",
  "beatification canonization canonized encyclical magisterium confirmand confirmands chrismation laity seminarian",
  "seminarians missional baptistry baptistery pedobaptism credobaptism paedobaptism anabaptist huguenot huguenots",
  "congregational congregationalist unitarian adventism lutheranism anglicanism pietism puritanism gnostic gnostics",
  "pelagianism docetism marcionism montanism donatism antinomian pseudepigrapha targum uncial redaction synoptic",
  "pericope chiasm chiastic typology perichoresis imputation reprobation supralapsarian infralapsarian amyraldian",
  "covenantal theonomy pretrib posttrib midtrib millennial futurist historicist ecumenism interfaith",
  "interdenominational parachurch homegroup lifegroup sabbatarian glossolalia televangelism apologist apologists",
  "discipling hymnody psalmody acolyte acolytes almsgiving",
  // Names of God and terms of the faith in Hebrew, Greek and Latin, as members type them.
  "jehovah yahweh adonai elohim jireh nissi rapha shammah tsidkenu rohi sabaoth elyon olam shaddai shema yisrael ruach",
  "hakodesh yeshua hamashiach shalom shabbat yom kippur rosh hashanah torah tanakh talmud mishnah midrash maranatha",
  "sola solus soli gratia fide scriptura christus deo gloria imago dei lectio divina kyrie eleison agnus deus coram",
  "missio semper reformanda ecclesia simul justus theologia crucis ordo salutis sensus kadosh hashem tzevaot chayim",
  "mekoddishkem tikkun roi theotokos filioque",
].join(" ");

interface Vocabulary {
  /** The app's own vocabulary with how often each word occurs: the words a misspelling is corrected into. */
  targets: Map<string, number>;
  /** Target words of four letters or more, by first letter. */
  byFirst: Map<string, string[]>;
  /** Words of the curated topics' titles and aliases. */
  topics: Set<string>;
  /** Words of the BSB, the topics and the vocabulary of Bible study (the targets without the routing questions' words). */
  own: Set<string>;
  /** Everyday words that are known but are never a correction. */
  everyday: Set<string>;
  /** Given names, surnames, places and brands of today: known, and never a correction. */
  names: Set<string>;
}

let vocabulary: Vocabulary | null = null;

/** Target words a misspelling can be corrected into, by first letter. A possessive is never a correction ("joseph's"). */
function byFirstLetter(targets: Map<string, number>): Map<string, string[]> {
  const byFirst = new Map<string, string[]>();
  for (const w of targets.keys()) {
    if (w.length < 4 || w.includes("'")) continue;
    const k = w[0]!;
    let l = byFirst.get(k);
    if (!l) byFirst.set(k, (l = []));
    l.push(w);
  }
  return byFirst;
}

function load(): Vocabulary {
  if (vocabulary) return vocabulary;
  const targets = new Map<string, number>();
  const words = (text: string) => normalizeText(text).split(" ").filter((w) => w.length >= 2 && /^[a-z']+$/.test(w));
  const add = (text: string, n = 1) => {
    for (const w of words(text)) targets.set(w, (targets.get(w) ?? 0) + n);
  };
  for (const t of verseIndex().norm) add(t);
  const topics = new Set<string>();
  for (const t of TOPICS) {
    const text = [t.title, ...t.aliases].join(" ");
    add(text, 5);
    for (const w of normalizeText(text).split(" ")) topics.add(w);
  }
  add(STUDY_VOCABULARY, 5);
  const own = new Set(targets.keys());
  // One word a line (data/vocabulary/README.md says where the list comes from and under what licence). It leaves out the
  // words the BSB has, which are known from the Bible text above.
  let listed: string[] = [];
  try {
    listed = readFileSync(path.join(process.cwd(), "data", "vocabulary", "everyday-english.txt"), "utf8").split("\n");
  } catch (e) {
    // The list is a refinement. If the file was left out of a build, correct with the lists in this file rather than
    // fail every question; the vocabulary is built once, so this is logged once.
    console.error("[bible] everyday word list unavailable: everyday words may be corrected into Bible words", e);
  }
  const everyday = new Set(listed);
  everyday.delete("");
  for (const w of LIFE_TODAY.split(" ")) everyday.add(w);
  // Modern wording the search already knows how to read ("worry" → anxious) is not a misspelling either.
  for (const w of Object.keys(VOCABULARY)) everyday.add(w);
  const names = new Set<string>();
  for (const l of [BIBLE_GIVEN_NAMES, MODERN_GIVEN_NAMES, SURNAMES, PLACES_AND_BRANDS]) for (const w of l) names.add(w);
  const v: Vocabulary = { targets, byFirst: byFirstLetter(targets), topics, own, everyday, names };
  // The routing training questions add the words of church history and study that members ask about ("Bonhoeffer",
  // "Septuagint"). They are written as members write, misspellings included ("galations", "freind"): a word of theirs
  // that is itself a misspelling of a word known so far is left out, or it would be taken for a right spelling.
  const training = new Map<string, number>();
  const dir = path.join(process.cwd(), "data", "routing");
  for (const f of readdirSync(dir).filter((x) => /^training.*\.json$/.test(x))) for (const row of JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { q: string }[]) for (const w of words(row.q)) training.set(w, (training.get(w) ?? 0) + 2);
  for (const [w, n] of training) if (own.has(w) || correction(w, false, v) === null) targets.set(w, (targets.get(w) ?? 0) + n);
  v.byFirst = byFirstLetter(targets);
  vocabulary = v;
  return v;
}

/** Whether a word (lower case) is one of the curated topics' titles or aliases. */
export function isTopicWord(word: string): boolean {
  return load().topics.has(word);
}

/**
 * Whether a typed word is an original-language word a member may mean as typed ("hesed", "agape"). A word that is only
 * a proper name in the lexicon does not count: there the BSB's spelling is wanted.
 */
function isOriginalLanguageWord(w: string): boolean {
  // An entry is only ever a Strong's number. (The lookup has returned other things for an English word that is also the
  // name of something every table has, such as "constructor"; such an answer is not an entry.)
  return exactEntriesForWord(w).some((e) => typeof e.strong === "string" && !(lexiconEntry(e.strong)?.partOfSpeech ?? "N:").startsWith("N:"));
}

/**
 * Whether a word (lower case) is known anywhere: the Bible, the topics, the vocabulary of Bible study, the routing
 * questions, everyday English, the names of today or the original languages. A word known nowhere is a misspelling or
 * a name of today. A surname may be spelled like a Greek or Hebrew word ("Caine", "Hagee"), so whoever asks about a
 * surname leaves the original languages out.
 */
export function isKnownWord(word: string, originalLanguages = true): boolean {
  const v = load();
  if (v.targets.has(word) || v.everyday.has(word) || v.names.has(word) || findBook(word)) return true;
  return originalLanguages && /^[a-z]+$/.test(word) && exactEntriesForWord(word).some((e) => typeof e.strong === "string");
}

/**
 * Whether a word (lower case) is an ordinary word of the Bible, of the topics or of everyday English, whatever else it
 * may be: "king", "white" and "bell" are, though they are surnames too; "osteen" and "thompson" are not.
 */
export function isCommonWord(word: string): boolean {
  const v = load();
  return v.own.has(word) || v.everyday.has(word);
}

/** Edit distance where swapping two adjacent letters ("Pharoah") counts as one edit (Damerau–Levenshtein, restricted). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2]! + 1);
      cur[j] = d;
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Consonants that are mistaken for one another when a word is spelled by ear share a digit. */
const SOUNDS: Record<string, string> = { b: "1", f: "1", p: "1", v: "1", c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2", d: "3", t: "3", l: "4", m: "5", n: "5", r: "6" };

/**
 * How a word sounds, roughly: its consonants in order, sound-alikes counted as one, with vowels, "h", "w", "y", a silent
 * "gh" and repeats left out. "habbakuk" and "habakkuk" sound the same; "narcan" and "nathan" do not.
 */
function sound(word: string): string {
  let out = "";
  for (const ch of word.replace(/(?<=.)gh/g, "")) {
    const s = SOUNDS[ch];
    if (s && !out.endsWith(s)) out += s;
  }
  return out;
}

/** Whether two words (lower case) sound alike when spelled by ear. */
export function soundsLike(a: string, b: string): boolean {
  return sound(a) === sound(b);
}

/**
 * Whether a typed word (lower case) could be a misspelling of another: one changed letter, or two in a word of six
 * letters or more that still sounds the same. The same measure the correction uses.
 */
export function spelledAlike(typed: string, word: string): boolean {
  if (typed.length < 5 || typed[0] !== word[0]) return false;
  const d = distance(typed, word, 2);
  return d === 1 || (d === 2 && typed.length >= 6 && soundsLike(typed, word));
}

/**
 * The BSB's spelling of a word typed the way another English-speaking country spells it ("saviour" → "savior",
 * "baptise" → "baptize", "counsellor" → "counselor"), or null. Only a spelling the app's vocabulary holds is returned.
 */
const OTHER_SPELLINGS: [RegExp, string][] = [
  [/our/, "or"],
  // "centre", "sceptres": after a consonant. After a vowel it is an ordinary ending ("tires" is not "tiers").
  [/(?<=[bcdfghklmnpstv])re$/, "er"],
  [/(?<=[bcdfghklmnpstv])re(?=[sd]$)/, "er"],
  [/is(?=e[ds]?$|ing$|ation)/, "iz"],
  [/ys(?=e[ds]?$|ing$)/, "yz"],
  [/ence$/, "ense"],
  [/ogue$/, "og"],
  [/dgement/, "dgment"],
  [/mme$/, "m"],
  [/ae/, "e"],
  // "foetus", "oestrogen": inside the word. At its end it is a plural or a past tense ("shoes", "zeroed", "canoe").
  [/oe(?=[a-z]{3})/, "e"],
  [/ll(?=ed$|ing$|er$|ers$|or$|ors$|ous$)/, "l"],
  // "worshipped". Elsewhere a doubled "p" is a different word ("hopped" is not "hoped").
  [/(?<=shi)pp(?=ed$|ing$|er$|ers$)/, "p"],
  [/l(?=ful$|ment$|l?s?$)/, "ll"],
];
function bsbSpelling(w: string, targets: Map<string, number>): string | null {
  for (const [from, to] of OTHER_SPELLINGS) {
    const other = w.replace(from, to);
    if (other !== w && targets.has(other)) return other;
  }
  return null;
}

/**
 * The word of the app's vocabulary closest to a typed word (lower case): the fewest changed letters, then a word that
 * sounds like it before one that does not ("Barabas" is Barabbas, not Barnabas), then the more frequent. Null if none
 * is near.
 */
function closest(w: string, v: Vocabulary): { word: string; changes: number; alike: boolean } | null {
  const max = w.length >= 6 ? 2 : 1;
  const heard = sound(w);
  let best: { word: string; changes: number; alike: boolean; n: number } | null = null;
  for (const c of v.byFirst.get(w[0]!) ?? []) {
    if (Math.abs(c.length - w.length) > max) continue;
    const d = distance(w, c, best ? best.changes : max);
    if (d > max || (best && d > best.changes)) continue;
    const alike = sound(c) === heard;
    const n = v.targets.get(c)!;
    if (!best || d < best.changes || (alike && !best.alike) || (alike === best.alike && n > best.n)) best = { word: c, changes: d, alike, n };
  }
  return best;
}

/**
 * The known word a typed word adds "ed", "ing" or "es" to ("pastored", "deloading", "discipling"), without the final "e"
 * or "y" that such an ending changes, or null. Only words of five letters or more: a shorter one is too easily met by
 * chance. (A known word with "s" added is left as typed before this is asked.)
 */
function inflected(w: string, v: Vocabulary): string | null {
  const known = (x: string) => x.length >= 5 && (v.targets.has(x) || v.everyday.has(x) || v.names.has(x));
  for (const ending of ["ing", "ed", "es"]) {
    if (!w.endsWith(ending)) continue;
    const stem = w.slice(0, -ending.length);
    // "es" is the plural only after a hissing sound or "o" ("churches", "heroes"); "forgivenes" is no plural.
    if (ending === "es") return known(stem) && /(?:[sxzo]|ch|sh)$/.test(stem) ? stem : null;
    if (known(stem)) return stem.replace(/[ey]$/, "");
    if (known(`${stem}e`)) return stem;
  }
  return null;
}

/** What may follow the unchanged part of a word in another form of it: "commit" + "ted", "forgiv" + "ing", "stud" + "ied". */
const ENDING = /^(?:[a-z]?(?:ed|ing)|ie[ds]|e?[ds]?)$/;

const corrections = new Map<string, string | null>();

/**
 * The correction of an unknown word, or null when it is known or has no acceptable correction. `asName` is for a word
 * typed with a capital in the middle of a sentence.
 */
export function correctWord(word: string, asName = false): string | null {
  const w = word.toLowerCase();
  if (w.length < 5 || !/^[a-z]+$/.test(w)) return null;
  const key = asName ? `${w}!` : w;
  const cached = corrections.get(key);
  if (cached !== undefined) return cached;
  const found = correction(w, asName, load());
  // Kept for the questions that follow: the same misspellings come again. Bounded, so it cannot grow without end.
  if (corrections.size >= 5000) corrections.clear();
  corrections.set(key, found);
  return found;
}

function correction(w: string, asName: boolean, v: Vocabulary): string | null {
  if (w.length < 5 || !/^[a-z]+$/.test(w) || v.targets.has(w)) return null;
  const other = bsbSpelling(w, v.targets);
  if (other) return other;
  if (v.everyday.has(w) || v.names.has(w)) return null;
  // A known word with "s" added is a plural, or a possessive typed without its apostrophe ("herods", "noahs").
  const one = w.slice(0, -1);
  if (w.endsWith("s") && (v.targets.has(one) || v.everyday.has(one) || v.names.has(one))) return null;
  // Book names and their abbreviations ("Thess", "Philem") are never "corrected".
  if (findBook(w)) return null;
  // A typed original-language word stays as typed, unless it is only a proper name (then the BSB's spelling is wanted).
  if (isOriginalLanguageWord(w)) return null;
  const best = closest(w, v);
  if (!best) return null;
  // A known word with a regular ending is that word. Its correction can only be the same word spelled right
  // ("commited" → "committed", "forgiveing" → "forgiving"), never a different one ("pastored" is not "pastured",
  // "discipling" is not "discipline").
  const base = inflected(w, v);
  if (base && !(best.word.startsWith(base) && ENDING.test(best.word.slice(base.length)))) return null;
  if (asName && !best.alike) return null;
  // Two changed letters only into a word of the Bible, the topics or Bible study that still sounds the same.
  if (best.changes === 2 && !(best.alike && v.own.has(best.word))) return null;
  return best.word;
}

/** The text with unknown words replaced by their clear corrections (for retrieval and routing only). */
export function correctSpelling(text: string): string {
  // A person of today named in the question is left as typed ("T.D. Jakes" is not "James"; person-names.ts).
  const names = personNameSpans(text);
  const capitals = capitalsMarkNames(text);
  return text.replace(/[A-Za-z]{5,}/g, (m, offset: number) => {
    if (names.some(([a, b]) => offset >= a && offset < b)) return m;
    // A word next to a number is part of a reference ("1 Thess 4:13", "Habak 2:4"): left as typed.
    if (/\d\s*$/.test(text.slice(Math.max(0, offset - 3), offset)) || /^\.?\s*\d/.test(text.slice(offset + m.length, offset + m.length + 3))) return m;
    const capital = m[0] === m[0]!.toUpperCase();
    const c = correctWord(m, capital && capitals && /[a-z]/.test(m) && !startsSentence(text, offset));
    return c ? (capital ? c[0]!.toUpperCase() + c.slice(1) : c) : m;
  });
}
