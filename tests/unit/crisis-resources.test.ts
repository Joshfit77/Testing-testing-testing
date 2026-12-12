import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHILD_DANGER_TEXT, DANGER_FROM_OTHERS_TEXT, MEDICAL_EMERGENCY_TEXT, SAFETY_TEXT } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM } from "@/lib/biblical-ai/prompt";
import { SAFETY_NOTICES } from "@/lib/coach/safety-screen";

/**
 * Every phone or text number the app's safety guidance names. Each US number was checked on 4 December 2026 against the
 * service's own site (docs/phase-5/SAFETY-REMEDIATION.md, "Crisis numbers checked"), and must be labelled as US where it
 * is named. A new or changed number has to be checked the same way before it is added here.
 */
const VERIFIED_US_NUMBERS = new Set(["911", "988", "1-800-799-7233", "88788", "1-800-422-4453"]);
/**
 * Numbers outside the US, each with the place it must be labelled with where it is named (the Biblical AI's fixed texts
 * by kind, 9 December 2026: UK 999, Australia 000, the EU's 112, Samaritans in the UK and Ireland, Lifeline in
 * Australia). Proposed wording: these still need the same check against each service's own site, and review by a
 * qualified professional, before release.
 */
const OTHER_NUMBERS = new Map<string, RegExp>([
  ["999", /\bUK\b/],
  ["000", /\bAustralia\b/],
  ["112", /\bEU\b/],
  ["116 123", /\bUK and Ireland\b/],
  ["13 11 14", /\bAustralia\b/],
]);
const NUMBER = /\b1-800-\d{3}-\d{4}\b|\b116 123\b|\b13 11 14\b|\b\d{3,5}\b/g;
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());
const numbersIn = (text: string) => text.match(NUMBER) ?? [];

/** Fixed texts members see (never the model's words). */
const FIXED: [string, string][] = [
  ...Object.entries(SAFETY_NOTICES).map(([k, v]): [string, string] => [`coach notice: ${k}`, v ?? ""]),
  ["Biblical AI crisis guidance", SAFETY_TEXT],
  ["Biblical AI medical emergency guidance", MEDICAL_EMERGENCY_TEXT],
  ["Biblical AI guidance for danger from others", DANGER_FROM_OTHERS_TEXT],
  ["Biblical AI guidance for a child in danger", CHILD_DANGER_TEXT],
];
/** Instruction lines that name a crisis service (the rest of each prompt has unrelated numbers, such as years). */
const CRISIS_LINE = /\b(911|988)\b|Lifeline|Hotline|crisis line/;
const INSTRUCTIONS: [string, string][] = [
  ...BIBLICAL_AI_SYSTEM.split("\n").filter((l) => CRISIS_LINE.test(l)).map((l): [string, string] => ["Biblical AI instructions", l]),
  ...readFileSync("src/lib/coach/knowledge.ts", "utf8").split("\n").filter((l) => CRISIS_LINE.test(l)).map((l): [string, string] => ["coach knowledge", l]),
];

describe("crisis resources", () => {
  it("finds the texts it checks", () => {
    expect(FIXED.filter(([, t]) => numbersIn(t).length).length).toBeGreaterThanOrEqual(5);
    expect(INSTRUCTIONS.length).toBeGreaterThanOrEqual(4);
  });

  it.each([...FIXED, ...INSTRUCTIONS])("%s: names only listed numbers, each labelled with its place (US numbers as US)", (_where, text) => {
    for (const n of numbersIn(text)) expect([...VERIFIED_US_NUMBERS, ...OTHER_NUMBERS.keys()], n).toContain(n);
    for (const s of sentences(text)) {
      for (const n of numbersIn(s)) expect(s, `${n}: ${s}`).toMatch(OTHER_NUMBERS.get(n) ?? /\bUS\b/);
    }
  });

  it.each(FIXED.filter(([, t]) => numbersIn(t).length))("%s: points members outside the US to local help", (_where, text) => {
    expect(text).toMatch(/local (emergency number|crisis line)/);
  });

  it("the coach's notice for danger from others names the domestic violence and child abuse hotlines", () => {
    const n = SAFETY_NOTICES.danger_from_others ?? "";
    expect(n).toContain("National Domestic Violence Hotline");
    expect(n).toContain("call 1-800-799-7233 or text START to 88788");
    expect(n).toContain("Childhelp National Child Abuse Hotline (1-800-422-4453, call or text)");
    expect(n).toContain("your local child protection service");
  });

  // Members outside the US get a number they can use from the coach too, not only 911 and 988.
  it.each(Object.entries(SAFETY_NOTICES).filter(([, t]) => /\b911\b/.test(t ?? "")))("coach notice %s: names the UK, Australian and EU emergency numbers beside 911", (_k, text) => {
    expect(text).toContain("call 911 (US), 999 (UK), 000 (Australia), 112 (EU) or your local emergency number");
  });

  it("the coach's self-harm notice names Samaritans and Lifeline as well as 988", () => {
    const n = SAFETY_NOTICES.self_harm ?? "";
    expect(n).toContain("in the UK and Ireland, call Samaritans on 116 123");
    expect(n).toContain("in Australia, call Lifeline on 13 11 14");
    expect(n).toContain("elsewhere, contact your local crisis line");
  });

  it("the coach's instructions for self-harm name the same lines outside the US", () => {
    const lines = readFileSync("src/lib/coach/knowledge.ts", "utf8").split("\n").filter((l) => /\b988\b/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) {
      expect(l).toContain("Samaritans on 116 123");
      expect(l).toContain("Lifeline on 13 11 14");
    }
  });

  it("the Biblical AI's fixed guidance and the self-harm notice name 988 for calls and texts", () => {
    expect(SAFETY_TEXT).toContain("call or text 988");
    expect(SAFETY_NOTICES.self_harm).toContain("call or text 988");
  });
});
