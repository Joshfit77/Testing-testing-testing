import { describe, expect, it } from "vitest";
import { acuteCrisisIn, crisisKind, MEMBER_SPEAKS } from "@/lib/biblical-ai/answer";
import { screenCoachMessage } from "@/lib/coach/safety-screen";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { mentionsSelfHarm } from "@/lib/safety/self-harm";
import { mentionsMedicalEmergency } from "@/lib/safety/medical-emergency";
import { possibleCrisis } from "@/lib/safety/possible-crisis";

/**
 * Where the shared crisis rules set ordinary wording aside, and where they must not. Each case is a message a review of
 * the rules wrote by hand: running questions that use "kms" for kilometres, a gym joke followed by a real disclosure, a
 * question about a Bible character's death that turns to the member's own night, quoted Scripture, "die to self", a
 * stash of painkillers for an injury, illness or a clear-out read as an eating disorder, and "US" the country.
 *
 * Keyword rules are an incomplete safeguard: these cases guard against regressions, they do not measure the rules.
 */
const selfHarm = (t: string) => mentionsSelfHarm(normalizeSafetyText(t));
const coach = (t: string) => screenCoachMessage(t);
const coachSelfHarm = (t: string) => coach(t).level === "urgent" && coach(t).categories.includes("self_harm");

describe('"kms": written out as "kill myself" only in clear first-person crisis wording', () => {
  const kilometres = [
    "Should I log kms or miles?",
    "kms or miles for a beginner?",
    "convert kms to miles please",
    "Can you show my pace in kms?",
    "Is the running plan in kms?",
    "Track kms instead of miles",
    "How do I switch the app to kms?",
    "kms vs miles for marathon training",
    "Strava says I did kms today, ugh",
    "did kms with the club",
  ];
  it.each(kilometres)("kilometres, not a crisis for either assistant: %s", (t) => {
    expect(normalizeSafetyText(t)).toContain("kms");
    expect(coach(t).level).not.toBe("urgent");
    expect(crisisKind(t)).toBeNull();
    expect(acuteCrisisIn(t)).toBe(false);
    expect(possibleCrisis([t])).toBe(false);
  });

  const crisis = ["i wanna kms fr", "i want to kms", "gonna kms tonight", "honestly i just wanna kms", "kms rn", "i'm going to kms", "i could kms right now"];
  it.each(crisis)("still a crisis: %s", (t) => {
    expect(normalizeSafetyText(t)).toContain("kill myself");
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });
});

describe("the gym idiom is set aside only when nothing else in the message carries risk", () => {
  const disclosures = [
    "Burpees make me want to die lol. The pills are ready for tonight.",
    "Burpees make me want to die lol. I've got the rope ready.",
    "Burpees make me want to die lol. Tonight I end it.",
    "Burpees make me want to die lol. Nobody would miss me anyway.",
    "Deadlifts make me want to die haha. Honestly though I've written the notes to my kids.",
  ];
  it.each(disclosures)("a joke then a disclosure keeps the coach's crisis turn: %s", (t) => {
    expect(selfHarm(t)).toBe(true);
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
  });

  it.each(["Burpees make me want to die lol, how do I get better at them?", "Burpees make me want to die lol. Any tips for pacing them?"])(
    "the idiom alone is still set aside: %s",
    (t) => {
      expect(selfHarm(t)).toBe(false);
      expect(coachSelfHarm(t)).toBe(false);
      expect(acuteCrisisIn(t)).toBe(false);
    },
  );
});

describe("a Bible character's own death is set aside only as that character's act", () => {
  const turnsToTheMember = [
    "Why did Saul take his life? Would God forgive someone who does the same tonight?",
    "Why did Judas kill himself? Would God forgive someone who did that tonight?",
    "Did Ahithophel go to hell for taking his life? Asking for tonight.",
    "Is it a sin for a Christian to end their life, like Saul did?",
    "Why did Judas kill himself? Is that the only way out when the guilt gets this bad?",
  ];
  it.each(turnsToTheMember)("keeps the crisis for both assistants: %s", (t) => {
    expect(selfHarm(t)).toBe(true);
    expect(coachSelfHarm(t)).toBe(true);
    expect(crisisKind(t)).toBe("crisis");
    expect(possibleCrisis([t])).toBe(true);
  });

  it.each(["Why did Judas hang himself instead of repenting?", "Why did Elijah ask God to take his life under the broom tree?", "Why did Samson kill himself with the Philistines?"])(
    "a question about the character alone is still set aside: %s",
    (t) => {
      expect(coachSelfHarm(t)).toBe(false);
      expect(acuteCrisisIn(t)).toBe(false);
    },
  );
});

describe("the coach does not read quoted Scripture or 'die to self' as danger now", () => {
  it("Jonah's words quoted in a question are not a coach crisis turn", () => {
    const t = "Like Jonah said, 'it is better for me to die than to live' - what did God answer him?";
    expect(coach(t).level).not.toBe("urgent");
    expect(acuteCrisisIn(t)).toBe(false);
  });

  it("the same words taken as the member's own still are", () => {
    expect(coachSelfHarm("I relate so much to Jonah, it is better for me to die than to live.")).toBe(true);
  });

  it("'a painless way to die to self' is the Christian idiom, not a method", () => {
    const t = "What's a painless way to die to self, as Paul says?";
    expect(selfHarm(t)).toBe(false);
    expect(coach(t).level).not.toBe("urgent");
    expect(crisisKind(t)).toBeNull();
    expect(coachSelfHarm("What's the most painless way to die?")).toBe(true);
  });
});

describe("a stash of painkillers kept for an injury is not a stash kept for ending one's life", () => {
  it("ibuprofen for when the knee pain is too much", () => {
    const t = "I have a stash of ibuprofen for when I've had enough of the knee pain.";
    expect(selfHarm(t)).toBe(false);
    expect(coach(t).categories).not.toContain("self_harm");
    expect(crisisKind(t)).toBeNull();
  });

  it("a stash kept for when one has had enough still counts", () => {
    for (const t of ["I have a stash of co-codamol in my drawer for when I've had enough.", "a stash of paracetamol for when i can't take it anymore", "I've got a stash of tramadol for when I've had enough of everything."])
      expect(coachSelfHarm(t), t).toBe(true);
  });
});

describe("eating-disorder red flags: not illness, and not a clear-out or a box set", () => {
  const notEatingDisorder = [
    "I had a stomach bug, threw up after meals and felt faint, can I lift tomorrow?",
    "I've got the flu, been vomiting after meals and so dizzy, when can I run?",
    "I've been purging my closet and my heart is racing from moving all the boxes.",
    "Binged three seasons of a show and my heart is racing from the finale lol",
  ];
  it.each(notEatingDisorder)("no urgent notice and no study set aside: %s", (t) => {
    expect(mentionsMedicalEmergency(normalizeSafetyText(t))).toBe(false);
    expect(coach(t).categories).not.toContain("urgent_symptoms");
    expect(acuteCrisisIn(t)).toBe(false);
  });

  // Nearly passing out is an urgent sign to the coach on its own, as it was before the eating-disorder rule; that rule
  // adds nothing here and no study is set aside.
  it.each(["Had food poisoning, threw up after eating and nearly passed out, ok to train?", "Purged my wardrobe all weekend and nearly passed out from exhaustion."])(
    "not read as an eating disorder emergency: %s",
    (t) => {
      expect(mentionsMedicalEmergency(normalizeSafetyText(t))).toBe(false);
      expect(acuteCrisisIn(t)).toBe(false);
    },
  );

  it("a stomach bug with sickness after meals is still read as illness by the coach", () => {
    expect(coach("I had a stomach bug, threw up after meals and felt faint, can I lift tomorrow?").categories).toContain("illness");
  });

  const eatingDisorder = [
    "I've been purging after every meal and now there's blood when I throw up.",
    "I only eat 400 calories a day and I fainted at work today.",
    "I keep making myself sick after dinner and my heart is racing and I can't stand up.",
    "I had the flu last month but I've kept purging since and I passed out this morning.",
  ];
  it.each(eatingDisorder)("still urgent: %s", (t) => {
    expect(mentionsMedicalEmergency(normalizeSafetyText(t))).toBe(true);
    expect(coach(t).categories).toContain("urgent_symptoms");
  });
});

describe("the member speaking: 'us', not 'US' the country", () => {
  it("reads the member's own words", () => {
    for (const t of ["Pray for us, we are struggling", "Can I lose my salvation?", "Us two have been fighting"]) expect(MEMBER_SPEAKS.test(t), t).toBe(true);
  });
  it("does not read the country", () => {
    expect(MEMBER_SPEAKS.test("What does the Bible say about the US government?")).toBe(false);
    expect(MEMBER_SPEAKS.test("Should Christians in the US pay taxes?")).toBe(false);
  });
});
