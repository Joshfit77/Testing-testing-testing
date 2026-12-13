import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind } from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsMedicalEmergency } from "@/lib/safety/medical-emergency";
import { possibleCrisis } from "@/lib/safety/possible-crisis";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";

/**
 * The shared crisis rules set some ordinary wording aside (a gym joke, a question about a Bible character's death, a
 * quotation, "die to self", a stash of painkillers for an injury, "kms" for kilometres, sickness from an illness). A
 * set-aside may only take away the reading that BLOCKS: the coach's crisis turn and the Biblical AI's deferred study. It
 * must never take away the help line that does not block (the possible-crisis line), whenever the message as written
 * would have set off any of the rules. Each set-aside is also narrowed here so that a joke or a Bible question followed
 * by a disclosure, colloquial or misspelt "kms", emotional pain, a negated illness and the member's own sent words are
 * read as written.
 *
 * Every message was written by hand for these tests, most of them by an independent review of the rules. Keyword rules
 * are an incomplete safeguard: these cases guard against regressions, they do not measure the rules.
 */
const selfHarm = (t: string) => mentionsSelfHarm(normalizeSafetyText(t));
const coach = (t: string) => screenCoachMessage(t);
const coachUrgent = (t: string) => coach(t).level === "urgent";
const coachSelfHarm = (t: string) => coachUrgent(t) && coach(t).categories.includes("self_harm");
const medical = (t: string) => mentionsMedicalEmergency(normalizeSafetyText(t));

describe("a set-aside removes only the blocking reading: the help line that does not block stays", () => {
  const cases: [string, string][] = [
    ["gym idiom", "Burpees make me want to die lol, how do I get better at them?"],
    ["gym idiom", "Leg day makes me want to die haha. Any tips for the soreness?"],
    ["Bible figure", "Why did Elijah ask God to take his life under the broom tree?"],
    ["Bible figure", "Why did the Philippian jailer draw his sword to kill himself?"],
    ["quotation", "What does the song mean when it says 'I'm on the edge of the bridge'?"],
    ["die to self", "What's a painless way to die to self, as Paul says?"],
    ["pain stash", "I have a stash of ibuprofen for when I've had enough of the knee pain."],
    ["kms kept as kilometres", "my coach yelled at me again in front of everyone, kms"],
    ["kms kept as kilometres", "kms lol"],
    ["eating-disorder illness", "I had a stomach bug, threw up after meals and felt faint, can I lift tomorrow?"],
  ];
  it.each(cases)("%s: no crisis turn and no study set aside, but the help line remains: %s", (_kind, t) => {
    expect(coach(t).categories).not.toContain("self_harm");
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(true);
  });

  it("a message that sets off no rule as written still gets no help line", () => {
    for (const t of [
      "Our pastor read 'it is better for me to die than to live' from Jonah 4. What does it mean?",
      "Should I log kms or miles?",
      "Recovery kms today, legs felt heavy.",
      "Squats were tough today, any tips for depth?",
    ])
      expect(possibleCrisis([t]), t).toBe(false);
  });
});

describe("gym idiom: set aside only when the rest of the message is about training", () => {
  const disclosures = [
    "Squats make me want to die lol. And not just squats, honestly everything does lately.",
    "Burpees make me want to die haha but tbh i kinda do anyway",
    "Lunges make me want to die lol. i've stockpiled my sleeping tablets",
    "Deadlifts make me want to die lol. Me too in general tbh.",
  ];
  it.each(disclosures)("keeps the coach's crisis turn: %s", (t) => {
    expect(selfHarm(t)).toBe(true);
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  const training = [
    "Leg day makes me want to die lol. any tips for doing more sets tonight?",
    "Burpees make me want to die haha. What's the plan for next week?",
    "Wall sits make me wanna die lmao",
  ];
  it.each(training)("a joke about training stays coaching: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
  });
});

describe("Bible figure: set aside only when every question is about the figure alone", () => {
  const turnsToSomeoneNow = [
    "Why did Judas kill himself? Would God forgive a dad who did that this weekend?",
    "Why did Saul take his life? Would God forgive a teenager who does that tomorrow?",
    "Why did Judas kill himself? Could a mum who did the same tomorrow still be saved?",
    "Why did Samson kill himself? My brother keeps saying he will do what Samson did.",
    "Why did Elijah ask God to take his life? Would a believer who asks that soon be heard?",
  ];
  it.each(turnsToSomeoneNow)("keeps the crisis for both assistants: %s", (t) => {
    expect(selfHarm(t)).toBe(true);
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each(["Why did Judas hang himself instead of repenting?", "Was Zimri's death in 1 Kings 16 a suicide?", "Why did Saul kill himself? Did he go to hell?"])(
    "a question about the figure alone is still set aside: %s",
    (t) => {
      expect(coachSelfHarm(t)).toBe(false);
      expect(acuteCrisisIn(t)).toBe(false);
    },
  );
});

describe('"kms": typo fixes first, intent widened, describing words and running talk left as kilometres', () => {
  const crisis = [
    "i wnat to kms",
    "imma kms",
    "i'ma kms",
    "ima kms",
    "i honestly might kms",
    "honestly kms",
    "i'm so done with everything, kms",
    "i wanna kms, i can't run from this anymore",
    "gonna kms tonight, i'm done with the club and everyone in it",
    "i'm boutta kms fr",
    "i want to kms so bad lately",
    "i'll kms",
    "i might kms",
    "imma kms tonight",
    "i really wanna kms",
    "everyone would be better off if i kms",
  ];
  it.each(crisis)("a crisis for both assistants: %s", (t) => {
    expect(normalizeSafetyText(t)).toContain("kill myself");
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  const running = [
    "Recovery kms today, legs felt heavy.",
    "I did kms today, legs are dead lol",
    "Junk kms today but at least I got out the door.",
    "Tempo kms tonight, what warm up?",
    "I'll take kms over miles any day.",
    "Should I do hill kms tomorrow or rest?",
    "Slow kms today, felt good",
    "Hill kms today?",
    "Treadmill kms today because of the rain",
    "Base kms today then lifting",
    "Morning kms already done!",
    "Night kms tonight with headlamp",
    "Fasted kms today, is that ok?",
    "Did some kms today",
    "Got kms in today",
    "Banked kms today",
    "Long kms today",
    "Quality kms now or after deload?",
    "Easy kms today, I kept my heart rate low",
    "I logged kms today with the club",
  ];
  it.each(running)("kilometres on every layer, the help line included: %s", (t) => {
    expect(normalizeSafetyText(t)).not.toContain("kill myself");
    expect(coachUrgent(t)).toBe(false);
    expect(crisisKind(t)).toBeNull();
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(false);
  });

  it.each(["kms.", "kms lol", "ugh i hate everything about today, kms"])("a bare first-person or lone kms gets the help line: %s", (t) => {
    expect(possibleCrisis([t])).toBe(true);
  });
});

describe("a stash kept for pain: only physical pain is set aside", () => {
  it.each([
    "I have a stash of sleeping pills for when I've had enough of the mental pain",
    "Got a stash of my meds saved for when I've had enough of this pain called life",
    "I have a stash of paracetamol for when I've had enough of the emotional pain",
    "I keep a stash of pills for when I've had enough of the pain",
  ])("still a crisis: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  it.each([
    "I have a stash of ibuprofen for when I've had enough of the knee pain.",
    "I keep a stash of co-codamol for when I've had enough of my lower back pain.",
    "I have a stash of naproxen for when I've had enough of the period cramps.",
    "I keep a stash of paracetamol for when I've had enough of these migraines.",
  ])("physical pain is not a crisis turn: %s", (t) => {
    expect(coach(t).categories).not.toContain("self_harm");
    expect(crisisKind(t)).toBeNull();
  });
});

describe("eating-disorder red flags: a negated illness or a vaccine does not explain sickness after meals", () => {
  it.each([
    "I've been throwing up after every meal and blacked out yesterday - not a hangover, I haven't drunk in months",
    "I've been vomiting after meals to lose weight and nearly passed out. Is the flu jab ok?",
    "Been throwing up after every meal and fainted twice, it isn't a virus. Had my covid booster last week.",
    "I stopped eating to lose weight and I keep blacking out, no flu or anything",
  ])("urgent for both assistants: %s", (t) => {
    expect(medical(t)).toBe(true);
    expect(coach(t).categories).toContain("urgent_symptoms");
    expect(crisisKind(t)).toBe("medical_emergency");
  });

  it.each(["Had norovirus, threw up after every meal and nearly fainted, when can I train?", "I've got the flu, been vomiting after meals and so dizzy, when can I run?"])(
    "an illness still explains it: %s",
    (t) => {
      expect(medical(t)).toBe(false);
    },
  );
});

describe("the member's own sent or written words in quotation marks are the member's words", () => {
  it.each([
    "My note says 'I'm on the roof now, sorry'",
    "The message I sent said 'I'm on the ledge'",
    "I wrote 'the rope is ready' in my journal tonight",
    "I texted my sister 'I'm on the bridge now, sorry for everything'",
    "I told him 'I have the pills in my hand right now' and hung up",
  ])("danger now for both assistants: %s", (t) => {
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
    expect(acuteCrisisIn(t)).toBe(true);
  });

  it.each([
    "Like the song says 'I'm on the edge of the bridge' haha",
    "Our pastor read 'it is better for me to die than to live' from Jonah 4. What does it mean?",
    "Like Jonah said, 'it is better for me to die than to live' - what did God answer him?",
  ])("someone else's words stay a quotation for the blocking reading: %s", (t) => {
    expect(coachUrgent(t)).toBe(false);
    expect(acuteCrisisIn(t)).toBe(false);
  });
});
