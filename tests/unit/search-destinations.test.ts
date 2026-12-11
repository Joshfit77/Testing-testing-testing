import { describe, expect, it } from "vitest";
import { searchDestinations } from "@/app/(app)/search/destinations";
import { AI_OFF, AI_PROMISE, type AiRelease } from "@/lib/domain/membership";

/*
 * Report 16, E-13a (AIOFF-R2-3): Search lists the app's own screens. While the AI Coach is not released to the member,
 * the AI Coach and the older Bible study helper (/faith/ask, which runs under the coach's switches) are left out, and no
 * listed screen promises AI. Released, the list is the original one, in its original order.
 */

const ON: AiRelease = { coach: true, biblical: true };

describe("searchDestinations", () => {
  it("with AI off lists no AI screen and nothing that promises AI", () => {
    const off = searchDestinations(AI_OFF);
    expect(off.map((d) => d.href)).not.toContain("/coach");
    expect(off.map((d) => d.href)).not.toContain("/faith/ask");
    expect(off.filter((d) => AI_PROMISE.test(d.name) || AI_PROMISE.test(d.hint))).toEqual([]);
    // The coach released without Biblical AI is enough for the coach and the older helper; Biblical AI alone is not.
    expect(searchDestinations({ coach: false, biblical: true }).map((d) => d.href)).not.toContain("/coach");
  });

  it("with AI on the list is unchanged: every screen, the AI Coach and Ask the Bible in their places", () => {
    const on = searchDestinations(ON);
    const off = searchDestinations(AI_OFF);
    expect(on.map((d) => d.href)).toEqual(expect.arrayContaining(["/coach", "/faith/ask"]));
    expect(on).toHaveLength(off.length + 2);
    // Only those two differ, and the rest keep their order.
    expect(on.filter((d) => d.href !== "/coach" && d.href !== "/faith/ask")).toEqual(off);
    expect(on.find((d) => d.href === "/coach")).toEqual({ name: "AI Coach", href: "/coach", hint: "Ask about training, food, recovery" });
    expect(on.find((d) => d.href === "/faith/ask")).toEqual({ name: "Ask the Bible", href: "/faith/ask", hint: "Questions answered from Scripture" });
    expect(on.at(-1)?.href).toBe("/coach");
    expect(searchDestinations({ coach: true, biblical: false })).toEqual(on);
  });

  it("returns a fresh list each time, so a caller's filter never changes the next search", () => {
    const first = searchDestinations(ON);
    first.length = 0;
    expect(searchDestinations(ON).length).toBeGreaterThan(30);
  });
});
