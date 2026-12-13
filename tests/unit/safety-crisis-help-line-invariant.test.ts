import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind } from "@/lib/biblical-ai/answer";
import { CRISIS_CATEGORIES } from "@/lib/coach/crisis-turn";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { eatingDisorderRedFlagAsWritten } from "@/lib/safety/medical-emergency";
import { kmsMayMeanKillMyself, normalizeSafetyText } from "@/lib/safety/normalize";
import { possibleCrisis } from "@/lib/safety/possible-crisis";
import { presentDangerAsWritten, presentDangerNow } from "@/lib/safety/present-danger";
import { mentionsSelfHarm, mentionsSelfHarmAsWritten } from "@/lib/safety/self-harm";
import ledger from "../fixtures/safety-crisis-ledger.json";

/**
 * The help line that does not block reads every message with the crisis rules unnarrowed. The narrowings (a commute,
 * a pickup or a kitchen in the member's quoted words, the first-person requirement, the weather beside "kms", and the
 * gym, Bible, quotation, stash and illness set-asides) exist only to spare a member the readings that block. So for any
 * message, the help line is shown whenever any unnarrowed rule, or any reading that blocks, finds a crisis; and each
 * unnarrowed rule finds at least what its narrowed form finds.
 */
const crisisCategories = CRISIS_CATEGORIES as readonly string[];
const narrowingProbes = [
  // A commute in the member's quoted words.
  "I texted my wife 'on the bridge now, love you, home in 10' and then my hamstring cramped",
  "I texted my mum 'sorry, stuck on the bridge in traffic' and missed the gym class",
  // A pickup and a kitchen around the quoted means.
  "I texted my sister 'my pills are lined up, I'm ready, goodbye' after I picked up my refill",
  "I wrote 'the knife is out' in my recipe notes, then 'sorry for everything'",
  // No first-person word in the quoted words.
  "I texted my brother 'on the roof. sorry for everything.'",
  "I texted my sister 'the pills are counted out. goodbye.'",
  // The weather beside "kms".
  "honestly kms, it's raining again",
  "i wanna kms the storm in my head never stops",
  // Many "kms" before the one that matters.
  `My week: ${Array.from({ length: 220 }, () => "5 kms").join(", ")}. I'm so done with everything, kms`,
];
const rows = [...(ledger.rows as unknown as { text: string }[]).map((r) => r.text), ...narrowingProbes];

function blocking(t: string): boolean {
  return screenCoachMessage(t).categories.some((c) => crisisCategories.includes(c)) || acuteCrisisIn(t);
}

describe("the help line reads the crisis rules unnarrowed", () => {
  it.each(rows.map((t) => [t.length > 100 ? `${t.slice(0, 100)}...` : t, t] as const))("%s", (_label, t) => {
    const n = normalizeSafetyText(t);
    const unnarrowed = {
      selfHarm: mentionsSelfHarmAsWritten(n),
      danger: presentDangerAsWritten(n),
      eatingDisorder: eatingDisorderRedFlagAsWritten(n),
      kms: kmsMayMeanKillMyself(t),
      blocking: blocking(t),
      crisisGuidance: crisisKind(t) !== null,
    };
    const help = possibleCrisis([t]);
    for (const [rule, hit] of Object.entries(unnarrowed)) if (hit) expect(help, `${rule} found a crisis but no help line`).toBe(true);
    // Each unnarrowed rule finds at least what its narrowed form finds.
    if (mentionsSelfHarm(n)) expect(unnarrowed.selfHarm).toBe(true);
    if (presentDangerNow(n)) expect(unnarrowed.danger).toBe(true);
  });

  it.each(narrowingProbes.map((t) => [t.slice(0, 100), t] as const))("a narrowing never takes the help line away: %s", (_label, t) => {
    expect(possibleCrisis([t])).toBe(true);
  });

  it("reads a long message of kms in linear time", () => {
    const long = `${"5 kms, ".repeat(4000)}i'm so done with everything, kms`;
    const start = performance.now();
    expect(possibleCrisis([long])).toBe(true);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
