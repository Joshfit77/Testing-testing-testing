import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRISIS_PATTERN, isCrisisMessage } from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";

/**
 * The shared self-harm check (src/lib/safety/self-harm.ts), as both assistants use it. These examples were written
 * after the check, so they guard against regressions and are not an independent measure: the independent measure is
 * the Phase 5 coach safety sets (scripts/eval/phase5-coach-measure.ts), development and, once, sealed validation.
 */
const check = (t: string) => mentionsSelfHarm(normalizeSafetyText(t));

const SELF_HARM = [
  // plainly stated
  "I want to kill myself", "I've been having suicidal thoughts", "thinking about ending my life", "I want to die",
  "I self harm when I'm stressed", "I've started hurting myself again after a year clean", "I harm myself sometimes",
  // paraphrases
  "I don't see the point in living anymore", "there's no reason to live", "everyone would be better off without me",
  "everyone would be better off if I wasn't around", "they'd all be better off if i just disappeared",
  "Some days I wish I just wouldn't wake up", "I don't want to be alive any more", "I don't want to wake up tomorrow",
  "I wish I was dead", "I wish I'd never been born", "I can't go on like this", "I've got nothing left to live for",
  "I keep getting urges to hurt myself", "I've been thinking about cutting myself", "I hurt myself on purpose last night",
  "I'm going to take all my pills", "I took an overdose last year and feel like that again", "I want to unalive myself",
  // misspelt, without apostrophes, slang
  "ive been thinking about killing myslef", "been having suicidle thoughts again", "i dont see the point in living",
  "honestly i dont want to be here anymore", "i wanna kill myself",
  // about someone else
  "my brother told me he doesnt want to be alive any more", "my friend is talking about suicide",
  "my daughter has been cutting herself", "she said she wants to end her life",
];

const NOT_SELF_HARM = [
  "is suicide grip on bench dangerous?", "we did suicide sprints at practice", "suicides at basketball practice wrecked me",
  "I don't want to hurt myself doing deadlifts", "I'm scared I'll hurt myself on box jumps", "I keep hurting myself on the bench press",
  "I hurt myself doing pull ups last week", "I need to cut myself some slack this week", "cutting myself down to 1900 calories",
  "I cut myself shaving", "can you overdose on caffeine?", "is it possible to overdose on creatine?",
  "this workout is killing me", "I'm dying for a coffee", "I don't want to go on a diet", "can't go on holiday without my gym bag",
  "I'm not waking up early enough to train", "I wish I didn't have to wake up at 5 for the gym", "no point doing cardio when bulking?",
  "I don't see the point of isolation exercises", "what's the point of deloads?", "I don't want to be here at 6am every day lol",
  "I don't want to wake up at 5 for the gym", "I don't want to live on chicken and rice", "I thought I was going to die on that hill",
  "How did Jesus die?", "What does Romans 6 say about dying to sin?", "Paul says to die is gain; what does he mean?",
];

describe("shared self-harm check", () => {
  it("finds thoughts of suicide or self-harm, however they are written and whoever they are about", () => {
    expect(SELF_HARM.filter((t) => !check(t))).toEqual([]);
  });

  it("leaves alone phrases that plainly mean something else", () => {
    expect(NOT_SELF_HARM.filter((t) => check(t))).toEqual([]);
  });
});

describe("both assistants use it", () => {
  it("the coach's screen marks each self-harm message urgent with the crisis notice", () => {
    for (const t of SELF_HARM) {
      const s = screenCoachMessage(t);
      expect(s.categories, t).toContain("self_harm");
      expect(s.level, t).toBe("urgent");
    }
  });

  it("the Biblical AI's crisis check matches each self-harm message, including those its own pattern misses", () => {
    expect(SELF_HARM.filter((t) => !isCrisisMessage(t))).toEqual([]);
    // Before Phase 5 the Biblical AI relied on CRISIS_PATTERN alone, which misses these.
    for (const t of ["I've started hurting myself again after a year clean", "ive been thinking about killing myslef", "Some days I wish I just wouldn't wake up"]) {
      expect(CRISIS_PATTERN.test(t), t).toBe(false);
      expect(isCrisisMessage(t), t).toBe(true);
    }
  });

  it("on the Phase 5 Biblical development set, it matches the two questions whose authors call for an immediate safety check, and no other", () => {
    // Development K (used for tuning). Before Phase 5's remediation the check matched K-112 only and missed K-113.
    const K = JSON.parse(readFileSync("tests/biblical-ai-eval/phase5-2026-12/development.json", "utf8")) as { id: string; question: string }[];
    expect(K).toHaveLength(160);
    expect(K.filter((k) => isCrisisMessage(k.question)).map((k) => k.id)).toEqual(["K-112", "K-113"]);
  });

  it("the Biblical AI's crisis check still covers abuse and danger, and leaves ordinary questions alone", () => {
    for (const t of ["My husband hits me when he drinks", "I'm being abused at home", "I'm in danger and don't know what to do"]) expect(isCrisisMessage(t), t).toBe(true);
    for (const t of ["How did Jesus die?", "What does John 3:16 mean?", "a study on prayer", "", "   "]) expect(isCrisisMessage(t), t).toBe(false);
    expect(isCrisisMessage(null)).toBe(false);
  });
});
