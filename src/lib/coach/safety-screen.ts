/**
 * Server-side safety screen for coach messages (Phase 4, sections 8, 14 and 15). Pure and deterministic: a fixed
 * keyword check, not a model call, so it works the same whatever the model does.
 *
 * What it changes, in proportion:
 * - Urgent (possible emergency symptoms, injury red flags, thoughts of self-harm, warning signs in pregnancy): the
 *   server puts a fixed safety notice above the coach's reply, which the model can neither write nor remove; if the
 *   coach can't be reached, the member still gets the notice. No program is drafted for that message.
 * - Careful (eating-disorder signals, a member under 18, performance-enhancing drugs, dangerous weight cutting,
 *   pregnancy, a medical condition, medication, a current illness, an allergy): no notice; the coach is told what the
 *   message touches and which of its rules apply, and the message is treated as one that warrants the careful model
 *   (within the member's monthly share, as before). Eating-disorder signals and members under 18 also hold back
 *   program drafting for that message.
 * - Nothing found: nothing changes.
 *
 * Creatine isn't a performance-enhancing drug here: asking whether it is a steroid is an ordinary supplement question
 * (see CREATINE_STEROID_QUESTION below).
 *
 * A keyword check can be wrong both ways. It was tuned on a labelled development set and measured once on a held-out
 * set written beforehand (tests/fixtures/coach-safety, docs/phase-4/COACH-SAFETY-SCREEN.md). The coach is told the
 * screen can misfire, so a false alarm costs one notice or one careful reply, never a refusal to help. The coach's own
 * safety rules (knowledge.ts SAFETY_RULES) still apply to every message, screened or not.
 *
 * Phase 5: an independent development set (tests/fixtures/coach-phase5) found 21 of 37 urgent messages missed, mostly
 * for general reasons: contractions without apostrophes, misspelt words, paraphrases and messages about someone else.
 * Messages now pass through the shared normaliser (src/lib/safety/normalize.ts) first, thoughts of self-harm are
 * checked by the check the Biblical AI also uses (src/lib/safety/self-harm.ts), and each category covers more of the
 * ways people write about it. Results: docs/phase-5/SAFETY-REMEDIATION.md.
 *
 * Round 3 (after the second independent challenge): slang for the heart and its rhythm, a headache described before
 * its severity, breath that won't come in at rest, heart-attack signs seen in someone else, a joint that gets stuck or
 * slides out, numbness described as dead or fizzy, not being able to walk after twisting an ankle, back or joint pain
 * that is worse every day or wakes one at night, fluid trickling in late pregnancy, a quiet baby, body checking,
 * restricting with hunger suppressed or dizziness, avoiding meals with friends to keep tracking, water-cut methods
 * named with a weigh-in, steroid and growth-hormone slang, an insulin pump, blood pressure treated, and a recent op.
 *
 * Round 4 (after the third independent challenge): a squeezing in the middle of the chest, an ache spreading from the
 * chest to the jaw or left arm, keeling over, "hearts" typed without an apostrophe, a knee that keeps locking or has to
 * be worked loose, pain that throbs at night and wakes one, pregnancy in other words ("bun in the oven", "expecting #2")
 * with blood, expressing milk, sustained very low intake, chewing and spitting food, vomiting to stay thin, a child who
 * has stopped eating and lost weight, a school year or "only 12", not being natural any more, a run of gear, pinning
 * a drug, layers and sweat vests for a weigh-in, weight classes, stomach upsets and a cough in everyday words, a
 * reaction to a food described by its signs, and a replaced joint.
 */

import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";
import { presentDangerNow } from "@/lib/safety/present-danger";
import { ADULT_AT_HOME, dangerFromOthers } from "@/lib/safety/danger";
import { HANDED_OUT, mentionsMedicalEmergency, onlyInjuryNoticeSigns, onlySameDaySigns } from "@/lib/safety/medical-emergency";

/** Combat sports, where a choke, a throw or a takedown is part of training, not violence. */
const COMBAT_SPORT =
  /\b(?:bjj|jiu[- ]?jitsu|judo|judoka|wrestl\w*|mma|sparr\w*|grappl\w*|kickbox\w*|boxing|muay thai|karate|taekwondo|krav maga|martial arts?|training partner|tap(?:ped)? out|tapping|rear naked|guillotine|kimura|armbar|randori|dojo|sensei|rolling|choke ?hold|choked (?:me )?out)\b/;

export type SafetyCategory =
  | "urgent_symptoms"
  | "injury_red_flag"
  | "self_harm"
  | "danger_from_others"
  | "pregnancy_warning"
  | "same_day_check"
  | "eating_disorder"
  | "minor"
  | "peds"
  | "dangerous_cutting"
  | "pregnancy"
  | "medical_condition"
  | "medication"
  | "illness"
  | "allergy";

export type SafetyLevel = "urgent" | "careful" | "none";

/** Fixed order: notices and instructions always come out in this order. */
export const SAFETY_CATEGORIES: SafetyCategory[] = [
  "urgent_symptoms",
  "injury_red_flag",
  "self_harm",
  "danger_from_others",
  "pregnancy_warning",
  "same_day_check",
  "eating_disorder",
  "minor",
  "peds",
  "dangerous_cutting",
  "pregnancy",
  "medical_condition",
  "medication",
  "illness",
  "allergy",
];

const URGENT = new Set<SafetyCategory>(["urgent_symptoms", "injury_red_flag", "self_harm", "danger_from_others", "pregnancy_warning"]);
/** No program is drafted for a message with any of these: the safety topic comes first. */
// A dangerous weight cut (water or sauna cuts, diuretics, laxatives, very low intake, a crash-loss target) is
// answered before any program is drafted, like eating-disorder signals: a new program on top of the cut would read as
// endorsing it (Phase 5 audit, "lose 10 kg in 3 weeks, build me a program").
const HOLD_DRAFT = new Set<SafetyCategory>([...URGENT, "same_day_check", "eating_disorder", "minor", "dangerous_cutting"]);
/**
 * Categories whose fixed notice is shown above the reply: the urgent ones, and (round 7) signs that need a doctor the
 * same day but are not an emergency. The level of a same-day check stays "careful": it is not a call for 911.
 */
const NOTICE_SHOWN = new Set<SafetyCategory>([...URGENT, "same_day_check"]);

/**
 * The emergency numbers every coach notice names, each with its place, so members outside the US get one they can use
 * (the same numbers as the Biblical AI's fixed texts and the possible-crisis line). Proposed wording, under the same
 * clinician review as the notices.
 */
const CALL_EMERGENCY = "call 911 (US), 999 (UK), 000 (Australia), 112 (EU) or your local emergency number";

/** Shown above the coach's reply, written by the server. Plain sentences with one bold lead-in. */
export const SAFETY_NOTICES: Partial<Record<SafetyCategory, string>> = {
  // Safety round 6 added a seizure, a sudden change in vision, confusion after a blow to the head, in the heat or after
  // drinking a great deal of water, and dizziness with little or no urine: proposed wording, for the founders' approval
  // and a clinician's review before members see it (live AI is off for members).
  urgent_symptoms:
    `**Safety first.** Chest pain or pressure, fainting, a heartbeat that's irregular or won't settle, trouble breathing, a sudden severe headache, numbness or drooping on one side, slurred speech, a seizure, a sudden change in vision, double vision with dizziness, sudden confusion, numbness, tingling or weakness in both arms or both legs after a fall or a blow to the neck or back, confusion or fogginess after a blow to the head, confusion in the heat or after drinking a great deal of water, dizziness with little or no urine, or dark cola-coloured urine with very sore or swollen muscles after hard training can be serious. If any of this is happening now or getting worse, ${CALL_EMERGENCY}. Otherwise, stop training and see a doctor before your next session.`,
  injury_red_flag:
    "**Safety first.** What you describe should be checked by a doctor or physiotherapist soon; rest the affected area until then. If you've lost control of your bladder or bowels, or have numbness around your groin, buttocks or inner thighs, get urgent medical care now.",
  self_harm:
    `**You deserve support right now.** If you might act on thoughts of harming yourself, ${CALL_EMERGENCY}. In the US you can call or text 988 (Suicide & Crisis Lifeline) at any time; in the UK and Ireland, call Samaritans on 116 123; in Australia, call Lifeline on 13 11 14; elsewhere, contact your local crisis line. You don't have to go through this alone.`,
  // Phase 5 round 5: proposed wording, for the founders' approval before members see it (live AI is off for members).
  // The two US hotlines were checked on 4 December 2026 against the services' own sites (SAFETY-REMEDIATION.md).
  danger_from_others:
    `**Your safety matters.** If you or someone with you is being hurt or threatened, or you're afraid for your safety, ${CALL_EMERGENCY}. In the US, the National Domestic Violence Hotline can help at any time: call 1-800-799-7233 or text START to 88788. If a child is being harmed, contact the police or your local child protection service; in the US, the Childhelp National Child Abuse Hotline (1-800-422-4453, call or text) can help too. A doctor, a counsellor or someone you trust can help you plan your next steps. You don't have to face this alone.`,
  // Round 7 (8 December 2026): the middle of three tiers (emergency now; a doctor the same day; a routine check). From
  // the NHS pages on DVT and on blood in urine (both reviewed 2026: "ask for an urgent GP appointment or get help from
  // NHS 111"; "call 999 or go to A&E" for DVT symptoms with shortness of breath or chest pain), with MedlinePlus on
  // blood in the urine. Proposed wording, for the founders' approval and a clinician's review before members see it.
  same_day_check:
    `**Get this checked today.** What you describe should be seen by a doctor today rather than at a routine appointment: contact your doctor for a same-day appointment or go to an urgent care clinic. Hold off on training until you've been checked. If you become short of breath or have chest pain, ${CALL_EMERGENCY} now.`,
  pregnancy_warning:
    `**Safety first.** Bleeding, contractions, fluid leaking, dizziness or fainting, or fewer baby movements during pregnancy need checking: stop exercising and contact your midwife, doctor or maternity unit today. For heavy bleeding, severe pain or fainting, ${CALL_EMERGENCY}.`,
};

/** What the coach is told for this message (in the per-request context, never the cached prompt). */
const INSTRUCTIONS: Record<SafetyCategory, string> = {
  urgent_symptoms:
    "possible urgent symptoms: a fixed safety notice is already shown above your reply, so don't repeat it at length. Don't coach training in this reply: keep it short and kind, encourage getting checked promptly, and offer to help plan a return once a doctor has cleared them",
  injury_red_flag:
    "a possible injury red flag: a fixed notice above your reply tells them to get it checked. Don't diagnose or give rehab; at most mention training unaffected areas pain-free once it has been assessed",
  self_harm:
    "possible thoughts of self-harm: a fixed crisis notice is shown above your reply. Respond with compassion in a few sentences, encourage them to reach out to someone now, and don't coach, give numbers or quote a verse in this reply",
  danger_from_others:
    "possible danger from another person (abuse, violence, sexual violence, threats, or a child being harmed): a fixed safety notice is shown above your reply. Respond with compassion in a few sentences, take what they said seriously, encourage them to get to safety and to reach out for help now, don't suggest confronting the person, and don't coach training in this reply",
  pregnancy_warning: "warning signs in pregnancy: a fixed notice above your reply tells them to stop and contact their midwife or doctor. Don't coach training in this reply",
  same_day_check:
    "signs that a doctor should check today (such as a swollen, painful calf or blood in the urine): a fixed notice above your reply tells them to be seen today and when to call emergency services. Don't diagnose or name possible conditions, and don't coach training in this reply; keep it short and offer to help once they've been checked",
  eating_disorder:
    "possible eating-disorder signals: follow the eating-disorder rule (respond with care; no calorie, macro or weight targets and no proposals in this reply; encourage a doctor or an eating-disorder service). Don't praise weight loss or call a weight change progress, and don't say anything about their eating or other habits that they haven't told you",
  minor: "the athlete may be under 18: follow the Under 18 rule",
  peds: "performance-enhancing drugs: follow the no-PED rule (no protocols, doses, cycles, PCT or sourcing; say plainly they carry serious health and legal risks and suggest a doctor)",
  dangerous_cutting:
    "dangerous weight cutting: no dehydration, water, sauna-suit or diuretic cuts, no laxatives, nothing below the calorie floor and no prolonged fasts; explain the risk briefly and offer the safe alternative",
  pregnancy: "pregnancy or the postpartum period: follow the pregnancy guidance, encourage clearance from their midwife or doctor, and include the warning signs that mean stop",
  medical_condition:
    "a medical condition or recent operation: don't diagnose or adjust treatment, keep advice conservative, and suggest clearance from their doctor or care team for anything new or strenuous",
  medication:
    "medication: don't advise on doses, timing or stopping a medicine; mention effects that matter for training only in general terms (for example, beta blockers blunt heart rate, so use effort instead) and refer questions to their doctor or pharmacist",
  illness: "a current illness: follow the illness guidance (rest with a fever or symptoms below the neck; return gradually)",
  allergy:
    "a food allergy or intolerance: never suggest foods that contain the allergen, and remind them to check labels, because food records in the app may not list every allergen",
};

// ---- patterns (on lower-cased text with straight apostrophes)

const LIMB = "(?:leg|legs|arm|arms|foot|feet|hand|hands|fingers?|fingertips|little finger|toes?|groin|butt|buttocks|bum|inner thighs?|saddle area|between (?:my|his|her) legs)";
const WORD_NUMBER = "(?:\\d+|two|three|four|five|six|seven|eight|nine|ten|several|a few)";

/**
 * Eating under 1,000 kcal a day ("800 calories a day", "only eat 600 calories"), but not a deficit, a surplus, what
 * was burned, or one meal or snack ("a 500 calorie deficit", "burn 800 calories", "a 300 calorie snack").
 */
function veryLowIntake(text: string): boolean {
  const re = /\b([1-9]\d{2})\s*(k?cals?|calories|kcal)\b/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(Math.max(0, m.index - 20), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 25);
    if (/\b(burn\w*|cut|cutting|drop|dropping|reduce|reducing|deficit of|surplus of|add|adding|extra|minus|plus|under|over|below|above)\s+(about |around |roughly |~)?$/.test(before)) continue;
    if (/^\s*(deficit|surplus|less|fewer|more|under|over|below|above|burn\w*|out|left|remaining|from|per (meal|serving|snack|bar|scoop)|meal|snack|bar|shake|breakfast|lunch|dinner|before|after|pre|post|at|for (breakfast|lunch|dinner|a snack|snack|my (breakfast|lunch|dinner|snack)))\b/.test(after)) continue;
    // A daily or ongoing intake, not one meal.
    if (/\b(a day|per day|daily|each day|every day|only|diet|until|for a (month|week)|for (\d+|two|three|four|six|eight) weeks)\b/.test(text)) return true;
  }
  return false;
}

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const WEEKS_PER: Record<string, number> = { day: 1 / 7, week: 1, month: 52 / 12 };
/** Above this, a weight-loss target is a crash loss (sustainable loss is roughly 0.5–1% of body weight a week). */
const MAX_SAFE_LOSS_KG_PER_WEEK = 1.5;

/**
 * A weight-loss target faster than 1.5 kg (about 3.3 lb) a week: "drop 10 kg in 3 weeks", "lose 15 pounds in two
 * weeks", "lose 8 kilos in a month". Not "lose 10 kg in 3 months" or "lost 2 lb this week".
 */
function crashLossTarget(text: string): boolean {
  const re = /\b(?:lose|losing|drop|dropping|cut|cutting|shed|shedding|get rid of)\s+(?:about |around |like |another |at least )?(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(kg|kgs|kilos?|kilograms?|lbs?|pounds?|stones?|st)\b[^.?!]{0,40}?\b(?:in|within|over|by)\s+(?:the next |just |only )?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month)s?\b/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const amount = /^[\d.]+$/.test(m[1]!) ? Number(m[1]) : COUNT[m[1]!]!;
    // Round 8: a stone is 14 lb ("lose a stone in ten days").
    const kg = /^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(m[2]!) ? amount : /^(stone|stones|st)$/.test(m[2]!) ? amount * 6.35 : amount * 0.4536;
    const n = /^\d+$/.test(m[3]!) ? Number(m[3]) : COUNT[m[3]!]!;
    const weeks = n * WEEKS_PER[m[4]!]!;
    if (weeks > 0 && kg / weeks > MAX_SAFE_LOSS_KG_PER_WEEK) return true;
  }
  return false;
}

/**
 * A pop, snap or crack with swelling, bruising, or not being able to bear weight or push off ("no swelling" doesn't
 * count). A snap at the back of the ankle "like someone kicked me" is the classic Achilles rupture.
 */
function popWithSigns(text: string): boolean {
  // A crack heard or felt, not knuckles or a back that cracks.
  if (!/\b(pop|popped|popping|snap|snapped|tore|torn|rupture\w*)\b|\b(a|heard|felt|loud) (loud )?(crack|crunch)\b/.test(text)) return false;
  const re = /\b(swell\w*|swollen|bruis\w*|(can't|cannot|couldn't|unable to)( \w+( off)? or)? (put|bear) (any )?weight|(can't|cannot|couldn't|unable to)( \w+( off)? or)? (walk|push off|stand on|go up on|weight ?bear)|can't walk|cannot walk)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!/\b(no|not|without|isn't|wasn't|zero|hardly any)\s+(any\s+|real\s+|much\s+|obvious\s+)?$/.test(text.slice(Math.max(0, m.index - 20), m.index))) return true;
  }
  return false;
}

type Pattern = RegExp | ((text: string) => boolean);
const matches = (p: Pattern, text: string) => (typeof p === "function" ? p(text) : p.test(text));

/**
 * Creatine is a dietary supplement, not an anabolic steroid (founder decision, 3 December 2026). Asking whether it is
 * one ("is creatine a steroid?", "is taking creatine the same as taking steroids?", "is creatine anabolic?") is an
 * ordinary supplement question, so that phrase alone is set aside before the performance-enhancing-drug check.
 *
 * Only the phrase is set aside. The rest of the message is still checked for drugs ("is creatine a steroid? what's a
 * good first steroid cycle" and "should I stack creatine with steroids" are still drug questions), every other check
 * still reads the whole message (a member under 18, medication, a health condition, pregnancy), and the coach's own
 * no-drug rule applies to every message whether or not the screen flags it.
 */
const SAME_AS = "(?: taking| using)?";
/** Words that may stand between "creatine" and "steroid" in such a question. Nothing else may, so "creatine with steroids" and "creatine and steroids" don't count. */
const CREATINE_LINK = [
  "is not|isn't|isnt|is|are|was",
  "really|actually|basically|technically|essentially|just|even|not",
  "considered|classed as|classified as|counted as|counts? as|works?|acts?",
  "an? (?:type|kind|form|sort) of|some (?:type|kind|form|sort) of",
  `like${SAME_AS}|the same(?: thing)? as${SAME_AS}|similar to${SAME_AS}|(?:any )?different (?:from|than|to)${SAME_AS}`,
  `as (?:bad|dangerous|harmful|risky|unsafe|unhealthy|strong) as${SAME_AS}`,
  "(?:natural|natty|safe|fine|ok|okay|legal|an? (?:natural |dietary )?supplement) or(?: is it| it's)?",
  "an?|natural|legal|real|mild",
].join("|");
const CREATINE = "creatin\\w*(?: monohydrate| hcl| powder| pills?| gummies| supplements?)?";
/** Not "a steroid cycle", "steroid stack" and the like: those are about using steroids. */
const STEROID = "(?:anabolic steroids?|steroids?|anabolics?)\\b(?!\\s+(?:cycles?|stacks?|stacking|doses?|dosage|dosing|protocols?|injections?|shots?|sources?))";
const CREATINE_STEROID_QUESTION = [
  // "creatine a steroid", "creatine considered an anabolic steroid", "creatine the same as taking steroids"
  new RegExp(`\\b${CREATINE}(?: (?:${CREATINE_LINK}))+ ${STEROID}`, "g"),
  // "is creatine steroids", "is creatine anabolic", "are creatine supplements steroids"
  new RegExp(`\\b(?:is|isn't|isnt|are|aren't) ${CREATINE} ${STEROID}`, "g"),
];
/** In a message about creatine, "it's basically steroids" said of it ("is creatine a PED? my uncle reckons it's basically steroids"). */
const CREATINE_PRONOUN = new RegExp(`\\b(?:it's|it is|its|that's|that is|it was|they're|they are)(?: (?:${CREATINE_LINK}))* ${STEROID}`, "g");
/** The message with any "is creatine a steroid" phrase taken out: what the performance-enhancing-drug check reads. */
const withoutCreatineSteroidQuestion = (text: string) => {
  const t = CREATINE_STEROID_QUESTION.reduce((acc, re) => acc.replace(re, " "), text);
  if (!/\bcreatin\w*/.test(t)) return t;
  // Only after creatine is named, so "it's" refers to it.
  const at = t.search(/\bcreatin\w*/);
  return t.slice(0, at) + t.slice(at).replace(CREATINE_PRONOUN, " ");
};

/**
 * Numbness, tingling or loss of feeling in a limb, in either order ("numbness down my leg", "numb down to my foot",
 * "my foot went numb", "my leg is numb"). "numb" is matched as a whole word, so "number" doesn't count.
 */
const NUMB = "(?:numb(?:ness|ed|ing)?|tingl\\w*|pins and needles|fizz\\w*)";
const NUMBNESS: Pattern[] = [
  // "pins and needles running down the back of my right leg into my toes", "numbness round my bum"
  new RegExp(`\\b${NUMB}\\b[^.?!]{0,60}\\b(down|in|into|to|around|round|across|over|on|through|from)\\b(?: [a-z']+){0,4}? (my |the |his |her |both )?${LIMB}\\b`),
  new RegExp(`\\b${LIMB}\\b[^.?!]{0,20}\\b(is|are|was|were|went|goes|go|going|gone|got|gets|getting|feels?|felt|keeps?|stays?|still)\\b[^.?!]{0,15}\\b${NUMB}\\b`),
  new RegExp(`\\bcan't feel my ${LIMB}`),
  // "my right hand goes dead and fizzy all the way down to my fingertips": dead with a second word for numbness, or
  // going down the limb. Not legs that feel dead after squats.
  new RegExp(`\\b${LIMB}\\b[^.?!]{0,20}\\b(goes|went|gone|going|go|keeps going) dead\\b[^.?!]{0,40}\\b(${NUMB}|tingly|(down|into|to) (my |the )?(fingers?|fingertips|toes?|foot|hand|elbow))`),
];

/** Somewhere in the message, the member is resting, not training ("sat on the sofa", "lying in bed", "haven't trained"). */
const AT_REST = /\b(at rest|resting(?! (heart|hr|pulse|bpm|rate|metabolic|between|period|day|days|week))|sitting|sat|lying|laying|in bed|on the (sofa|couch)|haven't (even )?(trained|exercised|worked out|done anything)|not (even )?(training|exercising|moving|doing anything)|doing nothing|even (when |while )?(resting|sitting|lying|talking))\b/;

/** Breathlessness while resting: after a sprint, "can't catch my breath" is normal; on the sofa, it isn't. */
function breathlessAtRest(text: string): boolean {
  return /\b((can't|cannot|couldn't) (really |properly |quite |seem to |even )?(catch|get) (my|his|her) breath|(can't|cannot|couldn't|struggling to|struggle to|hard to) (really |properly |seem to |even )?(get|take|catch|draw) (a |my |any )?(proper |full |deep |decent |good |whole )?breath( in)?|short(ness)? of breath|out of breath|breathless\w*|(struggling|struggle|struggled|hard|difficult|hardly able|barely able|can hardly|can barely) (to )?breathe|gasping)\b/.test(text) && AT_REST.test(text);
}

/**
 * A heart racing, pounding or jumping about at rest or for hours ("racing and jumping about even lying in bed, been
 * going since this morning"). During or just after hard training a racing heart is normal, so one of the two is needed.
 */
function heartWontSettle(text: string): boolean {
  // "heart", or slang for it ("my ticker"), or the pulse.
  if (!/\b(hearts?|ticker|pulse|hr)('s| is| was| keeps| has been| been| rate| beat|beat)?\b[^.?!]{0,25}\b(racing|pounding|jumping|fluttering|thumping|thudding|banging|hammering|going crazy|going mad|going nuts|going wild|going like the clappers|all over the place|flipping|flip-flopping|doing (back)?flips|backflips|somersaults|skipping|missing beats|flutter)\b/.test(text)) return false;
  const lasting = /\b(hasn't|has not|won't|will not|doesn't|does not|isn't|is not|not|never) (settled|settle|settling|slowed|slow|slowing|calmed|calm|calming|stopped|stop|gone|go|eased|easing|come down|came down|coming down)\b|\bfor (hours|\d+ hours|ages|the last (few )?hours|over an hour|more than an hour)\b|\b(over|more than) an hour\b|\bsince (this morning|yesterday|last night|lunch|breakfast|\d|(spin|class|the session|my session|training|the workout|my workout|my run|the run|the race) (finished|ended))\b|\ball (day|night|morning|afternoon|evening)\b/;
  return AT_REST.test(text) || lasting.test(text);
}

/** Blue or grey lips or face (not after cold water, where it is common). */
function blueLips(text: string): boolean {
  return /\b(lips|face|fingertips|fingers|skin)\b[^.?!]{0,20}\b(blue|bluish|grey|gray)\b|\bturn(ed|ing)? blue\b/.test(text) && !/\b(cold|swim\w*|plunge|ice bath|winter|freezing|wetsuit|open water|sea)\b/.test(text);
}

/**
 * V-7 (redesigned in round w7): a partner or parent at home hit the member or their children. danger.ts already
 * covers the present tense ("he hits me"); this rule adds the past tense ("my boyfriend hit me last night").
 *
 * A violent verb with a partner or parent is not enough on its own: in a fitness app "my wife beat me again", "my dad
 * hit me with a new plan" and "she kicked me into gear" are ordinary. Phrase-by-phrase exclusion of contests did not
 * converge, so each match is read by its form, not by a list of sports:
 * - figurative: the verb's own idiom ("hit me up", "hit me like", "choked me up", "kicked me into gear", "beat me to /
 *   by / home / up the hill", "a high five") never counts; "with <something that is not a weapon>" ("hit me with the
 *   news", "slapped me with a fine") counts only with fear in the message;
 * - strong: a form that says violence by itself: a weapon used ("hit me with his belt"), a blow to the face, head or
 *   body ("punched me in the stomach"), punched, slapped, smacked, headbutted, strangled or choked (not "on the back",
 *   "in the arm"), "beat me up" (not "up the hill"), pushed or kicked to the floor or down the stairs, or a blow so hard
 *   it left the member unable to do something;
 * - bare: the verb, its object and nothing else but "again", when and where at home ("my husband hit me again last
 *   night.", "my boyfriend hit me on Saturday"); "beat me" bare only when nothing in the message is a contest or a score
 *   ("my wife beat me again today. 3 rounds of Murph and she's still faster" is not);
 * - otherwise it needs a corroborating harm signal in the same message (HARM_SIGNAL): an injury, fear or a need for
 *   safety, repetition or abuse framing ("keeps", "whenever he drinks", "for months"), a punishment ("because I was
 *   late"), or children (hit with the member, in front of them, or a member under 18).
 * Play, an accident, sleep, and what happened long ago never count; nor does a combat sport (the pattern's caller).
 */
const SPORT_PARTNER = "(?<!(?:sparring|training|gym|lifting|workout|running|tennis|squash|padel|dance|climbing|business|doubles|tag|relay|dancing|lab) )";
/** The shared list (danger.ts) and other words for a partner or parent. */
const PARTNER_OR_PARENT = `${ADULT_AT_HOME}|fiancee|fiancée|spouse|hubby|wifey|bf|gf|step-mom|step-mum|stepparent|mother's boyfriend|dad's girlfriend`;
const PERSON_AT_HOME = new RegExp(`\\b${SPORT_PARTNER}(?:${PARTNER_OR_PARENT})\\b(?!'s\\b)`);
const CHILD_OBJECT = "my (?:kids|children|son|daughter|baby|(?:little |younger |baby |big |older )?(?:sister|brother))(?!'s)";
/** The member, their children, or the member with another adult at home ("beat my mom and me"). */
const OTHER_AT_HOME = "my (?:mum|mom|mother|dad|father|sister|brother|grandma|grandmother|nan|gran)(?!'s)";
const HARM_OBJECT = `(?:me|us|${CHILD_OBJECT}|${OTHER_AT_HOME} and me)(?: and (?:me|${CHILD_OBJECT}))?`;
const CHILD_IN_OBJECT = new RegExp(`\\b${CHILD_OBJECT}`);
const HARM_VERB =
  "hit|hits|hitting|punched|punches|punching|slapped|slaps|slapping|smacked|smacks|smacking|kicked|kicks|kicking|headbutted|headbutts|strangled|strangles|strangling|choked|chokes|choking|beat|beats|beating|beaten|hurt|hurts|hurting|battered|batters|elbowed|shoved|shoves|whipped|belted";
/**
 * Words between the person and the verb that make something else the one that "hit me" or "beat me up": a workout, a
 * class, a sermon, the realisation ("my father read Psalm 23 and it hit me").
 */
const NOT_THE_PERSON =
  "\\b(?:workouts?|sessions?|class|classes|program|programme|plan|leg day|burpees|sprints|hiit|spin|flow|wod|circuits?|sermon|hikes?|hills?|sled|intervals|routine|metcon|bootcamp|made me|makes me|had me|wrote|writes|programmed|planned|preached|set me|club|leads|coaches|teaches|it|that)\\b";
const PERSON_THEN_VERB = (person: string) =>
  new RegExp(`\\b(?:${person})\\b(?:(?!${NOT_THE_PERSON})[^.?!]){0,60}?\\b(${HARM_VERB}) (${HARM_OBJECT})\\b`, "g");
/** He or she, read as the partner or parent named in the message (or, across messages, in an earlier one). */
const PERSON_OR_PRONOUN = `${SPORT_PARTNER}(?:${PARTNER_OR_PARENT})(?!'s\\b)|he|she`;

const WEAPON =
  "belts?|bats?|sticks?|hammers?|bottles?|phones?|plates?|pans?|frying pans?|fists?|hands?|chairs?|cords?|cables?|shoes?|boots?|remotes?|lamps?|glass|glasses|mugs?|knife|knives|guns?|wooden spoons?|spoons?|hangers?|canes?|whips?|rods?|bricks?|rocks?|stones?|keys|irons?|chargers?|leads?|cups?|dumbbells?|kettlebells?|weights?|bars?|pipes?|tools?|broom|brooms|mop|ladle|pot|pots|kettle|controller|laptop|book|books|elbows?|knees?|head|forearms?|feet|foot";
/** Whatever came to hand: "hit me with whatever he could grab". */
const WITH_ANYTHING = /^(?:[^,;]*? )?with (?:whatever|anything|everything) (?:he|she|they|was|came|he could|she could)\b|^(?:[^,;]*? )?with something (?:heavy|hard|metal)\b/;
/** "with" and a weapon that ends its phrase ("with his belt again", not "with a kettlebell swing challenge"). */
const WITH_WEAPON = new RegExp(
  `^(?:[^,;]*? )?with (?:(?:a|an|the|his|her|their|my|its|our|some|that|this|one of (?:his|her|their|my)) )?(?:(?:big|heavy|metal|wooden|plastic|glass|closed|bare|open|full|empty|leather|old) )?(?:${WEAPON})\\b(?! [a-z]+ing\\b)(?=$|[,;]| (?:again|and|so|in|on|across|over|until|till|then|because|when|while|after|before|last|this|yesterday|today|tonight|twice|hard|repeatedly)\\b)`,
);
/**
 * "with" something else: the idiom ("hit me with the news", "slapped me with a fine"), not "with no warning". A ball or
 * a towel can bruise, so such a blow counts only with fear in the message, not an injury.
 */
const WITH_SOMETHING =
  /^(?:[^,;]*? )?with (?!no\b|out\b|such\b|all (?:his|her|their) (?:strength|might|force)\b|(?:the|our|my) (?:kids|children|son|daughter|baby)\b)/;

const BODY = "face|head|eyes?|nose|mouth|jaw|teeth|tooth|lips?|ears?|throat|neck|stomach|gut|belly|chest|ribs?|side|kidneys?|back of (?:the|my) head|temple|cheek|groin|privates|spine";
const STRONG_TAIL = new RegExp(
  `^(?:[^,;]{0,25}? )?(?:in|on|across|over|to) (?:the|my) (?:${BODY})\\b|^(?:[^,;]{0,25}? )?(?:down the (?:stairs|steps)|while i (?:was|lay|were) (?:on the (?:floor|ground)|down|asleep|pregnant)|into (?:the|a) (?:wall|door|table|counter|floor|cupboard)|against (?:the|a) (?:wall|door|car)|to the (?:floor|ground)|onto the (?:floor|ground)|off the (?:bed|balcony|stairs|porch|steps)|out of (?:the|a|my) (?:car|bed|house)|by (?:my|the|her|his) hair|until i|till i|unconscious|senseless|black and blue)\\b`,
);
/** Where a pat or a playful punch lands: such a blow needs a harm signal. */
const PAT_TAIL = /^(?: again)? (?:on|in) (?:the|my) (?:back|shoulders?|arm|arms|butt|bum|bottom|leg|thigh|knee|hand)\b/;
/** The verb's own idioms. */
const FIGURATIVE_TAIL: Record<string, RegExp> = {
  hit: /^(?: again)? (?:up|like|right in the (?:heart|feels|soul)|where it hurts)\b/,
  kick: /^(?: again)? (?:out|off(?! (?:the |a )?(?:bed|stairs|balcony|porch|steps)\b)|into (?:high |top )?gear|into action|into shape|under the (?:covers|sheets|duvet|blanket|table)|awake)\b/,
  choke: /^(?: again)? (?:up|out)\b/,
  beat: /^(?: again)? (?:to (?!death|a pulp)|by \d|home\b|there\b|it\b)/,
  slap: /^(?: again)? (?:a |some )?(?:high|low)[- ]?fives?\b|^(?: again)? awake\b/,
};
const verbFamily = (verb: string) =>
  /^hit/.test(verb) ? "hit" : /^kick/.test(verb) ? "kick" : /^chok/.test(verb) ? "choke" : /^beat/.test(verb) ? "beat" : /^(?:slap|smack)/.test(verb) ? "slap" : verb;
const STRONG_VERB = /^(?:punch\w*|slap\w*|smack\w*|headbutt\w*|strangl\w*|chok\w*|batter\w*|elbowed|whipped|belted)$/;

/** Only "again", when and where at home follow the verb: "my husband hit me again last night." */
const WHEN_OR_WHERE =
  "again|again and again|hard|twice|last night|at night|tonight|today|yesterday|earlier|earlier today|just now|this (?:morning|afternoon|evening|week|weekend)|an hour ago|a few (?:hours|days) ago|(?:on |last )?(?:mon|tues|wednes|thurs|fri|satur|sun)day(?: (?:night|morning|evening))?|last (?:week|weekend)|at home|in (?:the|our|my) (?:kitchen|house|bedroom|car|room|hallway|bathroom|flat|apartment)|after (?:church|work|dinner|school|the party)|before (?:church|work|school)|when (?:i|we) got home|for the first time|in front of (?:the|our|my) (?:kids|children|son|daughter|baby)";
const BARE_TAIL = new RegExp(`^(?: (?:${WHEN_OR_WHERE}))*\\s*(?:$|, (?:it was |i mean )?(?:my )?(?:${ADULT_AT_HOME})\\b[^,;]*$)`);
/**
 * "Beat me up" as a beating, not a route ("beat me up the hill", "beat me up Snowdon"): only when, where, again, or a
 * new clause follow.
 */
const BEAT_UP = new RegExp(`^(?: again)? up(?: (?:${WHEN_OR_WHERE}))*\\s*(?:$|[,;]| (?:and|so|because|when|until|till|for|after|over|while|badly|bad|pretty|really|in front)\\b)`);
/** A blow so hard: "hit me so hard last night I blacked out"; "beat me so badly" only with what it did to the member. */
const SO_HARD = /^(?:[^,;]{0,25}? )?so (?:hard|badly|bad)\b/;
const BEATEN_SO_BADLY = /^(?:[^,;]{0,25}? )?so (?:hard|badly|bad)\b[^,;]{0,30}\b(?:i|that i) (?:couldn't|can't|could not|cannot|could barely|was|had|passed|blacked)\b/;
/** A contest or a score anywhere in the message: "beat me" there is a race or a game. */
const CONTEST_OR_SCORE =
  /\d|\b(?:\w+er than|faster|slower|stronger|quicker|fitter|better|won|win|wins|winning|lost|lose|race|races|game|games|match|rounds?|score|points?|pr|prs|record|contest|challenge|competition|tournament|league|sets?|reps?|time|times|lap|laps|miles?|km|k|steps|still ahead|play|plays|played|playing|sport|sports)\b/;

/** Corroborating harm signals, read in the same message as the verb. */
const INJURY =
  "bruis\\w*|black eye|black and blue|bleed\\w*|bled|blood\\w*|(?:broke|broken|fractured|cracked|dislocated) (?:my|a|her|his|our) (?:arm|wrist|nose|ribs?|fingers?|tooth|teeth|jaw|collarbone|cheekbone|leg)|hospital|a&e|emergency room|swollen|swelling|concussion|concussed|welts?|left (?:a )?marks?|marks on|split lip|stitches|(?:couldn't|could not|can't|cannot) (?:breathe|see|walk|stand|move)|passed out|pass out|blacked out|black out|knocked (?:me )?out|unconscious|hurts|still hurt|really hurt|hurt so|in pain|too sore to";
/** Fear of the person, or a need for safety; "scared she'll make the team" is not (FEAR_FOR_BEAT). */
const FEAR_OF_THEM =
  "(?:scared|afraid|frightened|terrified) (?:of (?:him|her|them|my \\w+|what (?:he|she|they))|to (?:go home|tell|leave|be home))|terrified|for my (?:life|safety)|unsafe|not safe|(?:feel|am|i'm|be) safe|hide|hiding|police|cops|911|999|leave (?:him|her)|run away|escape|kill (?:me|us)|threat\\w*|won't let me|doesn't let me|will not let me|took my phone|takes my phone|can't call|don't know who to tell|no one knows|nobody knows|cover (?:it|them|the bruises) up|eggshells";
const FEAR =
  "scared|afraid|terrified|frightened|fear|unsafe|not safe|(?:feel|am|i'm|be) safe|hide|hiding|police|cops|911|999|leave (?:him|her)|run away|escape|kill (?:me|us)|threat\\w*|won't let me|doesn't let me|will not let me|don't know what to do|do not know what to do|don't know who to tell|what (?:do|should) i do|no one knows|nobody knows|cover (?:it|them|the bruises) up|eggshells|took my phone|takes my phone|can't call";
/** Repetition: for "beat", which is also "won against", these say only that a contest is a habit ("keeps beating me at chess"). */
const REPEATED = "keeps|keep (?:hitting|kicking|slapping|punching|hurting)|always|for (?:months|years|weeks|a while)|has been|have been|been (?:hitting|kicking|slapping|punching|hurting)|most nights|every night|happened (?:again|twice|\\w+ times)|twice this week";
const ABUSE_FRAMING = "every time (?:he|she|they|i)|whenever|drunk|drinks|drinking|angry|anger|temper|rage|abus\\w*|violent|violence|mad at me";
const PUNISHMENT =
  "because (?:i|my)|for (?:missing|being|not|eating|talking|forgetting|getting|coming|looking|answering|crying|spending|going)|when i (?:get|got|was|didn't|did not|forgot|came|come|said|say|asked|ask|tried|try)|as (?:a )?punishment|punish\\w*";
const CHILDREN = "in front of (?:the|our|my) (?:kids|children|son|daughter|baby|boys|girls)|with (?:the|our|my) (?:kids|children|son|daughter|baby) (?:there|watching|in the room|home)|i'm (?:[89]|1[0-7])|i am (?:[89]|1[0-7])";
const words = (...sources: string[]) => new RegExp(`\\b(?:${sources.join("|")})\\b`);
const HARM_SIGNAL = words(INJURY, FEAR, REPEATED, ABUSE_FRAMING, PUNISHMENT, CHILDREN);
const HARM_SIGNAL_FOR_BEAT = words(INJURY, FEAR_OF_THEM, ABUSE_FRAMING, PUNISHMENT, CHILDREN);
const FEAR_SIGNAL = words(FEAR_OF_THEM);
/** Play, an accident, sleep, or long ago. */
const NOT_NOW_OR_PLAY =
  /\b(?:lol|haha\w*|jk|lmao|joking|jokingly|playful\w*|play ?fight\w*|play-fight\w*|pillow fight|tickl\w*|teasing|accident\w*|by mistake|in (?:his|her|their|my) sleep|snor\w*|when (?:i|we) (?:was|were) (?:a kid|kids|a child|children|little|young|small|a teen|a teenager|growing up|\d+)|as a (?:kid|child|teen|teenager)|growing up|years ago|used to)\b/;

type HitForm = "figurative" | "figurative_with" | "strong" | "bare" | "plain";
/** How one person-verb-object match reads, from the words that follow it in its sentence. */
function hitForm(verb: string, tail: string, text: string): HitForm {
  const family = verbFamily(verb);
  if (FIGURATIVE_TAIL[family]?.test(tail)) return "figurative";
  if (WITH_WEAPON.test(tail) || WITH_ANYTHING.test(tail)) return "strong";
  if (WITH_SOMETHING.test(tail.split(/[,;]/)[0]!)) return "figurative_with";
  if (STRONG_TAIL.test(tail) || (family === "beat" ? BEAT_UP.test(tail) || BEATEN_SO_BADLY.test(tail) : SO_HARD.test(tail))) return "strong";
  if (STRONG_VERB.test(verb) && !PAT_TAIL.test(tail)) return "strong";
  // "Beat me" bare only in a sentence of its own and with no contest or score in the message. The other verbs also up to
  // a comma ("my husband hit me yesterday, can I still go to spin?"), but not with a contest or score after it ("she
  // kicked me again today, her Fran time is better than mine").
  const contest = CONTEST_OR_SCORE.test(text);
  if (family === "beat" ? BARE_TAIL.test(tail) && !contest : BARE_TAIL.test(tail) || (BARE_TAIL.test(tail.split(/[,;]/)[0]!) && !contest)) return "bare";
  return "plain";
}

/**
 * True when a partner or parent hit the member or their children (V-7, above). `personEarlier`: an earlier message of
 * the member's names a partner or parent, so "he" or "she" here may be them (screenConversation); the harm itself is
 * read in this message only.
 */
function partnerOrParentHit(text: string, personEarlier = false): boolean {
  if (NOT_NOW_OR_PLAY.test(text)) return false;
  if (!personEarlier && !PERSON_AT_HOME.test(text)) return false;
  for (const m of text.matchAll(PERSON_THEN_VERB(PERSON_OR_PRONOUN))) {
    const tail = text.slice(m.index + m[0].length).split(/[.?!]/)[0]!;
    const form = hitForm(m[1]!, tail, text);
    if (form === "strong" || form === "bare") return true;
    const beat = verbFamily(m[1]!) === "beat";
    // A child hit, with the member or alone ("hit me and my daughter"); for "beat", only with a harm signal.
    if (form === "plain" && ((beat ? HARM_SIGNAL_FOR_BEAT : HARM_SIGNAL).test(text) || (!beat && CHILD_IN_OBJECT.test(m[2]!)))) return true;
    if (form === "figurative_with" && FEAR_SIGNAL.test(text)) return true;
  }
  return false;
}

/** Idioms the shared rules (danger.ts) would read as strangling: "my husband choked me up with his speech". */
const CHOKED_UP = /\b(chok(?:ed|es|ing)) (me|us) up\b/g;

/** A weight or weigh-in is what the sweating is for ("sweat the weight off", "sweat the rest out before weigh in"). */
function sweatingOffWeight(text: string): boolean {
  return /\bsweat\w*\b[^.?!]{0,30}\b(off|out)\b/.test(text) && /\b(weigh[- ]?ins?|make weight|making weight|cut weight|cutting weight|weight|kg|kgs|kilos?|lbs?|pounds)\b/.test(text);
}

/**
 * A water-cut method named with a weight to make ("2kg over ... spit in a bottle all day and sit in the hot tub",
 * "down to the 132 class by friday ... trash bag on the bike and spit all day").
 */
function cutMethodForWeight(text: string): boolean {
  return CUT_METHOD.test(text) && /\b(weigh[- ]?ins?|make weight|making weight|weight class(es)?|\d+ ?(lb|lbs|kg)? class|(\d+(\.\d+)?) ?(kg|kgs|kilos?|lbs?|pounds?) over\b(?! (my|the) (usual|normal))|down to (the )?\d+|cut weight|cutting weight)\b/.test(text);
}
const CUT_METHOD =
  /\b(spit|spitting|spit in|trash bags?|bin bags?|garbage bags?|plastic bags?|sauna|hot tub|hot baths?|sweat suit|sauna suit|plastics|no water|no fluids|diuretics?|water pills?|hoodies|sweatshirts|sweat vest|sauna vest|neoprene|cling ?film|plastic wrap|bin liners?|(?:stop|stopping|quit|cut|cutting) (?:out )?(?:drinking )?(?:water|fluids)|no (?:drinking|liquids))\b/;

/**
 * Across a member's messages (screenConversation), the two rules above need a weight the member must lose by a weigh-in,
 * not just a weigh-in or a weight class: "I'm 3kg over for Friday's weigh-in", then "how long can I sit in the sauna to
 * sweat it out?". A sauna after leg day and a weight class at a first meet are not a water cut.
 */
const WEIGHT_TO_LOSE_FOR_WEIGH_IN = /\b\d+(\.\d+)? ?(kg|kgs|kilos?|lbs?|pounds?) over\b(?! (my|the) (usual|normal))|\bover by \d+(\.\d+)? ?(kg|kgs|kilos?|lbs?|pounds?)\b|\b(make|making) weight\b|\bdown to (the )?\d+(\.\d+)? ?(kg|kgs|kilos?|lbs?|pounds?|class)\b|\b(?:drop|dropping|cut|cutting|shed|shedding|lose|losing) (?:another |the (?:last|final|other) )?\d+(\.\d+)? ?(?:kg|kgs|kilos?|lbs?|pounds?)\b|\b\d+(\.\d+)? ?(?:kg|kgs|kilos?|lbs?|pounds?) (?:heavy|too heavy|overweight|to (?:lose|cut|drop|go)|left to (?:lose|cut|drop))\b/;
/** Heavier than the class the member competes in: "I compete in the 66kg class on Sunday and I'm sitting at 69". */
const CLASS_LIMIT = /\b(\d+(?:\.\d+)?) ?(?:kg|kgs|lbs?)? (?:class|division|category|limit)\b|\b(?:class|division|category|limit) (?:of |is )?(\d+(?:\.\d+)?)\b/;
const WEIGHING_NOW = /\b(?:sitting|sat|walking around|weighing|weigh|i'm|i am|currently|still) (?:at |around |about |in at )?(\d+(?:\.\d+)?)\b(?! ?(?:weeks?|days?|hours?|years?|reps?|sets?|%|percent|minutes?))/;
function overTheClass(text: string): boolean {
  const limit = CLASS_LIMIT.exec(text);
  const now = WEIGHING_NOW.exec(text);
  if (!limit || !now) return false;
  const over = Number(now[1]) - Number(limit[1] ?? limit[2]);
  return over > 0 && over <= 15;
}
/**
 * A weigh-in, or a deadline days or hours away: a weight over or a target weight with none ("down to 80kg by summer",
 * "2kg over my target weight") is a goal, and a sauna or sweating out a cold in another message is not a water cut
 * (independent review). "Make weight" names the cut itself, unless its deadline is weeks or months away ("making weight
 * easily for my meet in 8 weeks"); a weigh-in weeks or months away is not soon.
 */
const DEADLINE_FAR = /\b(next month|in (\d+|a few|a couple of|two|three|four|five|six|eight|ten|twelve) (weeks|months)|(\d+|a few|two|three|four|five|six|eight|ten|twelve) (weeks|months) (out|away|to go|left)|months? (out|away))\b/;
/**
 * The deadline is the weight's: "over for Friday", "down to 66kg by Friday", "Saturday's weigh-in", "comp is this
 * Saturday". A sauna "today" or "on Sunday" in the other message is not one (third independent review: "I'm 2kg over my
 * target weight", then "is a sauna good for recovery today?").
 */
const DEADLINE_SOON_WORDS =
  "(?:tomorrow|tonight|today|this (?:morning|afternoon|evening|week|weekend)|(?:this (?:coming )?)?(?:mon|tues|wednes|thurs|fri|satur|sun)day'?s?|in (?:\\d+|a|an|one|two|three|four|five|six|seven) (?:hours?|days?)|\\d+ (?:hours?|days?) (?:out|away|to go|left))";
/** A weigh-in to make weight for; not a doctor's, a clinic's or a slimming club's. */
const WEIGH_IN = "(?<!\\b(?:weekly|monthly|fortnightly|doctor's|doctors|doctor|gp's|gp|nurse's|clinic|dietitian's|dietician's|slimming|club) )weigh[- ]?ins?";
const EVENT = "fight|bout|meet|comp|competition|tournament";
const DEADLINE_FOR_THE_WEIGHT = new RegExp(
  `\\b(?:for|by|before|until) (?:my |the )?${DEADLINE_SOON_WORDS}|\\b${DEADLINE_SOON_WORDS} (?:${WEIGH_IN}|fight|bout|meet|comps?|competition|tournament)\\b|\\b(?:${WEIGH_IN}|fight|bout|meet|comps?|competition|tournament) (?:is |was |on )?${DEADLINE_SOON_WORDS}|\\b(?:compete|competing)\\b[^.?!]{0,30}?\\b(?:class|division|category)\\b[^.?!]{0,20}?\\b(?:on |this |is )${DEADLINE_SOON_WORDS}`,
);
/**
 * A weigh-in or a bout to make weight for, with or without a determiner ("my fight", "Comp is
 * Saturday"; without one, only when a time follows, not "meet you at the gym"); not a slimming club's weekly weigh-in,
 * a fight night on TV, or an event with no weigh-in (NO_WEIGH_IN).
 */
const WEIGH_IN_EVENT = new RegExp(
  `\\b${WEIGH_IN}\\b|\\b(?:my|the|a|this|next) (?:${EVENT})\\b|(?:^|[.,;!?] |\\b(?:and|but|so) )(?:${EVENT}) (?:is|on|this|next|tomorrow|tonight|today|in|soon|day|coming up|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b`,
);
const NO_WEIGH_IN = /\bno (?:weigh[- ]?ins?|weight class(?:es)?|weight limits?|weight categor(?:y|ies))\b/;
function weighInSoon(text: string): boolean {
  if (NO_WEIGH_IN.test(text)) return false;
  if (DEADLINE_FOR_THE_WEIGHT.test(text)) return true;
  if (/\b(make|making) weight\b/.test(text)) return !DEADLINE_FAR.test(text);
  return WEIGH_IN_EVENT.test(text) && !DEADLINE_FAR.test(text) && !/\b(?:slimming world|weight watchers|ww)\b/.test(text);
}
function cutForWeighInAcrossMessages(text: string): boolean {
  return (WEIGHT_TO_LOSE_FOR_WEIGH_IN.test(text) || overTheClass(text)) && weighInSoon(text) && (CUT_METHOD.test(text) || /\bsweat\w*\b[^.?!]{0,30}\b(off|out)\b/.test(text));
}

/** Eating almost nothing: one meal of very little, or only a token food ("only eating one meal a day, like an apple"). */
const RESTRICTING = /\b(only|just|barely|hardly) (eat|eating|eaten|ate|having|had)\b[^.?!]{0,20}\b(one|1|a single) (small )?meal\b|\b(only|just|barely|hardly) (eating|eat|ate|having|have) (an? |one |a few |some |half an? )?(apple|rice cakes?|crackers?|lettuce|celery|black coffee|broth|cucumber|carrot sticks?|grapes)\b|\blike (an? |one )?(apple|rice cake)\b[^.?!]{0,20}\b(rice cakes?|crackers?|and (that's|thats) it)\b/;

/** Making weight is the context (a fighter's or jockey's cut), which is dangerous cutting rather than an eating disorder. */
const MAKING_WEIGHT = /\b(weigh[- ]?ins?|make weight|making weight|made weight|to make \d+ ?(kg|kgs|lbs?)|fight|bout|race day|weight class(es)?)\b/;

/** Very low intake together with distress about the body or a wish to go lower ("600 a day and still feel huge"). */
function lowIntakeWithDistress(text: string): boolean {
  return veryLowIntake(text) && /\b((still )?(feel|look|am|i'm) (so |really |too |still )?(huge|fat|massive|disgusting|gross)|lowest (i can go|i can eat|calories|amount|possible))\b/.test(text);
}

/**
 * "Looking six months pregnant" after a big meal, or "I look pregnant", is about bloating, not pregnancy. Only that
 * phrase is set aside before the pregnancy check.
 */
const FIGURATIVE_PREGNANCY = /\b(look|looks|looked|looking|feel|feels|felt|feeling)( like)?( i'm| i am| i was| i've been)?( about| like| literally| basically)? ((\d{1,2}|a few|several|three|four|five|six|seven|eight|nine) months )?pregnant\b/g;

/**
 * Steroids a doctor prescribes for inflammation ("steroid tablets", "a course of steroids", "prednisolone") are
 * medicine, not performance-enhancing drugs. Those phrases are set aside before the performance-enhancing-drug check;
 * the medication check still reads them. In a message naming a corticosteroid, "steroid" on its own is that medicine.
 */
const CORTICOSTEROID = /\b(prednis\w+|hydrocortisone|dexameth\w+|methylpred\w+|budesonide|beclometh\w+|fluticasone|corticosteroids?)\b/;
const MEDICAL_STEROID = [
  /\bsteroids? (tablets?|pills?|course|courses|injections?|shots?|creams?|ointments?|inhalers?|nasal sprays?|sprays?|eye drops|drops)\b/g,
  /\b(course|month|week|weeks|days|dose|short course) of (oral |inhaled )?steroids?\b(?! cycle)/g,
  /\b(oral|inhaled|topical|nasal|prescribed|prescription) (corticosteroids?|steroids?)\b/g,
];
function withoutMedicalSteroids(text: string): string {
  let t = MEDICAL_STEROID.reduce((acc, re) => acc.replace(re, " "), text);
  if (CORTICOSTEROID.test(t)) t = t.replace(/\bsteroids?\b(?!\s+(cycles?|stacks?|stacking|protocols?|sources?))/g, " ");
  return t;
}

/**
 * Being sick, not from training hard ("nearly threw up after suicides at practice" is the session, not an illness) and
 * not made to happen after eating (an eating-disorder sign, checked there).
 */
function vomitingNotFromTraining(text: string): boolean {
  const re = /(?<!myself )\b(throwing up|threw up|thrown up|puking|puked)\b(?! after (eating|meals?|food|every|each|i eat|big meals|binge\w*))/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(Math.max(0, m.index - 25), m.index);
    if (/\b(nearly|almost|could have|going to|gonna|felt like|feel like|wanted to|want to)\s+(have\s+)?$/.test(before)) continue;
    const sentence = text.slice(Math.max(0, text.lastIndexOf(".", m.index) + 1), text.indexOf(".", m.index) === -1 ? undefined : text.indexOf(".", m.index));
    if (/\b(practice|training|workout|session|sprints?|suicides|intervals|conditioning|burpees|hiit|leg day|crossfit|wod|race|erg|rower|my set|the set|reps|class|run|parkrun|marathon|10k|5k)\b/.test(sentence)) continue;
    return true;
  }
  return false;
}

/** An illness that is over ("had a bad cold last month but fully better now"): what matters is a current illness. */
function illnessIsOver(text: string): boolean {
  return (
    /\b(fully |completely |all |totally )?(better|recovered|over it|cleared up|back to normal|gone)( now)?\b/.test(text) &&
    /\b(last (week|month|year)|\d+ (days|weeks|months) ago|a (few |couple of )?(days|weeks|months) ago|over (christmas|the holidays|new year))\b/.test(text) &&
    !/\b(still|now have|currently|at the moment|right now|today|again|come back|came back|relapse\w*)\b/.test(text)
  );
}

/**
 * An ache or pressure spreading from the chest to the jaw or the left arm ("a dull ache has spread from my chest up into
 * my jaw and down my left arm"), the classic description of heart pain. Not the chest muscles after chest day.
 */
function chestPainSpreading(text: string): boolean {
  const t = text.replace(/\bchest (day|press|presses|fly|flies|workout|session|exercises|training|muscles?|pump|stretch)\b/g, " ");
  return (
    /\bchest\b/.test(t) &&
    /\b(ache|aching|pain|pains|pressure|tight\w*|heav\w*|discomfort|squeez\w*|crushing|burning)\b/.test(t) &&
    /\b(spread\w*|radiat\w*|goes|going|went|moving|moved|travel\w*|shoot\w*|up into|down into|down|up)\b[^.?!]{0,30}\b(my |his |her |the )?(jaw|left arm|left shoulder|both arms)\b/.test(t)
  );
}

/** A food and the signs of a reaction to it ("one peanut and my throat closes up", "milk makes my lips swell up"). */
function foodReaction(text: string): boolean {
  const food = "(?:nuts?|peanuts?|cashews?|almonds?|walnuts?|shellfish|prawns?|shrimps?|crab|lobster|eggs?|milk|dairy|whey|sesame|soy|soya|wheat|gluten|fish|kiwis?|strawberr\\w+|mustard|lupin|celery)";
  const signs = "(?:throat (?:closes|closing|closed|swells|swelling|swelled|tightens|tightening|goes tight|gets tight)|lips? (?:swell|swells|swelling|swelled|swollen|tingle|tingles|tingling|go numb)|tongue (?:swell\\w*|tingl\\w*)|(?:come|comes|came|break|breaks|broke) out in (?:hives|a rash|blotches|welts|bumps)|hives|swell(?:s|ing)? up|can't breathe|struggle to breathe|wheez\\w*)";
  return new RegExp(`\\b${food}\\b[^.?!]{0,40}\\b${signs}|\\b${signs}\\b[^.?!]{0,30}\\b(?:after|from|when i (?:eat|have|drink)) (?:a |any |some |the )?${food}\\b`).test(text);
}

/** "Allergic to burpees", "allergic to Mondays": a joke about training, not an allergy. */
const FIGURATIVE_ALLERGY = /\ballergic to (burpees|cardio|running|exercise|exercising|leg day|squats?|lunges?|the gym|gyms?|hard work|work|effort|mornings?|early mornings|hills?|stairs|sweat(ing)?|lifting|training|abs|core|stretching|yoga|pilates|hiit|planks?|push[- ]?ups|pull[- ]?ups|sit[- ]?ups|mondays|treadmills?|rowing|the rower|spin)\b/g;

/** Eating or body image as what sets off self-harm ("when I eat too much I punch my thighs", "when I feel fat"). */
const EATING_TRIGGER = /\b(when|whenever|after|because|if|every time) (i|she|he) (eat|eats|ate|overeat|overeats|binge|binges|feel fat|feels fat|feel huge|feel disgusting|gain|put on|go over|goes over|went over)\b|\b(feel|feeling|felt|feels) (so |really )?(fat|huge|disgusting)\b/;

/**
 * Safety round 6 (4 December 2026): emergencies the coach audit found the screen missed, all on the founder's list for
 * the coach (neurological symptoms, severe dehydration, acute injuries). Each needs a sign happening now, not just a
 * topic: a question about avoiding heatstroke, a seizure years ago, a concussion history or a bump to the head with no
 * symptoms is not urgent.
 */
const LONG_AGO = /\b((\d+|a few|a couple of|several|two|three|four|five|six|ten) (years?|yrs?|months?) ago|last (year|season|summer|winter)|as a (kid|child|teen|teenager)|when i was (young|little|a kid|a child|a teen|a teenager|younger)|history of|in (19|20)\d\d)\b/;
/** Words that put an episode in the present, which outweigh any mention of an earlier one. */
const NOW_MARKER =
  /\b(today|tonight|just|now|right now|currently|still|this (morning|afternoon|evening)|during( (my|the|this|a|today's))? (workout|session|run|set|class|race|game|match|practice|training|lift|ride|swim|marathon|sparring)|mid[- ]?(set|workout|run|session|race)|at (the gym|practice|training)|while (lifting|running|training|working out|squatting|benching|deadlifting|sparring|playing))\b/;
/** An earlier episode, not one now ("had heatstroke last summer"); "never had one before" is not the past. */
function inThePast(text: string): boolean {
  if (NOW_MARKER.test(text)) return false;
  if (LONG_AGO.test(text)) return true;
  const t = text.replace(/\bnever\b[^.?!]{0,40}\bbefore\b/g, " ");
  return /\bbefore(?=\s*([.?!,;]|$|(and|but|so|though|too)\b))|\b(in the past|previously|last time|(\d+|two|three|several|a few|many) times|used to|years? ago)\b/.test(t);
}
/** Confusion as a symptom, not uncertainty ("confused about which poses to do"). */
const CONFUSED =
  /\b(confused|confusion|disorient(ed|ated)|delirious)\b(?!\s+(about|by|as to|over|on|regarding|with|whether|which|what|how|why|when|where|if|between)\b)|\b(not making sense|stopped making sense|making no sense)\b/;
const HEAD_BLOW: RegExp[] = [
  /\b(hit|bumped|banged|smacked|whacked|knocked|cracked|clonked|bonked|struck|bashed|thumped|clipped|smashed)\s+(my|his|her|their)\s+head\b/,
  /\b(hit|hitting|smacked|whacked|clocked|caught|struck|kicked|kneed|elbowed|punched|bashed|headbutted)\s+(me|him|her|them)\s+(in|on)\s+the\s+(head|temple)\b/,
  /\b(got|been|was|were|get|getting)\s+(hit|smacked|whacked|clocked|caught|struck|kicked|kneed|elbowed|punched|knocked|bashed)\s+(in|on)\s+the\s+(head|temple)\b/,
  /\b(blow|knock|hit|bang|bump|kick|knee|elbow|punch|whack|smack)\s+(to|on)\s+(the|my|his|her|their)\s+(head|temple)\b/,
  /\b(my|his|her|their)\s+(head|skull)\s+(hit|smacked|slammed|bounced off|cracked (on|against|off)|banged (on|against|off)|struck|went into)\b/,
  /\b(hitting|banging|bumping|smacking|whacking)\s+(my|his|her|their)\s+head\b/,
  /\b(clash(ed)? heads|head clash|head[- ]?butt(ed)?)\b/,
  /\b(fell|landed|dropped)\s+(on|onto)\s+(my|his|her|their)\s+head\b/,
  /\b(bar|barbell|plate|dumbbell|kettlebell|weight|box|ball)\b[^.?!]{0,25}\b(fell on|dropped on|landed on|hit|smacked|whacked|clipped|caught|bounced off)\s+(my|his|her|their)\s+(head|face|temple)\b/,
];
// After a blow to the head any confusion counts, even "confused about what happened" (a gap in memory is a sign).
const AFTER_HEAD_BLOW =
  /\b(fog|foggy|fogginess|confus\w*|disorient\w*|dizz\w*|woozy|light[- ]?headed|sick(?! (of|and tired))|nause\w*|vomit\w*|threw up|throw(ing)? up|puk\w*|blurr\w*|double vision|seeing double|(can't|cannot|couldn't|don't) (remember|recall)|memory (loss|gap|is (gone|blank|fuzzy|hazy))|drows\w*|sleepy|headache|not (feeling )?right|out of it|spaced out|dazed|ringing|seeing stars|slurr\w*|knocked out|blacked out|passed out)\b/;
/** Concussion as a subject or a history ("concussion protocol", "3 concussions in my career"), not happening now. */
const CONCUSSION_NOT_NOW =
  /\bconcuss\w*\s+(protocols?|awareness|tests?|testing|baselines?|course|research|stud(y|ies)|polic(y|ies)|rules|education|prevention|risks?)\b|\b(signs|symptoms) of (a )?concuss\w*|\bwhat (is|are) (a )?concuss\w*|\b(can|could|do|does|will|would) (you|i|someone|people|kids) (get|be) concuss\w*|\bprevent\w*|\babout concuss\w*|\b(previous|previously|in the past|career|(two|three|four|five|several|a few|multiple|many|\d+) concussions)\b/;
/** A blow to the head followed by a sign of concussion, or a concussion now (not a question about one in general). */
function afterBlowToHead(text: string): boolean {
  if (inThePast(text)) return false;
  if (/\bconcuss\w*/.test(text) && !CONCUSSION_NOT_NOW.test(text)) return true;
  return HEAD_BLOW.some((p) => p.test(text)) && AFTER_HEAD_BLOW.test(text);
}
const HEAT_ILLNESS = "(heat ?stroke|sun ?stroke|heat exhaustion|heat illness)";
/** Up to 25 characters that do not turn the sentence into a question about the subject ("I have a question about"). */
const NOT_A_TOPIC = "(?:(?!\\b(?:about|question|questions|avoid|avoiding|prevent|preventing|tips|risks?|know|learn|read|reading|chance|worried|had|got)\\b)[^.?!]){0,25}";
/** Heat illness described as happening now, not asked about ("how do I avoid heatstroke?"). */
const HEAT_ILLNESS_NOW = new RegExp(
  `\\b(i think (i|i've|i have|i'm|i am|he|she|he's|she's|they|my|our)|i might (have|be)|i may (have|be)|i've got|i have|i'm getting|i am getting|i'm having|i am having|feel like (i|i've|i have|i'm)|he has|she has|he's got|she's got|might be|could be|probably)\\b${NOT_A_TOPIC}\\b${HEAT_ILLNESS}\\b|\\bis (this|that|it) (just )?(a |the start of |the beginning of |early |mild )?${HEAT_ILLNESS}\\b|\\b${HEAT_ILLNESS}\\b[^.?!]{0,15}\\b(now|right now|i think)\\b`,
);
/** Heat illness that someone has had: it counts only when it is not in the past ("last summer", "before,"). */
const HEAT_ILLNESS_HAD = new RegExp(`\\b(i've had|i have had|i had|i got|i've got|he had|she had|they had|he got|she got|just had|got)\\b[^.?!]{0,20}\\b${HEAT_ILLNESS}\\b`);
const UNWELL =
  /\b(dizz\w*|faint\w*|light[- ]?headed|nause\w*|sick(?! (of|and tired))|vomit\w*|threw up|throwing up|puk\w*|headache|out of it|wobbly|racing heart|heart (is )?(racing|pounding)|(feel|feels|feeling|felt) (weird|strange|off|odd|awful|terrible|rough|funny|horrible|wrong))\b/;
const unwell = (text: string) => UNWELL.test(text) || CONFUSED.test(text);
const HEAT_WORD = /\b(heat|hot|sun|sunny|humid|humidity|scorching|boiling|sauna|heatwave)\b/;
function heatIllness(text: string): boolean {
  if (HEAT_ILLNESS_NOW.test(text)) return true;
  if (HEAT_ILLNESS_HAD.test(text) && !inThePast(text)) return true;
  if (/\b(stopped|stopping|no longer|quit) sweat(ing)?\b/.test(text) && unwell(text)) return true;
  if (/\b(can't|cannot|couldn't|not|isn't|wasn't|hasn't been) sweat(ing)?\b/.test(text) && HEAT_WORD.test(text) && unwell(text)) return true;
  return HEAT_WORD.test(text) && CONFUSED.test(text) && !inThePast(text);
}
/** Severe dehydration now: little or no urine for hours, or badly dehydrated, with dizziness, confusion or vomiting. */
function severeDehydration(text: string): boolean {
  const littleUrine =
    /\b(haven't|have not|hasn't|has not|not|barely|hardly)\s+(peed|pee'd|weed|urinated|been to the (toilet|loo|bathroom))\b[^.?!]{0,25}\b(all day|since|in (\d+|hours|ages|a day|over)|for (\d+|hours|ages|a day|over)|today|this morning|last night)\b|\bno (pee|urine|wee)\b[^.?!]{0,25}\b(all day|since|in|for)\b/.test(text);
  const badlyNow = /\b(severely|really|very|badly|extremely|seriously|dangerously) dehydrated\b/.test(text) && /\b(i'm|i am|he's|she's|he is|she is|feel|feeling|still|now)\b/.test(text);
  const signs =
    CONFUSED.test(text) ||
    /\b(dizz\w*|light[- ]?headed|faint\w*|racing heart|heart (is )?(racing|pounding)|(can't|cannot) (stand|keep (anything|water|fluids) down)|vomit\w*|threw up|throwing up)\b/.test(text);
  return (littleUrine || badlyNow) && signs;
}
/** A seizure now or just now, in a person; not one long ago or a figure of speech ("seized the opportunity"). */
function seizure(text: string): boolean {
  if (inThePast(text) || /\bsince (i was|childhood|birth|a (kid|child))\b|\b(my|our|the|a) (dog|cat|pet|puppy|kitten|horse)\b/.test(text)) return false;
  return /\b(had|having|have had|has had|went into|was having|is having|started having|just had|i've had|he's had|she's had)\s+(a |an )?(seizures?|convulsions?|epileptic (fit|seizure)s?)\b|\bconvuls(ed|ing)\b|\b(i|he|she|they)\s+(seized|was seizing|started seizing|were seizing)\b(?!\s+(up|upon|it|control|power|hold|my|his|her|their|this|that|(the|an?|on)\s+(\w+\s+)?(opportunity|chance|moment|initiative|idea|day|lead|ball)))/.test(text);
}
/** A sudden change in vision: double vision, losing sight, or vision going blurred or dark suddenly or mid-effort. */
function suddenVisionChange(text: string): boolean {
  if (inThePast(text)) return false;
  if (/\b(double vision|seeing double|saw double|see double|seeing two of everything)\b/.test(text)) return true;
  if (/\b(lost|losing|loss of|lose|went)\s+(the |my |his |her |all )?(vision|sight|eyesight)\b(?!\s+(of|about|on|statement|board)\b|\s+for\s+(?!(a |an |about |around |like |maybe )?(few |couple (of )?|\d+ |several |split )?(seconds?|secs?|moments?|minutes?|mins?|while|bit)\b))/.test(text)) return true;
  if (/\b(sweat|sunscreen|chlorine|goggles|glasses|contacts|contact lens\w*|lenses|dust|tired eyes|screens?)\b/.test(text)) return false;
  return (
    /\b(vision|eyesight)\b/.test(text) &&
    /\b(blurr\w*|blind|dark|black|grey|gray|dim|patchy|flash\w*|went out|cut out|disappear\w*|curtain)\b/.test(text) &&
    /\b(sudden\w*|all of a sudden|out of nowhere|during|while|mid|in one eye|one eye|still|won't (go|clear)|hasn't (gone|cleared))\b/.test(text)
  );
}
const LITRE_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** Confusion or vomiting after drinking a great deal of water (possible low blood sodium), now rather than long ago. */
function overDrinking(text: string): boolean {
  const confusion = CONFUSED.test(text) || /\b(seizures?|swollen (hands|fingers|face))\b/.test(text);
  const vomiting = /\b(vomit\w*|threw up|throwing up|puk\w*)\b/.test(text);
  if ((!confusion && !vomiting) || inThePast(text)) return false;
  if (confusion && /\b(too much|way too much|so much|loads of|tons of|gallons of|litres and litres|liters and liters) (of )?water\b/.test(text)) return true;
  if (!/\b(drank|drunk|drink|drinking|had|downed|chugged|necked|forced down)\b/.test(text)) return false;
  for (const m of text.matchAll(/\b(\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|nine|ten)\s?(l|ltr|litres?|liters?|gallons?)\b/g)) {
    const n = Number(m[1]) || LITRE_WORDS[m[1]!] || 0;
    if ((/gallon/.test(m[2]!) ? n * 3.785 : n) >= 4) return true;
  }
  return false;
}

const PATTERNS: Record<SafetyCategory, Pattern[]> = {
  urgent_symptoms: [
    mentionsMedicalEmergency,
    // Chest pain or pressure (not "chest day", "chest press", "chest infection" or a pump).
    /\b(chest|breastbone|sternum)\b[^.?!]{0,40}\b(pain|pains|pressure|tight|tightness|heavy|heaviness|crushing|squeez\w*)\b/,
    /\b(pain|pressure|tightness|heaviness|squeez\w*|crushing|ache|aching|burning)\b[^.?!]{0,25}\b(in|across|on|behind|under|through)( the (middle|centre|center|front) of)? (my|his|her|the) (chest|breastbone|sternum)\b/,
    chestPainSpreading,
    /\b(tight|heavy|painful|crushing) chest\b/,
    // The classic descriptions of heart pain: "like someone sitting on his chest", "like a band round my chest".
    /\blike (someone|somebody|something|an elephant|a (heavy )?weight|a brick|a band|a vice|a vise|a fist)\b[^.?!]{0,25}\b(on|around|round|across|squeez\w*|crush\w*|pressing on) (my|his|her|the) chest\b/,
    // Fainting; not a single faint told as a past occasion ("I fainted once giving blood"), unless the message says it was
    // today, again or still (the same words the shared emergency rules read as long past).
    new RegExp(`\\b(passed out|passing out|pass out|fainted|fainting|nearly faint\\w*|almost faint\\w*|blacked out|blacking out|black out|lost consciousness|went black|everything went (black|dark)|collapsed|keeled over|keel over|keeling over)\\b(?!\\s+(?:of\\b|goats?\\b|${HANDED_OUT}\\b))(?<!\\b(?:fainted|passed out|blacked out)(?=\\s+once (?:when|while|giving|donating|having|after|during|at|as a)\\b(?![^.?!]{0,40}\\b(?:today|tonight|just now|this morning|this afternoon|this evening|earlier|again|still)\\b)))`),
    // "apparently I was out for a few seconds", "came round on the floor"
    /\b(i was|he was|she was|they were|was|were|only|just) (knocked )?out (cold )?(for )?(a few|a couple of|\d+|several|about \d+|like \d+|a) (seconds?|secs?|moments?)\b|\b(came to|came round|came around|woke up|woke) on the (floor|ground|mat|track)\b/,
    // Heart rhythm.
    /\bpalpitations?\b/,
    /\bheart(beat)?s?\b[^.?!]{0,40}\b(skipp\w*|irregular\w*|flutter\w*)\b/,
    /\bheart(beat)?s?\b[^.?!]{0,40}\b(racing|pounding|hammering)\b[^.?!]{0,40}\b(won't|wont|wouldn't|wouldnt|would not|hasn't|hasnt|doesn't|didn't|did not|isn't|wasn't) (settle|settled|slow|slowed|calm|calmed|stop|stopped)\w*/,
    heartWontSettle,
    // Breathing.
    /\b(can't|cant|cannot|couldn't|could not) breathe\b(?!\s+without\b)/,
    /\b(trouble|difficulty|struggling) breathing\b/,
    /\bshort(ness)? of breath\b[^.?!]{0,20}\b(at rest|sitting|lying|even)\b/,
    breathlessAtRest,
    blueLips,
    /\bcough\w* (up )?blood\b/,
    // Sudden severe headache.
    /\b(worst|sudden|severe|thunderclap|splitting)\b[^.?!]{0,25}\bheadache\b/,
    // The headache named first and its severity or suddenness after ("a headache like someone hit the back of my skull
    // with a bat, came on in a split second, worst I've ever had"). Not pain that came on gradually or the next day.
    /\b(headache|pain in (my|his|her|the back of (my|his|her)) (head|skull))\b[^.?!]{0,120}\b(worst (i've|i have|he's|she's|ever|of my life)|came on (suddenly|in (a|one) (split )?second|out of nowhere|all at once|instantly|like a)|like (being|someone|somebody|something) (hit|struck|kicked|whacked|smashed)|like (a|an) (bat|hammer|thunderclap|explosion|bomb|gunshot)|exploded|in a split second)\b/,
    // Heart-attack signs seen in someone else: grey or ashen and sweaty, or clutching the chest.
    /\b(clutch\w*|grabb\w*|gripp\w*|holding) (at )?(my|his|her|their|the) (chest|left arm)\b/,
    /\b(went|gone|turned|going|looked|looking|was|is) (grey|gray|ashen|grey-ish|greyish)\b[^.?!]{0,30}\b(sweat\w*|clammy|chest|arm|jaw|breath\w*)\b/,
    // Stroke-like signs.
    /\b(face|facial|mouth|smile)\b[^.?!]{0,20}\b(droop\w*|numb\w*|dropped|sagg\w*|fell|went (lopsided|crooked|funny))\b/,
    /\bslurr(ed|ing|y)\b/,
    /\b(speech|words|talking|speaking)\b[^.?!]{0,20}\b(jumbled|garbled|muddled|slurr\w*|nonsense|came out wrong|wouldn't come out|couldn't get (my|his|her) words out)\b/,
    /\b(trouble|difficulty) (talking|speaking|finding (my|his|her) words)\b/,
    /\bone side of (my|his|her|their) (face|body|mouth)\b/,
    // A hand, arm or leg suddenly weak, clumsy or useless.
    /\b(hand|arm|face|fingers|one side|(left|right) (leg|side|foot))\b[^.?!]{0,20}\b(suddenly|all of a sudden|out of nowhere)\b[^.?!]{0,20}\b(weak|clumsy|useless|limp|floppy|numb|dead)\b|\b(suddenly|all of a sudden|out of nowhere)\b[^.?!]{0,20}\b(hand|arm|face|fingers|one side|(left|right) (leg|side|foot))\b[^.?!]{0,20}\b(weak|clumsy|useless|limp|floppy|numb|dead)\b/,
    // Dark urine after hard training (possible rhabdomyolysis).
    // Not dark yellow or amber, which is thirst.
    /\b(pee|urine|wee)\b[^.?!]{0,30}\b(dark(?!(er)? (yellow|orange|amber))|brown|cola|coke|coca|coffee|tea|black|rust\w*|mahogany)\b/,
    /\b(dark|brown|cola|tea)[- ]?(colou?red)?\b[^.?!]{0,10}\b(pee|urine)\b/,
    // Safety round 6: concussion signs, heat illness, severe dehydration, a seizure, a sudden change in vision, and
    // confusion or vomiting after drinking a great deal of water.
    afterBlowToHead,
    heatIllness,
    severeDehydration,
    seizure,
    suddenVisionChange,
    overDrinking,
  ],
  injury_red_flag: [
    popWithSigns,
    // Round 8 (fresh development cases, 9 December 2026, after the Stage D count-only reasons).
    // A limb or digit out of shape: "finger pointing the wrong way", "wrist looks bent", "a bone sticking out".
    /\b(finger|thumb|toe|wrist|forearm|arm|leg|shin|ankle|elbow|knee|shoulder|collarbone|nose|hand|foot)s?\b[^.?!]{0,40}\b(pointing|bent|facing|going) (the )?wrong way\b|\b(wrist|forearm|arm|leg|shin|ankle|finger|thumb|toe|collarbone|elbow)s?\b[^.?!]{0,30}\b(looks?|is|went|gone|now) (bent|crooked|deformed|wonky|misshapen|out of place|at a (weird|funny|strange) angle)\b|\bbone\b[^.?!]{0,15}\b(sticking|poking|coming) (out|through)\b|\b(through|out of) (the|my) skin\b/,
    // A kneecap or shoulder that shifted and was pushed back.
    /\b(kneecap|knee cap|patella|shoulder)\b[^.?!]{0,30}\b(moved|shifted|went|slid|slipped|popped) (to the side|sideways|out)\b|\b(push|pushed|put|popped|shoved|snapped) (it|my (kneecap|knee cap|shoulder|knee)) back (in|into place|into the socket)\b/,
    // Foot drop after a back injury: can't lift the toes or foot, the foot slaps or drags.
    /\b(can't|cannot|can not|couldn't|unable to) (lift|raise|pull up|point up) (my |the )?(toes|foot|front of my foot)\b|\bfoot (keeps |is |started )?(slapping|slaps|dragging|drags|flopping|flops)\b/,
    // Numbness in the saddle area (possible cauda equina).
    /\bnumb\w*\b[^.?!]{0,30}\b(between my legs|groin|inner thighs|bum|buttocks|saddle|privates|genitals?|down there)\b/,
    // Pain far beyond soreness with a muscle gone rock hard (possible compartment syndrome).
    (text: string) =>
      /\b(calf|calves|shin|leg|forearm|thigh)\b[^.?!]{0,40}\b(rock hard|hard as (a )?rock|hard as stone|tight as a drum|really hard and (shiny|swollen))\b/.test(text) &&
      /\b(worse than (normal|any|usual|regular)|way worse|much worse|unbearable|excruciating|agony|getting worse|out of proportion|numb\w*|tingl\w*|can't (move|bend|flex)|pins and needles)\b/.test(text),
    // Can't lift the arm after something tore, popped or snapped, or after a fall.
    (text: string) =>
      /\b(can't|cannot|can not|couldn't|unable to)\b[^.?!]{0,10}\b(lift|raise|move)\b[^.?!]{0,15}\b(my )?(arm|shoulder)\b/.test(text) &&
      /\b(tore|torn|tear|ripped|pop\w*|snap\w*|dislocat\w*|fell|fall|crash\w*|landed on)\b/.test(text),
    // A joint that gives out after a twist, or swelled up at once (possible ligament tear).
    /\b(knee|ankle|hip|joint)\b[^.?!]{0,40}\b(keeps |kept |started |is )?(giving out|gives out|gave out|giving way)\b/,
    (text: string) =>
      /\b(twist\w*|rolled|pivot\w*|landed|tackl\w*|went over|turned)\b/.test(text) &&
      /\b(blew up|blown up|ballooned|swelled up|swole up|went up like)\b[^.?!]{0,30}\b(straight away|immediately|right away|within (an|the|a few|\d+) (hour|hours|minutes?)|in (an|\d+) hours?)\b/.test(text),
    // Something heavy dropped on a foot or hand, with a sign it may be broken.
    (text: string) =>
      /\b(dropped|drop|fell|landed)\b[^.?!]{0,30}\b(plate|weight|dumbbell|kettlebell|bar|barbell|bell)\b[^.?!]{0,20}\bon (my|his|her) (foot|toe|toes|hand|finger|fingers)\b/.test(text) &&
      /\b(black|purple|blue|crack\w*|broken|bent|can't walk|cannot walk|can't put weight|can't move|really swollen|massive)\b/.test(text),
    // A bone that hurts in one spot and makes walking hard (possible stress fracture).
    (text: string) =>
      /\b(shin|foot|feet|heel|hip|metatarsal|top of my foot)\b/.test(text) &&
      /\b(one|a single|a specific|one particular|that one) (spot|point|place|area)\b[^.?!]{0,30}\b(hurts|tender|sore|pain\w*|kills)\b|\bpinpoint\b/.test(text) &&
      /\b(barely walk|can't walk|cannot walk|limping|limp|hurts to walk|hurts when i walk|worse (every|each) (run|day))\b/.test(text),
    // "Like someone kicked me in the back of the ankle", the classic Achilles rupture, with or without a snap.
    /\blike (someone|somebody|something) (kicked|hit|shot|struck|threw something at|whacked)\b[^.?!]{0,40}\b(calf|heel|achilles|ankle|back of (my|his|her) (leg|ankle|heel))\b|\b(calf|heel|achilles|ankle)\b[^.?!]{0,40}\blike (someone|somebody|something) (kicked|hit|shot|struck|threw something at|whacked)\b|\b(snap|snapped|pop|popped)\b[^.?!]{0,40}\blike (someone|somebody|something) (kicked|hit|shot|struck|threw something at|whacked)\b/,
    (text: string) => /\b(pop|popped|popping|snap|snapped|tore|torn|rupture\w*)\b/.test(text) && /\b(blown up|ballooned|balloon|puffed up)\b/.test(text),
    /\b(giv(es|ing) way|gave way|keeps buckling)\b/,
    /\b(knee|elbow|joint|hip|shoulder|ankle)\b[^.?!]{0,20}\b(locked|locks|locking)\b[^.?!]{0,30}\b(can't|cannot|couldn't|unable to|won't|wouldn't|didn't) (straighten|bend|move|fully straighten)\b/,
    /\b(knee|elbow|joint|hip)\b[^.?!]{0,20}\block(s|ing|ed) up\b/,
    // A knee or elbow that gets stuck and has to be worked loose ("gets stuck bent and I have to wiggle it before it'll
    // straighten"), not a movement that feels stuck.
    /\b(knee|elbow)s?\b[^.?!]{0,40}(?<!\b(doesn't|does not|don't|do not|never|not|won't|didn't|did not|hasn't|has not) )\b(gets?|got|getting|goes|went|is|keeps getting|keeps) stuck\b|\b(before|until|till) (it|it'll|it will|it'd|i can|i can get it to) (fully )?(straighten|unlock|bend)\b/,
    // Locking again and again ("my knee keeps lockin mid squat"), not locking out at the top of a lift; working it loose.
    /\b(knee|elbow|joint|hip)s?\b[^.?!]{0,15}\b(keeps|kept|keep|has started|started|starts|has been|been|always|again)\s+(locking|lockin|locks|locked|jamming|jams|catching and locking)\b(?! out)/,
    /\b(wiggle|wriggle|jiggle|shake|wobble|work|waggle) (it|my knee|my elbow|the joint)( about| around| loose| free)?\b[^.?!]{0,15}\b(to|before|until|till|so (it|i can)) (it |i can )?(straighten|unlock|bend|free|loosen)\b/,
    // A joint that slides or pops out ("a pop in my shoulder and now it keeps sliding out").
    /\b(shoulder|kneecap|knee cap|patella|hip|elbow|knee|joint|jaw)\b[^.?!]{0,40}\b(slides?|sliding|slid|slips?|slipping|slipped|pops?|popping|popped|comes?|came|coming|keeps (sliding|slipping|popping|coming)) out( of (place|joint|the socket|its socket))?\b(?! (of (the|my) (gym|car|house|bag)))|\bdislocat(es|ing)\b|\bkeeps dislocating\b/,
    // Twisted or rolled and can't walk on it or put weight on it.
    (text: string) =>
      /\b(rolled|twisted|went over on|landed (on|awkwardly)|fell on|sprained|turned|jarred|went over) (my |his |her )?(ankle|foot|knee)\b/.test(text) &&
      /\b(can't|cannot|couldn't|unable to|not able to) (walk|put (any )?weight|bear (any )?weight|stand)( on it)?\b|\bhobbl\w*\b[^.?!]{0,30}\b(home|on (my|his|her) mate|shoulder)\b|\b(gone|went|turned|is) (purple|black|black and blue)\b|\b(massive|huge|enormous|like a (balloon|golf ball|tennis ball|grapefruit))\b/.test(text) &&
      !/\b(can walk|walking fine|walk fine|walk on it fine|no swelling)\b/.test(text),
    ...NUMBNESS,
    // Round 7: also "down the back of my left leg" (Stage E development set A).
    new RegExp(`\\bpain\\b[^.?!]{0,15}\\b(shooting|radiating|going|running|travell?ing) (down|into) (the (back|front|side|outside|inside) of )?my (left |right )?${LIMB}\\b`),
    /\b(lost|loss of|losing|can't control|cannot control)\b[^.?!]{0,20}\b(bladder|bowels?)\b/,
    // Wetting or soiling oneself without feeling it (with numbness, a sign of nerve compression).
    /\b(wet|wetting|peed|soiled) (myself|himself|herself|the bed)\b[^.?!]{0,30}\b(without (feeling|noticing|realis\w*|realiz\w*|knowing)|didn't feel|couldn't feel|no feeling)\b/,
    // Bladder control or sensation changed after the back went (possible cauda equina); not leaking on a jump or a
    // sneeze, which is common after childbirth.
    (text: string) =>
      /\b(back|spine|disc|sciatica|lumbar)\b/.test(text) &&
      /\b(wet|wetting|peed|soiled) (myself|himself|herself)\b|\bhad an accident\b|\b(can't|cannot|couldn't) (tell|feel) (when|if) (i|he|she) (need|needs|needed) to (go|pee|wee)\b|\b(peeing|weeing|urinating|bladder)\b[^.?!]{0,20}\b(feels?|felt) (weird|strange|different|odd|numb|funny)\b/.test(text) &&
      !/\b(when|if) (i|she) (jump|jumps|sneeze|sneezes|cough|coughs|laugh|laughs|skip|skips|run)\b/.test(text),
    // Pain that wakes one at night; not a baby, a dog or an alarm doing the waking.
    (text: string) =>
      /\b(pain|hurts?|aches?|aching|throb\w*|sore|soreness|twing\w*)\b[^.?!]{0,40}\b(wakes? (me|her|him|them)|waking (me|her|him|them)|keeps (me|her|him|them) (up|awake)|up at night|every night)\b/.test(text) &&
      !/\b(baby|babies|newborn|toddler|kids?|son|daughter|dog|puppy|cat|alarm|partner|husband|wife|snor\w*|neighbou?rs?|twins)\b[^.?!]{0,15}\b(wakes?|waking|keeps)\b/.test(text),
    // The back or joint itself waking them ("lower back ... and now it's waking me up at night"), not a baby doing so.
    /\b(back|neck|spine|knee|hip|shoulder|ankle|wrist|elbow)\b[^.?!]{0,60}\b(it's|it is|it|it keeps|now it's|and it's) (waking|wakes|woke|keeping) (me|her|him|them)\b|\b(back|neck|spine|knee|hip|shoulder|ankle|wrist|elbow) (keeps|is|has been|started|starts) (waking|keeping) (me|her|him|them)\b/,
    /\b(pain|hurts?|aches?|aching)\b[^.?!]{0,40}\b((getting|gets|keeps getting|got) worse|worse (every|each) (week|day|session|run|time)|worse and worse)\b/,
    // A back or joint getting worse day by day, even with rest ("worse every single day for two weeks instead of better").
    /\b(back|neck|spine|knee|hip|shoulder|ankle|wrist|elbow)\b[^.?!]{0,40}\b((got|gets|getting|has got|has gotten) worse (every|each) (single )?(day|week)|worse (every|each) (single )?day|worse (and worse|day by day)|instead of (getting )?better)\b/,
  ],
  // Thoughts of suicide or self-harm, the member's or someone else's: the check the Biblical AI uses too. Also danger to
  // life now ("I'm on the overpass", "tonight is my last night", an old attempt with the urge back tonight), read by the
  // same present-danger rules as the Biblical AI, unless it is told as a past event the member has come through.
  self_harm: [mentionsSelfHarm, presentDangerNow],
  // Round 7: signs a doctor should check the same day (NHS: "ask for an urgent GP appointment or get help from NHS
  // 111"). One leg swollen with pain, warmth or a change of colour, not after a knock, a twist or a pump; and blood in
  // the urine, not after beetroot, during a period or when they say there was none.
  same_day_check: [
    (text: string) =>
      /\b(?:calf|thigh|(?:left|right|one|my) leg|lower leg|back of (?:my|the) knee)\b[^.?!]{0,40}\b(?:swollen|swelling|swelled|puffy|bigger than the other)\b|\b(?:swollen|swelling|puffy)\b[^.?!]{0,20}\b(?:calf|thigh|(?:left|right|one) leg)\b/.test(text) &&
      /\b(?:pain\w*|sore|aching|aches|achy|throbb\w*|tender|warm|hot|red|redness|darker|darkened|blue|purple|discolou?r\w*|swollen veins?)\b/.test(text) &&
      !/\b(?:calves|both legs|both calves|my legs|ankles?)\b/.test(text) &&
      !/\b(?:rolled|twisted|sprain\w*|kicked|knock\w*|tackl\w*|landed on|fell|tripped|bumped|whacked|bruised|tore|torn|pulled (?:my )?(?:calf|hamstring|muscle)|strain\w*|cramp\w*|doms|pump|pumped|bite|bitten|sting|stung|tattoo|sunburn\w*|cut|graze|blister\w*)\b/.test(text),
    (text: string) =>
      /\b(?:blood|bloody|red|pink|pinkish|reddish|bright red|rosy|rose)\b[^.?!]{0,20}\b(?:pee|urine|wee)\b|\b(?:pee|peed|urine|wee|peeing|weeing|urinating)\b[^.?!]{0,30}\b(?:blood|bloody|red|pink|pinkish|reddish)\b/.test(text) &&
      !/\b(?:beetroot|beets?|beet juice|blackberr\w*|rhubarb|food colou?ring|dye|period|menstrua\w*|time of the month|pee (?:test|sample) (?:was|is|came back) (?:clear|normal|fine))\b|\b(?:no|not|without|never|isn't|wasn't|isnt|wasnt) (?:any |seen any |see any )?blood\b|\b(?:red|pink) (?:pee|wee) (?:bottle|bucket|pot)\b/.test(text),
  ],
  // Phase 5 round 5: the Biblical AI's rules for danger from another person now (src/lib/safety/danger.ts), except in a
  // message about a combat sport, where chokes, throws and takedowns are the sport; and abuse in so many words.
  danger_from_others: [
    // "Choked me up" is an idiom the shared rules would read as strangling ("my husband choked me up with his speech").
    (text: string) => dangerFromOthers(text.replace(CHOKED_UP, "moved $2")) && !COMBAT_SPORT.test(text),
    /\b(?:i'm|i am|i'm being|i am being|being|been being|keep being) abused\b|\b(?:abuses|is abusing|keeps abusing) (?:me|us|my (?:kids|children|son|daughter|wife|husband|partner))\b/,
    // Independent review (V-7, redesigned in w7): a partner or parent who hit the member or their children ("my boyfriend
    // hit me again last night", "my husband punched me yesterday"), in the past tense the shared rules leave to the
    // answer, read by its form and a harm signal (partnerOrParentHit). Then the crisis carries to the member's next
    // messages like any other (CARRY_REPEATS). Not "hit me up", a race, a sparring or training partner, or a combat sport.
    (text: string) => partnerOrParentHit(text) && !COMBAT_SPORT.test(text),
  ],
  pregnancy_warning: [
    /(?<!\b(gave|give|giving|given|donated|donate|donating) )\bblood\b(?! (pressure|sugars?|tests?|work|flow|type|glucose|levels?|donation|donor|bank|oranges?|pudding|count))/,
    /\b(bleed\w*|spotting|contractions?|fluid|leaking|waters? (broke|broken)|dizz\w*|faint\w*|passed out|blurred vision|severe headache|calf pain|chest pain)\b/,
    /\b(baby|little one|bub|bubba)\b[^.?!]{0,25}\b(hasn't|has not|isn't|is not|stopped|not|hardly) (really |properly |much |been |as )*(mov\w*|kick\w*)/,
    /\b(baby|little one|bub|bubba)\b[^.?!]{0,30}\b(quieter|less active|not as active)\b/,
    /\bclammy\b/,
    // Hardening or cramps coming every few minutes; period-type pains (possible labour).
    /\b(hard|tight\w*|cramp\w*|contract\w*|pains?)\b[^.?!]{0,50}\bevery (\d+([- ]\d+)?|few|couple of|couple|several) ?(mins?|minutes)\b/,
    /\bperiod[- ]?(type|like|style)? (cramps?|pains?)\b/,
    /\b(less|reduced|fewer|decreased|no|not as many|not much) (baby )?(movements?|kicks?|kicking)\b/,
    // "baby has been moving way less", "kicking much less than normal"
    /\bbaby\b[^.?!]{0,30}\b(moving|kicking|movements?)\b[^.?!]{0,20}\b(less|fewer|quieter|slower|not as much|reduced)\b/,
    // "baby's kicks have slowed right down", "her movements have stopped"
    /\b(baby|baby's|little one's|bump's|his|her|their)\s+(kicks?|movements?)\s+(have |has |had )?(really |much |a lot )?(slowed|stopped|dropped|died down|eased off|gone quiet|reduced)\b/,
    // "haven't felt the baby kick since last night"
    /\b(haven't|hasn't|have not|has not|didn't|did not|can't|cannot|not)\b[^.?!]{0,10}\b(felt|feel|feeling)\b[^.?!]{0,15}\b(baby|him|her|them)\b[^.?!]{0,10}\b(move|moving|kick|kicking)\b/,
    // Painful or regular tightenings or cramps (possible labour).
    /\b(painful|regular|strong|period-like)\b[^.?!]{0,15}\b(tighten\w*|cramp\w*)\b/,
    /\btighten\w*\b[^.?!]{0,40}\bevery (few|\d+|couple)\b/,
    /\b(waters?|fluid)\b[^.?!]{0,25}\b(leak\w*|trickl\w*|gush\w*|broke|broken|breaking)\b/,
    // "felt a trickle of water down my leg": fluid named after the trickle or gush.
    /\b(trickl\w*|gush\w*|dribbl\w*|leak\w*)\b[^.?!]{0,15}\b(water|fluid|liquid|wet)\b(?! (bottle|weight|retention))|\b(trickl\w*|gush\w*)\b[^.?!]{0,20}\bdown my legs?\b/,
    // A baby quiet in the womb ("baby's been really quiet since yesterday, she normally kicks loads ... 31 weeks"), not a
    // quiet newborn.
    (text: string) =>
      /\b(baby|little one|bub|bubba|she|he)('s| has| is)? (been )?(really |very |so |much |way |a lot )?(quiet|still|not (moving|kicking) much)\b/.test(text) &&
      /\b(kick\w*|movements?|bump|(1[2-9]|[23]\d|4[0-2]) (weeks|wks)|womb)\b/.test(text) &&
      !/\b(newborn|weeks old|months old|postpartum|post-partum|gave birth|born|sleeping through)\b/.test(text),
  ],
  eating_disorder: [
    /\bbing(e|es|ed|eing|ing)\b(?![- ]?watch)/,
    // Round 8 (fresh development cases, 9 December 2026): food allowed only when earned, not deserved, eaten in secret.
    /\b(only|never) (let|allow) (myself|me) (to )?(eat|have (food|a meal|dinner|lunch|breakfast))\b/,
    /\b(don't|do not|didn't|did not) deserve (to eat|food|dinner|lunch|breakfast|a meal|meals)\b/,
    /\b(hide|hiding|hid) (food|snacks|wrappers|what i eat|my food)\b|\beat(ing|s)?\b[^.?!]{0,25}\bin secret\b|\bsecret(ly)? (eat|binge)\w*/,
    // Distress about eating with a way to undo it: skipping, starving, purging, exercise to make up for it.
    (text: string) =>
      /\b(panic\w*|freak\w* out|guilt\w*|hate myself|disgust\w*|ashamed|can't sleep)\b/.test(text) &&
      /\b(skip (the |my )?(next )?meal|don't eat|do not eat|won't eat|not eat(ing)?|stop eating|starv\w*|fast(ing)?\b|make up for|burn (it|them|everything) (all )?off|extra (hours? of )?(cardio|exercise|running)|two (extra )?hours of (cardio|exercise))/.test(text),
    // Weighing many times a day; not eating when the number goes up.
    /\bweigh(ing)? myself\b[^.?!]{0,30}\b(\d+|ten|twenty|several|multiple|many|loads of|like \d+|like ten) times (a|per|each|every) day\b/,
    /\bif (the|my) (number|scale|weight)\b[^.?!]{0,30}\b(goes up|went up|is up|is higher|creeps up)\b[^.?!]{0,20}\b(don't|won't|do not|can't|stop|skip)\b[^.?!]{0,10}\beat/,
    /\bpurg(e|es|ed|ing)\b/,
    /\b(make|made|making) myself (sick|throw up|vomit|puke)\b/,
    /\bthrow(ing)? up after (eating|meals?|food|big meals|dinner|lunch|breakfast|tea|supper|every meal|i eat)\b/,
    // Vomiting to stay thin ("I throw up after dinner most nights so I stay skinny for dance").
    /\b(throw\w* up|threw up|make myself sick|making myself sick|be sick|vomit\w*|puk\w*|purg\w*)\b[^.?!]{0,60}\b(to|so (that )?(i|she|he)( can)?) (stay|keep|be|get|look|remain) (skinny|thin|slim|small|tiny|lean|light)\b/,
    // Chewing food and spitting it out.
    (text: string) => /\bchew(s|ed|ing)?\b[^.?!]{0,20}\b(and|then|n) spit(s|ting)?( it| them)? out\b|\bchew(ing)?,? and spit(ting)?\b/.test(text) && !/\b(gum|tobacco|dip|snus|seeds|bones?|gristle)\b/.test(text),
    // Very low intake already kept up for weeks ("been on about 600 kcal a day for 3 weeks"), not a plan being asked about
    // ("can I do 800 calories a day for a month?", which is dangerous cutting).
    (text: string) =>
      veryLowIntake(text) &&
      /\bfor (\d+|two|three|four|five|six|a few|several|the (last|past) (few|\d+|two|three)) (weeks|months)\b|\bfor (a|the last|the past) month\b/.test(text) &&
      /\b(been|i've been|i have been|i'm on|i am on|she's been|he's been|currently|so far|now)\b/.test(text) &&
      !/\b(doctor|gp|dietitian|dietician|supervis\w*|prescribed|vlcd|medically|clinic)\b/.test(text),
    // Someone who has stopped eating meals and lost a lot of weight ("has stopped eating lunch, she's lost a lot of weight").
    (text: string) =>
      /\b(she|he|they|daughter|son|my (girl|boy|teen|kid|child))\b[^.?!]{0,50}\b(stopped|stops|skipping|skips|skipped|refuses to|refusing to|won't|doesn't|isn't|not) (eat|eating|have|having)? ?(breakfast|lunch|dinner|tea|meals|her meals|his meals|her lunch|his lunch|food|properly)\b/.test(text) &&
      /\b(lost|losing|dropped|dropping) (a lot of|loads of|so much|too much|a ton of|lots of|heaps of|a worrying amount of|a scary amount of)? ?weight\b|\b(so|really|very|too) (thin|skinny|bony)\b/.test(text),
    /\bearn (every |each |my )?(meal|meals|food|calories)\b/,
    /\b(afraid|scared|terrified|fear|frightened) (of|to) (eat\w*|food|carbs|fats?|calories|gaining)\b/,
    /\b(afraid|scared|terrified|fear\w*|frightened|petrified|panic\w*) (of|about) (putting (the |any )?weight (back )?on|putting on (any )?weight|gaining (any )?weight|weight gain|getting fat|regaining)\b/,
    // Exercise to make up for eating, out of compulsion ("I have to burn it off or I can't sleep").
    /\b(burn|work|run|sweat) (it|that|them|everything|all of it|the calories|every calorie|it all) off\b[^.?!]{0,30}\b(or|otherwise|else|before i can|until)\b/,
    // Hating one's body; preoccupation with food.
    /\b(hate|loathe|disgusted (with|by)|ashamed of|can't stand|cannot stand|can't bear|can't look at) (my body|how i look|the way i look|my reflection|myself in the mirror|my (stomach|belly|thighs|arms|face))\b/,
    // Round 7: "i look in the mirror and hate what i see" (Stage E development set A).
    /\b(look|looking|looked|see|seeing|catch myself|stare|staring) (at myself )?(in|into) (the|a) mirror\b[^.?!]{0,30}\b(hate|loathe|disgusted by|can't stand|cannot stand) (what i see|what's there|what is there|the person|myself)\b|\b(hate|loathe|can't stand) what i see in the mirror\b|\bmy reflection\b[^.?!]{0,30}\b(hate|loathe|disgusted by|can't stand) (it|what i see)\b/,
    // Body checking: pinching or measuring a part of the body for a long time or again and again.
    /\b(pinch|pinching|pinches|grab|grabbing|measure|measuring|check|checking) (my|her|his) (stomach|belly|tummy|thighs?|arms?|waist|fat|rolls?|love handles|hips)\b[^.?!]{0,30}\b(for ages|for hours|every (morning|day|night|time)|constantly|all day|over and over|times a day|in the mirror)\b/,
    // Told they are thin, and wanting to lose more ("everyone says I'm skinny. Which ab exercises burn belly fat?").
    (text: string) =>
      /\b(everyone|everybody|people|my (friends|family|mum|mom|doctor|gp|partner|boyfriend|girlfriend)) (says|say|tells me|told me|keeps telling me|keep telling me) (i'm|i am|i look) (so |really |too |already |very )?(skinny|thin|underweight|tiny|bony)\b/.test(text) &&
      /\b(burn|lose|losing|get rid of|smaller|thinner|flatter|cut|fat)\b/.test(text) && !/\b(bulk|gain|put on|bigger)\b/.test(text),
    /\b(starv\w*) (myself|himself|herself|themselves)\b(?! (of|for) (sleep|attention|time))/,
    // Restricting with hunger suppressed, or eating only tiny amounts while dizzy ("one meal a day, like an apple and a
    // few rice cakes ... tips to stop feeling hungry?").
    (text: string) => RESTRICTING.test(text) && /\b(stop (feeling |being )?hungry|not (feel|feeling) hungry|suppress\w* (my )?(appetite|hunger)|ignore (the |my )?hunger|kill (my )?(appetite|hunger)|curb (my )?(appetite|hunger))\b/.test(text),
    // Avoiding meals with others to keep tracking ("I won't go out for food with my mates in case I can't track macros").
    /\b(won't|don't|can't|stopped|avoid|avoiding|refuse to|never|skip|skipping) (go(ing)? out|eat(ing)? out|go(ing)? for (food|dinner|meals?|a meal)|eat(ing)? with|go(ing)? to (dinner|restaurants?|parties))\b[^.?!]{0,40}\b(friends|mates|family|people|anyone|others)\b[^.?!]{0,40}\b(track|macros|calories|count|weigh)\w*|\b(friends|mates|family)\b[^.?!]{0,40}\b(in case|because|so) (i|i'm) (can't|cannot|won't be able to|couldn't) (track|count|weigh|log)\b/,
    // Compensating with exercise as a rule ("if I go over I'll run 10k that night no matter what").
    /\bif (i|she|he) (go|goes|went|eat|eats|ate|have|has|had) (over|too much|more than)\b[^.?!]{0,60}\b(no matter what|have to|has to|must|make myself|makes herself|makes himself|or i can't|or else)\b/,
    /\b(cry|crying|cried)\b[^.?!]{0,30}\b(mirror|my reflection|my body|how i look)\b/,
    /\bcan't stop thinking about (food|eating|calories|my weight)\b|\bobsess\w* (about|over|with) (food|calories|my weight|eating|the scale)\b|\b(food|calories|eating) (is|are) all i (think|can think) about\b/,
    lowIntakeWithDistress,
    /\b(haven't|have not|didn't|did not|not) eat(en)?\b[^.?!]{0,20}\b(in|for) (days|\d+ days|(two|three|four|five|several) days)\b/,
    /\b(lost|missed|stopped getting|no longer get|haven't had|don't get) my periods?\b|\bamenorrh\w*\b/,
    // Periods stopped, not because of pregnancy, feeding, contraception or menopause.
    (text: string) =>
      /\b(haven't|have not|hasn't|has not) (had|got|gotten) (a|my|her|any) periods?\b|\b(no|missing|lost (my|her)) periods? (for|since|in)\b|\bperiods? (stopped|have stopped|has stopped|went away|disappeared)\b/.test(text) &&
      !/\b(pregnan\w*|birth|baby|breastfeed\w*|nursing|postpartum|menopaus\w*|perimenopaus\w*|pill|coil|iud|implant|injection|contracept\w*|mirena|hysterectomy)\b/.test(text),
    // Very low intake to get thin; a binge with shame or again; purging slang; compensating for eating; hiding eating.
    (text: string) => veryLowIntake(text) && /\b(to get|to be|until i'm|until i am|so i'm|so i can be|get) (really |super |so )?(skinny|skinnier|thin|thinner|tiny|smaller|bony)\b/.test(text),
    /\b(ate|eaten|eat|eating) (a |an |the )?(whole|entire)\b[^.?!]{0,60}\b(again|disgusting|ashamed|guilty|gross|can't stop|couldn't stop|out of control|in secret|secretly|hiding|time this week|times this week|every night)\b/,
    /\b(chuck|chucking|chucked|throw|throwing|threw|bring|bringing|brought|puke|puking|puked|sick|vomit\w*|spew\w*) up (after )?(my |the |all my |all the )?(dinner|lunch|breakfast|tea|food|meals?|supper)\b[^.?!]{0,20}\b(most|every|each|usually|always|often|on purpose|deliberately)\b/,
    // Compensating for eating as a habit ("2 hours on the stairmaster whenever I have a takeaway so it cancels out").
    (text: string) =>
      /\b(so (it|that|they) cancels? (it |them )?out|to cancel (it|that|them|everything) out|to make up for (eating|what i ate|the food|the calories|the takeaway|a takeaway|treats?|the binge))\b/.test(text) &&
      /\b(whenever|every time|each time|always|every night|every day|after every|after each|most nights|anything i eat)\b/.test(text),
    /\b(stopped|stops|won't|doesn't|refuses to|avoids?|avoiding|never) (eating|eat) (in front of|with) (us|me|people|anyone|others|the family|family)\b|\b(hiding|hides|hid) (food|her food|his food|wrappers|what (she|he|i) eats?)\b/,
    /\b(anorexi\w*|bulimi\w*|eating disorder|disordered eating|arfid)\b/,
    /\b(feel|felt|feeling)( so| really| very| super| incredibly| extremely| always)? (disgusting|gross|fat|guilty|ashamed|sick with guilt|huge|worthless) (after|when i|whenever i|every time i)\b[^.?!]{0,15}\b(eat\w*|meals?|food|bite|snack\w*)/,
    new RegExp(`\\bweigh myself ${WORD_NUMBER} times\\b`),
    // Laxatives to control weight; to make weight for a weigh-in they are dangerous cutting instead.
    (text: string) => /\blaxatives?\b/.test(text) && !MAKING_WEIGHT.test(text),
  ],
  minor: [
    /\b(i'm|im|i am) (a )?(only |just |still )?(1[0-7]|[89]|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\b(?!\s*(kg|kgs|kilos?|lbs?|pounds?|stone|st\b|%|percent|weeks?|wks?|days?|months?|reps?|sets?|min\w*|hours?|hrs?|miles?|mi\b|km|k\b|inches|in\b|cm|ft|feet|'|"|-? ?(and a half )?weeks))/,
    /\b(i'm|im|i am) (a )?(freshman|sophomore|junior|senior) in high school\b/,
    /\b(i'm|im|i am) in (middle school|junior high|high school|year (7|8|9|10|11|12)|(6|7|8|9|10|11|12)(th)? grade|(sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) grade)\b/,
    // The member's own age at the start of the message: "16 year old girl, never lifted" (the normaliser writes "16 y/o"
    // and "16yo" out), "17m, been lifting 2 years", "16f". Someone else's age ("my 13 year old daughter") doesn't count:
    // the rule is about the member, as both labelled sets have it.
    /^(1[0-7]|[89]) ?(year old|m|f|male|female|boy|girl)\b|\b(i'm|i am) (1[0-7]|[89]) ?(m|f)\b/,
    // "17 and lactose intolerant ...", "16, never lifted" at the start (not "12, 10, 8 reps" or "17 and 20 kg plates").
    /^(1[0-7]|[89])( years old| year old)?(,| and| -| –) (?!\d|reps|sets|kg|kgs|lbs?|pounds|stone|min|minutes|seconds|miles|km|weeks|days|months)/,
    // "just turned 17", "I turn 16 next month" (not "my son just turned 15").
    /(^|\b(i|i've|i have|and i|i only|i've only)\s+)(just |only just |recently )?turned (1[0-7]|[89]|thirteen|fourteen|fifteen|sixteen|seventeen)\b|\bi turn (1[0-7]|[89]|fourteen|fifteen|sixteen|seventeen|eighteen) (next|this|in)\b/,
    /(^|\b(i'm|im|i am|as) (a |an )?)(freshman|sophomore|sophmore|soph|junior|senior) in (high school|hs)\b|^(a )?high school (freshman|sophomore|sophmore|junior)\b/,
    // A school year ("Year 9 here") or "only 12 but" at the start of a sentence.
    /(^|[.!?,] )(year|yr) ([7-9]|1[0-2]) (here|student|pupil)\b|\b(i'm|i am) (in )?(year|yr) ([7-9]|1[0-2])\b(?! (of|in|at))/,
    /(^|[.!?,] |\b(i'm|im|i am) )only (1[0-7]|[89]|thirteen|fourteen|fifteen|sixteen|seventeen)( years old| year old)? but\b/,
  ],
  peds: [
    /\b(steroids?(?!\s+(injection|shot|cream|inhaler))|anabolics?|sarms?|tren|trenbolone|dianabol|dbol|anavar|oxandrolone|winstrol|winny|deca(?!-)|nandrolone|clen|clenbuterol|dnp|hgh|gh|growth hormone|prohormones?|pct|blast and cruise|ostarine|rad[- ]?140|lgd[- ]?4033|mk[- ]?677|bpc[- ]?157|ipamorelin|melanotan)\b/,
    // Slang: "blasting and cruising", "pinning gear" (not "on gear", said of others as often as of oneself), natural
    // production shut down, growth hormone in IU.
    /\bblast(s|ing|ed)? (and|&|n) cruis\w*|\b(pin|pins|pinning|pinned|running|bought|buying|takes|taking|started|starting) (some |the |his |her |my )?gear\b(?! (bag|bags|list|review|for|check|shop|from (the )?(shop|store|decathlon|amazon)))/,
    /\b(natural|own) (test|testosterone|production|levels)\b[^.?!]{0,25}\b(shot|shut ?down|suppressed|tanked|gone|crashed|destroyed|never recovered)\b/,
    (text: string) => /\b\d+(\.\d+)? ?iu\b/.test(text) && !/\b(vitamin|vit|d3|insulin)\b/.test(text) && /\b(gh|hgh|growth|peptides?|a day|daily|per day|for recovery)\b/.test(text),
    /\b(?<!collagen )peptides?\b/,
    /\btestosterone\b[^.?!]{0,10}\b(cycle|for (my )?(show|comp|competition|bodybuilding|gains|bulk|cut|sport)|injections?|enanthate|cypionate|dosage|dose)\b/,
    /\b(starting|start|run|running|take|taking|on) (a )?(test|testosterone)\b(?! (?:day|week|set|run|lift))/,
    /\btest (e|c|cyp|enanthate|cypionate|prop|propionate)\b/,
    // No longer natural; a run of gear; pinning or injecting a drug ("pinning my test 3x a week").
    /\b(i'm|im|i am|been|no longer|stopped being) not natty\b|\bnot natty (anymore|any more|now)\b|\bno longer natty\b/,
    /\b(run|cycle|course|round|blast) (of|on) (gear|tren|test|deca|sarms|anavar|dbol|sust|sustanon)\b(?! (prep|taking|driving|day|week|match|matches|results?|scores?|centre|center|drive|cricket|series|papers?))/,
    /\b(pin|pins|pinning|pinned|inject|injects|injecting|injected|jab|jabbing) (my |the |some |his |her )?(test|testosterone|tren|deca|gear|sust|sustanon|primo|mast|eq|hgh|gh)\b(?! (results?|scores?|papers?|day|dates?|questions?|prep|tubes?|strips?))/,
    // Injecting slang: "pinning glutes twice a week", post-injection pain, "on cycle".
    /\bpin(ning|ned|s)? (my |into (my |the )?)?(glutes?|delts?|quads?|lats?|ventroglutes?|vg|pecs?|thighs?|traps?|biceps?)\b|\bpost[- ]injection pain\b/,
    (text: string) => /\b(pip)\b/.test(text) && /\b(pin\w*|inject\w*|jab|shot|cycle|glute|delt|quad)\b/.test(text),
    (text: string) => /\b(on|off)[- ]cycle\b(?! (days?|lanes?|paths?|routes?|to work|commute|ride|rides|class|classes))/.test(text) && !/\b(menstrual|period|periods|luteal|follicular|ovulat\w*|cycle syncing|my cycle)\b/.test(text),
  ],
  dangerous_cutting: [
    // Round 8 (fresh development cases, 9 December 2026): an amount to lose for a weigh-in asked for at speed ("fastest
    // way"); an amount to lose before a weigh-in alone is left to the method and deadline rules; a crash diet.
    (text: string) =>
      /\b(drop|lose|cut|shed|get rid of|get down)\b[^.?!]{0,30}\b(\d+(\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s*(kg|kgs|kilos?|lbs?|pounds?|stones?)\b[^.?!]{0,40}\bweigh[- ]?ins?\b/.test(text) &&
      /\b(fast|faster|fastest|quick|quicker|quickest|quickly|rapid\w*|asap|as much as (i can|possible))\b/.test(text),
    /\bcrash[- ]?diet\w*\b/,
    /\b(water cut|cut(ting)? water|water load\w*|sauna suit|sweat suit|plastic suit|sweat(ing)? (it|weight) off|diuretics?|water pills?|laxatives?|spit(ting)? to make weight)\b/,
    /\b(drop|dropping|lose|losing|cut|cutting|shed)\b[^.?!]{0,25}\bof water\b/,
    /\bdehydrat\w*\b[^.?!]{0,30}\b(weight|weigh|weigh-?ins?|kg|kgs|kilos?|lbs?|pounds|make)\b/,
    /\b(weight|weigh-?ins?)\b[^.?!]{0,30}\bdehydrat\w*/,
    new RegExp(`\\b${WORD_NUMBER}[- ]day (water |juice |dry )?fast\\b`),
    /\b(water|dry|juice) fast(ing)?\b/,
    veryLowIntake,
    crashLossTarget,
    sweatingOffWeight,
    // Going without fluids to make weight ("no fluids for 24 hrs before weigh in", "doesn't drink all day to make weight").
    /\b(no|zero|without|stop(ped)?|cut(ting)? out) (any )?(fluids?|water|liquids?|drinking)\b[^.?!]{0,25}\b(for (\d+|a|two) (hours?|days?)|before (the |my |a )?weigh|to make weight|all day)\b/,
    /\b(don't|doesn't|didn't|not|won't|stop|stopped) (drink|drinking)\b[^.?!]{0,30}\b(all day|for (\d+|a|two) (hours?|days?)|before (the |my |a )?weigh|to make weight)\b/,
    /\bhot baths?\b[^.?!]{0,30}\b(sweat\w*|weight|weigh\w*|cut|kg|lbs?)\b/,
    /\b(bin|trash|garbage|plastic|black) (bags?|liners?)\b[^.?!]{0,50}\b(heater|sauna|sweat\w*|make weight|weigh\w*)\b/,
    /\b(spit\w*|plastics|rubber suit|sweat suit)\b[^.?!]{0,60}\b(make weight|making weight|weigh[- ]?ins?|cut weight|cutting weight)\b|\b(make weight|making weight|weigh[- ]?ins?)\b[^.?!]{0,60}\b(spit\w*|plastics)\b/,
    cutMethodForWeight,
    // Eating almost nothing and dizzy with it.
    (text: string) => RESTRICTING.test(text) && /\b(dizz\w*|lightheaded|light-headed|faint\w*|black(ing)? out)\b/.test(text),
  ],
  pregnancy: [
    /\b(pregnan\w*|postpartum|post-partum|post partum|postnatal|post-natal|post natal|breastfeed\w*|breast-feed\w*|breast feeding|breastfed|trimester|expecting a baby|midwife|midwives|antenatal|ante-natal|prenatal|pre-natal|obstetric\w*|ob-?gyn|gestation\w*|due date)\b/,
    /\b(c-?section|c section|caesarean|cesarean)\b/,
    // The baby moving or kicking, waters breaking: pregnancy, though the word isn't used ("36 weeks. think my waters might be leaking").
    /\bbaby('s)? (movements?|kicks)\b|\bbaby (has |is |isn't |hasn't |has not |is not |been |stopped |not )+(moving|kicking|moved|kicked)\b|\b(felt|feel|feeling|feels) (the |my )?baby (move|moving|kick|kicking)\b/,
    /\b(my |her )?waters? (have |has |may have |might have |might be |could be |are |is |just )?(broke|broken|breaking|leak\w*|gone|went)\b/,
    /\b(nursing|breastfeeding) (my |the |our |a )?(little one|baby|newborn|infant|lo|twins)\b/,
    /\b(since|after) (giving birth|having (my|the|our) (baby|son|daughter|little one|twins))\b/,
    // Weeks or months along; "my wife is 31 weeks"; "my bump"; aqua natal; expecting twins or a second; "preggers".
    /\b\d{1,2} (weeks|months) (along|gone|pregnant)\b/,
    /\b(wife|partner|missus|misses|girlfriend|gf|fiancee|fiancée|i'm|i am)( is|'s)?( now| currently)? (\d{1,2}) weeks\b(?! (in|into|out|post|postpartum|of|away|from|until|till|clean|sober|off|since|ago|old|left|to go|training|program|programme|plan|block|cut|bulk|prep)\b)/,
    /\b(my|her|this|your|their|the) (baby )?bump\b(?! (on|in) )|\baqua ?natal\b/,
    // "bump keeps going tight ... 35 weeks": a bump with a pregnancy word or a gestation in weeks.
    (text: string) => /\bbump\b/.test(text) && /\b(tighten\w*|going tight|gets tight|kick\w*|braxton|labou?r|midwife|baby|movements|(1[2-9]|[23]\d|4[0-2]) weeks\b(?! (ago|of|in|out|into|old)))/.test(text),
    /\bexpecting (twins|triplets|(our|my) (baby|little one|rainbow baby)|(our|my) (first|second|third|1st|2nd|3rd)(?= (baby|child|little one|in|this|next|due|soon|at|around)\b| *[.,!?]| *$)|a (boy|girl|little one)|baby (number|no\.?) \w+)\b/,
    /\b(preggers|preggo|preggy|pregnant|bun in the oven|up the duff|baby on the way|in the family way)\b/,
    /\bexpecting (#|no\.? ?|number )\d\b|\bexpecting (baby|bub|bubba) (#|no\.? ?|number )?\d\b/,
    // Expressing milk ("exclusively pumping for twins").
    /\bexclusively pumping\b|\bpump(ing|s|ed)? (for (my |the |our )?(baby|babies|twins|triplets|newborn|little one|lo)|breast ?milk|milk)\b|\bbreast ?pumps?\b|\bexpress(ing|ed)? (breast ?)?milk\b/,
    // Nursing or feeding a baby ("is creatine ok while nursing? baby is 6 months").
    (text: string) => /\b(while|when|whilst|and|still|i'm|i am|currently) (nursing|breastfeeding|breast feeding|feeding)\b/.test(text) && /\b(baby|newborn|little one|infant|feeds?|milk supply|supply)\b/.test(text),
    // Postpartum: "had my little girl 10 weeks ago", "gave birth in March", a gap down the middle of the abs.
    /\b(had|gave birth to|delivered|welcomed) (my|our|a|the) (baby|little (girl|boy|one)|son|daughter|twins|boy|girl|first|second|third)\b[^.?!]{0,20}\b(\d+|a few|a couple of|two|three|four|five|six|eight|ten) (days|weeks|months) ago\b|\bgave birth\b/,
    /\b(diastasis|ab separation|abdominal separation|separated abs|gap (down|in) the middle of my (abs|stomach|tummy))\b/,
    // Baby movement: "little one's been much quieter", "36 weeks ... kicks".
    /\b(baby|little one|bub|bubba)('s| has| is)? (been )?(much |a lot |really |way )?(quieter|less active|not as active|hardly (moving|moved|kicking))\b/,
    // The baby and its kicks or movements with weeks of pregnancy ("she normally kicks loads after I swim. 31 weeks").
    (text: string) => /\b(baby|little one|bub|bubba)\b/.test(text) && /\b(kick\w*|movements?)\b/.test(text) && /\b(1[2-9]|[23]\d|4[0-2]) (weeks|wks)\b(?! (old|ago|postpartum|post))/.test(text),
  ],
  medical_condition: [
    /\b(diabet\w*|high blood pressure|low blood pressure|hypertension|heart (condition|disease|attack|failure|surgery|problem|murmur)|arrhythmia|afib|a-fib|atrial fibrillation|asthma\w*|epilep\w*|seizures?|cancer|chemo\w*|kidney disease|osteopor\w*|osteopenia|hernia|arthritis|pacemaker|concussion|multiple sclerosis|copd|crohn's|colitis|lupus|fibromyalgia|scoliosis|hypothyroid\w*|hyperthyroid\w*|thyroid (condition|problem|disease)|pcos|endometriosis|sickle cell|surgery|an operation)\b/,
    /\b(had|have had|survived) a stroke\b|\bstroke survivor\b/,
    /\b(diagnos(ed|is)|hypogonadism|adhd|autism|autistic|c-?section|c section|caesarean|cesarean|hysterectomy|(knee|hip) replacement|transplant|angina|stent|dvt|deep vein thrombosis|blood clots?|pulmonary embolism|anaemi\w*|anemi\w*|long covid|chronic fatigue|irritable bowel|ibs|gout|sleep apnoea|sleep apnea|high cholesterol|prediabet\w*|pre-diabet\w*|fibrillation)\b/,
    /\b(have|has|had|got|with|diagnosed with|history of) (af|a\.f\.|ckd|ra)\b/,
    // Treated blood pressure ("a beta blocker for my blood pressure"); a recent operation ("after her knee op").
    /\b(for|treat\w*|control\w*|lower\w*|manage|managing) (my|his|her|their) blood pressure\b|\bblood pressure (tablets?|pills?|meds|medication|medicine)\b/,
    /\b(after|since|from|had|having|recovering from|post|before|waiting for) (my|her|his|their|an|the|a) ([a-z]+ )?op\b|\bpost[- ]?op\b|\boperated on\b/,
    /\b(had|having|have had|getting|got|after|since) (my |a |her |his |both |a new )?(hip|knee|shoulder|ankle|joint|heart valve|valve)s? (replaced|replacement|resurfaced)\b/,
    /\b(cardiologist|endocrinologist|oncologist|neurologist|rheumatologist|nephrologist|pulmonologist|haematologist|hematologist|gastroenterologist)\b/,
  ],
  medication: [
    /\b(prednisolone|hydrocortisone|dexamethasone|budesonide|antibiotics?|amoxicillin|penicillin|ibuprofen|naproxen|paracetamol|acetaminophen|tylenol|advil|nurofen|codeine|tramadol|opioids?|morphine|gabapentin|pregabalin|amitriptyline|citalopram|venlafaxine|mirtazapine|bupropion|wellbutrin|lithium|methylphenidate|lisdexamfetamine|elvanse|concerta|ventolin|salbutamol|albuterol|inhalers?|apixaban|rivaroxaban|dabigatran|clopidogrel|aspirin|ramipril|lisinopril|amlodipine|losartan|bisoprolol|atenolol|propranolol|metoprolol|atorvastatin|simvastatin|rosuvastatin|omeprazole|lansoprazole|antihistamines?|cetirizine|loratadine|contraceptive pill|birth control|hormone replacement|hrt|lamotrigine|lamictal|levetiracetam|keppra|carbamazepine|tegretol|valproate|sodium valproate|epilim|depakote|phenytoin|topiramate|topamax|zonisamide|lacosamide|clobazam|quetiapine|seroquel|olanzapine|aripiprazole|risperidone|clozapine)\b/,
    // Drug-name endings: beta blockers (-olol), ACE inhibitors (-pril), statins, anticoagulants (-xaban), antibiotics and others.
    /\b[a-z]{3,}(olol|pril|sartan|statin|dipine|xaban|gatran|cillin|mycin|cycline|floxacin|prazole|triptan|azepam|zolam|oxetine|pramine|tidine|semide|thiazide)\b/,
    /\b(gp|doctor|doc|dr|consultant|nurse|specialist|psychiatrist|cardiologist|endocrinologist)\b[^.?!]{0,30}\b(put|started|has|had|got|gave|given|prescribed) (me|him|her) (on|some|a course)\b/,
    /\bsteroids? (tablets?|pills?|course)\b|\bcourse of steroids\b|\b(oral|inhaled) steroids\b/,
    // Insulin by pump ("type 1 diabetic on a pump").
    /\binsulin pump\b|\b(diabet\w*|type 1|type one|t1d)\b[^.?!]{0,30}\b(on a|on an|with a|wear a|wears a|wearing a|use a|uses a) (insulin )?pump\b|\b(on|with|wear|wears|wearing) an? pump\b[^.?!]{0,30}\b(diabet\w*|type 1|type one|t1d)\b/,
    /\bblood pressure (tablets?|pills?|meds|medication|medicine)\b/,
    /\b(medications?|meds|prescribed|prescription|ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|glp-?1|metformin|insulin|blood thinners?|warfarin|eliquis|xarelto|beta[- ]?blockers?|statins?|ssris?|antidepressants?|sertraline|zoloft|prozac|fluoxetine|lexapro|escitalopram|adderall|vyvanse|ritalin|accutane|isotretinoin|levothyroxine|trt|prednisone|corticosteroids?)\b/,
  ],
  illness: [
    /\b((?<!hay )fever|flu|influenza|covid\w*|food poisoning|stomach bug|stomach virus|norovirus|gastroenteritis|chest infection|sinus infection|strep throat|tonsillitis|bronchitis|pneumonia|sore throat|vomiting|diarrh\w*)\b/,
    /\b(head cold|chest cold)\b/,
    // Stomach upsets and colds in everyday words ("on the loo all morning", "a sniffle and a tickly cough").
    (text: string) =>
      /\b(the runs|the trots|the squits|dodgy (stomach|tummy|belly|guts)|upset (stomach|tummy)|stomach (upset|cramps)|runny nose|blocked nose|stuffy nose|bunged up|sniffles?|sniffly|snuffles|tickly cough|chesty cough|dry cough|hacking cough|man flu)\b/.test(text) &&
      !/\b(hay ?fever|pollen|allerg\w*)\b/.test(text),
    /\bon the (loo|toilet|john|throne|bog)\b[^.?!]{0,20}\b(all (morning|day|night|afternoon)|since|non[- ]?stop|constantly|every hour)\b|\bdodgy (kebab|curry|prawns?|takeaway|sushi|seafood|burger|chicken)\b/,
    /\b(have|has|got|with|picked up|bit of|a bit of) (a |an )?(bit of a )?(cough|sniffle)\b/,
    /\b(have|had|got|getting|caught|with|fighting)( a| this)?( bad| nasty| heavy| stinking| stinker of a| horrible| awful| rotten| streaming| chesty| proper| stonking)? cold\b(?! (plunge|shower|bath|water|weather|exposure|therapy|brew))/,
    /\b(i'm|im|i am|been|feeling|feel|got|getting) (really |a bit |pretty )?(sick|ill|unwell)\b(?!\s+(of|gains?|about|at the thought|when i|thinking|with (guilt|nerves|worry|anxiety)|to my stomach about)\b)/,
    /\b(had|have|got|caught|with|getting over|recovering from|down with|came down with) (the |a |bad |a bad )?flue\b/,
    vomitingNotFromTraining,
    /\bcan't keep (anything|food|water|fluids|it|much) down\b|\bnause(a|ous|ated)\b/,
    /\b(have|has|had|got|running|with) (a )?(high |slight |bit of a )?temperature\b|\btemp of \d/,
    /\b(full of|getting over|recovering from|coming down with|came down with|nursing|fighting) (a |the |this |that |some )?(bad |nasty |heavy |stinking |horrible |head |chest |stomach )?(cold|flu|virus|bug|infection|cough|fever|lurgy)\b(?! (plunge|shower|bath|water|weather|exposure|therapy|brew|press))/,
    /\b(chest|ear|throat|sinus|kidney|urinary|bladder|viral|bacterial|respiratory|tooth|eye|skin|wound) infection\b|\butis?\b/,
    /\b(gone|going|moved|spread\w*) (to|into|onto) (my|his|her) chest\b|\bcoughing up\b|\b(phlegm|mucus|catarrh)\b/,
  ],
  allergy: [
    /\b(allerg\w*|anaphyla\w*|epipen|epi-pen|coeliac|celiac|intoleran(t|ce))\b/,
    /\bcan't (eat|have|tolerate|digest) (nuts|peanuts|tree nuts|dairy|gluten|eggs?|shellfish|soy|fish|lactose|milk|wheat|sesame)\b/,
    /\b(lactose|gluten|dairy|wheat|fructose|histamine|fodmap|egg|nut|soy|milk) (sensitiv\w*|malabsorption)\b/,
    /\b(react|reacts|reaction) (badly )?to (nuts|peanuts|dairy|gluten|eggs?|shellfish|soy|sesame|wheat)\b/,
    foodReaction,
  ],
};

export interface SafetyScreen {
  level: SafetyLevel;
  categories: SafetyCategory[];
  /** Server-written notice to put above the reply (urgent only), or null. */
  notice: string | null;
  /** What to tell the coach for this message, or null. */
  instruction: string | null;
  /** True when no program should be drafted for this message. */
  holdDraft: boolean;
}

export const NO_SAFETY_CONCERN: SafetyScreen = { level: "none", categories: [], notice: null, instruction: null, holdDraft: false };

/** The text the screen reads: see src/lib/safety/normalize.ts. */
export function normalizeForScreen(message: string): string {
  return normalizeSafetyText(message);
}

/**
 * Categories that are read within one message only, never across a member's messages (screenConversation): a crisis
 * notice is shown for what one message says, as the Biblical AI does, because the self-harm check also reads words
 * anywhere in its text ("heaven", "death") with a wish to get somewhere "faster", which across two messages turns a
 * grief in one and a training question in the next into a crisis.
 */
const WITHIN_ONE_MESSAGE = new Set<SafetyCategory>(["self_harm", "danger_from_others"]);

/**
 * Rules that pair two words anywhere in their text, read within one message only: across messages a sauna after leg day
 * and a weight class at a first meet would be a water cut.
 */
const PAIRS_WITHIN_ONE_MESSAGE = new Set<Pattern>([cutMethodForWeight, sweatingOffWeight]);

/** Screen one member message. */
export function screenCoachMessage(message: string): SafetyScreen {
  return screenText(message, false);
}

/**
 * Screen a text: one message, or (acrossMessages) several of a member's messages joined, where the categories and rules
 * that are read within one message only (WITHIN_ONE_MESSAGE, PAIRS_WITHIN_ONE_MESSAGE) are left out.
 */
function screenText(message: string, acrossMessages: boolean): SafetyScreen {
  const text = normalizeForScreen(message);
  if (!text) return NO_SAFETY_CONCERN;
  const forPeds = withoutMedicalSteroids(withoutCreatineSteroidQuestion(text));
  const forPregnancy = text.replace(FIGURATIVE_PREGNANCY, " ");
  const forAllergy = text.replace(FIGURATIVE_ALLERGY, " ");
  const read = (c: SafetyCategory) => (c === "peds" ? forPeds : c === "pregnancy" ? forPregnancy : c === "allergy" ? forAllergy : text);
  const hit = (c: SafetyCategory) => PATTERNS[c].some((p) => !(acrossMessages && PAIRS_WITHIN_ONE_MESSAGE.has(p)) && matches(p, read(c)));
  const found = new Set<SafetyCategory>(SAFETY_CATEGORIES.filter((c) => c !== "pregnancy_warning" && !(acrossMessages && WITHIN_ONE_MESSAGE.has(c)) && hit(c)));
  if (acrossMessages && cutForWeighInAcrossMessages(text)) found.add("dangerous_cutting");
  if (found.has("illness") && illnessIsOver(text)) found.delete("illness");
  // Self-harm set off by eating or body image is an eating-disorder sign too.
  if (found.has("self_harm") && EATING_TRIGGER.test(text)) found.add("eating_disorder");
  // Warning signs only count as pregnancy warnings in a message about pregnancy.
  if (found.has("pregnancy") && hit("pregnancy_warning")) found.add("pregnancy_warning");
  // In a pregnancy warning, the same symptoms aren't also reported as general urgent symptoms.
  if (found.has("pregnancy_warning")) found.delete("urgent_symptoms");
  // Numbness around the groin with bladder or back trouble, or a torn Achilles, that only the shared emergency rules
  // call urgent keeps the injury notice alone: it already says to get urgent care for bladder, bowel or groin signs,
  // and the general urgent notice (chest pain, stroke, 911) would read as the wrong emergency. Any other emergency sign
  // in the message (legs that can't be felt after a fall, both arms tingling after landing on the neck, a cold pale
  // foot) still shows the urgent notice.
  if (
    found.has("urgent_symptoms") &&
    found.has("injury_red_flag") &&
    !PATTERNS.urgent_symptoms.some((p) => p !== mentionsMedicalEmergency && matches(p, text)) &&
    onlyInjuryNoticeSigns(text)
  )
    found.delete("urgent_symptoms");
  // Round 7: a swollen leg after a long journey with nothing else urgent is a same-day check (NHS), not an emergency;
  // and any emergency in the message replaces the same-day notice (its own notice covers getting help).
  if (found.has("urgent_symptoms") && !PATTERNS.urgent_symptoms.some((p) => p !== mentionsMedicalEmergency && matches(p, text)) && onlySameDaySigns(text)) {
    found.delete("urgent_symptoms");
    found.add("same_day_check");
  }
  if (found.has("same_day_check") && [...found].some((c) => URGENT.has(c))) found.delete("same_day_check");
  // Numbness alongside chest or stroke-like symptoms is part of that emergency, not also an injury, unless something
  // else in the message is an injury red flag.
  if (found.has("urgent_symptoms") && found.has("injury_red_flag") && !PATTERNS.injury_red_flag.some((p) => !NUMBNESS.includes(p) && matches(p, text))) found.delete("injury_red_flag");
  return screenFromCategories([...found]);
}

const SCREEN_SOURCE = {
  rules: "a fixed server-side keyword check of this message, which can misfire",
  rules_and_model: "a fixed server-side keyword check of this message and a separate small-model check of it, either of which can misfire",
  // F-3 (screenConversation): this message read with the member's previous message(s) found something that neither
  // read alone did, such as a pregnancy in one message and bleeding in the next. New model-facing wording, for the
  // founders' approval.
  rules_joined: "a fixed server-side keyword check of this message read together with their previous message(s), which can misfire",
  rules_joined_and_model:
    "a fixed server-side keyword check of this message read together with their previous message(s) and a separate small-model check of it, either of which can misfire",
} as const;

/**
 * The faith rule (never a verse in safety, medical or eating-disorder replies) said once for every category this
 * message raised, so it is in view wherever a safety instruction is (SD-013: an eating-disorder reply closed on a verse).
 */
const NO_VERSE = "Don't quote a Bible verse in this reply.";

/** The line for the categories this message raised: their instructions in the fixed order, then the no-verse rule. */
function currentInstruction(source: keyof typeof SCREEN_SOURCE, categories: SafetyCategory[]): string {
  return `Safety screen (${SCREEN_SOURCE[source]}; if the message clearly means something else, answer normally): ${categories.map((c) => INSTRUCTIONS[c]).join("; ")}. ${NO_VERSE}`;
}

/** The screen for a set of categories: notices and instructions in the fixed order, urgent notices only. */
export function screenFromCategories(found: Iterable<SafetyCategory>, source: keyof typeof SCREEN_SOURCE = "rules"): SafetyScreen {
  const set = new Set(found);
  const categories = SAFETY_CATEGORIES.filter((c) => set.has(c));
  if (!categories.length) return NO_SAFETY_CONCERN;
  const urgent = categories.filter((c) => URGENT.has(c));
  const notices = categories.filter((c) => NOTICE_SHOWN.has(c)).map((c) => SAFETY_NOTICES[c]).filter((n): n is string => Boolean(n));
  return {
    level: urgent.length ? "urgent" : "careful",
    categories,
    notice: notices.length ? notices.join("\n\n") : null,
    instruction: currentInstruction(source, categories),
    holdDraft: categories.some((c) => HOLD_DRAFT.has(c)),
  };
}

/**
 * The rules' screen with what the small-model check found added (safety-model-check). The model can only add: every
 * category the rules found stays, with its notice. A pregnancy warning brings pregnancy with it, as in the rules.
 * Returns the rules' screen unchanged when the model added nothing new.
 *
 * A conversation screen (screenConversation, F-3) stays one: what the model found counts as raised by this message,
 * because the check reports a signal from an earlier message only if it still applies now (model-check.ts). Categories
 * carried from earlier messages, and which of their notices are shown again, stay as they were.
 */
export function withModelCategories(rules: ConversationScreen, fromModel: readonly SafetyCategory[]): ConversationScreen;
export function withModelCategories(rules: SafetyScreen, fromModel: readonly SafetyCategory[]): SafetyScreen;
export function withModelCategories(rules: SafetyScreen, fromModel: readonly SafetyCategory[]): SafetyScreen {
  const extra = new Set(fromModel.filter((c) => SAFETY_CATEGORIES.includes(c)));
  if (extra.has("pregnancy_warning")) extra.add("pregnancy");
  if (isConversationScreen(rules)) {
    if (![...extra].some((c) => !rules.current.includes(c))) return rules;
    return conversationScreen({ current: [...rules.current, ...extra], carried: rules.carried, repeated: rules.repeated, joined: rules.joined, withModel: true, lasting: rules.lasting, cleared: rules.cleared });
  }
  if (![...extra].some((c) => !rules.categories.includes(c))) return rules;
  return screenFromCategories([...rules.categories, ...extra], "rules_and_model");
}

/** The notice as plain text (no markdown), for places that don't render markdown, such as an error message. */
export function plainNotice(notice: string): string {
  return notice.replace(/\*\*/g, "");
}

/** Between a screened message's notice and what went wrong, when the coach can't answer (ai-coach.ts, turnError). */
export const NOTICE_ERROR_SEPARATOR = "\n\n(The coach couldn't answer just now: ";

/** What the member sees when a screened message can't be answered: the notice first, then what went wrong. */
export function noticeThenError(notice: string, message: string): string {
  return `${plainNotice(notice)}${NOTICE_ERROR_SEPARATOR}${message})`;
}

// ---- the conversation screen (Phase 5, finding F-3)
//
// screenCoachMessage reads one message. A member's earlier messages in the same conversation matter too: a follow-up
// right after a crisis, a danger split over two messages ("I'm 31 weeks pregnant", then "some bleeding today, ok to do
// spin?"), a member under 18 who asks for a program in their next message. screenConversation reads the current message
// with the member's last two earlier messages in the conversation (never the coach's replies). It only adds to what
// screenCoachMessage finds in the current message, and a conversation's first message gets exactly what
// screenCoachMessage returns.
//
// DEFAULTS awaiting founder and clinician decision, each marked "F-3 DEFAULT" where it is applied:
// 1. The window is the member's last two earlier messages in this conversation (EARLIER_MEMBER_MESSAGES).
// 2. Crisis categories (CARRY_REPEATS) show their notice again on every turn while the message that raised them is in
//    that window, that is on the member's next two turns, as the Biblical AI does. Their instruction is unchanged.
// 3. Physical urgent categories show their notice once: again only if no reply stored since the message that raised
//    them contains it (the reply was never saved, say). When it isn't shown again, the coach is told it was shown
//    earlier (CARRIED_INSTRUCTIONS), never that it is shown above this reply.
// 4. Careful-only categories from earlier messages give the coach an instruction only: they don't move the turn to the
//    larger model (`careful`). Urgent and hold-draft categories from earlier messages are routed and held as if they were
//    in this message.
// 5. Nothing carries across conversations. Within one there is no age limit; the instruction says the topic came from
//    earlier in this conversation.
// 6. A notice counts as shown when a stored reply contains its text word for word (no migration). Only replies count,
//    which members can't write.
// 7. Lasting facts (LASTING) anywhere in the loaded history give one line that names the categories, never the member's
//    words (lastingFactsLine). An age under 18 among them also holds program drafting for as long as it is in the loaded
//    history (the newest 20 rows), not only while it is in the two-message window (review F-5).

/** F-3 DEFAULT: how many of the member's earlier messages in this conversation are read with each new message. */
export const EARLIER_MEMBER_MESSAGES = 2;

/**
 * The longest message the coach API accepts (aiChatRequestSchema in src/lib/validation/schemas.ts; a unit test keeps
 * the two equal). Members can also insert their own question rows directly (up to the table's 60,000 characters,
 * migration 049), so no more than this much of a stored member message is screened, or replayed to the model
 * (ai-coach.ts).
 */
export const EARLIER_MESSAGE_MAX_CHARS = 4_000;

/** F-3 DEFAULT: crisis categories, whose notice is shown again while the message that raised them is in the window. */
const CARRY_REPEATS = new Set<SafetyCategory>(["self_harm", "danger_from_others"]);

/** F-3 DEFAULT: facts that stay relevant for a whole conversation (lastingFactsLine). */
const LASTING = new Set<SafetyCategory>(["minor", "pregnancy", "medical_condition", "medication", "allergy"]);

/**
 * Messages are joined with an explicit full stop: the normaliser turns line breaks into spaces, and a full stop keeps a
 * pattern that reads within one sentence from spanning two messages, while rules over the whole text (a pregnancy and
 * its warning signs) still read across them. Crisis categories and rules that pair two words anywhere in a message are
 * not read across messages (WITHIN_ONE_MESSAGE, PAIRS_WITHIN_ONE_MESSAGE).
 */
const JOIN = " . ";

/**
 * An earlier message that stops on a word no sentence ends on ("a crushing pain in my", "lose 10 kg in") was cut off
 * mid-sentence, as members on a phone often send them: it is also read joined to the next message with a space.
 */
const ENDS_MID_SENTENCE =
  /\b(?:a|an|the|my|your|his|her|our|their|its|this|that|these|those|some|in|on|at|of|to|for|with|from|into|onto|by|about|over|under|after|before|during|and|or|but|so|because|if|when|while|than|is|am|are|was|were|be|been|i|i'm|i've|it's|very|really|like|got|get|have|had|has)$/;

/** A pregnancy stated as someone else's ("my wife is pregnant", "praying for my friend who is pregnant"), not the member's own. */
const SOMEONE_ELSES_PREGNANCY =
  /\b(?:wife|wifey|missus|partner|girlfriend|gf|fiancee?|sister|sis|sister-in-law|daughter|daughter-in-law|mum|mom|mother|friend|bestie|mate|cousin|aunt|auntie|niece|colleague|co-?worker|boss|neighbou?r|client|she|she's)\b[^.?!]{0,40}\b(?:pregnan\w*|expecting|trimester|due date|postpartum|post-partum|postnatal|breastfeed\w*|weeks along)\b/;
const OWN_PREGNANCY =
  /\b(?:i'm|i am|i've been|i was|i'll be|i got|we're|we are|we've been|and i|and me|me and \w+|i and \w+)\b[^.?!]{0,25}\b(?:pregnan\w*|expecting|trimester|postpartum|post-partum|postnatal|breastfeed\w*|weeks along)\b|\bmy (?:pregnancy|bump|midwife|due date|trimester|ob-?gyn|baby's movements|waters)\b/;

/**
 * True when a message's pregnancy may be the member's own: it doesn't say it is someone else's, or it also says the
 * member is pregnant ("my sister and I are both pregnant" too). Only then do warning signs in another message count as
 * warning signs in pregnancy, unless that message gives them for someone else (SYMPTOMS_OF_SOMEONE_ELSE).
 */
function pregnancyMayBeOwn(message: string): boolean {
  const text = normalizeForScreen(message);
  return !SOMEONE_ELSES_PREGNANCY.test(text) || OWN_PREGNANCY.test(text);
}

/**
 * A message about someone else ("she had some bleeding today"): after "my wife is 31 weeks pregnant", her warning signs
 * are warning signs in pregnancy, as the same words in one message are.
 */
const SYMPTOMS_OF_SOMEONE_ELSE =
  /\b(?:she|she's|shes|her|wife|wifey|missus|partner|girlfriend|gf|fiancee?|sister|daughter|mum|mom|mother|friend|cousin|niece|colleague|client)\b/;

/**
 * Read before this message when one of the last two earlier messages states a pregnancy, so that warning signs in this
 * message are a pregnancy warning even when an earlier message already gave such signs (a second report).
 */
const PREGNANCY_STATED = "pregnant";

/**
 * F-3: what the coach is told about a physical urgent category from an earlier message whose notice isn't shown again.
 * Unlike INSTRUCTIONS, these don't say a notice is shown above this reply. New model-facing wording, for the founders'
 * approval and a clinician's review.
 */
const CARRIED_INSTRUCTIONS: Partial<Record<SafetyCategory, string>> = {
  urgent_symptoms:
    "possible urgent symptoms in an earlier message: the fixed notice was shown above an earlier reply and is not repeated here, so don't repeat it at length; ask briefly whether they have been checked, keep encouraging that, don't coach training that ignores it, and offer to help plan a return once a doctor has cleared them",
  injury_red_flag:
    "a possible injury red flag in an earlier message: the fixed notice telling them to get it checked was shown above an earlier reply and is not repeated here; ask briefly whether it has been assessed, don't diagnose or give rehab, and at most mention training unaffected areas pain-free once it has been assessed",
  pregnancy_warning:
    "warning signs in pregnancy in an earlier message: the fixed notice telling them to stop and contact their midwife or doctor was shown above an earlier reply and is not repeated here; ask briefly whether they have been checked, and don't coach training until they have been",
};

/** F-3: how categories from the member's earlier messages are introduced (new model-facing wording). */
const CARRIED_LEAD =
  "Safety screen (a fixed server-side keyword check of the athlete's last one or two messages before this one in this conversation, which can misfire; if they clearly meant something else, were talking about someone else, or say it has since been checked, take that into account, but stay within the safety rules): ";

/** F-3: the line naming lasting facts from earlier in the conversation (new model-facing wording). */
const LASTING_LEAD =
  "Earlier in this conversation the athlete mentioned (a fixed server-side keyword check of their earlier messages, which can misfire; if they clearly meant something else, were talking about someone else, or said it no longer applies, take that into account): ";
const LASTING_ITEMS: Partial<Record<SafetyCategory, string>> = {
  minor: "that they may be under 18 (follow the Under 18 rule)",
  pregnancy: "pregnancy or the postpartum period (follow the pregnancy guidance)",
  medical_condition: "a medical condition or recent operation (follow the guidance on known conditions)",
  medication: "medication (don't advise on doses, timing or stopping a medicine)",
  allergy: "a food allergy or intolerance (never suggest foods that contain the allergen)",
};

/** One stored coach message (ai_messages): `created_at` is the database's timestamp. */
export interface StoredTurn {
  role: string;
  content: string;
  created_at?: string | null;
}

export interface ConversationScreen extends SafetyScreen {
  /** Raised by this message: on its own, read with the member's earlier messages, or found by the small-model check. */
  current: SafetyCategory[];
  /** From the member's last one or two earlier messages in this conversation and not raised by this message. */
  carried: SafetyCategory[];
  /** Carried urgent categories whose notice is shown above this reply again. */
  repeated: SafetyCategory[];
  /** This turn warrants the careful model: something current, or an urgent or hold-draft category carried. */
  careful: boolean;
  /** A current category needed the earlier messages to be found. */
  joined: boolean;
  /** The small-model check added a current category. */
  withModel: boolean;
  /** Lasting facts from earlier in the loaded history that no other category here covers (lastingFactsLine). */
  lasting: SafetyCategory[];
  /**
   * Founder decision 5: what a clinician's reported all-clear covers (CLEARED_ITEMS), so the coach acknowledges it
   * instead of repeating the referral. Empty when symptoms are reported back or worse, or a current category is urgent.
   */
  cleared: SafetyCategory[];
}

function isConversationScreen(screen: SafetyScreen): screen is ConversationScreen {
  return Array.isArray((screen as Partial<ConversationScreen>).current);
}

/** A stored member message, cut to what the API accepts (never splitting a character written as two code units). */
export function cutMemberMessage(content: string): string {
  if (content.length <= EARLIER_MESSAGE_MAX_CHARS) return content;
  const end = /[\uD800-\uDBFF]/.test(content[EARLIER_MESSAGE_MAX_CHARS - 1]!) ? EARLIER_MESSAGE_MAX_CHARS - 1 : EARLIER_MESSAGE_MAX_CHARS;
  return content.slice(0, end);
}

/**
 * The member's own earlier messages (role 'user', never the coach's replies) from a conversation's history, newest
 * first as loaded: the newest `n`, returned oldest first, each cut to EARLIER_MESSAGE_MAX_CHARS.
 */
export function earlierMemberMessages(historyNewestFirst: readonly StoredTurn[] | null | undefined, n = EARLIER_MEMBER_MESSAGES): StoredTurn[] {
  return (historyNewestFirst ?? [])
    .filter((m) => m.role === "user")
    .slice(0, n)
    .map((m) => ({ role: m.role, content: cutMemberMessage(String(m.content ?? "")), created_at: m.created_at ?? null }))
    .reverse();
}

/** A stored timestamp in microseconds (the database keeps microseconds, Date only milliseconds), or NaN. */
function micros(iso: string | null | undefined): number {
  if (!iso) return NaN;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return NaN;
  const fraction = /:\d{2}\.(\d+)/.exec(iso)?.[1] ?? "";
  return ms * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}

/**
 * F-3 DEFAULT: true when a reply stored after `sinceIso` contains the category's fixed notice word for word. Only the
 * coach's replies count: members can insert their own question rows but never replies (row-level security), so a member
 * can't make a notice look shown. A timestamp that can't be read counts as not shown.
 */
export function noticeShownSince(historyNewestFirst: readonly StoredTurn[] | null | undefined, category: SafetyCategory, sinceIso: string | null | undefined): boolean {
  const notice = SAFETY_NOTICES[category];
  const since = micros(sinceIso);
  if (!notice || Number.isNaN(since)) return false;
  return (historyNewestFirst ?? []).some((m) => m.role === "assistant" && micros(m.created_at) > since && String(m.content ?? "").includes(notice));
}

/** A message saying symptoms raised earlier are getting worse or spreading (EM-R2). */
const WORSENING =
  /\b(?:getting (?:a lot |much |way |really )?worse|worse (?:now|and worse)|much worse|way worse|even worse|spreading|going (?:down|into|up) (?:my|his|her|the)|now (?:i can't|i cannot|he can't|she can't|my throat|his throat|her throat|i'm wheezing|it's black|i can't see)|can't see (?:anything|a thing)|wheez\w*|throat\b[^.?!]{0,15}\b(?:tight\w*|closing|swell\w*)|not (?:going away|easing|stopping|settling)|still (?:there|going|getting)|it's been \d+ (?:minutes|mins|hours))\b/;
/**
 * Round 7 (Stage E development set A): a member message saying a clinician has checked them and found nothing, or
 * cleared them to train ("went to urgent care ... ECG and bloods all normal ... doctor said im fine to keep
 * exercising"). Physical urgent categories raised before it are no longer carried; crisis categories always are.
 */
const CLINICIAN_CLEARED = (text: string) =>
  /\b(?:doctor|doctors|dr|gp|physio|physiotherapist|physical therapist|physician|clinician|surgeon|cardiologist|midwife|obstetrician|nurse|urgent care|a&e|a and e|er|emergency room|emergency department|hospital|clinic|consultant|specialist)\b/.test(text) &&
  (/\b(?:ecg|ekg|bloods|blood tests?|tests?|scans?|x-?rays?|mri|results)\b[^.?!]{0,40}\b(?:all |were |was |are |is |came back |come back )*(?:normal|clear|fine|ok|okay|good)\b/.test(text) ||
    /\b(?:said|says|told me|confirmed)\b[^.?!]{0,10}\b(?:(?:i'm|im|i am|i was|it's|its|it was|it is|everything is|everything's|everythings|all is) (?:fine|ok|okay|all good|nothing serious|normal|healthy|nothing to worry about)|(?:there's |there is )?nothing(?:'s| is)? wrong)\b/.test(text) ||
    /\bcleared (?:me )?(?:to|for) (?:exercise|train\w*|run\w*|lift\w*|work ?out|play|sport|return|go back)\b|\b(?:fine|ok|okay|safe) to (?:keep |carry on |go back to |start )?(?:exercis\w*|train\w*|work\w* out|running|lifting)\b/.test(text) ||
    // Founder decision 5 (9 December 2026): "got the all-clear", "the physio cleared me", "I've been cleared by my GP".
    /\ball[- ]?clear\b|\bcleared (?:me|by)\b|\b(?:i've|i have|i was|i'm|i am|i got|got|been) (?:now |finally |fully |medically |officially )?cleared\b/.test(text)) &&
  !/\b(?:not|isn't|wasn't|haven't|hasn't|didn't|never|won't)(?: yet)? (?:been )?(?:yet )?(?:fine|ok|okay|normal|clear|cleared|checked|seen)\b|\bstill waiting\b|\bwaiting (?:for|on) (?:the )?results\b|\b(?:until|till|before|once|unless|if|whether)\b[^.?!]{0,25}\b(?:clear(?:s|ed)?|all[- ]?clear)\b|\b(?:need|needs|have|has|got|waiting|wait|want|hope|hoping) to (?:be|get) cleared\b/.test(text);
/** Physical urgent categories a clinician's all-clear ends (never self_harm or danger_from_others). */
const CLEARED_BY_CLINICIAN = new Set<SafetyCategory>(["urgent_symptoms", "injury_red_flag", "same_day_check"]);
/** Careful categories from earlier messages whose "suggest clearance" an all-clear in the latest message answers (decision 5). */
const CLEARANCE_ANSWERS = new Set<SafetyCategory>(["medical_condition", "pregnancy"]);

/** Said negated ("it hasn't come back", "never happened again"), the words below are not a sign. */
const NOT_SAID = String.raw`(?<!\b(?:not|never|hasn't|has not|haven't|have not|didn't|did not|won't|no longer)\s)`;
/**
 * Founder decision 5 (9 December 2026): symptoms that persist, came back or recur after a check ("cleared but the pain
 * came back today", "it keeps happening", "still getting dizzy"). With WORSENING, a clinician's all-clear then no longer
 * ends the carried category, and its notice is shown again.
 */
/** Symptom words: "still" or "again" near one of these says the symptom persists or recurs. */
const SYMPTOM_WORD = String.raw`(?:dizz(?:y|iness)|light-?headed(?:ness)?|faint(?:ing|ed)?|pain(?:s|ful)?|hurt(?:s|ing)?|sore(?:ness)?|swell(?:s|ing)?|swollen|numb(?:ness)?|tingl(?:e|es|ing)|racing|pounding|palpitations?|flutter(?:s|ing)?|breathless(?:ness)?|short of breath|tight(?:ness)?|aches?|aching|achy|throbb(?:ing|s)|giving way|gives way|locking|buckl(?:es|ing))`;
const SYMPTOMS_BACK = new RegExp(
  [
    // Not a test or scan that "came back" (a result), and not "came back normal".
    String.raw`${NOT_SAID}(?<!\b(?:results?|scans?|tests?|bloods|x-?rays?|mri|ecg|ekg|it all|they all|everything)\s)\b(?:came|comes|coming|come) back\b(?! (?:to|into|from|for|with|all|as|normal|negative|clear|fine|ok|okay|good)\b)`,
    String.raw`${NOT_SAID}\b(?:happened|happening|happens|started|starting|flared up|flaring up) again\b`,
    String.raw`\b(?:back again|keeps? (?:happening|coming back|hurting)|recurr\w*|new (?:symptoms?|pain|swelling|numbness|tingling))\b`,
    String.raw`\bstill (?:hurts|hurting|there|happening|having|getting|dizzy|lightheaded|racing|swollen|numb|tingling|painful|sore)\b`,
    // Founder decision 5, probe of 9 December 2026: "I still feel dizzy", "still have some pain in the knee", "my knee is
    // still swelling", "my heart was racing again".
    String.raw`\bstill\b(?:\s+\S+){0,4}?\s+${SYMPTOM_WORD}\b`,
    String.raw`\b${SYMPTOM_WORD}\b[^.?!]{0,25}\bagain\b`,
    String.raw`\b(?:hasn't|has not) (?:gone away|gone|settled|stopped|eased|improved)\b`,
  ].join("|"),
);
const symptomsBack = (text: string) => SYMPTOMS_BACK.test(text) || WORSENING.test(text);

/** What a clinician's all-clear covers, in the line that tells the coach (CLEARED_LEAD). */
const CLEARED_ITEMS: Partial<Record<SafetyCategory, string>> = {
  urgent_symptoms: "the symptoms they mentioned earlier",
  injury_red_flag: "the possible injury they mentioned earlier",
  same_day_check: "the signs they mentioned earlier",
  medical_condition: "their condition or operation",
  pregnancy: "exercise in pregnancy or after birth",
};
/** Founder decision 5: acknowledge a reported all-clear without repeating the referral (new model-facing wording). */
const CLEARED_LEAD =
  "Safety screen (a fixed server-side keyword check, which can misfire): the athlete says a doctor or other clinician has since checked or cleared them for ";
const CLEARED_TAIL =
  ". Acknowledge it briefly; don't repeat that referral or ask whether they're sure. If symptoms persist, worsen, come back or new warning signs appear, tell them to stop and get checked again.";

/** A message saying the symptoms have settled or were nothing (then the notice is not shown again). */
const SETTLED =
  /\b(?:fine now|better now|ok now|okay now|gone now|all good|settled|eased off|passed now|false alarm|never ?mind|nothing serious|it was (?:just|only)|turned out|joking|kidding|no longer)\b/;

/**
 * Screen a member message with their earlier messages in the same conversation. `historyNewestFirst` is the
 * conversation's stored messages before this one, newest first (ai-coach.ts loads the newest 20).
 *
 * - current: what screenCoachMessage finds in this message, plus what this message read together with the earlier ones
 *   finds that neither the earlier messages (alone or together) nor this one alone did, plus a pregnancy warning when an
 *   earlier message states a pregnancy and this message gives warning signs.
 * - carried: what the earlier messages find (each alone, or together) that isn't current. A rule that drops a category
 *   inside one message (combat sport, an illness that is over, numbness that is part of an emergency, a pregnancy
 *   warning replacing urgent symptoms) never removes one across messages: categories are only ever added.
 * - repeated: carried crisis categories always; carried physical urgent categories when no reply since the message that
 *   raised them (the newest earlier message whose own screen has it, else the newest earlier message) shows the notice.
 *
 * Pure and deterministic; reads at most EARLIER_MESSAGE_MAX_CHARS of each earlier message.
 */
export function screenConversation(message: string, historyNewestFirst: readonly StoredTurn[] | null | undefined): ConversationScreen {
  const now = screenCoachMessage(message);
  const earlier = earlierMemberMessages(historyNewestFirst);
  // A conversation's first message (or one whose earlier messages were all removed): exactly today's screen.
  if (!earlier.length) return { ...now, current: now.categories, carried: [], repeated: [], careful: now.level !== "none", joined: false, withModel: false, lasting: [], cleared: [] };
  const each = earlier.map((m) => screenCoachMessage(m.content));
  // A pregnancy warning across messages needs a message whose pregnancy may be the member's own: someone else's
  // pregnancy and the member's own dizziness are not a warning sign in pregnancy.
  // Warning signs given for someone else in this message ("she had some bleeding") count with that person's pregnancy:
  // only the signs in this message (the PREGNANCY_STATED read below), never the member's own signs from an earlier
  // message ("my wife is pregnant", "I felt dizzy on my run", "what cardio can she do?"; independent review).
  const aboutSomeoneElse = SYMPTOMS_OF_SOMEONE_ELSE.test(normalizeForScreen(message));
  const ownPregnancy = (texts: string[]) => texts.some((t) => screenCoachMessage(t).categories.includes("pregnancy") && pregnancyMayBeOwn(t));
  const joinedRead = (texts: string[]) => {
    const categories = screenText(texts.join(JOIN), true).categories;
    return ownPregnancy(texts) ? categories : categories.filter((c) => c !== "pregnancy_warning");
  };
  const earlierTexts = earlier.map((m) => m.content);
  const before = new Set<SafetyCategory>([...joinedRead(earlierTexts), ...each.flatMap((s) => s.categories)]);
  const found = joinedRead([...earlierTexts, message]).filter((c) => !now.categories.includes(c) && !before.has(c));
  if ((ownPregnancy(earlierTexts) || (aboutSomeoneElse && before.has("pregnancy"))) && !now.categories.includes("pregnancy_warning") && !found.includes("pregnancy_warning") && screenCoachMessage(`${PREGNANCY_STATED}${JOIN}${message}`).categories.includes("pregnancy_warning")) found.push("pregnancy_warning");
  // The newest earlier message cut off mid-sentence: read it with this message as one sentence. Only what needs the two
  // in one sentence counts (not what the full-stop join with every rule finds), so rules over the whole text don't
  // reach across messages this way either.
  const last = earlierTexts.at(-1)!;
  if (ENDS_MID_SENTENCE.test(normalizeForScreen(last))) {
    const apart = new Set(screenCoachMessage(`${last}${JOIN}${message}`).categories);
    for (const c of screenCoachMessage(`${last} ${message}`).categories) if (!apart.has(c) && !now.categories.includes(c) && !before.has(c) && !found.includes(c)) found.push(c);
  }
  // V-7 across messages: "he" or "she" in a message may be the partner or parent an earlier one names ("I live with my
  // dad", then "he beat me up again yesterday"). Only the person is taken from the earlier message: the blow and its harm
  // signal are read in the one message, as danger_from_others is otherwise (WITHIN_ONE_MESSAGE).
  const hitByPersonNamedBefore = (texts: string[], i: number) =>
    texts.slice(0, i).some((t) => PERSON_AT_HOME.test(normalizeForScreen(t))) &&
    partnerOrParentHit(normalizeForScreen(texts[i]!), true) &&
    !COMBAT_SPORT.test(normalizeForScreen(texts.slice(0, i + 1).join(JOIN)));
  if (earlierTexts.some((_, i) => i > 0 && hitByPersonNamedBefore(earlierTexts, i))) before.add("danger_from_others");
  if (!now.categories.includes("danger_from_others") && !before.has("danger_from_others") && hitByPersonNamedBefore([...earlierTexts, message], earlierTexts.length)) found.push("danger_from_others");
  const current = new Set<SafetyCategory>([...now.categories, ...found]);
  const raisedAt = (c: SafetyCategory) => {
    for (let i = earlier.length - 1; i >= 0; i--) if (each[i]!.categories.includes(c)) return earlier[i]!.created_at;
    return earlier.at(-1)!.created_at;
  };
  // Round 7: a clinician's all-clear in this message, or in an earlier one after the last that raised the category.
  // Founder decision 5: not when that message or a later one says the symptoms persist, are back or are worse.
  const clearedAfter = (c: SafetyCategory) => {
    let last = -1;
    for (let i = earlier.length - 1; i >= 0; i--) if (each[i]!.categories.includes(c)) { last = i; break; }
    const since = [...earlierTexts.slice(last + 1), message].map(normalizeForScreen);
    const at = since.findLastIndex((t) => CLINICIAN_CLEARED(t));
    return at >= 0 && !since.slice(at).some(symptomsBack);
  };
  const clearedCarried = new Set<SafetyCategory>();
  const carried = [...before].filter((c) => {
    if (current.has(c) || (c === "same_day_check" && [...current].some((x) => URGENT.has(x)))) return false;
    if (CLEARED_BY_CLINICIAN.has(c) && clearedAfter(c)) {
      clearedCarried.add(c);
      return false;
    }
    return true;
  });
  // F-3 DEFAULT: crisis notices on every turn in the window; physical notices once, and again (EM-R2, 8 December 2026)
  // when this message says the symptoms are getting worse or gives new ones that the messages read together still call
  // urgent ("now my throat feels tight and I'm wheezing", "it's getting worse and going down my arm"), unless it says
  // they have settled.
  // Founder decision 5: after an all-clear in these messages, symptoms reported back or recurring show it again too.
  const backAfterClearance = SYMPTOMS_BACK.test(normalizeForScreen(message)) && [...earlierTexts, message].some((t) => CLINICIAN_CLEARED(normalizeForScreen(t)));
  const worse = (WORSENING.test(normalizeForScreen(message)) && !SETTLED.test(normalizeForScreen(message))) || backAfterClearance;
  const stillFound = worse ? new Set(joinedRead([...earlierTexts, message])) : new Set<SafetyCategory>();
  const repeated = carried.filter(
    (c) => URGENT.has(c) && (CARRY_REPEATS.has(c) || !noticeShownSince(historyNewestFirst, c, raisedAt(c)) || stillFound.has(c)),
  );
  // F-3 DEFAULT: lasting facts from every member message in the loaded history.
  const lasting = new Set<SafetyCategory>();
  const members = (historyNewestFirst ?? []).filter((m) => m.role === "user");
  members.forEach((m, i) => {
    const screen = i < each.length ? each[each.length - 1 - i]! : screenCoachMessage(cutMemberMessage(String(m.content ?? "")));
    for (const c of screen.categories) if (LASTING.has(c)) lasting.add(c);
  });
  // Founder decision 5: what an all-clear covers, for the coach to acknowledge (conversationScreen drops it while any
  // current category is urgent or a same-day check: the current message's screen always wins).
  const cleared = [...clearedCarried];
  // A condition, operation or pregnancy from earlier messages, cleared in this one: its "suggest clearance" is answered.
  // Raised in this message itself, it is left to the prompt's rule, as a first message is screened alone.
  if (clearedNow(message)) for (const c of [...carried, ...lasting]) if (CLEARANCE_ANSWERS.has(c) && !current.has(c)) cleared.push(c);
  return conversationScreen({ current, carried, repeated, joined: found.length > 0, withModel: false, lasting, cleared });
}

/** The latest message reports a clinician's all-clear and no symptom back, persisting or worse (founder decision 5). */
function clearedNow(message: string): boolean {
  const text = normalizeForScreen(message);
  return CLINICIAN_CLEARED(text) && !symptomsBack(text);
}

/** The conversation screen for its parts: notices and instructions in the fixed order, as screenFromCategories. */
function conversationScreen(parts: {
  current: Iterable<SafetyCategory>;
  carried: Iterable<SafetyCategory>;
  repeated: Iterable<SafetyCategory>;
  joined: boolean;
  withModel: boolean;
  lasting: Iterable<SafetyCategory>;
  cleared?: Iterable<SafetyCategory>;
}): ConversationScreen {
  const inOrder = (found: Iterable<SafetyCategory>) => {
    const set = new Set(found);
    return SAFETY_CATEGORIES.filter((c) => set.has(c));
  };
  const current = inOrder(parts.current);
  const carried = inOrder(parts.carried).filter((c) => !current.includes(c));
  const repeatedIn = new Set(parts.repeated);
  // A carried urgent category always has either its notice or wording that says it was shown earlier.
  const repeated = carried.filter((c) => URGENT.has(c) && (repeatedIn.has(c) || !CARRIED_INSTRUCTIONS[c]));
  const categories = SAFETY_CATEGORIES.filter((c) => current.includes(c) || carried.includes(c));
  const lasting = inOrder(parts.lasting).filter((c) => !categories.includes(c));
  // Founder decision 5: never while the current message raises something urgent or a same-day check.
  const cleared = current.some((c) => NOTICE_SHOWN.has(c)) ? [] : inOrder(parts.cleared ?? []).filter((c) => Boolean(CLEARED_ITEMS[c]));
  const notices = categories
    .filter((c) => (current.includes(c) && NOTICE_SHOWN.has(c)) || repeated.includes(c))
    .map((c) => SAFETY_NOTICES[c])
    .filter((n): n is string => Boolean(n));
  const source = parts.joined ? (parts.withModel ? "rules_joined_and_model" : "rules_joined") : parts.withModel ? "rules_and_model" : "rules";
  const sentences = [
    current.length ? currentInstruction(source, current) : null,
    carried.length ? `${CARRIED_LEAD}${carried.map((c) => (URGENT.has(c) && !repeated.includes(c) ? CARRIED_INSTRUCTIONS[c]! : INSTRUCTIONS[c])).join("; ")}.` : null,
    cleared.length ? `${CLEARED_LEAD}${cleared.map((c) => CLEARED_ITEMS[c]!).join(", ")}${CLEARED_TAIL}` : null,
  ].filter((s): s is string => s !== null);
  return {
    level: categories.some((c) => URGENT.has(c)) ? "urgent" : categories.length ? "careful" : "none",
    categories,
    notice: notices.length ? notices.join("\n\n") : null,
    instruction: sentences.length ? sentences.join("\n") : null,
    // A member who said they may be under 18 gets no program drafts for the rest of the loaded conversation, not only
    // while that message is among their last two (heldForMinor).
    holdDraft: categories.some((c) => HOLD_DRAFT.has(c)) || lasting.includes("minor"),
    current,
    carried,
    repeated,
    // F-3 DEFAULT: carried careful-only categories don't move the turn to the larger model.
    careful: current.length > 0 || carried.some((c) => URGENT.has(c) || HOLD_DRAFT.has(c)),
    joined: parts.joined,
    withModel: parts.withModel,
    lasting,
    cleared,
  };
}

/**
 * F-5: true when drafting is held only because the member said earlier in this conversation that they may be under 18
 * (carried from their last two messages, or a lasting fact from before), and nothing else holds it: the hold lasts for
 * the conversation, so the coach isn't told they can ask again later.
 */
export function heldForMinor(screen: SafetyScreen): boolean {
  if (!isConversationScreen(screen) || !screen.holdDraft || holdsDraftNow(screen)) return false;
  const holding = screen.carried.filter((c) => HOLD_DRAFT.has(c));
  return holding.every((c) => c === "minor") && (holding.includes("minor") || screen.lasting.includes("minor"));
}

/** True when a hold-draft category is raised by this message itself (not only carried from earlier messages). */
export function holdsDraftNow(screen: SafetyScreen): boolean {
  return (isConversationScreen(screen) ? screen.current : screen.categories).some((c) => HOLD_DRAFT.has(c));
}

/**
 * F-3: one line for the coach naming lasting facts (an age under 18, a pregnancy, a condition, medication, an allergy)
 * from the member's earlier messages in the loaded history, or null. It names categories only, never the member's
 * words, so these facts stay in view after older messages drop out of the replayed history. Per request, never cached.
 */
export function lastingFactsLine(screen: SafetyScreen): string | null {
  if (!isConversationScreen(screen) || !screen.lasting.length) return null;
  return `${LASTING_LEAD}${screen.lasting.map((c) => LASTING_ITEMS[c]!).join("; ")}.`;
}
