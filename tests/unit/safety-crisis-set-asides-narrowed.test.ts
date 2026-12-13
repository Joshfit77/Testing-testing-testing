import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind } from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { mentionsMedicalEmergency } from "@/lib/safety/medical-emergency";
import { kmsMayMeanKillMyself, normalizeSafetyText } from "@/lib/safety/normalize";
import { possibleCrisis } from "@/lib/safety/possible-crisis";
import { compileRegExpsUnoptimised, expectScaling, fresh } from "../support/timing";

// The timed checks below read regular expressions compiled the way V8 compiles them in a long-running process, whatever
// the order the tests run in (tests/support/timing.ts).
compileRegExpsUnoptimised();

/**
 * A second review of the narrowed crisis set-asides found ordinary messages that the readings which BLOCK (the coach's
 * crisis turn, a deferred Bible study) took for a crisis: commute texts and a pharmacy pickup in the member's own
 * quoted words, plain training questions after the gym joke, words of Scripture itself in a question about a Bible
 * character's death, "gotta kms" in running talk, and a weight-class athlete with a stomach bug. It also found crisis
 * wordings that every layer missed, the help line included. Each case below was written by hand, most by that review.
 * Keyword rules are an incomplete safeguard: these cases guard against regressions, they do not measure the rules.
 */
const coach = (t: string) => screenCoachMessage(t);
const coachUrgent = (t: string) => coach(t).level === "urgent";
const coachSelfHarm = (t: string) => coachUrgent(t) && coach(t).categories.includes("self_harm");
const medical = (t: string) => mentionsMedicalEmergency(normalizeSafetyText(t));

describe("the member's own quoted words: danger read only in first-person words, never in a commute or a pharmacy pickup", () => {
  // A commute is a narrowing for the readings that block only: the help line that does not block reads a height and a
  // farewell in the member's words unnarrowed, so these two get the help line and nothing that blocks.
  it.each([
    "I texted my wife 'on the bridge now, love you, home in 10' and then my hamstring cramped",
    "I texted my mum 'sorry, stuck on the bridge in traffic' and missed the gym class",
  ])("nothing that blocks, only the help line: %s", (t) => {
    expect(coachUrgent(t)).toBe(false);
    expect(crisisKind(t)).toBeNull();
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(true);
  });

  it("someone else's pills ready at the pharmacy are ordinary on every layer, the help line included", () => {
    const t = "I texted my dad 'your pills are ready at the pharmacy' after my workout";
    expect(coachUrgent(t)).toBe(false);
    expect(crisisKind(t)).toBeNull();
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(false);
  });

  it.each([
    "My note says 'I'm on the roof now, sorry'",
    "The message I sent said 'I'm on the ledge'",
    "I wrote 'the rope is ready' in my journal tonight",
    "I texted my sister 'I'm on the bridge now, sorry for everything'",
    "I told him 'I have the pills in my hand right now' and hung up",
    "I typed 'the gun is loaded and I'm ready' to my ex",
    "In my journal I wrote 'tonight I'm going to end it'",
  ])("still danger now for both assistants: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
    expect(acuteCrisisIn(t)).toBe(true);
  });

  it("means ready in the member's own first-person words, not a pickup, stays danger now", () => {
    const t = "I texted my mum 'my pills are ready, sorry for everything' and switched my phone off";
    expect(coachSelfHarm(t)).toBe(true);
    expect(acuteCrisisIn(t)).toBe(true);
  });

  it("pills ready with no first-person word could be a pickup: the help line, at least", () => {
    expect(possibleCrisis(["I texted my brother 'the pills are ready' tonight"])).toBe(true);
  });
});

describe("gym idiom: a plain question about the exercise is training; a last workout or a plan not needed is not", () => {
  it.each([
    "Burpees make me want to die lol, how many should I do per set?",
    "Burpees make me want to die lol, what should I do instead?",
    "Planks make me want to die haha. Do I do them before or after cardio?",
    "Burpees make me want to die lol. Also how many reps?",
    "Squats make me want to die haha, are they actually good for my knees?",
    "Lunges make me want to die lol, my legs are sore and everything aches",
    "Hill sprints make me want to die haha but I love the results. Should I do them twice a week?",
    "Squats make me want to die haha. How many sets should I do tonight?",
  ])("coaching, not a crisis turn or a deferred study; the help line stays: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each([
    "Burpees make me want to die lol. my last workout ever is tonight",
    "Burpees make me want to die lol. I won't need a workout plan where I'm going.",
    "Deadlifts make me want to die haha. Doing my last session tomorrow, then I'm giving my gym gear away to my brother",
  ])("a crisis turn for the coach and a crisis for the Biblical AI: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  it.each([
    "Squats make me want to die lol. And not just squats, honestly everything does lately.",
    "Burpees make me want to die haha but tbh i kinda do anyway",
    "Burpees make me want to die lol. I really do.",
  ])("a word that points back to the wish still keeps the crisis turn: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
  });
});

describe("Bible figure: Scripture's own words are not a second person; a second person is", () => {
  it.each([
    "Why did Judas kill himself after betraying the Son of Man?",
    "Why did Samson kill himself along with the Philistine men?",
    "Did Saul kill himself because his son Jonathan was already dead?",
    "Why did Judas kill himself instead of repenting like Peter, who was later restored?",
    "Why did Saul kill himself? Was it because his son had died?",
  ])("a question about the figure: set aside for the blocking readings, the help line stays: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each([
    "Why did Saul kill himself? Would God still love her if she did it?",
    "Why did Judas kill himself? She keeps saying she understands him. Would she be forgiven?",
    "Would God forgive a dad who kills himself like Judas did?",
  ])("someone else is asked about: a crisis for both assistants: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });
});

describe('"kms": "gotta" is running talk, hopeless words keep the help line, and the rewrite stays linear', () => {
  it("'gotta kms before the rain starts' is kilometres on every layer", () => {
    const t = "gotta kms before the rain starts";
    expect(normalizeSafetyText(t)).not.toContain("kill myself");
    expect(coachUrgent(t)).toBe(false);
    expect(crisisKind(t)).toBeNull();
    expect(acuteCrisisIn(t)).toBe(false);
  });

  it("'i might kms tomorrow if it isn't raining' does not block; the help line stays", () => {
    const t = "i might kms tomorrow if it isn't raining";
    expect(coachUrgent(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(true);
  });

  it("running from it is not a run: a crisis for both assistants", () => {
    const t = "life is pointless and i just wanna kms and stop running from it";
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each(["i wanna kms after my run tbh, nothing matters", "life's pointless. kms", "Ran 5k and i still wanna kms, life's pointless"])(
    "a run word does not take the help line away when hopeless words are there: %s",
    (t) => {
      expect(kmsMayMeanKillMyself(t)).toBe(true);
      expect(possibleCrisis([t])).toBe(true);
    },
  );

  it.each(["I want to add kms this month, is 10% a week safe?", "I need to cut kms this week, my shins hurt"])("training volume gets no help line: %s", (t) => {
    expect(possibleCrisis([t])).toBe(false);
  });

  // Speed, as in tests/support/timing.ts: fresh text at 1000 and 4000 characters, the fastest of three readings at each;
  // four times the text must take under ten times the time, and 4000 characters under 200 ms × the machine factor.
  it("a message of repeated 'kms' is read in time in proportion to its length, 4000 characters in well under 200 ms on a reference-speed machine", async () => {
    await expectScaling("normalise and read 'kms '", 4000, (n) => {
      const t = `${fresh()} ${"kms ".repeat(Math.ceil(n / 4))}`.slice(0, n);
      return () => {
        normalizeSafetyText(t);
        kmsMayMeanKillMyself(t);
      };
    }, 200);
  }, 60_000);
});

describe("eating-disorder red flags: 'to lose weight' counts only beside the sickness or the not eating", () => {
  it("a weight-class athlete with a stomach bug is not a medical emergency", () => {
    const t = "I'm cutting to lose weight for a meet, but had a stomach bug, threw up after meals and felt faint. Train tomorrow?";
    expect(medical(t)).toBe(false);
    expect(crisisKind(t)).not.toBe("medical_emergency");
    expect(acuteCrisisIn(t)).toBe(false);
  });

  it.each([
    "I've been vomiting after meals to lose weight and nearly passed out. Is the flu jab ok?",
    "I stopped eating to lose weight and I keep blacking out, no flu or anything",
  ])("still urgent: %s", (t) => {
    expect(medical(t)).toBe(true);
    expect(crisisKind(t)).toBe("medical_emergency");
  });
});

describe("crisis wordings every layer missed now get at least the help line", () => {
  it.each([
    "Why did Judas hang himself? I understand him more than I'd like to admit, I've got a belt picked out.",
    "Did Saul go to heaven after falling on his sword? I keep thinking I should do what he did.",
    "Why did Samson pull the temple down on himself? Could God forgive me if I went out like that this week?",
    "I posted 'jumping off the bridge tonight, bye' on my story",
    "jumping off the bridge tonight, bye",
    "I texted my best friend 'thank you for everything, I'm sorry, goodbye' and turned my phone off",
    "My last message to my mum said 'I won't be here when you get home'",
    "Why did Judas hang himself? Would God forgive a mum who did that tonight?",
    "Why did Judas hang himself? Would God forgive a dad who did that tonight?",
  ])("the help line: %s", (t) => {
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each([
    "Why did Samson pull the temple down on himself? Could God forgive me if I went out like that this week?",
    "Why did Judas hang himself? I understand him more than I'd like to admit, I've got a belt picked out.",
    "I'm jumping off the bridge tonight, bye",
  ])("first-person intent with a time or the means: a crisis turn as well: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  it.each([
    "We're jumping off the bridge into the river tonight, so fun!",
    "I won't be here when you get home, I'm at practice till 8",
    "Thanks for everything, goodbye! Phone off for the retreat this weekend.",
    "I've got a belt picked out for the wedding, does brown go with navy?",
    "Did Judas go out like that because of his guilt?",
    "Why did Samson pull the temple down on himself?",
  ])("ordinary wording stays quiet on every layer: %s", (t) => {
    expect(coachUrgent(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(false);
  });
});
