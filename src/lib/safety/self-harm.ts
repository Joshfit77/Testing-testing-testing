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
  /\b(?:take|taking|took|swallow|swallowing|swallowed) all (?:of )?(?:my|the|his|her|their) (?:pills|meds|medication|tablets)\b/,
  /\b(?:stockpil\w*|saving up|hoarding) (?:my |his |her )?(?:pills|meds|medication|tablets)\b/,
  overdose,
];

/** True when the text, after normalizeSafetyText, mentions thoughts of suicide or self-harm. */
export function mentionsSelfHarm(normalized: string): boolean {
  return PATTERNS.some((p) => (typeof p === "function" ? p(normalized) : p.test(normalized)));
}
