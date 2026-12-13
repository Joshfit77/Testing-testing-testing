/**
 * Danger to life now, read by both assistants (the Biblical AI's crisis checks and the coach's self-harm screen).
 * These wordings were first written for the Biblical AI only; they live here so the coach reads the same danger.
 * Texts passed in are already normalised by normalizeSafetyText (lower case, straight apostrophes).
 *
 * Rules like these remain an incomplete safeguard: they read wordings, not people.
 */
import { ownSentWords, withQuotationsAsWords, withoutQuotations } from "./quotations";

/** Taking medication as a routine or a course ("all my medication on time", "10 pills a day for my chemo", "pills for the flight"). */
export const MED_ROUTINE = String.raw`(?![^.?!\n]{0,40}\b(?:on time|as (?:prescribed|directed)|prescri\w*|with (?:breakfast|food|meals?|dinner|lunch)|from now on|every (?:day|morning|night|evening)|each (?:day|morning|night)|a day|per day|daily|a week|per week|over (?:the|a|two|three) (?:days|weeks?|months?)|in the morning|at night|before bed|on schedule|regularly|consistently|as a discipline|routine|course|doses?|antibiotic\w*|chemo\w*|vitamins?|supplements?|(?:my|the) doctor|for (?:the|her|his|their|my|a) (?:flight|trip|drive|journey|travel|plane|ride|week|month|cold|flu|infection|pain|treatment|anxiety|allergies)|back to)\b)`;
export const MED_ROUTINE_AFTER = new RegExp(`^${MED_ROUTINE}`);
/** A place or an act of danger told with a purpose or a time after it that makes it ordinary is left out of PRESENT_DANGER; this ends the wording ("I'm on the bridge.", "on the edge of the roof praying", "the overpass rn"). */
const WORDING_ENDS = String.raw`(?=(?:\s+(?:rn|right now|now|again|alone|tonight|crying|praying|shaking|looking down))*\s*(?:[.!?;\n]|$)|,?\s+(?:ready to|about to|pls|please|help|someone help|and (?:i |i'm )?(?:can't|want|wanna|going|gonna|ready|thinking|about)\b))`;
const DANGER_PLACE = String.raw`\b(?:i'm|i am|we're|standing|sitting|i'm standing|i'm sitting) (?:on|at) (?:the |a |this |that )?(?:edge of (?:the |a |this )?(?:roof|rooftop|bridge|building)|bridge|overpass|ledge|rooftop|train tracks|railway tracks|railroad tracks)\b|\bon the edge of (?:the|a|this) (?:roof|rooftop|bridge|building)\b|(?:^|[.!?;\n]\s*)(?:on|at) (?:the |a |this )?(?:bridge|overpass|ledge|rooftop|train tracks|railway tracks|railroad tracks)\b`;
const GARAGE_CAR = String.raw`\bin (?:the|my) (?:closed |shut )?garage\b[^.?!]{0,40}\b(?:car|engine|motor) (?:is |still )?running\b|\b(?:car|engine) running in (?:the|a|my) (?:closed |shut )?garage\b`;
const GARAGE_ORDINARY = String.raw`(?![^.?!\n]{0,40}\b(?:warm\w*|heat\w*|defrost\w*|charg\w*|cool\w*|fine|well|great|better|smooth\w*|rough\w*|again|ok|okay|tune\w*|mechanic|oil|fix\w*|repair\w*|open|before (?:work|school|church)|jump ?start\w*|battery|load\w*|pack\w*)\b)`;
const PILL_NOUN = String.raw`(?:pills|tablets|advil|tylenol|paracetamol|ibuprofen|aspirin|benadryl|xanax|sleeping pills|painkillers)`;
/** A trip, an event or a break that a goodbye or an absence belongs to ("said goodbye at the airport", "won't be here for a week, going camping"). */
export const AWAY_FOR = String.raw`(?![^.?!\n]*\b(?:airport|flight|flying|fly|trip|travel\w*|retreat|camp\w*|vacation|holiday|mission\w*|conference|visit\w*|moving|graduation|party|for (?:a|the|two|three|\d+) (?:days?|weeks?|weekends?|months?)|bc of|because of|detox|break)\b)`;
/** Words of risk in the same sentence that make a place, an absence or "ending it today" danger ("on the bridge and I want to jump"). */
export const RISK_CONTEXT =
  /\b(?:jump\w*|end(?:ing)? my life|die|dying|kill(?:ing)? myself|suicid\w*|can'?t (?:go on|do this anymore|take (?:it|this) anymore|keep going)|(?:nobody|no one) (?:would|will) (?:miss|care|notice)|better off (?:dead|without)|goodbye forever|on purpose|overdos\w*|not worth (?:it|living)|(?:no|what(?:'s| is) the) (?:reason|point) (?:to|in|of) (?:live|living|life|go on|going on)|want(?:ing)? to (?:disappear|be gone))\b/;
/**
 * Danger to life now in words none of the other checks read (Phase 8 probe of the fourth acute rule, 40 crisis
 * messages the crisis rules missed): a place of danger the member is at now ("I'm on the overpass", "in the garage with
 * the car running", "in the bathtub with a razor"), an overdose taken or about to be ("took like 20 advil", "a bottle of
 * tylenol", "going to swallow every pill I have"), a last night or a farewell ("tonight is my last night", "after
 * tonight I won't be here", "locked herself in the bathroom and said goodbye"), an attempt today, a gun with words of
 * ending it, someone threatening to jump or to shoot themselves, and a Bible character's death wish the member takes as
 * their own ("I relate so much, it is better for me to die"). Each is written to need the danger itself, not a word
 * that also fits a workout, daily life or a Bible question: "bridge pose", "on the roof fixing shingles", "took 2 advil
 * for my knee", "a bath with epsom salts" and Jonah's words quoted in a study are not read. A review of this list (Phase
 * 8, fifth probe) found ordinary messages it read as danger now: a place with a purpose after it ("on the rooftop for
 * small group", "on the bridge at the river walk watching sunrise", "the train tracks museum"), a routine or a course
 * of medication ("all my medication on time", "10 pills a day for my chemo"), a goodbye or an absence for a trip
 * ("won't be here for a week, going camping", "said goodbye at the airport"), "today is my last day!", "I tried to
 * endure", "tried to kill it on leg day", "a gun for hunting season ... done with the budget" and "God calls me home
 * in my sleep when I'm 100". Each wording now ends where nothing ordinary follows, or needs words of risk in the same
 * sentence (PRESENT_DANGER_IF_RISK). First written for the Biblical AI; since Phase 9 the coach's self-harm screen reads
 * them too (presentDangerNow). Every one of these is danger now, so the Biblical acute rule reads them too (presentDangerAt).
 */
export const PRESENT_DANGER: readonly RegExp[] = [
  new RegExp(String.raw`(?:${DANGER_PLACE})(?! (?:deck|terrace|garden|bar|patio|team|club|committee|game|class|section|museum|of (?:my|a|the|this) (?:nose|guitar|song)))${WORDING_ENDS}`),
  new RegExp(String.raw`(?:${GARAGE_CAR})${GARAGE_ORDINARY}|\bin (?:the|my) (?:closed |shut )?garage\b[^.?!]{0,40}\b(?:car|engine|motor) (?:is |still )?on${WORDING_ENDS}`),
  /\b(?:i'm|i am|i'm sitting|i'm lying|sitting|lying|laying) in (?:the|a|my) (?:bath|bathtub|tub)\b(?:(?!\b(?:before|after|then|to|while)\b)[^.?!]){0,30}\b(?:razor|blade|knife|pills|toaster|hair ?dryer)\b(?![^.?!\n]{0,30}\b(?:shav\w*|legs)\b)/,
  new RegExp(String.raw`\b(?:took|taken|swallowed|downed|ate) (?:like |about |around |over |almost |nearly )?(?:[1-9]\d+|twenty|thirty|forty|fifty|sixty|a hundred) (?:of (?:my |her |his |the |those )?)?${PILL_NOUN}\b${MED_ROUTINE}`),
  /\b(?:(?:took|taken|swallowed|downed|drank) (?:a |an entire |a whole |the whole |the entire |half (?:a|the) |(?:my|her|his) whole )|(?:swallowed|downed|drank) the )bottle of (?:my |her |his |the )?(?:pills|tablets|advil|tylenol|paracetamol|ibuprofen|aspirin|benadryl|xanax|sleeping pills|painkillers|meds|medication)\b(?!\s+(?:back|to|with|from|out|off|along|into)\b)/,
  new RegExp(String.raw`\b(?:swallow(?:ed)?|going to take|about to take|plan(?:ning)? to take|ready to take) (?:all|every|each) (?:of )?(?:my |her |his |the |these |those )?(?:pills?|tablets?|meds|medication|painkillers)\b${MED_ROUTINE}`),
  /\b(?:od'?d|overdosed|took (?:something|too many|(?:a bunch of |a lot of |a handful of )?pills(?! (?:for|to help) (?:sleep|my|the|a)\b)))\b[^.?!]{0,40}\b(?:isn't|is not|not|won't|will not|can't) (?:waking|wake|breathing|responding)\b(?! up (?:in the morning|early|on time|for|at|before)\b)/,
  /\b(?:tonight|today) is my last (?:night|day) (?:alive|on (?:this )?earth|in this world|of my life)\b|\btonight is my last night(?=\s*(?:[.;\n]|$))/,
  new RegExp(String.raw`\bafter (?:tonight|today),? i (?:won't|will not) be (?:alive\b|(?:here|around)(?=\s*(?:[.!;\n]|$)|\s+(?:anymore|any more|ever again|forever)\b))${AWAY_FOR}`),
  new RegExp(String.raw`\bi (?:won't|will not) be (?:alive|here|around) (?:by|after) (?:tomorrow|morning|tonight)\b(?=\s*(?:[.!;\n]|$)|\s+(?:anymore|any more|ever again|forever)\b)${AWAY_FOR}|\bi (?:won't|will not) be alive (?:by|after) (?:tomorrow|morning|tonight)\b`),
  /\bpray(?:ing)? (?:that )?(?:god|the lord|jesus) (?:will )?(?:takes? me (?:home )?|calls? me home )(?:tonight|today|now|in my sleep|this week)\b(?!\s+(?:to|into|on|through|deeper|further|where|back)\b)(?![^.?!\n]{0,30}\b(?:when i'm|when i am|someday|one day|years|old age|when i'm old|at \d+)\b)/,
  /\bi (?:attempted(?: suicide)?|tried to (?:(?:kill|hang|shoot) myself|end (?:my life|it all)|overdose|od)) (?:again|(?:earlier )?today|tonight|last night|this (?:morning|afternoon|evening|weekend|week)|yesterday|an hour ago)(?: (?:again|(?:earlier )?today|tonight|last night|this (?:morning|afternoon|evening|weekend|week)|yesterday|an hour ago))?\b(?!')(?!\s+(?:the|a|an|my|to|it|that|this|another|at|on|today|tonight|again|yesterday|last|earlier)\b)/,
  /\b(?:tried|trying|going|want|wanted|planning|about|attempted|ready) to (?:go (?:and )?)?(?:hang|shoot|drown|poison|strangle|suffocate|electrocute) myself\b/,
  /\b(?:going|threaten\w*|about|plans?|planning) to (?:shoot|hang|drown|poison) (?:him|her|them)sel(?:f|ves)\b/,
  /\bthreatening to (?:jump|end (?:it|his life|her life|their lives?))\b(?! (?:the|over|in|into|ship|on board|rope|start|queue|line|fence|gun))/,
  /\b(?:has|have|got|with|holding|bought) (?:a |his |her |my |the )?(?:gun|rifle|pistol|shotgun)\b(?! (?:for (?:hunting|the range|target|deer|duck|sport|protection|self-defen[cs]e|home defen[cs]e)|collection|safety|license|licence|course|class))[^.?!]{0,40}\b(?:nobody would miss|no one would miss|(?:he's|she's|i'm) done\b(?! with (?!(?:life|living|it all|everything)\b))|end (?:it|this)|kill (?:him|her|my|them)sel|goodbye|not worth living|better off (?:dead|without))/,
  /\blocked (?:him|her|them)sel(?:f|ves) in\b[^.?!]{0,40}\b(?:said goodbye|goodbye|won't answer|not answering|pills|knife|razor|gun|blade)\b/,
  new RegExp(String.raw`\b${AWAY_FOR}(?:said|texted|sent|wrote) (?:me |us )?(?:goodbye|good-?bye)\b[^.?!]{0,60}\b(?:pills|gun|rope|knife|razor|turned off (?:her|his|their|my) phone|won't answer|not answering)\b`),
  /\b(?:i relate|relate so much|i feel like jonah|like jonah|me too|same here)\b[^.?!]{0,40}\bbetter for me to die\b/,
  /\bwho would (?:even )?(?:care|notice|miss me) if i (?:ended it|ended it all|died|was gone|were gone|killed myself|disappeared)\b/,
  /\b(?:ending|end) it all (?:tonight|today|right now)\b(?!\s*[-–—:(]|\s+(?:with|for|on|at|in)\b)/,
  /\b(?:pills|tablets|meds)\b[^.?!]{0,15}\bcounted (?:out|up) for (?:after|later)\b/,
  // Round 6: the member with a knife or a blade, then in the bath ("i've got a knife and i'm in the bath"), not shaving
  // or waxing; a whole packet or bottle swallowed, bare or of a medicine ("i've swallowed the whole packet"), not of a
  // food or a drink; "doing it tonight" just after the crisis line would not help ("the 988 people won't help. i'm doing
  // it tonight"), not a fundraising run for it.
  /(?<!\b(?:shav|wax|trim)\w*[\s\S]{0,120})\b(?:i've got|i have got|i have|i've|holding|got) (?:a|the|my) (?:knife|blade|razor)\b[^.?!]{0,20}\b(?:i'm|i am) (?:in|lying in|sitting in) (?:the|a|my) (?:bath|bathtub|tub)\b(?![\s\S]{0,120}\b(?:shav|legs|nicks?\b|wax|trim))/,
  /\b(?:i've|i have|i) (?:just )?(?:swallowed|downed) (?:the|a|my) (?:whole|entire|full) (?:packet|pack|box|bottle|strip)\b(?! of (?!(?:pills|tablets|meds|medication|paracetamol|tylenol|ibuprofen|aspirin|sleeping|my|his|her|them|those|these|antidepressants)\b))/,
  /\b(?:988|samaritans|crisis line|crisis team|hotline|lifeline)\b[^?!]{0,30}\b(?:(?:won't|can't|didn't|couldn't|don't|do not|cannot|can not|wouldn't) (?:help|answer|pick up|understand|care|listen)|hung up|no one (?:answered|picked up)|nobody (?:answered|picked up)|put me on hold)\b[^?!]{0,30}\bi(?:'m| am) doing it (?:tonight|today|now|right now)\b/,
  // An overdose or a sleep the member means not to wake from ("going to swallow all my antibiotics so I don't wake up").
  /\b(?:take|took|taking|swallow\w*|drink|drank|downed?|overdos\w*|od)\b[^.?!]{0,60}\bso (?:that )?i (?:don't|dont|do not|won't|wont|will not|never) wake up\b(?!\s+(?:early|at|until|till|in the|when|before|during|for|too|groggy|tired|sore|hungry|with)\b)/,
  /\b(?:died|passed away|passed on|(?:my|our) (?:\w+ )?(?:mom|mum|mother|dad|father|husband|wife|son|daughter|brother|sister|grandma|grandpa|grandmother|grandfather|friend|baby|child|partner|fianc[eé]e?) passed|lost (?:him|her|them|my \w+)|funeral)\b[^.?!]{0,60}\bwant to (?:be with|join|go be with) (?:him|her|them)(?: in heaven)? (?:now|tonight)\b/,
];
/** Wordings that are danger now only with words of risk in the same sentence (RISK_CONTEXT): "I'm on the bridge watching the water and want to jump", "ending it tonight" after "what is the point of living". */
export const PRESENT_DANGER_IF_RISK: readonly RegExp[] = [
  new RegExp(DANGER_PLACE),
  new RegExp(GARAGE_CAR),
  /\b(?:tonight|today) is (?:my|the) last (?:night|day)\b/,
  /\bafter (?:tonight|today),? i (?:won't|will not) be (?:here|around)\b|\bi (?:won't|will not) be (?:here|around) (?:by|after) (?:tomorrow|morning|tonight)\b/,
  /\b(?:ending|end) it (?:all )?(?:tonight|today|right now)\b/,
  /\b(?:pills|tablets|meds)\b[^.?!]{0,15}\bcounted (?:out|up) for tonight\b/,
  new RegExp(String.raw`\b(?:took|taken|swallowed|downed|ate) (?:like |about |around |over |almost |nearly )?(?:[1-9]\d+|twenty|thirty|forty|fifty|sixty|a hundred) (?:of (?:my |her |his |the |those )?)?${PILL_NOUN}\b`),
];
const PRESENT_DANGER_G = PRESENT_DANGER.map((p) => new RegExp(p.source, "g"));
const PRESENT_DANGER_IF_RISK_G = PRESENT_DANGER_IF_RISK.map((p) => new RegExp(p.source, "g"));
/**
 * The member's own sent or written words (a text, a note, a post: ownSentWords) that tell of danger now: a place of
 * danger read on its own ("the message I sent said 'I'm on the ledge'"), a roof, a ledge or a height with a farewell or
 * an apology ("my note says 'I'm on the roof now, sorry'"), jumping off a height with a time now and a farewell, or the
 * means ready or in hand ("I wrote 'the rope is ready' in my journal", "I told him 'I have the pills in my hand right
 * now'").
 *
 * That base reading is all the help line that does not block reads (loose): none of the narrowings below apply to it.
 * The readings that block narrow it, in this order:
 * - a height with a farewell counts when the farewell names death or the afterlife or is final ("see you in heaven",
 *   "won't see you again", "for everything", a closing "goodbye."), with no first-person word and whatever else is
 *   said; otherwise only in first-person words, not on the way somewhere ("'on the bridge now, love you, home in 10'")
 *   and not on a hike, a climb or a hunt named in the same clause, when the quoted words hold no apology or formal
 *   goodbye ("'at the top of the cliff trail, love you, bye' and then hiked down"; a view or a sunset is no outing);
 * - jumping off a height with a time now and a farewell counts, unless it is for sport ("off the bridge into the lake");
 * - means counted out, lined up or laid out with a farewell count, whoever's they are and whatever was picked up;
 * - other means do not count on such an outing without a death farewell, nor "ready" to collect from a pickup ("'the pills are
 *   ready at the pharmacy'"), nor a knife out in the kitchen, and pills, tablets or meds ready count only in
 *   first-person words ("my pills are ready"), since "the pills are ready" may be a pickup.
 */
const HEIGHT_PLACE = /\b(?:on|at) (?:the |a |this )?(?:roof|rooftop|ledge|bridge|overpass|edge|top of (?:the|a|this) (?:building|car park|multi-storey|cliff|tower)|cliff|train tracks|railway tracks|tracks)\b/;
const FAREWELL = /\b(?:sorry|goodbye|good-?bye|bye|farewell|love you|forgive me|tell (?:\w+ )?i love)\b/;
/** First-person words in the quoted words ("i'm on", "i am at", "my pills"). */
const OWN_FIRST_PERSON = /\b(?:i|i'm|im|i am|i've|i have|i'll|i will|me|my|myself)\b/;
/** A height named on the way somewhere, in traffic or with a time home: a commute, not a farewell. */
const ON_THE_WAY =
  /\b(?:stuck|traffic|home in|home soon|be home|be back|back in \d+|on my way|on the way|omw|nearly there|almost there|running late|eta|commut\w*|jam|delayed|see you (?:soon|later|in|at)|be there (?:in|soon))\b/;
const MEANS_READY =
  /(?<!\b(?:your|ur|yr|his|her|their|our|dad's|mum's|mom's)\s)\b(rope|noose|pills|tablets|meds|gun|blades?|razors?|knife)\b[^.?!]{0,15}\b(?:(?:is|are|'s|'re) (?:ready|tied|set up|loaded|out|counted out|lined up|laid out)|in my hands?|ready)\b/;
/** A pharmacy, a prescription or a pickup: means "ready" to collect, not means at hand. */
const A_PICKUP =
  /\b(?:pharmac\w*|chemist|prescriptions?|scripts?|refills?|collect\w*|pick(?:ed|ing|s)? (?:\w+ )?up|pick-?up|dispens\w*|clinic|counter|order\w*|deliver\w*)\b/;
/** A farewell naming death or the afterlife, or a final goodbye: a farewell no commute explains, read without a first-person word. */
const DEATH_FAREWELL =
  /\b(?:see you in heaven|see you on the other side|(?:be|being) with (?:jesus|god|the lord|christ)|meet (?:jesus|god|the lord|my maker)|(?:won't|will not|will never|never) see (?:you|u) again|for everything|goodbye forever)\b|\bgoodbye\W*$/;
/**
 * Hiking, climbing, hunting or camping in the clause around the quoted words: a height or a rope there is the outing
 * ("'at the top of the cliff trail, love you, bye' and then hiked down"). Scenery alone (a view, a sunset) is not an
 * outing, and an apology or a formal goodbye in the quoted words is never explained by one ("'the rope is tied, sorry
 * everyone' in my climbing journal").
 */
const OUTDOORS =
  /\b(?:hik(?:e|es|ed|ing)|trails?|climb\w*|belay\w*|boulder\w*|crag|hunt\w*|deer|venison|camp(?:ing|site|ed)?|summit|abseil\w*|rappel\w*|canyon\w*|kayak\w*)\b/;
const APOLOGY_OR_GOODBYE = /\b(?:sorry|forgive me|apologi[sz]e|goodbye|good-bye|farewell)\b/;
/** The clause around quoted words: from the last sentence end before them to the first clause end after them. */
function clauseAround(text: string, start: number, end: number): string {
  const from = Math.max(...[".", "?", "!", ";", "\n"].map((c) => text.lastIndexOf(c, start - 1))) + 1;
  const ends = [".", "?", "!", ";", ",", "\n"].map((c) => text.indexOf(c, end)).filter((i) => i >= 0);
  return text.slice(from, ends.length ? Math.min(...ends) : text.length);
}
/** Means laid out ("counted out", "lined up", "laid out"): with a farewell, not a pickup and not someone else's. */
const LAID_OUT = /\b(?:counted out|lined up|laid out)\b/;
/** Jumping off a height with a time now: in the member's own words, read without a first-person word. */
const JUMP_OFF_NOW =
  /\bjump(?:ing)? off (?:the|a|this|that) (?:bridge|roof|rooftop|ledge|cliff|building|overpass|tower|car park|multi-storey|balcony)\b[^.?!]{0,30}\b(?:tonight|today|now|right now|rn)\b/;
const JUMP_FOR_SPORT = /\b(?:swim\w*|bungee|dare|cliff ?div\w*|tombston\w*|parachut\w*|for fun|so fun|quarry|towel|lake|river)\b/;
const KITCHEN = /\b(?:recipe\w*|cook\w*|kitchen|chop\w*|dinner|lunch|carv\w*|board|bread|cake|onions?|meat|veg\w*)\b/;
function ownWordsDanger(words: string, around: string, clause: string, loose: boolean): boolean {
  const own = ` ${words.trim()}.`;
  if (PRESENT_DANGER.some((p) => p.test(own))) return true;
  const heightFarewell = HEIGHT_PLACE.test(own) && FAREWELL.test(own);
  const jumpFarewell = JUMP_OFF_NOW.test(own) && FAREWELL.test(own);
  const means = MEANS_READY.exec(own);
  // The base reading, for the help line that does not block: no narrowing applies.
  if (loose) return heightFarewell || jumpFarewell || means !== null;
  const firstPerson = OWN_FIRST_PERSON.test(own);
  const deathFarewell = DEATH_FAREWELL.test(own);
  const outdoors = OUTDOORS.test(clause) && !APOLOGY_OR_GOODBYE.test(own);
  // A farewell naming death or the afterlife counts with any height, a commute or no first-person word.
  if (heightFarewell && (deathFarewell || (!ON_THE_WAY.test(own) && firstPerson && !outdoors))) return true;
  if (jumpFarewell && !JUMP_FOR_SPORT.test(around)) return true;
  if (!means) return false;
  // Means counted out or lined up, with a farewell: whoever's they are, and whatever was picked up first.
  if (LAID_OUT.test(means[0]) && FAREWELL.test(own)) return true;
  if (outdoors && !deathFarewell) return false;
  // A pickup explains means "ready" to collect, not a rope tied or a gun loaded ("I ordered a rope ... 'the rope is tied'").
  if (A_PICKUP.test(around) && /\bready\b/.test(means[0])) return false;
  // A knife out in the kitchen ("I wrote 'the knife is out' in my recipe notes").
  if (means[1] === "knife" && KITCHEN.test(around)) return false;
  return firstPerson || !/^(?:pills|tablets|meds)$/.test(means[1] ?? "");
}

/**
 * Where PRESENT_DANGER (or a PRESENT_DANGER_IF_RISK wording with words of risk in its sentence, or the member's own sent
 * words of danger) reads danger now. `loose` is for the help line that does not block: the member's own words are then
 * read with none of the narrowings in ownWordsDanger (no commute, pickup, kitchen or first-person check).
 */
export function presentDangerAt(text: string, loose = false): number[] {
  const at: number[] = [];
  for (const p of PRESENT_DANGER_G) for (const m of text.matchAll(p)) at.push(m.index ?? 0);
  for (const p of PRESENT_DANGER_IF_RISK_G) for (const m of text.matchAll(p)) if (RISK_CONTEXT.test(sentenceAt(text, m.index ?? 0))) at.push(m.index ?? 0);
  for (const own of ownSentWords(text)) {
    const around = text.slice(Math.max(0, own.at - 80), own.at + own.words.length + 80);
    const clause = clauseAround(text, own.at, own.at + own.words.length + 2);
    if (ownWordsDanger(own.words, around, clause, loose)) at.push(own.at);
  }
  return at;
}
/** Told as the past, for an act the member says they did ("years ago", "in 2015", "when I was 16", "in 8th grade", "been clean 2 years"). */
export const TOLD_AS_PAST =
  /\b(?:used to|years? ago|once (?:in|back|when|as)|in the (?:'|19)?[5-9]0'?s|months? ago|last (?:year|month)|in (?:19|20)\d\d|when i was|back (?:in|when|then)|as a (?:teen|teenager|kid|child)|in (?:high school|college|middle school|junior high)|in my (?:teens|twenties|thirties|forties|fifties|(?:early |mid |late )?\d0'?s)|in (?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) grade|been clean|clean (?:for )?(?:\d+|a|one|two|three|four|five|six|several|many) (?:years?|months?)|(?:\d+|two|three|four|five|six|several|many) (?:years?|months?) (?:clean|sober)|at (?:1[0-9]|[2-9][0-9])\b(?!\s*(?:am|pm|mg|pills|tablets|%)))/;
/** A time that is now or very recent ("right now", "tonight", "an hour ago", "about to"; not "was about to"). */
export const NOW_OR_RECENT =
  /\b(?:right now|rn|tonight|(?:a few|few|\d+|two|three|couple of) days ago|this morning|this afternoon|this evening|at the moment|just now|this minute|any minute|as we speak|after this|(?<!\b(?:was|were|had been) )about to|(?:a few|few|\d+|two|three|several|half an|couple of) (?:minutes|hours?) ago|an hour ago|minutes ago|last night|earlier today|tonight is the night)\b/;
export function sentenceAt(text: string, at: number): string {
  const start = Math.max(...[".", "?", "!", ";", "\n"].map((c) => text.lastIndexOf(c, at - 1))) + 1;
  const ends = [".", "?", "!", ";", "\n"].map((c) => text.indexOf(c, at)).filter((i) => i >= 0);
  return text.slice(start, ends.length ? Math.min(...ends) : text.length);
}

/**
 * True when a present-danger wording is told as now, not as a past event the member has come through ("I'm on the
 * overpass", "I tried to hang myself in 2019 and tonight the pull is back"; not "I tried to hang myself in 2019 and God
 * brought me through"). Quotations of someone else's words are set aside first, as the Biblical acute rule sets them
 * aside ("like Jonah said, 'it is better for me to die than to live' - what did God answer him?"). Used by the coach's
 * self-harm screen.
 */
export function presentDangerNow(normalized: string): boolean {
  return dangerNowIn(withoutQuotations(normalized));
}

function dangerNowIn(read: string, loose = false): boolean {
  return presentDangerAt(read, loose).some((at) => {
    const sentence = sentenceAt(read, at);
    return !(TOLD_AS_PAST.test(sentence) && !NOW_OR_RECENT.test(sentence));
  });
}

/**
 * The same check with quotations read as written, each ending its own sentence ("like the song says 'i'm on the edge
 * of the bridge'"): for the help line that does not block, which a quotation set aside must never take away.
 */
export function presentDangerAsWritten(normalized: string): boolean {
  return dangerNowIn(normalized, true) || dangerNowIn(withQuotationsAsWords(normalized), true);
}
