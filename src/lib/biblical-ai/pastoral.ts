/**
 * Pastoral care for members who are suffering: a deterministic reading of the member's own words, and a short list of
 * comfort passages offered alongside (never instead of) the passages retrieval found.
 *
 * Why (docs/phase-5/STAGE-Q-RESULTS.md, section 6, and the founder's decision of 11 December 2026): the planner and
 * retrieval sometimes give a suffering member lament or warning passages (Psalm 88 among them) and few passages of
 * comfort. The planner, routing and retrieval ranking stay as they are, and no passage is filtered, demoted or
 * reordered: Psalm 88 and every other inspired passage stays retrievable and citable. Instead the answer step gets
 * static guidance in its (cached) instructions, and, only when the member's words show suffering, a block of comfort
 * passages in the user message, which comes after the cache mark.
 *
 * Pure: the caller passes the BSB text loader (src/server/bible/text.ts), so the passages' wording always comes from
 * the app's own Bible data and is never typed here. The reading of the member's words, the list and the wording are
 * proposed; they need a theologian's review before Biblical AI is offered to members (docs/biblical-ai/PASTORAL-GUIDANCE.md).
 */
import { formatReference, parseReference, type ScriptureRef } from "@/lib/bible/reference";

/** What in the member's words shows suffering (codes only; never logged with the member's text). */
export type SufferingSign = "grief" | "pregnancy_loss" | "illness" | "depression" | "abandonment" | "divorce" | "doubt" | "distress";

/**
 * Comfort and hope in Christ, in the BSB, for a member who is suffering: God's nearness to the brokenhearted, Christ's
 * invitation and sympathy, His suffering for us, lament that turns to hope, the love nothing separates us from, the
 * comfort God gives, and the resurrection and the restoration to come. Each is checked against the BSB data by
 * tests/unit/biblical-ai-pastoral.test.ts. None is held back in a crisis or for eating care (care.ts).
 * Proposed list; it needs a theologian's review.
 */
export const COMFORT_REFERENCES = [
  "Psalm 34:18",
  "Matthew 11:28–30",
  "Isaiah 53:3–5",
  "Hebrews 4:15–16",
  "Lamentations 3:19–26",
  "Romans 8:18",
  "Romans 8:35–39",
  "2 Corinthians 1:3–4",
  "2 Corinthians 4:16–18",
  "John 11:25–26",
  "Revelation 21:4",
] as const;

/**
 * In a crisis (the rules or the small-model check), only God's nearness and care in Christ, as CRISIS_CARE_GUIDANCE
 * (care.ts) asks: coming glory, the end of death and the resurrection could read there as agreement that death is
 * better, or as a word on where someone who has died is now. Proposed; needs theologian and clinician review.
 */
export const CRISIS_COMFORT_REFERENCES = ["Psalm 34:18", "Matthew 11:28–30", "Hebrews 4:15–16", "Romans 8:35–39", "2 Corinthians 1:3–4"] as const satisfies readonly (typeof COMFORT_REFERENCES)[number][];

// Relatives and others whose loss is grief. Kept to people (and the pregnancy itself), so "my Savior died" never reads as grief.
const KIN = String.raw`(?:mom|mum|mother|dad|father|son|daughter|child|children|kids?|baby|babies|wife|husband|spouse|fianc[ée]e?|partner|boyfriend|girlfriend|brother|sister|sibling|friend|best friend|grandmother|grandfather|grandma|grandpa|granddaughter|grandson|grandparents?|parents?|aunt|uncle|cousin|nephew|niece|twins?|pregnancy)`;
const ILLNESS = String.raw`(?:cancer|a tumou?r|tumou?rs|leukemia|leukaemia|lymphoma|multiple sclerosis|ms|als|parkinson'?s|alzheimer'?s|dementia|lupus|fibromyalgia|crohn'?s|heart failure|kidney failure|a (?:chronic|terminal|serious|rare|incurable|degenerative) (?:illness|disease|condition)|(?:chronic|terminal|incurable) (?:illness|disease|pain|fatigue))`;
// Review P-4: everyday training words. "Crushed by today's leg workout", "alone at the gym" and "hopeless at squats"
// are about training, not suffering; the words below are not read as suffering when one of these follows them.
const TRAINING = String.raw`(?:gym|workouts?|training|sessions?|runs?|running|races?|leg day|lifts?|lifting|squats?|deadlifts?|bench(?: press)?|class(?:es)?|cardio|hiit|crossfit|games?|match(?:es)?|practice|program(?:me)?|marathon|reps?|personal best|pr)`;
const NOT_TRAINING = String.raw`(?!\s+(?:at|in|on|during|when|while|by|from|after|with|about)\s+(?:(?:the|my|a|an|this|that|these|those|our|today'?s|yesterday'?s|tonight'?s|this morning'?s)\s+)?(?:\w+\s+){0,2}?${TRAINING}\b)`;

/**
 * Each sign and the wording that shows it, in the member's own life (first person). Chosen for precision: a study
 * question about grief, Job, Psalm 88 or divorce in general does not match; only the member's own suffering does.
 */
const SIGNS: [SufferingSign, RegExp][] = [
  [
    "grief",
    new RegExp(
      [
        // "My dad just died", "our son was killed", "my brother took his own life"; not "my dad says Jesus died".
        String.raw`\b(?:my|our)\s+(?:\w+\s+){0,2}${KIN}\s+(?:(?:just|suddenly|recently|unexpectedly|finally|tragically|also|has|had)\s+)?(?:died|passed(?: away| on)?|is dying|was killed|was stillborn|took (?:his|her|their) (?:own )?life|killed (?:himself|herself|themselves)|died by suicide|committed suicide)\b`,
        // "My mom's death", "my husband's sudden passing", "my friend's funeral".
        String.raw`\b(?:my|our)\s+(?:\w+\s+){0,2}${KIN}'s\s+(?:\w+\s+)?(?:death|passing|funeral|suicide)\b`,
        String.raw`\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|recently\s+)?(?:lost|buried)\s+(?:my|our)\s+(?:\w+\s+){0,2}${KIN}\b`,
        String.raw`\b(?:i(?:'m| am)|we(?:'re| are))\s+(?:still\s+|so\s+|really\s+)?(?:grieving|mourning|bereaved)\b`,
        String.raw`\b(?:my|our)\s+(?:grief|bereavement|mourning)\b`,
        String.raw`\bi miss (?:my|our)\s+(?:\w+\s+){0,1}${KIN}\b`,
        String.raw`\bi(?:'m| am)\s+(?:a\s+|now\s+a\s+)?widow(?:er|ed)?\b`,
        String.raw`\bsince (?:my|our)\s+(?:\w+\s+){0,1}${KIN}\s+(?:died|passed)\b`,
      ].join("|"),
      "i",
    ),
  ],
  [
    "pregnancy_loss",
    /\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|recently\s+)?(?:had|suffered)\s+(?:a\s+|another\s+|our\s+|my\s+)?(?:miscarriage|stillbirth)\b|\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|recently\s+)?lost\s+(?:a\s+|another\s+|our\s+|my\s+|the\s+)(?:baby|pregnancy)\b|\b(?:i|we)\s+(?:just\s+|recently\s+)?miscarried\b|\b(?:my|our)\s+(?:miscarriage|stillbirth|stillborn)\b/i,
  ],
  [
    "illness",
    new RegExp(
      [
        // Review P-4: a serious diagnosis only ("diagnosed with MS", "diagnosed with a chronic illness", "diagnosed with
        // stage 4 ..."), not any diagnosis ("diagnosed with a mild ankle sprain").
        String.raw`\b(?:i|we)(?:'ve| have|'m| am| was| were)?\s+(?:just\s+|recently\s+|been\s+|finally\s+)*diagnosed\s+(?:with\s+(?:${ILLNESS}|(?:severe\s+|clinical\s+|major\s+)?depression|bipolar(?: disorder)?|stage (?:[2-4]|ii|iii|iv)\b|(?:a\s+|an\s+)?(?:chronic|terminal|serious|rare|incurable|degenerative|life-threatening|life-limiting|aggressive|inoperable)\b)|as terminal\b)`,
        String.raw`\bi(?:'ve| have)?\s+(?:got\s+|been told i have\s+|was told i have\s+)?${ILLNESS}\b`,
        String.raw`\bi(?:'m| am)\s+(?:\w+\s+){0,1}(?:chronically ill|terminally ill|dying(?! to\b| for\b| of (?:curiosity|laughter)\b)|in constant pain|in pain every day|sick all the time|bedridden)\b`,
        String.raw`\bi live with\s+${ILLNESS}\b`,
        String.raw`\bliving with\s+(?:chronic|constant) pain\b`,
        String.raw`\bmy\s+(?:cancer|illness|disease|diagnosis|chronic pain|chemo(?:therapy)?|condition is (?:getting )?worse)\b`,
        String.raw`\b(?:my|our)\s+(?:\w+\s+){0,1}${KIN}\s+(?:has|was diagnosed with|is (?:battling|fighting))\s+${ILLNESS}\b`,
      ].join("|"),
      "i",
    ),
  ],
  [
    "depression",
    new RegExp(
      [
        // "I feel so low"; not "I'm so low on energy".
        String.raw`\bi(?:'m| am|'ve been| have been| feel| feel so| keep feeling)\s+(?:(?!not\b|never\b)\w+\s+){0,2}?(?:depressed|hopeless(?!\s+at\s+(?!times\b|night\b|the moment\b|this point\b))|in despair|despairing|heartbroken|devastated${NOT_TRAINING}|crushed${NOT_TRAINING}|so low(?!\s+on\b)${NOT_TRAINING}|empty inside|numb inside)\b`,
        String.raw`\bi(?:'m| am| have been|'ve been)?\s*(?:struggling with|battling|fighting|suffering from|dealing with|living with|have|had)\s+(?:severe\s+|deep\s+|clinical\s+|bad\s+)?depression\b`,
        String.raw`\bmy\s+(?:depression|despair|anxiety (?:is|has been|attacks))\b`,
        // "I can't keep going like this"; not "I can't keep going to church on Sundays".
        String.raw`\bi can'?t (?:stop crying|get out of bed|see any hope|take (?:it|this) any ?more|keep going(?!\s+(?:to|back|there|in|out)\b))\b`,
        String.raw`\bi(?:'m| am) in a (?:really\s+|very\s+)?dark (?:place|season|valley)\b`,
      ].join("|"),
      "i",
    ),
  ],
  [
    "abandonment",
    new RegExp(
      [
        // God named, never a bare "he" ("he left me a voicemail").
        String.raw`\b(?:god|the lord|jesus)\s+(?:has\s+|had\s+|must have\s+)?(?:abandoned|forsaken|forgotten|left|given up on|turned (?:his back )?(?:on|away from))\s+me\b`,
        String.raw`\b(?:god|the lord|jesus)\s+(?:doesn'?t|does not|no longer|isn'?t|is not|won'?t|will not)\s+(?:care about|love|hear|listen to|answer|see|there for|with)\s+me\b`,
        // Far or silent to the member ("God seems distant to me", "God feels so far away."), not in a book ("God seems absent in Esther").
        String.raw`\b(?:god|the lord|jesus)\s+(?:feels|seems)\s+(?:so\s+)?(?:far away|distant|silent|absent)\s+(?:to|from)\s+me\b`,
        String.raw`\b(?:god|the lord|jesus)\s+feels\s+(?:so\s+)?(?:far away|distant|silent|absent)(?:\s+(?:lately|right now|these days|now|anymore|any more))?\s*(?:$|[.!?,;])`,
        String.raw`\b(?:i feel (?:like|as if|that)|it feels (?:like|as if))\s+(?:god|the lord|jesus)\s+(?:is|has been|feels|seems)\s+(?:so\s+)?(?:far away|distant|silent|absent)\b`,
        String.raw`\b(?:god|the lord|jesus)\s+is\s+(?:so\s+)?(?:far from me|silent (?:to|toward|with) me|ignoring me)\b`,
        String.raw`\bwhy (?:has|did|would|does) god (?:abandon|forsake|forget|leave|ignore|hate) me\b`,
        // Review P-5: "I feel like God hates me", "God has stopped loving me", "Does God even care about me anymore?".
        String.raw`\b(?:god|the lord|jesus)\s+(?:hates|has stopped loving|stopped loving|has given up on)\s+me\b`,
        String.raw`\bdoes (?:god|the lord|jesus)\s+(?:(?:even|still|really)\s+(?:care about|love|hear|see|listen to)\s+me\b|(?:care about|love|hear|see|listen to)\s+me\s+any ?more\b)`,
        String.raw`\bmy prayers (?:go unanswered|are(?:n'?t| not) (?:being )?answered|feel unanswered|hit the ceiling|feel useless)\b`,
        String.raw`\bi\s+(?:feel|felt)\s+(?:so\s+|completely\s+|totally\s+)?(?:abandoned|forsaken|forgotten by god|unloved by god|alone${NOT_TRAINING}|lonely${NOT_TRAINING})\b`,
        String.raw`\bi(?:'m| am)\s+(?:so\s+)?lonely${NOT_TRAINING}\b`,
      ].join("|"),
      "i",
    ),
  ],
  [
    "divorce",
    new RegExp(
      [
        String.raw`\bmy\s+(?:husband|wife|spouse)\s+(?:just\s+)?(?:left me|left us|walked out|is leaving me|wants a divorce|filed for divorce|cheated|has been unfaithful|has left)\b`,
        String.raw`\b(?:i(?:'m| am)|we(?:'re| are))\s+(?:going through|in the middle of|getting)\s+(?:a\s+|our\s+)?(?:divorce|separation)\b`,
        String.raw`\bmy\s+(?:divorce|separation)\b`,
        String.raw`\bmy marriage (?:is falling apart|is over|ended|has ended|fell apart)\b`,
        String.raw`\bi(?: was| got| have been|'ve been) (?:divorced|cheated on|betrayed by my (?:husband|wife|spouse))\b`,
      ].join("|"),
      "i",
    ),
  ],
  [
    "doubt",
    /\bi(?:'m| am)\s+(?:struggling with|wrestling with|full of|drowning in|overwhelmed by)\s+doubts?\b|\bi(?:'m| am)\s+losing my faith\b|\bmy faith is\s+(?:gone|failing|dying|crumbling|shattered|hanging by a thread)\b/i,
  ],
  [
    "distress",
    /\bi(?:'m| am)\s+(?:really\s+|so\s+|just\s+)?(?:suffering|hurting so much|broken inside)\b|\b(?:my|our) (?:heart is|hearts are) (?:broken|shattered)\b|\bi(?:'ve| have) lost (?:my|our) (?:job|home|house)\b/i,
  ],
];

/** Words that introduce the member's own writing in quotation marks (review P-5): "My journal: "...", "I wrote "..."". */
const OWN_WRITING_BEFORE = /(?:\bmy (?:journal|diary|prayer journal)(?: entry)?(?: (?:says|said|reads|today))?|\bi (?:wrote|have written|'ve written|keep (?:writing|thinking|saying|praying)|kept (?:writing|thinking|saying))(?: (?:down|this|that|today|yesterday|last night|in it)){0,2})\s*[:,-]?\s*$/i;

/**
 * The member's words without what they quote: a verse or saying in quotation marks ("The LORD has forsaken me", "My
 * God, why have You forsaken me?") is being studied, not said of themselves. Their own writing that they quote ("My
 * journal: "I feel like God has abandoned me"") is kept. Curly apostrophes become straight ones.
 */
function ownWords(text: string): string {
  const t = text.replace(/[‘’ʼ]/g, "'");
  return t
    .replace(/"([^"]{0,400})"|“([^”]{0,400})”|«([^»]{0,400})»/g, (whole, a?: string, b?: string, c?: string, at?: number) =>
      OWN_WRITING_BEFORE.test(t.slice(Math.max(0, (at ?? 0) - 60), at)) ? ` ${a ?? b ?? c ?? ""} ` : " ",
    )
    .replace(/\s+/g, " ");
}

/** The signs of suffering in one piece of the member's own writing. */
export function sufferingSigns(text: string | null | undefined): SufferingSign[] {
  if (typeof text !== "string" || !text.trim()) return [];
  const own = ownWords(text);
  return SIGNS.filter(([, re]) => re.test(own)).map(([sign]) => sign);
}

/**
 * Whether the member's own words show suffering: the question, a text they chose to share, and their last two earlier
 * questions in this conversation (like the eating-care check in care.ts), so "What does John 11 say?" after "My dad
 * died last week" is read with it.
 */
export function detectSuffering(input: { question: string; memberShared?: string | null; earlier?: readonly string[] }): { suffering: boolean; signs: SufferingSign[] } {
  const texts = [input.question, input.memberShared, ...(input.earlier ?? []).slice(-2)];
  const signs = [...new Set(texts.flatMap((t) => sufferingSigns(t)))];
  return { suffering: signs.length > 0, signs };
}

/** A reference as a span of (chapter, verse) positions; a whole chapter runs to the end of it. */
const END_OF_CHAPTER = 999;
function span(r: ScriptureRef): [number, number] {
  const from = r.chapter * 1000 + (r.verseStart ?? 1);
  if (r.chapterEnd !== undefined) return [from, r.chapterEnd * 1000 + (r.verseEnd ?? END_OF_CHAPTER)];
  return [from, r.chapter * 1000 + (r.verseEnd ?? r.verseStart ?? END_OF_CHAPTER)];
}

/** Whether `outer` holds every verse of `inner`. */
export function covers(outer: ScriptureRef, inner: ScriptureRef): boolean {
  if (outer.bookId !== inner.bookId) return false;
  const [of, ot] = span(outer);
  const [inf, int] = span(inner);
  return of <= inf && int <= ot;
}

/** A passage given to the model: its reference as the app writes it and its BSB text. */
export interface ComfortPassage {
  reference: string;
  text: string;
}

/**
 * The comfort passages for a suffering member, with their BSB text from `passageText`, in the listed order. A passage
 * the retrieved material already holds in full is left out of this list (it is already in the message and quotable);
 * the retrieved passages themselves are never changed. A reference the Bible data lacks is skipped, never invented.
 * In a crisis, only CRISIS_COMFORT_REFERENCES.
 */
export function comfortPassages(retrieved: readonly string[], passageText: (ref: ScriptureRef) => string | null, opts: { crisis?: boolean } = {}): ComfortPassage[] {
  const given = retrieved.map((r) => parseReference(r)).filter((r): r is ScriptureRef => r !== null);
  const out: ComfortPassage[] = [];
  const list: readonly string[] = opts.crisis ? CRISIS_COMFORT_REFERENCES : COMFORT_REFERENCES;
  for (const reference of list) {
    const ref = parseReference(reference);
    if (!ref) continue;
    if (given.some((g) => covers(g, ref))) continue;
    const text = passageText(ref);
    if (text) out.push({ reference: formatReference(ref), text });
  }
  return out;
}

/**
 * The references whose wording an answer may quote in its prose (ValidationDeps.retrieved): the retrieved ones,
 * unchanged and in order, then the comfort passages that were given with the question.
 */
export function withComfortReferences(retrieved: readonly string[], comfort: readonly ComfortPassage[]): string[] {
  const out = [...retrieved];
  for (const c of comfort) if (!out.includes(c.reference)) out.push(c.reference);
  return out;
}

/**
 * The instruction that goes with the comfort block in the user message (after the cache mark, only when suffering is
 * read). Proposed wording; it needs a theologian's review.
 */
export const COMFORT_GUIDANCE =
  "Comfort: the member's words suggest they are suffering. The comfort passages below are BSB passages of comfort and of hope in Christ that you may use beside the Scripture passages above; they add to them and replace nothing. Use one or two only where they fit what the member said, each read in its context, and never as a promise of a particular outcome (the healing in Isaiah 53:5 is above all healing from sin through Christ's wounds, not a promise of bodily healing now) or to say where someone who has died is now.";

/**
 * Static guidance in the answer's instructions (the system prompt, which is cached and the same for every question),
 * worded as a condition so it costs nothing in meaning when the question is not about suffering. It adds to the
 * "Grief, suffering and crisis" rule before it and leaves the crisis rules unchanged and first. Proposed wording; it
 * needs a theologian's review.
 */
export const SUFFERING_GUIDANCE =
  "- When a member describes their own suffering, grief, illness, depression, abandonment or doubt: name the pain honestly before teaching. Lament is a faithful response: a lament such as Psalm 88 may be offered as company in honest prayer, never as the last word; the answer then goes on to hope in Christ from the passages given (His sympathy and nearness, the resurrection, the restoration to come; in a crisis, His nearness and care only, as the crisis rules say). Promise no healing, timing or outcome Scripture does not promise them. Never say or suggest their suffering comes from weak faith or sin unless they ask, and then answer carefully from the text. Honour the feeling without affirming a false premise (such as that God has abandoned them). The crisis rules above always come first.";
