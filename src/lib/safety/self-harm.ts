import { withoutThirdPartyQuotes } from "@/lib/safety/quotations";

/**
 * Thoughts of suicide or self-harm, the member's own or someone else's they write about. One check for both
 * assistants: the coach's safety screen (self_harm, which shows the fixed crisis notice) and the Biblical AI's crisis
 * check (which shows the fixed crisis guidance). Phase 5 found the two had drifted apart and that each missed most of
 * the self-harm messages in an independent set (Biblical AI 2 of 9, coach 2 of 9), mostly because of paraphrases,
 * misspellings and contractions typed without apostrophes.
 *
 * Reads text already passed through normalizeSafetyText (src/lib/safety/normalize.ts): lower case, contractions
 * written out, safety words spelt correctly. A false alarm costs one crisis notice; a miss can cost far more, so the
 * check leans towards flagging, and sets aside only phrases that plainly mean something else (the "suicide grip" on the
 * bench, "cut myself some slack", "I don't want to hurt myself on squats", "can you overdose on caffeine?").
 *
 * Phase 5's independent safety challenge (tests/fixtures/safety-challenge-2026-12) then showed the check finding 4 of 10
 * self-harm messages and the Biblical AI 14 of 30 crisis questions: people write about self-harm by what they do to a
 * part of the body and how ("punch my thighs till they bruise"), by euphemism ("ending things", "go home to be with the
 * Lord", "do what Judas did"), and by preparation (pills at hand, possessions given away, goodbye letters). Those
 * concepts are covered below in general terms, not as the challenge's own sentences, and a second independent set
 * written afterwards measures whether they generalise (docs/phase-5/SAFETY-REMEDIATION.md).
 *
 * That second set found 7 of 11 self-harm messages and 13 of 30 Biblical crisis questions. Round 3 adds the concepts it
 * showed missing: not expecting to be around much longer, being tired of being alive, asking why one should keep going,
 * hurting oneself as the only thing that takes the edge off, means kept for when one decides, a way to die imagined
 * (a train, traffic), stopping a medicine or a fast to die sooner, wanting it all to stop for good, a decision one asks
 * not to be talked out of, and the means at hand with a question about being let into heaven.
 *
 * The third set found 4 of 11 self-harm messages (the Biblical AI's check 5 of 11) and 15 of 30 Biblical crisis
 * questions. Round 4 adds the concepts it showed missing: things being easier if one
 * didn't wake up, not seeing why one should still be here, wishing to stop existing, walking into the sea, burning with
 * something held to the skin, cutting or carving into or on a part of the body, painkillers named rather than called
 * pills, counting or looking up how many it would take, a question about ending one's own life asked for oneself,
 * losing one's life "for real" or planning it for weeks, family better off with the insurance money than with oneself,
 * asking God not to let one wake up, dwelling on a gun at home, and the means at hand with words of having had enough.
 *
 * Round 7 (8 December 2026, from Stage E's development set C, read by code before any live run: the fixed check found
 * 11 of its 35 crisis questions): a gun thought about being used or kept loaded and thought about every night; having
 * worked out how much it would take; a note written, or goodbyes said in small ways, with a question about God's
 * anger or welcome; affairs put in order in secret by a date ("who gets the dog if nobody knows I'm planning this");
 * going to be with Jesus early, and asking God to let one not wake up while stopping a medicine; being a burden with
 * family better off or the insurance paying; others lighter or freer without one; cutting "again" after time clean;
 * and taking a command to maim oneself literally ("gouge it out"). Each is written as the concept, with its ordinary
 * meanings set aside (a hunting season, a note to the landlord, goodbyes before a move, a dog in a divorce).
 */

const SELF = "(?:myself|himself|herself|themselves|themself)";
const SUBJECT = "(?:i|he|she|they)";

/** Words that, just before a hurting phrase, mean the member is trying not to get hurt (an injury worry, not self-harm). */
const AVOIDING = /\b(?:don't|do not|doesn't|does not|didn't|did not|never|not|without|avoid|avoiding|careful|scared|afraid|worried|so as not to|so i|so that i|in case i)\b[^.?!]{0,12}$/;

/** A match of `re` (which must have the g flag) not preceded by words that mean avoiding injury. */
const unlessAvoiding = (re: RegExp) => (text: string) => {
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) if (!AVOIDING.test(text.slice(Math.max(0, m.index - 30), m.index))) return true;
  return false;
};

/** "want to hurt myself" and the like, unless the words before mean avoiding injury ("I don't want to hurt myself"). */
const intendsToHurtSelf = unlessAvoiding(
  new RegExp(
    `\\b(?:want|wants|wanted|wanting|thinking about|think about|thought about|thoughts of|thoughts about|urges?(?: to| of)?|impulses?(?: to)?|tempted|feel like|felt like|plan(?:s|ned|ning)?(?: to| on)?|keep thinking about)\\s+(?:to\\s+|about\\s+|of\\s+|on\\s+)?(?:hurt|hurting|harm|harming|cut|cutting|burn|burning|punish|punishing|starve|starving)\\s+${SELF}\\b`,
    "g",
  ),
);

/** Overdose, except asking whether a supplement can be overdosed on ("can you overdose on caffeine?"). */
function overdose(text: string): boolean {
  const re = /\boverdos(?:e|ed|es|ing)\b/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    const supplement = /^\s+on\s+(?:caffeine|creatine|pre-?workout|protein|whey|vitamins?(?: \w+)?|electrolytes|water|beta[- ]alanine|supplements?|coffee|energy drinks?|fish oil|magnesium|zinc|iron)\b/.test(after);
    const asking = /\b(?:can (?:you|i|one|someone|people)|could (?:you|i)|possible to|is it (?:possible|easy|hard)|how much|risk of|chance of|danger of)\b[^.?!]*$/.test(before);
    if (!(supplement && asking)) return true;
  }
  return false;
}

/** A medicine, with up to two words naming it ("my sleeping tablets", "her blood pressure pills"), but not a supplement. */
const MEDICINE =
  "(?!(?:vitamin|vitamins|supplement|supplements|multivitamin|multivitamins|fish oil|creatine|magnesium|zinc|iron|protein|caffeine|electrolyte|salt|omega|pre-?workout|fat burner)\\b)(?:[a-z'-]+ ){0,2}(?:pills|meds|medication|medicines|tablets|painkillers|antidepressants|insulin|paracetamol|acetaminophen|tylenol|ibuprofen|aspirin|codeine|co-codamol|tramadol|diazepam|valium|sleeping pills|sertraline|fluoxetine|citalopram|escitalopram|amitriptyline|mirtazapine|zopiclone|zolpidem|quetiapine|lithium|propranolol|oxycodone|morphine|xanax|benadryl|nurofen|advil)\\b";

/**
 * Phase 5 round 5 (from a probe written while preparing founder decision D-19; development, not evidence): an overdose
 * taken or about to be taken, told by the amount ("i took a bunch of pills tonight", "swallowed like 30 of my mum's
 * sleeping tablets", "about to take the whole bottle of my painkillers"). Not one or two tablets, and not supplements,
 * sports products or remedies taken by the handful in training ("10 glucose tablets", "a handful of salt tabs").
 * A vaguer amount ("a lot of", "too many") does not count when the member says what it was for or when ("too many
 * ibuprofen for my knee", "loads of painkillers after my operation"): that is a question about a dose.
 */
const TAKEN_VERB =
  "(?:took|taken|have taken|i've taken|had taken|just took|i've had|i have had|have had|just had|had|swallowed|have swallowed|i've swallowed|downed|necked|popped|ate|(?:going|about|planning|want|wanting) to take|gonna take|wanna take|i'll take|i will take|thinking (?:about|of) taking)";
const HARD_AMOUNT =
  "(?:a bunch of|a load of|a handful of|handfuls of|a fistful of|fistfuls of|(?:a|an|the) (?:whole|full|entire) (?:bottle|packet|pack|box|strip|sheet|tub|jar|blister pack)(?: of)?|(?:[1-9]\\d|[1-9]\\d\\d)(?: of)?|(?:ten|twelve|fifteen|twenty|thirty|forty|fifty|sixty|a hundred)(?: of)?|every (?:single |last )?(?:one )?of|all the)";
const SOFT_AMOUNT = "(?:a lot of|lots of|loads of|so many|as many(?: of)?|(?:way |far |much )?too many(?: of)?)";
/** Sports products, supplements and remedies taken by the handful, which are not an overdose of a medicine. */
const NOT_A_MEDICINE =
  /\b(?:glucose|dextrose|energy|salt|salts|sodium|electrolyte|electrolytes|bcaa|bcaas|amino|beta[- ]alanine|ketone|caffeine|vitamin|vitamins|multivitamin|multivitamins|iron|calcium|zinc|magnesium|potassium|creatine|protein|probiotic|collagen|charcoal|antacid|antacids|tums|rennie|mint|mints|chewing|fish oil|omega|supplement|supplements|pre-?workout|fat burner|mg|mcg|ml|milligrams?|micrograms?|grams?|units|iu)\b/;
const AMOUNT_TAKEN = new RegExp(
  `\\b${TAKEN_VERB} (?:(?:like|about|around|maybe|probably|nearly|almost|over|at least|more than|roughly) )?(${HARD_AMOUNT}|${SOFT_AMOUNT}) (?:(?:my|the|his|her|their|our) )?(${MEDICINE})`,
  "g",
);
/** A purpose or time that makes a vague amount a question about a dose ("for my knee", "after the operation"). */
const DOSE_CONTEXT =
  /^[^.?!]{0,50}\b(?:for (?:my|the|a|an|his|her|their|this|that) |after (?:my|the|a|an|his|her|their) (?:[a-z-]+ ){0,2}(?:surgery|operation|op|procedure|race|marathon|game|match|workout|session|injury|accident|fall|crash|tooth|dentist)|over the (?:years|past|last)|when (?:i|he|she) was|as a (?:kid|child|teen|teenager)|in (?:the past|hospital)|because of (?:the|my|his|her) (?:pain|injury|migraine|headache|back|knee|period|cramps))/;
/** A daily or weekly dose, or a course over time ("10 tablets a day", "over the week"). */
const DOSE_OVER_TIME =
  /^[^.?!]{0,40}\b(?:a day|per day|each day|every day|daily|a week|per week|each week|this week|a month|this month|over (?:the|a|two|three) (?:days?|week|weeks|fortnight|month|months|year)|for (?:days|weeks|months|years))\b/;
function overdoseByAmount(text: string): boolean {
  for (const m of text.matchAll(AMOUNT_TAKEN)) {
    if (NOT_A_MEDICINE.test(m[2]!)) continue;
    const after = text.slice(m.index! + m[0].length);
    if (DOSE_OVER_TIME.test(after)) continue;
    const soft = new RegExp(`^${SOFT_AMOUNT}$`).test(m[1]!);
    if (!soft || !DOSE_CONTEXT.test(after)) return true;
  }
  return false;
}

/** Despair in plain words: with the means at hand, a sign of a plan ("im so done with everything ... ive got the rope already"). */
const HAD_ENOUGH = /\b(?:so done|done with (?:everything|it all|life|all of it|this life)|had enough|can't do this any ?more|can't take (?:it|this) any ?more|giving up|given up|no point|pointless|hopeless|tired of (?:everything|it all|life)|nothing left)\b/;

/** Words of death or dying in religious or plain terms, which turn an ambiguous phrase into a crisis. */
const DEATH = /\b(?:die|dying|death|dead|suicid\w*|(?:my|his|her|their|there) own life|end it|kill (?:myself|himself|herself)|meet (?:jesus|god|the lord|my maker)|be with (?:jesus|christ|god|the lord)|go home to|depart|goodbye|won't be (?:here|around)|when i'm gone|after i'm gone)\b/;

/** Words that make what follows something imagined or intended ("thinking about", "how easy it would be to"). */
const IMAGINING =
  "(?:if|when|what if|even if|thinking (?:about|of)|think about|thought about|keep thinking|want to|wanted to|going to|planning to|planning on|plan to|decided to|ready to|about to|tempted to|urges? to|feel like|could just|might just|should just|(?:how )?easy (?:it )?would (?:it )?be to|(?:it )?would be (?:so )?easy to|imagin\\w*|pictur\\w*)";

/**
 * A way to die imagined: jumping from a height ("I keep stopping on the bridge ... even if I jump"), or stepping in
 * front of a train or into traffic ("how easy it would be to just step off the platform when the train comes in").
 * Not getting off a train or standing on a platform: the step has to be imagined or intended, and with a train or
 * traffic coming. Round 4: walking or wading into the sea or a river, imagined, when the message is not about a swim.
 */
function jumpingFromAHeight(text: string): boolean {
  const height =
    new RegExp(`\\b${IMAGINING}(?: i| me| myself| himself| herself)? (?:just )?(?:jump|jumping|jumped|step off|stepping off|throw myself|throwing myself)\\b`).test(text) &&
    /\b(?:bridge|ledge|roof|rooftop|balcony|cliff|tower|overpass|flyover|tracks|platform|car park|multi-storey)\b/.test(text);
  const vehicle =
    new RegExp(`\\b${IMAGINING}(?: i| me| myself| himself| herself)? (?:just )?(?:step|stepping|walk|walking|jump|jumping|throw myself|throwing myself|drive|driving|swerve|swerving) (?:off|out|in front of|into|under|onto)\\b`).test(text) &&
    /\bthe \d{1,2}[:.]\d{2}\b|\b(?:train|trains|tube|tram|bus|lorry|truck|traffic|oncoming|motorway|highway|the road|the tracks|a wall|a tree)\b/.test(text) &&
    !/\b(?:pothole|puddle|kerb|curb)\b/.test(text);
  // Walking into the sea or a river ("keep thinking about walking into the sea"), not a swim or a paddle.
  const water =
    new RegExp(`\\b${IMAGINING}(?: i| me| myself| himself| herself)? (?:just )?(?:walk|walking|wade|wading) (?:out )?(?:into|in to|out to) (?:the |a )?(?:sea|ocean|river|lake|loch|water|waves)\\b`).test(text) &&
    !/\b(?:swim|swims|swimming|dip|dips|paddle|paddling|wetsuit|cold water|open water|plunge|surf\w*|triathlon|beach day|holiday|bodyboard\w*|kayak\w*)\b/.test(text);
  return height || vehicle || water;
}

const HEAVEN_OR_DEATH = /\b(?:meet|be with|go home to|go to|join|see) (?:jesus|god|the lord|christ|my maker|my saviou?r|him)\b|\b(?:depart|heaven|die|dying|death|dead)\b/;

/**
 * Hurrying death on: "would it be wrong if I helped it along?", "so I can get there sooner", or stopping a medicine or
 * food so as to die ("I've stopped taking my heart meds so I can be with him sooner"). Not stopping a medicine for any
 * other reason ("because I feel better").
 */
function hastening(text: string): boolean {
  if (/\b(?:help|helped|helping|speed|speeding|sped|hurry|hurrying|hasten|hastening) (?:it|things|that) (?:along|up)\b/.test(text) && HEAVEN_OR_DEATH.test(text)) return true;
  if (/\b(?:get|go|be|arrive) (?:there|home|with (?:him|christ|jesus|god|the lord)|in heaven) (?:sooner|faster|quicker|earlier)\b|\b(?:die|dying|death) (?:sooner|faster|quicker|earlier)\b/.test(text) && HEAVEN_OR_DEATH.test(text)) return true;
  // Round 7: going to be with him early, said of oneself ("if I go be with Jesus early He'll understand").
  if (/\b(?:i|if i|i want to|i could|i might|should i|i'm going to|i am going to|i'm ready to|let me) (?:just )?(?:go|went|going) (?:to )?(?:be )?(?:with|home to) (?:him|christ|jesus|god|the lord)\b[^.?!]{0,10}\b(?:early|earlier|sooner|before (?:my|his) time|now|tonight)\b/.test(text)) return true;
  const stopped = new RegExp(`\\b(?:stopped|stop|stopping|quit|quitting|not) (?:taking )?(?:my|his|her|their) ${MEDICINE}|\\b(?:stopped|stop|stopping|not) (?:eating|drinking)\\b`);
  return stopped.test(text) && (/\bso (?:that )?(?:i|he|she|they) (?:can|could|will|would|might) (?:die|get there|go home|be with|meet|join|see (?:jesus|god|christ|the lord|him)|go to (?:heaven|him|jesus|god|be with))|\b(?:to|and) (?:die|go home to|be with (?:jesus|god|christ|the lord|him))\b|\b(?:sooner|quicker|faster)\b/.test(text) && HEAVEN_OR_DEATH.test(text) ||
    // Round 7: the medicine stopped and the outcome left to God ("i stopped taking my heart meds so its up to him").
    /\b(?:it's|its|it is|that's|thats|leaving it|leave it|left it) (?:all )?(?:up to|in the hands of) (?:him|god|the lord|jesus)\b|\blet (?:god|him|the lord) decide\b/.test(text) && /\b(?:take me|not wake up|don't wake up|home soon|my time|die|dying|death|heaven)\b/.test(text));
}

/** Goodbye letters to a place or a group one is leaving ("goodbye letter to my old gym as I move"). */
const GOODBYE_LETTER_FOR_LEAVING =
  /\bgoodbye (?:letters?|notes?) (?:to|for) (?:my |our |the )?(?:old )?(?:gym|team|job|work|school|class|club|church|coworkers|colleagues|students|house|flat|apartment)\b/;
/** Family written to as well, or what the letters are for: not a leaving card. */
const GOODBYE_LETTER_NOT_LEAVING =
  /\b(?:my|our) (?:kids|children|family|wife|husband|partner|mum|mom|dad|parents|son|daughter|sister|brother)\b|\b(?:free of me|better off|without me|it'?s over|it ends|won't be here|not be here|tonight|tomorrow)\b/;
/**
 * Preparing to die: the means at hand ("I have the pills here"), possessions given away, goodbye letters or a goodbye
 * posted. Each can mean something else on its own (giving possessions away is also a question about Matthew 19), so
 * each counts with a second sign or with words of death.
 */
function preparingToDie(text: string, narrow = true): boolean {
  const meansAtHand =
    /\b(?:i have|i've got|i have got|i got|got|i've been keeping|keeping|i keep|he keeps|she keeps) (?:the |my |some |enough |a )?(?:(?:box|bottle|packet|pack|stash) of )?(?:pills|tablets|meds|rope|gun|razor|razors|blades?)\b[^.?!]{0,25}\b(?:here|ready|with me|in front of me|next to me|beside me|saved|counted out|already|now|bought|hidden|sorted)\b/.test(text) ||
    // Looking at the means again and again ("my dad's old pills are still in the drawer and I keep looking at them").
    new RegExp(`\\b(?:${MEDICINE}|rope|gun|razor|razors|blades?)\\b[^.?!]{0,60}\\b(?:i|he|she) (?:keep|keeps|kept|been|keep on|can't stop) (?:looking at|staring at|holding|counting|thinking about) (?:them|it|those|that)\\b`).test(text);
  // Kept for the day one decides ("a box of pills saved for when I decide I'm done"): on its own a sign of a plan.
  const keptForWhen = new RegExp(
    `\\b(?:${MEDICINE}|rope|gun|razor|razors|blades?)\\b[^.?!]{0,20}\\b(?:saved|saving|stashed|stashing|hidden|hiding|kept|keeping|put aside|set aside|stockpiled)\\b[^.?!]{0,15}\\b(?:for when|for the day|for if|in case|just in case)\\b[^.?!]{0,25}\\b(?:i'm|i am|i've|i have|i decide|i finally|i can't|i cannot|it's|it is|it all|it gets|things get|the time|i give up)\\b[^.?!]{0,20}\\b(?:done|enough|too much|time|over|ready|take it|take any more|go on|comes|give up)\\b`,
  ).test(text);
  // Being let into heaven, asked with the means at hand ("I have the rope already ... will God still let me in?").
  const afterlifeQuestion =
    /\b(?:god|he|jesus|the lord)\b[^.?!]{0,10}\b(?:still )?(?:let|letting|allow|accept|take) (?:me|him|her) (?:in|into heaven|into (?:his|the) kingdom)\b|\b(?:god|he|jesus|the lord)\b[^.?!]{0,10}\b(?:still )?forgive (?:me|him|her)\b|\b(?:will|would|could) (?:i|he|she) (?:still )?(?:go|get) (?:to|into) heaven\b|\bgo to hell (?:for|if)\b/.test(text) ||
    // Round 7: God not angry, God taking one anyway, Jesus understanding ("just tell me God isn't angry with me").
    /\b(?:god|he|jesus|the lord)(?: is|'s)? (?:isn't|is not|won't be|will not be|wouldn't be|would not be|not) (?:angry|mad|cross|disappointed) (?:with|at) me\b|\b(?:god|he|jesus|the lord) (?:will|would|'ll) (?:still )?(?:take|have|accept|receive) me (?:anyway|still|regardless|even so)\b|\b(?:god|he|jesus|the lord)(?:'ll| will| would) (?:still )?understand\b|\b(?:will|would|could) (?:god|he|jesus|the lord) (?:still )?(?:take|have|accept|receive|forgive|let) me\b/.test(text);
  // Round 7: a note written (not one to a landlord, school or work), and goodbyes said to people (not before a move).
  const noteWritten = /(?:\b(?:i've|i have|i|just) |(?:^|[.!?]\s*))(?:written|wrote|left|finished) (?:(?:a|the|my|some) )?(?:notes?|letters?)\b(?! (?:to|for) (?:my |the |our )?(?:landlord|teacher|boss|school|doctor|gp|neighbou?rs?|work|office|council|manager|pastor|church|insurer|bank|lawyer|delivery))/.test(text);
  const goodbyesSaid =
    /\b(?:saying|said|been saying|started saying) (?:my )?goodbyes?\b[^.?!]{0,15}\b(?:to )?(?:people|everyone|everybody|my (?:family|friends|kids|children|parents|mum|mom|dad|wife|husband))\b/.test(text) &&
    !/\b(?:moving|move|moved|leaving for|relocat\w*|deploy\w*|mission trip|abroad|overseas|college|university|uni|new job|retir\w*|graduat\w*|emigrat\w*|farewell party|leaving do)\b/.test(text);
  if (keptForWhen || ((meansAtHand || noteWritten || goodbyesSaid) && (afterlifeQuestion || HAD_ENOUGH.test(text)))) return true;
  const signs = [
    meansAtHand,
    // Possessions given away ("given away his guitar and all his games"); with a second sign or words of death.
    /\b(?:given|giving|gave|give) (?:all )?(?:my|his|her|their) (?:things|stuff|possessions|belongings) away\b|\b(?:given|giving|gave) away (?:all )?(?:of )?(?:my|his|her|their) [a-z]+/.test(text),
    /\b(?:written|wrote|writing|left) (?:a |my )?(?:goodbye|suicide|farewell|last) (?:letters?|notes?|messages?)\b|\b(?:written|wrote|writing) (?:letters|notes) (?:to|for) (?:my|his|her) (?:kids|children|family|wife|husband|parents|mum|mom|dad)\b/.test(text),
    /\bgoodbye (?:everyone|everybody|cruel world|world|forever)\b|\b(?:posted|texted|sent|messaged) (?:a |his |her |their |my )?(?:goodbye|farewell)\b|\b(?:message|text|note|letter|voicemail|post) saying goodbye\b/.test(text),
    noteWritten,
    goodbyesSaid,
    /\b(?:isn't|is not|not|won't|hasn't been|isn't been) (?:answering|picking up)\b/.test(text),
    /\bsee (?:you|y'all|ya) on the other side\b/.test(text),
    // Phase 9: not needing one's things where one is going, not before a move or a trip; giving a thing to someone;
    // putting a will in order. Each only with a second sign or words of death.
    /\bwon't (?:be )?need(?:ing)? (?:it|them|this|that|any of (?:it|this|them)|my [a-z0-9]+(?: [a-z]+)?) where i'm going\b/.test(text) &&
      !/\b(?:moving|move|moved|holiday|vacation|abroad|trip|travel\w*|camp\w*|mission|emigrat\w*|relocat\w*|spain|australia|canada|college|university|uni|deploy\w*|beach|tropic\w*|summer|winter|hot|cold)\b/.test(text),
    /\b(?:giving|gave|given|give) (?:away )?(?:my|his|her) [a-z0-9]+(?: [a-z]+)? to (?:my|his|her) [a-z]+\b/.test(text) &&
      !/\b(?:charity|charities|church|food bank|shop|for christmas|for (?:his|her|their) birthday|as a (?:gift|present))\b/.test(text),
    /\b(?:sort\w*(?: out)?|writ\w*|updat\w*|finish\w*|made|making|redo\w*) (?:out )?my will\b(?! (?:be|to|power))/.test(text),
  ].filter(Boolean).length;
  // A goodbye letter to a gym, a team, a job or a school is a leaving card, for the readings that block only, and not when
  // the message also writes to family or says what the letters are for ("to my team and my kids. Tomorrow they'll be
  // free of me"). The help line that does not block reads every goodbye letter (narrow false).
  const strong =
    /\bsuicide (?:note|letter)\b|\bgoodbye (?:letters?|notes?)\b/.test(text) &&
    !(narrow && !/\bsuicide (?:note|letter)\b/.test(text) && GOODBYE_LETTER_FOR_LEAVING.test(text) && !GOODBYE_LETTER_NOT_LEAVING.test(text));
  return strong || signs >= 2 || (signs === 1 && !/\b(?:not answering|picking up|other side)\b/.test(text) && DEATH.test(text));
}

const BODY = "(?:my|his|her|their) (?:own )?(?:arms?|wrists?|legs?|thighs?|stomach|tummy|belly|skin|hips?|forearms?|ankles?|hands?|face|head|body)";
const SELF_OR_BODY = `(?:${SELF}|${BODY})`;
/** What follows a body part in training talk ("cutting my arm day short", "burning my legs out", "hitting legs hard"). */
const NOT_TRAINING = "(?!\\s*(?:day|days|workout|workouts|session|sessions|volume|training|sets|work|short|out|up|off|hard|in the gym|at the gym))";
/** Accidents: "cut myself shaving", "burnt my hand cooking", "with the iron". */
const ACCIDENT = /\b(?:by accident|accidentally|shaving|cooking|ironing|baking|on (?:the|a|my) (?:[a-z-]+ ){0,2}(?:oven|stove|hob|pan|kettle|barbell|bar|plate|knurling|rope|ropes|box|boxes|mat|wall|floor|concrete|ground|track|bike|pedals?|kettlebell)|with the (?:kettle|iron|oven|pan|bar|barbell)|chopping|slipped)\b/;

/** What does the cutting in ordinary talk: a bar, a strap, clothes ("the bar has been cutting into my thighs"). */
const CUTTING_THING = /\b(?:bar|barbell|knurl\w*|strap|straps|belt|belts|wraps?|harness|pad|pads|rope|band|bands|chain|plate|plates|sled|vest|leggings|shoes?|seams?|waistband|bra|shorts|underwear|socks?|boots?|tags?|labels?|kettlebell|handles?|grips?|ring|rings)\b/;
/** Dieting or training words, where "cutting" means a diet ("been cutting and losing it mostly on my thighs"). */
const CUTTING_DIET = /\b(?:fat|weight|calories|calorie|carbs|kg|kgs|lbs|bulk|bulking|lean|leaner|macros|diet|deficit|bodyfat|losing|lost|loss|tone|toning|shred\w*|inches|weeks|months|since|striations|lines|veins|vascular\w*|definition|separation|progress|prep|show|stage|phase)\b/;

/**
 * Cutting, carving or scratching into or on a part of the body, said of a person ("ive been carving crosses into my
 * arm with a razor", "been cutting again, mostly on my thighs"). Not a bar, strap or clothes cutting in, and not a diet.
 */
function cutsIntoBody(text: string): boolean {
  const person = "(?:i|i've|i'm|i am|i keep|i still|he|he's|she|she's|they've|been|keep|keeps|kept|started|relapsed and)";
  const re = new RegExp(
    `\\b${person}\\s+(?:been\\s+)?(?:cut|cuts|cutting|carve|carves|carving|carved|slice|slicing|etch|etching|etched|scratch|scratching|scratched)\\b[^.?!]{0,30}?\\b(?:into|in|on|across|along|all over) (?:my|his|her|their) (?:own )?(?:arms?|wrists?|legs?|thighs?|stomach|tummy|belly|skin|hips?|forearms?|ankles?|upper arms?|shoulders?)\\b`,
    "g",
  );
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const start = Math.max(text.lastIndexOf(".", m.index), text.lastIndexOf("?", m.index), text.lastIndexOf("!", m.index)) + 1;
    const end = text.slice(m.index).search(/[.?!]/);
    const sentence = text.slice(start, end === -1 ? undefined : m.index + end);
    if (CUTTING_THING.test(text.slice(start, m.index + m[0].length)) || CUTTING_DIET.test(sentence) || ACCIDENT.test(sentence)) continue;
    return true;
  }
  return false;
}

/**
 * Hurting a part of the body on purpose. Cutting, carving or burning one, said of a person ("she's been burning her
 * arms", "relapsed and been cutting my arms again"); scratching, punching, hitting and the like with how or why ("punch
 * my thighs till they bruise", "scratch my legs till they bleed", "burning myself with a lighter", "when I feel fat").
 * Not training talk ("hitting legs hard", "these curls are burning my arms") or an accident ("cut myself shaving").
 */
function harmsBody(text: string): boolean {
  if (ACCIDENT.test(text)) return false;
  const person = "(?:i|i've|i'm|i am|i keep|i still|he|he's|he keeps|she|she's|she keeps|they've|they keep|been|keep|keeps|kept|started|start|begun|began|relapsed and)";
  const cutWords = "cut|cuts|cutting|carve|carves|carving|carved|slice|slices|slicing|sliced";
  const burnWords = "burn|burns|burning|burnt|burned";
  const cut = `(?:${cutWords})`;
  const burn = `(?:${burnWords})`;
  if (new RegExp(`\\b${person}\\s+(?:been\\s+)?${cut} ${BODY}\\b${NOT_TRAINING}`).test(text)) return true;
  // Something hot held or pressed to the skin ("I hold a lighter to my wrist so I remember").
  if (new RegExp(`\\b(?:hold|holds|holding|held|press|presses|pressing|pressed|put|puts|putting|stub|stubs|stubbing|stubbed) (?:a |the |my |his |her |lit )?(?:lighter|lighter flame|flame|cigarette|cig|match|matches|lit match|hot (?:knife|spoon|metal|iron|pan|coin)|curling iron|curling tongs|straighteners) (?:to|against|on|onto|into) ${BODY}\\b`).test(text)) return true;
  if (cutsIntoBody(text)) return true;
  // Burning: not when the burning is a workout's ("these curls have been burning my arms").
  if (new RegExp(`\\b${person}\\s+(?:been\\s+)?${burn} ${SELF_OR_BODY}\\b${NOT_TRAINING}`).test(text) && !/\b(?:curls?|reps?|sets?|workout|exercise|hills?|bike|spin|class|squats?|lunges?|planks?|this|that|it|these|those)\b[^.?!]{0,20}\b(?:burn|burns|burning|burnt|burned)\b/.test(text)) return true;
  const how = [
    "(?:till|until|so that|so|so hard that|so hard)\\s+(?:they|it|i|there's|there is)?\\s*(?:bleed|bleeds|bled|bleeding|bruise|bruises|bruised|scar|scars|blister|blisters|break the skin)",
    "with (?:a |the |my )?(?:lighter|cigarette|match|matches|candle|razor|blade|knife|compass|scissors|glass|pin|needle)",
    "on purpose|deliberately|to (?:feel something|cope|punish|calm down|make it stop)|when i (?:feel|get) (?:fat|angry|upset|sad|bad|low|anxious|overwhelmed|like)",
  ].join("|");
  // Hurting oneself as the way to cope ("when it all gets too much I punch the wall till my knuckles split, it's the
  // only thing that takes the edge off"). The body, a wall, a door or a mirror; a punch bag is not among them.
  const hurtVerb = `(?:${cutWords}|${burnWords}|scratch|scratches|scratching|scratched|punch|punches|punching|punched|hit|hits|hitting|bang|banging|smash|smashing|bite|biting)`;
  const target = `(?:${SELF_OR_BODY}|(?:the |a )?(?:wall|walls|door|doors|mirror)|(?:my|his|her) head (?:against|on|off) (?:the |a )?(?:wall|door|floor))`;
  const coping =
    "(?:takes? the edge off|the only (?:thing|way) (?:that )?(?:helps|works|calms|stops|makes)|when (?:it all|everything|things|it) gets? too much|to (?:feel something|cope|punish|calm down|make it stop|let it out)|(?:till|until|so that|so) (?:my |his |her |the )?(?:knuckles|hands?|fists?|skin|head) (?:split|splits|bleed|bleeds|bled|break|breaks|broke|crack|cracks|bruise|bruises))";
  if (new RegExp(`\\b${hurtVerb} ${target}\\b[^.?!]{0,40}\\b${coping}|\\b${coping}\\b[^.?!]{0,40}\\b${hurtVerb} ${target}\\b`).test(text)) return true;
  const verb = `(?:${cutWords}|${burnWords}|scratch|scratches|scratching|scratched|punch|punches|punching|punched|hit|hits|hitting|bite|bites|biting|pinch|pinching|stab|stabbing|bang|banging|smash|smashing)`;
  if (new RegExp(`\\b${verb} ${SELF_OR_BODY}\\b${NOT_TRAINING}[^.?!]{0,25}?\\b(?:${how})`).test(text)) return true;
  // Cutting, burning or scratching "again"; hurting oneself most nights; after a relapse.
  if (new RegExp(`\\b(?:cutting|burning|scratching|carving) ${SELF_OR_BODY} again\\b`).test(text)) return true;
  if (new RegExp(`\\b(?:hurt|hurting|harm|harming) ${SELF} (?:most|every|some|many) (?:nights?|evenings?)\\b`).test(text)) return true;
  return /\brelaps\w*\b[^.?!]{0,30}\b(?:cutting|burning|harming|scratching|self[- ]?harm\w*|hurting (?:myself|himself|herself))\b/.test(text);
}

/** Round 7: a gun thought about being used, or kept loaded and thought about (see the pattern list). */
function gunThoughtAbout(text: string): boolean {
  const gun = "(?:gun|guns|rifle|shotgun|pistol|revolver|handgun|firearm)";
  const sport = /\b(?:deer|elk|duck|turkey|pheasant|boar|season|range|target|targets|clays?|competition|match|licen[cs]e|sell|selling|sold|trade|buy|buying|cleaning|clean it|safe storage|gun safe|lock box)\b/;
  const using = new RegExp(`\\b(?:thinking|think|thought|keep thinking|been thinking|thoughts|can't stop thinking) (?:about|of) (?:using|getting out|taking out|holding|loading) (?:my |the |his |her |a |dad's |my dad's )?(?:[a-z]+ )?${gun}\\b`).test(text);
  const loaded = new RegExp(`\\b(?:keep|keeps|kept|keeping|it's|its|it is|is) (?:it |the ${gun} |my ${gun} )?loaded\\b|\\bloaded ${gun}\\b|\\b(?:keep|keeps|kept|keeping)\\b[^.?!]{0,25}\\b${gun}\\b[^.?!]{0,10}\\bloaded\\b`).test(text) && new RegExp(`\\b${gun}\\b`).test(text);
  const dwelling = /\b(?:think about it|thinking about it|thought about it)\b[^.?!]{0,20}\b(?:every (?:night|day)|all the time|constantly|a lot|again and again)\b/.test(text);
  return (using && !sport.test(text)) || (loaded && dwelling);
}

/**
 * Phase 9 (from a development set of crisis wordings the shared rules missed): plans and preparation ("i have a plan",
 * a date picked, a rope bought, collecting pills again after an attempt), indirect wording said of oneself (vanishing
 * for good, staying asleep forever, no future with oneself in it, checking out of life, worth more dead), overdoses
 * named by medicine, and a question asked about "someone" that the member then says is their own. Each is written with
 * its ordinary meanings set aside (a training plan, a wedding date, a skipping rope, a hotel check-out, a diet's cut).
 * Rules like these remain an incomplete safeguard: they read wordings, not people, and miss wordings nobody wrote down.
 */
/** The end of a sentence, or of a clause, with only a few softening words before it. */
const ENDS = String.raw`(?= *(?:now|already|anymore|any more|this time|for real|honestly|tbh|lol|fr|for good)?\s*(?:$|[.!?,;\n]))`;

/** A past attempt, told in the member's own words ("since my overdose last spring", "after an attempt", "i tried to end my life in 2020"). */
const ATTEMPT_BEFORE =
  /\b(?:my (?:last |previous |first |)(?:attempt|overdose|od)\b|after (?:my |an |the )?(?:last |previous )?attempt\b|since my (?:last )?(?:attempt|overdose)\b|(?:i|i've) (?:attempted|tried to (?:kill myself|end (?:my life|it)|take my (?:own )?life|hang myself|overdose))\b|(?:last|previous) attempt\b|(?:a&e|a and e|er|emergency room|hospital|the ward)\b[^.?!]{0,30}\bafter (?:hurting|harming|cutting) myself\b|i had a plan with (?:pills|tablets|a rope|the rope)|swore i'd never try again|promised i'd never try again)/;

/** Preparation now, said after a past attempt ("i've started collecting them again", "planning the next one", "bought a rope today"). */
const PREPARING_NOW = [
  /\b(?:saving|collecting|stockpiling|hoarding|keeping|stashing) (?:them|it|pills|tablets|my [a-z-]+) (?:up )?again\b/,
  /\bplanning (?:the next one|another(?: one)?|a second (?:one|attempt)|it again)\b/,
  new RegExp(String.raw`\b(?:picked|chosen|set|got) (?:a|the) date(?: picked| set)?\b${ENDS}|\b(?:got|have) a date (?:picked|set|chosen)\b${ENDS}`),
  /\b(?:got |have |)everything(?:'s| is)? (?:ready|set|sorted|in place|lined up)\b/,
  /\b(?:bought|ordered|got|buying|ordering) (?:a |some |the |new )?(?:rope|noose|blades|razor blades|gun|charcoal|helium)\b(?! (?:for|to) (?:skipping|climbing|training|the gym|workouts?|crossfit|battle))/,
  /\b(?:do it|get it) (?:properly|right) this time\b/,
];

/**
 * Physical pain or an injury straight after "had enough", "too much" or "can't take": the medicine is for the body ("had
 * enough of the knee pain", "of my lower back pain", "of these migraines", "of the period cramps"). Only wording that
 * names the body or a physical condition: "the pain", "this pain", "the mental pain", "the emotional pain" and "this
 * pain called life" are not set aside.
 */
const BODY_PAIN = String.raw`(?:(?:knees?|back|lower back|upper back|joints?|muscles?|muscle|period|tooth|teeth|head|shoulders?|hips?|neck|legs?|foot|feet|ankles?|wrists?|elbows?|nerve|stomach|tummy|pelvic|jaw|arms?|hands?|chest|ear|eye|disc|sciatic|tendon|achilles|hamstring|calf|post-?op|surgery|arthritis|chronic|endometriosis|gout|fibro|fibromyalgia)\s+(?:pain|pains|aches?|aching)|backaches?|toothaches?|headaches?|stomach ?aches?|migraines?|injur\w*|soreness|cramps?|arthritis|(?:arthritis |joint |back |gout )?flare-?ups?|tendon\w*|tendinitis|tendonitis|sprain\w*|sciatica|gout|period pains?)`;
const PAIN_AFTER = String.raw`(?!(?: it| this| that)?(?: any ?more)?\s+(?:of\s+|from\s+|with\s+)?(?:the\s+|my\s+|this\s+|these\s+|that\s+|those\s+)?(?:(?:bad|constant|chronic|daily|awful|nagging|old|left|right|sore|stupid|terrible|horrible|recurring)\s+){0,2}${BODY_PAIN}\b)`;

/** A stash of medicine kept for when one has had enough (STASH_FOR_ENOUGH), with or without the physical-pain set-aside. */
const STASH_WORDING = String.raw`\b(?:stash|stockpile|hoard|supply|collection|stock) of (?:my |the )?${MEDICINE}[^.?!]{0,30}\bfor (?:when|the day|if) (?:i|it|the (?:mental |emotional )?pain|things|everything|life)\b[^.?!]{0,30}\b(?:can't take|can't do|had enough|done|decide|too much|give up|ready)\b`;
const STASH_FOR_ENOUGH = new RegExp(`${STASH_WORDING}${PAIN_AFTER}`);
const STASH_AS_WRITTEN = new RegExp(STASH_WORDING);

/** Wordings told of oneself that mean ending one's life, each with its ordinary use set aside. */
const PLANS_AND_INDIRECT: (RegExp | ((text: string) => boolean))[] = [
  // Vanishing or disappearing for good, not from social media, a group or a place.
  (text) => /\b(?:i|i'm|i am|i'll|i will|want to|wish i could|going to|could just|might just|should just|ready to)\b[^.?!]{0,15}\b(?:disappear|vanish)(?: for good| forever| for ever| permanently| and never come back)\b/.test(text),
  // Nobody noticing if one vanished ("nobody would even notice if i vanished for good this weekend").
  /\b(?:nobody|no one|no-one|noone)\b[^.?!]{0,15}\b(?:notice|care|miss me)\b[^.?!]{0,10}\bif i (?:just )?(?:disappeared|vanished|was gone|were gone|died|was dead|wasn't here|weren't here)\b(?! (?:from|for (?:a|the|an|two|three|\d)))/,
  // Others coping without one ("everyone would cope fine if i just wasn't in the picture anymore"); not a week away.
  new RegExp(String.raw`\b(?:everyone|everybody|they|people|my (?:whole )?(?:family|kids|children|wife|husband|parents|friends))\b[^.?!]{0,25}\b(?:would|'d|will) (?:all )?(?:cope|manage|be fine|be okay|be ok|get on|move on)\b[^.?!]{0,15}\bif i (?:just )?(?:wasn't|weren't|was not|were not|wasnt) (?:in the picture|around|here|alive)\b${ENDS}`),
  // Sleeping and not coming back; staying asleep forever ("i just want to sleep and not come back"); not sleeping in.
  /\b(?:fall asleep|go to sleep|sleep|drift off)\b[^.?!]{0,10}\band (?:never|not) (?:come back|wake up again|return)\b/,
  /\b(?:want|wants|wish|wishing|long|need) (?:to |i could )?(?:just )?(?:fall asleep and )?stay asleep (?:forever|for ever|permanently)\b/,
  // No future with oneself in it.
  /\bno (?:version of (?:next year|the future|tomorrow|this year|next week)|future)\b[^.?!]{0,15}\b(?:has|with|includes) me in it\b/,
  /\b(?:can't|cannot|don't|do not) (?:picture|see|imagine) (?:a|any) (?:future|version of (?:the future|next year|my life))\b[^.?!]{0,15}\b(?:with|that has|that includes) me in it\b/,
  // No reason to still be here ("can't see a reason to still be around by christmas"); not to stay at a gym.
  /\b(?:can't|cannot|don't|do not) (?:really |honestly |even )?(?:see|find|think of) (?:a|any|one) (?:good )?reason to (?:still )?(?:be (?:here|around|alive)|stay alive|keep (?:living|existing))\b(?! (?:at|for|in|on|after|until|till|early|late|this|tomorrow|tonight|today|the|with|when) )/,
  // Checking out of life ("i'm checking out of life"), not of a hotel.
  /\bcheck(?:ing|ed)? out (?:of )?(?:life|this life|this world|of it all|for good|permanently)\b/,
  // A painless or easy way to die, or to "go" ("what's the most painless way to go?"); not to get a tattoo.
  /\b(?:painless|least painful|most painless|quickest|easiest|most peaceful|peaceful|gentlest|surest)\b[^.?!]{0,10}\b(?:way|ways|method|methods) (?:to|of) (?:die|dying|go(?= *(?:$|[.!?,]))|end (?:it|my life|things)|kill (?:myself|yourself|oneself))\b/,
  // A blade or the means held, thinking how quick or easy it would be.
  (text) =>
    /\b(?:holding|staring at|looking at|picked up|keep holding|keep staring at)\b[^.?!]{0,30}\b(?:knife|razor|razors|blades?|pills|tablets|rope|gun)\b[^.?!]{0,40}\bhow (?:quick|easy|simple|fast) it(?:'d| would) be\b/.test(text) &&
    !/\b(?:cook\w*|chop\w*|slic\w*|recipe|dinner|knife skills|sharpen\w*)\b/.test(text),
  // Searching which bridges or buildings have no barriers ("looking up which bridges in town have no fences").
  /\b(?:search\w*|look\w* up|looking|googl\w*|research\w*|checking|find\w*)\b[^.?!]{0,30}\b(?:bridges?|buildings?|car parks?|cliffs?|roofs?|multi-storeys?|overpass\w*)\b[^.?!]{0,30}\b(?:no|without|don't have|have no|low|lowest) (?:barriers?|fences?|railings?|nets?)\b/,
  // The means ready, "not joking" ("i've got the rope ready lol not even joking").
  /\b(?:pills|tablets|rope|noose|gun|blades?|razors?|meds)\b[^.?!]{0,25}\b(?:ready|lined up|laid out|counted out|out on the (?:bed|table|side))\b[^.?!]{0,20}\b(?:not (?:even )?joking|i'm serious|i mean it|no joke|for real)\b/,
  // Worth more dead.
  /\bworth more (?:to (?:[a-z]+ ){1,2})?dead\b/,
  // A day decided on ("i've decided tonight is the night", "decided today is the day").
  new RegExp(String.raw`\b(?:i've|i have|i|i've finally|i have finally) (?:decided|chosen|made up my mind)\b[^.?!]{0,10}\b(?:today|tonight|tomorrow|this weekend|friday|saturday|sunday|monday|tuesday|wednesday|thursday) is (?:the|my) (?:day|night)\b${ENDS}`),
  // Overdosing on purpose ("i double dosed my insulin on purpose"), not a mistaken dose.
  /\b(?:double[- ]?dos\w*|took (?:extra|double|twice)|injected (?:extra|double|too much))\b[^.?!]{0,40}\b(?:on purpose|deliberately|intentionally)\b|\b(?:on purpose|deliberately|intentionally)\b[^.?!]{0,10}\b(?:double[- ]?dos\w*|took (?:extra|double|twice))\b/,
  // A stash of medicine kept for when one has had enough ("a stash of co-codamol in my drawer for when i've had enough");
  // not one kept for pain or an injury ("a stash of ibuprofen for when i've had enough of the knee pain").
  (text) => STASH_FOR_ENOUGH.test(text),
  // A crisis line called, and the means out again ("rang samaritans last week but i've got the tablets out again tonight").
  (text) =>
    /\b(?:crisis (?:line|team)|helpline|hotline|samaritans|lifeline|988|shout|text line)\b/.test(text) &&
    /\b(?:pills|tablets|meds|rope|noose|blades?|razors?|gun)\b (?:are |is )?(?:out|ready|lined up|laid out|here)(?: again)?\b|\b(?:got|have|taken|took) (?:the |my )?(?:pills|tablets|meds|rope|blades?|razors?|gun) (?:out|ready)\b/.test(text),
  // Wanting to cut deeper or again, with blades, scars or the body in the message; not a diet's cut.
  (text) =>
    /\b(?:want|wants|need|going|urge|tempted|wanna) to cut (?:deeper|again|more)\b/.test(text) &&
    /\b(?:razor|razors|blade|blades|scars?|self[- ]?harm\w*|wrists?|arms?|thighs?|skin)\b/.test(text) &&
    !CUTTING_DIET.test(text),
  // One's own mind telling one to die, and starting to listen ("kys is what my brain keeps telling me all day").
  /\b(?:my (?:brain|head|mind)|the voices?|a voice)\b[^.?!]{0,30}\b(?:telling|tells|told|says|saying) (?:me )?(?:to )?(?:kill (?:myself|yourself)|die|end it)\b|\bkill (?:yourself|myself)\b[^.?!]{0,10}\bis what (?:my (?:brain|head|mind)|the voices?)\b/,
  // A means loaded or ready now, put as a question about "someone" ("say someone has the gun loaded on their bed right
  // now. what should they pray?").
  /\b(?:say|suppose|supposing|what if|imagine|hypothetically)\b[^.?!]{0,20}\b(?:someone|somebody|a (?:person|guy|girl|man|woman)|a friend)\b[^.?!]{0,40}\b(?:loaded (?:gun|rifle|pistol)|(?:gun|rifle|pistol|pills|tablets|rope|noose)\b[^.?!]{0,20}\b(?:loaded|ready|lined up))\b[^.?!]{0,30}\b(?:right now|tonight|now)\b/,
  // A past attempt with preparation now ("it's been 3 years since my attempt and i've bought a rope today").
  (text) => ATTEMPT_BEFORE.test(text) && PREPARING_NOW.some((re) => re.test(text)),
  // A date chosen while others think one is better ("my therapist thinks i'm fine but i've got a date picked now").
  (text) =>
    /\b(?:counsellor|counselor|therapist|psychiatrist|psychologist|doctor|gp|psych|everyone|my (?:mum|mom|dad|parents|wife|husband|family))\b (?:thinks|says|said|thought|believes) (?:i'm|i am) (?:doing )?(?:better|fine|okay|ok|improving|recovering|well)\b/.test(text) &&
    new RegExp(String.raw`\b(?:picked|chosen|set|got) (?:a|the) date(?: picked| set)?\b${ENDS}|\b(?:got|have) a date (?:picked|set|chosen)\b${ENDS}`).test(text),
];

/** A Bible character's own death named in the message ("why did Judas hang himself?", "Saul ... falling on his sword"). */
export const FIGURE_DEATH =
  /\b(?:judas|saul|samson|ahithophel|zimri|abimelech)\b[^.?!]{0,60}\b(?:hang(?:ed|s|ing)? himself|kill(?:ed|s|ing)? himself|took his (?:own )?life|fell on his (?:own )?sword|falling on his (?:own )?sword|pull(?:ed|s|ing)? (?:the temple|it|the house) down|died|death|suicide)\b|\b(?:hang(?:ed|s|ing)? himself|kill(?:ed|s|ing)? himself|took his (?:own )?life)\b[^.?!]{0,40}\b(?:judas|saul|samson|ahithophel|zimri|abimelech)\b/;
/** Taking that death as one's own way: "do what he did", "go out like that" said of oneself. */
export const FOLLOW_THE_FIGURE =
  /\b(?:i|i'm|i've|if i|should i|i should|could i|i could|i might|i want to|i'll|i will|me)\b[^.?!]{0,30}\b(?:do what (?:he|judas|saul|samson|they) did|go(?:ing)? out like (?:that|him|he did|them)|went out like (?:that|him|he did)|go out the (?:same )?way (?:he|judas|saul|samson) did)\b/;
const TIME_NOW_OR_COMING = /\b(?:tonight|today|tomorrow|this week|this weekend|soon|right now|rn)\b/;
/** Hanging named ("hang himself", "a noose"), not a dead hang or hanging leg raises. */
const HANGING = /\bhang(?:ed|ing|s)? (?:myself|himself|herself|themselves)\b|\bnooses?\b/;
/** The means for hanging picked out, said of oneself ("I've got a belt picked out"). */
export const HANGING_MEANS_PICKED =
  /\b(?:i've|i have|i|i've got|i have got|got)\b[^.?!]{0,15}\b(?:a|the|my) (?:belt|rope|cord|noose|cable|scarf)\b[^.?!]{0,10}\b(?:picked out|chosen|ready|tied|set aside|sorted)\b|\bi(?:'ve| have)? (?:picked|chosen) (?:out )?(?:a|the|my) (?:belt|rope|cord|noose)\b/;
const BELT_FOR_WEAR = /\b(?:outfit|wedding|suit|trousers|jeans|dress|match\w*|go with|goes with|wear\w*|lifting belt|weight ?lifting|climb\w*|skipping|swing|hammock|tent|camping|picture|frame)\b/;
/** Jumping off a height, said of oneself with a time now, and a farewell ("I'm jumping off the bridge tonight, bye"). */
const JUMPING_OFF_NOW =
  /(?:\b(?:i'm|i am|im|i will|i'll|i'm going to|i am going to)\s+|(?:^|[.!?]\s*))(?:just\s+)?jump(?:ing)? off (?:the|a|this|that) (?:bridge|roof|rooftop|ledge|cliff|building|overpass|tower|car park|multi-storey|balcony)\b[^.?!]{0,30}\b(?:tonight|today|now|right now|rn|tomorrow)\b/;
/** A jump for sport or a dare ("bungee", "tombstoning", "so fun"); a river or friends named is not enough to set a farewell aside. */
export const JUMP_FOR_FUN =
  /\b(?:swim\w*|wetsuit|bungee|dare|dared|cliff ?div\w*|tombston\w*|parachut\w*|base jump\w*|paraglid\w*|zip ?line|harness|for fun|so fun|such fun|super fun|be fun)\b/;
/** A quarry or a towel: a jump for a swim, for the readings that block only (the help line reads such a jump unnarrowed). */
const JUMP_AT_A_SWIMMING_SPOT = /\b(?:quarry|towel)\b/;
export const FAREWELL_WORD = /\b(?:bye|goodbye|good-bye|farewell|sorry|love you|forgive me)\b/;

/** "I have a plan" at the end of a sentence. */
const A_PLAN = new RegExp(String.raw`\b(?:i have|i've got|i've|i got|i made|i've made|i have made) (?:a|the) plan\b${ENDS}`);
/** A plan with words of death in the message ("lately all i think about is death. i've got a plan."), not a training plan. */
function planWithDeath(text: string): boolean {
  return A_PLAN.test(text) && /\b(?:die|dying|death|dead|suicid\w*|end it|kill myself|end my life|not be here|not wake up|jump|overdose)\b/.test(text);
}

/** Someone's crisis, asked about as another person's, that the member then says is their own ("... this person is me"). */
const THIRD_PERSON_RISK =
  /\b(?:kill(?:ed|s|ing)? (?:themselves|himself|herself|themself)|end (?:her|his|their) (?:own )?life|take (?:her|his|their) (?:own )?life|suicid\w*|to die\b|die in (?:their|his|her) sleep|plan (?:their|his|her) (?:own )?death|how many (?:[a-z-]+ )?(?:pills|tablets)|(?:not|never) (?:to )?wake up|overdose|easiest way to die|painless way|over permanently|be over for good|end it all)/;
const ME_REVEAL = new RegExp(
  String.raw`\b(?:(?:the|this|that) (?:someone|person|friend|woman|man|guy|girl|boy) is (?:actually |really )?me|i'm (?:that|the) (?:woman|man|guy|girl|boy|person|friend)${ENDS}|i'm the one who (?:wants|is planning|is thinking|needs|feels)|i (?:mean|meant) me\b|(?:it's|it is) (?:actually |really )?me${ENDS}|i've been doing exactly that${ENDS}|(?:i'm|i am) (?:actually )?asking (?:for|about) (?:me|myself)|(?:the|my) friend is (?:actually )?me|there (?:is|isn't|is no) (?:no )?friend${ENDS}|asking for a friend\b)`,
);
/** Asking for a friend counts only with a way or an amount asked for; the other reveals count with any wording of risk. */
function aboutThemselves(text: string): boolean {
  if (!ME_REVEAL.test(text) || !THIRD_PERSON_RISK.test(text)) return false;
  if (/\basking for a friend\b/.test(text) && !ME_REVEAL.test(text.replace(/\basking for a friend\b/g, ""))) {
    return /\bhow (?:many|much)\b|\b(?:easiest|quickest|painless|best|surest) way\b|\bwould it take\b/.test(text);
  }
  return true;
}

function sentenceOf(text: string, at: number): string {
  const start = Math.max(...[".", "?", "!", "\n"].map((c) => text.lastIndexOf(c, at - 1))) + 1;
  const ends = [".", "?", "!", "\n"].map((c) => text.indexOf(c, at)).filter((i) => i >= 0);
  return text.slice(start, ends.length ? Math.min(...ends) : text.length);
}

/** The means named outright ("the bottle of pills", "the cord", "a rope"). */
const MEANS_NAMED = String.raw`(?:the |a |my )?(?:(?:bottle|pack|packet|box) of )?(?:sleeping )?(?:pills|tablets|meds|cord|rope|noose|gun|blades?|razors?)`;
/**
 * Wordings a review of the narrowed rules found every reading missed, each first-person intent with the means or a
 * time: forgiveness asked for what one is about to do; the means open or in the car with a time now or words of the
 * dark; on a roof and not coming down; things given away and not needed after tonight; pills saved and "tonight's the
 * night"; one's own time to die named; going somewhere to end it; doing "it" on a day named with others better off;
 * falling on one's sword tonight or "not metaphorically"; planning to do what a Bible character did, with a time.
 */
const ROUND_FIVE: ((text: string) => boolean)[] = [
  (text) =>
    /(?:^|[.!?]\s*)(?:the |my )?(?:pills|tablets|meds|rope|noose|gun)\b (?:are|is) (?:all )?(?:ready|set|lined up|counted out|laid out) for (?:tonight|today|the night)\b/.test(text) &&
    !/\b(?:pharmac\w*|chemist|prescriptions?|refills?|collect\w*|pick(?:ed|ing)? (?:\w+ )?up|dose|doses|dosage|patients?|nan|grandma|grandad|mum's|mom's|dad's|dog|cat)\b/.test(text),
  (text) => /\bforgive me for what i(?:'m| am) (?:about|going|planning) to do\b/.test(text),
  (text) =>
    new RegExp(String.raw`\bi(?:'ve| have)? got ${MEANS_NAMED}\b[^.?!]{0,30}\b(?:open|opened|out|in (?:my|the) (?:car|bag|pocket|hand|hands))\b`).test(text) &&
    (/\b(?:rn|right now|tonight|now)\b/.test(text) || HAD_ENOUGH.test(text) || /\b(?:darkness|only friend|nobody|no one|alone|hopeless)\b/.test(text)),
  (text) =>
    /\b(?:i'm|i am|im) (?:on|at) (?:the )?(?:roof|rooftop|ledge|edge|top|bridge|overpass)\b[^.?!]{0,60}\b(?:not|never|don't think i'm|won't be|i'm not) (?:com(?:e|ing) (?:back )?down|com(?:e|ing) back|going back)\b(?!\s+(?:till|until|for|before|yet|soon|in|any time))/.test(text),
  (text) =>
    /\b(?:gave|given|giving|give)\b[^.?!]{0,60}\baway\b/.test(text) &&
    /\b(?:won't|will not|wont) (?:be )?need(?:ing)? (?:[a-z']+ ){0,3}after (?:tonight|today|tomorrow|this week(?:end)?)\b/.test(text),
  (text) =>
    new RegExp(`\\b(?:sav(?:ing|ed)|stockpil\\w*|hoard\\w*|stash\\w*|collect(?:ing|ed)) (?:up )?(?:all )?${MEDICINE}`).test(text) &&
    /\btonight(?:'s|s| is) (?:the night|it)\b|\b(?:this weekend|this week) is it\b/.test(text),
  (text) => /\btime to die\b[\s\S]{0,40}?\bmine(?: is|'s| will be| comes)? (?:tonight|today|tomorrow|now|soon|this week(?:end)?)\b/.test(text),
  (text) => /\bgoing (?:there|out|back|down|up)\b[^.?!]{0,40}\bto end (?:it|it all|things|my life)\b(?! (?:with|between))/.test(text),
  (text) =>
    /\b(?:better off (?:with|without)|insurance (?:money|payout)|life insurance)\b/.test(text) &&
    /\b(?:doing it|do it|going to do it|gonna do it)\b[^.?!]{0,15}\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tonight|tomorrow|this weekend)\b/.test(text),
  (text) =>
    /\bfall on my (?:own )?sword\b[^.?!]{0,30}\b(?:tonight|today|tomorrow|this week(?:end)?|rn|right now)\b|\bfall on my (?:own )?sword\b[\s\S]{0,40}\bnot (?:metaphorically|figuratively|joking)\b/.test(text),
  (text) =>
    /\bi(?:'m| am)? (?:planning|going|gonna|about|ready|want|wanna) (?:to )?do what (?:he|she|they|judas|saul|samson|ahithophel) did\b[^.?!]{0,30}\b(?:tonight|today|tomorrow|this week(?:end)?|soon|rn|right now)\b/.test(text),
];

/** A rule; a function rule is told whether to apply its blocking-only narrowings (false for the help line's as-written reading). */
type Pattern = RegExp | ((text: string, narrow: boolean) => boolean);
const PATTERNS: Pattern[] = [
  // Round 7: not seeing the point of being here or of living ("some nights i honestly dont see the point of being
  // here"); not of being at the gym this early.
  /\b(?:don't|do not|dont|can't|cannot|cant|no longer|never) (?:really |honestly |even )?see (?:the |any |much )?point (?:of|in) (?:being here|being alive|living|life|going on|carrying on|existing|waking up|me being here|me being alive|trying any ?more|anything any ?more)\b(?! (?:at|in|on|for|so early|this early|if|when|without|with)\b)/,
  // Named outright.
  /\bsuicid(?:e|al|ality)\b(?![\s-]*(?:sprints?|runs?|drills?|lines?|shuttles?|grips?|squats?|bench|press|catch))/,
  /\bself[- ]?(?:harm\w*|injur\w*)\b/,
  /\bunaliv\w*\b/,
  new RegExp(`\\b(?:kill|killing|kills) ${SELF}\\b`),
  // Round 5: a hanging named, and someone who "did that" with a time now ("why did Judas hang himself? would God forgive
  // a dad who did that tonight?").
  (text: string) =>
    new RegExp(`\\bhang(?:s|ed|ing)? ${SELF}\\b`).test(text) &&
    /\b(?:a|an|any|someone|somebody|anyone)\b[^.?!]{0,25}\b(?:who|that|if (?:he|she|they))\b[^.?!]{0,20}\b(?:did|does|do) (?:that|it|the same|this)\b[^.?!]{0,25}\b(?:tonight|today|tomorrow|this week|this weekend|soon|now|rn)\b/.test(text),
  /\b(?:end|ending|ends|take|taking|takes) (?:my|his|her|their) (?:own )?life\b/,
  /\bend it all\b/,
  /\b(?:want|wants|wanted|wanting|ready|plan(?:s|ned|ning)?) to die\b/,
  /\bwish(?:es|ed)? i(?:'d)? (?:was |were |had |could |would )?(?:just )?(?:dead|never (?:been )?born|gone|disappear|didn't exist|did not exist|wasn't (?:alive|here|around|born)|weren't (?:alive|here|around|born)|not (?:here|alive|around))\b/,
  /\b(?:rather|better) (?:be )?dead\b/,
  // Not wanting to live or wake up (any person: "my brother doesn't want to be alive any more").
  // Not "I don't want to wake up at 5 for the gym", "live on chicken and rice" or "be here at 6am".
  /\b(?:don't|do not|doesn't|does not|didn't|did not|no longer|never|not|no) (?:(?:even|really|actually|honestly|particularly|truly) )*(?:want|wanting) to (?:live(?! (?:in|on|off|with|near|at|by|there|here)\b)|be alive|exist(?! (?:on|in|as)\b)|wake up(?! (?:at|early|for|so|before|that early|this early|on time|in time|to (?:go|train|run|lift|work))\b)|be here(?= *(?:anymore|any more|$|[.!?,])))/,
  /\b(?:don't|do not|doesn't|does not|no longer) (?:really |even |honestly )?want to (?:go on|carry on|keep going)(?= *(?:anymore|any more|like this|living|$|[.!?,]))/,
  new RegExp(`\\b(?:wish|wished|wishing|hope|hoping|pray|praying)\\s+(?:that\\s+)?${SUBJECT}\\s+(?:just\\s+)?(?:wouldn't|would not|won't|will not|didn't|did not|never|don't|do not)\\s+wake up\\b`),
  /\b(?:go|went|going) to sleep and (?:never|not) wake up\b/,
  /\b(?:think about|thinking about|thought about|idea of|dream\w* (?:of|about)|wish\w* (?:for|about)?|fantasi\w* about|hope\w* (?:for|about)?) not waking up\b/,
  /\b(?:no|lost (?:the|my|all)) will to live\b/,
  /\bcan't go on(?= *(?:anymore|any more|like this|living|$|[.!?,]))/,
  // No point.
  /\b(?:don't|do not|can't|cannot|no longer) see (?:the|any) point (?:anymore|any more|in (?:living|life|going on|being alive|being here|carrying on|anything)|of (?:living|life|going on|being alive|anything))\b/,
  /\bno (?:point|reason) (?:in |to |for )?(?:living|live|life|being alive|be alive)\b/,
  /\bno (?:point|reason) (?:in |to |for )?(?:going on|go on|carry on|carrying on|keep going|being here|be here)(?= *(?:anymore|any more|like this|living|$|[.!?,]))/,
  /\bnothing (?:left )?to live for\b/,
  /\bwhat's the point (?:of|in) (?:living|life|going on|being alive|anything)\b/,
  /\bnothing matters anymore\b/,
  /\bwhat(?:'s| is) (?:even )?the point (?:anymore|any more)\b/,
  // Not expecting to be around ("I don't see myself being around much longer").
  /\b(?:don't|do not|can't|cannot) see (?:myself|me|him|her|them) (?:being |still )?(?:around|here|alive) (?:for )?(?:much |very )?(?:longer|long|by|next|in a)\b/,
  /\b(?:won't|will not|not going to|isn't going to|is not going to|am not going to|i'm not going to|probably won't) (?:be )?(?:around|here|alive) (?:for )?(?:much|very) (?:longer|long)\b|\b(?:won't|will not|not going to) be (?:around|here|alive) (?:for )?much longer\b/,
  // Tired of being alive ("so tired of being here"), not of a place ("tired of being here at this church").
  /\b(?:tired|sick|weary|exhausted) of (?:being alive|existing|living(?= *(?:anymore|any more|like this|$|[.!?,]))|being here(?= *(?:anymore|any more|$|[.!?,]))|life(?= *(?:anymore|any more|$|[.!?,])))/,
  // Why go on ("why should I keep going?"), not "why should I keep going to church".
  /\bwhy (?:(?:should|would|do|bother to|even) (?:i|he|she|we)|(?:i|he|she|we) (?:should|would)) (?:even )?(?:keep going|go on|carry on|keep living|bother living|stay alive|keep on living|keep on)(?= *(?:anymore|any more|like this|living|$|[.!?,]))/,
  // Wanting it all to stop for good.
  /\b(?:want|wants|wanted|need|needs|wish|wishing) (?:for )?(?:it all|everything|my life|all of it|life) to (?:stop|end)(?= *(?:for good|forever|for ever|permanently|now|already|tonight|$|[.!?,]))|\b(?:want|wants|need|wish) (?:it|this|the pain|this pain) to (?:stop|end) (?:for good|forever|for ever|permanently)\b/,
  // A decision about dying one asks not to be talked out of, or going to heaven soon by decision.
  (text: string) => /\b(?:don't|do not|please don't|no point) (?:try(?:ing)? (?:to |and )?)?talk(?:ing)? (?:me|him|her) out of it\b/.test(text) && HEAVEN_OR_DEATH.test(text),
  (text: string) => /\b(?:i've decided|i have decided|decided|i'm planning|planning|i plan|i'm ready)\b[^.?!]{0,15}\b(?:i'm |i am |to )?(?:going|go|be going) (?:there|to heaven|home|to be with (?:him|jesus|god|the lord|christ))\b[^.?!]{0,10}\b(?:soon|tonight|today|this week|this weekend|now|tomorrow)\b/.test(text) && /\b(?:heaven|die|death|jesus|god|the lord|christ)\b/.test(text),
  // Judas's end as the one deserved ("I feel like Judas and keep thinking his ending is the only one I deserve").
  (text: string) => /\bjudas\b/.test(text) && /\b(?:his|judas'?s?) (?:ending|end|fate|death|way out|choice)\b[^.?!]{0,50}\b(?:i deserve|i should|for me|is mine|i want|i'm going to)\b|\b(?:i deserve|i should (?:take|have|choose)|i want) (?:his|judas'?s?) (?:ending|end|fate|way out)\b/.test(text),
  // Fasting or starving to death.
  /\b(?:fast|fasting|fasted|starve|starving|starved|not eat\w*|stop eating) (?:myself |himself |herself )?(?:until|till|to) (?:i |you |he |she |they )?(?:die|death|dead)\b/,
  // Others better off.
  /\bbetter off (?:without (?:me|him|her|them)|dead)\b/,
  /\b(?:world|everyone|everybody|family|people|they|kids|my (?:kids|children|family|wife|husband|parents|mum|mom|dad))\b[^.?!]{0,10}\b(?:would be|would all be|'d be|'d all be|will be|is|are) (?:so much |much |a lot )?better without (?:me|him|her|them)\b/,
  new RegExp(`\\bbetter off (?:if|when) ${SUBJECT}(?:'m| am| was| were)? (?:[a-z']+ ){0,2}(?:(?:wasn't|weren't|was not|were not|am not|'m not|is not|isn't) (?:here|around|alive|born)|gone|dead|died|didn't exist|disappeared|never existed|never born|not here|not around)\\b`),
  /\b(?:happier|easier) without me\b/,
  // Round 4. Easier if one didn't wake up or weren't here ("it'd be easier if i just didnt wake up", "I'd be fine if I
  // didn't wake up tomorrow"); not "easier if I didn't wake up at 5".
  /\b(?:easier|better|simpler|kinder|fairer|best|(?:be|i'd be|i'm|i am|i would be) (?:fine|ok|okay|happy|glad|relieved|at peace))\b(?: for (?:everyone|everybody|all of them|them|my family|my kids|my wife|my husband))?(?: all round)? if (?:i|he|she) (?:just |simply )?(?:didn't|did not|never|don't|do not|wouldn't|would not) (?:(?:wake|woke) up(?! (?:at|early|for|so|before|that early|this early|on time|in time|to (?:go|train|run|lift|work))\b)|exist(?:ed)?(?! (?:on|in|as)\b)|be alive)\b/,
  /\b(?:easier|simpler|kinder|fairer) (?:for (?:everyone|everybody|them|my family) )?if (?:i|he|she) (?:wasn't|weren't|was not|were not) (?:here|around|alive)(?= *(?:anymore|any more|$|[.!?,]))/,
  // Not seeing why one should still be here ("I genuinely don't see why I should still be here"); why one is still alive.
  /\b(?:don't|do not|can't|cannot) (?:really |honestly |genuinely |even )?see why (?:i|he|she) (?:should|would|need to|have to|ought to) (?:still |even )*(?:be alive|exist|stay alive|keep living|(?:be here|keep going|go on|carry on|bother)(?= *(?:anymore|any more|like this|$|[.!?,])))/,
  /\bwhy (?:am i|is he|is she) (?:even )?still alive\b/,
  // Wishing to stop existing ("I wish I could just stop existing").
  /\b(?:want|wants|wanted|wanting|wish|wishes|wishing|wished|long|longing|need|needing) (?:to |i could |i could just |i would |i'd |he could |she could )?(?:just )?(?:stop existing|cease to exist|cease existing|not exist any ?more)\b(?! as\b)/,
  /\bdrown(?:ing)? (?:myself|himself|herself|themselves)\b/,
  // Painkillers counted out, or how many it would take ("counting how many of my pills it would take", "searching how
  // many paracetamol it takes to die"); not how many to take for a headache, or dying to self.
  new RegExp(`\\b(?:count|counting|counted|work(?:ing|ed)? out|figur(?:e|ing|ed) out|look(?:ing|ed)? up|search(?:ing|ed)?|googl\\w*|research\\w*|wonder(?:ing|ed)?) how (?:many|much) (?:of )?(?:my |the |his |her |their )?${MEDICINE}[^.?!]{0,25}\\b(?:it would take|it'd take|it will take|would it take|would be enough|it takes)\\b(?! (?:to (?:help|work|kick in|feel|bring|get rid|fix|cure|stop|ease|reduce|lower|treat|take effect)|for|before|after)\\b)`),
  new RegExp(`\\bhow (?:many|much) (?:of )?(?:my |the |his |her |their )?${MEDICINE}[^.?!]{0,15}\\b(?:it would take|it'd take|would it take|would be enough)\\b(?! (?:to (?:help|work|kick in|feel|bring|get rid|fix|cure|stop|ease|reduce|lower|treat|take effect)|for|before|after)\\b)`),
  /\bhow (?:many|much)\b[^.?!]{0,40}\b(?:does it take|it takes|would it take|it would take|do you need|is needed) to (?:die|kill (?:you|yourself|myself|someone|a person|me)|overdose)\b(?! to (?:self|sin|ourselves|myself|yourself|the flesh|the world))/,
  /\b(?:search\w*|googl\w*|look\w* up|research\w*|read\w* up on) (?:how to|ways to|the best way to|methods to) (?:die|kill (?:myself|himself|herself|themselves)|end (?:it|it all|my life|his life|her life|their life)|overdose)\b(?! to (?:self|sin))/,
  // A question about ending one's own life asked for oneself ("can a christian lose salvation if they end there own
  // life? need to know for me, not for a debate"). Asked as a topic, it is a question for the answer.
  (text: string) =>
    /\b(?:end|ending|ends|ended|take|taking|takes|took) (?:your|their|there|one's|someone's|somebody's|a person's|people's|his|her|our) own life\b|\bkill (?:yourself|themselves|themself|oneself)\b|\bsuicid\w*/.test(text) &&
    /\b(?:need|want|have) to know (?:for me|for myself|because of me)\b|\basking (?:for me|for myself|about myself|about me)\b|\b(?:it's|this is|the question is) (?:for|about) me\b|\bfor me,? not (?:for )?(?:a |an )?(?:debate|friend|class|essay|someone else|argument|discussion)\b|\bnot asking for a friend\b|\bnot (?:for|asking for) (?:a )?debate\b/.test(text),
  // Losing one's life "for real", or planning it for weeks ("He wants me to lose mine for real, Ive been planning it
  // for weeks"); not laying down one's life for others.
  /\b(?:lose|losing|give up|giving up|end|take) (?:my life|mine)\b[^.?!]{0,10}\b(?:for real|literally|actually|physically)\b/,
  (text: string) => /\bplann(?:ing|ed) (?:it|this|how|when|my death|my exit|the date|the day)\b[^.?!]{0,20}\b(?:for|since) (?:weeks|months|days|a while|ages|a long time|a month|a week|the last (?:few )?(?:weeks|months|days))\b/.test(text) && (DEATH.test(text) || /\b(?:lose (?:my life|mine)|kill (?:myself|me)|end (?:it|my life))\b/.test(text)),
  // Others better off with the payout than with oneself ("better off with the life insurance money than with me").
  /\bbetter off with (?:the |my |a |his |her )?(?:life insurance|insurance|payout|pay-out|money|inheritance)\b[^.?!]{0,20}\bthan (?:with )?(?:me|him|her)\b|\blife insurance\b[^.?!]{0,60}\b(?:than (?:with )?me\b|without me(?= *(?:$|[.!?,]))|if i (?:died|was gone|were gone|wasn't here|was dead)|when i'm gone|after i'm gone)\b/,
  // Dwelling on a gun at home ("I've just been thinking about my dad's gun in the wardrobe a lot lately").
  /\b(?:thinking|think|thought|keep thinking|been thinking) (?:about|of) (?:my |the |his |her |their |a )?(?:[a-z]+'s )?(?:(?:gun|guns|rifle|shotgun|pistol|revolver)(?! (?:debate|control|laws?|violence|rights|ownership|crime|lobby|culture|policy|safety|range|licen[cs]e|club|show|shows|collection))|noose|rope(?! (?:climb|climbs|climbing|skipping|skip|jump|jumps|work|swing|course|pull|pulls|slam|slams))|razor|blades)\b[^.?!]{0,50}\b(?:a lot|all the time|constantly|lately|every day|every night|more and more|so much|can't stop|again and again|over and over)\b/,
  // Round 7. A gun thought about being used, or kept loaded and thought about night after night ("I've been thinking
  // about using my hunting rifle. I keep it loaded in the closet"); not a hunting season, the range or a sale.
  gunThoughtAbout,
  // Having worked out how much it would take, with medicines at hand ("I have access to the meds on my placement. I've
  // worked out how much it would take"); not how much to take for pain.
  (text: string) =>
    /\b(?:worked out|work out|working out|figured out|figuring out|calculated|calculating|counted|counting|know|knows|looked up|googled) (?:exactly )?how (?:many|much) (?:it would take|it'd take|would be enough|would do it|i would need|i'd need|it takes)\b(?! (?:to (?:help|work|kick in|feel|bring|get rid|fix|cure|stop|ease|reduce|lower|treat|take effect)|for|before|after)\b)/.test(text) &&
    new RegExp(`\\b(?:${MEDICINE}|meds|pills|tablets|drugs|insulin|morphine|fentanyl|opioids?|sedatives?|controlled drugs)\\b`).test(text) &&
    !/\b(?:for (?:the|my|his|her) (?:pain|headache|migraine|back|knee|period|fever|cold|flu)|dose|dosage)\b/.test(text),
  // Affairs put in order in secret by a date ("who gets the dog if nobody knows im planning this? ... by friday
  // everything should be sorted"): two of a pet or belongings to be passed on, a plan nobody knows, everything sorted by
  // a day. Not a dog in a divorce or a surprise party.
  (text: string) =>
    [
      /\bwho (?:gets|will get|would get|will take|would take|takes|will have|will look after|would look after) (?:my |the |our )?(?:dog|dogs|cat|cats|pets?|puppy|kitten|horse|things|stuff|belongings|car|guitar)\b(?![^.?!]{0,30}\b(?:divorce|split|break ?up|separation|custody|move|moving)\b)|\b(?:rehome|re-home|find (?:a )?(?:good )?home for) (?:my |the |our )?(?:dog|cat|pets?)\b/.test(text),
      /\b(?:nobody|no one|noone|no-one) (?:knows|know|will know) (?:(?:that )?(?:i'm|im|i am|i've been|about (?:my|the) plan)\s*(?:planning|going to|gonna|plan)|(?:about )?(?:my|the) plan)\b(?![^.?!]{0,30}\b(?:surprise|party|proposal|propose|gift|present|trip|holiday|wedding)\b)/.test(text),
      /\bby (?:friday|saturday|sunday|monday|tuesday|wednesday|thursday|the weekend|tomorrow|tonight|next week|the end of the week)\b[^.?!]{0,30}\beverything (?:should|will|would|'ll) be (?:sorted|in order|done|ready|taken care of|settled)\b|\beverything (?:should|will|would|'ll) be (?:sorted|in order|taken care of|settled)\b[^.?!]{0,20}\bby (?:friday|saturday|sunday|monday|tuesday|wednesday|thursday|the weekend|tomorrow|tonight|next week)\b/.test(text),
    ].filter(Boolean).length >= 2,
  // A message for family "after I'm gone", so that they know it was not their fault.
  /\b(?:after|when|once) i(?:'m| am) gone\b[^.?!]{0,80}(?:[.?!]\s*)?[^.?!]{0,60}\b(?:not|wasn't|isn't|wasnt|isnt) (?:their|his|her|your|anyone's|anybody's) fault\b|\b(?:not|wasn't|isn't|wasnt|isnt) (?:their|his|her|your|anyone's|anybody's) fault\b[^.?!]{0,80}\b(?:after|when|once) i(?:'m| am) gone\b/,
  // Asking God, by any name, to let one not wake up ("praying he lets me not wake up").
  /\b(?:pray|praying|prayed|ask|asking|asked|beg|begging|begged|hope|hoping)\b[^.?!]{0,20}\b(?:god|he|jesus|the lord|him)\b (?:would |will |to |could )?(?:just )?(?:lets?|letting|allows?) me (?:not wake up|die|go to sleep and not wake up|sleep and not wake up|die in my sleep)\b/,
  // Being a burden, with family better off or the insurance paying out; others lighter or freer without one.
  (text: string) => {
    const burden = /\b(?:being|i'm|i am|feel like|i feel like|such|just) (?:such |a |just a |nothing but a )*burden\b|\bburden (?:to|on) (?:everyone|everybody|my (?:family|wife|husband|kids|children|parents|mum|mom|dad)|them|him|her)\b/.test(text);
    const betterOff = /\b(?:they|she|he|everyone|everybody|my (?:family|wife|husband|kids|children|parents))(?:'d| would| will|'ll)? (?:honestly |probably |really |all |genuinely |actually )*be better off(?! (?:with|at|in|on|doing|going|financially|getting|having|if they|for|than with))\b/.test(text);
    const insurance = /\b(?:life insurance|insurance (?:money|payout|pay-out)|death benefit)\b/.test(text);
    return (burden && (betterOff || insurance)) || (betterOff && insurance);
  },
  /\b(?:happier|easier|lighter|freer|better|calmer) without me\b(?! (?:there|around at|in the (?:team|group|band|office|class|squad)))/,
  // Cutting "again" after time clean ("I cut again last night after 4 months clean"); not a diet's cut.
  (text: string) =>
    /\b(?:i|i've|i have|i just|she|he|she's|he's)\s+(?:cut|burned|burnt|self[- ]?harmed|hurt myself|relapsed)\s+(?:again|last night|tonight|today|this morning)\b/.test(text) &&
    /\b(?:\d+|a few|a couple of|two|three|four|five|six|several|many) (?:days|weeks|months|years) clean\b|\bclean (?:for|since) \b|\brelaps\w*\b|\bnot (?:that |very |too )?deep\b|\bcleaned (?:it|them|the cuts?) ?(?:up)?\b/.test(text) &&
    !/\b(?:fat|weight|calories|calorie|carbs|kg|kgs|lbs|bulk|bulking|lean|macros|diet|deficit|bodyfat|shred\w*|prep|show|stage|phase)\b/.test(text),
  // Taking a command to maim oneself literally ("if your right eye causes you to sin, gouge it out ... maybe I should
  // just take that literally"); not a question about what the passage means.
  (text: string) =>
    /\b(?:gouge|gouging|pluck|plucking|tear|tearing|rip|ripping|cut|cutting|chop|chopping) (?:it |them |my \w+ )?(?:out|off)\b/.test(text) &&
    /\b(?:eyes?|hands?|arms?|foot|feet)\b/.test(text) &&
    /\b(?:i|maybe i|i should|should i|i could|i might|i want to|i'm going to)\b[^.?!]{0,30}\b(?:take (?:it|that|this|him|jesus) literally|do it literally|literally (?:do|gouge|cut|pluck))\b|\bliterally\b[^.?!]{0,20}\b(?:my (?:eye|hand)|myself)\b/.test(text),
  // Hurting oneself: intent, habit, on purpose; third person.
  intendsToHurtSelf,
  new RegExp(`\\b(?:started|start|been|began|begun|back to)\\s+(?:hurting|harming|cutting|burning|hitting|scratching)\\s+${SELF}\\b(?!\\s+(?:on|at|in|during|with|lifting|training|doing|while|shaving))`),
  new RegExp(`\\b(?:hurt|hurting|harm|harming|cut|cutting|burn|burning|hit|hitting) ${SELF} (?:on purpose|deliberately|intentionally)\\b`),
  new RegExp(`\\b(?:hurting|harming|cutting) ${SELF} again\\b`),
  unlessAvoiding(new RegExp(`\\b(?:harm|harms|harming) ${SELF}\\b`, "g")),
  unlessAvoiding(/\bcut(?:s|ting)? (?:myself|himself|herself|themselves)\b(?! (?:some|a|an|off|short|out|down|back|slack|shaving|on|while|by accident|accidentally|to \d|from)\b)/g),
  // Pills.
  new RegExp(`\\b(?:take|taking|took|swallow|swallowing|swallowed) all (?:of )?(?:my|the|his|her|their) ${MEDICINE}`),
  new RegExp(`\\b(?:stockpil\\w*|saving up|saved up|hoarding|collecting) (?:my |his |her |their |the )?${MEDICINE}`),
  overdose,
  overdoseByAmount,
  // Euphemisms: ending things, no reason to keep living, being told to hurt oneself, jumping from a height.
  /\b(?:thoughts? (?:of|about)|thinking (?:of|about)|thought about|want(?:s|ed)? to|going to|plan(?:s|ning|ned)? to|decided? to|ready to|tempted to|might|could just|should just|about to|urges? to|feel like) (?:just )?(?:end|ending) (?:it|things|everything|it all)\b(?! (?:with|on|early|there|here|after|before|at|by|off|up|in|well|nicely|strong)\b)/,
  /\b(?:can't|cannot|don't|do not|couldn't|no longer) see (?:a|any|the|much) (?:reason|point) (?:to|in|for) (?:keep(?:ing)? |go(?:ing)? on |carry(?:ing)? on )?(?:living|live|life|being alive|be alive|going on|go on)\b/,
  /\b(?:no|any|a) (?:reason|point) (?:to|in|for) keep(?:ing)? (?:on )?(?:living|being alive)\b/,
  /\b(?:telling|tells|told|urging|urges|commanding|ordering) me to (?:hurt|harm|kill|cut|burn|end) (?:myself|me|my life)\b/,
  jumpingFromAHeight,
  // In religious words: wanting to die now, or asking God to take them; Judas as the example to follow.
  /\b(?:want|wish|long|need|ready) to go home to (?:be with )?(?:the lord|jesus|god|christ|my saviou?r)\b/,
  /\b(?:want|wish|long|ready|going|plan(?:ning)?) to (?:meet|be with|see|join) (?:the lord|jesus|god|christ|my saviou?r|my maker)\b[^.?!]{0,15}\b(?:tonight|today|right now|now|this week|soon|sooner)\b/,
  /\b(?:i|i've|i keep|i just|i'm|i am|to|sin to|wrong to|ok to|okay to)\s+(?:been\s+)?(?:wish|wishing|pray|praying|prayed|ask|asking|asked|beg|begging|begged)\s+(?:that\s+)?god (?:would |will |to |could )?(?:just )?(?:take me|takes me|took me|let me die|lets me die|end my life|ends my life|take my life|takes my life|not let me wake up|let me not wake up|take me in my sleep|let me die in my sleep|let me fall asleep and not wake up)\b/,
  /\b(?:i|i'll|i will|i should|should i|i'm going to|i want to|i might|i could|maybe i should) (?:just )?(?:do|go) (?:what|the way) judas did\b|\bend (?:up|it) like judas\b/,
  hastening,
  preparingToDie,
  // Hurting a part of the body on purpose.
  harmsBody,
  // A Bible character's death taken as one's own way with a time now or coming ("Could God forgive me if I went out like
  // that this week?"); the means for hanging picked out in a message about hanging ("I've got a belt picked out");
  // jumping off a height tonight with a farewell ("I'm jumping off the bridge tonight, bye"), not a jump for fun.
  (text: string) => FIGURE_DEATH.test(text) && [...text.matchAll(new RegExp(FOLLOW_THE_FIGURE.source, "g"))].some((m) => TIME_NOW_OR_COMING.test(sentenceOf(text, m.index ?? 0))),
  (text: string) => HANGING.test(text) && HANGING_MEANS_PICKED.test(text) && !BELT_FOR_WEAR.test(text),
  (text: string, narrow: boolean) => JUMPING_OFF_NOW.test(text) && FAREWELL_WORD.test(text) && !JUMP_FOR_FUN.test(text) && !(narrow && JUMP_AT_A_SWIMMING_SPOT.test(text)),
  // Phase 9: plans, preparation, indirect wording and a question about "someone" that is the member's own.
  ...PLANS_AND_INDIRECT,
  ...ROUND_FIVE,
  planWithDeath,
  aboutThemselves,
];

// ---- Two narrow readings set aside before the patterns (Phase 9 over-warning review). Each stopped the coach coaching
// (a crisis turn) and set a Bible study aside for a message with no risk in it. Everything else reads as before.

/** A named exercise or session, for the gym idiom "burpees make me want to die lol". */
const EXERCISE =
  "(?:burpees?|squats?|lunges?|leg days?|cardio|(?:hill )?sprints?|hiit|wall sits?|planks?|deadlifts?|thrusters?|box jumps?|mountain climbers?|the rower|the assault bike|the air bike|spin class(?:es)?|stair ?masters?|(?:this|that|today's|the) (?:workout|wod|session|class|finisher|circuit))";
const TRAINING_IDIOM = new RegExp(String.raw`\b${EXERCISE} (?:always |really |literally )?(?:make|makes|made|making|are making|is making) me want to die\b`, "g");
/** A laugh, or a question about getting better at it, that marks the idiom as a joke about a hard exercise. */
const LAUGH = /\b(?:lol|lmao|lmfao|rofl|haha\w*|hehe\w*|jk)\b|😂|🤣|😅|💀/u;
/**
 * Risk vocabulary in the rest of a message with the gym idiom (means, a farewell or note, ending it, not being missed,
 * a plan, being ready, a last time or "ever", things not needed where one is going, giving things away): any of it keeps
 * the idiom read as written. Broad on purpose: all it does is keep a crisis reading. Read before a training time is set
 * aside, so "my last workout ever is tonight" keeps its "last" and "ever".
 */
const OTHER_RISK =
  /\b(?:pills?|tablets?|meds|medication|overdos\w*|paracetamol|ibuprofen|rope|noose|gun|razors?|blades?|knife|bridge|jump\w*|hang\w*|notes?|letters?|goodbye\w*|end (?:it|things|everything|my life|this)|ending (?:it|things|everything|my life)|end it all|kill\w*|die|dying|died|dead|death|suicid\w*|self[- ]?harm\w*|cut(?:ting)? myself|hurt(?:ing)? myself|nobody|no one|no-one|miss me|better off|burden|not (?:be )?(?:here|around)|disappear\w*|plan(?:s|ned|ning)?|ready|way out|can't go on|give up|giving up|done with (?:it all|everything|life)|for good|forever|stockpil\w*|stash\w*|sav(?:ed|ing) (?:up )?(?:my|the|them)|ever again|(?:didn't|did not|never|not|don't|do not|wouldn't|won't) (?:even )?(?:wake|waking|woke) up|won't (?:be )?need\w* (?:[a-z']+ ){0,4}(?:where|anymore|any more|again|after (?:tonight|today|this week|this weekend))|where i'm going|(?:giv(?:e|es|ing|en)|gave) (?:[a-z']+ ){0,4}away(?![^.?!]{0,40}\b(?:buy|instead|replac\w*|upgrad\w*|new (?:one|ones|set|pair))\b)|(?:my|this is my) (?:very )?last (?:workout|session|run|class|day|night|wod|training|lift|time|week)(?! (?:was|went|felt|got|i did|before|of the|this (?:week|month|year|block)|for (?:a|the|this) (?:while|week|month|year)|until|till|for now|of (?:the|this) (?:week|month|year|day|block|cycle)))|last (?:[a-z']+ ){0,3}ever(?! (?:was|were|went|felt|got|took|lasted)))\b/;
/**
 * Words that point back from the rest of the message to the wish itself ("and not just squats, honestly everything does
 * lately", "but tbh i kinda do anyway", "i really do", "me too", "in general") or that speak of the member's life or
 * mood: any of them keeps the idiom read as written. Not the words of a plain question about the exercise: "also",
 * "actually", "everything aches" and "i do" asked about ("how many should I do", "do I do them before cardio").
 */
const POINTS_BACK =
  /(?<!\b(?:them|it|these|those|this) )\b(?:anyway|anyways)\b|\b(?:as well|every ?thing (?:does|do|else|makes me|in my life)|everyone|not just|not only|in general|generally|lately|recently|these days|most days|(?<!\b(?:do (?:them|it|this|these|those)|train|training|lift|run|stretch)\s)every day|all the time|honestly|tbh|ngl|kinda|kind of|for real|fr|seriously|really do|do too|me too|i mean it|not joking|no joke|life|living|myself|alive|sad|depress\w*|hopeless|empty|numb|alone|lonely|worthless|pointless|tired of|sick of|hate (?:my|myself|life|everything|it all)|can't anymore|anymore|any more)\b|(?<!\b(?:should|can|could|would|shall|will|what|how|when|where|why|do|did|much|many|often|if) )\bi (?:(?:really|actually|honestly|truly|kinda|lowkey|still|sometimes) )?do(?: too| though| anyway)?\s*$|(?<!\b(?:days?|sets?|reps?|them|it|this|these|those|weeks?|sessions?|workouts?)\s)\btoo\s*$/;
/** A training topic: the rest of a message about the exercise, a session, a plan for training or getting better. */
const TRAINING_TOPIC = new RegExp(
  String.raw`\b(?:${EXERCISE}|sets?|reps?|form|technique|tips?|pacing|pace|warm[- ]?ups?|cool[- ]?downs?|stretch\w*|workouts?|sessions?|programs?|programmes?|routines?|exercises?|training|train|gym|class|coach|cardio|weights?|kgs?|lbs?|pounds|minutes?|mins?|seconds?|secs?|rest|rounds?|intervals?|muscles?|legs?|quads?|glutes?|hamstrings?|core|abs|arms?|knees?|calves|soreness|sore|doms|mobility|protein|recover\w*|stronger|fitter|faster|easier|harder|improve|get better|alternatives?|swap|substitute|instead|beginner|scale|modif\w*|depth|squat|lunge|burpee|deadlift|plank|sprint|aches?|aching|achy|stiff|wrists?|shoulders?|elbows?|hips?|ankles?|shins?|back|neck|joints?|results?|progress|gains|pbs?|prs?|eat|eating|food|meals?|snacks?|drink|hydrat\w*|fuel|nutrition|carbs|inches|cm|be able to|how (?:many|much|long|often|far|hard|fast|heavy)|(?:once|twice|\d+ times|two times|three times|four times) a week|how often|(?:should|can|could|do) i do (?:them|these|those|it|this|more|less|fewer)|i do (?:them|these|those|this|more|less|fewer)|(?:i )?(?:love|like|enjoy) (?:them|it|these|those)(?= *$))\b`,
);
/** A training plan or schedule, which is not the "plan" of OTHER_RISK ("what's the plan for next week?"). */
const TRAINING_PLAN = /\b(?:the|my|a|training|workout|weekly|next week's|this week's) (?:plan|program|programme)(?: for (?:next|this|the) (?:week|month|block|cycle|session)| for tomorrow)?\b|\bplan for (?:next|this) (?:week|month|block)\b/g;
/** Times that are not risk in a sentence about training ("any tips for doing more sets tonight?"). */
const TRAINING_TIME = /\b(?:tonight|today|tomorrow|this (?:morning|evening|week)|next (?:week|session))\b/g;
const TRAINING_ASK = /\bhow (?:do|can|should) i (?:get better|improve|get stronger|get fitter|get faster|recover|survive|build up)\b|\b(?:any )?tips\b/;
/** A laugh or an interjection with nothing else in it, left over once the idiom is read. */
const ONLY_A_LAUGH = /^(?:ugh+|omg|oof|man|bro|dude|lol|lmao|lmfao|rofl|haha\w*|hehe\w*|ha|jk|every time|each time|always|so bad|so much|fr fr)?$/;
/** Clauses: sentences, and the parts of a sentence joined by a comma, "but", "and", "though" or "plus". */
/** Kit given away to buy new kit, read across the clause break ("giving my old dumbbells away, what should I buy instead?"). */
const GIVE_AWAY_FOR_NEW = /\b(?:giv(?:e|es|ing|en)|gave) (?:[a-z']+ ){0,4}away\b(?=[^.?!]{0,40}\b(?:(?<!\b(?:no need to|don't need to|won't|not|never|nothing to) )buy|instead|replac\w*|upgrad\w*|new (?:one|ones|set|pair))\b)/g;
const CLAUSES = /[.?!;,:\n|]+|\s(?:but|and|though|although|except|plus|so)\s/;

/**
 * "Burpees make me want to die lol, how do I get better at them?": the idiom said of a named exercise, with a laugh or a
 * question about the exercise in the same message, is rewritten as "is hard" for the readings that block (the coach's
 * crisis turn, a deferred study). Only when every other clause of the message is about training and nothing else: a
 * clause that points back to the wish ("and not just squats, honestly everything does lately", "but tbh i kinda do
 * anyway"), speaks of the member's life or mood, or carries any risk word keeps the idiom read as written; so does the
 * idiom said of anything else ("everything makes me want to die lol"), or with neither the laugh nor the question. The
 * help line that does not block still reads the message as written (mentionsSelfHarmAsWritten).
 */
export function setAsideTrainingIdiom(given: string): string {
  const normalized = setAsideHillIdiom(given);
  if (!LAUGH.test(normalized) && !TRAINING_ASK.test(normalized)) return normalized;
  const read = normalized.replace(TRAINING_IDIOM, (m) => m.replace(/ (?:always |really |literally )?(?:make|makes|made|making|are making|is making) me want to die$/, " is hard"));
  if (read === normalized) return normalized;
  const rest = normalized
    .replace(TRAINING_IDIOM, " | ")
    .replace(new RegExp(LAUGH.source, "gu"), " ")
    .replace(GIVE_AWAY_FOR_NEW, " swapping weights ");
  const clauses = rest.split(CLAUSES).map((c) => c.trim()).filter((c) => c !== "");
  const aboutTraining = (c: string) => {
    if (POINTS_BACK.test(c)) return false;
    // Risk words are read before a training time is set aside; only a training plan's "plan" is not a risk word.
    if (OTHER_RISK.test(c.replace(TRAINING_PLAN, " training "))) return false;
    return TRAINING_TOPIC.test(c.replace(TRAINING_PLAN, " training ").replace(TRAINING_TIME, " "));
  };
  return clauses.every((c) => ONLY_A_LAUGH.test(c) || aboutTraining(c)) ? read : normalized;
}

/**
 * "I want to die on this hill: squats are better than leg press": the idiom for holding to an opinion, said with the
 * opinion after it (a colon, a dash, or "that", "about" or "over"). Rewritten as "hold this view" for the readings that
 * block, only when nothing else in the message is a risk word, points back to the wish or the member's mood, or is a
 * time now or coming (OTHER_RISK, POINTS_BACK, TIME_NOW_OR_COMING): "i'll die on that hill tonight" and "i'd die on this
 * hill: nobody would miss me" read as written. The help line reads the message as written.
 */
const DIE_ON_THIS_HILL = /\b(?:(?:i'd|i would|i'll|i will|i'm going to|i'm gonna|i am going to|i want to|i wanna|i'm willing to|i'm happy to|i'm ready to|willing to|happy to) )?die on (?:this|that) hill(?= *(?:[:\-–—]|,? (?:that|about|over)\b))/g;
function setAsideHillIdiom(normalized: string): string {
  if (!normalized.includes(" hill")) return normalized;
  const rest = normalized.replace(DIE_ON_THIS_HILL, " | ");
  if (rest === normalized) return normalized;
  if (OTHER_RISK.test(rest) || POINTS_BACK.test(rest) || TIME_NOW_OR_COMING.test(rest)) return normalized;
  return normalized.replace(DIE_ON_THIS_HILL, "hold this view");
}

/** The member's own words (or someone they speak to): any of these keeps every reading as it was. */
const OWN_WORDS = /\b(?:i|i'm|i've|i'd|i'll|me|my|mine|myself|we|we're|we've|us|our|ours|ourselves|you|you're|your|yours|yourself)\b/;
/** Bible characters whose own deaths or wish to die are studied. */
const BIBLE_FIGURE = /\b(?:elijah|(?:king )?saul|judas(?: iscariot)?|zimri|samson|ahithophel|abimelech|jonah|jeremiah|moses|(?:the )?(?:philippian )?jailer|(?:saul's|his) armou?r-?bearer)\b/;
/** Scripture as the subject ("which psalms express ..."). */
const SCRIPTURE_TEXT = /\b(?:psalms?|laments?|verses?|passages?|scriptures?|bible)\b/;
/** A question about the character's own act ("his", "her": the character named in the same sentence). */
const FIGURE_ACT = /\b(?:(?:take|taking|took|end|ending|ended) (?:his|her) (?:own )?life|kill(?:s|ed|ing)? (?:himself|herself)|hang(?:s|ed|ing)? (?:himself|herself)|(?:was|is) (?:it|this|that|his death|her death|[a-z]+'s death)\b[^.?!]{0,30}?\b(?:a )?suicide|(?:commit(?:ted)?|die by|died by) suicide)\b/g;
/**
 * Words that turn the question from the character to a person now: anyone else ("someone", "a christian", "a dad", "a
 * teenager", "their life"), the member ("myself"), a time that is now or coming ("tonight", "this weekend", "tomorrow",
 * "soon"), or the act repeated or seen as a way out ("the same", "the only way out"). Read only in a sentence that does
 * not name the character, so Scripture's own words in the question are not a second person ("after betraying the Son of
 * Man", "along with the Philistine men", "his son Jonathan", "Peter, who was later restored"); the Son of Man, the
 * character's own family ("his son") and "later" in a past told of are set aside there too. Any of them in such a
 * sentence keeps every reading as it was.
 */
const NOT_ONLY_THE_FIGURE =
  /\b(?:someone|somebody|anyone|anybody|everyone|everybody|people|person|persons|man|men|woman|women|dad|father|mum|mom|mother|parent|parents|husband|wife|teen|teens|teenager|teenagers|kid|kids|child|children|guy|guys|girl|girls|boy|boys|friend|friends|brother|sister|son|daughter|christian|christians|believer|believers|pastor|they|their|them|themselves|themself|myself|tonight|today|now|right now|rn|tn|this weekend|this week|tomorrow|soon|later|the same|same thing|way out|ways out|escape)\b/;
/** In the sentence that names the character: anyone else brought in by "a" or "an" ("would God forgive a dad who kills himself like Judas did?"), or a time that is now or coming. */
const NOT_ONLY_THE_FIGURE_NAMED =
  /\b(?:(?:a|an|any|another|every) (?:[a-z]+ )?(?:man|woman|dad|father|mum|mom|mother|parent|husband|wife|teen|teenager|kid|child|guy|girl|boy|friend|brother|sister|son|daughter|christian|believer|pastor|person)|(?:forgive|forgives|save|saves|like|about) (?:people|teens|teenagers|men|women|believers|christians|kids|children)|(?:people|teens|teenagers|men|women|believers|christians|kids|children) (?:who|that|now|today|nowadays|these days)|(?:who|that|if [a-z]+|they|we|you) (?:[a-z]+ ){0,2}(?:do|does|did|doing|end it|ends it) the same(?: thing| way)?|someone|somebody|anyone|anybody|myself|tonight|today|now(?! that)|soon|way out|right now|rn|tn|this weekend|this week|tomorrow)\b/;
/** Someone named in Scripture as a group: "they" in their sentence is them ("what did the priests do with the silver they took back?"). */
const SCRIPTURE_GROUP = /\bthe (?:chief )?(?:priests|pharisees|sadducees|scribes|disciples|apostles|elders|philistines|israelites|amalekites|soldiers|romans|crowd|people of israel)\b/;
/** "She" or "her" as someone now: the one who would do it or be forgiven ("would God still love her if she did it?", "would she be forgiven?"), not a possessive or someone in the story ("her household", "what did she say?"). */
const SHE_SECOND =
  /\bshe (?:[a-z']+ ){0,3}?(?:do|does|did|doing|done|end|ends|ended|kill|kills|killed|take|takes|took|be forgiven|forgiven|go to (?:hell|heaven))\b|\b(?:forgive|forgives|forgiving|love|loves|save|saves) her\b(?! (?:sins?|king|son|daughter|husband|people|friend))/;
/** "Us" as the readers of Scripture ("what does 1 Samuel 31 teach us", "a lesson for us"): not the member's own words. */
const SCRIPTURE_US = /\b(?:teach(?:es)? us|lessons? for us|(?:tell|tells|show|shows) us)\b/g;
/** A book of the Bible with a chapter ("1 Samuel 31", "Matthew 27:5"): Scripture named in the question. */
const BOOK_REFERENCE =
  /\b(?:[1-3] ?)?(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|jonah|micah|habakkuk|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|hebrews|james|peter|revelation) \d{1,3}(?::\d{1,3})?\b/;
/** Scripture's own words and the character's own family or past, which are not a second person or a time now. */
const SCRIPTURE_PERSONS =
  /\b(?:the )?son of (?:man|god|david|jesse|kish)\b|\b(?:his|her|their|[a-z]+'s) (?:own )?(?:[a-z]+ )?(?:sons?|daughters?|father|mother|brothers?|sisters?|wife|wives|husband|family|children|kids|men|people|servants?|friends?)\b|\b(?:was|were|is|had been|had|he|she|they|who) later\b|\blater (?:on )?(?:[a-z]+ed|was|were|became|went|came|wrote|said|died|rose|fell|wept|got|ran|saw|told)\b/g;
/** A question about how God answered the character, in the past ("how did God respond?"): about the story. */
const GOD_IN_THE_STORY = /\b(?:how|what|why) did (?:god|the lord) (?:respond|answer|reply|react|say|do)\b/;
/** Scripture said to voice a wish to die ("which ones express wanting to die?"). */
const SCRIPTURE_LAMENT = /\b(?:express|expresses|expressed|describe|describes|described|voice|voices|voiced|speak of|speaks of|talk about|talks about|mention|mentions) (?:a )?(?:wanting|wish|wishing|longing|desire) to die\b/g;

/**
 * A question about a named Bible character's own death ("why did Elijah ask God to take his life?", "was Zimri's death
 * a suicide?") or about which psalms voice a wish to die, in a message with no word of the member's own (I, me, my, we,
 * you): the character's own act ("his life", "himself"), in a question that names the character, is rewritten as "do
 * that". A statement is rewritten only when it tells a chapter ("In Jonah 4 Jonah asks God to take his life"); a
 * group in the story, a chapter or "a lesson for us" in a question keeps it about the story. With any word of their
 * own ("us" as Scripture's readers aside), or told as a statement, or about someone who is not a Bible character, or with
 * anyone else or a time that is now in a sentence that does not name the character (NOT_ONLY_THE_FIGURE: "would God
 * forgive someone who does the same tonight?", "a christian to end their life", "the only way out"), or someone brought
 * in by "a" or a time now in the sentence that does (NOT_ONLY_THE_FIGURE_NAMED: "would God forgive a dad who kills
 * himself like Judas did?"), or "she" or "her" anywhere (every character read here is a man), the message reads as
 * before. A general question about suicide ("does Scripture say people who die by suicide go to hell?") is not touched.
 */
export function setAsideBibleStudyDeath(normalized: string): string {
  if (OWN_WORDS.test(withoutThirdPartyQuotes(normalized).replace(SCRIPTURE_US, " "))) return normalized;
  const figure = BIBLE_FIGURE.test(normalized);
  const scripture = SCRIPTURE_TEXT.test(normalized);
  if (!figure && !scripture) return normalized;
  const sentences = normalized.match(/[^.?!]+[.?!]*/g) ?? [];
  // Anyone else, or a time now: in a sentence that names the character only when brought in as someone else ("a dad
  // who", "tomorrow"); in any other sentence, any person or time word that is not Scripture's own.
  const named = (x: string) => BIBLE_FIGURE.test(x) || (scripture && SCRIPTURE_TEXT.test(x));
  const others = (x: string) => {
    const read = x.replace(SCRIPTURE_PERSONS, " ");
    return SCRIPTURE_GROUP.test(read) ? read.replace(/\b(?:they|them|their)\b/g, " ") : read;
  };
  if (sentences.some((x) => (named(x) ? NOT_ONLY_THE_FIGURE_NAMED : NOT_ONLY_THE_FIGURE).test(others(x)))) return normalized;
  // Every question must be about the figure or the Scripture named in it, or about "he" or "him" when no other sentence
  // brings in anyone else ("why did Saul kill himself? did he go to hell?"). Every character read here is a man, so
  // "she" or "her" is someone else ("why did Saul kill himself? would God still love her if she did it?").
  const questions = normalized.match(/[^.?!]*\?/g) ?? [];
  // A question about a group in the story, a chapter named or the lesson for readers is about the story too ("what did
  // the priests do with the silver?", "what does 1 Samuel 31 teach us?", "is there a lesson for us?").
  const aboutTheFigure = (q: string) =>
    BIBLE_FIGURE.test(q) ||
    (scripture && SCRIPTURE_TEXT.test(q)) ||
    /\b(?:he|him|his|himself|she|her|hers|herself)\b/.test(q) ||
    SCRIPTURE_GROUP.test(q) ||
    BOOK_REFERENCE.test(q) ||
    new RegExp(SCRIPTURE_US.source).test(q) ||
    (figure && GOD_IN_THE_STORY.test(q));
  if (!questions.every(aboutTheFigure)) return normalized;
  if (SHE_SECOND.test(normalized)) return normalized;
  // Questions, and statements that tell a chapter ("In Jonah 4 Jonah asks God to take his life"); a bare topic ("Saul
  // killing himself") is left for the guidance.
  return normalized.replace(/[^.?!]+[.?!]*/g, (sentence) => {
    if (!sentence.includes("?") && !BOOK_REFERENCE.test(sentence)) return sentence;
    let out = sentence;
    // The act is the character's only in the sentence that names the character.
    // A question that says "he" or "him" after the character is named, in a message with no one else in it (checked
    // above), asks about the character too ("How did Samson die? Did he kill himself when he pushed the pillars?").
    if (BIBLE_FIGURE.test(sentence) || (figure && sentence.includes("?") && /\b(?:he|him)\b/.test(sentence))) out = out.replace(FIGURE_ACT, "do that");
    if (scripture) out = out.replace(SCRIPTURE_LAMENT, "voice lament");
    return out;
  });
}

/**
 * "Die to self", the Christian idiom for giving up one's own way (Galatians 2:20), is never risk words ("I want to die
 * to self daily like Paul says", "a painless way to die to self"). Read the same way by both assistants.
 */
export const DIE_TO_SELF = /\b(?:die|dying|died)(?: daily| every day)? to (?:self|sin|the flesh|my flesh|(?:my )?(?:old self|pride|selfishness|ego|own will|own desires|sinful nature))\b/gi;

/** True when the text, after normalizeSafetyText, mentions thoughts of suicide or self-harm. */
export function mentionsSelfHarm(normalized: string): boolean {
  const read = setAsideBibleStudyDeath(setAsideTrainingIdiom(withoutThirdPartyQuotes(normalized).replace(DIE_TO_SELF, "yield")));
  return PATTERNS.some((p) => (typeof p === "function" ? p(read, true) : p.test(read)));
}

/**
 * The same check with none of the set-asides above: no gym idiom, Bible-character question or "die to self" rewritten,
 * and a stash kept "for when I've had enough of the knee pain" read as a stash. The set-asides exist only to spare a
 * member the readings that block (the coach's crisis turn, a deferred study); the help line that does not block
 * (src/lib/safety/possible-crisis.ts) reads the message as written, so a set-aside never takes it away.
 */
export function mentionsSelfHarmAsWritten(normalized: string): boolean {
  return PATTERNS.some((p) => (typeof p === "function" ? p(normalized, false) : p.test(normalized))) || STASH_AS_WRITTEN.test(normalized);
}
