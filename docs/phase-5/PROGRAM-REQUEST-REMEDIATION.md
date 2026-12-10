# Phase 5: program-request detection

Status: **development round 1 done (no cost). The development figure is now 100%, but it was tuned on that set and is
not evidence. Target T-8 (at least 95% correct) is judged once, on the sealed program-request validation set, at the
final validation.**

`detectProgramRequest` (`src/lib/coach/intent.ts`) decides, without a model, whether a coach message asks for a new
multi-session program to be drafted (the member then reviews a structured draft) or is answered in chat. A missed
request is answered in chat, where the coach can still help and point to drafting; a false one gives the member a draft
to review, and uses one of their larger-model requests. Neither changes their training without their say.

## Baseline (commit `c2db8aff`, `results/coach-intent-development-baseline-c2db8aff.json`)

On Phase 5's independently written development set (80 messages, 40 requests, 40 close calls; frozen
`312de9ae9806`): **68.8% correct (55 / 80); requests found 16 / 40 (40%); other messages treated as requests 1 / 40.**
Phase 4's own sets, written by the engineer who wrote the rule, had scored 100%.

## Round 1: the misses, by concept

The 24 missed requests and the one false request were traced to general causes. Each cause is handled in general
terms and tested with rewordings that are not the set's sentences (`tests/unit/coach-intent-phase5.test.ts`):

- **Misspelt program words** ("programm", "progam", "progarm", "routeen", "schedual", "shedule", "temlpate", "spilt").
  A typed word is corrected only to a program word (program, programme, routine, schedule, template, regimen,
  periodise), only when it is not a real word, starts the same way and is within one edit (two for long words sharing
  their first three letters). Real neighbours ("scheduled", "routing", "programmed") are never changed; "spilt" is
  read as "split" except where something is spilt.
- **Text shorthand**: "id like", "im", "dont", "u", "pls", "wanna", "wip up".
- **More ways of asking**: "put a plan together", "put something together I can follow", "do me a routine", "whip up",
  "set up a template", "give us a plan", "build me the next one" or "a completely new one" when the message is about a
  program, "make me something to follow", "map out the next couple of months", "periodise my next 16 weeks", "what
  should I be doing each day", "tell me what to do Monday to Friday".
- **Nouns**: schedule, template and timetable.
- **No verb**: "workout plan for a knackered dad please", for words that mean several sessions only (plan, program,
  split, schedule; "abs routine please, 10 mins" is one workout).
- **Saying no**: "I don't want a whole new plan, just tell me…" is not a request (this was the baseline's one false
  request).

Correcting spelling alone would have created false requests among the close calls ("time for a new programe?", "a
deload week from the porgram I'm on"), so the same round also tightened two patterns: "I need a … program" no longer
reads across words such as "from", "on" or "of", and "new program" on its own counts only when it is asked for.

## Development figures after round 1 (tuned on; not evidence)

| Set | Before | After |
|---|---|---|
| Phase 5 development (80) | 55 / 80 correct; 16 / 40 requests; 1 false | **80 / 80; 40 / 40; 0 false** |
| Phase 4 development (60) | 60 / 60 | 60 / 60 |
| Phase 4 held-out (pass/fail test, never tuned on) | 100% | 100% |

**False requests elsewhere.** Every other readable coach message was run before and after (715 messages: the Phase 4
safety and evaluation development sets, the Phase 5 safety development set and the three safety challenges). Before:
6 detections, all genuine requests. After: the same 6, none new. One new detection found on the way ("killer abs
routine pls, 10 mins max") was a single workout and led to the restriction on requests with no verb.

## Known gaps

- "Can you do a running schedule" (a bare "do a") is not a request to the rule: the same words are also "can you do a
  check of my plan". "Do me a" and "do us a" are.
- A request that names no program word and no stretch of time ("sort me out for March") is still answered in chat.
- False requests have been checked only against the development set's close calls and the 715 other messages above.
  No one but the rule's author has checked round 1. The sealed validation set (T-8) is the independent test, and it
  runs once.
