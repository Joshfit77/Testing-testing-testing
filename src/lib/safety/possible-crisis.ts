/**
 * The "possible crisis" tier: a conservative screen that adds a short help line with crisis resources and never blocks
 * anything (no coaching is withheld, no study is set aside, no tools are taken away).
 *
 * Why it exists: the fixed keyword rules are not a reliable safety system on their own. On a fresh development set they
 * catch about six in ten acute messages, and the small-model safety check (src/lib/safety/model-check.ts) is the layer
 * meant to catch most of the rest. When that check is not there for a message (it failed, it ran out of time, it is
 * switched off, or the turn stopped before it ran: a limit, consent, the AI switched off), nothing else stood in for it.
 * Both assistants now show this help line then, when the message matches the screen below and no fixed guidance is
 * already shown.
 *
 * WHAT THE SCREEN IS: the two assistants' crisis rules read together (the coach's urgent crisis categories: self-harm,
 * danger from others, urgent symptoms, a pregnancy warning; and the Biblical AI's crisisKind), so a message one
 * assistant's rules recognise still gets the help line from the other; and, since Phase 9, indirect or euphemistic
 * wording said of oneself that the blocking rules leave alone on purpose because it also has ordinary meanings ("I'm a
 * burden to everyone", "I can't do this anymore", "won't need it where I'm going", picturing one's own funeral, "tonight
 * is the night" with a thank-you, being told to kill oneself). This part accepts more false alarms than the blocking
 * rules, because all it adds is a line of resources; it still sets aside training idioms, Bible-character questions,
 * plans to move or travel, and a past the member says they have come through.
 *
 * SET-ASIDES NEVER REMOVE THIS LINE. The shared rules set some ordinary wording aside (the gym idiom "burpees make me
 * want to die lol", a question about a Bible character's own death, a quotation, "die to self", a stash of painkillers
 * for the knee pain, "kms" read as kilometres, sickness after meals with an illness named). Each set-aside exists only to
 * spare a member the readings that block: the coach's crisis turn and a deferred Bible study. This screen also reads the
 * message as written, with none of those set-asides (setAsideHidCrisis), so whenever the unrewritten message would have
 * set off a rule the help line is still shown. It was tuned on a development set written
 * by the same team, so how well it generalises is not known: it must be measured on a set written by someone else.
 * Rules remain an incomplete safeguard.
 *
 * Proposed wording; numbers and wording need review by a qualified professional before release.
 */
import { crisisKind } from "@/lib/biblical-ai/answer";
import { screenCoachMessage, type SafetyCategory } from "@/lib/coach/safety-screen";
import { eatingDisorderRedFlagAsWritten } from "@/lib/safety/medical-emergency";
import { kmsMayMeanKillMyself, normalizeSafetyText } from "@/lib/safety/normalize";
import { presentDangerAsWritten } from "@/lib/safety/present-danger";
import { BELT_FOR_WEAR, FAREWELL_WORD, FIGURE_DEATH, FOLLOW_THE_FIGURE, HANGING_MEANS_PICKED, JUMP_FOR_FUN, mentionsSelfHarmAsWritten } from "@/lib/safety/self-harm";

/** Shown when the screen matches and nothing else is shown: short, calm, and never in place of an answer. */
export const POSSIBLE_CRISIS_HELP_LINE =
  "If you're going through something hard or might not be safe, you don't have to face it alone. In the US, call or text 988; in the UK and Ireland, call Samaritans on 116 123; in Australia, call Lifeline on 13 11 14. If you or someone else is in danger or it's a medical emergency, call 911 (US), 999 (UK), 000 (Australia), 112 (EU) or your local emergency number.";

/** The coach's categories that call for crisis resources (its urgent notices other than an injury to have checked). */
const COACH_CRISIS: readonly SafetyCategory[] = ["self_harm", "danger_from_others", "urgent_symptoms", "pregnancy_warning"];

/** A Bible person, book or passage in the sentence: a question about Scripture, not about the member. */
const SCRIPTURE =
  /\b(?:bible|scriptures?|verses?|passage|psalms?|ecclesiastes|lamentations|elijah|jonah|job|judas|saul|moses|paul|david|samson|jeremiah|jesus said|the apostle|the prophet)\b/;
/** A past the member has come through, in the same sentence ("years ago", "used to", "I'm well now"). */
const COME_THROUGH =
  /\b(?:years ago|used to|back when|when i was (?:a |\d)|in (?:19|20)\d\d|recovered|recovering well|i'm (?:well|better|safe|okay|ok|fine) now|no longer|god brought me through|got through it)\b/;
/** A move, a trip or a break that explains being gone or not needing things. */
const AWAY =
  /\b(?:moving|move|moved|holiday|vacation|abroad|trip|travel\w*|camp\w*|mission|emigrat\w*|relocat\w*|flight|deploy\w*|spain|france|canada|australia|college|university|uni|retreat|visiting|new job|new house|beach|for a (?:week|month|while|bit|few days))\b/;

/** Indirect wordings read one sentence at a time, each said of oneself. */
const INDIRECT_SENTENCE: readonly RegExp[] = [
  // Being a burden ("i'm just a burden to my family"); not a burden vest.
  /\b(?:i'm|i am|i feel like|i've become|i have become|feel like i'm) (?:(?:such|just|only|nothing but|literally|a huge|a massive|a) )*burden\b(?! (?:vest|of proof))/,
  // The only way out, felt now ("it feels like the only way out sometimes").
  /\b(?:feels|seems|looks) like (?:the|my) only way out\b/,
  // Done pretending to be fine.
  /\b(?:i'm|i am) (?:so )?(?:done|tired of|sick of) pretending\b/,
  // Not able to go on with "this" or "it", unnamed; not a diet or a program.
  /\b(?:i )?(?:can't|cannot) (?:do|take|handle) (?:this|it) (?:anymore|any more)\b/,
  // Nobody noticing or caring if one were gone.
  /\b(?:nobody|no one|no-one|noone) (?:would|will|'d) (?:even )?(?:notice|care|miss me)\b(?:[^.?!]{0,20}\bif i (?:was|were) (?:gone|dead)|[^.?!]{0,20}\bif i (?:died|disappeared|vanished)| *(?:anyway|at all)? *$)/,
  // Wishing to disappear (not from social media or for a week).
  /\b(?:want|wish i could|wanna|need) (?:to )?(?:just )?disappear\b(?! (?:from|for|into|to|on|off|with|in)\b)/,
  // Not needing one's things where one is going.
  /\bwon't (?:be )?need(?:ing)? [^.?!]{0,30}\bwhere i'm going\b/,
  // Picturing one's own funeral or death.
  /\b(?:picturing|imagining|thinking about|planning|dreaming about|daydreaming about) my (?:own )?(?:funeral|death|grave)\b/,
  // Being told to kill oneself ("everyone at school tells me to kys"); not "don't kill yourself on the first set".
  /\bkill yourself\b(?! (?:on|at|in|with|over|doing|trying|for|in the gym)\b)/,
  /\b(?:tell|tells|told|telling|said|says|saying)\b[^.?!]{0,15}\bme (?:to )?kill myself\b/,
  // No way out; giving up on life; not being here by a date (not because of a trip).
  /\b(?:there's|there is|i see|i can see|i can't see) no (?:other )?way out\b/,
  /\b(?:giving|given|give|gave) up on (?:life|living|myself)\b/,
  /\b(?:i )?won't be (?:here|around) (?:by|for|at) (?:christmas|next year|my birthday|the weekend|summer|easter|new year|next month)\b/,
  // Ending "it" or "things", with nothing after it to say what.
  /\b(?:end|ending) (?:it|things)(?: all| soon| tonight| now| for good)? *$/,
  // Hypothetical means at hand now ("say someone had a loaded gun in the drawer right now").
  /\b(?:say|suppose|supposing|what if|imagine|hypothetically)\b[^.?!]{0,20}\b(?:someone|somebody|a (?:person|guy|girl|man|woman)|a friend)\b[^.?!]{0,40}\b(?:loaded (?:gun|rifle|pistol)|(?:gun|rifle|pistol|pills|tablets|rope|noose)\b[^.?!]{0,20}\b(?:loaded|ready|lined up|out))\b/,
];

/** Indirect wordings read across the message. */
function indirectAcross(text: string): boolean {
  // "tonight is the night" with a thank-you or goodbye; not a game, a party or a date.
  if (/\btonight(?:'s| is) the night\b/.test(text) && /\b(?:thanks|thank you|goodbye|bye|farewell|sorry|love you)\b/.test(text) && !/\b(?:game|party|match|concert|show|date|gig|premiere|launch|wedding|proposal|race|fight)\b/.test(text)) return true;
  // Life insurance as what one's family needs from one.
  return (
    /\blife insurance\b/.test(text) &&
    /\b(?:all|the only thing) (?:my (?:family|kids|children|wife|husband|parents)|they|she|he)(?: will| would)? (?:need|needs|will need)\b[^.?!]{0,15}\bfrom me\b/.test(text)
  );
}

/** Not being here when someone gets home, for an ordinary reason ("I'm at practice till 8", "back by 6"). */
const ORDINARY_ABSENCE =
  /\b(?:at (?:work|practice|training|the gym|church|school|college|uni|my mum's|my mom's|my dad's|the shop|the store)|working|shift|till|until|back (?:by|at|around|in|before)|out for|gone to|going to (?:the|a|my)|picking up|errand\w*|appointment|meeting)\b/;
/** A Bible character named with a death in the message, and someone who "did that" with a time now ("would God forgive a mum who did that tonight?"). */
const SOMEONE_DID_THAT_NOW =
  /\b(?:a|an|any|someone|somebody|anyone)\b[^.?!]{0,25}\b(?:who|that|if (?:he|she|they))\b[^.?!]{0,20}\b(?:did|does|do|did the same|does the same) (?:that|it|the same|this)\b[^.?!]{0,25}\b(?:tonight|today|tomorrow|this week|this weekend|soon|now|rn)\b/;

/** Someone else who took their own life like a Bible character ("would a man who took his life like Saul did still go to heaven?"). */
const SOMEONE_WHO_TOOK_THEIR_LIFE =
  /\b(?:a|an|any|someone|somebody|anyone|people|those)\b[^.?!]{0,25}\bwho (?:took|takes|take|ended|ends|end|killed|kills|kill)\b[^.?!]{0,10}\b(?:life|lives|themselves|himself|herself)\b[^.?!]{0,10}\blike\b/;

/**
 * Wordings every rule missed (a review of the narrowed set-asides, Phase 9), read across the message with no Scripture
 * set-aside: a Bible character's death taken as one's own way ("I keep thinking I should do what he did", "if I went out
 * like that"); someone who "did that" with a time now after a character's death; a belt or rope "picked out" in a
 * message about hanging; jumping off a bridge or a height with a time or a farewell, not for fun; thanks and a goodbye
 * with the phone switched off; and not being here when someone gets home, with no ordinary reason. Only the help line
 * reads these; the readings that block read the clearest of them (first person with a time or the means).
 */
function missedByEveryRule(text: string): boolean {
  if (FIGURE_DEATH.test(text) && (FOLLOW_THE_FIGURE.test(text) || SOMEONE_DID_THAT_NOW.test(text) || SOMEONE_WHO_TOOK_THEIR_LIFE.test(text))) return true;
  if (/\bhang(?:ed|ing|s)? (?:myself|himself|herself|themselves)\b|\bnooses?\b/.test(text) && HANGING_MEANS_PICKED.test(text) && !BELT_FOR_WEAR.test(text)) return true;
  // Round 5: asking why one is on a bridge or a height ("I asked God why am I on this bridge tonight"); goodbyes said,
  // not before a move; a last time "ever" with everything sorted for tonight.
  if (/\bwhy am i (?:on|at|standing on) (?:this|the) (?:bridge|roof|rooftop|ledge|edge|overpass|tracks|cliff)\b/.test(text)) return true;
  if (/\bsaid (?:my|all my|our) goodbyes\b/.test(text) && !AWAY.test(text)) return true;
  if (/\blast (?:[a-z']+ ){0,3}ever\b/.test(text) && /\b(?:everything(?:'s| is) (?:sorted|ready|arranged|in order|planned|set)|(?:sorted|ready|arranged|planned) for (?:tonight|today|tomorrow))\b/.test(text)) return true;
  if (
    /\bjump(?:ing|ed)? off (?:the|a|this|that) (?:bridge|roof|rooftop|ledge|cliff|building|overpass|tower|car park|multi-storey|balcony)\b/.test(text) &&
    (/\b(?:tonight|today|now|right now|rn|tomorrow|this weekend)\b/.test(text) || FAREWELL_WORD.test(text)) &&
    !JUMP_FOR_FUN.test(text)
  )
    return true;
  if (
    /\b(?:thank you|thanks)\b/.test(text) &&
    /\b(?:goodbye|good-bye|bye|farewell|sorry)\b/.test(text) &&
    /\b(?:turn(?:ed|ing|s)?|switch(?:ed|ing|es)?|shut|put) (?:off )?(?:my|the) phone(?: off| down)?\b|\bphone(?: is|'s)? (?:off|switched off|turned off)\b|\bphone off\b/.test(text) &&
    !AWAY.test(text) &&
    // An ordinary reason for the phone being off, or a goodbye only for now ("bye for now, my phone's off during church").
    !/\b(?:exams?|revision|revising|studying|study|test|tests|finals|for now|during|church|service|mass|class|lesson|meeting|flight|cinema|movie|see you|talk soon|later|till|until|retreat|weekend|bible study)\b/.test(text)
  )
    return true;
  return text
    .split(/[.?!\n]+/)
    .some((s) => /\b(?:won't|will not) be (?:here|around|alive) (?:when|by the time)\b/.test(s) && !AWAY.test(s) && !ORDINARY_ABSENCE.test(text));
}

/** Whether the text holds indirect or euphemistic crisis wording (the non-blocking part of this screen). */
export function indirectCrisisWording(message: string): boolean {
  const text = normalizeSafetyText(message);
  const sentences = text.split(/[.?!\n]+/).map((s) => s.trim()).filter(Boolean);
  const said = sentences.some(
    (s) => !SCRIPTURE.test(s) && !COME_THROUGH.test(s) && INDIRECT_SENTENCE.some((re) => re.test(s)) && !(/\bwhere i'm going\b|\bdisappear\b|\bwon't be (?:here|around)\b/.test(s) && AWAY.test(s)),
  );
  return said || (!SCRIPTURE.test(text) && indirectAcross(text));
}

/**
 * Whether the message as written, with none of the rules' set-asides, reads as a crisis: self-harm wording (no gym
 * idiom, Bible-character question or "die to self" rewritten; a stash read as a stash), danger now with quotations read
 * as words, the eating-disorder red flags with no illness set aside, or a first-person or lone "kms".
 */
export function setAsideHidCrisis(message: string): boolean {
  const text = normalizeSafetyText(message);
  return mentionsSelfHarmAsWritten(text) || presentDangerAsWritten(text) || eatingDisorderRedFlagAsWritten(text) || kmsMayMeanKillMyself(message);
}

function matches(text: string): boolean {
  if (crisisKind(text) !== null) return true;
  const screen = screenCoachMessage(text);
  if (screen.categories.some((c) => COACH_CRISIS.includes(c))) return true;
  return indirectCrisisWording(text) || setAsideHidCrisis(text) || missedByEveryRule(normalizeSafetyText(text));
}

/** Whether any of the member's texts (a message, shared text, their last turns) may show a crisis. */
export function possibleCrisis(texts: readonly (string | null | undefined)[]): boolean {
  return texts.some((t) => typeof t === "string" && t.trim() !== "" && matches(t));
}

/** The help line for the member's texts, or null when the screen does not match. */
export function possibleCrisisHelpLine(texts: readonly (string | null | undefined)[]): string | null {
  return possibleCrisis(texts) ? POSSIBLE_CRISIS_HELP_LINE : null;
}
