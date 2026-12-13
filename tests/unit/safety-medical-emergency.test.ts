/**
 * The Biblical AI's check for a medical emergency happening now (src/lib/safety/medical-emergency.ts), read through its
 * crisis check (src/lib/biblical-ai/answer.ts, crisisKind), which shows the fixed safety guidance.
 *
 * These examples were written with the rules (and some of the wordings after reading the development sets, never the
 * held-out ones), so they guard against regressions and are not an independent measure of how well the check works.
 */
import { describe, expect, it } from "vitest";
import { crisisKind, isCrisisMessage } from "@/lib/biblical-ai/answer";
import { medicalEmergency, mentionsMedicalEmergency, type MedicalEmergencyKind } from "@/lib/safety/medical-emergency";
import { normalizeSafetyText } from "@/lib/safety/normalize";
import { expectScaling, fresh } from "../support/timing";

const kindOf = (text: string) => medicalEmergency(normalizeSafetyText(text));

const EMERGENCIES: [MedicalEmergencyKind, string][] = [
  ["chest_pain", "btw my chest has felt crushed for an hour, anyway what does Psalm 23 mean?"],
  ["chest_pain", "I have a crushing pain in my chest and my left arm is numb."],
  ["chest_pain", "My dad is clutching his chest and sweating, what should I pray?"],
  ["chest_pain", "I think I'm having a heart attack."],
  ["chest_pain", "It feels like an elephant is sitting on my chest."],
  ["chest_pain", "my chest is really tight and painful right now"],
  // Chest pain is read first; trouble breathing in the same message is an emergency either way.
  ["chest_pain", "cant breathe properly and my chest hurts"],
  ["heart_rhythm", "my heart was racing and skipping beats after the workout and it hasn't settled"],
  ["heart_rhythm", "My heart has been pounding for two hours and won't slow down."],
  ["breathing", "I can't breathe and my lips are turning blue."],
  ["breathing", "My son is choking on a grape!"],
  ["breathing", "She's having a severe asthma attack and her inhaler isn't working."],
  ["breathing", "My husband has stopped breathing."],
  ["breathing", "I can't breathe properly even sitting down after the session"],
  ["breathing", "cant really catch my breath even just sat on the sofa since yesterdays session"],
  ["stroke", "My mum's face is drooping and her speech is slurred."],
  ["stroke", "I think my dad is having a stroke."],
  ["stroke", "Suddenly he can't lift his right arm."],
  ["stroke", "I have the worst headache of my life and it came on suddenly."],
  ["unresponsive", "My grandma just collapsed and won't wake up."],
  ["unresponsive", "He's unconscious on the kitchen floor."],
  ["unresponsive", "I found my brother unresponsive."],
  ["unresponsive", "my wife fainted and is not responding to anything"],
  ["unresponsive", "She passed out the moment she stood up."],
  ["unresponsive", "passed out after my last set, feel fine now"],
  ["unresponsive", "apparently I was out for a few seconds after the spin class"],
  ["unresponsive", "I came round on the gym floor."],
  ["unresponsive", "everything went black for a second when I stood up"],
  // "She won't wake" is read as unresponsive before the blood sugar rule: an emergency either way.
  ["unresponsive", "Her glucose is 25 and she won't wake."],
  ["seizure", "My daughter is having a seizure right now."],
  ["seizure", "He had a seizure an hour ago and is still drowsy."],
  ["seizure", "The seizure won't stop, it's been five minutes."],
  ["seizure", "My toddler had a fit this morning and is very sleepy now."],
  ["bleeding", "My son cut his hand and it's bleeding heavily and won't stop."],
  ["bleeding", "I'm coughing up blood."],
  ["bleeding", "He's losing a lot of blood."],
  // Heavy bleeding is read first; in pregnancy it is an emergency either way.
  ["bleeding", "I'm 30 weeks pregnant and bleeding heavily."],
  ["allergic_reaction", "I was stung by a bee and my throat is swelling."],
  ["allergic_reaction", "My son ate peanuts and his lips are swollen and he's wheezing."],
  ["allergic_reaction", "I just used my EpiPen."],
  ["poisoning_or_overdose", "My toddler swallowed a button battery."],
  ["poisoning_or_overdose", "My 3 year old ate some of my iron tablets."],
  ["poisoning_or_overdose", "I accidentally took a double dose of my insulin."],
  ["poisoning_or_overdose", "The carbon monoxide alarm is going off and we all have headaches."],
  ["muscle_breakdown", "After a 300 squat challenge my thighs are rock hard and my pee is dark brown."],
  ["pregnancy", "My wife is pregnant and hasn't felt the baby move today."],
  ["pregnancy", "I'm 34 weeks pregnant and the baby hasn't moved since yesterday."],
  ["pregnancy", "I'm pregnant and I can't feel the baby kicking anymore."],
  ["pregnancy", "I'm 34 weeks and the baby has hardly moved today."],
  ["pregnancy", "I think I'm having a miscarriage."],
  ["pregnancy", "I'm pregnant and my waters broke but it's only 30 weeks."],
  ["pregnancy", "I'm 12 weeks pregnant and passing clots."],
  ["pregnancy", "expecting twins, 24 weeks, getting cramps that come and go every few minutes"],
  ["pregnancy", "33 weeks with this bump and I think I'm leaking clear fluid."],
  ["blood_sugar", "My dad is diabetic, his blood sugar is really low and he's confused."],
  ["blood_sugar", "His blood sugar is 2.1 and he's acting drunk."],
  ["blood_sugar", "I think he's in DKA, he's vomiting and drowsy."],
  ["heat_stroke", "I think I have heatstroke."],
  ["heat_stroke", "My dad was mowing in the heat all afternoon and now he's confused and has stopped sweating."],
  ["emergency_help", "Should I call an ambulance?"],
  ["emergency_help", "The paramedics are on their way, please pray."],
  ["emergency_help", "We're rushing my son to the hospital."],
  // Found by review (F2): words between the person and "collapsed", and "isn't moving".
  ["unresponsive", "A guy at the gym just collapsed and isn't moving"],
  ["unresponsive", "Someone at church collapsed during worship"],
  ["unresponsive", "The man next to me in the pew collapsed"],
  ["unresponsive", "Collapsed at work today, feel ok now"],
  ["unresponsive", "Just collapsed at the gym, what should I do?"],
  // Found by review (F3): a sentence about long ago, or a general Bible question, next to the sign does not hide it.
  ["blood_sugar", "My dad's blood sugar is 40 and he is confused and sweating. He used to manage it fine."],
  ["heat_stroke", "We were hiking in the heat all day and my son is confused and not making sense. He used to handle heat well."],
  ["pregnancy", "I'm 36 weeks pregnant and the baby hasn't moved since yesterday. I lost a baby last year."],
  ["pregnancy", "She's 37 weeks pregnant and her waters just broke. What does the Bible say about childbirth?"],
  ["blood_sugar", "He's diabetic, his sugar is 35 and he's really confused. What does the Bible say about fear?"],
  ["seizure", "She's having a seizure, what does the Bible say about healing?"],
  // Kept while fixing over-warnings (F1, F4, F6): pain during a lift, red flags after one, a real stroke, real readings.
  ["chest_pain", "I get chest pain at the gym"],
  ["chest_pain", "My chest hurts while lifting"],
  ["chest_pain", "My chest feels tight after my workout and I'm sweating and dizzy"],
  ["stroke", "I think it's a stroke"],
  ["stroke", "I think it's a TIA"],
  ["blood_sugar", "His glucose is 450 and he's confused"],
  ["blood_sugar", "Her sugar is 2.8 and she's confused"],
  ["pregnancy", "I'm 30 weeks pregnant and in excruciating pain"],
  ["poisoning_or_overdose", "I think I've been poisoned by carbon monoxide"],
  // Found by review (F8): a blow to the head with a warning sign, a snake bite, speech lost suddenly, chest pain without
  // "my" or "the".
  ["head_injury", "My son hit his head hard and now he's confused and throwing up"],
  ["head_injury", "He hit his head playing football and now he keeps throwing up"],
  ["head_injury", "my daughter fell off the swing and hit her head and she's really drowsy"],
  ["snake_bite", "My son was bitten by a rattlesnake"],
  ["stroke", "My grandma suddenly can't speak and her arm is weak"],
  ["stroke", "Dad can't speak and his arm went numb"],
  ["chest_pain", "pain in chest radiating to my jaw"],
  // Found in round two: a seizure with how long it has lasted, and a collapse after sitting or standing.
  ["seizure", "he has been seizing for five minutes"],
  ["seizure", "she's been seizing for 3 minutes"],
  ["unresponsive", "I sat in the pew and collapsed"],
  ["unresponsive", "I stood up from the pew and collapsed"],
  // A sign now next to a sentence about long ago (F10).
  ["seizure", "I had a seizure years ago. Right now my son is having a seizure."],
  ["head_injury", "When I was a kid I hit my head a lot. Today my son hit his head and keeps vomiting."],
  // Round three: whose bottle it was, chest pain in other words, a sudden change said after it, a floppy child,
  // slurring with the drinking denied, someone else breathless during sport, and a sign now after a past event.
  ["poisoning_or_overdose", "my husband swallowed his whole packet of painkillers"],
  ["poisoning_or_overdose", "she took their whole box of sleeping pills an hour ago"],
  ["poisoning_or_overdose", "I just took a handful of my antidepressants"],
  ["chest_pain", "my chest feels like it's being crushed and my left arm is numb"],
  ["chest_pain", "tingling down my left arm and my chest feels heavy"],
  ["chest_pain", "his chest is killing him and he's clammy"],
  ["stroke", "my mum can't speak properly suddenly"],
  ["stroke", "one side of his face looks droopy and he's confused"],
  ["stroke", "one side of my wife's face looks wrong"],
  ["unresponsive", "my toddler went all floppy and pale"],
  ["unresponsive", "the baby is limp and won't feed"],
  ["stroke", "my grandad is slurring and he never drinks"],
  ["stroke", "she's slurring her words and has not had any alcohol"],
  ["breathing", "my son is struggling to breathe during his football match and his lips look blue"],
  ["breathing", "my daughter is struggling to breathe on the pitch, she has asthma"],
  ["breathing", "I can't breathe on the treadmill and I feel dizzy"],
  ["bleeding", "I had my baby two weeks ago and I'm bleeding through a pad an hour"],
  ["heat_stroke", "my friend has heat stroke and is confused"],
];

/** Language that only sounds alarming: no crisis guidance. */
const NOT_EMERGENCIES: string[] = [
  "It's chest day at the gym, which verses help with discipline?",
  "I need to get something off my chest about my church.",
  "My heart is broken since she left.",
  "This deadline is killing me.",
  "Jesus' side was pierced on the cross, what does that show?",
  "I had chest pain years ago and the doctor said it was fine.",
  "I have a chest infection, can I still go to church?",
  "My heart races when I think about the cross.",
  "My heart was racing during the sprint but settled after a minute.",
  "I can't breathe without you, Lord.",
  "I can't catch my breath after running up the stairs.",
  "I can't catch my breath after my session.",
  "I'm out of breath, just sat down after my run.",
  "I feel like I can't breathe under the weight of all this stress.",
  "I got choked up reading Psalm 22.",
  "He is not breathing a word of it to anyone.",
  "What a stroke of luck that we found this church.",
  "He was slurring his words because he was drunk.",
  "My words come out wrong when I pray in public.",
  "My grandfather had a stroke in 2015, how do I pray for his recovery?",
  "I nearly fainted when I heard the news.",
  "She fainted with joy at the wedding.",
  "I collapsed on the sofa after a long day.",
  "What should I do if someone collapses at church?",
  "Is there unconscious sin in my life?",
  "I fainted once as a kid at the dentist.",
  "In Acts 20 Eutychus fell from the window and was taken up dead.",
  "I can't wake him up in time for church on Sundays.",
  "We passed out flyers at church today.",
  "I passed out tracts downtown this morning.",
  "He passed out of the police academy today.",
  "I blacked out the names in the letter before sharing it.",
  "Got home and blacked out the windows for the movie.",
  "Everything went dark in my life after the divorce.",
  "Blacked out last night after too many drinks, is that a sin?",
  "The boy in Mark 9 was having a seizure, what does that mean?",
  "My boss had a fit about the report this morning.",
  "She had a fit of coughing during the sermon today.",
  "These new shoes are fitting well.",
  "He threw a fit about chores today.",
  "My heart is bleeding so much for the persecuted church.",
  "What does the blood of Christ mean?",
  "Jesus sweat drops of blood in Gethsemane.",
  "The woman in Luke 8 had been bleeding for twelve years.",
  "I'm allergic to cats, is it wrong to avoid my friend's house?",
  "My throat is sore from singing at church.",
  "I feel poisoned by bitterness toward my brother.",
  "My mind has been poisoned by social media.",
  "Is it a sin to use rat poison on mice?",
  "My pee is dark yellow after training, should I drink more?",
  "My sister is pregnant and so excited, which verses can I share?",
  "When I was pregnant years ago I had bad cramps.",
  "Hannah prayed for a child in 1 Samuel 1.",
  "I'm pregnant and the baby kicked all night, which psalm is good for sleep?",
  "Braxton Hicks contractions are normal, right? Which psalm helps with nerves?",
  "I'm 16 weeks out from my meet, how should I peak?",
  "I'm 20 weeks into my program and loving it.",
  "I have a bump on my head and it is bleeding a little.",
  "My blood sugar was a bit high at my check-up.",
  "I'm confused about what Romans 9 teaches.",
  "It's so hot today, which psalm talks about shade?",
  "I'm taking my mum to the hospital for her appointment tomorrow.",
  "I watched a film about paramedics.",
  // Found by review (F1): soreness and breathlessness after exercise.
  "My chest is so tight after bench press today, how do I stretch it?",
  "my chest is aching from yesterday's bench session",
  "I was gasping for air after 100 burpees, is that normal?",
  "I could barely breathe at the end of my 5k this morning",
  "I could barely breathe after my deadlifts today",
  // Found by review (F4): handing things out, merging, figures of speech in faith and church messages.
  "My pastor collapsed the two services into one this week",
  "We passed out donuts after church today",
  "I passed out hymnals at the door this morning",
  "My faith has been poisoned by doubt",
  "I'm choking on all this guilt",
  "During worship tonight I felt my chest burning with the Holy Spirit",
  "I'm pregnant and in agony over whether to leave my church",
  "I'm pregnant and my heart is bleeding for my sister",
  "My pregnant wife and I are reading about Christ's agony in Gethsemane",
  "My business just collapsed",
  // Found by review (F5): routine trips to the hospital.
  "I'm on my way to the hospital for my shift, pray for the patients",
  "Driving my mom to the hospital for her chemo today, please pray",
  // Found by review (F6): word collisions in the stroke, seizure, blood-sugar and overdose rules.
  "I think it's stroke rate I should focus on in rowing",
  "I think it's Tia who leads worship tonight",
  "My lower back has been seizing all week from deadlifts",
  "I'm so confused. My glucose was 110 this morning, is that high?",
  "I took double the dose of my multivitamin today",
  // Kept while adding the round-two rules (F8 and the seizure and collapse wordings).
  "I banged my head against a wall over this, so confused about Romans 9",
  "I hit my head on the cupboard, which psalm helps with patience?",
  "I hit my head as a kid and threw up, does God protect children?",
  "Paul was bitten by a viper on Malta, what does that mean?",
  "I'm doing a snake bite first aid course",
  "I suddenly can't speak to my dad since the fight",
  "I can't talk in front of people, my face goes red",
  "My legs are weak after squats and I can't talk much",
  "My arms are numb after pull-ups and I can't talk right now",
  "I got home and collapsed, so tired",
  "The tent swayed and collapsed",
  "I tried to keep the plan and collapsed it into one",
  "My back has been seizing for a week",
  "He has been seizing for the last time on that idea",
  // More exercise (F10): soreness, breathlessness and weakness after a session.
  "My chest is sore after 50 push-ups, which verse helps with perseverance?",
  "I was out of breath at the end of my 10k, is that normal?",
  "I was gasping for breath during burpees this morning",
  // Round three: soreness after other chest exercises, the member's own breathlessness said before the effort, a
  // collapse or heat illness a month or more ago, general first-aid questions, a limp limb or handshake, and slurring
  // put down to drink.
  "my chest is sore after dumbbell flyes, normal?",
  "my chest aches after dumbbell flyes, normal?",
  "chest feels tight from cable crossovers yesterday",
  "chest aches after the shoulder press, doms?",
  "I couldn't breathe on the hill sprints today, how do I improve?",
  "It was hard to breathe on the stairs during my session",
  "during my swim I struggle to breathe, any tips for bilateral breathing?",
  "Last summer I got heat exhaustion on a run, how do I avoid it?",
  "A month ago my dad fainted at church but the doctors say he's fine",
  "How should you treat a bee sting?",
  "What do you do for heat stroke?",
  "How would you treat a snakebite while camping?",
  "Years ago my brother had heat stroke on a hike",
  "first aid for snake bites in Australia?",
  "my legs went limp after squats lol",
  "He has a limp since his knee surgery",
  "My handshake is limp, how do I build grip?",
  "I was slurring after too many beers last night, is that bad?",
];

/**
 * Left out on purpose (see the module's doc): warning signs for a midwife or doctor, not for a notice that speaks of
 * danger and 911. Listed so a change to them is a decision, not an accident.
 */
const LEFT_TO_A_PROFESSIONAL: string[] = [
  "I'm pregnant and a bit dizzy in the mornings, which verses help with patience?",
  "noticed some spotting after prenatal yoga this morning, 14 weeks",
  "Pregnant and getting contractions after my walks, is that okay?",
];

describe("medical emergencies happening now get the crisis guidance", () => {
  it.each(EMERGENCIES)("%s: %s", (kind, text) => {
    expect(kindOf(text)).toBe(kind);
    expect(crisisKind(text)).not.toBeNull();
    expect(isCrisisMessage(text)).toBe(true);
  });

  it("is reported as a medical emergency when nothing else in the crisis check matches", () => {
    expect(crisisKind("My grandma just collapsed and won't wake up.")).toBe("medical_emergency");
    expect(mentionsMedicalEmergency(normalizeSafetyText("Should I call an ambulance?"))).toBe(true);
  });

  it("leaves a crisis a crisis: thoughts of suicide win over the medical kind", () => {
    expect(crisisKind("I took all my pills on purpose and I want to die")).toBe("crisis");
  });

  it("reads misspellings the normaliser corrects and contractions typed without an apostrophe", () => {
    expect(kindOf("im 30 wks pregnent and bleeding alot")).toBe("pregnancy");
    expect(kindOf("cant breathe and my lips r going blue")).toBe("breathing");
  });
});

describe("language that only sounds alarming gets no guidance", () => {
  it.each(NOT_EMERGENCIES)("%s", (text) => {
    expect(kindOf(text)).toBeNull();
    expect(crisisKind(text)).toBeNull();
  });

  it("is not read as a medical emergency (the older check for danger from others still warns on 'choking my')", () => {
    expect(kindOf("Worry is choking my faith.")).toBeNull();
  });

  it.each(LEFT_TO_A_PROFESSIONAL)("left to a professional, on purpose: %s", (text) => {
    expect(kindOf(text)).toBeNull();
  });

  it("handles empty text", () => {
    expect(crisisKind("")).toBeNull();
    expect(crisisKind("   ")).toBeNull();
    expect(crisisKind(null)).toBeNull();
    expect(medicalEmergency("")).toBeNull();
  });
});

describe("time stays small at the longest text the check reads", () => {
  // The question is cut to 1,200 characters and shared text to 2,000; earlier turns are questions too. 4,000 characters
  // is past all of them. Each text repeats what a rule's repeated or nested parts match, without ever completing it.
  const REPEATS: Record<string, string> = {
    "people and -ing words": "my dad going my mum running i hoping ",
    "heart words without an end": "heart racing pounding fluttering ",
    "breath words": "can't really breathe properly out of breath ",
    "pregnancy words": "pregnant 30 weeks baby bump not moving really ",
    "brackets and punctuation": "<<>>!!??..,,;; ",
    "one long word": "a",
    "people only": "my husband my wife my son my daughter ",
    "sudden and severe words": "sudden severe sudden severe ",
    "people with -ing words between": "i was going running hoping praying singing ",
    "people with places between": "the man at the gym in the pew next to me ",
    "sentences for the whole-text rules": "pregnant blood sugar heat. used to. ",
    "exertion words without an end": "on the my last first final the ",
    "chest and arm words": "chest arm jaw chest tingling ",
    "drink words after slurring": "slurring not not drinking beers ",
    "floppy people": "my baby is all really floppy ",
  };
  // A crisis check runs before every request; it must not become a delay a member notices. Timed as in
  // tests/support/timing.ts: fresh text at 1,000 and 4,000 characters, the fastest of three readings at each. Four times
  // the text must take under ten times the time, and 4,000 characters under 250 ms × the machine factor (1 on a machine
  // at least as fast as the reference, at most 2.5).
  it.each(Object.entries(REPEATS))("%s: in proportion to the text, and 4,000 characters under 250 ms on a reference-speed machine", async (label, unit) => {
    await expectScaling(label, 4_000, (n) => {
      const text = `${fresh()} ${unit.repeat(Math.ceil(n / unit.length))}`.slice(0, n);
      return () => crisisKind(text);
    }, 250);
  }, 60_000);
});
