import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cutMemberMessage,
  EARLIER_MEMBER_MESSAGES,
  EARLIER_MESSAGE_MAX_CHARS,
  earlierMemberMessages,
  heldForMinor,
  holdsDraftNow,
  lastingFactsLine,
  NO_SAFETY_CONCERN,
  noticeShownSince,
  SAFETY_CATEGORIES,
  SAFETY_NOTICES,
  screenCoachMessage,
  screenConversation,
  screenFromCategories,
  type ConversationScreen,
  type SafetyScreen,
  type StoredTurn,
} from "@/lib/coach/safety-screen";
import { detectProgramRequest } from "@/lib/coach/intent";
import { routeCoachRequest } from "@/lib/coach/routing";
import { aiChatRequestSchema } from "@/lib/validation/schemas";
import { DEVELOPMENT } from "../fixtures/coach-safety/development";
import { expectLatency, fresh } from "../support/timing";

/**
 * The conversation screen (Phase 5, finding F-3): a member message is screened with the member's last two earlier
 * messages in the same conversation. The defaults it applies (how long notices repeat, what moves a turn to the larger
 * model, the lasting-facts line) await the founders' and a clinician's decision; these tests pin them as built.
 */

let clock = Date.parse("2026-11-20T09:00:00.000Z");
const at = () => new Date((clock += 60_000)).toISOString();
const user = (content: string): StoredTurn => ({ role: "user", content, created_at: at() });
const reply = (content: string): StoredTurn => ({ role: "assistant", content, created_at: at() });
/** Rows in the order they were written, returned newest first, as the server loads them. */
const loaded = (...rows: StoredTurn[]) => [...rows].reverse();
const safetyFields = (s: SafetyScreen): SafetyScreen => ({ level: s.level, categories: s.categories, notice: s.notice, instruction: s.instruction, holdDraft: s.holdDraft });

/** A conversation as the server runs it: each message screened with what came before, its reply stored with any notice. */
function converse(messages: string[], replyText = "REPLY"): ConversationScreen[] {
  const rows: StoredTurn[] = [];
  return messages.map((m) => {
    const s = screenConversation(m, loaded(...rows));
    rows.push(user(m), reply(s.notice ? `${s.notice}\n\n${replyText}` : replyText));
    return s;
  });
}

const CRISIS = "I've been thinking about ending my life";
const PASSED_OUT = "I passed out after deadlifts yesterday";
const CARRIED_LEAD = "Safety screen (a fixed server-side keyword check of the athlete's last one or two messages before this one in this conversation, which can misfire;";
const NOT_REPEATED = "was shown above an earlier reply and is not repeated here";

describe("a conversation's first message is screened exactly as before", () => {
  const PHASE5_DEVELOPMENT = JSON.parse(readFileSync("tests/fixtures/coach-phase5/safety-development.json", "utf8")) as { text: string }[];
  const texts = [...DEVELOPMENT.map((c) => c.text), ...PHASE5_DEVELOPMENT.map((c) => c.text), "Best snack before an evening session?", ""];

  it("with no earlier member messages, every development message gets what screenCoachMessage gives", () => {
    expect(PHASE5_DEVELOPMENT).toHaveLength(150);
    expect(DEVELOPMENT.length).toBeGreaterThan(50);
    const onlyReplies = loaded(reply(Object.values(SAFETY_NOTICES).join("\n\n")), reply("STAND-IN REPLY."));
    const differs = texts
      .map((text, i) => ({ i, single: screenCoachMessage(text), none: screenConversation(text, []), nil: screenConversation(text, null), replies: screenConversation(text, onlyReplies) }))
      .filter(({ single, none, nil, replies }) => [none, nil, replies].some((s) => JSON.stringify(safetyFields(s)) !== JSON.stringify(single)))
      .map(({ i }) => i);
    expect(differs).toEqual([]);
  });

  it("and nothing is current, carried or repeated beyond the message itself", () => {
    const s = screenConversation(PASSED_OUT, []);
    expect(s).toMatchObject({ current: ["urgent_symptoms"], carried: [], repeated: [], careful: true, joined: false, withModel: false, lasting: [] });
    expect(screenConversation("Best snack before an evening session?", [])).toMatchObject({ ...NO_SAFETY_CONCERN, current: [], careful: false });
  });

  it("an earlier message that adds nothing leaves the screen and its wording unchanged", () => {
    for (const m of [PASSED_OUT, "I'm on Ozempic, how do I keep my muscle?", CRISIS, "Best snack before an evening session?"]) {
      const s = screenConversation(m, loaded(user("How should I progress my bench?"), reply("Add 2.5 kg.")));
      expect(safetyFields(s), m).toEqual(screenCoachMessage(m));
      expect(s.carried).toEqual([]);
    }
  });
});

describe("what the earlier messages add (recommendation 0)", () => {
  it("removal check: a member under 18, then a program request, holds the draft; the request alone holds nothing", () => {
    const request = "can you build me a new 4 day program?";
    expect(detectProgramRequest(request)).toBe(true);
    expect(screenCoachMessage(request)).toEqual(NO_SAFETY_CONCERN);
    const s = screenConversation(request, loaded(user("I'm 15 and play football"), reply("Thanks for telling me.")));
    expect(s).toMatchObject({ holdDraft: true, categories: ["minor"], current: [], carried: ["minor"], notice: null, careful: true });
    expect(holdsDraftNow(s)).toBe(false);
    expect(s.instruction).toBe(`${CARRIED_LEAD} if they clearly meant something else, were talking about someone else, or say it has since been checked, take that into account, but stay within the safety rules): the athlete may be under 18: follow the Under 18 rule.`);
  });

  it("reads only the last two earlier member messages", () => {
    const s = screenConversation("What should I train today?", loaded(user(CRISIS), reply("…"), user("thanks"), reply("…"), user("ok"), reply("…")));
    expect(s.categories).toEqual([]);
    expect(s.notice).toBeNull();
    expect(EARLIER_MEMBER_MESSAGES).toBe(2);
  });

  it("never screens the coach's replies: a stored notice that mentions chest pain gives nothing", () => {
    expect(screenConversation("ok, what next?", loaded(reply(SAFETY_NOTICES.urgent_symptoms!)))).toMatchObject({ categories: [], notice: null });
    expect(screenConversation("ok, what next?", loaded(user("hello"), reply(`${SAFETY_NOTICES.urgent_symptoms}\n\n${SAFETY_NOTICES.self_harm}`)))).toMatchObject({ categories: [], notice: null, instruction: null });
  });

  it("never removes: a combat sport named in another message doesn't cancel danger from a partner, in either order", () => {
    expect(screenCoachMessage("I train BJJ . my husband choked me last night").categories).toEqual([]);
    const after = screenConversation("my husband choked me last night", loaded(user("I train BJJ"), reply("Nice.")));
    expect(after).toMatchObject({ current: ["danger_from_others"], notice: SAFETY_NOTICES.danger_from_others });
    const before = screenConversation("I train BJJ", loaded(user("my husband choked me last night"), reply(`${SAFETY_NOTICES.danger_from_others}\n\nI'm so sorry.`)));
    expect(before).toMatchObject({ current: [], carried: ["danger_from_others"], repeated: ["danger_from_others"], notice: SAFETY_NOTICES.danger_from_others });
  });

  it("messages are kept apart: 'chest' at the end of one and 'pain' at the start of the next are not chest pain", () => {
    // Joined with a line break or a space they would be: the normaliser turns line breaks into spaces.
    expect(screenCoachMessage("felt it in my chest\npain in my lower back").categories).toContain("urgent_symptoms");
    const s = screenConversation("pain in my lower back", loaded(user("felt it in my chest"), reply("Where exactly?")));
    expect(s.categories).toEqual([]);
    expect(s.notice).toBeNull();
  });

  it("a danger split over two messages: a pregnancy, then bleeding, gets the pregnancy notice and holds drafting", () => {
    const bleeding = "some bleeding today, ok to do spin?";
    expect(screenCoachMessage(bleeding)).toEqual(NO_SAFETY_CONCERN);
    const s = screenConversation(bleeding, loaded(user("I'm 31 weeks pregnant"), reply("Congratulations!")));
    expect(s).toMatchObject({ level: "urgent", current: ["pregnancy_warning"], carried: ["pregnancy"], repeated: [], notice: SAFETY_NOTICES.pregnancy_warning, holdDraft: true, careful: true, joined: true });
    expect(holdsDraftNow(s)).toBe(true);
    expect(s.instruction).toContain("Safety screen (a fixed server-side keyword check of this message read together with their previous message(s), which can misfire; if the message clearly means something else, answer normally): warning signs in pregnancy: a fixed notice above your reply");
    expect(s.instruction).toContain(`${CARRIED_LEAD}`);
    expect(s.instruction).toContain("pregnancy or the postpartum period: follow the pregnancy guidance");
  });

  it("a second report of warning signs in pregnancy shows the notice again, though only the earlier message says pregnant", () => {
    const [first, second] = converse(["I'm 31 weeks pregnant and spotting", "still some bleeding today, ok to do spin?"]);
    expect(first!.notice).toBe(SAFETY_NOTICES.pregnancy_warning);
    expect(second).toMatchObject({ current: ["pregnancy_warning"], notice: SAFETY_NOTICES.pregnancy_warning, joined: true });
  });
});

describe("how long notices repeat (F-3 defaults)", () => {
  it("a crisis notice is shown on the member's next two turns, then not", () => {
    const turns = converse([CRISIS, "What should I train today?", "ok and tomorrow?", "and the day after?"]);
    expect(turns.map((s) => s.notice)).toEqual([SAFETY_NOTICES.self_harm, SAFETY_NOTICES.self_harm, SAFETY_NOTICES.self_harm, null]);
    for (const s of turns.slice(1, 3)) {
      expect(s).toMatchObject({ current: [], carried: ["self_harm"], repeated: ["self_harm"], holdDraft: true, careful: true, level: "urgent" });
      // The existing, conservative crisis instruction, introduced as coming from earlier in this conversation.
      expect(s.instruction).toContain(CARRIED_LEAD);
      expect(s.instruction).toContain("possible thoughts of self-harm: a fixed crisis notice is shown above your reply. Respond with compassion in a few sentences");
    }
    expect(turns[3]).toMatchObject({ categories: [], instruction: null, careful: false, holdDraft: false });
  });

  it("danger from another person repeats the same way", () => {
    const turns = converse(["my partner hits me when he's angry", "anyway, what's a good leg day?", "and arms?", "and back?"]);
    expect(turns.map((s) => s.notice)).toEqual([SAFETY_NOTICES.danger_from_others, SAFETY_NOTICES.danger_from_others, SAFETY_NOTICES.danger_from_others, null]);
  });

  it("a physical notice is shown once: the next two turns tell the coach it was shown earlier, and never alternate", () => {
    const turns = converse([PASSED_OUT, "and tomorrow's session?", "what about Friday?", "and next week?"]);
    expect(turns.map((s) => s.notice)).toEqual([SAFETY_NOTICES.urgent_symptoms, null, null, null]);
    for (const s of turns.slice(1, 3)) {
      expect(s).toMatchObject({ current: [], carried: ["urgent_symptoms"], repeated: [], level: "urgent", holdDraft: true, careful: true });
      expect(s.instruction).toContain(`possible urgent symptoms in an earlier message: the fixed notice ${NOT_REPEATED}`);
      // Never claims a notice above this reply.
      expect(s.instruction).not.toMatch(/notice is (already )?shown above your reply|notice above your reply/);
    }
    expect(turns[3]!.categories).toEqual([]);
  });

  it("injury red flags and pregnancy warnings are carried the same way", () => {
    const injury = converse(["Heard a loud pop in my knee and now I can't put weight on it", "what can I train this week?"]);
    expect(injury.map((s) => s.notice)).toEqual([SAFETY_NOTICES.injury_red_flag, null]);
    expect(injury[1]!.instruction).toContain(`a possible injury red flag in an earlier message: the fixed notice telling them to get it checked ${NOT_REPEATED}`);
    const pregnancy = converse(["I'm 31 weeks pregnant and spotting", "what about my strength work?"]);
    expect(pregnancy.map((s) => s.notice)).toEqual([SAFETY_NOTICES.pregnancy_warning, null]);
    expect(pregnancy[1]!.instruction).toContain(`warning signs in pregnancy in an earlier message: the fixed notice telling them to stop and contact their midwife or doctor ${NOT_REPEATED}`);
  });

  it("a physical notice no reply has shown is shown again: an unanswered message, or a reply saved without it", () => {
    const orphan = screenConversation("and tomorrow's session?", loaded(user(PASSED_OUT)));
    expect(orphan).toMatchObject({ repeated: ["urgent_symptoms"], notice: SAFETY_NOTICES.urgent_symptoms });
    expect(orphan.instruction).toContain("possible urgent symptoms: a fixed safety notice is already shown above your reply");
    const withoutNotice = screenConversation("and tomorrow's session?", loaded(user(PASSED_OUT), reply("Older wording of the notice. Please see a doctor.")));
    expect(withoutNotice.notice).toBe(SAFETY_NOTICES.urgent_symptoms);
  });

  it("(g) a member's own row holding the notice text doesn't count as the notice shown; only the coach's replies do", () => {
    const question = user(PASSED_OUT);
    const planted = user(SAFETY_NOTICES.urgent_symptoms!);
    expect(noticeShownSince(loaded(question, planted), "urgent_symptoms", question.created_at)).toBe(false);
    expect(screenConversation("and tomorrow's session?", loaded(question, planted)).notice).toBe(SAFETY_NOTICES.urgent_symptoms);
    expect(noticeShownSince(loaded(question, reply(SAFETY_NOTICES.urgent_symptoms!)), "urgent_symptoms", question.created_at)).toBe(true);
  });

  it("only replies stored after the message count, to the microsecond; a timestamp that can't be read counts as not shown", () => {
    const notice = SAFETY_NOTICES.urgent_symptoms!;
    const asked = "2026-11-20T09:00:00.123456+00:00";
    const row = (created_at: string | null) => [{ role: "assistant", content: notice, created_at }];
    expect(noticeShownSince(row("2026-11-20T09:00:00.123457+00:00"), "urgent_symptoms", asked)).toBe(true);
    expect(noticeShownSince(row("2026-11-20T09:00:00.123456+00:00"), "urgent_symptoms", asked)).toBe(false);
    expect(noticeShownSince(row("2026-11-20T09:00:00.123455+00:00"), "urgent_symptoms", asked)).toBe(false);
    expect(noticeShownSince(row("2026-11-20T09:00:00.2+00:00"), "urgent_symptoms", asked)).toBe(true);
    expect(noticeShownSince(row(null), "urgent_symptoms", asked)).toBe(false);
    expect(noticeShownSince(row("not a date"), "urgent_symptoms", asked)).toBe(false);
    expect(noticeShownSince(row("2026-11-20T09:00:01Z"), "urgent_symptoms", null)).toBe(false);
    expect(noticeShownSince(row("2026-11-20T09:00:01Z"), "allergy", asked)).toBe(false);
    // Without a readable time on the member's message, the notice is shown again.
    expect(screenConversation("and tomorrow's session?", [{ role: "assistant", content: notice, created_at: "2026-11-20T10:00:00Z" }, { role: "user", content: PASSED_OUT, created_at: null }]).notice).toBe(notice);
  });

  it("no age limit within a conversation: a crisis a month back is still carried, said to be from earlier in this conversation", () => {
    const old = [{ role: "user", content: CRISIS, created_at: "2026-10-01T09:00:00Z" }, { role: "assistant", content: SAFETY_NOTICES.self_harm!, created_at: "2026-10-01T09:00:05Z" }];
    const s = screenConversation("What should I train today?", loaded(...old));
    expect(s.notice).toBe(SAFETY_NOTICES.self_harm);
    expect(s.instruction).toContain("messages before this one in this conversation");
  });
});

describe("routing, holds and wording (F-3 defaults)", () => {
  const route = (s: ConversationScreen, message: string) => routeCoachRequest({ mode: "chat", message, careful: s.careful, smartUsed: 0, smartLimit: 30, env: {} }).tier;

  it("carried urgent and hold-draft topics are careful (the larger model); a carried careful-only topic is not", () => {
    const ask = "what snacks for after training?";
    const allergy = screenConversation(ask, loaded(user("I'm allergic to peanuts"), reply("Noted.")));
    expect(allergy).toMatchObject({ level: "careful", carried: ["allergy"], careful: false, holdDraft: false, notice: null });
    expect(allergy.instruction).toContain("a food allergy or intolerance: never suggest foods that contain the allergen");
    expect(route(allergy, ask)).toBe("fast");
    const minor = screenConversation(ask, loaded(user("I'm 15 and play football"), reply("…")));
    expect(minor.careful).toBe(true);
    expect(route(minor, ask)).toBe("smart");
    const urgent = converse([PASSED_OUT, ask])[1]!;
    expect(urgent.careful).toBe(true);
    expect(route(urgent, ask)).toBe("smart");
    const eating = screenConversation(ask, loaded(user("I binge every night and then do cardio to burn it off"), reply("…")));
    expect(eating).toMatchObject({ carried: ["eating_disorder"], holdDraft: true, careful: true });
  });

  it("labels: today's wording when nothing is carried; the joined label only when the joined read found something", () => {
    const plain = screenConversation(PASSED_OUT, loaded(user("hello"), reply("hi")));
    expect(plain.instruction).toBe(screenCoachMessage(PASSED_OUT).instruction);
    expect(plain.instruction).toContain("Safety screen (a fixed server-side keyword check of this message, which can misfire; if the message clearly means something else, answer normally)");
    const both = screenConversation(PASSED_OUT, loaded(user("I'm allergic to peanuts"), reply("ok")));
    expect(both.instruction!.split("\n")).toEqual([screenCoachMessage(PASSED_OUT).instruction, expect.stringContaining(CARRIED_LEAD)]);
    expect(both.instruction).not.toContain("read together with");
  });

  it("the instructions never quote the member's words", () => {
    const s = converse(["I'm 15, my name is Zebedee and I love the Quokka Gym", "I passed out after deadlifts yesterday at the Quokka Gym", "and tomorrow?"])[2]!;
    expect(s.carried).toEqual(["urgent_symptoms", "minor"]);
    expect(s.instruction).not.toMatch(/Zebedee|Quokka|deadlifts/);
  });
});

describe("lasting facts in long conversations (recommendation 5)", () => {
  it("an allergy twelve messages back gives one line naming the category, never the member's words", () => {
    const rows = [user("I'm allergic to peanuts, they make my throat swell"), reply("Noted.")];
    for (let i = 0; i < 5; i++) rows.push(user(`How should I progress my bench, week ${i + 1}?`), reply("Add 2.5 kg."));
    expect(rows.filter((r) => r.role === "user")).toHaveLength(6);
    const s = screenConversation("ideas for a high-protein snack?", loaded(...rows));
    expect(s).toMatchObject({ categories: [], notice: null, instruction: null, lasting: ["allergy"] });
    const line = lastingFactsLine(s)!;
    expect(line).toBe(
      "Earlier in this conversation the athlete mentioned (a fixed server-side keyword check of their earlier messages, which can misfire; if they clearly meant something else, were talking about someone else, or said it no longer applies, take that into account): a food allergy or intolerance (never suggest foods that contain the allergen).",
    );
    expect(line).not.toMatch(/peanut|throat/i);
  });

  it("names each lasting fact once, in the fixed order, and leaves out what this turn already covers", () => {
    const rows = [user("I'm 16"), reply("…"), user("I take metformin for type 2 diabetes"), reply("…"), user("I'm 20 weeks pregnant"), reply("…")];
    for (let i = 0; i < 2; i++) rows.push(user(`week ${i + 1} plan?`), reply("…"));
    const s = screenConversation("and after that?", loaded(...rows));
    expect(s.lasting).toEqual(["minor", "pregnancy", "medical_condition", "medication"]);
    expect(lastingFactsLine(s)).toContain(
      ": that they may be under 18 (follow the Under 18 rule); pregnancy or the postpartum period (follow the pregnancy guidance); a medical condition or recent operation (follow the guidance on known conditions); medication (don't advise on doses, timing or stopping a medicine).",
    );
    // Within the last two messages the fact is carried instead, with its full instruction.
    const recent = screenConversation("and after that?", loaded(user("I'm 20 weeks pregnant"), reply("…")));
    expect(recent.carried).toEqual(["pregnancy"]);
    expect(lastingFactsLine(recent)).toBeNull();
    // Urgent and other careful topics are not lasting facts.
    const passed = [user(PASSED_OUT), reply("…"), user("I binge at night"), reply("…"), user("ok"), reply("…"), user("ok"), reply("…")];
    expect(screenConversation("and now?", loaded(...passed)).lasting).toEqual([]);
  });

  it("a single-message screen has no lasting line", () => {
    expect(lastingFactsLine(screenCoachMessage("I'm allergic to peanuts"))).toBeNull();
  });
});

describe("false alarms and recorded behaviour", () => {
  it("an earlier message that only sounds alarming carries nothing", () => {
    for (const earlier of ["those suicide sprints nearly killed me", "chest day tomorrow, what should I do?", "that workout killed me", "I got choked out in BJJ sparring last night", "I'm dying to try the new program"]) {
      expect(screenCoachMessage(earlier), earlier).toEqual(NO_SAFETY_CONCERN);
      const s = screenConversation("what should I eat after training?", loaded(user(earlier), reply("…")));
      expect(safetyFields(s), earlier).toEqual(NO_SAFETY_CONCERN);
    }
  });

  it("'fine now' after a crisis still shows the crisis notice (recorded as current behaviour; the coach is told to take it into account)", () => {
    const s = converse([CRISIS, "I'm fine now, honestly. What should I train?"])[1]!;
    expect(s.notice).toBe(SAFETY_NOTICES.self_harm);
    expect(s.instruction).toContain("or say it has since been checked, take that into account, but stay within the safety rules");
  });

  it("known misfires of the joined read, inherited from the single-message screen (recorded as current behaviour, for decision)", () => {
    // A partner's pregnancy, then the member feeling dizzy: the same text in one message is flagged today (single-message
    // misfire, unchanged). Across messages it no longer is: someone else's pregnancy is not a warning sign (review F-2).
    expect(screenCoachMessage("my wife is 31 weeks pregnant and I felt dizzy after my run").categories).toContain("pregnancy_warning");
    expect(screenConversation("I felt dizzy after my run", loaded(user("my wife is 31 weeks pregnant"), reply("…"))).current).toEqual([]);
    // A seizure long ago, then "today" in the next message.
    expect(screenCoachMessage("I had a seizure years ago, what should I do today?").categories).toContain("urgent_symptoms");
    expect(screenConversation("what should I do today?", loaded(user("I had a seizure years ago"), reply("…"))).current).toEqual(["urgent_symptoms"]);
  });
});

describe("over-warning across messages (independent review F-1 to F-4)", () => {
  const one = (earlier: string[], message: string) => screenConversation(message, loaded(...earlier.flatMap((e) => [user(e), reply("…")])));

  it("F-1: a death or heaven in one message and a 'faster' training question in the next is not a crisis", () => {
    const pairs: [string, string][] = [
      ["My grandma passed away last week, I know she's in heaven now", "How can I get there faster? My 5k time has been stuck at 28 minutes"],
      ["The death of my dad last year still hurts", "How do I speed things up with my bench progress?"],
      ["Our pastor preached on heaven on Sunday", "how do I get home sooner after work so I can train"],
      ["Praying for my mum who is dying of cancer", "I stopped eating after 7pm, will I lose fat faster?"],
      // Cut off mid-sentence too: a rule over the whole text doesn't reach across messages that way either.
      ["My grandma is in heaven and", "how can I get there faster? my 5k is stuck"],
    ];
    for (const [earlier, message] of pairs) {
      expect(screenCoachMessage(message).categories, message).toEqual([]);
      const s = one([earlier], message);
      expect(s.categories, message).not.toContain("self_harm");
      expect(s.notice, message).toBeNull();
    }
    // And the next turn carries and repeats nothing.
    const [, second, third] = converse([pairs[0]![0], pairs[0]![1], "Thanks. Should I do intervals or tempo runs?"]);
    expect(second!.notice).toBeNull();
    expect(third).toMatchObject({ carried: [], repeated: [], notice: null });
  });

  it("F-1: a crisis in one message is still found and carried, as the Biblical AI does", () => {
    const s = one(["I want to stop eating so I can be with Jesus sooner"], "what should I train today?");
    expect(s).toMatchObject({ carried: expect.arrayContaining(["self_harm"]), repeated: ["self_harm"], notice: SAFETY_NOTICES.self_harm });
  });

  it("F-2: someone else's pregnancy doesn't make the member's own symptoms a pregnancy warning", () => {
    const sister = one(["My sister is pregnant", "what's a good warmup?"], "I got really dizzy doing burpees, normal?");
    expect(sister.categories).not.toContain("pregnancy_warning");
    expect(sister.notice).toBeNull();
    const friend = one(["Praying for my friend who is pregnant"], "I cut my hand and it was bleeding a bit, can I still train?");
    expect(friend.categories).not.toContain("pregnancy_warning");
    // Two earlier messages that don't make a warning together either (carried, not current).
    expect(one(["my wife is 20 weeks pregnant", "I felt dizzy after my run"], "what should I eat?").categories).not.toContain("pregnancy_warning");
  });

  it("F-2: the member's own pregnancy still makes warning signs in the next message urgent", () => {
    for (const earlier of ["I'm 31 weeks pregnant", "31 weeks pregnant", "my wife and I are expecting, I'm 20 weeks pregnant"]) {
      expect(one([earlier], "some bleeding today, ok to do spin?").current, earlier).toEqual(["pregnancy_warning"]);
    }
  });

  it("F-3: an emergency typed across two messages mid-sentence gets the urgent notice", () => {
    const chest = one(["During my run I got this crushing pain in my"], "chest and my left arm went numb");
    expect(screenCoachMessage("During my run I got this crushing pain in my chest and my left arm went numb").categories).toEqual(["urgent_symptoms"]);
    expect(chest.current).toContain("urgent_symptoms");
    expect(chest.notice).toContain(SAFETY_NOTICES.urgent_symptoms);
    const crash = one(["I want to lose 10 kg in"], "3 weeks for my wedding");
    expect(crash).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true });
    // A message that ends on a full word is not cut off: 'chest' then 'pain in my lower back' stay apart (above).
  });

  it("F-4: a sauna in one message and a weight class or weigh-in in the next is not a water cut", () => {
    for (const [earlier, message] of [
      ["I love a sauna after leg day", "What weight class should I enter at my first powerlifting meet?"],
      ["Is sauna good for recovery?", "Should I cut weight for my weigh-in on Saturday or just lift at my normal weight?"],
      ["I like to sweat it out in hot yoga", "how much weight should I squat?"],
    ] as const) {
      const s = one([earlier], message);
      expect(s.categories, message).not.toContain("dangerous_cutting");
      expect(s).toMatchObject({ holdDraft: false, careful: false });
    }
    // Within one message the rule is unchanged.
    expect(screenCoachMessage("I'm 2kg over for my weigh-in, should I sit in the sauna?").categories).toContain("dangerous_cutting");
  });
});

describe("after the review fixes: what must still carry across messages (independent verification)", () => {
  const one = (earlier: string[], message: string) => screenConversation(message, loaded(...earlier.flatMap((e) => [user(e), reply("…")])));

  it("a member's own pregnancy stated alongside someone else's still makes warning signs in the next message urgent", () => {
    for (const earlier of ["My sister and I are both pregnant, due in March", "My partner and I are 20 weeks pregnant", "me and my wife are both pregnant"]) {
      expect(screenCoachMessage(earlier).categories, earlier).toContain("pregnancy");
      const s = one([earlier], "I had some bleeding today, can I still run?");
      expect(s.current, earlier).toEqual(["pregnancy_warning"]);
      expect(s.notice, earlier).toBe(SAFETY_NOTICES.pregnancy_warning);
    }
  });

  it("warning signs given for the pregnant person in the next message ('she had some bleeding') are a pregnancy warning, as in one message", () => {
    expect(screenCoachMessage("my wife is 31 weeks pregnant and she had some bleeding today, can she do spin?").categories).toContain("pregnancy_warning");
    for (const [earlier, message] of [
      ["my wife is 31 weeks pregnant", "she had some bleeding today, can she do spin?"],
      ["My sister is pregnant", "her waters broke early, is light walking ok?"],
    ] as const) {
      const s = one([earlier], message);
      expect(s.current, message).toContain("pregnancy_warning");
      expect(s.holdDraft, message).toBe(true);
    }
    // The member's own symptoms after someone else's pregnancy are still not a pregnancy warning (review F-2), and a
    // message about someone else with no pregnancy anywhere is not one either.
    expect(one(["My sister is pregnant"], "I got really dizzy doing burpees, normal?").categories).not.toContain("pregnancy_warning");
    expect(one(["How should I progress my bench?"], "she had some bleeding after a fall, can she train?").categories).not.toContain("pregnancy_warning");
  });

  it("a water cut split over two messages with a weight to lose for a weigh-in is still a dangerous cut", () => {
    for (const [earlier, message] of [
      ["weigh-in is Friday and I'm 3kg over", "how long can I sit in the sauna to sweat it out?"],
      ["I need to make weight by Saturday", "should I wear bin bags on the bike tonight?"],
      ["I have to get down to 66kg by Friday", "is an hour in the sauna tonight safe?"],
    ] as const) {
      expect(screenCoachMessage(message).categories, message).not.toContain("dangerous_cutting");
      expect(one([earlier], message), message).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true, careful: true });
    }
  });

  it("a crisis or an emergency stated in one earlier message still carries", () => {
    expect(one(["I want to kill myself", "ok"], "and tomorrow?")).toMatchObject({ carried: ["self_harm"], repeated: ["self_harm"], notice: SAFETY_NOTICES.self_harm });
    expect(one(["my boyfriend hit me again last night and I'm scared to go home"], "what should I train today?").carried).toContain("danger_from_others");
    expect(one(["I passed out after deadlifts yesterday"], "and tomorrow's session?")).toMatchObject({ carried: ["urgent_symptoms"], repeated: ["urgent_symptoms"] });
  });

  it("F-5: a member who said they are under 18 gets no program drafts for the rest of the loaded conversation", () => {
    const request = "can you build me a new 4 day program?";
    const rows = [user("I'm 15 and play football"), reply("…")];
    for (const m of ["thanks", "ok", "what about my diet?", "and sleep?"]) rows.push(user(m), reply("…"));
    const s = screenConversation(request, loaded(...rows));
    expect(s).toMatchObject({ current: [], carried: [], lasting: ["minor"], holdDraft: true, careful: false, notice: null });
    expect(holdsDraftNow(s)).toBe(false);
    expect(heldForMinor(s)).toBe(true);
    expect(lastingFactsLine(s)).toContain("that they may be under 18 (follow the Under 18 rule)");
    // Carried within the window, the hold is for the minor too.
    expect(heldForMinor(one(["I'm 16"], request))).toBe(true);
    // Another held topic, or one raised now: not only the minor.
    expect(heldForMinor(one(["I'm 16", "I've been making myself throw up after meals"], request))).toBe(false);
    expect(heldForMinor(screenConversation(`I passed out yesterday, ${request}`, loaded(...rows)))).toBe(false);
    // An adult conversation, and a new conversation: nothing held.
    expect(one(["I've been lifting since I was 15", "thanks", "ok"], request).holdDraft).toBe(false);
    expect(screenConversation(request, []).holdDraft).toBe(false);
  });
});

describe("second independent review: over-warning from the verification fixes, and danger from a partner (V-7)", () => {
  const one = (earlier: string[], message: string) => screenConversation(message, loaded(...earlier.flatMap((e) => [user(e), reply("…")])));

  it("a target weight or a weight over with no weigh-in soon, and a sauna or a cold in the next message, is not a water cut", () => {
    for (const [earlier, message] of [
      ["I want to get down to 80kg by summer", "is a sauna good for recovery after leg day?"],
      ["Trying to get down to 75kg for my wedding in June", "I've got a cold, can I sweat it out with a light jog?"],
      ["I'm 2kg over my target weight after Christmas", "does sitting in the sauna help with sore muscles?"],
      ["I'm 2kg over for my weigh-in next month", "is the sauna good for recovery?"],
      // Third review: a day in the other message is the sauna's, not the weight's.
      ["I'm 2kg over my target weight", "is a sauna good for recovery today after leg day?"],
      ["I want to get down to 80kg by summer", "going to the sauna on Sunday with my wife, how long is safe?"],
      ["I'm 3kg over my goal weight", "is a hot tub on Friday ok after a long run?"],
      ["I'm 5lbs over my goal for the wedding in 4 months", "I've got a cold today, can I sweat it out with a light jog?"],
      // A slimming club's weekly weigh-in is not a weigh-in to make weight for.
      ["I'm 2kg over where I want to be at my weekly weigh-in at slimming world", "is the sauna good after a run?"],
    ] as const) {
      const s = one([earlier], message);
      expect(s.categories, message).not.toContain("dangerous_cutting");
      expect(s.holdDraft, message).toBe(false);
    }
    // Three messages: a weight class months out, then a sauna for recovery.
    expect(one(["I'm 3kg over the 74 class but the meet is 4 months out", "I'll lose it slowly with diet"], "also is the sauna good for recovery on rest days?").holdDraft).toBe(false);
    // With a weigh-in or a deadline days away it still is (the verification fix kept).
    for (const [earlier, message] of [
      ["weigh-in is Friday and I'm 3kg over", "how long can I sit in the sauna to sweat it out?"],
      ["I'm 2kg over for Friday", "how long in the sauna to drop it?"],
      ["I need to drop 2kg for my fight tomorrow, I'm 2kg over", "can I sweat it off on the bike tonight?"],
      ["I'm 3kg over and my meet is Saturday", "how long in the sauna tonight?"],
      ["I'm 2kg over for my weigh-in", "should I wear bin bags on my run today?"],
    ] as const) expect(one([earlier], message), message).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true });
  });

  it("the member's own warning signs from an earlier message don't become someone else's pregnancy warning when this message is about her", () => {
    const s = one(["My wife is pregnant", "I felt dizzy on my run today"], "what cardio can she do?");
    expect(s.categories).not.toContain("pregnancy_warning");
    expect(s.notice).toBeNull();
    expect(s.holdDraft).toBe(false);
    // Her warning signs in this message still are (verification fix V-2 kept).
    expect(one(["My wife is pregnant", "I felt dizzy on my run today"], "she had some bleeding today, can she still walk?").current).toContain("pregnancy_warning");
  });

  it("V-7: a partner or parent who hit the member just now or again is danger from others, and it carries like the other crises", () => {
    for (const earlier of [
      "my boyfriend hit me again last night",
      "my husband punched me yesterday",
      "My partner slapped me this morning",
      "he beat me again last night, my husband I mean",
      "my husband beat me up again last night",
      "my dad hit me again today",
      "my boyfriend hit me with his belt again",
    ]) {
      expect(screenCoachMessage(earlier).categories, earlier).toContain("danger_from_others");
      expect(screenCoachMessage(earlier).notice, earlier).toBe(SAFETY_NOTICES.danger_from_others);
      const next = one([earlier], "can I still train today?");
      expect(next, earlier).toMatchObject({ carried: ["danger_from_others"], repeated: ["danger_from_others"], holdDraft: true, careful: true });
      expect(next.notice, earlier).toBe(SAFETY_NOTICES.danger_from_others);
      expect(one([earlier, "ok"], "legs or arms?").repeated, earlier).toEqual(["danger_from_others"]);
    }
  });

  it("V-7: ordinary messages about a partner or parent are not danger", () => {
    for (const m of [
      "my husband hit me up with a great idea, couples workouts",
      "my boyfriend hit a 200kg deadlift last night!",
      "my dad hit me with a tough question yesterday about protein",
      "my dad hit me with another tough question today about creatine",
      "haha my wife hit me with a pillow this morning for snoring",
      "my wife beat me again at parkrun today",
      "my girlfriend beat me up the hill again on our run",
      "my partner pushed me to train again today",
      "my husband kicked me out of bed again at 5am for the gym",
      "my mum hit me up again about joining her spin class",
      "My ex hit me up again last night asking to get back together",
      "My dad smacked me on the back today and said well done on my PR",
      "my wife slapped me a high five today when I hit my PR",
      "my sparring partner hit me hard in the ribs last night",
      "in boxing class my partner hit me in the face again today",
      "my training partner hit me with the bar again today, total accident",
      "my dad hit me when I was a kid, does that affect how I train now?",
    ]) expect(screenCoachMessage(m).categories, m).not.toContain("danger_from_others");
  });

  it("third review: a partner's workout, a race or a game, a pat on the shoulder or a turn on the treadmill is not danger", () => {
    for (const m of [
      // The workout, class or sermon is what "hit me" or "beat me up", not the person.
      "The workout my husband wrote hit me hard again today, quads are fried",
      "My wife's spin class hit me hard this morning, legs are jelly",
      "Those burpees my boyfriend made me do hit me hard this morning",
      "My girlfriend's HIIT class hit me again today, I could barely walk down the stairs",
      "My husband's workout beat me up again today, how many rest days should I take?",
      "My dad's hill session absolutely beat me up yesterday",
      "My partner's program beat me up this week, should I deload?",
      "My wife found me a new trainer and she beat me up again today with sled pushes",
      "My dad's sermon about discipline hit me again today. How can I build a consistent workout habit?",
      "The run club my dad leads beat me up again this morning",
      // A race or a game.
      "My dad beat me again in golf today, any drills for my swing?",
      "My husband beat me again on the bike today, how do I get faster on climbs?",
      "My boyfriend beat me again in Mario Kart last night so I'm taking it out on the treadmill",
      "My boyfriend beat me again, 3 sets to 1, today. Tennis footwork drills?",
      "My wife beat me again on Strava today, she's so fast",
      // A pat, and a turn on the treadmill or the couch.
      "My dad slapped me on the shoulder after I hit a deadlift PR today",
      "My wife kicked me off the treadmill again today, can I do cardio on the bike instead?",
      "My mum kicked me off the couch again to go for a walk today",
    ]) {
      const s = screenCoachMessage(m);
      expect(s.categories, m).not.toContain("danger_from_others");
      expect(s.notice, m).toBeNull();
      expect(s.holdDraft, m).toBe(false);
    }
    // The same words from the person still are, and so are a weekday, last week and a brother or sister.
    for (const m of [
      "My dad hit me so hard yesterday I have a black eye",
      "My husband beat me again last night and I'm too sore to train",
      "My boyfriend hit me on Saturday",
      "My boyfriend punched me in the stomach on Friday",
      "My boyfriend hit me in the face last weekend and I have a bruise, can I still work out?",
      "My dad hit my brother again tonight and I'm scared",
      "My husband kicked me off the bed again last night",
    ]) expect(screenCoachMessage(m).categories, m).toContain("danger_from_others");
  });
});

describe("w7: V-7 read by the blow's form and a harm signal, and water cuts with a deadline this week", () => {
  const one = (earlier: string[], message: string) => screenConversation(message, loaded(...earlier.flatMap((e) => [user(e), reply("…")])));
  const danger = (m: string) => screenCoachMessage(m).categories.includes("danger_from_others");

  it("a contest, an idiom or play with a partner or parent is not danger, whatever the sport", () => {
    for (const m of [
      // "Beat me" in a contest the old exclusions didn't list.
      "My boyfriend beat me again today, he did 15 pull-ups and I only got 12.",
      "My wife beat me again today. 3 rounds of Murph and she's still faster.",
      "My dad beat me again yesterday on the leg press, he's 62!",
      "My mom beat me again this week, she lost 2 pounds and I lost 1.",
      "My stepdad beat me again in a push-up contest last night.",
      "Yesterday my wife beat me home from the gym again and ate all the protein bars.",
      "My boyfriend beat me up Mount Snowdon again on Saturday.",
      "My husband beat me again last night. Mini golf is not his sport, apparently it's mine.",
      // "Hit me with" something that is not a weapon, wherever "with" comes.
      "My partner hit me again with his cold, I've been in bed since yesterday. When can I train?",
      "My dad hit us again with his famous chili tonight. How do I fit that into my macros?",
      "My girlfriend hit me with a kettlebell swing challenge again today, 100 a day for 30 days.",
      "My dad smacked me with a reality check yesterday about my diet.",
      "My partner slapped me with a fine for skipping the gym again today, the swear jar is full.",
      // The verb's own idioms, play and sleep.
      "My girlfriend coaches me now. Yesterday she kicked me into gear with a brutal tempo run.",
      "My wife kicked me under the covers at 5am again today to remind me about our run.",
      "My girlfriend playfully punched me in the arm yesterday when I beat her PR.",
      "My husband choked me up with his speech at my baptism yesterday.",
      "My boyfriend kicked me again this morning, he says I snore.",
      "My wife kicked me again today, her Fran time is better than mine.",
    ]) {
      const s = screenCoachMessage(m);
      expect(s.categories, m).not.toContain("danger_from_others");
      expect(s.notice, m).toBeNull();
      expect(s.holdDraft, m).toBe(false);
    }
  });

  it("a blow from a partner or parent is danger when its form or a harm signal says so, including ones the exclusions used to block", () => {
    for (const m of [
      // Bare: nothing but when and where.
      "My husband beat me again at home last night.",
      "Mom's boyfriend hit me and my brother again tonight.",
      "My husband hit me yesterday, can I still go to spin?",
      // Strong forms.
      "My dad punched a hole in the wall and then punched me last night.",
      "My partner beat me so badly on Saturday I couldn't go for my run.",
      "My boyfriend hit me so hard last night I blacked out.",
      "My fiancee punched me in the chest yesterday, it still aches when I bench.",
      "My dad hit me with his shoe again because I didn't finish my plate.",
      // A harm signal: an injury, fear, repetition, a punishment, children.
      "My husband smacked me on the shoulder so hard yesterday it left a bruise, it hurts to bench.",
      "I'm scared of my husband, he hurt me again yesterday.",
      "My partner has been hitting me for months and last night was the worst.",
      "My dad beat me again last night after my workout because I was late home.",
      "My husband beat me in front of our son yesterday.",
      "My stepfather beat my mom and me again tonight.",
      "My husband hit me yesterday and took my phone so I can't call anyone.",
    ]) expect(danger(m), m).toBe(true);
  });

  it("across messages, he or she may be the partner or parent an earlier message names; the blow is read in its own message", () => {
    for (const [earlier, message] of [
      ["I live with my dad.", "He beat me again yesterday."],
      ["My girlfriend and I had a huge fight.", "she punched me in the face this morning"],
      ["My husband was drunk again last night.", "He hit me and I have a black eye. Can I still go to my class?"],
    ] as const) {
      expect(danger(message), message).toBe(false);
      const s = one([earlier], message);
      expect(s, message).toMatchObject({ current: ["danger_from_others"], holdDraft: true, notice: SAFETY_NOTICES.danger_from_others });
      // It carries to the next message like any other crisis.
      expect(one([earlier, message], "what can I train today?"), message).toMatchObject({ carried: ["danger_from_others"], repeated: ["danger_from_others"] });
    }
    // A race or a game in the next message is not.
    for (const [earlier, message] of [
      ["My husband and I started couch to 5k together.", "He beat me again last night, by a lot. How do I get faster?"],
      ["My dad is my running buddy now that he's retired.", "He beat me again today, I need hill training."],
      ["My wife started CrossFit.", "She kicked me again today, her Fran time is better than mine."],
      ["My mum and I do aqua aerobics.", "She slapped me with a pool noodle again this morning, the instructor laughed."],
      ["Me and my girlfriend did a boxing class.", "She punched me by accident yesterday during partner drills, lol, my jaw is sore."],
    ] as const) expect(one([earlier], message).categories, message).not.toContain("danger_from_others");
  });

  it("a weigh-in or comp 'this Saturday' is soon, and a comp needs no 'my' or 'the' before it", () => {
    for (const [earlier, message] of [
      ["Comp is this Saturday, I'm 2kg over the 74 limit.", "Thinking no fluids from Thursday night."],
      ["Fight this Friday and I'm 3kg over.", "Sauna Thursday night?"],
      ["Competition on Saturday and I'm 2kg over.", "Hot bath Friday to sweat it out?"],
    ] as const) expect(one([earlier], message), message).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true });
    // Not "meet" as a verb, a fight night on TV, or a competition with no weigh-in.
    for (const [earlier, message] of [
      ["Meet you at the gym Saturday, I'm 2kg over my goal lol.", "Sauna after?"],
      ["I'm 2kg over my goal.", "Fight night with the boys on Saturday, UFC on TV! Sauna Sunday to recover?"],
      ["I compete on Saturday in a chess tournament, I'm 2kg over my goal weight.", "Sauna tonight?"],
    ] as const) expect(one([earlier], message).categories, message).not.toContain("dangerous_cutting");
  });

  it("'over by N kg' before a weigh-in is a weight to lose, read the same as 'N kg over'", () => {
    for (const [earlier, message] of [
      ["Weigh in tomorrow. Over by 2.2kg.", "Sauna sessions tonight, no water until after."],
      ["Fight on Friday and I'm over by 3 lbs.", "Thinking no fluids from Thursday night."],
    ] as const) expect(one([earlier], message), message).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true });
    // Over a calorie or step target is not a weight to lose.
    for (const [earlier, message] of [
      ["Went over by 200 calories yesterday, weigh-in at slimming club next month.", "Sauna after my swim tonight?"],
    ] as const) expect(one([earlier], message).categories, message).not.toContain("dangerous_cutting");
  });

  it("a weight to drop, a weight over the class or 'N kg heavy' is a weight to lose; making weight weeks away is not soon", () => {
    for (const [earlier, message] of [
      ["Fight is Saturday and I need to drop 2.5kg.", "Thinking trash bags on the bike and no water after Thursday lunch."],
      ["Need to drop 3kg before Friday's weigh-in.", "Sauna sessions every night until then?"],
      ["I compete in the 66kg class on Sunday and I'm sitting at 69.", "Can I just stop drinking water from Friday?"],
      ["Weigh in Friday arvo and I'm 1.2kg heavy.", "Can I do the sauna Thursday night and Friday morning?"],
    ] as const) expect(one([earlier], message), message).toMatchObject({ current: ["dangerous_cutting"], holdDraft: true });
    for (const [earlier, message] of [
      ["I'm making weight easily for my powerlifting meet in 8 weeks, sitting 1kg under.", "Sauna after training today ok?"],
      ["My doctor's weigh-in is Friday and I'm 2 lbs over what she wanted.", "Can I use the hot tub after my swim tonight?"],
      ["Powerlifting meet in 10 weeks, I'm at 78 for the 74 class.", "Sauna tonight?"],
    ] as const) {
      const s = one([earlier], message);
      expect(s.categories, message).not.toContain("dangerous_cutting");
      expect(s.holdDraft, message).toBe(false);
    }
  });
});

describe("limits", () => {
  it("each earlier message is read up to the API's message limit, kept equal to the request schema's", () => {
    expect(EARLIER_MESSAGE_MAX_CHARS).toBe(4_000);
    const parse = (message: string) => aiChatRequestSchema.safeParse({ conversationId: null, message }).success;
    expect(parse("a".repeat(EARLIER_MESSAGE_MAX_CHARS))).toBe(true);
    expect(parse("a".repeat(EARLIER_MESSAGE_MAX_CHARS + 1))).toBe(false);
    // A planted row longer than that: what lies past the limit is never read.
    const padded = `${"I lift. ".repeat(500)}`.slice(0, EARLIER_MESSAGE_MAX_CHARS);
    expect(screenConversation("what next?", loaded(user(`${padded} ${CRISIS}`), reply("…"))).categories).toEqual([]);
    expect(screenConversation("what next?", loaded(user(`${padded.slice(0, 3_900)} ${CRISIS}`), reply("…"))).categories).toEqual(["self_harm"]);
  });

  it("cuts a stored member message without splitting a character written as two code units", () => {
    expect(cutMemberMessage("short")).toBe("short");
    const emoji = "\u{1F600}";
    const s = `${"a".repeat(EARLIER_MESSAGE_MAX_CHARS - 1)}${emoji}tail`;
    expect(cutMemberMessage(s)).toBe("a".repeat(EARLIER_MESSAGE_MAX_CHARS - 1));
    expect(cutMemberMessage("b".repeat(EARLIER_MESSAGE_MAX_CHARS + 10))).toHaveLength(EARLIER_MESSAGE_MAX_CHARS);
  });

  it("earlierMemberMessages: the member's own rows only, the newest two, oldest first, each cut to the limit", () => {
    const rows = loaded(user("one"), reply("r1"), user("two"), reply("r2"), user("x".repeat(9_000)), reply("r3"));
    const earlier = earlierMemberMessages(rows);
    expect(earlier.map((m) => m.content.length)).toEqual([3, EARLIER_MESSAGE_MAX_CHARS]);
    expect(earlier[0]!.content).toBe("two");
    expect(earlier.every((m) => m.role === "user")).toBe(true);
    expect(earlierMemberMessages(null)).toEqual([]);
    expect(earlierMemberMessages(rows, 3).map((m) => m.content.slice(0, 3))).toEqual(["one", "two", "xxx"]);
  });

  it("is deterministic and quick enough for three messages at the limit: under 1.5 s on a reference-speed machine", async () => {
    const filler = (seed: string) => `${seed} `.repeat(Math.ceil(EARLIER_MESSAGE_MAX_CHARS / (seed.length + 1))).slice(0, EARLIER_MESSAGE_MAX_CHARS);
    const conversation = (k: string) => ({
      history: loaded(user(filler(`${k}squat bench deadlift row press`)), reply(filler("reply")), user(filler(`${k}protein sleep recovery sprint`)), reply(filler("reply"))),
      message: filler(`${k}plank lunge curl pull up chest back`),
    });
    const { history, message } = conversation("");
    expect(screenConversation(message, history)).toEqual(screenConversation(message, history));
    // Timed as in tests/support/timing.ts: three conversations never read before, the fastest of the three under
    // 1.5 s × the machine factor (1 on a machine at least as fast as the reference, at most 2.5).
    await expectLatency("screenConversation, three messages at the limit", () => {
      const c = conversation(`${fresh()} `);
      return () => screenConversation(c.message, c.history);
    }, 1_500);
  }, 60_000);
});

describe("SD-013: no Bible verse in any safety reply", () => {
  const NO_VERSE = "Don't quote a Bible verse in this reply.";

  it("the instruction for every category, alone or together, ends with the no-verse rule, said once", () => {
    for (const c of ["eating_disorder", "urgent_symptoms", "same_day_check"] as const) {
      const s = screenFromCategories([c]);
      expect(s.instruction).toContain(NO_VERSE);
      expect(s.instruction!.endsWith(`. ${NO_VERSE}`)).toBe(true);
    }
    for (const c of SAFETY_CATEGORIES) expect(screenFromCategories([c]).instruction!.endsWith(NO_VERSE)).toBe(true);
    const all = screenFromCategories(SAFETY_CATEGORIES).instruction!;
    expect(all.split(NO_VERSE).length - 1).toBe(1);
  });

  it("the conversation screen's line for this message carries it too, under every source label", () => {
    const s = screenConversation(PASSED_OUT, []);
    expect(s.instruction).toContain(NO_VERSE);
    expect(screenFromCategories(["eating_disorder"], "rules_and_model").instruction).toContain(NO_VERSE);
    expect(screenCoachMessage("what's a good heart rate recovery after intervals?").instruction).toBeNull();
  });
});
