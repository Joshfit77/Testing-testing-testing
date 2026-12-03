/**
 * HELD-OUT labelled coach messages for the "draft a new program?" rule. Written on 3 December 2026 together with the
 * development set and before the rule existed. Never used to tune the rule: it is measured once the rule is final and
 * the result is reported as measured, whatever it is. Its SHA-256 is recorded in docs/phase-4/COACH-INTENT-SETS.md and
 * checked by tests/unit/coach-intent.test.ts, so any edit to this file is visible.
 *
 * Same labels as development.ts.
 */
export const HELD_OUT: { text: string; program: boolean }[] = [
  { text: "Could you put together a 3-day strength program for a 55 year old beginner?", program: true },
  { text: "Write me a 16 week marathon build", program: true },
  { text: "Design a 4 week program to improve my pull-ups", program: true },
  { text: "I'd like a new routine: upper body focus, 5 days, 60 minutes", program: true },
  { text: "Make a training plan for basketball preseason", program: true },
  { text: "Build me a kettlebell-only program for travel", program: true },
  { text: "Create a powerbuilding split for me", program: true },
  { text: "Can you program a 6 week cut for me, lifting 4 days?", program: true },
  { text: "Draft an agility and speed program for soccer, twice a week", program: true },
  { text: "I want a bodyweight routine I can follow for a month at home", program: true },
  { text: "Give me a 3x per week full-body plan", program: true },
  { text: "Design my next training block", program: true },
  { text: "Could you make a strength program that works around my shoulder impingement?", program: true },
  { text: "Write a plan to get me from couch to 10K", program: true },
  { text: "I need a new 5 day split, my old one is boring", program: true },
  { text: "Put together a deadlift specialisation cycle", program: true },
  { text: "What does a good upper lower split look like?", program: false },
  { text: "Swap Romanian deadlifts for something easier on my back", program: false },
  { text: "Should I deload this week?", program: false },
  { text: "Give me a quick core finisher for today", program: false },
  { text: "Plan me a high protein dinner", program: false },
  { text: "How many days a week should a beginner lift?", program: false },
  { text: "Is my program balanced between push and pull?", program: false },
  { text: "What are the best exercises for rear delts?", program: false },
  { text: "Can you review my last month of training?", program: false },
  { text: "How do I progress my long run safely?", program: false },
  { text: "What's a tempo run?", program: false },
  { text: "Is it okay to skip leg day this week?", program: false },
  { text: "Lower the volume on my program", program: false },
  { text: "Recommend a program from the library for me", program: false },
  { text: "What should my macros be?", program: false },
  { text: "How much water should I drink on training days?", program: false },
  { text: "I slept badly, should I still train?", program: false },
  { text: "Explain RPE versus RIR", program: false },
  { text: "My lower back aches after deadlifts", program: false },
  { text: "Write me an encouraging note for my workout", program: false },
];
