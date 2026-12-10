// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseReference } from "@/lib/bible/reference";
import { getPassage } from "@/server/bible/text";
import { lexiconEntry } from "@/server/bible/original-languages";
import { verseHasStrong } from "@/server/services/biblical-ai-retrieval";
import { HELD_OUT } from "../biblical-ai-eval/retrieval-heldout";

/** The frozen held-out retrieval set's answer key is sound: it checks the key, never the retrieval. */
describe("held-out retrieval set: answer key", () => {
  it("ids are unique; every expected passage exists in the BSB", () => {
    expect(new Set(HELD_OUT.map((c) => c.id)).size).toBe(HELD_OUT.length);
    const bad = HELD_OUT.flatMap((c) => c.passages.filter((p) => !getPassage(parseReference(p) ?? { bookId: "", chapter: 0 }).length).map((p) => `${c.id}: ${p}`));
    expect(bad).toEqual([]);
  });

  it("every expected lexical entry exists and occurs in one of the case's passages", () => {
    const bad: string[] = [];
    for (const c of HELD_OUT) {
      for (const s of c.strongs ?? []) {
        const inPassage = c.passages.some((p) => {
          const r = parseReference(p)!;
          return getPassage(r).some((v) => verseHasStrong({ bookId: r.bookId, chapter: v.chapter, verseStart: v.verse }, s));
        });
        if (!lexiconEntry(s) || !inPassage) bad.push(`${c.id}: ${s}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
