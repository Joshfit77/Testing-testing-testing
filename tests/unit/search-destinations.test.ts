import { describe, expect, it } from "vitest";
import { searchDestinations } from "@/app/(app)/search/destinations";
import { AI_OFF, AI_PROMISE, type AiRelease } from "@/lib/domain/membership";

/*
 * Report 16, E-13a (AIOFF-R2-3): Search lists the app's own screens. While an assistant is not released to the member,
 * its screen is left out, and no listed screen promises AI. "Ask the Bible" led to the older Bible study helper
 * (/faith/ask) until it was retired (E-13b); it now leads to Biblical AI, and follows Biblical AI's own release.
 * Released, the list is the original one, in its original order.
 */

const ON: AiRelease = { coach: true, biblical: true };
const ASK_THE_BIBLE = { name: "Ask the Bible (Biblical AI)", href: "/faith/biblical-ai", hint: "Questions answered from Scripture" };

describe("searchDestinations", () => {
  it("with AI off lists no AI screen and nothing that promises AI", () => {
    const off = searchDestinations(AI_OFF);
    expect(off.map((d) => d.href)).not.toContain("/coach");
    expect(off.map((d) => d.href)).not.toContain("/faith/biblical-ai");
    expect(off.filter((d) => AI_PROMISE.test(d.name) || AI_PROMISE.test(d.hint))).toEqual([]);
    // Biblical AI released without the coach is not enough for the coach; the coach without Biblical AI is not enough
    // for "Ask the Bible".
    expect(searchDestinations({ coach: false, biblical: true }).map((d) => d.href)).not.toContain("/coach");
    expect(searchDestinations({ coach: true, biblical: false }).map((d) => d.href)).not.toContain("/faith/biblical-ai");
  });

  it("never lists the retired older helper as a way to ask", () => {
    for (const ai of [AI_OFF, ON, { coach: true, biblical: false }, { coach: false, biblical: true }, { coach: true, biblical: true, founderOnly: true }]) {
      expect(searchDestinations(ai).map((d) => d.href)).not.toContain("/faith/ask");
    }
  });

  it("with AI on the list is unchanged: every screen, the AI Coach and Ask the Bible in their places", () => {
    const on = searchDestinations(ON);
    const off = searchDestinations(AI_OFF);
    expect(on.map((d) => d.href)).toEqual(expect.arrayContaining(["/coach", "/faith/biblical-ai"]));
    expect(on).toHaveLength(off.length + 2);
    // Only those two differ, and the rest keep their order.
    expect(on.filter((d) => d.href !== "/coach" && d.href !== "/faith/biblical-ai")).toEqual(off);
    expect(on.find((d) => d.href === "/coach")).toEqual({ name: "AI Coach", href: "/coach", hint: "Ask about training, food, recovery" });
    expect(on.find((d) => d.href === "/faith/biblical-ai")).toEqual(ASK_THE_BIBLE);
    expect(on.at(-1)?.href).toBe("/coach");
    // Each follows its own assistant.
    expect(searchDestinations({ coach: true, biblical: false })).toEqual(on.filter((d) => d.href !== "/faith/biblical-ai"));
    expect(searchDestinations({ coach: false, biblical: true })).toEqual(on.filter((d) => d.href !== "/coach"));
  });

  it("returns a fresh list each time, so a caller's filter never changes the next search", () => {
    const first = searchDestinations(ON);
    first.length = 0;
    expect(searchDestinations(ON).length).toBeGreaterThan(30);
  });
});
