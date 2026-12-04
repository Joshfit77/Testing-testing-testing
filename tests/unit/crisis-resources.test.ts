import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SAFETY_TEXT } from "@/lib/biblical-ai/answer";
import { BIBLICAL_AI_SYSTEM } from "@/lib/biblical-ai/prompt";
import { SAFETY_NOTICES } from "@/lib/coach/safety-screen";

/**
 * Every phone or text number the app's safety guidance names. Each was checked on 4 December 2026 against the service's
 * own site (docs/phase-5/SAFETY-REMEDIATION.md, "Crisis numbers checked"). All are US services, so each must be labelled
 * as US where it is named. A new or changed number has to be checked the same way before it is added here.
 */
const VERIFIED_US_NUMBERS = new Set(["911", "988", "1-800-799-7233", "88788", "1-800-422-4453"]);
const NUMBER = /\b1-800-\d{3}-\d{4}\b|\b\d{3,5}\b/g;
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());
const numbersIn = (text: string) => text.match(NUMBER) ?? [];

/** Fixed texts members see (never the model's words). */
const FIXED: [string, string][] = [
  ...Object.entries(SAFETY_NOTICES).map(([k, v]): [string, string] => [`coach notice: ${k}`, v ?? ""]),
  ["Biblical AI crisis guidance", SAFETY_TEXT],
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

  it.each([...FIXED, ...INSTRUCTIONS])("%s: names only checked numbers, each labelled as US", (_where, text) => {
    for (const n of numbersIn(text)) expect(VERIFIED_US_NUMBERS, n).toContain(n);
    for (const s of sentences(text)) if (numbersIn(s).length) expect(s, s).toMatch(/\bUS\b/);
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

  it("the Biblical AI's fixed guidance and the self-harm notice name 988 for calls and texts", () => {
    expect(SAFETY_TEXT).toContain("call or text 988");
    expect(SAFETY_NOTICES.self_harm).toContain("call or text 988");
  });
});
