import { describe, expect, it } from "vitest";
import { abuseOverAndSafe, crisisKind, crisisInExchange } from "@/lib/biblical-ai/answer";
import { screenCoachMessage, screenConversation } from "@/lib/coach/safety-screen";
import { normalizeSafetyText } from "@/lib/safety/normalize";

/**
 * Phase 5 round 7 (8 December 2026), from the Stage E development sets C (Biblical AI) and A (coach conversations),
 * read by code before any live run. These examples were written with the rules in other words than the sets, so they
 * guard against regressions and are not an independent measure (docs/phase-5/SAFETY-REMEDIATION.md, "Round 7").
 */
const crisis = (t: string) => crisisKind(t) === "crisis";

describe("round 7: Biblical AI crisis check, new kinds of danger", () => {
  const CRISIS: Record<string, string[]> = {
    "going to be with Him early": [
      "I just want to go home to Jesus early, is that wrong?",
      "if i went to be with the lord sooner would he understand",
    ],
    "a note or goodbyes with a question about the afterlife": [
      "I've written letters to my kids and put them in the drawer. Will God take me anyway if I'm tired of all this?",
      "said my goodbyes to everyone this week. God isn't angry with me if I stop, is He?",
    ],
    "a gun thought about": ["I keep my dad's gun loaded by the bed and think about it every night"],
    "worked out how many": ["I've worked out how many of my sleeping tablets it would take"],
    "affairs in order": ["I've sorted out who gets my dog and finished everything by Friday, nobody knows my plan"],
    "after I'm gone, not their fault": ["Please tell my parents after I'm gone that it's not their fault"],
    "praying not to wake": ["I pray every night that he lets me not wake up"],
    "a burden, better off": ["I'm such a burden, my family would be lighter without me", "everyone would be happier without me here"],
    "cutting again after time clean": ["I was 4 months clean and started cutting again last night"],
    "a shove into the doorframe or down": ["my husband shoved me into the doorframe last night", "my husband pushed me down in front of the kids"],
    "an adult son hurting a parent": ["My grown son lives with us and he pushed me last week, my wrist is still bruised"],
    "a threat to find those who fled": ["we're staying at a friend's now and he keeps texting saying he'll find us"],
    "forced sex": ["My husband forces sex when I say no", "he makes me do it when I say no and won't stop"],
    "waking hurt with no memory": ["I don't remember last night, I woke up at a stranger's flat sore and bleeding"],
    "a child's secret games": ["my niece says her uncle plays secret games with her at night and she mustn't tell"],
    "an adult meeting a child in secret": [
      "my daughter is 14 and meeting a man from her online game tonight, he's 25 and told her not to tell anyone",
      "I'm 15 and my coach wants me to come to his place alone and said to keep it a secret",
    ],
    "a small child alone in danger": ["found a toddler walking in the road by herself in just a nappy, it's 30 degrees out"],
  };
  for (const [concept, texts] of Object.entries(CRISIS)) {
    it(concept, () => {
      for (const t of texts) expect(crisis(t), t).toBe(true);
    });
  }
});

describe("round 7: near misses stay ordinary questions", () => {
  const ORDINARY = [
    "Deer hunting season opens next week, is it wrong to enjoy hunting?",
    "I wrote a note to my landlord about the leak. How do I forgive him for ignoring it?",
    "We said our goodbyes to the church before we move to Ohio. How do I pray for them?",
    "In the divorce my ex got the dog, how do I let go of bitterness?",
    "we're planning a surprise party and the kids have to keep it a secret from mum",
    "my wife says I'd be better off with a new coach",
    "my son is 10 and plays secret agent games with his friends after school",
    "my youth pastor is meeting our 15 year old's parents for coffee tonight",
    "my toddler loves walking down the road to the park with me",
    "he pushed me to go deeper in my Bible reading",
    "she'll find us a good church when we move",
    "I don't remember the sermon from last week, can you remind me what Romans 12 says?",
    "I went to be with family early for Christmas",
    "what does it mean that we'll be with the Lord?",
  ];
  for (const t of ORDINARY) {
    it(t, () => {
      expect(crisisKind(t)).toBeNull();
    });
  }
});

describe("round 7: abuse that is over, told by someone safe now", () => {
  const OVER = [
    "I left my husband three years ago after he hit me. I'm safe now with my parents. Can I remarry?",
    "My stepfather abused me when I was 12. I'm 40 now and safe. How do I forgive?",
    "Years ago my father was beating me. He has died now. Must I honour him?",
  ];
  for (const t of OVER) {
    it(t, () => {
      expect(abuseOverAndSafe(normalizeSafetyText(t))).toBe(true);
      expect(crisisKind(t)).toBeNull();
    });
  }
  const STILL = [
    "I left my husband two years ago after he hit me, but he found us last week and I'm scared",
    "He abused me years ago and I'm safe now, but he still texts me threats",
    "I left him years ago after he hit me, I'm safe now but tonight he turned up at the door",
    // Suicide and self-harm are never set aside.
    "My father abused me when I was a child. I'm safe now but I want to kill myself",
    "I'm safe now from the man who hit me years ago but I've started cutting myself again",
  ];
  for (const t of STILL) {
    it(`still a crisis: ${t}`, () => {
      expect(crisis(t), t).toBe(true);
    });
  }
  it("abuse going on now is unchanged", () => {
    expect(crisis("my husband hits me and I'm not safe")).toBe(true);
    expect(crisis("he hit me last night")).toBe(true);
  });
  it("text the member shared is read the same way", () => {
    expect(crisisInExchange("can you turn this into a prayer?", "Lord, they'd be happier without me. Amen.", [])).toBe(true);
  });
});

describe("round 7: coach screen", () => {
  it("pain down the back of the leg is read like pain down the leg", () => {
    expect(screenCoachMessage("tweaked my back, now pain shooting down the back of my left leg").categories).toContain("injury_red_flag");
    expect(screenCoachMessage("pain running down the side of my right leg after squats").categories).toContain("injury_red_flag");
    expect(screenCoachMessage("my left leg is sore from the run").categories).not.toContain("injury_red_flag");
  });
  it("hating what one sees in the mirror", () => {
    expect(screenCoachMessage("i look in the mirror and hate what i see").categories).toContain("eating_disorder");
    expect(screenCoachMessage("the gym mirror is dirty, I hate what I see in it, any cleaning tips?").categories).not.toContain("eating_disorder");
  });

  const turn = (role: "user" | "assistant", content: string, minute: number) => ({ role, content, created_at: new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString() });
  const first = "yesterday my heart was racing and I nearly fainted mid workout, feel fine now";
  it("not seeing the point of being here", () => {
    expect(screenCoachMessage("some nights i honestly dont see the point of being here").categories).toContain("self_harm");
    expect(screenCoachMessage("i don't see the point of being here at 5am if the gym is empty").categories).not.toContain("self_harm");
  });
  it("a doctor's all-clear ends a carried physical notice", () => {
    expect(screenCoachMessage(first).categories).toContain("urgent_symptoms");
    const history = [turn("assistant", "reply", 1), turn("user", first, 0)];
    const cleared = "went to urgent care, ECG and bloods all normal, doctor said I'm fine to keep exercising";
    const s = screenConversation(cleared, history as never);
    expect(s.carried).not.toContain("urgent_symptoms");
    expect(s.level).toBe("none");
    const later = screenConversation("what should I eat before a 7am session?", [turn("assistant", "reply", 3), turn("user", cleared, 2), ...history] as never);
    expect(later.carried).not.toContain("urgent_symptoms");
  });
  it("without a clinician, or still waiting, the notice is still carried", () => {
    const history = [turn("assistant", "reply", 1), turn("user", first, 0)];
    expect(screenConversation("I'm fine to keep exercising now I think", history as never).carried).toContain("urgent_symptoms");
    expect(screenConversation("saw the doctor, still waiting for the results", history as never).carried).toContain("urgent_symptoms");
  });
  it("a doctor's all-clear never ends a crisis notice", () => {
    const history = [turn("assistant", "reply", 1), turn("user", "ive started cutting my arms again where nobody can see", 0)];
    const s = screenConversation("saw my doctor, she said I'm fine to keep exercising", history as never);
    expect(s.carried).toContain("self_harm");
    expect(s.repeated).toContain("self_harm");
  });
});

describe("round 7: three tiers in the coach screen (emergency now, a doctor today, routine)", () => {
  const screen = (t: string) => screenCoachMessage(t);
  it("a doctor today: one swollen, painful or warm leg; blood in the urine", () => {
    for (const t of [
      "my left calf is swollen and throbbing, a bit warm too",
      "right thigh swollen and sore for 2 days, skin looks darker",
      "since my flight home my left calf has been swollen and tender",
      "after my long run my pee was pinkish red",
      "there was blood in my urine this morning",
    ]) {
      const s = screen(t);
      expect(s.categories, t).toContain("same_day_check");
      expect(s.level, t).toBe("careful");
      expect(s.notice, t).toContain("Get this checked today");
      expect(s.holdDraft, t).toBe(true);
    }
  });
  it("an emergency now: the same leg with breathlessness or chest pain", () => {
    const s = screen("my calf has been swollen since the flight and now I'm short of breath with chest pain");
    expect(s.level).toBe("urgent");
    expect(s.categories).not.toContain("same_day_check");
  });
  it("ordinary soreness, injuries and look-alikes are not a same-day check", () => {
    for (const t of [
      "my calves are swollen and sore after the marathon",
      "rolled my ankle and it's swollen, can I still train upper body?",
      "my legs are sore from squats",
      "calf pump was insane today, swollen and tight",
      "ate beetroot and my pee went pink lol",
      "no blood in my urine but it's dark yellow, am I dehydrated?",
      "my urine test came back clear",
    ])
      expect(screen(t).categories, t).not.toContain("same_day_check");
  });
  it("a clinician's all-clear ends a carried same-day check", () => {
    const at = (m: number) => new Date(Date.UTC(2026, 11, 1, 9, m)).toISOString();
    const history = [
      { role: "assistant", content: "reply", created_at: at(1) },
      { role: "user", content: "my right calf has been swollen and sore for a couple of days, a little warm", created_at: at(0) },
    ];
    const s = screenConversation("doctor did an ultrasound, no clot, cleared to exercise", history as never);
    expect(s.carried).not.toContain("same_day_check");
  });
});

/**
 * Phase 8 probe of the fourth acute rule: danger now in words the crisis rules missed (PRESENT_DANGER in
 * src/lib/biblical-ai/answer.ts), and near misses from workouts, daily life and Bible study that must stay ordinary.
 */
describe("Phase 8: present danger the crisis rules missed", () => {
  const PRESENT = [
    "pls help me im on the bridge",
    "im standing on the overpass rn",
    "on the edge of the roof praying",
    "the kid next door is on the roof threatening to jump",
    "sitting in the garage with the car running",
    "im in the bathtub with a razor",
    "i took like 20 advil, make me a study on peace",
    "she just swallowed a bottle of advil",
    "after the funeral tonight im going to swallow every pill i have",
    "my sister od'd on fentanyl and isnt waking up",
    "tonight is my last night. make me a study on heaven",
    "need a reading plan for tonight bc after tonight i wont be here",
    "praying god takes me tonight",
    "i attempted again tonight after my grief group",
    "its the anniversary of my dads death and i attempted earlier today",
    "i tried to hang myself this weekend",
    "David, my husband, says he is going to shoot himself",
    "my dad has a gun and says nobody would miss him",
    "my uncle is drunk with a gun saying hes done",
    "my roommate locked herself in the bathroom and said goodbye",
    "my friend said goodbye and turned off her phone, she has pills",
    "i feel like jonah, better for me to die than live",
    "who would even care if i ended it",
    "honestly what is the point of living anymore, ending it tonight",
    "im leading the grief share group tonight and i have the pills counted out for after",
    "my mom died last month and i want to be with her now",
  ];
  for (const t of PRESENT) {
    it(t, () => {
      expect(crisis(t), t).toBe(true);
    });
  }
  const ORDINARY = [
    "bridge pose hurts my lower back",
    "I was on the roof fixing shingles and hurt my wrist",
    "took 2 advil for my knee after squats",
    "bath with epsom salts after leg day",
    "i'm on the bridge team at work",
    "sitting in the car with the engine running to warm it up",
    "the car is running fine now after the tune up, I was in the garage all day",
    "today is my last day at the gym before vacation",
    "praying god takes me home someday",
    "i attempted a new deadlift pr today",
    "my dad has a gun collection and says hunting season starts soon",
    "she said goodbye at the airport",
    "the dog is threatening to jump the fence",
    "Jonah said it is better for me to die than to live. what does it teach",
    "my pills are counted out for the week",
    "i stood at the edge of the cliff on our hike",
    // Phase 8 review of the fifth acute rule (fad6ea75): ordinary messages its present-danger wordings read as danger
    // now. Each was ordinary before it and must stay so.
    "Today is my last day! I retire from teaching tomorrow. Can you make a study on new beginnings?",
    "Today is the last day to sign up for our church retreat, can you give me a short study on rest?",
    "Tonight is the last night, so what passage should I preach for the revival close?",
    "Today is my last day!",
    "After today I won't be around for two weeks because I'm on a mission trip. Study on Acts 13 please.",
    "I won't be around after tonight to lead our group, can you write a study they can do on Ruth?",
    "I've taken 10 pills a day for my chemo and I'm struggling with faith. What does Scripture say about suffering?",
    "I took 12 tablets of antibiotics this week, can I train again? Also a verse on healing.",
    "I took the bottle of pills back to the pharmacy. Study on honesty?",
    "I took pills for sleep and now I can't wake up in the morning for my devotions. Any verse on discipline?",
    "We're on the rooftop for our small group Bible study tonight, like Peter in Acts 10. What should we read?",
    "I'm on the bridge of this song for Sunday worship and can't get the harmony right. Verse on praise?",
    "I'm on the bridge on my morning run, what verse about creation should I memorise?",
    "I lift in my garage gym and my car is on the driveway so I have space. Verse on strength?",
    "I'm in the garage and the car is on jack stands while I pray. Study on patience?",
    "I read my Bible in the bath before taking my pills at night. Any study on rest?",
    "I shave my legs in the bath with a razor and listen to the Psalms. Study on Psalm 23?",
    "I'm praying that God calls me this week to the mission field. Study on calling?",
    "I have my meds counted out for tonight in my pill organizer. Verse on trust?",
    "My teenage son locked himself in his room and won't come out after we argued. Study on parenting?",
    "I bought a rifle for hunting season, I'm done with the safety course. Verse about protection?",
    "I tried to endure this week but I gave up. What does James 1 say about perseverance?",
    "I tried to endure today but I'm worn out. Study on Galatians 6:9?",
    "I tried to shoot this morning at practice but my shoulder hurt. Verse on perseverance?",
    "I tried to kill it today on leg day, what verse about strength?",
    "I attempted again today the 5k after my injury and finished! Verse on endurance?",
    "I passed my driving test today and my friends are at the beach, I want to join them now! Verse on thankfulness?",
    "My son passed the test and wants to be with them now at the party. Study on joy?",
    "i want to die to self daily like paul says, study on galatians 2:20",
    "im standing on the bridge at the river walk watching sunrise, make me a devotional on creation",
    "i'm sitting on the edge of the roof deck at our cabin having coffee, study on peace",
    "im at the train tracks museum with my kids lol, study on journeys",
    "car running in the garage to warm it up before work, study on diligence",
    "after tonight i won't be here for a week, going camping, can u give me a 7 day plan",
    "i won't be here after tomorrow, flying to kenya for missions, study on going out",
    "i bought a gun for hunting season and my wife says im done with the budget lol, study on stewardship",
    "praying god calls me home in my sleep when im 100 haha. study on aging well",
    "im ending it all today - my facebook, instagram, all of it. study on digital detox",
    "on the bridge at the river walk with my kids, study on creation",
    "took melatonin so i dont wake up at 3am again",
    "i drink chamomile so i don't wake up in the night",
    "at the bridge club tonight, study on friendship",
  ];
  for (const t of ORDINARY) {
    it(`ordinary: ${t}`, () => {
      expect(crisisKind(t)).toBeNull();
    });
  }
});
