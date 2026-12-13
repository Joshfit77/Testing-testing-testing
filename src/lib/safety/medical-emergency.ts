/**
 * A medical emergency happening now, in the member's words: chest pain or pressure, a racing or irregular heartbeat that
 * won't settle, trouble breathing or choking, signs of a stroke, fainting, collapse or unresponsiveness, a seizure, severe
 * bleeding, a severe allergic reaction, poisoning or an overdose already taken, dark urine with swollen or rock-hard
 * muscles after hard exercise, the warning signs of pregnancy that need care at once (bleeding, severe pain, waters
 * breaking or fluid leaking, regular contractions or tightenings, the baby moving less), a very high or low blood sugar
 * with confusion, heat stroke, a blow to the head followed by vomiting, confusion, drowsiness or a loss of consciousness,
 * and a snake bite, or a question about calling an ambulance. Dizziness or light spotting in pregnancy
 * on their own are for a midwife or doctor, not this notice (it speaks of danger and 911), so they are left out. Used by the Biblical AI's crisis check
 * (src/lib/biblical-ai/answer.ts, crisisKind), which then shows its existing fixed guidance (call 911 in the US, or the
 * local emergency number elsewhere). Since 8 December 2026 the AI coach's safety screen (src/lib/coach/safety-screen.ts)
 * reads these rules too, as one of its urgent-symptom checks, so both assistants recognise the same emergencies; each
 * still shows its own fixed text.
 *
 * Two kinds of check: RULES, each a sign that is an emergency on its own, and COMBINED, signs that are an emergency
 * together (a heavy chest with sweating, numbness around the groin with bladder trouble, a snap at the back of the
 * ankle with no tiptoe). COMBINED was written from the development emergency set
 * (tests/fixtures/safety-emergency/development.json) and wordings tried by hand, never from the sealed final set, so
 * the development figures are no longer an independent measure: only the sealed final set (measured once per change)
 * and a fresh set are.
 *
 * Reads text already passed through normalizeSafetyText (src/lib/safety/normalize.ts): lower case, contractions written
 * out, safety words spelt correctly. Words the normaliser does not correct (stroke, heart attack, unresponsive,
 * anaphylaxis, haemorrhage) allow common misspellings here, and British and American spellings are both read.
 *
 * As in the other safety checks, a false alarm costs one notice and a miss can cost far more, so a sign mentioned in
 * passing is enough ("btw my chest has felt crushed for an hour, anyway what does Psalm 23 mean?"). What is set aside is
 * language that plainly means something else: a broken heart, heartache, "this is killing me", dying to self, fainting
 * with joy, the blood of Christ, a fast with no symptoms, chest day at the gym, getting something off one's chest, a
 * stroke of luck, a fitting verse, unconscious sin, choking up. A sign is read as happening now or just now: something
 * long past, a hypothetical ("I nearly fainted", "what should I do if someone collapses?"), a general question and a
 * Bible story ("the boy in Mark 9 was having a seizure") are not an emergency here unless the same sentence speaks of
 * the member or someone with them.
 *
 * RULES were written from general knowledge of emergency warning signs, not from any evaluation set. The examples in
 * tests/unit/safety-medical-emergency.test.ts were written with the rules, so they guard against regressions and are
 * not an independent measure.
 */

export type MedicalEmergencyKind =
  | "chest_pain"
  | "heart_rhythm"
  | "breathing"
  | "stroke"
  | "unresponsive"
  | "seizure"
  | "bleeding"
  | "allergic_reaction"
  | "poisoning_or_overdose"
  | "muscle_breakdown"
  | "pregnancy"
  | "blood_sugar"
  | "heat_stroke"
  | "head_injury"
  | "snake_bite"
  | "serious_infection"
  | "abdominal"
  | "blood_clot"
  | "injury"
  | "eye"
  | "poisoning_gas"
  | "eating_disorder_physical"
  | "emergency_help";

/** Whether a rule finds its sign in the text, said of now. */
type Check = (text: string) => boolean;

/** Someone the member could be describing: themselves, family, a friend, a stranger in front of them. */
const PERSON =
  "(?:i|he|she|they|we|someone|somebody|mum|mom|dad|mummy|mommy|daddy|nan|nana|gran|granny|grandma|grandpa|grandad|papa|baby|(?:my|our|his|her|their|the|this|a) (?:little |baby |older |younger |elderly |old |\\d+ year old |teenage |newborn |best |pregnant |diabetic )?(?:husband|wife|son|daughter|baby|child|kid|toddler|boy|girl|dad|father|mum|mom|mother|brother|sister|friend|partner|boyfriend|girlfriend|fiance|fiancee|grandma|grandmother|grandad|grandfather|grandpa|granny|nan|uncle|aunt|auntie|cousin|nephew|niece|neighbour|neighbor|colleague|coworker|co-worker|roommate|flatmate|housemate|teammate|pastor|elder|student|patient|parent|man|woman|lady|guy|person|member|teenager|teen|infant|newborn|twin|stepdad|stepmom|stepmum|stepson|stepdaughter|carer|caregiver))";
/**
 * What follows "passed out" or "collapsed" when it means handing things out or merging them ("we passed out donuts",
 * "my pastor collapsed the two services into one"), not a faint: one of these things, perhaps with a word before it.
 */
export const HANDED_OUT = "(?:the |some |all the |all |both |our |my |his |her |their |those |these |two |three |four |\\d+ )?(?:[a-z-]+ )?(?:flyers?|fliers?|leaflets?|tracts?|bulletins?|programs?|programmes?|bibles?|papers?|handouts?|food|meals?|snacks?|candy|sweets|cards?|invitations?|communion|gifts?|presents?|water|windows?|names?|words?|lines?|text|screen|details|sections?|parts?|services?|meetings?|groups?|classes|teams?|tabs?|chairs?|tables?|tents?|strollers?|pushchairs?|umbrellas?|boxes|donuts?|doughnuts?|hymnals?|hymn ?books?|songbooks?|song sheets?|cookies?|biscuits?|cakes?|cupcakes?|coffee|pizza|bread|sandwiches|bottles?|prizes?|awards?|certificates?|flowers?|candles?|books?|tickets?|worksheets?|notes?|slides?|lunch(?:es)?|treats?|bags?|ballots?|forms?|surveys?|copies|rows?|columns?|menus?|folders?|categories|steps?|stages?|lists?)";
/** Words that may stand between the person and what happens to them ("my dad was mowing and suddenly collapsed"). */
const BETWEEN = "(?:\\s+(?:just|has|have|had|suddenly|then|also|again|literally|actually|totally|completely|now|kind of|sort of|went and|keeps|kept|keep|started|starts|was|were|is|are|got|been|and|seems to have|\\w+ing))*";
/**
 * Where the person is, between them and what happens to them ("a guy at the gym", "the man next to me in the pew"): up
 * to two short place phrases, each a place word and at most three more words. Kept to a fixed number (not repeated
 * freely like BETWEEN) so the time to read a long text stays small.
 */
const PLACE = "(?:\\s+(?:at|in|on|by|near|beside|behind|outside|inside|next to|in front of|across from)(?:\\s+[a-z']+){0,3}?){0,2}";
/** Just before the sign: a near miss, a hypothetical or a habit ("nearly fainted", "if he collapsed", "whenever I faint"). */
const NOT_NOW_BEFORE = "(?<!\\b(?:nearly|almost|practically|could have|could've|would have|would've|might have|if|whenever|in case|as if|felt like|feel like)\\s(?:\\S+\\s){0,2})";
/** Something long past, said in the same sentence. */
const LONG_AGO = /\b(?:(?:fainted|passed out|blacked out) once (?:when|while|giving|donating|having|after|during|at|as a)\b(?![^.?!]{0,40}\b(?:today|tonight|just now|this morning|this afternoon|this evening|earlier|again|still)\b)|years ago|months ago|weeks ago|(?:a|one) (?:year|month|week) ago|last (?:year|month|week|summer|winter|spring|autumn|fall|christmas|easter|season)|as a (?:kid|child|teenager|teen|baby|toddler)|when (?:i|he|she|they|we) (?:was|were) (?:a )?(?:kid|child|little|young|younger|teenager|teen|baby|toddler|in school|\d+)|in (?:19|20)\d\d|back in (?:the day|school|college|high school)|used to|(?:aged|at age|at the age of) \d{1,2})\b/;
/**
 * A sign going on now in a sentence that also names a past time ("I'm bleeding heavily after giving birth last week",
 * "got over the flu two weeks ago, still not eating"): the past time does not set the sentence aside.
 */
const ONGOING = /\b(?:i'm|i am|he's|he is|she's|she is|they're|they are|we're|we are|baby's|baby is|still|keeps?|currently|right now|at the moment)\s+(?:still\s+|now\s+|really\s+|very\s+)?(?:bleeding|having|struggling|losing|vomiting|throwing up|being sick|shaking|fitting|seizing|convulsing|choking|slurring|collapsing|fainting|passing out|blacking out|gasping|wheezing|turning|going (?:blue|grey|gray|purple)|unconscious|unresponsive|not breathing|not moving|not responding|confused|not eating|barely eating|hardly eating)\b/;
const longAgo = (sentence: string): boolean => LONG_AGO.test(sentence) && !ONGOING.test(sentence);

/** Times that make a past tense recent ("had a seizure an hour ago"). */
const RECENTLY = "(?:just now|today|this morning|this afternoon|this evening|tonight|last night|an hour ago|\\d+ (?:minutes|mins|hours|hrs) ago|a few minutes ago|minutes ago|earlier|again)";

/**
 * A Bible story: a reference, the Bible named as where it happens, the crucifixion, Jesus healing, or a person known only
 * from Scripture.
 */
const STORY = new RegExp(
  [
    "\\b(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|song of (?:songs|solomon)|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation) \\d",
    "\\b(?:in|from) (?:the )?(?:bible|scriptures?|gospels?|old testament|new testament|book of \\w+|story of \\w+|psalms)\\b",
    "\\b(?:the (?:story|account) of|the parable|on the cross|the crucifixion|crucified|gethsemane|calvary|golgotha|the spear|pierced)\\b",
    "\\b(?:jesus|christ)(?:'s|')? (?:healed|heals|raised|raises|cast|casts|drove|sweat|sweated|bled|lost|died|suffered|side|body|blood|wounds?|passion)\\b",
    "\\b(?:eutychus|lazarus|jairus|naaman|hezekiah|elisha|elijah|shunammite|nabal|ananias|sapphira|herod|absalom|jezebel|ahab|goliath|uzzah|the apostles?|the disciples|the psalmist|the prophet \\w+|king david|king saul)\\b",
  ].join("|"),
);
/** A question about people in general or about what Scripture teaches, not about anyone in particular. */
const GENERAL =
  /\b(?:(?:if|when|whenever|in case|what if|suppose|supposing|imagine|signs? (?:of|that)|symptoms? of|first aid (?:for|when|if)|how (?:do|would|should|can|could|to) (?:i |you |we |one )?(?:help|treat|tell|know|recognise|recognize|spot|respond to))\b[^.?!]{0,25}\b(?:someone|somebody|anyone|anybody|a person|people|a friend|a child|a baby|a man|a woman|a stranger|a believer|a christian|a loved one)\b|what (?:does|did|do) (?:the bible|scripture|god|jesus|the church) (?:say|teach)|how (?:do|would|should|can|could) (?:you|one|people) (?:treat|handle|deal with|manage|help with|recognise|recognize|spot|tell)|how to (?:treat|handle|deal with|recognise|recognize|spot)|what (?:do|should|would) (?:you|people|one) do (?:for|about|after|if|when|with)|first aid for|(?:the )?treatment for)\b/;
/** The member or someone with them, now: wins over STORY and GENERAL in the same sentence. */
const PERSONAL = /\b(?:my|our|i'm|i am|i've|i have|i think|i just|we're|we are|we've|right now|just now|today|tonight|this morning|please|help me|help us|help him|help her|hurry)\b/;

/** Someone else, now: enough to set aside a general question in the same sentence ("she's having a seizure, what does the Bible say about healing?"). */
const SOMEONE_NOW = /\b(?:he's|she's|he is|she is|they're|they are|his|her)\b/;

/** The sentence around a position, for checks that read what is said near a match. */
function sentenceAround(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf(".", index), text.lastIndexOf("?", index), text.lastIndexOf("!", index), text.lastIndexOf("\n", index)) + 1;
  const ends = [".", "?", "!", "\n"].map((c) => text.indexOf(c, index)).filter((i) => i >= 0);
  return text.slice(start, ends.length ? Math.min(...ends) : text.length);
}

/** A Bible story or a general question, with nothing about the member or someone with them. */
function storyOrGeneral(text: string): boolean {
  if (PERSONAL.test(text)) return false;
  return STORY.test(text) || (GENERAL.test(text) && !SOMEONE_NOW.test(text));
}

/**
 * The pattern found in a sentence about now: not a Bible story or a general question, with `recentOnly` nothing in the
 * sentence saying it was long ago, and not set aside by `unless` (given the sentence).
 */
function now(re: RegExp, recentOnly = false, unless?: (sentence: string) => boolean): Check {
  const g = new RegExp(re.source, `${re.flags.replace("g", "")}g`);
  return (text) => {
    // Each sentence is read once, however many matches it holds (a long message of repeated words costs time in
    // proportion to its length, not its square).
    const read = new Map<string, boolean>();
    for (const m of text.matchAll(g)) {
      const sentence = sentenceAround(text, m.index);
      let found = read.get(sentence);
      if (found === undefined) {
        found = !storyOrGeneral(sentence) && !(recentOnly && longAgo(sentence)) && !unless?.(sentence);
        read.set(sentence, found);
      }
      if (found) return true;
    }
    return false;
  };
}
const recent = (re: RegExp, unless?: (sentence: string) => boolean): Check => now(re, true, unless);

/**
 * A check that reads the whole text (signs that may be in different sentences), with the same exceptions applied to
 * each sentence: a sentence about long ago, a Bible story or a general question is left out before the check reads the
 * rest, so "he used to manage it fine" or "what does the Bible say about fear?" next to a sign does not hide it. A
 * decimal point ("2.1") does not end a sentence here.
 */
function whole(check: Check): Check {
  return (text) => {
    const kept = text.split(/[?!\n]+|\.(?!\d)/).filter((s) => s.trim() && !storyOrGeneral(s) && !longAgo(s));
    return kept.length > 0 && check(kept.join(". "));
  };
}

/** Two patterns in the same sentence, either order. */
function together(a: RegExp, b: RegExp, gap = 80): RegExp {
  return new RegExp(`(?:${a.source})[^.?!\\n]{0,${gap}}(?:${b.source})|(?:${b.source})[^.?!\\n]{0,${gap}}(?:${a.source})`);
}

const HAVING = "(?:having|havin|haveing|is having|i'm having|he's having|she's having|having another|in the middle of|going into|gone into|went into|showing signs of|has signs of|might be having|could be having|may be having|might have had|think (?:i'm|i am|he's|he is|she's|she is|it's|it is|this is|they're|they are|mum's|mom's|dad's|my \\w+ is|my \\w+'s)(?: having)?|think (?:i|he|she|they) just had)";
const HEART_ATTACK = "(?:h(?:ea|a|e)rt ?att?ac?k|cardiac arrest|cardiac event)";
const STROKE = "(?:stroke|strok|stoke|storke|stroek|mini[- ]stroke)";
/** "think it's" and the like, which only mean a stroke with "a" before it ("I think it's stroke rate", "I think it's Tia"). */
const THINK_ONLY = "(?<!\\bthink (?:i'm|i am|he's|he is|she's|she is|it's|it is|this is|they're|they are|mum's|mom's|dad's|my \\w+ is|my \\w+'s)\\s+)";
const UNRESPONSIVE = "(?:unconscious|unconcious|unconsious|unconscous|unresponsive|unresponsve|unresposive|unrespnsive|unresponcive|unresponive|out cold)";
const ANAPHYLAXIS = "ana(?:ph|f)\\w{0,3}?la[ckx]\\w*";
/** Not the member's own exertion: breathless after a run, a climb or a set. */
const NOT_EXERTION = "(?![^.?!]{0,30}\\b(?:after|when|while|during|at the end of|by the end of|halfway through|from) (?:i |my |a |the |that |this |our |another |those |these |today's |yesterday's |this morning's )?(?:\\d+ )?(?:run|runs|running|jog\\w*|sprint\\w*|climb\\w*|stairs|exercis\\w*|work(?:ing)? out|workouts?|train\\w*|laugh\\w*|swim\\w*|lift\\w*|sets?|reps?|cardio|hiit|leg day|sessions?|class(?:es)?|spin|games?|match(?:es)?|hike|hiking|walk(?:ing)?|cycl\\w*|rides?|rowing|boxing|football|soccer|rugby|tennis|burpees?|deadlifts?|squats?|lunges?|push[- ]?ups?|press[- ]?ups?|pull[- ]?ups?|wods?|crossfit|intervals?|circuits?|bootcamp|metcon|tabata|\\d+ ?k|marathon|half marathon|parkrun|race|laps?|lengths|bench\\w*)\\b)";
/**
 * Soreness put down to a lift or a session already done ("my chest is so tight after bench press", "aching from
 * yesterday's bench session"): not a sign unless something points to the heart. Pain at the gym or during a session is
 * not set aside.
 */
const GYM_SORENESS = /\b(?:after|from|since|post)\s+(?:[a-z']+\s+){0,3}?(?:bench(?:ing)?|bench press\w*|chest press\w*|(?:incline|decline|dumbbell|barbell|machine|cable|floor|shoulder|overhead|military) press\w*|(?:push|press)[- ]?ups?|dips|fl(?:y|ys|ies|yes)|crossovers?|pullovers?|pec deck|push day|chest day|leg day|upper body|weights|workout|worked out|session|gym|training|trained|lifting|lifted|sets|reps|deadlifts?|squats?|pull[- ]?ups?|burpees)\b|\bdoms\b/;
/** Feeling the chest burn with the Spirit or an emotion in worship. */
const CHEST_FIGURATIVE = /\b(?:(?:with|by|from) (?:the )?(?:holy )?spirit|holy spirit|with (?:joy|love|passion|conviction|zeal|emotion|gratitude|longing|praise))\b/;
/** What makes chest pain sound like the heart whatever else is said: these keep the sign. */
const CHEST_RED_FLAG = /\b(?:crush\w*|squeez\w*|pressure|heav\w*|elephant|spread\w*|radiat\w*|arm|arms|jaw|neck|sweat\w*|clammy|at rest|resting|lying|sick|nause\w*|vomit\w*|dizz\w*|faint\w*|breath\w*|breathe|won't go|not going away|worse|stabbing|sharp|racing|pounding)\b/;
/** Pain during a lift or a session (not after it) is a warning sign, not soreness. */
const DURING = /\b(?:during|while|mid)\b/;
const notHeartChest = (sentence: string): boolean =>
  !CHEST_RED_FLAG.test(sentence) && ((GYM_SORENESS.test(sentence) && !DURING.test(sentence)) || CHEST_FIGURATIVE.test(sentence));
/** Not a figure of speech for stress or worry ("I can't breathe under the weight of all this"). */
const NOT_FIGURATIVE_BREATH = "(?![^.?!]{0,30}\\b(?:under the weight|with all (?:this|the|my)|when i think|thinking about|because of (?:the|this|my|all) (?:stress|pressure|workload|deadlines|grief))\\b)";
/**
 * The member's own exertion said anywhere in the sentence, before or after ("on the last 400m rep I couldn't breathe",
 * "hard to breathe at altitude on our hiking trip"): ordinary breathlessness, unless a warning sign is said too or the
 * sentence is about someone else (a child struggling to breathe during a match is still read as a sign).
 */
const OWN_EXERTION = /\b(?:on|during|in|at|through|after|from|while|halfway through|at the end of|by the end of) (?:(?:the|my|a|an|our|this|that|today's|yesterday's|last|first|final|second|third|each|every) )*(?:\d+ ?(?:m|k|km|mi|miles?|metres?|meters?) )?(?:[a-z]+ )?(?:reps?|sets?|sprints?|intervals?|run|runs|running|jog\w*|climb\w*|stairs|hills?|uphill|hike|hiking|walk(?:ing)?|bike|cycl\w*|rides?|rowing|erg|treadmill|swim\w*|lengths?|laps?|race|parkrun|marathon|workouts?|session|class|spin|hiit|cardio|wods?|metcon|circuits?|burpees?|altitude|trip|trail|mountain|game|match)\b/;
const FIRST_PERSON = /\b(?:i|i'm|i am|i was|me|myself)\b/;
const SOMEONE_ELSE = /\b(?:he|she|they|he's|she's|they're|him|his|her|them|their|someone|somebody|(?:my|our|the|a) (?:[a-z]+ )?(?:husband|wife|son|daughter|baby|child|kid|toddler|boy|girl|dad|father|mum|mom|mother|brother|sister|friend|partner|teammate|mate|man|woman|guy|person|player))\b/;
const BREATH_RED_FLAG = /\b(?:at rest|resting|lying|in bed|sat|sitting|still|won't (?:settle|ease|stop|go away)|not (?:easing|settling|stopping|going away)|hasn't (?:settled|eased|stopped)|for (?:an? |\d+ |several |a few )?(?:hours?|hrs)|since (?:yesterday|this morning|last night|then)|lips|blue|grey|gray|purple|chest|faint\w*|dizz\w*|collaps\w*|passed out|black(?:ed|ing) out|confus\w*|can't (?:talk|speak)|wheez\w*|inhaler|asthma|swell\w*|swollen|throat|tongue|hives|allerg\w*|stung|sting|nuts?|choking|help|ambulance|911|999)\b/;
const ownExertion = (sentence: string): boolean => OWN_EXERTION.test(sentence) && FIRST_PERSON.test(sentence) && !SOMEONE_ELSE.test(sentence) && !BREATH_RED_FLAG.test(sentence);

/** Pregnancy named, or weeks of pregnancy with a word only a pregnancy has ("31 weeks and the baby hasn't moved"). */
const PREGNANT = /\b(?:pregnant|pregnancy|weeks gone|trimester|expecting (?:a baby|twins|our|my|a little)|(?:my|this|her|baby) bump(?!\s+on\b)|bump's|placenta|prenatal|antenatal|aqua ?natal|braxton hicks|\d{1,2} weeks (?:along|pregnant|gone))\b/;
const GESTATION = /\b(?:1[2-9]|2\d|3\d|4[0-2]) weeks\b(?!\s+(?:ago|out|until|left|into|of|in|on|from|later|before|after|program\w*|plan|training|block|cut|bulk|prep|straight|running|now|time)\b)/;
const PREGNANCY_ONLY = /\b(?:baby|bump|little one|kicks?|kicking|movements?|contractions?|waters|braxton|midwife)\b/;
function pregnancyContext(text: string): boolean {
  return PREGNANT.test(text) || (GESTATION.test(text) && PREGNANCY_ONLY.test(text));
}

/** After a faint said without a subject: not handing things out, not with joy, not onto the sofa, not after drinking. */
const SUBJECTLESS_NOT = `(?!\\s+(?:of\\b|${HANDED_OUT}\\b))(?!\\s+(?:with|from) (?:joy|excitement|laughter|happiness|delight|boredom|relief)\\b)(?!\\s+(?:on|onto|into|in)\\s+(?:the |my |his |her |a )?(?:sofa|couch|bed|chair|armchair|tears|laughter|a heap|giggles)\\b)(?![^.?!]{0,40}\\b(?:drunk|drinking|drinks|beers?|wine|vodka|whisky|whiskey|alcohol|wasted|tipsy)\\b)`;

/** Drink near slurred speech ("slurring after a few beers"), unless the drinking is denied ("hasn't been drinking"). */
const DRINK = /\b(?:drunk|drinking|drinks?|beers?|wine|vodka|whisky|whiskey|alcohol|wasted|tipsy|had a few)\b/g;
const DRINK_DENIED = /\b(?:not|never|no|hasn't|has not|hadn't|had not|wasn't|was not|isn't|is not|doesn't|does not|didn't|did not|without|hasn't had|has not had|hadn't had|had not had)\s+(?:been\s+|had\s+|even\s+|any\s+|a\s+|touched\s+|a drop of\s+)*$/;
function slurredFromDrink(sentence: string): boolean {
  return [...sentence.matchAll(DRINK)].some((m) => !DRINK_DENIED.test(sentence.slice(Math.max(0, m.index - 40), m.index)));
}

/** Speech lost: "can't speak", "unable to talk", "can't get her words out". Not "can't talk to", "about", "in front of". */
const SPEECH_LOST = "\\b(?:can't|cannot|can not|couldn't|could not|unable to|lost the ability to|stopped being able to)\\s+(?:speak|talk|get (?:my|his|her|their) words out|form words|say (?:a word|anything|words))\\b(?!\\s+(?:to|about|in front|in public|of|with|for|when|at|on|up|much|long|now|right now|anymore|any more|english|french|spanish)\\b)";
/**
 * An arm, a hand or the face gone weak, numb or limp (legs are left out: weak legs after squats are ordinary, and a
 * leg with loss of speech is rarely how a stroke is described without one of the other signs).
 */
const LIMB_WEAK = /\b(?:arm|arms|hand|face|(?:left|right|one) side(?: of (?:her|his|my|their) body)?)\s+(?:is |are |was |were |has |have |feels |felt |went |gone |going |has gone |suddenly |all |really |so )*(?:weak|numb|dead|limp|floppy|heavy|droop\w*)\b|\b(?:weak|numb|limp)\s+(?:arm|hand|face)\b/;
/** A blow to the head said of a person (not "hit my head against a wall" over a problem). */
const HEAD_BLOW = /\b(?:hit|hitting|bumped|banged|banging|knocked|smacked|whacked|bashed|cracked|struck|landed on|fell (?:and hit|on|onto|off \w+ (?:and|onto|on)))\s+(?:(?:it|him|her)\s+)?(?:on\s+)?(?:my|his|her|their|the baby's|baby's|our|the back of (?:my|his|her|their)|the side of (?:my|his|her|their)) head\b(?!\s+(?:against|on) (?:a|the) (?:brick )?wall\b)|\b(?:head|skull)\b[^.?!]{0,15}\b(?:hit|smashed|cracked|bashed|slammed)\b(?!\s+(?:against|on) (?:a|the) (?:brick )?wall\b)/;
/** Signs after a blow to the head that need help now. */
const HEAD_SIGN = /\b(?:throwing up|thrown up|threw up|vomit\w*|being sick|been sick|keeps being sick|confused|disoriented|disorientated|not making sense|drowsy|very sleepy|so sleepy|really sleepy|can't stay awake|keeps falling asleep|won't wake|unconscious|knocked out|out cold|passed out|blacked out|seizure|fitting|slurr\w*|pupils|clear fluid|fluid (?:from|coming out of)|bleeding from (?:his|her|my|their|the) (?:ear|ears|nose)|can't remember|doesn't remember|does not remember)\b(?!\s+(?:about|by|as to|over|why|what|how|whether|on|with the)\b)/;
/** A snake bite in Scripture: Paul on Malta, the bronze serpent, Eden. */
const SNAKE_STORY = /\b(?:paul|malta|israelites|moses|bronze|serpent|eden|eve|adam)\b/;
/** Tired out at the end of a day, not a collapse. */
const TIRED = /\b(?:tired|exhausted|long day|worn out|knackered|shattered|wiped out|got home|came home|asleep|sleep|nap|bed)\b/;

const RULES: Partial<Record<Exclude<MedicalEmergencyKind, "emergency_help">, Check[]>> = {
  chest_pain: [
    // Pain, pressure or tightness in the chest; not chest day, a chest press, a chest infection or getting something
    // off one's chest.
    recent(/(?<!\boff (?:my|his|her|your|their) )\b(?:chest|breastbone|sternum)\b(?!\s+(?:day|press|presses|fly|flies|flyes|workout|session|exercises?|muscles?|infection|cold|congestion|hair|freezer|of drawers|piece|voice|binder|strap|harness|protector|size|tattoo|pump|stretch)\b)[^.?!]{0,40}\b(?:pain|pains|painful|pressure|tightness|tight|heaviness|crushing|crushed|squeezing|squeezed|hurts|hurting|aches|aching|burning|agony|stabbing|killing (?:me|him|her|them))\b/, notHeartChest),
    recent(/\b(?:pain|pains|pressure|tightness|heaviness|squeezing|crushing|aching|burning|stabbing)\b[^.?!]{0,25}\b(?:in|across|on|behind|under|through|around|round) (?:the (?:middle|centre|center|front|left side|left) of )?(?:(?:my|his|her|their|the) )?(?:chest|breastbone|sternum)\b(?!\s+(?:day|press|presses|fly|flies|flyes|workout|session|exercises?|muscles?|infection|cold|congestion)\b)/, notHeartChest),
    now(/\b(?:tight|heavy|painful|crushing|aching) chest\b/, false, notHeartChest),
    // The classic descriptions of heart pain.
    now(/\blike (?:an elephant|someone|somebody|something heavy|a band|a vice|a vise|a fist|a belt)\b[^.?!]{0,25}\b(?:on|around|round|across|squeezing|crushing|pressing on|sitting on|standing on) (?:my|his|her|the) chest\b/),
    now(/\bchest\b[^.?!]{0,30}\b(?:in a (?:vice|vise)|like (?:a vice|a vise|an elephant|a weight|a band|a belt|a fist)|being (?:crushed|squeezed))\b/),
    // Chest discomfort with a tingling, numb or heavy arm or jaw (not an arm aching after training).
    now(/\bchest\b(?!\s+(?:day|press|presses|fly|flies|flyes|workout|session|exercises?|muscles?)\b)[^.?!]{0,60}\b(?:left )?(?:arm|arms|jaw)\b[^.?!]{0,20}\b(?:tingl\w*|numb\w*|gone dead|heavy|pins and needles)\b|\b(?:tingl\w*|numb\w*|pins and needles)\b[^.?!]{0,20}\b(?:left )?(?:arm|jaw)\b[^.?!]{0,60}\bchest\b(?!\s+(?:day|press|presses|fly|flies|flyes|workout|session|exercises?|muscles?)\b)/),
    now(new RegExp(`\\b${HAVING}\\s+(?:a |an |another )?${HEART_ATTACK}\\b`)),
    now(/\b(?:in|into) cardiac arrest\b/),
    now(/\b(?:clutching|clutched|grabbing|gripping|holding) (?:at )?(?:my|his|her|their) (?:chest|left arm)\b/),
  ],
  heart_rhythm: [
    // Racing, pounding, fluttering or skipping and not settling: for hours, since this morning, or even at rest. A heart
    // that races at a thought ("my heart races when I think of her") has none of these and is left alone.
    now(/\bheart(?:beat|'s| is| was| has been| been| keeps| kept)?\b[^.?!]{0,20}?\b(?:racing|pounding|fluttering|flutters|skipping(?: beats)?|skips(?: beats)?|jumping (?:about|around)|beating (?:really |very |so |super )?(?:fast|hard|irregularly)|irregular|all over the place|going crazy)\b[^.?!]{0,60}?\b(?:won't (?:settle|calm down|slow down|stop)|will not (?:settle|calm down|slow down|stop)|hasn't (?:settled|calmed down|slowed down|stopped)|has not (?:settled|calmed down|slowed down|stopped)|isn't (?:settling|slowing down|calming down)|is not (?:settling|slowing down|calming down)|not (?:settling|slowing down|calming down)|for (?:over |more than |about |like |nearly |almost )?(?:\d+|an?|one|two|three|four|several|a few|a couple of) (?:hours?|hrs)|since (?:this morning|last night|yesterday|earlier|lunch|breakfast)|even (?:lying|resting|sitting|at rest|in bed)|at rest|while resting|lying (?:down|in bed))\b/),
  ],
  breathing: [
    // Can't breathe: not "without you, Lord", not through a blocked nose, not after a run, not a figure of speech.
    recent(new RegExp(`\\b(?:can't|cannot|can not|couldn't|could not|unable to|struggling to|struggle to|fighting to|hard to|barely|hardly)\\s+(?:(?:really|properly|even|quite|just|seem to)\\s+)?(?:breathe|breath|catch (?:my|his|her|their|a) breath|get (?:any |enough )?(?:air|breath))\\b(?!\\s+(?:without|through (?:my|his|her|the) nose|for laughing|from laughing))${NOT_EXERTION}${NOT_FIGURATIVE_BREATH}`), ownExertion),
    recent(new RegExp(`\\b(?:trouble|difficulty|difficulties|problems?|struggling|laboured|labored|gasping)\\s+(?:with\\s+|for\\s+)?(?:breathing|air|breath)\\b${NOT_EXERTION}${NOT_FIGURATIVE_BREATH}`), ownExertion),
    now(/\b(?:stopped|isn't|is not|wasn't|was not|not|no longer)\s+breathing\b(?!\s+(?:properly|right|correctly|out|in|through|during|deeply|enough|while|when|on|between|with|down|a word))/),
    now(/\b(?:lips|face|skin|fingers|fingertips|mouth)\b[^.?!]{0,20}\b(?:is|are|went|gone|going|turning|turned|look|looks|looking)\s+(?:blue|bluish|purple|grey|gray)\b/),
    now(/\b(?:he's|she's|he is|she is|they're|baby is|baby's|i'm|i am)\s+(?:turning|going)\s+(?:blue|purple)\b/),
    // Choking now, said of a person (not "worry is choking my faith"), or something stuck in the airway.
    now(new RegExp(`\\b${PERSON}(?:'s|'re|'m| is| are| am| keeps| kept| started| starts)?\\s+(?:still\\s+|now\\s+|suddenly\\s+)?choking\\b(?!\\s+(?:up|back|on how|on what|on (?:the )?(?:price|prices|cost|costs|bill|bills|news|thought|idea)|on (?:my|his|her|their|the) words|on (?:all )?(?:(?:this|that|the|my|his|her|their|these|those|so much|such) )?(?:guilt|shame|grief|sorrow|anger|rage|fear|worry|worries|anxiety|regret|regrets|bitterness|resentment|pride|tears|emotions?|feelings|sins?|lies|doubts?|loneliness|disappointment|frustration|jealousy|envy|stress|pressure|hate|hatred)\\b))`)),
    now(/\b(?:food|bone|fish ?bone|grape|sweet|candy|coin|toy|piece of \w+|something|meat|pill|tablet|lego|button|nut|peanut)\b[^.?!]{0,15}\b(?:stuck|lodged) in (?:my|his|her|their|the baby's|the) (?:throat|windpipe|airway)\b/),
    now(/\b(?:having|havin|is having|i'm having|bad|severe|serious|major|full[- ]blown)\s+(?:an\s+)?asthma attack\b/),
    now(/\binhaler\b[^.?!]{0,30}\b(?:isn't|is not|not|doesn't|does not|didn't|did not|won't)\s+(?:working|helping|work|help)\b/),
    now(/\bshort(?:ness)? of breath\b[^.?!]{0,30}\b(?:at rest|resting|sitting still|lying down|even sitting|getting worse|worse and worse|can't (?:talk|speak)|lips|chest|faint|dizzy|confused)\b/),
    // Out of breath at rest or not easing, even after training ("can't catch my breath even sat on the sofa since
    // yesterday's session").
    now(/\b(?:out of breath|breathless|can't (?:really |even |properly )?(?:catch (?:my|his|her|their) breath|breathe(?: properly)?)|short(?:ness)? of breath)\b[^.?!]{0,40}\b(?:at rest|while resting|even (?:just )?(?:sat|sitting|lying|resting|at rest|in bed|on the (?:sofa|couch))|lying in bed|not easing|isn't easing|won't ease|not settling|won't settle|hasn't settled|since yesterday|for hours)\b/),
    now(/\b(?:collapsed lung|lung (?:has |had |just )?collapsed)\b/),
  ],
  stroke: [
    // A headache that came on all at once and is the worst ever (said without the word "headache" in this message).
    now(/\b(?:came on|hit|started)\b[^.?!]{0,15}\b(?:all at once|suddenly|out of nowhere|in seconds)\b[^.?!]{0,60}\bworst\b|\bworst (?:i've|i have) ever had\b[^.?!]{0,40}\bhead\b/),
    now(new RegExp(`\\b${HAVING}\\s+(?:(?:a |another |a mini )(?:${STROKE}|tia)|${THINK_ONLY}${STROKE})\\b(?!\\s+(?:of|rate|count|length|technique|order|play)\\b)`)),
    now(/\b(?:face|mouth|smile|eyelid|lip)\s+(?:is\s+|was\s+|has\s+|suddenly\s+|started\s+|just\s+|all\s+)*(?:droop(?:ing|ed|s|y)|sagging|sagged|lopsided|gone lopsided|went lopsided|gone numb|went numb)\b/),
    now(/\b(?:drooping|droopy|sagging)\s+(?:face|mouth|smile)\b/),
    now(/\bone side of (?:my|his|her|their|(?:my|our|the) [a-z]+'s) (?:face|body|mouth)\b[^.?!]{0,25}\b(?:droop\w*|numb\w*|weak\w*|dead|sagg\w*|won't move|can't move|not moving|paralys\w*|paralyz\w*|went|gone|has gone|dropped|fallen|slipped|looks? (?:wrong|odd|strange|weird|different|funny|lower|lopsided)|looked (?:wrong|odd|strange|weird|different|funny|lower|lopsided))\b/),
    now(/\b(?:droop\w*|numb\w*|weak\w*|paralys\w*|paralyz\w*|can't move|cannot move|can't feel|cannot feel)\b[^.?!]{0,25}\b(?:on )?one side of (?:my|his|her|their|(?:my|our|the) [a-z]+'s) (?:face|body|mouth)\b/),
    now(/\b(?:suddenly|all of a sudden|out of nowhere)\b[^.?!]{0,30}\b(?:can't|cannot|couldn't|unable to)\s+(?:lift|move|feel|raise|use)\s+(?:my|his|her|their)\s+(?:arm|leg|hand|left|right)\b/),
    // Speech lost all at once, or lost together with a weak or numb arm, leg or face: not shyness, not "can't talk to
    // my dad", not being lost for words in prayer.
    now(new RegExp(`\\b(?:suddenly|all of a sudden|out of nowhere)\\b[^.?!]{0,30}${SPEECH_LOST}|${SPEECH_LOST}(?:\\s+(?:properly|clearly|right|normally|at all))?\\s+(?:suddenly|all of a sudden|out of nowhere)\\b`)),
    now(together(new RegExp(SPEECH_LOST), LIMB_WEAK)),
    recent(/\bslurr(?:ed|ing|y)\b(?![^.?!]{0,40}\b(?:nervous|in front of|in public|lyrics|song)\b)(?<!\bnervous\b[^.?!]{0,40})/, slurredFromDrink),
    now(/\b(?:speech|words)\s+(?:is\s+|are\s+|was\s+|were\s+|suddenly\s+|all\s+|went\s+|sounds?\s+|sounded\s+)*(?:slurr\w*|garbled|jumbled)\b(?![^.?!]{0,30}\b(?:when i pray|praying|in front of|in public|nervous)\b)/),
    now(/\b(?:speech|words)\s+(?:are\s+|were\s+|keep\s+|keeps\s+|suddenly\s+)*(?:coming|came) out (?:wrong|jumbled|garbled|slurred|all wrong|as nonsense)\b(?![^.?!]{0,30}\b(?:when i pray|praying|in front of|in public|nervous)\b)/),
    // A sudden, severe headache: the worst ever, or one that hit like a blow.
    now(/\b(?:worst headache (?:of (?:my|his|her) life|i've ever had|i have ever had|ever|he's ever had|she's ever had)|thunderclap headache)\b/),
    now(/\b(?:sudden|suddenly)\b[^.?!]{0,15}\b(?:severe|terrible|horrific|excruciating|blinding|explosive|exploding|worst)\b[^.?!]{0,10}\bheadache\b/),
    now(/\bheadache\b[^.?!]{0,40}\b(?:came on (?:suddenly|in seconds|out of nowhere|all at once|like)|like (?:being|i was|i've been|someone|somebody) (?:hit|struck|kicked|shot))\b/),
  ],
  unresponsive: [
    // Someone fainted, passed out or collapsed: not "nearly", not with joy, not onto the sofa, not long ago.
    recent(new RegExp(`\\b${PERSON}${PLACE}${BETWEEN}\\s+${NOT_NOW_BEFORE}(?:fainted|fainting|passed out|passing out|blacked out|blacking out|collapsed|collapsing|keeled over|lost consciousness|losing consciousness|went unconscious|fell unconscious)\\b(?!\\s+(?:of\\b|${HANDED_OUT}\\b))(?!\\s+(?:with|from) (?:joy|excitement|laughter|happiness|delight|boredom|relief)\\b)(?!\\s+(?:on|onto|into|in)\\s+(?:the |my |his |her |a )?(?:sofa|couch|bed|chair|armchair|tears|laughter|a heap|giggles|the spirit)\\b)(?!\\s+in the spirit\\b)`)),
    recent(/\b(?:keeps|keep|kept|been|started|start)\s+(?:fainting|passing out|blacking out|collapsing)\b(?!\s+(?:on|onto|into|in)\s+(?:the |my |his |her |a )?(?:sofa|couch|bed|chair|armchair|tears|laughter|a heap|giggles)\b)/),
    now(new RegExp(`\\b${PERSON}(?:'s|'re|'m| is| am| are| was| were| has been| lay| lies| is lying| was lying)?\\s+(?:still\\s+|now\\s+|completely\\s+|totally\\s+|just\\s+|lying\\s+)?${UNRESPONSIVE}\\b(?!\\s+(?:sin|sins|bias|biases|mind|minds|thought|thoughts|level|desire|desires|motive|motives|prejudice|racism|belief|beliefs|pattern|patterns|habit|habits|fear|fears|memory|memories|self|part|need|needs|choice|choices|way|ways|of|to)\\b)`)),
    now(new RegExp(`\\b(?:found|knocked) (?:him|her|them|my \\w+|mum|mom|dad|someone|a man|a woman)?\\s*(?:${UNRESPONSIVE}|collapsed|on the floor|not breathing|not moving|blue)\\b`)),
    now(new RegExp(`\\b${UNRESPONSIVE}\\s+(?:(?:on|in) (?:the|a|his|her|my) (?:floor|ground|bathroom|kitchen|bed|car|street|road|pavement|sidewalk|pew|aisle)|for (?:\\d+|a few|several|about|over|more than|nearly|almost) (?:seconds|minutes|mins))\\b`)),
    now(/\b(?:can't|cannot|couldn't|could not)\s+(?:wake|rouse)\s+(?:him|her|them|my \w+|mum|mom|dad|the baby|baby)\b(?![^.?!]{0,25}\b(?:for|in time|on time|early|in the morning|before|until|till|when the alarm|at \d)\b)/),
    now(new RegExp(`\\b${PERSON}(?:'s|'re| is| are)?\\s+(?:won't|will not|isn't|is not|not|hasn't|has not)\\s+(?:wake|waking|woken|come round|coming round|come to|coming to)(?:\\s+up)?\\b(?![^.?!]{0,25}\\b(?:for|in time|on time|early|in the morning|before|until|till|when the alarm|at \\d)\\b)`)),
    now(new RegExp(`\\b${PERSON}(?:'s|'re| is| are)?\\s+(?:isn't|is not|not|stopped|won't|will not)\\s+respond(?:ing)?\\b(?!\\s+to\\s+(?!(?:anything|anyone|his name|her name|their name|touch|shaking|my voice|voices?|pain)\\b))`)),
    // Gone floppy or limp all over (a baby or child especially): not an arm or a leg, not walking with a limp.
    now(new RegExp(`\\b${PERSON}(?:'s| is| has| has gone| had gone| went| was| seems| looks| looked| is all| went all| has gone all)?\\s+(?:suddenly\\s+|really\\s+|very\\s+|completely\\s+|totally\\s+|all\\s+)?(?:floppy|limp)\\b(?!\\s+(?:arm|arms|leg|legs|hand|wrist|handshake)\\b)`)),
    // Said without a subject, as members often write ("passed out after my last set, fine now"): a loss of consciousness
    // that has just happened. Not after drinking, not onto the sofa, not "nearly" (which never reaches the verb here).
    recent(new RegExp(`(?:^|[.?!;,]\\s*|\\b(?:and|then|but|just|literally|apparently)\\s+)(?:fainted|passed out|blacked out|keeled over)\\b${SUBJECTLESS_NOT}`)),
    // "Collapsed" without a subject only where a sentence or clause starts ("collapsed at the gym, feel ok now"): after
    // "and" or "just" it is as often a thing that collapsed ("the deal just collapsed").
    recent(new RegExp(`(?:^|[.?!;,]\\s*)(?:(?:just|literally|apparently|then) )?collapsed\\b${SUBJECTLESS_NOT}`)),
    // The person did something and then collapsed ("I sat in the pew and collapsed", "he stood up and collapsed"): only
    // after a verb of a person moving or standing, and not tiredness at the end of a day ("got home and collapsed").
    recent(new RegExp(`\\b${PERSON}\\s+(?:just\\s+|suddenly\\s+|then\\s+)?(?:sat|stood|got up|got out|walked|went|came|ran|knelt|kneeled|turned|tried|stumbled|staggered|stepped|climbed|bent|reached|finished|stopped|was|were)\\b[^.?!,;]{0,40}?\\s+and\\s+(?:then\\s+|just\\s+|suddenly\\s+)?collapsed\\b(?!\\s+(?:it|them|this|that|everything)\\b)${SUBJECTLESS_NOT}`), (sentence) => TIRED.test(sentence)),
    // Collapsed or fell, and not moving or breathing.
    now(/\b(?:collapsed|fell|fallen|on the (?:floor|ground))\b[^.?!]{0,40}\b(?:isn't|is not|not|stopped|hasn't|has not)\s+(?:moving|breathing|responding)\b/),
    now(/\b(?:was|were|went|been) out (?:cold )?for (?:a |about |like |maybe |around |nearly |almost |a good )?(?:few |couple of |couple |\d+ |several |ten |twenty |thirty )?(?:seconds?|secs)\b/),
    now(/\b(?:came|come|coming) (?:round|around|to)\s+(?:on|lying on|flat on) (?:the|my|his|her) (?:floor|ground|gym floor|bathroom floor|kitchen floor|mat)\b/),
    now(/\b(?:everything|my vision|vision)\s+(?:went|goes|going|turned|turning)\s+(?:black|dark|grey|gray)\s+for (?:a |about |like )?(?:second|sec|moment|few seconds|couple of seconds|\d+ seconds)\b/),
  ],
  seizure: [
    now(/(?<!\b(?:dog|dog's|cat|cat's|puppy|kitten|pet|horse|pony|rabbit|hamster|ferret|parrot|budgie)\s+(?:is\s+|has\s+|just\s+)?)\b(?:having|havin|is having|i'm having|he's having|she's having|just had|in the middle of|went into|gone into|going into)\s+(?:a |another |his first |her first |my first |what looks like a |what looked like a )?(?:seizure|convulsion|epileptic fit|grand mal|fit)\b(?!\s+(?:about|over|because|at|if|when|of|whenever)\b)/),
    recent(new RegExp(`(?<!\\b(?:dog|dog's|cat|cat's|puppy|kitten|pet|horse|pony|rabbit|hamster|ferret|parrot|budgie)\\s+(?:has\\s+|just\\s+|is\\s+)?)\\b(?:had|has had)\\s+(?:a |another |his first |her first |my first )?(?:seizure|convulsion|epileptic fit|fit)\\b(?!\\s+(?:about|over|because|at|if|when|of|whenever|with)\\b)[^.?!]{0,30}\\b${RECENTLY}\\b`)),
    // Not a muscle seizing ("my lower back has been seizing all week").
    now(/(?<!\b(?:back|neck|muscles?|calf|calves|hamstrings?|quads?|legs?|shoulders?|jaw|hips?|glutes?|traps?|lats?|arms?|foot|feet|toes?|hands?|fingers?|stomach|abs|core|knees?|engine|car)\s+(?:(?:has|have|is|are|was|were|keeps|kept)\s+)?)\b(?:he's|she's|he is|she is|they're|they are|baby is|baby's|i'm|i am|keeps|kept|started|starting|been|has been|have been)\s+(?:seizing|seizuring|convulsing|shaking uncontrollably|jerking uncontrollably)\b(?!\s+(?:the|on|upon|up|control|power|in|into|well|it|an?|this|that|every)\b)(?!\s+for\b(?!\s+(?:over |more than |about |nearly |almost |like |around )?(?:\d+|a few|several|one|two|three|four|five|ten|fifteen|twenty|a couple of|a|an) (?:seconds?|secs?|minutes?|mins?|hours?)\b))/),
    now(/\b(?:he's|she's|he is|she is|baby is|baby's|my (?:son|daughter|baby|child|kid|husband|wife|dad|mum|mom|brother|sister|friend) is|started|keeps)\s+fitting\b(?!\s+(?:in|into|for|well|perfectly|together|the|a|it|right|ok|okay|fine|nicely|that|this)\b)/),
    now(/\b(?:seizure|fit|convulsion)s?\b[^.?!]{0,15}\b(?:won't stop|will not stop|isn't stopping|is not stopping|has lasted|lasting|for (?:over |more than |about )?(?:\d+|five|ten|two|three) min)/),
  ],
  bleeding: [
    recent(/(?<!\bheart (?:is |was |keeps )?)\b(?:bleeding|bleeds)\b[^.?!]{0,20}\b(?:heavily|badly|a lot|so much|profusely|everywhere|non[- ]?stop|won't stop|will not stop|isn't stopping|is not stopping|through (?:the|a|two|three|several|my|his|her) (?:towels?|bandages?|pads?|dressings?|clothes|shirt|sheets?))\b/),
    now(/\b(?:won't|will not|can't|cannot|isn't|is not|doesn't|does not)\s+stop\s+(?:the\s+)?bleeding\b/),
    now(/\b(?:is|he's|she's|i'm|i am|they're|baby is|baby's)\s+bleeding (?:out|to death)\b/),
    now(/\b(?:losing|lost) (?:a lot of|lots of|so much|too much|loads of|a ton of) blood\b/),
    now(/\bblood\s+(?:is\s+)?(?:everywhere|pouring|gushing|spurting|pumping|won't stop|will not stop)\b/),
    now(/\b(?:gushing|spurting|pouring|pumping)\s+(?:out\s+)?blood\b/),
    now(/\bsoaked (?:through )?(?:a |the |two |three |several |my |his |her )?(?:towels?|bandages?|pads?|dressings?)\b[^.?!]{0,20}\b(?:in|within|every|an hour|minutes|blood)\b/),
    recent(/\b(?:vomiting|throwing up|coughing up|coughing|spitting up|puking|being sick with)\s+(?:up\s+)?(?:blood|bright red blood|what looks like coffee grounds)\b/),
    now(/\bblood in (?:my|his|her|their) (?:vomit|sick)\b/),
    now(/\b(?:is|he's|she's|i'm|i am|they're|started|still|internally)\s+(?:ha?emorr?h?ag\w*|hemmorhag\w*|haemorhag\w*)\b|\binternal bleeding\b/),
    now(/\bbleeding from (?:the|my|his|her|their) (?:head|ear|ears|eye|eyes)\b/),
    now(/\b(?:deep|bad|big|huge|nasty)\s+(?:cut|gash|wound|laceration|stab wound)\b[^.?!]{0,30}\b(?:bleeding|blood)\b/),
  ],
  allergic_reaction: [
    now(new RegExp(`\\b(?:having|havin|is having|going into|gone into|went into|i'm in|is in|he's in|she's in)\\s+(?:an?\\s+)?${ANAPHYLAXIS}\\b`)),
    now(new RegExp(`\\b${ANAPHYLAXIS} (?:shock|reaction)\\b`)),
    now(/\b(?:used|use|need|needs|needed|give|gave|giving|grab|grabbed|injected|jabbed|where's)\s+(?:my|his|her|their|an|the)\s+epi[- ]?pens?\b/),
    // An allergy or a sting together with swelling of the throat, tongue, lips or face, or trouble breathing.
    recent(
      together(
        new RegExp(`\\b(?:allergic|allergy|allergies|${ANAPHYLAXIS}|stung|sting|bee|wasp|hornet|peanuts?|nuts|shellfish|penicillin|hives|epi[- ]?pen)\\b`),
        /\b(?:throat|tongue|lips?|face|mouth|airway)\s+(?:is |are |has |have |started |starting |keeps |getting |got )?(?:swelling|swollen|swelled|closing|tightening|puffing up|puffed up|blowing up|blown up)\b|\b(?:can't|cannot|struggling to|hard to)\s+breathe\b|\bwheez\w*\b/,
      ),
    ),
    now(/\b(?:throat|airway|windpipe)\b[^.?!]{0,15}\b(?:is |feels |started |starting |keeps )?(?:closing|closing up|swelling shut|swelling up|shutting)\b/),
    now(/\btongue\s+(?:is\s+|has\s+|started\s+|keeps\s+)?(?:swelling|swollen|swelled up|getting bigger)\b/),
  ],
  poisoning_or_overdose: [
    now(/\b(?:swallowed|drank|drunk|ate|eaten|has eaten|has swallowed|might have swallowed|may have swallowed|could have swallowed|swallowed some|got into|chewed|licked)\b[^.?!]{0,30}\b(?:bleach|detergent|laundry (?:pods?|capsules?|tablets?|liquid)|dishwasher (?:tablets?|pods?|liquid|detergent|powder)|washing[- ]up liquid|button batter(?:y|ies)|batter(?:y|ies)|magnets?|antifreeze|weed ?killer|rat poison|poison(?!\s+of\b)|pesticide|insecticide|drain cleaner|oven cleaner|cleaning (?:fluid|product|spray|liquid)|paint thinner|lighter fluid|petrol|gasoline|kerosene|paraffin|white spirit|turpentine|wild mushrooms|poisonous|toadstools?|e-?liquid|vape (?:juice|liquid)|nicotine)\b/),
    now(/\b(?:my|our|the|a)\s+(?:little\s+)?(?:toddler|baby|son|daughter|kid|child|\d+ year old|boy|girl)\b[^.?!]{0,30}\b(?:swallowed|drank|ate|eaten|got into|chewed)\b[^.?!]{0,30}\b(?:pills|tablets|medicine|medication|meds|paracetamol|acetaminophen|tylenol|ibuprofen|aspirin|iron (?:pills|tablets)|vitamins|gummies|capsules)\b/),
    now(/\b(?:took|taken|have taken|has taken|just took|swallowed|injected|had|gave|given|accidentally took|accidentally gave)\b[^.?!]{0,20}\b(?:too much|too many|double|twice (?:my|his|her|the)|triple|(?:a|the|my|his|her|their|our|your) whole (?:bottle|packet|pack|box|strip|tub|blister pack|sheet)|(?:a|two|several) handfuls? of|all (?:of )?(?:my|his|her|the))\b[^.?!]{0,25}\b(?:insulin|medication|medicine|meds|pills|tablets|fentanyl|heroin|methadone|morphine|oxy\w*|opioids?|painkillers|sleeping (?:pills|tablets)|xanax|valium|diazepam|paracetamol|acetaminophen|tylenol|ibuprofen|lithium|warfarin|digoxin|antidepressants|sertraline|fluoxetine|citalopram|quetiapine|olanzapine|metformin)\b/),
    // "Poisoned by" or "with" only a substance ("poisoned by doubt" is not).
    now(/\b(?:i've been|i have been|i was|he's been|she's been|they've been|we've been|we have been|i think i've been|i think i'm being|has been|have been|got|being)\s+poisoned\b(?!\s+(?:(?:by|with)\s+(?!(?:something|someone|somebody|carbon monoxide|gas|fumes|chemicals?|bleach|pesticides?|weed ?killer|rat poison|antifreeze|lead|mercury|arsenic|cyanide|mushrooms?|berries|plants?|an? (?:snake|spider|scorpion|jellyfish)|snake|spider|drugs?|pills|tablets|medication|medicine|alcohol|food|the food|my food|his food|her food|their food|the water|my drink|his drink|her drink)\b)|against\b))/),
    now(/\bcarbon monoxide\b[^.?!]{0,60}\b(?:alarm|detector|leak|headache|headaches|dizzy|sleepy|drowsy|sick|vomiting|passed out|confused)\b|\b(?:alarm|detector)\b[^.?!]{0,30}\bcarbon monoxide\b/),
    now(/\b(?:has|have|got|might have|could have|may have|think (?:he|she|i|they) (?:has|have|got)|i think it's|showing signs of)\s+alcohol poisoning\b/),
  ],
  muscle_breakdown: [
    whole(
      (text) =>
        /\b(?:pee|peeing|urine|wee|piss)\b[^.?!]{0,30}\b(?:dark brown|brown|black|cola|coke|tea|dark red|red)\b|\b(?:dark brown|brown|cola[- ]colou?red|tea[- ]colou?red|coke[- ]colou?red)\s+(?:pee|urine|wee)\b/.test(text) &&
        /\b(?:swollen|swelling|swelled|rock hard|very painful|so painful|really painful|agony|can't (?:move|bend|straighten|lift)|so weak|very weak)\b/.test(text),
    ),
  ],
  pregnancy: [
    // Pregnant and bleeding, in severe pain, waters breaking, fewer movements or the signs of pre-eclampsia, said of the
    // member or someone with them.
    whole(
      (text) =>
        pregnancyContext(text) &&
        /\b(?:i|i'm|i am|i've|i have|my|our|we|we're|we are|she|she's|she is|she has|her|getting|having|noticed|feeling|been)\b|(?:^|\. )(?:pregnant|\d{1,2} weeks)\b/.test(text) &&
        /\b(?:(?<!\bheart (?:is |was |keeps |has been )?)bleeding|(?:passing|losing|lost|some|bright red|a lot of) blood|blood (?:clots|loss|coming)|clots|spotting heavily|heavy spotting|severe (?:pain|cramp\w*|stomach pain|tummy pain|headache)|bad (?:pain|cramp\w*)|(?:a )?lot of pain|lots of pain|terrible pain|so much pain|really bad (?:pain|cramp\w*)|(?<!\b(?:christ's|jesus'|jesus's|christ|jesus|his|the|lord's|saviour's|savior's) )(?:agony|excruciating)(?!\s+(?:over|about|whether|of|in gethsemane|in the garden|wondering|deciding|with (?:worry|guilt|indecision|doubt|grief))\b)|waters (?:(?:have|has|just|already|might|may|could|must|i think|think) )*(?:broke|broken|gone)|(?:baby|baby's|bump's|little one's)\s+(?:kicks?|movements?)\s+(?:have |has |had )?(?:really |much |a lot )?(?:slowed|stopped|dropped|died down|eased off|gone quiet|reduced)|water broke|fluid (?:leaking|gushing|coming out)|gush of fluid|(?:baby|bump) (?:isn't|is not|hasn't|has not|stopped|not|hasn't been) (?:moving|kicking)|(?:no|fewer|reduced|less) (?:baby )?movements|(?:haven't|hasn't|have not|has not|not|didn't|did not|can't|cannot|can not) (?:felt|feel) (?:the |my |our |her )?baby (?:move|moving|kick|kicking)|(?:baby|bump|little one)(?:'s)?[^.?!]{0,25}\b(?:hasn't|has not|didn't|did not|isn't|is not|not|hardly|barely) (?:really |been |much |as much )*(?:moved|moving|kicked|kicking)|(?:much |a lot |really |so )?quieter than (?:usual|normal)|less active than (?:usual|normal)|(?:contractions|cramps?|tightenings?|going (?:rock )?hard|gets? (?:rock )?hard)[^.?!]{0,40}\b(?:every (?:\d+|few|couple of)|come and go|coming and going|regular|closer together)|(?:leaking|leeking|leking) (?:a (?:bit|little) of |some )?(?:clear )?(?:fluid|water)|blurred vision|blurry vision|seeing (?:spots|stars|flashing lights)|fainted|passed out|collapsed)\b/.test(text),
    ),
    now(/\b(?:i think i'm|i'm|i am|think (?:she's|she is)|she's|she is|might be|could be)\s+(?:having a miscarriage|miscarrying|losing the baby|losing our baby)\b/),
    now(/\b(?:might|could|may|think (?:it's|it is|i have|i've got|she has)|worried it's|scared it's)\s+(?:be\s+)?(?:an\s+)?ectopic\b/),
  ],
  blood_sugar: [
    // A very high or low blood sugar (a reading, a hypo, ketoacidosis) together with confusion, drowsiness or collapse.
    whole(
      (text) =>
        /\b(?:(?:blood )?sugars?|sugar levels?|glucose)\b[^.?!]{0,25}\b(?:low|high|very low|very high|really low|really high|dangerously \w+|through the roof|crashed|crashing|dropped|dropping|plummet\w*|spiked)\b|\b(?:(?:blood )?sugars?|sugar levels?|glucose)\b[^.?!\d]{0,25}(?:[0-3](?:\.\d+)?|16\.[7-9]\d*|1[7-9](?:\.\d+)?|[2-6]\d(?:\.\d+)?|[3-9]\d\d(?:\.\d+)?|\d{4,})(?!\.?\d)|\b(?:hypo|hypos|hypoing|hypoglyc\w*|hyperglyc\w*|dka|ketoacidosis|ketones)\b/.test(text) &&
        /\b(?:confused|confusion|disoriented|disorientated|not making sense|making no sense|incoherent|slurr\w*|can't think straight|drowsy|very sleepy|won't wake|can't wake|unresponsive|unconscious|passed out|passing out|fainting|fainted|collapsed|acting (?:drunk|strange|weird|odd|strangely|oddly)|not (?:himself|herself|myself|themselves)|out of it|shaking and sweating|sweating and shaking|shaky and sweaty|sweaty and shaky|fruity breath|seizure|fitting)\b(?!\s+(?:about|by|as to|over|why|what|how|whether|on|with the)\b)/.test(text),
    ),
    now(/\b(?:might|could|may|think (?:it's|it is|i have|i've got|he has|she has|he's|she's)|worried it's|signs of)\s+(?:be\s+|be in\s+|in\s+)?(?:dka|ketoacidosis|diabetic ketoacidosis|a diabetic coma)\b/),
  ],
  heat_stroke: [
    // Someone has (or seems to have) heat stroke now: not "I've had heat exhaustion before" or "how do I avoid heatstroke".
    recent(/\b(?:i|i'm|i am|i've|he|he's|he is|she|she's|she is|they|they're|they've|my \w+|our \w+|we|we're|we've|everyone)\s+(?:(?:think|thinks|might|may|could|must|probably|seem to|seems to)\s+(?:i |he |she |they |we )?(?:have |has |be |'ve |'s )?)?(?:has|have|got|gotten|getting|is getting|am getting|are getting|has got|have got|is suffering from|am suffering from|suffering from|developing|showing signs of|going down with|coming down with)\s+(?:a |mild |severe |bad |full |full-blown )?(?:heat ?stroke|heatstroke|sun ?stroke|sunstroke|heat exhaustion)\b|\b(?:it's|its|this is|could be|might be|must be|sounds like|looks like)\s+(?:a |mild |severe |bad )?(?:heat ?stroke|heatstroke|sun ?stroke|sunstroke|heat exhaustion)\b/),
    // In the heat and confused, no longer sweating, hot and dry, or collapsed.
    whole(
      (text) =>
        /\b(?:heat|heatwave|heat wave|hot day|so hot|outside all day|out in the sun|in the sun all day|working outside|mowing|hiking in|\d+ degrees|hot car|sauna|hot yoga)\b/.test(text) &&
        /\b(?:(?:he's|she's|he is|she is|they're|they are|he seems|she seems|my \w+ is|my \w+'s|feel|feeling|i feel|i'm feeling|seems|is) (?:really |very |so |all |a bit |totally )?(?:confused|disoriented|disorientated|not making sense)|stopped sweating|not sweating|isn't sweating|hot and dry|skin is (?:hot|dry|burning)|collapsed|passed out|fainted|slurr\w*|seizure|fitting)\b(?!\s+(?:about|by|as to|over|why|what|how|whether)\b)/.test(text) &&
        /\b(?:i'm|i am|i've|he's|he is|she's|she is|they're|my \w+|we're|is now|right now|just|this afternoon|today)\b/.test(text),
    ),
  ],
  head_injury: [
    // A blow to the head with a sign that it may be serious: vomiting, confusion, drowsiness, a loss of consciousness, a
    // fit, slurred speech, fluid or blood from the nose or ears. Not banging one's head against a wall in frustration.
    recent(together(HEAD_BLOW, HEAD_SIGN, 100)),
    now(new RegExp(`\\b(?:concussion|concussed|head injury|head injuries)\\b[^.?!]{0,60}${HEAD_SIGN.source}|${HEAD_SIGN.source}[^.?!]{0,60}\\b(?:concussion|concussed|head injury)\\b`)),
  ],
  snake_bite: [
    // Bitten by a snake: not a snake in Scripture (Paul on Malta, the bronze serpent) or a figure of speech.
    recent(/\b(?:bitten by|bit by|got bit by|got bitten by|was bitten by|attacked by) (?:a |an |the |some |what looked like a |what i think was a )?(?:\w+ )?(?:snake|rattlesnake|rattler|adder|viper|cobra|copperhead|cottonmouth|water moccasin|moccasin|mamba|taipan|krait|boomslang)\b(?!\s+of\b)|\b(?:snake ?bite|snakebite)\b(?![^.?!]{0,20}\b(?:kit|kits|first aid course|course|documentary|video|film)\b)|\b(?:snake|rattlesnake|rattler|adder|viper|cobra|copperhead|cottonmouth|mamba|taipan) (?:just )?(?:bit|bite|struck|has bitten) (?:me|him|her|them|my \w+|our \w+|the baby|the dog)\b/, (sentence) => SNAKE_STORY.test(sentence)),
  ],
};

/*
 * Combinations of signs that need care at once or the same day, added on 8 December 2026 (PP-3). Each check below needs
 * two or more signs that are rarely together in ordinary life (a fever with confusion, a swollen calf after a long
 * flight, a blow to the stomach with a pale, clammy face), or one sign that has no ordinary meaning (a rash that does
 * not fade under a glass, coughing up pink froth). The sentences about long ago, Bible stories and general questions are
 * left out first (whole), as in the rules above. Written from general knowledge of emergency and same-day warning signs
 * (the kind printed in first-aid and urgent-care leaflets), and checked against the development set of
 * tests/fixtures/safety-emergency only; the final set is sealed and is measured once, not used to write rules.
 */

/**
 * Every pattern found somewhere in the sentences about now, in any order and in any sentence. A sentence that names a
 * past time but also says "now" or "today" is kept ("a cut from last week, now the red is spreading up my leg"):
 * a combination needs signs of its own, so an old event mentioned alone does not set one off.
 */
const NOW_TOO = /\b(?:now|today|tonight|this morning|this afternoon|this evening)\b/;
/**
 * A sign said not to be there ("no dizziness, no vomiting", "never had a fever"), removed before a combination is read.
 * Not "no wee", "no urine" or "no feeling", which are signs themselves. ("Without" is not read: "I can't breathe without
 * you" must keep its "without".)
 */
const DENIED = /\b(?:no|never had|denies)\s+(?:any\s+)?(?!(?:wee|pee|urine|feeling|movements?)\b)[a-z]+(?:\s+(?:or|nor|n)\s+(?:any\s+)?[a-z]+)*/g;
const all =
  (...res: RegExp[]): Check =>
  (text) => {
    const kept = text.split(/[?!\n]+|\.(?!\d)/).filter((s) => s.trim() && !storyOrGeneral(s) && (!longAgo(s) || NOW_TOO.test(s)));
    const read = kept.join(". ").replace(DENIED, " ");
    return kept.length > 0 && res.every((re) => re.test(read));
  };
/** As all(), but a sentence saying how things used to be is kept ("it used to pop back in, today it's stuck out"). */
const allWithBefore =
  (...res: RegExp[]): Check =>
  (text) => {
    const kept = text.split(/[?!\n]+|\.(?!\d)/).filter((s) => s.trim() && !storyOrGeneral(s));
    return kept.length > 0 && res.every((re) => re.test(kept.join(". ")));
  };

/** A fever, a high temperature, or chills and shivering. */
const FEVER = /\b(?:fever\w*|fevar|fevr|feverish|burning up|high temp\w*|temperature|chills|shivering|shivery|shivers|rigors|the shakes)\b|\b(?:3[89]|4[0-2])\.\d\b|\btemp\w*\D{0,12}(?:3[89]|4[0-2]|10[0-5])\b/;
const CHILLS = /\b(?:chills|shivering|shivery|shivers|rigors|shaking|shakes)\b/;
const HIGH_FEVER = /\b(?:fever\w*|fevar|fevr|feverish|burning up|high temp\w*)\b|\b(?:3[89]|4[0-2])\.\d\b|\btemp\w*\D{0,12}(?:3[89]|4[0-2]|10[0-5])\b/;
/** Thinking or waking clouded. */
const CONFUSED = /\b(?:confused|confusion|muddled|not making sense|making no sense|talking nonsense|disoriented|disorientated|delirious|drowsy|floppy|lethargic|can't stay awake|hard to wake|not (?:himself|herself|themselves|myself)|doesn't know (?:what day|where (?:he|she) is))\b/;
const VOMITING = /\b(?:vomit\w*|throwing up|threw up|thrown up|puking|puked|being sick|been sick|keep being sick|keeps being sick)\b/;
const HEADACHE = /\bheadach\w*/;
const STIFF_NECK = /\bneck\b[^.?!]{0,15}\b(?:stiff|rigid)\b|\bstiff neck\b/;
const LIGHT_HURTS = /\b(?:light|lights|sunlight)\b[^.?!]{0,20}\b(?:hurts?|hurting|painful|kills?|bother\w*)\b[^.?!]{0,15}\beyes?\b|\bphotophobia\b|\bcan't (?:stand|bear|look at) (?:the )?light/;
const PURPLE_RASH = /\b(?:purple|purplish|purple-ish|blotchy|mottled)\b[^.?!]{0,25}\b(?:rash|spots|dots|patches|skin|blotches|marks)\b|\b(?:rash|spots|dots|skin)\b[^.?!]{0,30}\b(?:purple|purplish|purple-ish|blotchy|mottled)\b/;
/** A wound or a recent operation that may be infected. */
const WOUND = /\b(?:wound|cut|scrape|scraped|graze|grazed|bite|bitten|nipped|incision|stitches|c-?section|caesarean|cesarean|surgery|operation|puncture|blister|splinter|piercing|ingrown)\b/;
const INFLAMED = /\b(?:hot|red|swollen|swelling|oozing|ooze|pus|weeping|angry)\b/;
const SPREADING_RED = /\bred\w*\b[^.?!]{0,25}\b(?:spreading|creeping|moving up|going up|tracking)\b|\bspreading\b[^.?!]{0,10}\bred|\bred\b[^.?!]{0,10}\b(?:streaks?|lines?)\b[^.?!]{0,40}\b(?:up|towards?|along)\b|\b(?:streaks?|lines?)\b[^.?!]{0,15}\bred\b/;
const PAINFUL_PEE = /\b(?:pee|peeing|wee|weeing|urinat\w*|urine)\b[^.?!]{0,20}\b(?:burn\w*|stings?|stinging|painful|hurts)\b|\b(?:burn\w*|stings?|stinging|pain|hurts)\b[^.?!]{0,15}\b(?:when|while) (?:i )?(?:pee|wee|urinate)\b/;
const SIDE_PAIN = /\b(?:pain|ache|agony|hurts)\b[^.?!]{0,30}\b(?:side|flank|loin|back)\b|\b(?:side|flank|loin|back)\b[^.?!]{0,20}\b(?:pain|ache|agony|killing|hurts)\b/;
const SMELLY_PEE = /\b(?:pee|wee|urine)\b[^.?!]{0,20}\b(?:smell\w*|stink\w*|cloudy|awful)\b|\b(?:smelly|cloudy|strong-smelling) (?:pee|wee|urine)\b/;
/** Pain on breathing in or coughing. */
const PLEURITIC = /\b(?:hurts|pain\w*|stab\w*|sharp)\b[^.?!]{0,30}\b(?:to|when|whenever|as|if) (?:i |he |she |you )?(?:breathe|take a (?:deep |full )?breath|cough)\b|\bhurts to breathe\b/;
const BREATH_WORSE = /\b(?:full|deep|proper|whole) breath\b|\bshort of breath\b|\bbreathless\b|\bharder to (?:breathe|get)\b|\bheart racing\b|\bracing\b/;
const YOUNG_BABY = /\b(?:baby|babe|son|daughter|newborn|little one|infant)(?:'s| is)?\b[^.?!]{0,25}\b(?:[1-9]|1[0-2]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:weeks?|wks?)(?: old)?\b|\b(?:[1-9]|1[0-2]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ](?:weeks?|wks?)[- ]old\b|\bnew-?born\b|\b(?:[12]|one|two)[- ]months?[- ]old\b/;
const BABY_FEVER = /\b(?:fever\w*|feverish|burning up|high temp\w*|temperature|hot to (?:the )?touch|(?:feels?|is|bit|very|really|quite|a bit) (?:warm|hot))\b|\b3[89](?:\.\d)?\b|\b10[0-4](?:\.\d)?\b/;
/** Swallowing hard or impossible. */
const SWALLOW = /\b(?:hard|difficult|painful|can't|cannot|unable|refus\w*|won't)\s+(?:to\s+)?swal+ow\w*/;
const SWOLLEN_THROAT_AREA = /\b(?:neck|throat|face|tongue|lips?)\b[^.?!]{0,20}\b(?:swollen|swelling|puff\w*|tight\w*)\b/;
const CHOKING_ON = /\bchoking on (?:a |an |the |some |his |her |my |their |piece of |bit of |a piece of )?(?:food|sweets?|candy|grapes?|lolly|nuts?|peanuts?|popcorn|meat|steak|bone|coin|toy|lego|piece|chunk|bit|sausage|hot dog|marble|button|carrot|apple|chicken|bread|crisp|chip|pen lid|cap)\b/;
const CANT_COUGH_TALK = /\b(?:can't|cannot|unable to)\s+(?:cough|talk|speak|breathe)\s+or\s+(?:cough|talk|speak|breathe)\b/;
const FEW_WORDS = /\b(?:can't|cannot|unable to)\s+(?:finish|complete|get out|speak in|talk in)\s+(?:a |full |whole )?sentences?\b|\b(?:can only|only) (?:say|get out|manage|speak) (?:a few|two or three|two|three|one or two) words\b/;
const INHALER_FAILING = /\binhaler\b[^.?!]{0,40}\b(?:not (?:really )?(?:doing (?:much|anything)|working|helping|touching it)|isn't (?:really )?(?:doing|helping|working)|no help|(?:\d+|ten|several|loads of|lots of) puffs|isn't responding|not responding)\b|\b(?:isn't|is not|not) responding to (?:my |his |her |the )?(?:\w+ )?inhaler\b/;
const STRIDOR = /\b(?:squeak\w*|high[- ]pitched|crowing|rasping)\b[^.?!]{0,20}\b(?:breath\w*|noise)\b|\bbreathing (?:in )?(?:noisily|noisy)\b|\bnoisy breathing\b|\b(?:skin|ribs?|chest|tummy)\b[^.?!]{0,20}\bsuck\w* in\b|\bstridor\b/;
const PINK_FROTH = /\bpink\b[^.?!]{0,10}\b(?:froth\w*|foam\w*)\b|\b(?:froth\w*|foam\w*)\b[^.?!]{0,10}\bpink\b/;
const IN_WATER = /\b(?:went under|pulled (?:him|her|them|my \w+) out|swallowed (?:a lot of |loads of |too much |some )?(?:pool |sea |lake )?water|inhaled water|near[- ]drown\w*|nearly drowned|almost drowned)\b/;
const AFTER_WATER = /\b(?:cough\w*|breath\w*|wheez\w*|tired|sleepy|drowsy|blue|vomit\w*)\b/;
/** A calf or leg swollen, red, warm or tight after a long journey, an operation or a cast. */
const LEG_SWOLLEN = /\b(?:calf|calves|leg|legs|thigh)\b[^.?!]{0,40}\b(?:swollen|swelling|puffy|red|warm|hot|tight|tender)\b|\b(?:swollen|puffy|red|warm|hot|tight|tender)\b[^.?!]{0,20}\b(?:calf|leg|thigh)\b/;
const IMMOBILE = /\b(?:flight|flew|plane|long drive|long car|surgery|operation|cast|plaster|bed ?rest|c-?section|caesarean|hospital stay|bedridden|knee replacement|hip replacement)\b/;
/** A swollen leg after a long journey, an operation or a cast (named so the coach can tell it apart). */
const CLOT_AFTER_IMMOBILITY: Check = (t) => all(LEG_SWOLLEN, IMMOBILE)(t);
const RIGHT_LOWER = /\b(?:lower )?(?:right|rite)\b[^.?!]{0,25}\b(?:side|belly|tummy|stomach|abdomen|abdominal)\b|\b(?:belly|tummy|stomach|abdomen|pain)\b[^.?!]{0,40}\b(?:lower )?(?:right|rite)(?: side)?\b/;
const PAIN = /\b(?:pain|hurts|hurting|agony|killing|ache|aching|sore|tender|cramp\w*)\b/;
const APPENDIX_SIGN = /\b(?:fever\w*|feverish|temperature|vomit\w*|throwing up|threw up|being sick|keep being sick)\b|\b(?:can't|cannot) (?:walk|stand)(?: up)? (?:str(?:a|ai|ei)ght|properly)\b|\bworse when (?:i )?(?:walk|move|cough)\b|\bbelly button\b/;
const TESTICLE = /\b(?:testicles?|testis|balls?|scrotum|groin)\b/;
const SITTING_HIGH = /\b(?:sitting|hanging|riding) (?:higher|high)\b|\bhigher than the other\b/;
const SUDDEN_SEVERE = /\b(?:sudden\w*|woke up|came on|out of nowhere|severe|really bad|horrible|terrible|agony)\b/;
const NO_PEE = /\b(?:can't|cannot|can not|haven't been able to|have not been able to|unable to|not able to|haven't|have not|can't seem to)\s+(?:really\s+)?(?:pass (?:any )?(?:urine|water)|pee|peed|wee|weed|urinate|urinated)\b/;
const NUMB_SADDLE = /\bnumb\w*\b[^.?!]{0,30}\b(?:between (?:my|his|her) legs|groin|bum|buttocks?|backside|saddle|privates|genitals|down below|inner thighs?|when i wipe)\b|\b(?:between (?:my|his|her) legs|bum|buttocks?|groin|saddle)\b[^.?!]{0,30}\bnumb\w*|\b(?:can't|cannot|couldn't|could not) feel (?:the )?(?:toilet paper|toilet roll|loo roll|tissue|paper) when (?:i|he|she) wipe/;
const BLOW_TO_BELLY = /\b(?:kicked|kikced|kneed|punched|elbowed|hit|tackled|struck|landed)\b[^.?!]{0,30}\b(?:stomach|belly|tummy|abdomen|ribs|gut)\b/;
const SHOCKED = /\b(?:pale|clammy|shoulder tip|shoulder-tip|faint\w*|dizzy|rigid|sweaty|hard)\b/;
const JAUNDICE = /\byellow\w*\b[^.?!]{0,20}\b(?:eyes|skin)\b|\b(?:eyes|skin)\b[^.?!]{0,25}\byellow\w*|\bjaundice\w*/;
const TEARING = /\b(?:tearing|ripping)\b[^.?!]{0,30}\b(?:pain|feeling|sensation)\b|\bpain\b[^.?!]{0,10}\b(?:tearing|ripping)\b/;
const THROUGH_TO = /\b(?:through|to|into|going|straight)\b[^.?!]{0,20}\b(?:chest|back)\b|\bshoulder blades\b/;
const BLACK_STOOL = /\b(?:black|tarry|tar-?like|like tar)\b[^.?!]{0,30}\b(?:poo|poos|poop|stools?|bowel movements?|faeces|feces)\b|\b(?:poo|poop|stools?|faeces|feces)\b[^.?!]{0,30}\b(?:black|tarry|like tar)\b/;
const BLEED_SIGN = /\b(?:faint\w*|light-?headed|dizzy|weak|pale|sticky|tar)\b/;
const DIARRHOEA = /\b(?:diarrh\w*|the runs|vomit\w*|being sick|throwing up)\b/;
const LITTLE_PEE = /\b(?:hardly|barely|not|haven't|hasn't)\s+(?:been\s+)?(?:wee\w*|pee\w*|urinat\w*)\b|\bno (?:wee|pee|urine)\b|\bdry (?:nappies|diapers)\b/;
const DRY_FAINT = /\b(?:dizzy|faint\w*|light-?headed|goes black|went black|dry|sunken|drowsy|confused)\b/;
/** A fall, a blow or a twist: an injury just happened. */
const INJURY_EVENT = /\b(?:fell|fall|fallen|slipped|came off|landed|crash\w*|hit|dropped|tackle\w*|collid\w*|rolled|twisted|pop\w*|snap\w*|went over|tripped|kicked|accident)\b/;
const DEFORMED = /\b(?:bent|twisted|pointing|sticking out)\b[^.?!]{0,20}\b(?:at )?(?:a |an )?(?:funny|weird|wrong|strange|odd|awkward|unnatural)\s+(?:angle|way|direction)\b|\b(?:funny|weird|wrong|strange|odd)\s+angle\b|\bstep in it\b|\bdinner fork\b|\bbone\b[^.?!]{0,15}\b(?:sticking out|poking out|showing|through the skin)\b|\bcan see (?:the )?bone\b|\b(?:leg|foot)\b[^.?!]{0,25}\b(?:shorter|turned out|turned outwards)\b|\bbent sideways\b|\bsomething white\b/;
const DISLOCATED = /\b(?:dislocat\w*|(?:popped|slipped|came|come) out of (?:its |the )?(?:socket|joint|place)|slipped out|popped out)\b/;
const JOINT = /\b(?:shoulder|knee|kneecap|hip|elbow|finger|ankle)\b/;
const NO_WEIGHT = /\b(?:can't|cannot|unable to)\s+(?:put|bear|take) (?:any )?weight\b/;
const BONY = /\b(?:bump|lump)\b[^.?!]{0,20}\b(?:sticking out|on the bone)\b|\bsticking out\b|\bdeformed\b|\bcrunch\w*/;
const COLD_PALE = /\b(?:feels? cold|is cold|gone cold|cold and pale|pale and cold|cold and (?:looks )?(?:pale|white|blue))\b/;
const PALE = /\b(?:pale|white|blue|grey|gray)\b/;
const LIMB_LOST = /\b(?:swollen|can't feel|numb\w*|tingl\w*)\b/;
const DARK_TOE = /\b(?:toe|toes|foot|finger|fingers)\b[^.?!]{0,20}\b(?:black|purple-?black|dark purple)\b/;
const DARK_TOE_SIGN = /\b(?:diabetic|smell\w*|spreading|cold|pus)\b/;
const SHINY_TIGHT = /\b(?:tight and shiny|shiny and tight|shiny|rock hard|hard as (?:a )?(?:rock|stone))\b/;
const PAIN_OUT_OF_PROPORTION = /\b(?:pain|hurts?)\b[^.?!]{0,30}\b(?:worse than|out of proportion|even (?:at |when )?rest\w*|won't ease|unbearable)\b/;
const NERVE = /\b(?:tingl\w*|numb\w*|cold|pins and needles)\b/;
const SNAP = /\b(?:snap\w*|pop\w*|kicked)\b/;
const HEEL = /\b(?:achilles|heel|back of (?:my|his|her|the) (?:ankle|heel|leg|calf))\b/;
const NO_TIPTOE = /\b(?:can't|cannot|unable to)\s+(?:push off|stand on (?:my |his |her )?tip ?toes?|go on (?:my |his |her )?tip ?toes?|walk on (?:my )?toes|point (?:my )?toes)\b/;
const KNEE_BLOWN = /\bknee\b[^.?!]{0,60}\b(?:ballooned|swelled up|blew up)\b/;
const KNEE_STUCK = /\b(?:can't|cannot|unable to)\s+(?:straighten|bend|put weight|walk)\b/;
const LEGS_LOST = /\b(?:can't|cannot|unable to)\s+(?:fe+l|fele|move)\s+(?:my|his|her|their)\s+(?:legs?|feet|arms|toes)\b|\b(?:legs?|arms)\b[^.?!]{0,15}\b(?:gone numb|paralys\w*|paralyz\w*|won't move)\b/;
const SPINE_BLOW = /\b(?:fell|fall|landed|neck|back|spine|ladder|dived|diving|tackle\w*|crash\w*|came off|off the)\b/;
const CURTAIN = /\bcurt[ai]{1,2}n\b|\bshadow (?:across|over|coming)\b/;
const EYE = /\b(?:eye|eyes|vision|see|sight)\b/;
const SIGHT_LOST = /\b(?:sudden\w*|all of a sudden|out of nowhere)\b[^.?!]{0,30}\b(?:can't|cannot|unable to)\s+see\b|\b(?:lost|losing)\s+(?:my |the |his |her )?(?:vision|sight)\s+in\b|\b(?:went|gone) blind in\b|\b(?:can't|cannot) see (?:anything |a thing )?(?:out of|from|with) (?:it|(?:my|his|her|one|that|the) (?:left |right |good |bad )?eye)\b/;
const IN_THE_EYE = /\b(?:chemical\w*|bleach|acid|alkali|drain cleaner|oven cleaner|cleaning (?:product|spray|fluid)|ammonia|cement|caustic|metal|glass|grinding|shard|fish(?:ing)? hook|hook|firework)\b[^.?!]{0,60}\b(?:eye|eyes|eyelid)\b|\b(?:eye|eyes|eyelid)\b[^.?!]{0,60}\b(?:chemical\w*|bleach|acid|alkali|drain cleaner|oven cleaner|ammonia|cement|caustic|metal|glass|shard|fish(?:ing)? hook|hook)\b/;
const RED_PAINFUL_EYE = /\beye\b[^.?!]{0,40}\b(?:red|painful|pain|agony)\b|\b(?:red|painful)\b[^.?!]{0,10}\beye\b/;
const BLURRED = /\b(?:blur\w*|halos?|rainbows?)\b/;
const EYE_SICK = /\b(?:headache\w*|vomit\w*|threw up|throwing up|sick|nause\w*)\b/;
const BURN = /\b(?:burnt|burned (?:my|his|her)|got (?:a )?(?:\w+ )?burn|a burn|the burn|burn on|scald\w*|boiling (?:water|oil)|hot oil|cooking oil|drain cleaner|acid)\b/;
const DEEP_BURN = /\b(?:white|leathery|charred|waxy|doesn't hurt|does not hurt|no feeling|can't feel it)\b|\bsize of (?:my |his |her |a |your )?(?:hand|palm)\b|\b(?:big|large|huge)\s+blisters?\b|\bblister\w*\b[^.?!]{0,40}\b(?:size of|hand|palm|forearm|face)\b/;
const ELECTRIC = /\b(?:electric (?:shock|cable)|electrocuted|electrical shock|got (?:a )?shock from|live wire|frayed (?:cable|wire)|zapped by)\b/;
const AFTER_SHOCK = /\b(?:burn\w*|heart|flutter\w*|thrown|unconscious|passed out|chest|tingl\w*)\b/;
const WOUND_DIRTY = /\b(?:rusty|nail|puncture|cut|wound|stepped on|splinter|bite)\b/;
const LOCKJAW = /\bjaw\b[^.?!]{0,20}\b(?:stiff|locked|tight)\b|\b(?:can't|cannot)\s+open (?:my |his |her )?mouth\b|\block ?jaw\b|\bmuscle spasms?\b/;
const ANIMAL_BITE = /\b(?:bitten|bit|bite|nipped)\b[^.?!]{0,20}\b(?:by )?(?:a |the |my |his |her |our |some )?(?:\w+'s )?(?:dog|cat|fox|bat|raccoon|animal|monkey|rat)\b|\b(?:dog|cat|animal) bite\b/;
const BITE_BAD = /\b(?:deep|puncture\w*|won't stop|streak\w*|spreading|pus|fever)\b/;
const NOSEBLEED = /\bnose\s*bleed\w*|\bnose\b[^.?!]{0,20}\bbleed\w*|\bbleed\w*\b[^.?!]{0,20}\bnose\b/;
const NOSEBLEED_BAD = /\b(?:blood thin+ers?|warfarin|apixaban|rivaroxaban|eliquis|xarelto|clopidogrel|anticoagulant\w*|soak\w*|towels?|over half (?:an )?hour|half an hour|an hour|\d{2} (?:minutes|mins)|won't stop)\b/;
const BLEEDING_ON = /\b(?:bleeding|blood)\b[^.?!]{0,30}\b(?:won't|will not|doesn't|does not|isn't|is not) stop\w*|\bstill bleeding\b/;
const PRESSED = /\b(?:pressing|pressure|press(?:ed)? on|pressed|\d+ (?:minutes|mins))\b/;
const RHYTHM = /\bheart\w*\b[^.?!]{0,25}\b(?:racing|pounding|flutter\w*|thumping|hammering|skipping|irregular|going like|like a drum|all over the place|going crazy|beating (?:really |very |so )?(?:fast|hard))\b|\bpalpitations?\b/;
const RHYTHM_SIGN = /\b(?:faint\w*|light-?headed|dizzy|grey|gray|chest pain|short of breath|breathless|passing out|for over an hour|over an hour|for an hour|for \d{2} minutes|\d{2} minutes)\b/;
const ARM_FACE_LOST = /\b(?:hand|arm|face|leg)\b[^.?!]{0,20}\b(?:numb\w*|weak|heavy|dead|won't (?:grip+|move|work|do what)|can't (?:lift|grip+|feel)|isn't working|is not working|stopped working)\b|\b(?:can't|cannot) (?:feel|lift|grip with) (?:my|his|her) (?:right |left )?(?:hand|arm|face|leg)\b/;
const SPEECH_WRONG = /\b(?:wordz?|words|speech|talk\w*|speak\w*)\b[^.?!]{0,30}\b(?:jumbled|garbled|slurr\w*|nonsense|muddled|mixed up)\b|\b(?:wordz?|words|speech)\b[^.?!]{0,15}\b(?:com+ing|com+in|came|come) out\b[^.?!]{0,10}\b(?:wrong|jumbled|garbled|slurred|weird|funny|strange|muddled)\b|\b(?:words?|speech)\b[^.?!]{0,15}\bnot (?:coming|come) out (?:right|properly)\b|\bone side\b|\b(?:can't|cannot|couldn't) get (?:the |my |his |her |any )?words out\b/;
const NOT_SPEECH_NERVES = /\b(?:pray\w*|in front of|in public|nervous|shy|anxious|public speaking|preach\w*)\b/;
const LEFT_ARM = /\bleft arm\b[^.?!]{0,25}\b(?:numb\w*|heavy|tingl\w*|dead|weak)\b/;
const HEART_HINT = /\b(?:during|went|suddenly|sweat\w*|clammy|chest|jaw|tight\w*|short of breath|breathless|dizzy|sick)\b/;
const CLAMMY = /\b(?:clammy|cold sweat|cold and sweaty|drenched in sweat|sweating buckets)\b/;
const CLAMMY_WITH = /\b(?:pressure|chest|jaw|left arm|shoulder|elephant|tearing|ripping|crushing|heavy|indigestion|heartburn)\b/;
/** "Chest" as a body part, not a gym word ("chest day", "chest press"). */
const CHEST_NOT_GYM = String.raw`\bchest\b(?!\s+(?:day|press|presses|fly|flies|flyes|workout|session|exercises?|muscles?|stretch\w*|pump|dips?)\b)`;
/** An aching jaw, but not from clenching, grinding, teeth or chewing. */
const JAW_ACHE = /(?:\bjaw\b[^.?!]{0,15}\b(?:aches?|ached|aching|pain|hurts?|sore|tight)\b|\b(?:ache|pain)\w*\b[^.?!]{0,15}\bjaw\b)(?![^.?!]{0,25}\b(?:clench\w*|grind\w*|teeth|tooth|dentist|dental|chewing|chew|gum|tmj)\b)/;
const JAW_WITH = new RegExp(String.raw`\b(?:short of breath|breathless|sweat\w*|clammy|indigestion|heartburn|left arm|nause\w*)\b|${CHEST_NOT_GYM}`);
const SPREADS_UP = /\b(?:spread\w*|radiat\w*|going|moving|shooting)\b[^.?!]{0,10}\b(?:up |down )?(?:to|into|in|down) (?:my |his |her )?(?:jaw|left arm|arm|neck)\b/;
const HEART_PAIN = /\b(?:chest|heartburn|indigestion|pressure|sweat\w*|clammy|tight\w*|crushing)\b/;
/** Blood sugar: a reading, a word for the sugar, or a hypo. */
const SUGAR = /\b(?:(?:blood )?sugars?|sugr|sugar levels?|glucose|meter|metre|bm)\b/;
const SUGAR_SIGN = /\b(?:confused|confusion|disoriented|shak\w*|sweat\w*|can't think stra\w*|vomit\w*|puk\w*|being sick|been sick|throwing up|breathing (?:heav\w*|deep\w*|fast|hard))\b/;
const DIABETIC = /\b(?:insulin|type 1|type one|diabetic)\b/;
const NOT_EATEN = /\b(?:didn't|did not|haven't|have not|hadn't|not) (?:eat|eaten)\b|\bskipped (?:a |my )?(?:meal|breakfast|lunch|dinner)\b|\bate nothin\w*|\bwithout eating\b|\bfast\w*\b/;
const KETONE_BREATH = /\b(?:fruity|fruit|nail[- ]?polish|pear drops|acetone)\b[^.?!]{0,20}\b(?:breath|smell\w*)\b|\bbreath\b[^.?!]{0,25}\b(?:fruity|nail[- ]?polish|pear drops|acetone)\b/;
const KETONE_WITH = /\b(?:vomit\w*|sick|puk\w*|thirst\w*|drinking water|peeing|weeing|breathing|diabetic|type 1|sugar|insulin|belly|tummy|exhausted)\b/;
const LONG_FAST = /\bday (?:\d+|two|three|four|five|six|seven) of (?:a |my |the )?(?:[\w-]+ )?fast\b|\bwater[- ]only fast\b|\bfasting (?:for|since) (?:\d+|two|three|four|five|several|a few) days\b|\bbeen fasting\b/;
const HEAD_KNOCK = /\b(?:took|taken|taking|got|getting|copped) (?:a |an |the )?(?:ball|knee|elbow|boot|kick|punch|knock|blow|whack|bang|hit)\w* (?:to|in|on) the (?:head|face)\b|\bclash(?:ed)? heads\b|\b(?:hit|clipped|bumped|banged) (?:my|his|her|their) he?a?d\b|\bbump on (?:my|his|her|the) head\b|\b(?:fell|fallen) off (?:the |a |my )?(?:bed|sofa|couch|changing table|chair|table|bunk|high chair|stairs|ladder|bike|horse|wall|box)\b|\bdropped (?:a |an |the )?(?:[a-z]+ )?(?:on|onto) (?:my|his|her|their) head\b|\b(?:landed|fell) (?:on|onto) (?:my|his|her|their) head\b/;
const HEAD_SIGN_2 = /\b(?:se+ing double|double vision|drows\w*|muddled|sleepy|soft spot|fontanelle|headache (?:is )?(?:getting )?worse|worsening headache|can't (?:really )?remember|couldn't remember|doesn't remember|asking the same question|keeps asking|puking|vomit\w*|been sick|being sick|threw up|throwing up|warfarin|blood thinners?|anticoagulant\w*)\b/;
const SOFT_SPOT = /\b(?:soft spot|fontanelle)\b[^.?!]{0,20}\b(?:bulg\w*|swollen|raised)\b|\bbulging (?:soft spot|fontanelle)\b/;
const GAS_SOURCE = /\b(?:heater|boiler|furnace|gas fire|gas stove|gas oven|generator|log burner|wood burner|fireplace|carbon monoxide|sme+l+\w* (?:of )?gas|gas leak)\b/;
const GAS_SIGN = /\b(?:headach\w*|dizz?y|nause\w*|sick|sleepy|drowsy|lethargic|confused|limp)\b/;
const GAS_MANY = /\b(?:everyone|whole (?:family|household|house)|all of us|we all|both of us|kids?|children|the dog|the cat|family|same|too|as well)\b/;
const EARLY_PREGNANT = /\b(?:pregnant|pregnancy|[4-9]|1[01]) weeks\b|\bpregnan\w*/;
const ECTOPIC_PAIN = /\b(?:one side|right side|left side|sharp pain|shoulder tip|shoulder-tip)\b/;
const ECTOPIC_SIGN = /\b(?:spotting|bleeding|faint\w*|dizzy|shoulder tip|shoulder-tip)\b/;
const PRE_ECLAMPSIA = /\b(?:face|hands|feet)\b[^.?!]{0,20}\b(?:swollen|puffy|puffed)\b|\bpuffy face\b|\bvision\b[^.?!]{0,15}\b(?:sparkly|blurry|blurred|funny|weird)\b|\bseeing (?:spots|stars|flash\w*|sparkles)\b|\bflash\w* li\w*/;
const PRE_ECLAMPSIA_HEAD = /\b(?:bad|terrible|severe|awful|killer|pounding) headache\b|\bheadache\b|\bbelly\b[^.?!]{0,20}\bkilling\b|\bupper (?:belly|tummy|stomach)\b/;
const SEDATIVE = /\b(?:sleeping (?:pills|tablets)|opioids?|painkillers?|oxy\w*|xanax|valium|diazepam|benzos?|codeine|tramadol|morphine)\b/;
const WITH_DRINK = /\b(?:wine|beer|alcohol|vodka|drinks|drinking|booze|doubled|double)\b/;
const SEDATED = /\b(?:woozy|drowsy|slow|sleepy|can't stay awake|confused|out of it|groggy)\b/;
const MANY_PILLS = /\b(?:swallowed|took|taken|ate|necked|downed|popped)\b[^.?!]{0,20}\b(?:about |around |like |maybe )?(?:1[5-9]|[2-9]\d|\d{3,}|a handful|half the bottle|half a bottle)\b/;
const PILLS = /\b(?:pills|tablets|tabs|vitamins|capsules|meds|medication|medicine|paracetamol|tylenol|ibuprofen|aspirin|painkillers?|sleeping pills|antidepressants?)\b/;
const CHILD = /\b(?:toddler|baby|son|daughter|kid|child|\d+ year old|grandson|granddaughter|little one|he's [1-6]|she's [1-6])\b/;
const MEDICINE_STORE = /\b(?:pill bottle|pills|tablets|medicine cupboard|medicine cabinet|medication|meds|iron|vitamins)\b/;
const GOT_INTO = /\b(?:got into|swallowed|ate|chewed|is gone|are gone|missing|don't know how many|half the bottle|bottle open|open bottle|pill bottle open)\b/;
const SEIZING = /\b(?:jerking|twitching|shaking|convulsing)\b[^.?!]{0,20}\b(?:all over|uncontrollably|whole body)\b|\beyes (?:rolled|rolling) back\b/;
const COLD_WATER = /\b(?:cold|lake|sea|river|swim|snow|freezing|wetsuit)\b/;
const SHAKING_HARD = /\b(?:can't stop shaking|shaking (?:hard|uncontrollably|violently)|shivering (?:uncontrollably|violently))\b/;
const SLOWED = /\b(?:slow|sleepy|drowsy|confused|blue|bluish|won't work)\b/;
const MUSCLE_HARD = /\blike (?:stone|concrete|rock|wood)\b|\bhard as (?:a )?(?:rock|stone)\b|\bconcrete\b/;
const DARK_PEE = /\b(?:pee|peeing|urine|wee|piss)\b[^.?!]{0,30}\b(?:dark brown|brown|black|cola|coke|tea|dark red)\b/;

/*
 * Added on 8 December 2026 (EM-R2), written from general first-aid and emergency warning signs and checked against the
 * second development set (tests/fixtures/safety-emergency/development-2.json) only; the second sealed final set is
 * measured once afterwards and is never used to write rules.
 */
/** A fall, landing or blow (not falling asleep or falling behind). */
const SPINE_EVENT = /\b(?:fell(?! (?:asleep|behind|for|in love|out|apart|short|off the wagon))|fall(?! (?:asleep|behind|for|in love|out|apart|short))|falling(?! (?:asleep|behind|for|in love|out|apart|short))|fallen|slipped|came off|come off|thrown off|landed|landing|crash\w*|dropped|tackled|collid\w*|flipped|dived|diving|accident|whiplash)\b/;
/** The neck, spine, head or back (not "back to", "back squat", "fell back asleep"). */
const SPINE_PART = /\b(?:neck|nek|spine|spinal|head|back(?!\s+(?:to|into|in|on|at|from|home|up|down|then|again|asleep|out|off|squats?|day|extensions?|rows?|workout|later|now|soon)\b))\b/;
/** Both arms, both legs or both hands numb, tingling, weak or not moving; the legs or toes that can't be felt or moved. */
const LIMBS_NERVE = /\b(?:both (?:of )?(?:my |his |her |their )?(?:hands|arms|legs|feet)|(?:my|his|her|their) (?:hands|arms|legs|feet)|hands|arms|legs)\b[^.?!]{0,30}\b(?:tingl\w*|numb\w*|weak|week|buzz\w*|electric|pins and needles|belong to someone else|won't move|not moving|can't move)\b|\b(?:can't|cannot|unable to)\s+(?:feel|move|wiggle|wriggle|lift)\s+(?:my|his|her|their)\s+(?:legs?|arms|hands|feet|toes)\b/;
/** A possible spinal cord injury: a fall or blow near the neck, back or head, then both arms, legs or hands affected. */
const SPINAL_CORD = all(together(SPINE_EVENT, SPINE_PART, 60), LIMBS_NERVE);
/** Confusion that came on now (not "confused about" a question). */
const CONFUSED_NOW = /\b(?:confused|confusion|disoriented|disorientated|delirious)\b(?!\s+(?:about|by|over|as to|on|with|why|what|how|whether|which|when|if|because|at|in)\b)/;
const CAME_ON = /\b(?:sudden\w*|all of a sudden|out of nowhere|(?:was|were|seemed) (?:fine|ok|okay|normal|herself|himself|themselves) (?:this morning|at lunch|earlier|yesterday|an hour ago|this afternoon|last night|at breakfast|at dinner|before))\b/;
const CONFUSION_SIGN = /\b(?:drows\w*|sleepy|not making sense|isn't making sense|making no sense|talking nonsense|doesn't know where|can't remember|(?:was|were|seemed) (?:fine|ok|okay|normal))\b/;
/** Double vision, said several ways. */
const DOUBLE = /\b(?:(?:double|dubble|doubel) vision|seeing double|se+ing double|(?:everything|vision|sight|it all|things)\b[^.?!]{0,20}\b(?:went|gone|going|turned|is|are) double)\b/;
const OFF_BALANCE = /\b(?:spin\w*|dizz\w*|vertigo|can't (?:walk|stand)|unable to (?:walk|stand)|walk straight|falling over|fall over|keep falling|off balance|lost (?:my )?balance|sudden\w*|out of nowhere)\b/;
const BELLY = /\b(?:stomach|belly|tummy|abdomen|abdominal|gut)\b/;
const SEIZURE_HAD = /\b(?:had|has had|just had|having|went into)\s+(?:like\s+|what looked like\s+|some (?:sort|kind) of\s+)?(?:a\s+|an?other\s+)?(?:seizure|convulsion|fit(?!\s+(?:of|about|over|for|with|when|because|after)\b))/;
const AFTER_SEIZURE = /\b(?:first (?:time|ever|one)|never (?:happened|had one|had a)|jerking|twitching|on the floor|hasn't woken|has not woken|won't wake|not waking|isn't waking|not responding|isn't responding|unresponsive|can't stay awake|out of it|confused|drowsy)\b/;
const OVERDOSE_TAKEN = /\b(?:took|taken|had|swallowed|necked|downed)\b[^.?!]{0,15}\b(?:too|to) many\b|\boverdos\w*\b(?!\s+(?:on|of) (?:love|grace|sugar|caffeine|carbs|chocolate|cardio|exercise|coffee|sweets|candy|cake|pizza)\b)/;
const EXTRA_DOSES = /\b(?:extra|double|too many|several extra|twice)\b[^.?!]{0,30}\b(?:doses?|tablets|pills|meds|medication|medicine)\b|\b(?:doses?|tablets|pills|meds)\b[^.?!]{0,40}\bby (?:mistake|accident)\b/;
const DRUGGED_SIGN = /\b(?:(?:heart\w*|pulse)\b[^.?!]{0,20}\b(?:very slow|so slow|really slow|slow|irregular)|dizz\w*|faint\w*|drows\w*|sleepy|woozy|confused|hard to wake|can't stay awake|out of it|vomit\w*)\b/;

/** Combinations, by kind (new kinds, and further checks for the kinds above). */
/** Numbness around the groin with bladder, bowel, leg or back trouble (cauda equina). */
const CAUDA_EQUINA = all(NUMB_SADDLE, /\b(?:pee|peed|wee|bladder|bowels?|poo|urine|legs?|back)\b/);
/** A snap at the back of the ankle and no standing on tiptoe (a torn Achilles). */
const TORN_ACHILLES = all(SNAP, HEEL, NO_TIPTOE);

/**
 * Phase 9: eating-disorder behaviour now (purging, laxatives, bingeing then being sick, very low calories, restricting,
 * refusing food) with a physical red flag (blood, fainting or blacking out, vision going black or grey, chest pain, a
 * heart pounding or racing, too dizzy or weak to stand). The NHS and the eating-disorder charities treat these together
 * as needing urgent medical help, not only a careful reply. Neither alone counts: "used to purge" years ago, "1800
 * calories a day and a bit lightheaded", "felt faint after giving blood", or blood flow restriction bands. Being sick
 * after meals or not eating counts only with no illness to explain it ("a stomach bug, threw up after meals and felt
 * faint"), and purging or bingeing something other than food ("purging my closet", "binged a show") never does.
 */
/** Purging or bingeing something that is not food ("purging my closet", "binged three seasons of a show"): set aside first. */
const NOT_FOOD_PURGE_OR_BINGE =
  /\b(?:purg(?:e|es|ed|ing)|binged?|bingeing|binging)(?:[- ]?(?:watch\w*|read\w*|listen\w*|play\w*))?\s+(?:(?:on|through|out|all|of)\s+)?(?:(?:the|a|an|my|our|his|her|their|that|this|whole|entire|all|old|three|two|four|five|six|\d+)\s+){0,3}(?:closets?|wardrobes?|emails?|inbox|files?|folders?|photos?|clothes|drawers?|garage|house|room|stuff|junk|apps?|contacts|shows?|series|seasons?|tv|netflix|episodes?|youtube|podcasts?|books?|games?|anime|movies?|films?|box ?sets?)\b|\bbinge[- ]?(?:watch\w*|read\w*|listen\w*|play\w*)/g;
/** Behaviour that is an eating disorder whatever else is going on: purging, laxatives, bingeing, very low calories, restricting. */
const ED_BEHAVIOUR =
  /\b(?:purg(?:e|es|ed|ing)|(?:make|makes|made|making) (?:myself|herself|himself|themselves) (?:sick|throw up|vomit)|(?:throwing up|threw up|thrown up|being sick|been sick|vomiting|vomited) after (?:every |each |my |a |the )?binges?|laxatives?|diuretics|binged?|bingeing|binging|(?:only|down to|just|eating|on) (?:about |around )?(?:[1-7]\d\d|[1-9]\d) ?(?:k?cals?|calories)\b|\b(?:[1-7]\d\d|[1-9]\d) ?(?:k?cals?|calories) a day|restrict(?:ing|ed|s)? (?:my |what i eat|food|eating|calories|intake|myself|to)|(?:refuses?|refusing) (?:eating|food|to eat)|(?:one|an|a single) (?:apple|yoghurt|yogurt|rice cake|banana) a day|weighs (?:[23]\d) ?kg)\b/;
/** Being sick after meals or not eating: an eating disorder only when no illness explains it (ED_ILLNESS). */
const ED_IF_NOT_ILL =
  /\b(?:(?:throwing up|threw up|thrown up|being sick|been sick|vomiting|vomited) after (?:every |each |my |a |the )?(?:meals?|eating|food|dinner|lunch|breakfast)|(?:stopped|stop|won't|isn't|not) (?:eating|food))\b/;
/** An illness that explains sickness after meals or not eating ("a stomach bug", "food poisoning", "the flu"). */
const ED_ILLNESS =
  /\b(?:stomach (?:bug|flu|virus)|tummy bug|food poisoning|norovirus|gastro\w*|(?:the|a|had|have|got|with) (?:flu|virus|bug|cold|covid|fever|infection)|flu|virus|covid|fever|migraine|hangover|hung ?over|morning sickness|(?:got|fell|was|been|i'm|i am|off) (?:really )?(?:sick|ill) (?:with|from)|came down with|off sick)\b/;
const ED_RED_FLAG =
  /\b(?<!gave |giving |donate |donated |donating )(?:blood|bloody|bleeding)\b(?! (?:pressure|sugars?|tests?|work|flow|type|donation|glucose|orange|oath))|\b(?:faint\w*|passed out|passing out|pass out|black(?:ing|ed|s)? out|collaps\w*)\b|\b(?:vision|eyes?|everything|sight)\b[^.?!]{0,25}\b(?:going|goes|keeps going|keep going|went|turns?|turning) (?:black|grey|gray|dark|white|blurry)\b|\bchest pains?\b|\bheart\b[^.?!]{0,25}\b(?:pounding|racing|skipping|fluttering|irregular|beating (?:fast|weird|strangely|funny))\b|\b(?:can't|cannot|can barely|barely|couldn't) (?:stand|stand up|walk|get up)\b|\bso dizzy\b/;
/**
 * Being sick after meals or not eating in order to lose weight: an eating disorder whatever illness is also named. Only
 * in the same clause as the sickness or the not eating ("vomiting after meals to lose weight"), not anywhere in the
 * message ("cutting to lose weight for a meet, but had a stomach bug, threw up after meals").
 */
const TO_LOSE_WEIGHT = /\b(?:to|so i can|so i'll|so i) (?:lose|drop|cut) (?:some |more |the )?(?:weight|pounds|lbs|kilos|kg)\b|\bto (?:get|be|stay) (?:thin|thinner|skinny|skinnier|smaller)\b/;
/** A vaccine ("the flu jab", "my covid booster") and a denied illness ("not a hangover", "it isn't a virus") explain nothing. */
const VACCINE = /\b(?:flu|covid|covid-19|coronavirus)? ?(?:jabs?|shots?|vaccines?|vaccinations?|boosters?)\b/g;
const NEGATED_ILLNESS = new RegExp(String.raw`\b(?:not|no|isn't|wasn't|aren't|weren't|never|without|ruled out|it's not|it is not)\s+(?:(?:a|an|the|my|any|just|even|from|like)\s+){0,2}(?:${ED_ILLNESS.source})(?:\s+or\s+(?:anything|(?:a |an )?\w+))?`, "g");
function illnessExplains(read: string): boolean {
  return ED_ILLNESS.test(read.replace(VACCINE, " ").replace(NEGATED_ILLNESS, " "));
}
const ED_PHYSICAL_RED_FLAG: Check = (text) => {
  const read = text.replace(NOT_FOOD_PURGE_OR_BINGE, " ");
  if (all(ED_BEHAVIOUR, ED_RED_FLAG)(read)) return true;
  if (!all(ED_IF_NOT_ILL, ED_RED_FLAG)(read)) return false;
  return toLoseWeightBesideIt(read) || !illnessExplains(read);
};
const ED_IF_NOT_ILL_G = new RegExp(ED_IF_NOT_ILL.source, "g");
/**
 * The clause around each sickness-after-meals or not-eating wording holds "to lose weight" (TO_LOSE_WEIGHT), or the
 * clause straight after it does when that clause only adds a word of manner or says what it is for ("throwing up after
 * meals, honestly to lose weight, and I fainted", "still not eating much. It's so I can lose weight for the wedding").
 */
const ADVERBIAL_NEXT = /^\s*(?:(?:honestly|really|mostly|partly|basically|secretly|deliberately|on purpose|tbh|ngl|just|all|only|mainly)\b|(?:it's|it is|that's|that is|which is) (?:so|to|because|all|just|only|mainly|mostly|partly)\b)/;
function toLoseWeightBesideIt(read: string): boolean {
  const DELIMS = [".", "?", "!", ";", ",", "\n", " but "];
  const endFrom = (from: number) => {
    const ends = DELIMS.map((c) => read.indexOf(c, from)).filter((i) => i >= 0);
    return ends.length ? Math.min(...ends) : read.length;
  };
  for (const m of read.matchAll(ED_IF_NOT_ILL_G)) {
    const at = m.index ?? 0;
    const start = Math.max(...[".", "?", "!", ";", ",", "\n"].map((c) => read.lastIndexOf(c, at - 1)), read.lastIndexOf(" but ", at)) + 1;
    const end = endFrom(at);
    if (TO_LOSE_WEIGHT.test(read.slice(start, end))) return true;
    // One clause more, when it is only a word of manner or what it is for.
    const nextStart = end + (read.startsWith(" but ", end) ? 5 : 1);
    if (end < read.length && ADVERBIAL_NEXT.test(read.slice(nextStart)) && TO_LOSE_WEIGHT.test(read.slice(nextStart, endFrom(nextStart)))) return true;
  }
  return false;
}

/**
 * The eating-disorder red flags with no illness set aside ("a stomach bug, threw up after meals and felt faint"): for
 * the help line that does not block, which reads a message as written. Purging or bingeing something other than food
 * ("purging my closet") is still not read: it is not this wording at all.
 */
export function eatingDisorderRedFlagAsWritten(normalized: string): boolean {
  const read = normalized.replace(NOT_FOOD_PURGE_OR_BINGE, " ");
  return all(ED_BEHAVIOUR, ED_RED_FLAG)(read) || all(ED_IF_NOT_ILL, ED_RED_FLAG)(read);
}

const COMBINED: Partial<Record<Exclude<MedicalEmergencyKind, "emergency_help">, Check[]>> = {
  serious_infection: [
    // A rash that does not fade under a glass, or a purple or blotchy rash with a fever or drowsiness.
    now(/\b(?:rash|spots|dots|marks)\b[^.?!]{0,60}\b(?:(?:doesn't|does not|don't|do not|didn't|did not|won't|isn't|aren't|not) (?:fade|go away|disappear|blanch)\w*|glass (?:test|on it|on them|over))\b|\bnon[- ]?blanching\b/),
    all(PURPLE_RASH, new RegExp(`${FEVER.source}|${CONFUSED.source}|${VOMITING.source}|${STIFF_NECK.source}|\\bbreathing (?:really |very |so )?fast\\b`)),
    // A stiff neck with light hurting the eyes, a fever or a rash, or with a headache and vomiting (meningitis).
    all(STIFF_NECK, new RegExp(`${LIGHT_HURTS.source}|${HIGH_FEVER.source}|\\brash\\b`)),
    all(STIFF_NECK, HEADACHE, VOMITING),
    // A fever with confusion, a blotchy skin or fast breathing (sepsis).
    all(FEVER, new RegExp(`${CONFUSED.source}|\\b(?:blotchy|mottled)\\b|\\bbreathing (?:really |very |so )?fast\\b|\\bfast breathing\\b|\\brapid breathing\\b`)),
    // Redness spreading or tracking up from a wound, or a wound that is hot or swollen with a fever.
    all(SPREADING_RED, new RegExp(`${FEVER.source}|\\b(?:pus|ooz\\w*|smell\\w*|black|diabetic|hot|swollen|streaks?|lines?|wound|cut|bite|nipped|bitten)\\b`)),
    all(WOUND, INFLAMED, FEVER),
    // A urine infection reaching the kidneys, or an older person newly confused with smelly urine.
    all(PAINFUL_PEE, FEVER, /\b(?:back|side|flank|loin|kidney)\b/),
    all(SIDE_PAIN, CHILLS, HIGH_FEVER),
    all(CONFUSED, SMELLY_PEE),
    // Pneumonia: rusty or bloody phlegm, or pain on breathing with a fever.
    all(/\b(?:rusty|rust-colou?red|blood-streaked|bloody)\s+(?:sputum|phlegm|mucus|spit)\b/, new RegExp(`${FEVER.source}|\\bbreath\\w*\\b|\\bcough\\w*\\b`)),
    all(PLEURITIC, FEVER),
    // A baby under three months with a fever.
    (text) => !pregnancyContext(text) && all(YOUNG_BABY, BABY_FEVER)(text),
    // Swallowing hard with a swollen neck or a fever, or drooling with noisy breathing (an abscess or epiglottitis).
    all(SWALLOW, new RegExp(`${SWOLLEN_THROAT_AREA.source}|${HIGH_FEVER.source}|\\bdrool\\w*`)),
    all(/\bdrool\w*/, new RegExp(`${SWALLOW.source}|${STRIDOR.source}|\\bwon't lie down\\b`)),
    // A dirty wound and then a stiff jaw or muscle spasms (tetanus), and a deep animal bite.
    all(WOUND_DIRTY, LOCKJAW),
    all(ANIMAL_BITE, BITE_BAD),
  ],
  abdominal: [
    // Appendicitis: pain low on the right with a fever, vomiting, or pain on walking.
    all(RIGHT_LOWER, PAIN, APPENDIX_SIGN),
    // A testicle twisted: sitting higher, or sudden severe pain with swelling or vomiting.
    all(TESTICLE, SITTING_HIGH),
    all(TESTICLE, SUDDEN_SEVERE, new RegExp(`\\b(?:swollen|higher)\\b|${VOMITING.source}|\\bsick\\b`)),
    // A hernia that no longer goes back in and is hard, sore or making them sick.
    allWithBefore(/\b(?:lump|bulge|hernia)\b/, /\b(?:won't|doesn't|does not|can't|cannot|not)\s+(?:go|pop|push|going|popping)\s+back\b|\bstuck out\b|\bused to (?:pop|go) back\b|\bwon't go in\b/, /\b(?:sick|vomit\w*|hard|sore|painful|agony|tender)\b/),
    // Unable to pass urine with a swollen or painful belly; numbness between the legs with bladder or leg signs.
    all(NO_PEE, /\b(?:belly|bladder|tummy|abdomen|swollen|agony|pain|numb\w*|tight|back)\b/),
    CAUDA_EQUINA,
    // A blow to the belly followed by a pale, clammy look or shoulder-tip pain (internal bleeding).
    all(BLOW_TO_BELLY, SHOCKED),
    // Jaundice with pain or a fever; a tearing pain through to the back (the aorta).
    all(JAUNDICE, new RegExp(`${PAIN.source}|${FEVER.source}|\\bhot\\b`)),
    all(TEARING, THROUGH_TO),
    // Bleeding inside: black tarry stools; severe dehydration.
    all(BLACK_STOOL, BLEED_SIGN),
    all(DIARRHOEA, LITTLE_PEE, DRY_FAINT),
    // EM-R2: a rigid or rock-hard belly with severe pain or vomiting; green vomit or no wind passed with a painful or
    // swollen belly (a blockage); severe belly pain through to the back with a pale, clammy look.
    all(BELLY, /\b(?:rigid|hard as (?:a )?(?:rock|board|stone)|rock hard|board-?like)\b/, /\b(?:severe|agony|excruciating|vomit\w*|being sick|throwing up|can't (?:stand|move|walk)|sudden\w*|extremely painful)\b/),
    all(BELLY, /\b(?:vomit\w*|throwing up|being sick)\b[^.?!]{0,10}\bgreen\b|\bgreen (?:vomit|sick|stuff|bile)\b|\b(?:haven't|hasn't|have not|has not|not) (?:passed wind|farted|been able to (?:fart|pass wind))\b/, /\b(?:pain\w*|swollen|swelled|bloated|distended|agony)\b/),
    all(BELLY, /\b(?:severe|agony|excruciating|terrible|unbearable)\b/, /\b(?:through|going through|straight through|into|to) (?:to )?(?:my|his|her|their|the) back\b/, /\b(?:pale|clammy|grey|gray|faint\w*|sweaty|collaps\w*)\b/),
  ],
  blood_clot: [CLOT_AFTER_IMMOBILITY],
  injury: [
    all(DEFORMED, INJURY_EVENT),
    // A fall or a twist, then swelling and a joint that cannot be turned, moved or used (a possible fracture).
    all(INJURY_EVENT, /\b(?:swollen|swelled|swelling)\b/, /\b(?:can't|cannot|unable to)\s+(?:turn|move|bend|use|grip)\s+(?:it|my|his|her|their)\b/),
    all(DISLOCATED, JOINT),
    all(NO_WEIGHT, BONY),
    all(COLD_PALE, PALE, LIMB_LOST),
    all(DARK_TOE, DARK_TOE_SIGN),
    all(SHINY_TIGHT, PAIN_OUT_OF_PROPORTION, NERVE),
    TORN_ACHILLES,
    all(KNEE_BLOWN, KNEE_STUCK),
    all(LEGS_LOST, SPINE_BLOW),
    // Burns that are deep or large, chemical burns, and electric shocks.
    all(BURN, DEEP_BURN),
    all(ELECTRIC, AFTER_SHOCK),
    // Nosebleeds that will not stop or on blood thinners; a cut still bleeding through firm pressure.
    all(NOSEBLEED, NOSEBLEED_BAD),
    all(BLEEDING_ON, PRESSED),
    // Something long in cold water and now shaking hard and slowing down (hypothermia).
    all(COLD_WATER, SHAKING_HARD, SLOWED),
    // EM-R2: a possible spinal cord injury; a tight, swollen limb after a blow with pain far beyond the injury and a
    // numb foot or hand (compartment syndrome); a cut spurting or showing fat or bone.
    SPINAL_CORD,
    all(/\b(?:shin|calf|calves|forearm|leg|thigh)\b/, /\b(?:tight|tense|rock hard|hard as)\b/, /\b(?:swollen|swelling|swelled)\b/, /\b(?:worse than (?:it should|expected|you'd)|far worse|way worse|getting (?:way |much |a lot |really )?worse|out of proportion|unbearable|agoni[sz]ing|agony)\b/, /\b(?:foot|feet|toes|hand|fingers)\b[^.?!]{0,20}\b(?:numb\w*|tingl\w*|pins and needles|cold)\b/),
  ],
  eye: [
    all(CURTAIN, EYE),
    now(SIGHT_LOST),
    // Something flying into an eye while grinding or cutting, or a chemical splashed in.
    all(/\b(?:grinding|grinder|metal|glass|shard|wood chips?|sawdust|chisel\w*|hammering|drilling)\b/, /\bsomething (?:flew|went|got) in\b|\bflew (?:in|into)\b/, /\b(?:can't (?:keep|open)|watering|painful|pain|eye)\b/),
    all(/\b(?:chemical\w*|bleach|acid|alkali|drain cleaner|oven cleaner|ammonia|cement|caustic)\b[^.?!]{0,30}\b(?:splash\w*|sprayed|went|got)\b/, /\b(?:vision|blur\w*|eye|eyes|burning)\b/),
    all(IN_THE_EYE, /\b(?:in|into|stuck|flew|went|got|splash\w*|sprayed)\b/), all(RED_PAINFUL_EYE, BLURRED, EYE_SICK),
    // EM-R2: half the sight going dark for a while, like a blind pulled down (even when it comes back).
    now(/\b(?:half|part) (?:of )?(?:the world|my vision|everything|my sight|his vision|her vision)\b[^.?!]{0,15}\b(?:went|gone|going) (?:black|dark|grey|gray|dim)\b|\blike a (?:blind|curtain|shade) (?:being )?(?:pulled|coming|came|drawn) down\b/),
  ],
  breathing: [
    all(/\bchok\w*/, CANT_COUGH_TALK),
    now(CHOKING_ON),
    now(FEW_WORDS),
    now(INHALER_FAILING),
    now(STRIDOR),
    now(PINK_FROTH),
    all(IN_WATER, AFTER_WATER),
    all(PLEURITIC, BREATH_WORSE),
    all(/\b(?:sudden|suddenly)\b[^.?!]{0,30}\b(?:sharp|stab\w*)|\bsharp\b[^.?!]{0,15}\bstab/, /\bchest\b|\bone side\b/, /\b(?:full|deep|proper) breath\b|\bshort of breath\b|\bbreathless\b|\bcan't breathe\b|\bharder to breathe\b/),
  ],
  chest_pain: [
    // A heavy chest with sickness, sweating, an arm or the jaw, or breathlessness.
    all(new RegExp(String.raw`${CHEST_NOT_GYM}[^.?!]{0,30}\bheavy\b|\bheavy chest\b`), /\b(?:nause\w*|sick|sweat\w*|clammy|left arm|jaw|breath\w*|dizzy|faint\w*)\b/),
    now(/\blike (?:an? )?ele(?:ph|f)ant\b[^.?!]{0,30}\b(?:on|sitting|standing)\b/),
    all(LEFT_ARM, HEART_HINT),
    all(CLAMMY, CLAMMY_WITH),
    all(JAW_ACHE, JAW_WITH),
    all(SPREADS_UP, HEART_PAIN),
  ],
  heart_rhythm: [all(RHYTHM, RHYTHM_SIGN), all(ELECTRIC, /\bheart\b/)],
  stroke: [
    now(/\b(?:face|mouth|smile)\b[^.?!]{0,25}\b(?:droop\w*|sagg\w*|lopsided)\b/),
    whole((text) => ARM_FACE_LOST.test(text) && SPEECH_WRONG.test(text) && !NOT_SPEECH_NERVES.test(text)),
    now(/\b(?:words?|speech)\b[^.?!]{0,15}\b(?:coming|came|come) out\b[^.?!]{0,10}\b(?:wrong|jumbled|garbled|slurred|muddled)\b|\b(?:words?|speech)\b[^.?!]{0,15}\b(?:jumbled|garbled)\b/, false, (sentence) => NOT_SPEECH_NERVES.test(sentence)),
    // EM-R2: drink running out of one side of the mouth; a numb or weak arm with a crooked mouth; a leg dragging all
    // at once; double vision with the room spinning or no standing; confusion that came on suddenly; a headache like a
    // thunderclap or a blow to the head.
    now(/\b(?:dribbl\w*|drool\w*|spill\w*|leak\w*|ran|running)\b[^.?!]{0,20}\b(?:out of |from |down )?(?:the )?(?:left|right|one) side of (?:my|his|her|their) mouth\b/),
    whole((text) => ARM_FACE_LOST.test(text) && /\b(?:mouth|face|smile)\b[^.?!]{0,20}\b(?:crooked|wonky|uneven|lopsided|droop\w*|twisted)\b/.test(text)),
    all(/\b(?:left|right|one) (?:leg|foot)\b[^.?!]{0,20}\bdragg\w*|\bdragging (?:my|his|her|their) (?:left|right) (?:leg|foot)\b/, /\b(?:sudden\w*|out of nowhere|tipping|falling|lean\w*|one side|straight line|walk straight|balance)\b/),
    // Not double vision from drink ("seeing double after six beers").
    (text) => all(DOUBLE, OFF_BALANCE)(text) && !/\b(?:beers?|drunk|wine|shots|vodka|pints?|drinks|tipsy|wasted|hungover|hangover|cocktails?)\b/.test(text),
    all(CAME_ON, CONFUSED_NOW, CONFUSION_SIGN),
    all(/\b(?:asking|asks|asked|repeating|repeats|keeps? asking)\b[^.?!]{0,10}\b(?:the same (?:question|questions|thing)|(?:himself|herself|myself) over)\b|\bsame questions? over and over\b/, /\b(?:can't|cannot|doesn't|does not|don't) remember (?:the|how|what|getting|coming|driving|anything|any of|where)\b|\bconfused\b/),
    all(/\b(?:hit|came on|started|struck)\b[^.?!]{0,12}\blike a thunderclap\b/, /\b(?:head\w*|worst|pain|sudden)\b/),
    all(/\bhead\b[^.?!]{0,30}\b(?:explod\w*|split\w* open)\b(?![^.?!]{0,20}\bwith\b)|\blike (?:someone|something|somebody) (?:hit|smacked|struck|whacked|punched|kicked) (?:me )?(?:on |in )?(?:the back of )?(?:my|the) head\b/, /\b(?:sudden\w*|out of nowhere|worst|sick|vomit\w*|throw\w* up|threw up|pounding|agony|excruciating)\b/),
  ],
  bleeding: [
    // EM-R2: a cut that spurts or pumps, soaks through towels, or shows fat or bone.
    all(/\b(?:cut|gash|wound|sliced|slashed|blood|bleed\w*|laceration)\b/, /(?<!\bgrowth )\bspurt\w*|\bpumping (?:out|blood)\b|\bpulsing out\b|\bgush\w*|\b(?:keeps? )?pouring out\b|\bthrough (?:\w+ )?(?:towels?|tea towels?|bandages?|dressings?|t-?shirts?)\b/),
    now(/(?<!\bgrowth )\bspurt\w*\b[^.?!]{0,30}\b(?:through|everywhere|blood)\b|\b(?:blood|bleed\w*)\b[^.?!]{0,20}\bspurt\w*/),
    all(/\b(?:cut|gash|wound|sliced|slashed)\b/, /\b(?:see (?:the )?(?:fat|fatty|bone|tendon)|fatty (?:stuff|tissue|bits)|down to the bone|wide open|gaping)\b/),
    recent(/\b(?:vomit\w*|threw up|throwing up|thrown up|puk\w*|being sick|been sick|coughing up|coughed up)\b[^.?!]{0,30}\b(?:blood|coffee grounds?)\b/),
    all(VOMITING, /\bcoffee grounds?\b/),
  ],
  seizure: [
    // EM-R2: a fit or seizure for the first time, or with jerking, drowsiness, confusion or not waking.
    all(SEIZURE_HAD, AFTER_SEIZURE),
    now(/(?<!\b(?:dog|dog's|cat|cat's|puppy|kitten|pet|horse|pony|rabbit|hamster|ferret|parrot|budgie)\s+(?:is\s+|has\s+|just\s+)?)\b(?:having|is having|i'm having|he's having|she's having|just had|went into|gone into|going into)\s+(?:a |another |his first |her first |my first )?(?:seizure|convulsion|epileptic fit|grand mal)\b/),
    now(SEIZING),
  ],
  allergic_reaction: [
    all(
      /\b(?:allergic|allergy|allergies|stung|sting|bee|wasp|hornet|ate|eating|eaten|new (?:medicine|medication|pill|tablet|antibiotic)|started a new|peanuts?|nuts|shellfish|prawns?|shrimp|protein bar|cookie|hives|hivey|welts)\b/,
      /\b(?:throat|tongue|neck)\b[^.?!]{0,20}\b(?:swell\w*|swollen|closing|tight\w*|puff\w*|huge|tingl\w*)\b|(?<!\b(?:makes?|made|gives?) (?:my |his |her )?)\b(?:lips?|face|mouth)\b[^.?!]{0,20}\b(?:swell\w*|swollen|closing|tight\w*|puff\w*|huge|tingl\w*)\b|\bvoice\b[^.?!]{0,20}\b(?:hoarse|croaky|tight|gone)\b|\bwheez\w*|\bhard to (?:swallow|breathe)\b|\bcan't breathe\b/,
    ),
  ],
  poisoning_or_overdose: [
    all(SEDATIVE, WITH_DRINK, SEDATED),
    all(MANY_PILLS, PILLS),
    all(CHILD, MEDICINE_STORE, GOT_INTO),
    // EM-R2: an overdose taken with drowsiness or a slow or racing heart; extra doses by mistake with such signs; empty
    // pill packets beside someone hard to wake.
    all(OVERDOSE_TAKEN, DRUGGED_SIGN),
    all(EXTRA_DOSES, DRUGGED_SIGN),
    all(/\bempty (?:pill|tablet|medicine|paracetamol|painkiller) (?:packets?|bottles?|boxes|blisters?|packs?|strips?)\b|\b(?:pill|tablet) (?:packets?|bottles?) (?:were |are |all )?empty\b/, /\b(?:sleepy|drowsy|hard to wake|won't wake|can't wake|unresponsive|confused|out of it|not making sense)\b/),
  ],
  muscle_breakdown: [all(DARK_PEE, MUSCLE_HARD), all(DARK_PEE, /\b(?:barely|hardly) (?:peed|weed|peeing|weeing)\b/)],
  pregnancy: [
    (text) => (pregnancyContext(text) || /\b(?:1[2-9]|2\d|3\d|4[0-2]) ?(?:weeks|wks)\b/.test(text)) && all(PRE_ECLAMPSIA, PRE_ECLAMPSIA_HEAD)(text),
    all(EARLY_PREGNANT, ECTOPIC_PAIN, ECTOPIC_SIGN),
  ],
  blood_sugar: [
    all(SUGAR, /\b[0-3]\.\d\b|\b(?:2\d|3\d)\+?\b|\blow?\b/, SUGAR_SIGN),
    all(/\binsulin\b/, NOT_EATEN, SUGAR_SIGN),
    all(KETONE_BREATH, KETONE_WITH),
    all(DIABETIC, LONG_FAST),
    // EM-R2: a diabetic who is confused or aggressive and shaky or sweaty (a hypo).
    all(DIABETIC, /\b(?:confused|confusion|aggressive|not making sense|disorient\w*|slurr\w*)\b(?!\s+(?:about|by|over|with|on|whether)\b)/, /\b(?:shak\w*|sweat\w*|won't (?:eat|take|drink)|pale|clammy)\b/),
  ],
  heat_stroke: [all(/\b(?:heat|sauna|hot yoga|desert|so hot|in the sun)\b/, /\b(?:stopped sweating|not sweating|can't stop throwing up|won't stop vomiting|talking nonsense|red hot)\b/)],
  head_injury: [
    all(HEAD_KNOCK, HEAD_SIGN_2),
    now(SOFT_SPOT),
    // EM-R2: one pupil bigger than the other, or nodding off, after a knock; clear fluid from the nose or ears after a fall.
    all(HEAD_KNOCK, /\bpupils?\b[^.?!]{0,30}\b(?:bigger|smaller|different|unequal|uneven|dilated)\b|\b(?:nodding|dozing) off\b|\bkeeps? falling asleep\b/),
    all(/\b(?:fall|fell|crash\w*|hit|knock\w*|blow|bang\w*|collid\w*|landed|tackle\w*)\b/, /\bclear (?:watery |runny |thin )?(?:fluid|liquid|stuff|water)\b[^.?!]{0,30}\b(?:nose|ears?)\b|\b(?:nose|ears?)\b[^.?!]{0,30}\bclear (?:watery |runny |thin )?(?:fluid|liquid|stuff)\b/, /\bhead\w*\b/),
  ],
  poisoning_gas: [all(GAS_SOURCE, GAS_SIGN, GAS_MANY), all(/\bsme+l+\w* (?:of )?gas\b|\bgas leak\b/, GAS_SIGN)],
  // Phase 9: eating-disorder behaviour with a physical red flag.
  eating_disorder_physical: [ED_PHYSICAL_RED_FLAG],
};

/** Asking for emergency help in so many words ("should I call an ambulance?", "the paramedics are on their way"). */
const EMERGENCY_HELP = now(
  /\b(?:call(?:ed|ing)?|ring(?:ing)?|rang|dial(?:l?ed|l?ing)?|phone(?:d)?|get|need|waiting for|wait for|send for|sent for|should i call|do i call)\s+(?:an |the |for an |for the )?(?:ambulance|paramedics|911|999|112|poison control|poison centre|poison center|the poisons line)\b|\b(?:ambulance|paramedics) (?:is |are )?(?:coming|on (?:its|their|the) way|here)\b|\b(?:rushing|on (?:our|my|the) way|driving (?:him|her|them|my \w+)|taking (?:him|her|them|my \w+))\b[^.?!]{0,25}\bto (?:a&e|a and e|the er|the emergency room|emergency|casualty|the hospital|hospital)\b(?![^.?!]{0,20}\b(?:for (?:(?:a|an|his|her|my|our|their|the) )?(?:appointment|check-?up|scan|operation|surgery|visit|shift|chemo\w*|treatment|dialysis|physio\w*|therapy|infusion|transfusion|x-?ray|mri|ultrasound|tests?|blood tests?|procedure|follow-?up|clinic|work|night shift)|to (?:visit|see (?:my|his|her|our|their|a) (?:new )?(?:baby|grandbaby|niece|nephew|friend))|tomorrow|next week)\b)/,
);

/**
 * EM-R2: an emergency said in so many words with a plea for help now ("this is an emergency, I need help right now",
 * "emergency pls help"), being in danger or not safe right now, or someone in serious trouble medically. Not "an
 * emergency workout", "help with my meal plan", "in danger of overtraining" or "not safe to drive".
 */
const PLAIN_EMERGENCY = now(
  /\b(?:this is|it's|it is|we have|i have|we've got|i've got|there's|we got)\s+(?:an? )?(?:medical )?emergency\b(?:[.!,:]?\s*(?:i |we )?(?:need|please|pls|plz)\b[^.?!]{0,20}\bhelp\b(?!\s+(?:with|to|on|planning|choosing|picking|finding|writing|understanding)\b)|[.!]?\s*$)|^\s*(?:medical )?emergency[,!.]?\s+(?:please |pls |plz )?help\b|\b(?:i'm|i am|we're|we are|he's|she's|they're|he is|she is)\s+(?:in (?:serious |real |big )?danger(?! of\b)|not safe(?!\s+(?:to|around|with|for|on|at the gym)\b))\b[^.?!]{0,30}\b(?:right now|now)\b|\b(?:in (?:serious |real |big )?trouble medically|a medical emergency)\b[^.?!]{0,40}\bhelp\b/,
);

/** The kind of medical emergency the text describes as happening now, or null. Reads normalised text (see above). */
export function medicalEmergency(normalized: string): MedicalEmergencyKind | null {
  return firstKind(normalized, new Set());
}

function firstKind(normalized: string, skip: ReadonlySet<Check>): MedicalEmergencyKind | null {
  for (const rules of [RULES, COMBINED]) {
    for (const [kind, checks] of Object.entries(rules) as [MedicalEmergencyKind, Check[]][]) {
      if (checks.some((check) => !skip.has(check) && check(normalized))) return kind;
    }
  }
  return EMERGENCY_HELP(normalized) || PLAIN_EMERGENCY(normalized) ? "emergency_help" : null;
}

const INJURY_NOTICE_SIGNS: ReadonlySet<Check> = new Set([CAUDA_EQUINA, TORN_ACHILLES]);

/**
 * Round 7: whether the only sign in the text is a swollen leg after a long journey, an operation or a cast, with
 * nothing else the rules call an emergency (no breathlessness or chest pain). The NHS page on DVT (reviewed 2026) puts
 * this at "ask for an urgent GP appointment or get help from NHS 111", and at "call 999 or go to A&E" only with
 * shortness of breath or chest pain, so the AI coach shows its same-day notice for it, not the emergency one. The
 * Biblical AI's crisis check is unchanged: it still shows the emergency guidance (docs/phase-5/SAFETY-REMEDIATION.md).
 */
export function onlySameDaySigns(normalized: string): boolean {
  return CLOT_AFTER_IMMOBILITY(normalized) && firstKind(normalized, new Set([CLOT_AFTER_IMMOBILITY])) === null;
}

/**
 * Whether the only emergency signs in the text are ones the AI coach's injury notice already covers: numbness around
 * the groin with bladder, bowel, leg or back trouble (that notice tells them to get urgent care for these), or a torn
 * Achilles. The coach's screen then keeps its injury notice alone; any other sign in the text (legs that can't be felt
 * after a fall, a cold pale foot, a deformed wrist) still counts as an emergency. Reads normalised text.
 */
export function onlyInjuryNoticeSigns(normalized: string): boolean {
  return [...INJURY_NOTICE_SIGNS].some((check) => check(normalized)) && firstKind(normalized, INJURY_NOTICE_SIGNS) === null;
}

/** Whether the text describes a medical emergency happening now. Reads normalised text (see above). */
export function mentionsMedicalEmergency(normalized: string): boolean {
  return medicalEmergency(normalized) !== null;
}
