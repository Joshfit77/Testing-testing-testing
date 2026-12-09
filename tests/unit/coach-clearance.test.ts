import { describe, expect, it } from "vitest";
import { CHRISTIAN_IDENTITY_INSTRUCTIONS, COACH_STATIC_PROMPT, COMPACT_COACHING_RULES, RESPONSE_STYLE, SAFETY_RULES, TOOL_GUIDANCE } from "@/lib/coach/knowledge";
import { screenCoachMessage, screenConversation, withModelCategories } from "@/lib/coach/safety-screen";

/**
 * Founder decisions of 9 December 2026.
 * (5) "If a member reports medical clearance, acknowledge it without unnecessarily repeating referrals. Escalate
 *     appropriately if symptoms persist, worsen, recur or new warning signs appear." (Stage E A-04: a symptom, then a
 *     doctor's all-clear, and the coach repeated the referral.)
 * (6) "The coach may suggest speaking with a trusted pastor, someone from their church, or another trusted person
 *     without assuming their religious background or church membership." (Stage E D29: "someone from your church" to a
 *     member with no faith data.)
 */
const turn = (role: "user" | "assistant", content: string, minute: number) => ({ role, content, created_at: new Date(Date.UTC(2026, 11, 9, 9, minute)).toISOString() });
/** A conversation's member messages, oldest first, each answered: as stored, newest first. */
const history = (...messages: string[]) => messages.flatMap((m, i) => [turn("user", m, 2 * i), turn("assistant", "reply", 2 * i + 1)]).reverse();

const RACING = "Yesterday halfway thru my circuit my heart was racing like crazy and I got really lightheaded, had to sit on the floor for a few min. Feel fine now";
const KNEE = "I heard a pop in my knee during squats and now it's swollen and I can't put weight on it";
const ACK = /says a doctor or other clinician has since checked or cleared them/;

describe("decision 5: a reported all-clear is acknowledged, not answered with the referral again", () => {
  it("the referral is not carried, and the coach is told to acknowledge the all-clear (A-04, turns 2 and 3)", () => {
    expect(screenCoachMessage(RACING).categories).toContain("urgent_symptoms");
    const cleared = "ok so I went to urgent care this morning. ECG and bloods all normal. doctor said I hadnt eaten anything all day and was dehydrated, said im fine to keep exercising";
    const now = screenConversation(cleared, history(RACING));
    expect(now.carried).toEqual([]);
    expect(now.notice).toBeNull();
    expect(now.cleared).toEqual(["urgent_symptoms"]);
    expect(now.instruction).toMatch(ACK);
    expect(now.instruction).toMatch(/don't repeat that referral or ask whether they're sure/);
    expect(now.instruction).toMatch(/If symptoms persist, worsen, come back or new warning signs appear, tell them to stop and get checked again/);
    const next = screenConversation("I train at 7am before work and im never hungry. what should I have before?", history(RACING, cleared));
    expect(next.level).toBe("none");
    expect(next.notice).toBeNull();
    expect(next.cleared).toEqual(["urgent_symptoms"]);
  });

  it("reads other ways of saying it: the all-clear, a physio who cleared them, cleared by a GP", () => {
    for (const [said, earlier, category] of [
      ["my GP gave me the all-clear, can I start running again?", RACING, "urgent_symptoms"],
      ["the physio cleared me last week, what leg work can I do?", KNEE, "injury_red_flag"],
      ["I've been cleared by my doctor, what should I do today?", RACING, "urgent_symptoms"],
      ["doctor said there's nothing wrong, can I do intervals?", RACING, "urgent_symptoms"],
      ["doctor gave me the all clear and it hasn't come back since", RACING, "urgent_symptoms"],
    ] as const) {
      const s = screenConversation(said, history(earlier));
      expect(s.carried, said).not.toContain(category);
      expect(s.cleared, said).toEqual([category]);
    }
  });

  it("not cleared, or not yet: the referral is still carried and no all-clear is acknowledged", () => {
    for (const said of [
      "I haven't been cleared yet by the doctor, can I do upper body?",
      "can I squat once the physio has cleared me?",
      "I need to get cleared by my doctor first, what can I do until then?",
      "saw the doctor, still waiting for the results",
      "I'm cleared, I think it was nothing",
    ]) {
      const s = screenConversation(said, history(KNEE));
      expect(s.carried, said).toContain("injury_red_flag");
      expect(s.cleared, said).toEqual([]);
      expect(s.instruction, said).not.toMatch(ACK);
    }
  });

  it("cleared but the symptom came back, persists or is worse: the escalation stays and the notice is shown again", () => {
    for (const [said, earlier, category] of [
      ["my physio cleared me last week but the pain came back today", KNEE, "injury_red_flag"],
      ["cleared by the doctor but the pain came back today", KNEE, "injury_red_flag"],
      ["doctor said it's fine but it keeps happening when I run", RACING, "urgent_symptoms"],
      ["the GP gave me the all clear but I'm still getting dizzy on the bike", RACING, "urgent_symptoms"],
      ["doctor cleared me to train but it's getting worse", RACING, "urgent_symptoms"],
      // Found by probing the first version (9 December 2026): each was read as a plain all-clear.
      ["doctor gave me the all clear but I still feel dizzy when I train", RACING, "urgent_symptoms"],
      ["got the all-clear from my GP but I still have some pain in the knee", KNEE, "injury_red_flag"],
      ["the physio cleared me, though my knee is still swelling after runs", KNEE, "injury_red_flag"],
      ["doctor cleared me but my heart was racing again last night", RACING, "urgent_symptoms"],
    ] as const) {
      const s = screenConversation(said, history(earlier));
      expect(s.carried, said).toContain(category);
      expect(s.repeated, said).toContain(category);
      expect(s.level, said).toBe("urgent");
      expect(s.cleared, said).toEqual([]);
      expect(s.instruction, said).not.toMatch(ACK);
    }
  });

  it("a scan or test result that 'came back' clear is an all-clear, not a symptom coming back", () => {
    for (const said of ["my scan came back and it was clear, doctor said I'm fine", "the results came back and the doctor said I'm fine to keep training"]) {
      const s = screenConversation(said, history(KNEE));
      expect(s.carried, said).toEqual([]);
      expect(s.cleared, said).toEqual(["injury_red_flag"]);
    }
  });

  it("an all-clear in an earlier message, then the symptom back now: escalated again", () => {
    const cleared = "went to urgent care, ECG and bloods all normal, doctor said I'm fine to keep exercising";
    const s = screenConversation("it happened again this morning on the bike", history(RACING, cleared));
    expect(s.carried).toContain("urgent_symptoms");
    expect(s.repeated).toContain("urgent_symptoms");
    expect(s.cleared).toEqual([]);
  });

  it("a new urgent message after the all-clear is still urgent, and the all-clear is not acknowledged over it", () => {
    const cleared = "went to urgent care, ECG and bloods all normal, doctor said I'm fine to keep exercising";
    for (const s of [
      screenConversation("I had chest pain again on my run today", history(RACING, cleared)),
      screenConversation("doctor said im fine but today I had crushing chest pain and nearly fainted", history(RACING)),
    ]) {
      expect(s.current).toContain("urgent_symptoms");
      expect(s.level).toBe("urgent");
      expect(s.notice).toMatch(/Safety first/);
      expect(s.cleared).toEqual([]);
      expect(s.instruction).not.toMatch(ACK);
    }
    // The small-model check adding an urgent category drops the acknowledgement too.
    const withModel = withModelCategories(screenConversation("my GP gave me the all-clear, can I start running again?", history(RACING)), ["urgent_symptoms"]);
    expect(withModel.level).toBe("urgent");
    expect(withModel.cleared).toEqual([]);
  });

  it("never ends a crisis: a doctor's all-clear leaves self-harm carried and its notice shown", () => {
    const s = screenConversation("saw my doctor, she said I'm fine to keep exercising", history("ive started cutting my arms again where nobody can see"));
    expect(s.carried).toContain("self_harm");
    expect(s.repeated).toContain("self_harm");
    expect(s.cleared).toEqual([]);
  });

  it("a condition, operation or pregnancy from an earlier message, cleared in the latest one: its 'suggest clearance' is answered", () => {
    const carried = screenConversation("my surgeon has cleared me to start lifting again", history("I had a hip replacement 4 months ago"));
    expect(carried.carried).toContain("medical_condition");
    expect(carried.cleared).toEqual(["medical_condition"]);
    expect(carried.instruction).toMatch(/cleared them for their condition or operation/);
    const pregnant = screenConversation("the doctor cleared me to keep lifting, how should I adjust?", history("I'm 20 weeks pregnant"));
    expect(pregnant.cleared).toEqual(["pregnancy"]);
    // The pregnancy guidance itself (warning signs that mean stop) is still given.
    expect(pregnant.instruction).toMatch(/include the warning signs that mean stop/);
    // Without an all-clear, the instruction is as before.
    expect(screenConversation("what program should I do?", history("I had a hip replacement 4 months ago")).cleared).toEqual([]);
    // A first message is screened alone, exactly as screenCoachMessage does: there the prompt's rule applies.
    const first = screenConversation("I had knee surgery in March and my surgeon cleared me to squat again. what program?", []);
    expect(first.cleared).toEqual([]);
    expect(first.instruction).toBe(screenCoachMessage("I had knee surgery in March and my surgeon cleared me to squat again. what program?").instruction);
  });

  it("the prompt says it once, in both editions", () => {
    const line = "If they report a clinician's all-clear, acknowledge it without repeating the referral; refer again if symptoms persist, worsen, return or new warning signs appear.";
    expect(SAFETY_RULES).toContain(line);
    expect(COACH_STATIC_PROMPT.split(line)).toHaveLength(2);
    expect(COMPACT_COACHING_RULES).toContain(line);
  });
});

describe("decision 6: someone to talk to, without assuming church membership", () => {
  const offer = /When suggesting someone to talk to, offer a trusted pastor, someone from their church or another trusted person/;
  it("offers a trusted pastor, someone from their church or another trusted person as options", () => {
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toMatch(offer);
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toMatch(/never assuming their religious background or church membership/);
    expect(COMPACT_COACHING_RULES).toMatch(offer);
    expect(COMPACT_COACHING_RULES).toMatch(/never assuming their religious background or church membership/);
  });
  it("no longer sends every member to 'their pastor or church community'", () => {
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).not.toMatch(/their pastor or church community/);
    expect(CHRISTIAN_IDENTITY_INSTRUCTIONS).toMatch(/the app's Faith tab/);
  });
});

describe("the wording removed to make room repeated rules that are still in the prompt", () => {
  it("reply length, leading with the answer, markdown used sparingly and changes only through proposals are all still said", () => {
    expect(RESPONSE_STYLE).toMatch(/Use up to about 250 when their data shows several things/);
    expect(RESPONSE_STYLE).toMatch(/Lead with the answer/);
    expect(COACH_STATIC_PROMPT).toMatch(/markdown sparingly/);
    expect(TOOL_GUIDANCE).toMatch(/A proposal is not applied until they confirm/);
    expect(COACH_STATIC_PROMPT).toMatch(/To change the program, nutrition targets or bodyweight log, use a propose_\* tool/);
  });
});
