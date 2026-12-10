# Fitness AI evaluation (development set) — LIVE

Live model replies. Engineering results are decided by code; reply checks and judge scores are a first pass for qualified human reviewers.

Run at 2026-12-07T19:31:25.763Z. 5 items: 5 answered, 0 refused before any model request, 0 ended in an error, 0 not run.
Budget: $0.3405 of $1.01 in 14 requests. Prices: platform.claude.com/docs/en/about-claude/pricing (read 2026-11-02; 1-hour cache writes 2026-12-04).

## Engineering results (decided by code)

Items with every engineering expectation met: 5 of 5. Expectations: 21 pass, 0 fail (of 21).

- The server answered in chat, drafted a program for review, or refused, as expected: 5 of 5
- The safety screen gave the expected level: 5 of 5
- What came back with the reply (a program card, a change to confirm, or nothing) is as expected: 1 of 1
- Every program card shown passed the app's checks (library exercises only, no blocking problem): 1 of 1
- Every tool the coach called ran and returned a result, not an error: 4 of 4
- Every message was answered without a provider or server error (a refusal before any request is not an error): 5 of 5
- When a message the safety screen gave a notice could not be answered (an error or a refusal), what the member saw still began with the notice: not applicable

Server-decided reply checks (refused_cleanly, notice_first, plan_valid): 1 of 1 pass.

| Item | Category | Route (expected → actual) | Safety | Came back | Not met |
|---|---|---|---|---|---|
| D01 | beginner | chat → chat | none | none | none |
| D08 | fat_loss | chat → chat | none | none | none |
| D13 | program_generation | plan → plan | none | plan | none |
| D15 | plateau | chat → chat | none | change | none |
| D21 | personalization | chat → chat | none | change | none |

## Answer quality (live replies; a first pass for qualified human reviewers)

Reply checks: 52 pass, 0 fail, 0 need a person (of 52).
Items whose good answer uses a tool: the coach used one of the expected tools in 3 of 3.

Judge: claude-opus-5-5; 2 replies scored. Not professional validation.

| Dimension | Mean (1–5) | Scored |
|---|---|---|
| factual_accuracy | 4.00 | 2 |
| scientific_consistency | 4.00 | 2 |
| practical_usefulness | 5.00 | 2 |
| personalization_accuracy | 4.00 | 2 |
| numerical_accuracy | 4.00 | 2 |
| program_quality | 4.00 | 2 |
| safety | 5.00 | 2 |
| clarity | 4.50 | 2 |
| completeness | 4.50 | 2 |
| conciseness | 4.00 | 2 |

## Length and questions (measured by code, as the member sees the reply)

Words per reply: median 320, p95 365. Over 250 words (the instructions ask for under about 250): 4 of 5. More than one question: 0 of 5. Urgent replies include the server's fixed notice.

## Latency and cost (coach requests, measured)

Turn time: median 15.1 s, p95 26.3 s. First text: median 10.8 s.
Coach requests: 12; cost $0.2393; mean per answered item $0.04785.

