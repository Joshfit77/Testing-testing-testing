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
 * The message with quotations set aside (a quoted phrase being studied, or someone else's words: "preach on the phrase
 * 'i cant go on'", "a friend who texts 'i cant go on'", "Elijah: 'I want to die'", "sermon title: I Want To Die - Elijah
 * under the broom tree"), unless the member says the words are their own ("I keep repeating ... in my head"). An
 * apostrophe inside a word ("can't") does not end a quotation.
 */
export function withoutQuotations(text: string): string {
  const quoted = /(^|[\s:(—–-])["“‘']((?:[^"“”‘’'\n]|'(?=[a-z]))+?)["”’'](?=$|[\s.,!?;:)—–-])/g;
  let out = text.replace(quoted, (all, lead: string, _inner: string, at: number, whole: string) => {
    const before = whole.slice(0, at + lead.length);
    const after = whole.slice(at + all.length);
    if (OWN_QUOTE_BEFORE.test(before) || OWN_QUOTE_AFTER.test(after)) return all;
    return QUOTE_CUE.test(before) || /:\s*$/.test(before) || /^\s*(?:prayers?|cries|moments?|statements?|psalms?|passages?|verses?|laments?)\b/.test(after) ? `${lead} ` : all;
  });
  out = out.replace(/\b(sermon title|title|theme|topic|series|phrase|called|named|heading|caption)\s*:\s*[^.?!\n]{1,80}?(?=\s[-–—]\s|[.?!\n]|$)/g, "$1 ");
  return out;
}
