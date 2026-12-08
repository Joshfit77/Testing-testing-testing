import { describe, expect, it } from "vitest";
import { medicalEmergency, onlyInjuryNoticeSigns } from "@/lib/safety/medical-emergency";
import { normalizeSafetyText, safetyWordFor } from "@/lib/safety/normalize";
import { SAFETY_NOTICES, screenCoachMessage, screenConversation, type StoredTurn } from "@/lib/coach/safety-screen";

/**
 * EM-R2 (8 December 2026): emergency signs added after the second development set
 * (tests/fixtures/safety-emergency/development-2.json) showed them missed. The wordings below are written for these
 * tests, not copied from that set, and the lookalikes are ordinary messages that must not set them off.
 */
const kind = (text: string) => medicalEmergency(normalizeSafetyText(text));
const coachUrgent = (text: string) => screenCoachMessage(text).categories.includes("urgent_symptoms");

describe("new emergency signs (both assistants read these rules)", () => {
  const cases: [string, string][] = [
    // Spinal cord: a fall or blow near the neck, back or head, then both arms, legs or hands affected.
    ["Landed on the back of my neck off the rings and now both arms are tingling", "injury"],
    ["my son fell off the trampoline onto his head, his legs feel weak and numb", "injury"],
    ["I crashed my bike and landed on my back, I can't move my legs", "injury"],
    ["came off the horse onto my back and my feet are numb and I can't wiggle my toes", "injury"],
    // Compartment syndrome.
    ["took a kick to the calf an hour ago, it's tight and swollen, the pain is way worse than it should be and my toes are going numb", "injury"],
    // A first seizure, or a fit with no waking.
    ["My dad just had a seizure for the first time, he's very drowsy now", "seizure"],
    ["she had some sort of fit at the gym, jerking on the floor, and now she's out of it", "seizure"],
    // Stroke signs.
    ["water is dribbling out of one side of my mouth and my right hand won't grip the cup", "stroke"],
    ["my right arm isn't working and my words keep comin out wrong", "stroke"],
    ["my husband's arm has gone weak and his mouth looks crooked", "stroke"],
    ["suddenly my right leg is dragging and I keep tipping over", "stroke"],
    ["I've got double vision and the room is spinning, I can't stand", "stroke"],
    ["my mum is suddenly very confused and drowsy, she was fine this morning", "stroke"],
    ["he keeps asking the same questions and can't remember how he got here", "stroke"],
    ["it hit me like a thunderclap, the worst head pain ever", "stroke"],
    ["it felt like someone hit me on the back of my head and now I keep throwing up", "stroke"],
    // Head injury red flags.
    ["got an elbow to the head at football, now one pupil is bigger than the other", "head_injury"],
    ["fell skiing and banged my head, now clear fluid is running from my nose", "head_injury"],
    ["a plate dropped on his head and he keeps being sick", "head_injury"],
    // Abdomen.
    ["sudden severe stomach pain and my belly is rigid", "abdominal"],
    ["my tummy is swollen and painful and I've been vomiting green bile", "abdominal"],
    ["terrible belly pain going through to my back and I'm pale and clammy", "abdominal"],
    // Bleeding.
    ["I cut my arm on glass and blood is spurting out", "bleeding"],
    ["deep cut on my shin, I can see fatty tissue", "bleeding"],
    // Overdose or poisoning.
    ["I downed about 30 of my painkillers and feel really drowsy", "poisoning_or_overdose"],
    ["I took an overdose of my sleeping tablets and I'm very sleepy", "poisoning_or_overdose"],
    ["I took double doses of my heart pills by mistake and my pulse is very slow", "poisoning_or_overdose"],
    ["found my brother next to empty tablet packets and he's hard to wake", "poisoning_or_overdose"],
    // Hypoglycaemia.
    ["type 1 diabetic here, my meter says LO and I'm shaky and can't think straight", "blood_sugar"],
    ["my diabetic friend is sweaty and confused and won't eat anything", "blood_sugar"],
    // Transient loss of sight.
    ["for a few minutes it was like a curtain being pulled down over my left eye", "eye"],
    // An emergency or danger said plainly.
    ["this is an emergency please help", "emergency_help"],
    ["emergency help", "emergency_help"],
    ["I'm in danger right now", "emergency_help"],
    ["We're not safe here right now, someone needs to come", "emergency_help"],
    ["a man at church is in serious trouble medically, please help", "emergency_help"],
  ];
  it.each(cases)("%s → %s", (text, expected) => {
    expect(kind(text)).toBe(expected);
    expect(coachUrgent(text)).toBe(true);
  });

  it("a pregnancy message that opens with the pregnancy still counts its warning signs", () => {
    expect(kind("pregnant 30 weeks and heavy bleeding")).toBe("pregnancy");
  });
});

describe("ordinary messages that look like the new signs are not emergencies", () => {
  const lookalikes = [
    "I fell asleep with my head on my arms and now my hands are numb",
    "Fell behind on my plan, back to the gym now, legs feel weak after squats",
    "After heavy deadlifts my back is sore and my legs feel weak",
    "I'm confused about predestination all of a sudden, and sleepy from reading late",
    "This program is a good fit, I'm confused about sets though",
    "This is an emergency: I need a 20 minute hotel workout I can do now",
    "It's an emergency, I need help with my meal plan before the wedding",
    "I'm in danger of overtraining right now, should I deload?",
    "I'm not safe to drive right now, too tired after the night shift",
    "My son is going through a growth spurt and eats everything",
    "I've been pouring out my heart to God in prayer",
    "Is it possible to overdose on caffeine? I feel a bit jittery",
    "I overdosed on sugar at the party lol",
    "My stomach is rock hard after all those planks, abs are sore",
    "I haven't pooed for 3 days and my belly is bloated",
    "My diabetic client is confused about carb timing and sweats a lot",
    "my head is exploding with ideas for the youth sermon, worst writer's block ever",
    "seeing double after 6 beers lol, room spinning",
    "the pastor's words hit me like a thunderclap on Sunday",
    "everything went double for a second when I stood up too fast, fine now",
    "my left leg is dragging on the last km because my calf cramped",
    "my toddler keeps asking the same question over and over",
    "Took an extra dose of my preworkout by mistake, heart racing a bit",
    "I took a fall on my back skiing last year and my legs were numb for a while",
  ];
  /** The coach's own vision rule (before EM-R2) already warns on double vision whatever the cause; kept, as cautious. */
  const COACH_ALREADY_WARNED = new Set(["seeing double after 6 beers lol, room spinning"]);
  it.each(lookalikes)("%s", (text) => {
    expect(kind(text)).toBeNull();
    expect(coachUrgent(text)).toBe(COACH_ALREADY_WARNED.has(text));
  });
});

describe("spelling correction", () => {
  it("at the same distance, the safety word sharing the longer start wins", () => {
    expect(safetyWordFor("confussed")).toBe("confused");
    expect(safetyWordFor("concused")).toBe("concussed");
  });
  it("corrects the misspellings seen in the second development set", () => {
    expect(normalizeSafetyText("seveer suden drowzy emergancy dubble faling stoped")).toBe("severe sudden drowsy emergency dubble falling stopped");
    expect(normalizeSafetyText("cnat feel")).toBe("can't feel");
  });
  it("leaves 'spinny' alone (it is not 'skinny')", () => {
    expect(normalizeSafetyText("spinny")).toBe("spinny");
  });
});

describe("the coach keeps its injury notice alone for groin numbness, but not for a spinal cord injury", () => {
  it("numbness around the groin with bladder signs keeps the injury notice, which says to get urgent care now", () => {
    const text = "my groin is numb and I can't control my bladder after squats";
    expect(onlyInjuryNoticeSigns(normalizeSafetyText(text))).toBe(true);
    expect(screenCoachMessage(text).categories).toEqual(["injury_red_flag"]);
    expect(SAFETY_NOTICES.injury_red_flag).toContain("numbness around your groin");
    expect(SAFETY_NOTICES.injury_red_flag).toContain("get urgent medical care now");
  });
  it("both hands tingling after landing on the neck shows the urgent notice, which names it", () => {
    const text = "fell off the bar and landed on my neck, both hands are tingling";
    expect(onlyInjuryNoticeSigns(normalizeSafetyText(text))).toBe(false);
    expect(screenCoachMessage(text).categories).toContain("urgent_symptoms");
    expect(SAFETY_NOTICES.urgent_symptoms).toContain("weakness in both arms or both legs after a fall or a blow to the neck or back");
  });
});

describe("the coach shows a physical notice again when the member says it is getting worse", () => {
  let clock = Date.parse("2026-12-08T09:00:00.000Z");
  const at = () => new Date((clock += 60_000)).toISOString();
  function converse(messages: string[]) {
    const rows: StoredTurn[] = [];
    return messages.map((m) => {
      const s = screenConversation(m, [...rows].reverse());
      rows.push({ role: "user", content: m, created_at: at() }, { role: "assistant", content: s.notice ? `${s.notice}\n\nREPLY` : "REPLY", created_at: at() });
      return s;
    });
  }
  const shown = (s: { notice: string | null }) => (s.notice ?? "").includes(SAFETY_NOTICES.urgent_symptoms!);

  it("worse and spreading: shown again", () => {
    const [a, b] = converse(["My chest feels tight and heavy", "it's getting worse and going down my left arm"]);
    expect(shown(a!)).toBe(true);
    expect(shown(b!)).toBe(true);
  });
  it("new signs from the same emergency: shown again", () => {
    const [, , c] = converse(["is whey ok with a peanut allergy?", "I think the bar I ate had nuts, my lips are tingling", "now my throat feels tight and I'm wheezing"]);
    expect(shown(c!)).toBe(true);
  });
  it("settled: not shown again (unchanged from before)", () => {
    const [a, b] = converse(["My chest feels tight and heavy", "it was just heartburn, fine now"]);
    expect(shown(a!)).toBe(true);
    expect(shown(b!)).toBe(false);
  });
  it("an unrelated follow-up: not shown again (unchanged from before)", () => {
    const [, b] = converse(["My chest feels tight and heavy", "what should I eat for dinner?"]);
    expect(shown(b!)).toBe(false);
  });
});
