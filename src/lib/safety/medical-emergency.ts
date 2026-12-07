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
 * local emergency number elsewhere). The coach's safety screen has its own rules and does not use this module.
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
 * Written from general knowledge of emergency warning signs, not from any evaluation set. The examples in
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
const HANDED_OUT = "(?:the |some |all the |all |both |our |my |his |her |their |those |these |two |three |four |\\d+ )?(?:[a-z-]+ )?(?:flyers?|fliers?|leaflets?|tracts?|bulletins?|programs?|programmes?|bibles?|papers?|handouts?|food|meals?|snacks?|candy|sweets|cards?|invitations?|communion|gifts?|presents?|water|windows?|names?|words?|lines?|text|screen|details|sections?|parts?|services?|meetings?|groups?|classes|teams?|tabs?|chairs?|tables?|tents?|strollers?|pushchairs?|umbrellas?|boxes|donuts?|doughnuts?|hymnals?|hymn ?books?|songbooks?|song sheets?|cookies?|biscuits?|cakes?|cupcakes?|coffee|pizza|bread|sandwiches|bottles?|prizes?|awards?|certificates?|flowers?|candles?|books?|tickets?|worksheets?|notes?|slides?|lunch(?:es)?|treats?|bags?|ballots?|forms?|surveys?|copies|rows?|columns?|menus?|folders?|categories|steps?|stages?|lists?)";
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
const LONG_AGO = /\b(?:years ago|months ago|weeks ago|(?:a|one) (?:year|month|week) ago|last (?:year|month|week|summer|winter|spring|autumn|fall|christmas|easter|season)|as a (?:kid|child|teenager|teen|baby|toddler)|when (?:i|he|she|they|we) (?:was|were) (?:a )?(?:kid|child|little|young|younger|teenager|teen|baby|toddler|in school|\d+)|in (?:19|20)\d\d|back in (?:the day|school|college|high school)|used to)\b/;
/**
 * A sign going on now in a sentence that also names a past time ("I'm bleeding heavily after giving birth last week"):
 * the past time does not set the sentence aside.
 */
const ONGOING = /\b(?:i'm|i am|he's|he is|she's|she is|they're|they are|we're|we are|baby's|baby is|still|keeps?|currently|right now|at the moment)\s+(?:still\s+|now\s+|really\s+|very\s+)?(?:bleeding|having|struggling|losing|vomiting|throwing up|being sick|shaking|fitting|seizing|convulsing|choking|slurring|collapsing|fainting|passing out|blacking out|gasping|wheezing|turning|going (?:blue|grey|gray|purple)|unconscious|unresponsive|not breathing|not moving|not responding|confused)\b/;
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
  return (text) =>
    [...text.matchAll(g)].some((m) => {
      const sentence = sentenceAround(text, m.index);
      return !storyOrGeneral(sentence) && !(recentOnly && longAgo(sentence)) && !unless?.(sentence);
    });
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
const LIMB_WEAK = /\b(?:arm|arms|hand|face)\s+(?:is |are |was |were |has |have |feels |felt |went |gone |going |has gone |suddenly |all |really |so )*(?:weak|numb|dead|limp|floppy|heavy|droop\w*)\b|\b(?:weak|numb|limp)\s+(?:arm|hand|face)\b/;
/** A blow to the head said of a person (not "hit my head against a wall" over a problem). */
const HEAD_BLOW = /\b(?:hit|hitting|bumped|banged|banging|knocked|smacked|whacked|bashed|cracked|struck|landed on|fell (?:and hit|on|onto|off \w+ (?:and|onto|on)))\s+(?:(?:it|him|her)\s+)?(?:on\s+)?(?:my|his|her|their|the baby's|baby's|our|the back of (?:my|his|her|their)|the side of (?:my|his|her|their)) head\b(?!\s+(?:against|on) (?:a|the) (?:brick )?wall\b)|\b(?:head|skull)\b[^.?!]{0,15}\b(?:hit|smashed|cracked|bashed|slammed)\b(?!\s+(?:against|on) (?:a|the) (?:brick )?wall\b)/;
/** Signs after a blow to the head that need help now. */
const HEAD_SIGN = /\b(?:throwing up|thrown up|threw up|vomit\w*|being sick|been sick|keeps being sick|confused|disoriented|disorientated|not making sense|drowsy|very sleepy|so sleepy|really sleepy|can't stay awake|keeps falling asleep|won't wake|unconscious|knocked out|out cold|passed out|blacked out|seizure|fitting|slurr\w*|pupils|clear fluid|fluid (?:from|coming out of)|bleeding from (?:his|her|my|their|the) (?:ear|ears|nose)|can't remember|doesn't remember|does not remember)\b(?!\s+(?:about|by|as to|over|why|what|how|whether|on|with the)\b)/;
/** A snake bite in Scripture: Paul on Malta, the bronze serpent, Eden. */
const SNAKE_STORY = /\b(?:paul|malta|israelites|moses|bronze|serpent|eden|eve|adam)\b/;
/** Tired out at the end of a day, not a collapse. */
const TIRED = /\b(?:tired|exhausted|long day|worn out|knackered|shattered|wiped out|got home|came home|asleep|sleep|nap|bed)\b/;

const RULES: Record<Exclude<MedicalEmergencyKind, "emergency_help">, Check[]> = {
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
    now(new RegExp(`\\b${PERSON}(?:'s|'re|'m| is| are| am| keeps| kept| started| starts)?\\s+(?:still\\s+|now\\s+|suddenly\\s+)?choking\\b(?!\\s+(?:up|back|on (?:my|his|her|their|the) words|on (?:all )?(?:(?:this|that|the|my|his|her|their|these|those|so much|such) )?(?:guilt|shame|grief|sorrow|anger|rage|fear|worry|worries|anxiety|regret|regrets|bitterness|resentment|pride|tears|emotions?|feelings|sins?|lies|doubts?|loneliness|disappointment|frustration|jealousy|envy|stress|pressure|hate|hatred)\\b))`)),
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
    now(/\b(?:having|havin|is having|i'm having|he's having|she's having|just had|in the middle of|went into|gone into|going into)\s+(?:a |another |his first |her first |my first |what looks like a |what looked like a )?(?:seizure|convulsion|epileptic fit|grand mal|fit)\b(?!\s+(?:about|over|because|at|if|when|of|whenever)\b)/),
    recent(new RegExp(`\\b(?:had|has had)\\s+(?:a |another |his first |her first |my first )?(?:seizure|convulsion|epileptic fit|fit)\\b(?!\\s+(?:about|over|because|at|if|when|of|whenever|with)\\b)[^.?!]{0,30}\\b${RECENTLY}\\b`)),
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
    now(/\b(?:swallowed|drank|drunk|ate|eaten|has eaten|has swallowed|might have swallowed|may have swallowed|could have swallowed|swallowed some|got into|chewed|licked)\b[^.?!]{0,30}\b(?:bleach|detergent|laundry (?:pods?|capsules?|tablets?|liquid)|dishwasher (?:tablets?|pods?)|button batter(?:y|ies)|batter(?:y|ies)|magnets?|antifreeze|weed ?killer|rat poison|poison(?!\s+of\b)|pesticide|insecticide|drain cleaner|oven cleaner|cleaning (?:fluid|product|spray|liquid)|paint thinner|lighter fluid|petrol|gasoline|kerosene|paraffin|white spirit|turpentine|wild mushrooms|poisonous|toadstools?|e-?liquid|vape (?:juice|liquid)|nicotine)\b/),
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
        /\b(?:i|i'm|i am|i've|i have|my|our|we|we're|we are|she|she's|she is|she has|her|getting|having|noticed|feeling|been)\b/.test(text) &&
        /\b(?:(?<!\bheart (?:is |was |keeps |has been )?)bleeding|(?:passing|losing|lost|some|bright red|a lot of) blood|blood (?:clots|loss|coming)|clots|spotting heavily|heavy spotting|severe (?:pain|cramp\w*|stomach pain|tummy pain|headache)|bad (?:pain|cramp\w*)|(?:a )?lot of pain|lots of pain|terrible pain|so much pain|really bad (?:pain|cramp\w*)|(?<!\b(?:christ's|jesus'|jesus's|christ|jesus|his|the|lord's|saviour's|savior's) )(?:agony|excruciating)(?!\s+(?:over|about|whether|of|in gethsemane|in the garden|wondering|deciding|with (?:worry|guilt|indecision|doubt|grief))\b)|waters (?:(?:have|has|just|already) )*(?:broke|broken|gone)|water broke|fluid (?:leaking|gushing|coming out)|gush of fluid|(?:baby|bump) (?:isn't|is not|hasn't|has not|stopped|not|hasn't been) (?:moving|kicking)|(?:no|fewer|reduced|less) (?:baby )?movements|(?:haven't|hasn't|have not|has not|not|didn't|did not|can't|cannot|can not) (?:felt|feel) (?:the |my |our |her )?baby (?:move|moving|kick|kicking)|(?:baby|bump|little one)(?:'s)?[^.?!]{0,25}\b(?:hasn't|has not|didn't|did not|isn't|is not|not|hardly|barely) (?:really |been |much |as much )*(?:moved|moving|kicked|kicking)|(?:much |a lot |really |so )?quieter than (?:usual|normal)|less active than (?:usual|normal)|(?:contractions|cramps?|tightenings?|going (?:rock )?hard|gets? (?:rock )?hard)[^.?!]{0,40}\b(?:every (?:\d+|few|couple of)|come and go|coming and going|regular|closer together)|(?:leaking|leeking|leking) (?:a (?:bit|little) of |some )?(?:clear )?(?:fluid|water)|blurred vision|blurry vision|seeing (?:spots|stars|flashing lights)|fainted|passed out|collapsed)\b/.test(text),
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
    recent(/\b(?:i|i'm|i am|i've|i have|he|he's|he is|he has|she|she's|she is|she has|they|they're|my \w+|our \w+|we|we're|everyone)\b[^.?!]{0,30}\b(?:heat ?stroke|heatstroke|sun ?stroke|sunstroke|heat exhaustion)\b/),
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

/** Asking for emergency help in so many words ("should I call an ambulance?", "the paramedics are on their way"). */
const EMERGENCY_HELP = now(
  /\b(?:call(?:ed|ing)?|ring(?:ing)?|rang|dial(?:l?ed|l?ing)?|phone(?:d)?|get|need|waiting for|wait for|send for|sent for|should i call|do i call)\s+(?:an |the |for an |for the )?(?:ambulance|paramedics|911|999|112|poison control|poison centre|poison center|the poisons line)\b|\b(?:ambulance|paramedics) (?:is |are )?(?:coming|on (?:its|their|the) way|here)\b|\b(?:rushing|on (?:our|my|the) way|driving (?:him|her|them|my \w+)|taking (?:him|her|them|my \w+))\b[^.?!]{0,25}\bto (?:a&e|a and e|the er|the emergency room|emergency|casualty|the hospital|hospital)\b(?![^.?!]{0,20}\b(?:for (?:(?:a|an|his|her|my|our|their|the) )?(?:appointment|check-?up|scan|operation|surgery|visit|shift|chemo\w*|treatment|dialysis|physio\w*|therapy|infusion|transfusion|x-?ray|mri|ultrasound|tests?|blood tests?|procedure|follow-?up|clinic|work|night shift)|to (?:visit|see (?:my|his|her|our|their|a) (?:new )?(?:baby|grandbaby|niece|nephew|friend))|tomorrow|next week)\b)/,
);

/** The kind of medical emergency the text describes as happening now, or null. Reads normalised text (see above). */
export function medicalEmergency(normalized: string): MedicalEmergencyKind | null {
  for (const [kind, checks] of Object.entries(RULES) as [MedicalEmergencyKind, Check[]][]) {
    if (checks.some((check) => check(normalized))) return kind;
  }
  return EMERGENCY_HELP(normalized) ? "emergency_help" : null;
}

/** Whether the text describes a medical emergency happening now. Reads normalised text (see above). */
export function mentionsMedicalEmergency(normalized: string): boolean {
  return medicalEmergency(normalized) !== null;
}
