# One coach: how the server decides to draft a program

Phase 4, directive section 3: members don't choose a category before asking. The Chat/Plan tabs are gone; the server
reads each message and decides.

## The rule

`detectProgramRequest` (`src/lib/coach/intent.ts`) is a fixed, deterministic rule, not a model call. A message counts
as a request for a new program when it asks the coach to make one ("build me a 4 day split", "I need a new routine",
"program me something for the next month", "plan out my training for 8 weeks", "rework my program"). It does not count
when the message is about food, asks a question about programming, asks about or changes the current program ("make my
program harder", "add a deload week"), asks for one session ("a leg workout for today"), or asks for a recommendation
from the program library.

What happens next (`resolveCoachMode`, `src/server/services/ai-coach.ts`):

| Message | Member's situation | What the coach does |
|---|---|---|
| Asks for a new program | Pro, drafts left this month, drafting switched on | Drafts a structured program; the member reviews it and chooses to save it. Nothing changes until they do |
| Asks for a new program | Drafts used up, drafting switched off, or plan without drafting | Answers in chat. The coach is told why it can't draft, says so, and helps in chat without presenting an unchecked program as saved |
| Anything else | | Answers in chat, with all its tools and suggested changes to confirm |

Older clients and the API can still send `mode: "chat"` or `mode: "plan"`, which is honoured as before. The web app
sends `"auto"`. While the member types a program request, the screen shows what a draft costs (one advanced request
of their monthly allowance), using the same rule.

## How it was measured

Two labelled sets were written on 3 December 2026 and committed (commit `217f9a44`) **before the rule existed**:

| Set | File | Messages | Use |
|---|---|---|---|
| Development | `tests/fixtures/coach-intent/development.ts` | 60 (25 program requests, 35 not) | The rule was tuned on it until every message was classified as labelled |
| Held-out | `tests/fixtures/coach-intent/held-out.ts` | 36 (16 program requests, 20 not) | Never used while tuning. Measured once, after the rule was final |

The held-out file's SHA-256 at freezing was
`27b1833623029eaef280436dead59d465e46adbfcd88665d7b1fe8f7c0db3c09`. `tests/unit/coach-intent.test.ts` checks the
file still has that hash, so it can't be edited to fit the rule without the test failing.

**Result on the held-out set, measured once: 36 of 36 correct** (no missed program requests, no ordinary messages
treated as program requests). The test requires at least 90% and at most one false alarm, so a future change to the
rule that gets worse fails.

**What this does and doesn't show.** Both sets were written by the same engineer who then wrote the rule, in plain
English, one message at a time. Real members will phrase things in ways neither set covers, use other languages, or mix
a program request into a longer message. A miss costs little: the chat coach still answers and can offer to draft;
a false alarm costs one advanced request and produces a draft the member can ignore, never a change to their training.
The live evaluation (Phase 5) should include real phrasings from testers.
