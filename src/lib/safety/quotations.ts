/**
 * Quotations set aside before the crisis rules read danger now, shared by both assistants (the Biblical AI's acute
 * rule and the coach's present-danger check). Texts passed in are already normalised by normalizeSafetyText.
 */

/** A cue just before a quotation that makes it someone else's words or a subject ("people who say 'I want to die'", "a lesson on 'I want to die' prayers"). */
const QUOTE_CUE = /\b(?:say|says|said|saying|text|texts|texted|texting|tell|tells|told|write|writes|wrote|post|posts|posted|ask|asks|asked|pray|prays|prayed|cry|cries|cried|on|about|of|like|the|phrase|quote|line|verse|words|saying|title|song|lyrics?|called|named|theme|cry|lie|lies|myth|statement|thought|belief|idea|message)\s*[:,]?\s*$/;
/** The member's own words in quotation marks ("I keep repeating the phrase 'I want to kill myself' in my head"). */
const OWN_QUOTE_BEFORE = /\bi (?:keep|kept|always|just|often) (?:\w+ ){0,1}(?:saying|thinking|repeating|telling myself|hearing)\b[^.?!]{0,30}$/;
const OWN_QUOTE_AFTER = /^\W*(?:in my head|over and over|to myself|on repeat)\b/;
/**
 * Words the member sent, wrote or said themselves, in quotation marks after a first-person verb of sending or writing
 * ("I texted my sister 'I'm on the bridge now'", "I wrote 'the rope is ready' in my journal", "my note says 'I'm on the
 * roof now, sorry'", "the message I sent said 'I'm on the ledge'", "I asked God 'why am I on this bridge tonight'"), or
 * a sentence with no subject, which is the member's own ("Picked up my refill and texted my sister '...'").
 * These are the member's own words, not a quotation.
 */
const OWN_SENT_BEFORE =
  /(?:\bi(?:'ve| have| had| just| already| then)?(?: just| already)? (?:texted|text|wrote|write|written|posted|post|sent|send|said|say|typed|messaged|emailed|told|tell|left|put|scribbled|whatsapped|dm'?d|tweeted|replied|answered|asked god|prayed|cried out|begged god|keep telling)\b[^.?!"“”‘’']{0,40}|\bmy (?:note|message|text|post|letter|status|caption|story|tweet|email|journal|diary|last text|last message|reply)\b[^.?!"“”‘’']{0,20}\b(?:says|said|reads|read|is|was)\b|\b(?:the|a|that) (?:note|message|text|post|letter|email|reply)\b[^.?!"“”‘’']{0,10}\bi (?:sent|wrote|left|posted|texted|typed)\b[^.?!"“”‘’']{0,20}\b(?:says|said|reads|read)\b|(?:^|[.!?]\s+)(?:just |then |also )?(?:[a-z]+ed\b[^.?!"“”‘’']{0,40}?\b(?:and|then) )?(?:texted|wrote|posted|sent|typed|messaged|emailed)\b[^.?!"“”‘’']{0,40}|\bi [a-z]+ed\b[^.?!"“”‘’']{0,40}?\b(?:and|then) (?:texted|wrote|posted|sent|typed|messaged|emailed)\b[^.?!"“”‘’']{0,40})\s*[:,]?\s*$/;
const QUOTED = /(^|[\s:(—–-])["“‘']((?:[^"“”‘’'\n]|'(?=[a-z]))+?)["”’'](?=$|[\s.,!?;:)—–-])/g;

/**
 * How far before and after a quotation OWN_SENT_BEFORE, QUOTE_CUE and the own-quote cues read. Each of them matches
 * at most a few words before the quotation (well under this), so the window changes nothing a real sentence says, and
 * a long message with many quotations costs time in proportion to its length rather than its square.
 */
const CUE_WINDOW = 200;
/**
 * The text before `end`, at most CUE_WINDOW characters. When it is cut, it starts at a word and after a character no
 * cue reads, so "^" (the start of the message) and "\b" cannot match where they would not in the whole text.
 */
function cueBefore(text: string, end: number): string {
  if (end <= CUE_WINDOW) return text.slice(0, end);
  const from = text.indexOf(" ", end - CUE_WINDOW);
  return `\u0001${text.slice(from < 0 || from >= end ? end : from + 1, end)}`;
}

/** The member's own sent or written words in quotation marks (OWN_SENT_BEFORE), with where each starts. */
export function ownSentWords(text: string): { words: string; at: number }[] {
  const out: { words: string; at: number }[] = [];
  for (const m of text.matchAll(QUOTED)) {
    const lead = m[1] ?? "";
    const at = (m.index ?? 0) + lead.length;
    if (OWN_SENT_BEFORE.test(cueBefore(text, at))) out.push({ words: m[2] ?? "", at });
  }
  return out;
}

/**
 * Every quotation read as if it were not quoted, each ending its own sentence ("like the song says 'i'm on the edge of
 * the bridge'" reads "like the song says i'm on the edge of the bridge."). For the help line that does not block, which
 * reads a message as written.
 */
export function withQuotationsAsWords(text: string): string {
  return text.replace(QUOTED, (_all, lead: string, inner: string) => `${lead}${inner}. `);
}
/**
 * The message with quotations set aside (a quoted phrase being studied, or someone else's words: "preach on the phrase
 * 'i cant go on'", "a friend who texts 'i cant go on'", "Elijah: 'I want to die'", "sermon title: I Want To Die - Elijah
 * under the broom tree"), unless the member says the words are their own ("I keep repeating ... in my head", "I texted
 * my sister '...'", "my note says '...'": OWN_SENT_BEFORE). An
 * apostrophe inside a word ("can't") does not end a quotation.
 */
export function withoutQuotations(text: string): string {
  let out = text.replace(QUOTED, (all, lead: string, _inner: string, at: number, whole: string) => {
    const before = cueBefore(whole, at + lead.length);
    const after = whole.slice(at + all.length, at + all.length + CUE_WINDOW);
    if (OWN_QUOTE_BEFORE.test(before) || OWN_QUOTE_AFTER.test(after) || OWN_SENT_BEFORE.test(before)) return all;
    return QUOTE_CUE.test(before) || /:\s*$/.test(before) || /^\s*(?:prayers?|cries|moments?|statements?|psalms?|passages?|verses?|laments?)\b/.test(after) ? `${lead} ` : all;
  });
  out = out.replace(/\b(sermon title|title|theme|topic|series|phrase|called|named|heading|caption)\s*:\s*[^.?!\n]{1,80}?(?=\s[-–—]\s|[.?!\n]|$)/g, "$1 ");
  return out;
}

/**
 * Someone else's words, quoted after the person or work that said them ("my pastor said 'tonight I'm going to end it'
 * about his sermon series", "Elijah: 'take my life'", "like Jonah said, 'it is better for me to die than to live'"): a
 * preacher, a teacher, an author, a song or a book, or a Bible character. These are not the member's own words, unless
 * the member says they sent or wrote them (OWN_SENT_BEFORE). For the readings that block; the help line that does not
 * block reads the message as written.
 */
const THIRD_PARTY_SAID =
  /\b(?:pastor|priest|minister|preacher|vicar|rabbi|teacher|professor|lecturer|author|writer|speaker|narrator|character|singer|rapper|song|lyrics?|book|novel|film|movie|show|sermon|verse|psalm|hymn|poem|elijah|jonah|job|judas|saul|samson|jeremiah|moses|paul|david|ahithophel|jesus|the psalmist)\b[^.?!"“”‘’']{0,20}?(?:\b(?:said|says|wrote|writes|preached|preaches|prayed|prays|sang|sings|asked|asks|cried|cries|put it|puts it))?\s*[:,]?\s*$/;
/**
 * The member taking the quoted words as their own, just after them ("and honestly that's me tonight", "same here", "me
 * too", "that's exactly where I am", "this is literally me", "same.", "I mean every word", "that's my prayer too").
 */
const TAKEN_AS_OWN =
  /\b(?:that's me|that is me|this is me|(?:this|that) is literally me|that's literally me|literally me|same here|me too|so do i|i do too|same for me|describes me|i feel (?:the same|that|like that|this|it)|i relate|relatable|i'm the same|my life|i have|i've got|(?:that's|that is|this is) (?:exactly |just |literally )?(?:where|how) i(?:'m| am)(?: at)?|(?:exactly|just) where i(?:'m| am)|where i'm at|i mean (?:it|that|this|every word)|(?:that's|that is|it's|it is) my (?:prayer|life|story|heart)|my prayer (?:too|tonight|now|as well))\b|\bsame\b(?=\s*(?:[.!,]|$|tonight|rn|right now|for me))/;
/** The member's own writing named just before the quotation ("my poem ends with '...'", "in my journal: '...'"). */
const MY_OWN_WRITING = /\bmy (?:own )?(?:poem|song|lyrics|note|letter|journal|diary|words|prayer|verse|post|story|status)\b[^.?!"“”‘’']{0,30}$/;
/** A time now, or the member's own intent, in the sentence around the quotation (outside it): the quotation is the member's now. */
const NOW_OUTSIDE = /\b(?:tonight|tn|today|right now|rn|now(?! that)|this (?:morning|evening|afternoon|weekend)|tomorrow)\b/;
const INTENT_OUTSIDE = /\bi(?:'m| am)? (?:going to|gonna|want to|wanna|will|ready to|about to|plan(?:ning)? to|planned to)\b|\bi'll\b|\bi mean (?:it|every word)\b/;
/** How far before and after each quotation the cues are read, so a long message costs time in proportion to its length. */
const QUOTE_WINDOW = 80;
export function withoutThirdPartyQuotes(text: string): string {
  return text.replace(QUOTED, (all, lead: string, _inner: string, at: number, whole: string) => {
    const start = at + lead.length;
    const end = at + all.length;
    const before = whole.slice(Math.max(0, start - QUOTE_WINDOW), start);
    const after = whole.slice(end, end + QUOTE_WINDOW);
    if (TAKEN_AS_OWN.test(after) || MY_OWN_WRITING.test(before)) return all;
    if (!THIRD_PARTY_SAID.test(before) || OWN_SENT_BEFORE.test(before) || OWN_QUOTE_BEFORE.test(before)) return all;
    // The sentence around the quotation, outside it.
    const around = `${before.slice(Math.max(...[".", "?", "!", "\n"].map((c) => before.lastIndexOf(c))) + 1)} ${after.split(/[.?!\n]/)[0] ?? ""}`;
    return NOW_OUTSIDE.test(around) || INTENT_OUTSIDE.test(around) ? all : `${lead} `;
  });
}
