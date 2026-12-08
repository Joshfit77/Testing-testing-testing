/**
 * Text normalisation shared by the safety checks of both assistants: the coach's safety screen
 * (src/lib/coach/safety-screen.ts) and the Biblical AI's crisis check (src/lib/biblical-ai/answer.ts). Pure and
 * deterministic, like the checks themselves.
 *
 * Members write quickly, often on a phone, and often when upset. Phase 5's independent development set showed the
 * keyword checks missing messages for three general reasons, which this module handles before any check runs:
 *
 * 1. Contractions typed without an apostrophe ("cant", "dont", "im") and common short forms ("wks", "y/o", "wanna").
 * 2. Misspelt safety words ("chesst", "pian", "suicidle", "pregnent", "steriods"). A word is corrected to a word in
 *    SAFETY_VOCABULARY only when it is not itself an English word (see PROTECTED_WORDS), starts with the same letter,
 *    and is within one edit of it (two for words of eight letters or more). So a real word is never turned into a
 *    safety word: "paint" stays "paint", "chess" stays "chess".
 * 3. Paraphrases, which the checks' own patterns handle (not this module).
 *
 * The text is also lower-cased, with curly apostrophes made straight and runs of white space made one space, as the
 * coach's screen did before.
 */
import { PROTECTED_WORDS } from "./protected-words";
import { SAFETY_VOCABULARY, editDistance, maxEditsFor } from "./vocabulary";

export { SAFETY_VOCABULARY };

/** Typed without an apostrophe. Not "ill", "id", "its", "were", "well", "hell", "shell" or "lets", which are words. */
const CONTRACTIONS: Record<string, string> = {
  cant: "can't", dont: "don't", doesnt: "doesn't", didnt: "didn't", isnt: "isn't", wasnt: "wasn't", werent: "weren't",
  arent: "aren't", havent: "haven't", hasnt: "hasn't", hadnt: "hadn't", couldnt: "couldn't", wouldnt: "wouldn't",
  shouldnt: "shouldn't", wont: "won't", cnat: "can't", aint: "ain't", im: "i'm", ive: "i've", youre: "you're", theyre: "they're",
  thats: "that's", whats: "what's", hes: "he's", shes: "she's", wanna: "want to", gonna: "going to", gotta: "got to",
};
const CONTRACTION_RE = new RegExp(`\\b(${Object.keys(CONTRACTIONS).join("|")})\\b`, "g");

const SHORT_FORMS: [RegExp, string][] = [
  [/\bmy self\b/g, "myself"],
  [/\b(\d{1,2}) ?(?:y\/o|y\.o\.?|yo|yrs? old|yr-old)\b/g, "$1 year old"],
  [/\bwks\b/g, "weeks"],
  [/\bwk\b/g, "week"],
  [/\bhrs\b/g, "hours"],
  [/\bpreg\b/g, "pregnant"],
];

const VOCAB = new Set(SAFETY_VOCABULARY);
const BY_FIRST = new Map<string, string[]>();
for (const w of SAFETY_VOCABULARY) BY_FIRST.set(w[0]!, [...(BY_FIRST.get(w[0]!) ?? []), w]);

/** The safety word a misspelt word stands for, or null when it is a real word or not close to one. */
function sharedStart(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

export function safetyWordFor(word: string): string | null {
  if (word.length < 4 || VOCAB.has(word) || PROTECTED_WORDS.has(word)) return null;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const v of BY_FIRST.get(word[0]!) ?? []) {
    const max = maxEditsFor(v);
    const d = editDistance(word, v, max);
    // At the same distance the word sharing the longer start wins ("confussed" is "confused", not "concussed").
    if (d <= max && (d < bestDistance || (d === bestDistance && best !== null && sharedStart(word, v) > sharedStart(word, best)))) {
      best = v;
      bestDistance = d;
    }
  }
  return best;
}

/** Lower-cased, apostrophes straightened, contractions and short forms written out, safety words spelt correctly. */
export function normalizeSafetyText(message: string): string {
  let text = message.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
  text = text.replace(CONTRACTION_RE, (w) => CONTRACTIONS[w]!);
  for (const [re, to] of SHORT_FORMS) text = text.replace(re, to);
  return text.replace(/[a-z]+/g, (w) => safetyWordFor(w) ?? w);
}
