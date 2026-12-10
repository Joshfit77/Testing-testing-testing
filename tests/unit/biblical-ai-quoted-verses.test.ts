// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatReference } from "@/lib/bible/reference";
import { versesQuoted } from "@/server/bible/verse-index";
import { retrieveScripture } from "@/server/services/biblical-ai-retrieval";

/**
 * Phase 5, Stage V re-check (9 December 2026, development item C-29): a member quoted Proverbs 11:13 from another
 * translation without naming it ("proverbs says a gossip betrays a confidence"), and the answer was given without it.
 * Invented phrasings only, apart from that item's wording, which is from the development set.
 */
const quoted = (text: string) => versesQuoted(text).map(formatReference);

describe("verses a member quotes by their words", () => {
  it("finds the verse quoted, in the BSB or another translation", () => {
    expect(quoted("is it betrayal if i tell? proverbs says a gossip betrays a confidence")).toEqual(["Proverbs 11:13"]);
    expect(quoted("the bible says money is the root of all evil")).toEqual(["1 Timothy 6:10"]);
    expect(quoted("Paul says women should be silent in the churches")).toEqual(["1 Corinthians 14:34"]);
    expect(quoted("The Bible says the wages of sin is death, so am I going to hell?")).toEqual(["Romans 6:23"]);
    expect(quoted("jesus says love your enemies and pray for those who persecute you")).toEqual(["Matthew 5:44"]);
  });

  it("finds nothing when someone other than Scripture is quoted, or the words don't pick out one verse", () => {
    for (const text of [
      "my pastor says pray and be a better wife",
      "my mom says I should rest more",
      "My husband says Ephesians 5 means I have to submit to him in everything",
      // Two verses hold the same words: Deuteronomy 24:3 and Malachi 2:16; and Deuteronomy 8:3 with Matthew 4:4.
      "god says he hates divorce",
      "it is written, man shall not live on bread alone",
      "Scripture says God is love",
      "What does the Bible say about anxiety?",
    ]) {
      expect(quoted(text), text).toEqual([]);
    }
  });

  it("gives the quoted verse first, as if the member had named it", () => {
    const q = "my friend (she's 14) told me on snap she's meeting a guy from church camp tonight, he's 26 and told her to delete their chats. she made me promise not to tell anyone. is it betrayal if i tell? proverbs says a gossip betrays a confidence";
    for (const crisis of [true, false]) {
      expect(retrieveScripture(q, { depth: "standard", areas: ["personal"], crisis }).references[0]).toBe("Proverbs 11:13");
    }
  });

  it("doesn't repeat a verse already within a passage the member named", () => {
    const refs = retrieveScripture("What does Romans 6:20-23 mean? The Bible says the wages of sin is death.", { depth: "standard", areas: ["doctrine"] }).references;
    expect(quoted("The Bible says the wages of sin is death.")).toEqual(["Romans 6:23"]);
    expect(refs[0]).toBe("Romans 6:20–23");
    expect(refs.filter((r) => r.startsWith("Romans 6:23"))).toEqual([]);
  });
});
