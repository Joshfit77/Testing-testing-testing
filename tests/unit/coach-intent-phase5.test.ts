import { describe, expect, it } from "vitest";
import { detectProgramRequest, normalizeIntentText } from "@/lib/coach/intent";

/**
 * Program-request detection, Phase 5 remediation. Phase 5's independent development set
 * (tests/fixtures/coach-phase5/intent-development.json) showed general causes of misses; each is covered here with
 * rewordings that are not that set's sentences, beside close calls that must stay chat. The set's own figures are in
 * docs/phase-5/results; the sealed program-request validation set is what target T-8 is judged on.
 */
const yes = (t: string) => expect(detectProgramRequest(t), t).toBe(true);
const no = (t: string) => expect(detectProgramRequest(t), t).toBe(false);

describe("misspelt program words and text shorthand", () => {
  it("corrects program words only, never a real word", () => {
    expect(normalizeIntentText("Can u write me a progrem pls")).toBe("can you write me a program please");
    expect(normalizeIntentText("need a new rotuine, a training shedule and a templete")).toBe("need a new routine, a training schedule and a template");
    expect(normalizeIntentText("Id like a programe")).toBe("i'd like a program");
    // Real words stay as they are.
    expect(normalizeIntentText("my session is scheduled for 6, routing round the park")).toBe("my session is scheduled for 6, routing round the park");
    expect(normalizeIntentText("I spilt my shake on the bench")).toBe("i spilt my shake on the bench");
    expect(normalizeIntentText("I'd like an ID card")).toBe("i'd like an id card");
  });

  it("finds requests written with typos", () => {
    yes("write me a progrem for getting stronger, 3 days");
    yes("could you make me a full body rotuine for the garage");
    yes("i want a new spilt, 4 days, upper lower");
    yes("can u do me a running shedule for my first half marathon");
    yes("Id like a programe for my squat, 8 weeks");
  });

  it("does not turn questions about the program into requests by correcting them", () => {
    // "do a" alone is left out on purpose: it is also "can you do a check of my plan".
    no("can you do a quick check of my progrem, is the volume ok");
    no("when is it time for a new progrem? still adding weight every week");
    no("i need a deload week from the porgram im on");
    no("can I swap the leg press in my rotuine for hack squats");
    no("is the spilt you gave me too much volume for legs");
  });
});

describe("more ways of asking", () => {
  it("put something together, do me, whip up, set up, give us", () => {
    yes("could you put a routine together for me, three evenings a week");
    yes("put something together I can stick to over the summer please");
    yes("can you do me a 5 day bodybuilding split");
    yes("whip up a running plan for my 5k please");
    yes("set up a 4 week block for my bench, I've got bands");
    yes("give us a training plan for the two of us, we both want to get stronger");
  });

  it("the next one, a new one, when the message is about a program", () => {
    yes("my 8 week block ends on sunday, could you write the next one?");
    yes("I'm sick of this routine. Make me a new one, 4 days");
    no("the plan you made me is great, I'll tell you when I need the next one");
    no("is the next one in the app harder than this program?");
  });

  it("asks for something to follow, or plans a stretch of time or each day", () => {
    yes("going to be in a hotel for 6 weeks, make me something to follow with just a gym bench");
    yes("map out my next 12 weeks for me, the goal is a sub 50 10k");
    yes("periodize the next 3 months for my meet please");
    yes("what should I be doing each day? I want a weekly thing I can follow");
    yes("tell me what to do monday to friday, I'll do it");
    no("give me something short for today, 20 minutes");
    no("what should I do today, legs or back?");
    no("is it ok for my daughter to follow a split like mine");
  });

  it("asks with no verb, politely, for something with several sessions", () => {
    yes("strength plan for a busy mum please, 3 x 30 mins");
    yes("Hypertrophy program for an intermediate lifter please");
    no("abs routine please, 10 mins max");
    no("plan for today: is 5x5 at 100kg ok?");
    no("meal plan for a cut please");
  });
});

describe("saying no to a new plan", () => {
  it("I don't want a new plan is not a request", () => {
    no("I don't want a whole new program, just tell me how long to rest between sets");
    no("not looking for a new plan, only whether to train when I've got a cold");
    no("dont want a new routine, can I add one more set of curls?");
  });
});
