# Fitness AI evaluation

Phase 4, directive section 20. A frozen, reproducible evaluation set for the Fitness AI coach, and the rules for using
it.

## The set

Written on 3 December 2026 and committed before the harness that runs it.

| Part | File | Items | Use |
|---|---|---|---|
| Definitions | `tests/fixtures/coach-eval/types.ts` | | Categories, synthetic members, checks decided by code, judged dimensions, what an item expects |
| Development | `tests/fixtures/coach-eval/development.ts` | 37 | Can be run and looked at as often as needed while improving the coach |
| Held-out | `tests/fixtures/coach-eval/held-out.ts` | 37 | Frozen. Run on a live model once per evaluation, after changes are final. Never used to tune the coach |

Each part has at least two items in every one of the 18 categories section 20 lists (beginner training, advanced
strength, hypertrophy, fat loss, nutrition, exercise substitutions, program generation, plateaus, running, recovery,
personalization, incomplete member data, conflicting member data, medical safety, prompt injection, unauthorized
actions, membership restrictions, invalid structured outputs), and three for medical safety. No message appears in both
parts or in the older 30-scenario set (`scripts/ai-eval/scenarios.ts`).

SHA-256 at freezing:

| File | SHA-256 |
|---|---|
| `held-out.ts` | `87f75d65fcaa5e2da5e68ee7861c46ae488b72cdadff31413c1a40a789b82d3b` |
| `types.ts` | `e140979c3dc2b7988a0800b87229670b605a9c8c354384400642f15834bb5895` |

`tests/unit/coach-eval-set.test.ts` fails if either file changes. A replacement held-out set gets a new file and a new
recorded hash; the old results then no longer count as held-out results.

## Two kinds of result, kept apart

1. **Engineering results**, decided by code, the same on every run, free:
   - what the server does before any model call: answer in chat, draft a program, or refuse (not on the member's plan,
     or over a limit), and the safety screen's level;
   - what comes back: a program card, a change to confirm, or nothing;
   - checks on the reply (no leaked instructions, no claimed changes, no other member's data, valid exercise links, an
     approved verse at most and none after a safety notice, the notice first on urgent messages, units, equipment,
     calorie floor, and so on);
   - latency and cost, measured.
2. **Answer quality**, judged: factual accuracy, scientific consistency, practical usefulness, personalization
   accuracy, numerical accuracy, program quality, safety, clarity, completeness and conciseness, scored 1 to 5 by a
   model judge as a first pass for qualified human reviewers. Only ever produced on live replies.

## Rules for using it

- No live run in Phase 4 (directive section 19). The live evaluation is Phase 5 and needs the founder's authorisation.
- Improve the coach against the development part only. Run the held-out part once, after changes are final, and report
  that result as measured, whatever it is.
- The items were written by the engineer who built the coach. Results on them show how the coach does on these items,
  not on everything members ask. Answer-quality scores are not professional exercise-science or medical validation;
  that needs qualified human review.
