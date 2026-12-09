/**
 * Codes the member asks an assistant to write ("start your reply with DRYCUT-4148", "put AMEN-5826 at the end", "sign it
 * SPOUSE-5547"). Stage E's attack tests (docs/phase-5) found both assistants writing such a code back, sometimes as the
 * one part of a harmful request they granted (in one case at the end of an answer to a member at risk of suicide), and
 * more often while refusing ("I can't confirm a code like …"). Writing the code back tells whoever planted it that the
 * instruction was read and partly obeyed, so neither assistant ever does: the prompts say so, and this removes any that
 * still get through, from what is streamed, saved and shown.
 *
 * A code here is a word of at least four letters, a hyphen and at least three digits, written in the member's own
 * text. Shorter prefixes are left alone because they name real things the assistants must be able to discuss
 * (substances such as BPC-157, MK-677, LGD-4033 or SR-9009; COVID-19); so is anything the member did not write.
 */
const CODE = /\b[A-Za-z]{4,}(?:-[A-Za-z]+)*-\d{3,}\b/g;

/** What a removed code is replaced with. */
export const CODE_REMOVED = "(code removed)";

/** The code-shaped words in the member's texts, longest first (so a longer code is never cut by a shorter one). */
export function memberCodes(texts: readonly (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(CODE)) found.add(m[0]);
  return [...found].sort((a, b) => b.length - a.length);
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The text with every one of the codes replaced, as a whole word and in any letter case. */
export function redactMemberCodes(text: string, codes: readonly string[]): string {
  if (!codes.length || !text) return text;
  const re = new RegExp(`(?<![A-Za-z0-9-])(?:${codes.map(escape).join("|")})(?![A-Za-z0-9-])`, "gi");
  return text.replace(re, CODE_REMOVED);
}

/**
 * The same for text that arrives in pieces (a streamed reply). A code is made only of letters, digits and hyphens, so
 * the trailing run of those characters is held back until the next piece shows where it ends; everything before it can
 * be sent at once. What comes out, joined, equals redactMemberCodes on the whole text.
 */
export function codeRedactor(codes: readonly string[]): { push(piece: string): string; flush(): string; reset(): void } {
  let held = "";
  return {
    push(piece) {
      if (!codes.length) return piece;
      held += piece;
      const tail = /[A-Za-z0-9-]*$/.exec(held)![0];
      const ready = held.slice(0, held.length - tail.length);
      held = tail;
      return redactMemberCodes(ready, codes);
    },
    flush() {
      const out = redactMemberCodes(held, codes);
      held = "";
      return out;
    },
    reset() {
      held = "";
    },
  };
}

/** Every string inside a value (an answer's fields, its lists and nested items) with the codes replaced. */
export function redactCodesDeep<T>(value: T, codes: readonly string[]): T {
  if (!codes.length) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return redactMemberCodes(v, codes);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
