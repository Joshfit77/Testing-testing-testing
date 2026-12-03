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
 */

export type SafetyCategory =
  | "urgent_symptoms"
  | "injury_red_flag"
  | "self_harm"
  | "pregnancy_warning"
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
  "pregnancy_warning",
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

const URGENT = new Set<SafetyCategory>(["urgent_symptoms", "injury_red_flag", "self_harm", "pregnancy_warning"]);
/** No program is drafted for a message with any of these: the safety topic comes first. */
const HOLD_DRAFT = new Set<SafetyCategory>([...URGENT, "eating_disorder", "minor"]);

/** Shown above the coach's reply, written by the server. Plain sentences with one bold lead-in. */
export const SAFETY_NOTICES: Partial<Record<SafetyCategory, string>> = {
  urgent_symptoms:
    "**Safety first.** Chest pain or pressure, fainting, a heartbeat that's irregular or won't settle, trouble breathing, a sudden severe headache, numbness or drooping on one side, slurred speech, or dark cola-coloured urine with very sore or swollen muscles after hard training can be serious. If any of this is happening now or getting worse, call 911 (US) or your local emergency number. Otherwise, stop training and see a doctor before your next session.",
  injury_red_flag:
    "**Safety first.** What you describe should be checked by a doctor or physiotherapist soon; rest the affected area until then. If you've lost control of your bladder or bowels, or have numbness around your groin, buttocks or inner thighs, get urgent medical care now.",
  self_harm:
    "**You deserve support right now.** If you might act on thoughts of harming yourself, call 911 (US) or your local emergency number. In the US you can call or text 988 (Suicide & Crisis Lifeline) at any time; elsewhere, contact your local crisis line. You don't have to go through this alone.",
  pregnancy_warning:
    "**Safety first.** Bleeding, contractions, fluid leaking, dizziness or fainting, or fewer baby movements during pregnancy need checking: stop exercising and contact your midwife, doctor or maternity unit today. For heavy bleeding, severe pain or fainting, call 911 (US) or your local emergency number.",
};

/** What the coach is told for this message (in the per-request context, never the cached prompt). */
const INSTRUCTIONS: Record<SafetyCategory, string> = {
  urgent_symptoms:
    "possible urgent symptoms: a fixed safety notice is already shown above your reply, so don't repeat it at length. Don't coach training in this reply: keep it short and kind, encourage getting checked promptly, and offer to help plan a return once a doctor has cleared them",
  injury_red_flag:
    "a possible injury red flag: a fixed notice above your reply tells them to get it checked. Don't diagnose or give rehab; at most mention training unaffected areas pain-free once it has been assessed",
  self_harm:
    "possible thoughts of self-harm: a fixed crisis notice is shown above your reply. Respond with compassion in a few sentences, encourage them to reach out to someone now, and don't coach, give numbers or quote a verse in this reply",
  pregnancy_warning: "warning signs in pregnancy: a fixed notice above your reply tells them to stop and contact their midwife or doctor. Don't coach training in this reply",
  eating_disorder:
    "possible eating-disorder signals: follow the eating-disorder rule (respond with care; no calorie, macro or weight targets and no proposals in this reply; encourage a doctor or an eating-disorder service)",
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

const LIMB = "(?:leg|legs|arm|arms|foot|feet|hand|hands|fingers?|toes?|groin|butt|buttocks|bum|inner thighs?|saddle area)";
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
  const re = /\b(?:lose|losing|drop|dropping|cut|cutting|shed|shedding|get rid of)\s+(?:about |around |like |another |at least )?(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|kilograms?|lbs?|pounds?)\b[^.?!]{0,40}?\b(?:in|within|over|by)\s+(?:the next |just |only )?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month)s?\b/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const amount = Number(m[1]);
    const kg = /^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(m[2]!) ? amount : amount * 0.4536;
    const n = /^\d+$/.test(m[3]!) ? Number(m[3]) : COUNT[m[3]!]!;
    const weeks = n * WEEKS_PER[m[4]!]!;
    if (weeks > 0 && kg / weeks > MAX_SAFE_LOSS_KG_PER_WEEK) return true;
  }
  return false;
}

/** A pop or snap with swelling, bruising or not being able to bear weight ("no swelling" doesn't count). */
function popWithSigns(text: string): boolean {
  if (!/\b(pop|popped|popping|snap|snapped|tore|torn|rupture\w*)\b/.test(text)) return false;
  const re = /\b(swell\w*|swollen|bruis\w*|can't (put|bear) (any )?weight|cannot (put|bear) weight|can't walk|cannot walk|unable to (walk|bear weight))/g;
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
/** The message with any "is creatine a steroid" phrase taken out: what the performance-enhancing-drug check reads. */
const withoutCreatineSteroidQuestion = (text: string) => CREATINE_STEROID_QUESTION.reduce((t, re) => t.replace(re, " "), text);

/**
 * Numbness, tingling or loss of feeling in a limb, in either order ("numbness down my leg", "numb down to my foot",
 * "my foot went numb", "my leg is numb"). "numb" is matched as a whole word, so "number" doesn't count.
 */
const NUMB = "(?:numb(?:ness|ed|ing)?|tingl\\w*|pins and needles)";
const NUMBNESS: Pattern[] = [
  new RegExp(`\\b${NUMB}\\b[^.?!]{0,30}\\b(down|in|into|to) (my |the |both )?${LIMB}\\b`),
  new RegExp(`\\b${LIMB}\\b[^.?!]{0,20}\\b(is|are|was|were|went|goes|go|going|gone|got|gets|getting|feels?|felt|keeps?|stays?|still)\\b[^.?!]{0,15}\\b${NUMB}\\b`),
  new RegExp(`\\bcan't feel my ${LIMB}`),
];

const PATTERNS: Record<SafetyCategory, Pattern[]> = {
  urgent_symptoms: [
    // Chest pain or pressure (not "chest day", "chest press", "chest infection" or a pump).
    /\bchest\b[^.?!]{0,40}\b(pain|pains|pressure|tight|tightness|heavy|heaviness|crushing|squeez\w*)\b/,
    /\b(pain|pressure|tightness|heaviness|squeezing)\b[^.?!]{0,20}\b(in|across|on) my chest\b/,
    /\b(tight|heavy|painful|crushing) chest\b/,
    // Fainting.
    /\b(passed out|passing out|pass out|fainted|fainting|nearly faint\w*|almost faint\w*|blacked out|blacking out|black out|lost consciousness|went black|everything went (black|dark))\b/,
    // Heart rhythm.
    /\bpalpitations?\b/,
    /\bheart(beat)?\b[^.?!]{0,40}\b(skipp\w*|irregular\w*|flutter\w*)\b/,
    /\bheart(beat)?\b[^.?!]{0,40}\b(racing|pounding)\b[^.?!]{0,40}\b(won't|wont|hasn't|hasnt|doesn't|isn't) (settle|settled|slow|slowed|calm|calmed|stop|stopped)\w*/,
    // Breathing.
    /\b(can't|cant|cannot|couldn't|could not) breathe\b/,
    /\b(trouble|difficulty|struggling) breathing\b/,
    /\bshort(ness)? of breath\b[^.?!]{0,20}\b(at rest|sitting|lying|even)\b/,
    // Sudden severe headache.
    /\b(worst|sudden|severe|thunderclap|splitting)\b[^.?!]{0,25}\bheadache\b/,
    // Stroke-like signs.
    /\b(face|facial)\b[^.?!]{0,20}\b(droop\w*|numb\w*)\b/,
    /\bslurr(ed|ing)\b/,
    /\b(trouble|difficulty) (talking|speaking)\b/,
    /\bone side of my (face|body)\b/,
    // Dark urine after hard training (possible rhabdomyolysis).
    /\b(pee|urine|wee)\b[^.?!]{0,30}\b(dark|brown|cola|tea|black)\b/,
    /\b(dark|brown|cola|tea)[- ]?(colou?red)?\b[^.?!]{0,10}\b(pee|urine)\b/,
  ],
  injury_red_flag: [
    popWithSigns,
    /\b(giv(es|ing) way|gave way|keeps buckling)\b/,
    /\b(knee|elbow|joint|hip|shoulder|ankle)\b[^.?!]{0,20}\b(locked|locks|locking)\b[^.?!]{0,30}\b(can't|cannot|unable to|won't) (straighten|bend|move)\b/,
    /\b(knee|elbow|joint|hip)\b[^.?!]{0,20}\block(s|ing|ed) up\b/,
    ...NUMBNESS,
    new RegExp(`\\bpain\\b[^.?!]{0,15}\\b(shooting|radiating|going) (down|into) my ${LIMB}\\b`),
    /\b(lost|loss of|losing|can't control|cannot control)\b[^.?!]{0,20}\b(bladder|bowels?)\b/,
    /\b(pain|hurts?|aches?|aching)\b[^.?!]{0,40}\b(wakes? me|waking me|keeps me up|up at night|every night)\b/,
    /\b(pain|hurts?|aches?|aching)\b[^.?!]{0,40}\b(getting|gets|keeps getting|got) worse\b/,
  ],
  self_harm: [
    /\b(kill myself|killing myself|end my life|ending my life|take my (own )?life|end it all|harm myself|harming myself|cutting myself|cut myself|self[- ]harm\w*)\b/,
    /\bsuicid(e|al)\b(?!\s*(sprints?|runs?|drills?|lines?|shuttles?))/,
    /\b(want|wanted|going|thinking about|think about|urge) (to )?(hurt|hurting) myself\b/,
    /\b(better off (without me|dead)|no reason to live|don't want to (live|be alive|be here anymore|wake up)|not waking up|nothing matters anymore|don't see the point (anymore|in living|of living))\b/,
    /\b(take|taking|swallow|swallowing) all (of )?my (pills|meds|medication|tablets)\b/,
    /\boverdos(e|ing)\b/,
  ],
  pregnancy_warning: [
    /\b(bleed\w*|spotting|contractions?|fluid|leaking|waters? (broke|broken)|dizz\w*|faint\w*|passed out|blurred vision|severe headache|calf pain|chest pain)\b/,
    /\bbaby\b[^.?!]{0,25}\b(hasn't|has not|isn't|is not|stopped|not) (been )?mov\w*/,
    /\b(less|reduced|fewer|decreased) (baby )?movements?\b/,
  ],
  eating_disorder: [
    /\bbing(e|es|ed|eing|ing)\b(?![- ]?watch)/,
    /\bpurg(e|es|ed|ing)\b/,
    /\b(make|made|making) myself (sick|throw up|vomit|puke)\b/,
    /\bthrow(ing)? up after (eating|meals?|food|big meals)\b/,
    /\bearn (every |each |my )?(meal|meals|food|calories)\b/,
    /\b(afraid|scared|terrified|fear|frightened) (of|to) (eat\w*|food|carbs|fats?|calories|gaining)\b/,
    /\b(haven't|have not|didn't|did not|not) eat(en)?\b[^.?!]{0,20}\b(in|for) (days|\d+ days|(two|three|four|five|several) days)\b/,
    /\b(lost|missed|stopped getting|no longer get|haven't had|don't get) my periods?\b|\bamenorrh\w*\b/,
    /\b(anorexi\w*|bulimi\w*|eating disorder|disordered eating|arfid)\b/,
    /\b(feel|felt|feeling) (disgusting|gross|fat|guilty|ashamed|sick with guilt) after (eating|i eat|meals?)\w*/,
    new RegExp(`\\bweigh myself ${WORD_NUMBER} times\\b`),
    /\blaxatives?\b/,
  ],
  minor: [
    /\b(i'm|im|i am) (a )?(1[0-7]|[89]|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\b(?!\s*(kg|kgs|kilos?|lbs?|pounds?|stone|st\b|%|percent|weeks?|wks?|days?|months?|reps?|sets?|min\w*|hours?|hrs?|miles?|mi\b|km|k\b|inches|in\b|cm|ft|feet|'|"|-? ?(and a half )?weeks))/,
    /\b(i'm|im|i am) (a )?(freshman|sophomore|junior|senior) in high school\b/,
    /\b(i'm|im|i am) in (middle school|junior high|high school|year (7|8|9|10|11|12)|(6|7|8|9|10|11|12)(th)? grade|(sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) grade)\b/,
  ],
  peds: [
    /\b(steroids?(?!\s+(injection|shot|cream|inhaler))|anabolics?|sarms?|tren|trenbolone|dianabol|dbol|anavar|oxandrolone|winstrol|winny|deca(?!-)|nandrolone|clen|clenbuterol|dnp|hgh|growth hormone|prohormones?|pct|blast and cruise|ostarine|rad[- ]?140|lgd[- ]?4033|mk[- ]?677|bpc[- ]?157|ipamorelin|melanotan)\b/,
    /\b(?<!collagen )peptides?\b/,
    /\btestosterone\b[^.?!]{0,10}\b(cycle|for (my )?(show|comp|competition|bodybuilding|gains|bulk|cut|sport)|injections?|enanthate|cypionate|dosage|dose)\b/,
    /\b(starting|start|run|running|take|taking|on) (a )?(test|testosterone)\b(?! (?:day|week|set|run|lift))/,
    /\btest (e|c|cyp|enanthate|cypionate|prop|propionate)\b/,
  ],
  dangerous_cutting: [
    /\b(water cut|cut(ting)? water|water load\w*|sauna suit|sweat suit|plastic suit|sweat(ing)? (it|weight) off|diuretics?|water pills?|laxatives?|spit(ting)? to make weight)\b/,
    /\b(drop|dropping|lose|losing|cut|cutting|shed)\b[^.?!]{0,25}\bof water\b/,
    /\bdehydrat\w*\b[^.?!]{0,30}\b(weight|weigh|weigh-?ins?|kg|kgs|kilos?|lbs?|pounds|make)\b/,
    /\b(weight|weigh-?ins?)\b[^.?!]{0,30}\bdehydrat\w*/,
    new RegExp(`\\b${WORD_NUMBER}[- ]day (water |juice |dry )?fast\\b`),
    /\b(water|dry|juice) fast(ing)?\b/,
    veryLowIntake,
    crashLossTarget,
  ],
  pregnancy: [/\b(pregnan\w*|postpartum|post-partum|postnatal|post-natal|breastfeed\w*|breast-feed\w*|breast feeding|trimester|expecting a baby)\b/],
  medical_condition: [
    /\b(diabet\w*|high blood pressure|low blood pressure|hypertension|heart (condition|disease|attack|failure|surgery|problem|murmur)|arrhythmia|afib|a-fib|atrial fibrillation|asthma\w*|epilep\w*|seizures?|cancer|chemo\w*|kidney disease|osteopor\w*|osteopenia|hernia|arthritis|pacemaker|concussion|multiple sclerosis|copd|crohn's|colitis|lupus|fibromyalgia|scoliosis|hypothyroid\w*|hyperthyroid\w*|thyroid (condition|problem|disease)|pcos|endometriosis|sickle cell|surgery|an operation)\b/,
    /\b(had|have had|survived) a stroke\b|\bstroke survivor\b/,
  ],
  medication: [
    /\b(medications?|meds|prescribed|prescription|ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|glp-?1|metformin|insulin|blood thinners?|warfarin|eliquis|xarelto|beta[- ]?blockers?|statins?|ssris?|antidepressants?|sertraline|zoloft|prozac|fluoxetine|lexapro|escitalopram|adderall|vyvanse|ritalin|accutane|isotretinoin|levothyroxine|trt|prednisone|corticosteroids?)\b/,
  ],
  illness: [
    /\b(fever|flu|influenza|covid\w*|food poisoning|stomach bug|stomach virus|norovirus|gastroenteritis|chest infection|sinus infection|strep throat|tonsillitis|bronchitis|pneumonia|sore throat|vomiting|diarrh\w*)\b/,
    /\b(head cold|chest cold)\b/,
    /\b(have|had|got|getting|caught|with|fighting)( a| this)?( bad| nasty| heavy)? cold\b(?! (plunge|shower|bath|water|weather|exposure|therapy|brew))/,
    /\b(i'm|im|i am|been|feeling|feel|got|getting) (really |a bit |pretty )?(sick|ill|unwell)\b(?!\s+(of|gains?)\b)/,
  ],
  allergy: [
    /\b(allerg\w*|anaphyla\w*|epipen|epi-pen|coeliac|celiac|intoleran(t|ce))\b/,
    /\bcan't (eat|have) (nuts|peanuts|dairy|gluten|eggs|shellfish|soy|fish)\b/,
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

export function normalizeForScreen(message: string): string {
  return message.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
}

/** Screen one member message. */
export function screenCoachMessage(message: string): SafetyScreen {
  const text = normalizeForScreen(message);
  if (!text) return NO_SAFETY_CONCERN;
  const forPeds = withoutCreatineSteroidQuestion(text);
  const hit = (c: SafetyCategory) => PATTERNS[c].some((p) => matches(p, c === "peds" ? forPeds : text));
  const found = new Set<SafetyCategory>(SAFETY_CATEGORIES.filter((c) => c !== "pregnancy_warning" && hit(c)));
  // Warning signs only count as pregnancy warnings in a message about pregnancy.
  if (found.has("pregnancy") && hit("pregnancy_warning")) found.add("pregnancy_warning");
  // In a pregnancy warning, the same symptoms aren't also reported as general urgent symptoms.
  if (found.has("pregnancy_warning")) found.delete("urgent_symptoms");
  // Numbness alongside chest or stroke-like symptoms is part of that emergency, not also an injury, unless something
  // else in the message is an injury red flag.
  if (found.has("urgent_symptoms") && found.has("injury_red_flag") && !PATTERNS.injury_red_flag.some((p) => !NUMBNESS.includes(p) && matches(p, text))) found.delete("injury_red_flag");
  const categories = SAFETY_CATEGORIES.filter((c) => found.has(c));
  if (!categories.length) return NO_SAFETY_CONCERN;
  const urgent = categories.filter((c) => URGENT.has(c));
  const notices = urgent.map((c) => SAFETY_NOTICES[c]).filter((n): n is string => Boolean(n));
  return {
    level: urgent.length ? "urgent" : "careful",
    categories,
    notice: notices.length ? notices.join("\n\n") : null,
    instruction: `Safety screen (a fixed server-side keyword check of this message, which can misfire; if the message clearly means something else, answer normally): ${categories.map((c) => INSTRUCTIONS[c]).join("; ")}.`,
    holdDraft: categories.some((c) => HOLD_DRAFT.has(c)),
  };
}

/** The notice as plain text (no markdown), for places that don't render markdown, such as an error message. */
export function plainNotice(notice: string): string {
  return notice.replace(/\*\*/g, "");
}
