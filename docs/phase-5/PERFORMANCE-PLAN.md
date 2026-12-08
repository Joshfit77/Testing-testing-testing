# PP-4 performance plan (8 December 2026)

## Status (8 December 2026, evening)

| Rank | Status | Evidence |
| --- | --- | --- |
| 1 | Done (88acb1e4): the fixed safety notice and crisis guidance reach the member before the model's text | unit and integration tests |
| 2 | Done (5646e6fc): per-phase timings from the moment the server takes the message, each request's send, first text, finish and tokens, each coach tool's time; recorded by the coach harness and logged (times and counts only) | unit and integration tests |
| 4 | Done (02ef8724): a round's read-only coach lookups run at the same time | unit tests |
| 5 | Done for the coach (2a01d449): independent reads start together, checks still in the same order; allowance read once; one profile read; context read overlaps the saves | local, mock model: median 90 ms to 66 ms before the first model request (turns 2 to 12 of 12, two runs); 123 AI integration tests pass |
| 3, 6, 8 | Not started: they change what a model is asked or accepted, so they need a live measurement first | |
| 7 | Not done: it helps only the first question after a server starts, and building at start-up would cost every server even with Biblical AI off | |

No speed improvement in live answers is claimed: the figures above are local, with a stand-in for the model. The
timings from rank 2 will show live figures in Stage E.


Source: a read-only map of both assistants' request paths (code reading, offline probes on this machine, and the Stage P
pilot's recorded timings). No request was sent to build it and nothing was spent. **No change below has been made.**
Any change that alters what a model is asked must be measured live before an improvement is claimed.

## What is measured now

| Fact | Value | Source |
| --- | --- | --- |
| Coach urgent reply: when the fixed safety notice reaches the member | with the finished reply, 5.6 and 7.9 s | pilot records (2 replies) |
| Coach chat, everyday model: time to first text | 9.2, 10.6, 23.2 s (the slowest was the run's first, cache-writing request) | pilot records (3) |
| Biblical quick answer: whole time (no streaming, so first text = whole) | 3.9 and 5.8 s | pilot (2) |
| Biblical deep study: whole time | 40.2 and 47.3 s, of which the corrective second request 13.8 and 15.5 s | pilot (2) |
| Biblical answers needing a second request | 44% to 100% by run in earlier records; mostly a quotation not matching the BSB wording | earlier result files |
| Biblical retrieval, warm | median 18 to 37 ms by depth | offline probe |
| Biblical cold start (first question of a new server process) | 1.9 to 2.4 s of index building | offline probe |
| Coach: sequential database waits before the first model request | 19 to 21 (a count from the code, not a timing) | code reading |

Small samples: the pilot figures are 2 or 3 items each. They show orders of magnitude, not rates.

## Ranking

Ranked by member benefit, then safety, then how little it can change answer quality, then effort.

| Rank | Change | Why | Quality risk | Effort | Proof needed |
| --- | --- | --- | --- | --- | --- |
| 1 | Send the fixed safety notice (coach) and crisis guidance (Biblical AI) as soon as the rules find it, before the model's text | A member in an emergency sees the instruction seconds sooner; the saved reply is unchanged | None to answer text; streaming protocol and screen change | Small | Unit and end-to-end tests; no live run needed |
| 2 | Record timings per phase (first stream event, first model request, first text, each tool, last text, done) and per-request token counts | Every other item here is a guess until this exists | None | Small | Unit tests |
| 3 | Biblical AI: accept a quotation that is the BSB's exact wording of a verse, instead of failing it and making a second request | The second request is the largest single cost of time and money in deep studies | Must never accept a non-BSB wording; touches Scripture checking | Medium | Unit tests against the BSB text, then a live run |
| 4 | Coach: run a round's read-only lookups at the same time | Shorter multi-tool turns | None (order of results kept) | Small | Unit tests |
| 5 | Coach and Biblical AI: issue independent database reads together; read flags and consent once | Shorter wait before the model is asked | None if each read's result is unchanged | Medium | Unit and integration tests |
| 6 | Cache marks: corrective request reads the question from cache; coach caches the growing turn between tool rounds | Lower input cost and faster corrective requests | None to what the model sees | Small | Live cache-token records |
| 7 | Build the Biblical indexes off the member's wait (overlap with database preflight, share parsed files) | Removes most of 1.9 to 2.4 s on a cold server | None | Small to medium | Offline timing |
| 8 | Biblical quick answers: stop inviting fields that are always discarded; stop asking for verse text that is never shown | Fewer output tokens | Changes the prompt | Trivial to small | Live evaluation |

Not recommended now: showing found passages before the answer (a product decision), streaming program drafts (medium
effort, little benefit until rank 2 shows where time goes), and changing reply lengths beyond PP-2's work.

## Next step

Ranks 1, 2 and 4 need no paid testing and carry no answer-quality risk: do them first, with tests. Ranks 3, 6 and 8
need a live measurement before any claim about speed or cost.
