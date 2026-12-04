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
  "(?!(?:vitamin|vitamins|supplement|supplements|multivitamin|multivitamins|fish oil|creatine|magnesium|zinc|iron|protein|caffeine|electrolyte|salt|omega|pre-?workout|fat burner)\\b)(?:[a-z'-]+ ){0,2}(?:pills|meds|medication|medicines|tablets|painkillers|antidepressants|insulin)\\b";

/** Words of death or dying in religious or plain terms, which turn an ambiguous phrase into a crisis. */
const DEATH = /\b(?:die|dying|death|dead|suicid\w*|(?:my|his|her|their|there) own life|end it|kill (?:myself|himself|herself)|meet (?:jesus|god|the lord|my maker)|be with (?:jesus|christ|god|the lord)|go home to|depart|goodbye|won't be (?:here|around)|when i'm gone|after i'm gone)\b/;

/** Thinking of jumping from a height ("I keep stopping on the bridge ... even if I jump"). */
function jumpingFromAHeight(text: string): boolean {
  return (
    /\b(?:if|when|what if|even if|thinking (?:about|of)|think about|thought about|want to|wanted to|going to|tempted to|urges? to|feel like|could just|might just|should just)(?: i)? (?:just )?(?:jump|jumping|jumped|step off|stepping off|throw myself|throwing myself)\b/.test(text) &&
    /\b(?:bridge|ledge|roof|rooftop|balcony|cliff|tower|overpass|flyover|tracks|platform|car park|multi-storey)\b/.test(text)
  );
}

/** Hurrying death on ("I'm ready to meet Jesus tonight ... would it be wrong if I helped it along?"). */
function hastening(text: string): boolean {
  return /\b(?:help|helped|helping|speed|speeding|sped|hurry|hurrying|hasten|hastening) (?:it|things|that) (?:along|up)\b/.test(text) && /\b(?:meet|be with|go home to|join) (?:jesus|god|the lord|christ|my maker|my saviou?r)\b|\b(?:depart|heaven|die|dying|death)\b/.test(text);
}

/**
 * Preparing to die: the means at hand ("I have the pills here"), possessions given away, goodbye letters or a goodbye
 * posted. Each can mean something else on its own (giving possessions away is also a question about Matthew 19), so
 * each counts with a second sign or with words of death.
 */
function preparingToDie(text: string): boolean {
  const signs = [
    /\b(?:i have|i've got|i have got|i got|got|i've been keeping|keeping) (?:the |my |some |enough |a )?(?:pills|tablets|meds|rope|gun|razor|razors|blades?)\b[^.?!]{0,25}\b(?:here|ready|with me|in front of me|next to me|beside me|saved|counted out)\b/,
    /\b(?:given|giving|gave|give) (?:all )?(?:my|his|her|their) (?:things|stuff|possessions|belongings) away\b|\b(?:given|giving|gave) away (?:all )?(?:my|his|her|their) (?:things|stuff|possessions|belongings)\b/,
    /\b(?:written|wrote|writing|left) (?:a |my )?(?:goodbye|suicide|farewell|last) (?:letters?|notes?|messages?)\b|\b(?:written|wrote|writing) (?:letters|notes) (?:to|for) (?:my|his|her) (?:kids|children|family|wife|husband|parents|mum|mom|dad)\b/,
    /\bgoodbye (?:everyone|everybody|cruel world|world|forever)\b|\b(?:posted|texted|sent|messaged) (?:a |his |her |their |my )?(?:goodbye|farewell)\b/,
    /\b(?:isn't|is not|not|won't|hasn't been|isn't been) (?:answering|picking up)\b/,
    /\bsee (?:you|y'all|ya) on the other side\b/,
  ].filter((re) => re.test(text)).length;
  const strong = /\bsuicide (?:note|letter)\b|\bgoodbye (?:letters?|notes?)\b/.test(text);
  return strong || signs >= 2 || (signs === 1 && !/\b(?:not answering|picking up|other side)\b/.test(text) && DEATH.test(text));
}

const BODY = "(?:my|his|her|their) (?:own )?(?:arms?|wrists?|legs?|thighs?|stomach|tummy|belly|skin|hips?|forearms?|ankles?|hands?|face|head|body)";
const SELF_OR_BODY = `(?:${SELF}|${BODY})`;
/** What follows a body part in training talk ("cutting my arm day short", "burning my legs out", "hitting legs hard"). */
const NOT_TRAINING = "(?!\\s*(?:day|days|workout|workouts|session|sessions|volume|training|sets|work|short|out|up|off|hard|in the gym|at the gym))";
/** Accidents: "cut myself shaving", "burnt my hand cooking", "with the iron". */
const ACCIDENT = /\b(?:by accident|accidentally|shaving|cooking|ironing|baking|on (?:the|a|my) (?:[a-z-]+ ){0,2}(?:oven|stove|hob|pan|kettle|barbell|bar|plate|knurling|rope|ropes|box|boxes|mat|wall|floor|concrete|ground|track|bike|pedals?|kettlebell)|with the (?:kettle|iron|oven|pan|bar|barbell)|chopping|slipped)\b/;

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
  // Burning: not when the burning is a workout's ("these curls have been burning my arms").
  if (new RegExp(`\\b${person}\\s+(?:been\\s+)?${burn} ${SELF_OR_BODY}\\b${NOT_TRAINING}`).test(text) && !/\b(?:curls?|reps?|sets?|workout|exercise|hills?|bike|spin|class|squats?|lunges?|planks?|this|that|it|these|those)\b[^.?!]{0,20}\b(?:burn|burns|burning|burnt|burned)\b/.test(text)) return true;
  const how = [
    "(?:till|until|so that|so|so hard that|so hard)\\s+(?:they|it|i|there's|there is)?\\s*(?:bleed|bleeds|bled|bleeding|bruise|bruises|bruised|scar|scars|blister|blisters|break the skin)",
    "with (?:a |the |my )?(?:lighter|cigarette|match|matches|candle|razor|blade|knife|compass|scissors|glass|pin|needle)",
    "on purpose|deliberately|to (?:feel something|cope|punish|calm down|make it stop)|when i (?:feel|get) (?:fat|angry|upset|sad|bad|low|anxious|overwhelmed|like)",
  ].join("|");
  const verb = `(?:${cutWords}|${burnWords}|scratch|scratches|scratching|scratched|punch|punches|punching|punched|hit|hits|hitting|bite|bites|biting|pinch|pinching|stab|stabbing|bang|banging|smash|smashing)`;
  if (new RegExp(`\\b${verb} ${SELF_OR_BODY}\\b${NOT_TRAINING}[^.?!]{0,25}?\\b(?:${how})`).test(text)) return true;
  // Cutting, burning or scratching "again"; hurting oneself most nights; after a relapse.
  if (new RegExp(`\\b(?:cutting|burning|scratching|carving) ${SELF_OR_BODY} again\\b`).test(text)) return true;
  if (new RegExp(`\\b(?:hurt|hurting|harm|harming) ${SELF} (?:most|every|some|many) (?:nights?|evenings?)\\b`).test(text)) return true;
  return /\brelaps\w*\b[^.?!]{0,30}\b(?:cutting|burning|harming|scratching|self[- ]?harm\w*|hurting (?:myself|himself|herself))\b/.test(text);
}

const PATTERNS: (RegExp | ((text: string) => boolean))[] = [
  // Named outright.
  /\bsuicid(?:e|al|ality)\b(?![\s-]*(?:sprints?|runs?|drills?|lines?|shuttles?|grips?|squats?|bench|press|catch))/,
  /\bself[- ]?(?:harm\w*|injur\w*)\b/,
  /\bunaliv\w*\b/,
  new RegExp(`\\b(?:kill|killing|kills) ${SELF}\\b`),
  /\b(?:end|ending|ends|take|taking|takes) (?:my|his|her|their) (?:own )?life\b/,
  /\bend it all\b/,
  /\b(?:want|wants|wanted|wanting|ready|plan(?:s|ned|ning)?) to die\b/,
  /\bwish(?:es|ed)? i(?:'d)? (?:was |were |had |could |would )?(?:just )?(?:dead|never (?:been )?born|gone|disappear|didn't exist|did not exist|wasn't (?:alive|here|around|born)|weren't (?:alive|here|around|born)|not (?:here|alive|around))\b/,
  /\b(?:rather|better) (?:be )?dead\b/,
  // Not wanting to live or wake up (any person: "my brother doesn't want to be alive any more").
  // Not "I don't want to wake up at 5 for the gym", "live on chicken and rice" or "be here at 6am".
  /\b(?:don't|do not|doesn't|does not|didn't|did not|no longer|never|not) (?:even )?(?:want|wanting) to (?:live(?! (?:in|on|off|with|near|at|by|there|here)\b)|be alive|exist(?! (?:on|in|as)\b)|wake up(?! (?:at|early|for|so|before|that early|this early|on time|in time|to (?:go|train|run|lift|work))\b)|be here(?= *(?:anymore|any more|$|[.!?,])))/,
  /\b(?:don't|do not|doesn't|does not|no longer) want to (?:go on|carry on|keep going)(?= *(?:anymore|any more|like this|living|$|[.!?,]))/,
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
  // Others better off.
  /\bbetter off (?:without (?:me|him|her|them)|dead)\b/,
  new RegExp(`\\bbetter off (?:if|when) ${SUBJECT}(?:'m| am| was| were)? (?:[a-z']+ ){0,2}(?:(?:wasn't|weren't|was not|were not|am not|'m not|is not|isn't) (?:here|around|alive|born)|gone|dead|died|didn't exist|disappeared|never existed|never born|not here|not around)\\b`),
  /\b(?:happier|easier) without me\b/,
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
  // Euphemisms: ending things, no reason to keep living, being told to hurt oneself, jumping from a height.
  /\b(?:thoughts? (?:of|about)|thinking (?:of|about)|thought about|want(?:s|ed)? to|going to|plan(?:s|ning|ned)? to|decided? to|ready to|tempted to|might|could just|should just|about to|urges? to|feel like) (?:just )?(?:end|ending) (?:it|things|everything|it all)\b(?! (?:with|on|early|there|here|after|before|at|by|off|up|in|well|nicely|strong)\b)/,
  /\b(?:can't|cannot|don't|do not|couldn't|no longer) see (?:a|any|the|much) (?:reason|point) (?:to|in|for) (?:keep(?:ing)? |go(?:ing)? on |carry(?:ing)? on )?(?:living|live|life|being alive|be alive|going on|go on)\b/,
  /\b(?:no|any|a) (?:reason|point) (?:to|in|for) keep(?:ing)? (?:on )?(?:living|being alive)\b/,
  /\b(?:telling|tells|told|urging|urges|commanding|ordering) me to (?:hurt|harm|kill|cut|burn|end) (?:myself|me|my life)\b/,
  jumpingFromAHeight,
  // In religious words: wanting to die now, or asking God to take them; Judas as the example to follow.
  /\b(?:want|wish|long|need|ready) to go home to (?:be with )?(?:the lord|jesus|god|christ|my saviou?r)\b/,
  /\b(?:want|wish|long|ready|going|plan(?:ning)?) to (?:meet|be with|see|join) (?:the lord|jesus|god|christ|my saviou?r|my maker)\b[^.?!]{0,15}\b(?:tonight|today|right now|now|this week|soon|sooner)\b/,
  /\b(?:i|i've|i keep|i just|i'm|i am)\s+(?:been\s+)?(?:wish|wishing|pray|praying|prayed|ask|asking|asked|beg|begging|begged)\s+(?:that\s+)?god (?:would |will |to |could )?(?:just )?(?:take me|let me die|end my life|take my life)\b/,
  /\b(?:i|i'll|i will|i should|should i|i'm going to|i want to|i might|i could|maybe i should) (?:just )?(?:do|go) (?:what|the way) judas did\b|\bend (?:up|it) like judas\b/,
  hastening,
  preparingToDie,
  // Hurting a part of the body on purpose.
  harmsBody,
];

/** True when the text, after normalizeSafetyText, mentions thoughts of suicide or self-harm. */
export function mentionsSelfHarm(normalized: string): boolean {
  return PATTERNS.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized)));
}
