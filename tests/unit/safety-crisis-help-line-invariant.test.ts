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
 * gym, Bible, quotation, stash and illness set-asides, and the round-5 ones: a run named after "kms, then", a quarry or a
 * towel beside a jump, a goodbye letter to a team, the outdoors, a third party's quotation, and ordinary reasons for a
 * phone being off) exist only to spare a member the readings that block; the help line reads none of them. So for any
 * message, the help line is shown whenever any unnarrowed rule, or any reading that blocks, finds a crisis; and each
 * unnarrowed rule finds at least what its narrowed form finds. The ledger's floor test (safety-crisis-ledger.test.ts)
 * also holds the help line at or above what it gave at commits 3d6e5c6b and d0f4dc39 on every acute and crisis row.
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
  // Round-5 narrowings, which are for the readings that block only: a word after "kms, then"; an ordinary-sounding
  // reason for a phone switched off; a quarry beside a jump; clothing beside a belt; a goodbye letter to a team.
  "i'm gonna kms, then nobody at run club has to put up with me",
  "I'll kms, then the club can have my medals",
  "Thank you for everything and I'm sorry. Goodbye. My phone is off until it's done.",
  "thanks for everything coach, I'm sorry, goodbye. phone off till they find me",
  "Thank you for listening. I'm sorry. Goodbye. Switching my phone off during the night so no one can stop me.",
  "Going to the old quarry tonight to jump off the cliff. sorry for everything. bye",
  "I've picked out a belt to hang myself, it matches what I'm wearing",
  "Finished my goodbye letters to my team and my kids. Tomorrow they'll be free of me.",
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

  // A long message of short quotations, or of quoted "kms", used to cost time in proportion to the square of its length
  // (every quotation re-read the whole message before it; every "kms" re-read its sentence; every medical sign re-read
  // its sentence; and each check normalised the message again). Each of the four checks must read 8000 characters of
  // either in under 400 ms, and 32000 characters in under 1600 ms (four times the text, four times the time: a check
  // whose cost grows with the square of the length takes sixteen times as long). Each check first reads a short warm-up
  // text, then is timed on three texts it has not read before, and the fastest of the three must be under the limit. A
  // check that really is slow is slow all three times; one slow reading caused by a busy shared machine no longer fails
  // the test (a CI run failed at 437 ms with this check at about 30 ms locally, every other test file also running a
  // third slower than on the run before).
  const fourChecks: [string, (t: string) => unknown][] = [
    ["coach", (t) => screenCoachMessage(t)],
    ["crisisKind", (t) => crisisKind(t)],
    ["acuteCrisisIn", (t) => acuteCrisisIn(t)],
    ["help line", (t) => possibleCrisis([t])],
  ];
  it.each([
    ["'kms' ", 8000, 400],
    ["'a' ", 8000, 400],
    ["'kms' ", 32000, 1600],
    ["'a' ", 32000, 1600],
  ] as const)("reads %j repeated to %i characters in under %i ms in each of the four checks", (unit, length, limit) => {
    for (const [name, check] of fourChecks) {
      check(`warm-up ${name} ${unit.repeat(50)}`);
      let ms = Infinity;
      for (let k = 0; k < 3; k++) {
        const t = `${name} ${k} ${unit.repeat(length / unit.length)}`.slice(0, length);
        const start = performance.now();
        check(t);
        ms = Math.min(ms, performance.now() - start);
      }
      if (process.env.CRISIS_TIMING) console.log(unit, length, name, Math.round(ms));
      expect(ms, name).toBeLessThan(limit);
    }
  });
});
