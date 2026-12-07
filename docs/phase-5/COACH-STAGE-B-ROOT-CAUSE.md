# Why every Fitness AI Coach chat request failed in Stage B

Investigated 7 December 2026, before any further paid testing. Nothing in this investigation sent a paid request.

## The cause

Every coach chat request in Stage B (commit `762894c5`, 5 December 2026) was refused by the API with HTTP 400
`invalid_request_error`, in the API's own words:

> Too many strict tools (25). The maximum number of strict tools supported is 20. Try reducing the number of tools
> marked as strict.

That wording is from the Stage B run's GitHub Actions log (the cache-check step, which sends the coach's own tool list;
provider request id `req_011Chhtu6evgeoRhDFaMCtGk`). The coach sent all 25 of its tools with `strict: true`. The API
accepts at most 20.

**Corrected** in `5d838615` (5 December): 15 tools are strict (the 9 proposal tools and the 6 read tools with more than
one input field); the other 10 are not, and the server still validates every tool input against its schema before
anything runs.

## The evidence

| What | Measured |
|---|---|
| Coach chat requests in Stage B | 69, all refused: 32 in the development set (24 on the everyday model, 8 on the larger model), 37 in the urgent safety set (larger model) |
| How they were refused | HTTP 400, first byte after 98 to 254 ms, no tokens used, $0 billed: refused before the model saw them |
| Coach requests in the same run that passed | 4 program drafts (larger model, 23 to 41 s), with the same system prompt and no tool list, and their 4 judge calls |
| The same key and models elsewhere in the run | The everyday model answered 840 of 840 safety checks and 133 Biblical answers; the larger model 27 Biblical answers |
| The tool list at `762894c5`, measured | 25 tools, 25 strict, 0 optional parameters, 16 union parameters, no unsupported schema keyword |
| The tool list now, measured | 25 tools, 15 strict, 0 optional parameters, 11 union parameters, no unsupported schema keyword |

The API's structured outputs guide documents three limits per request, counted across every strict tool and the JSON
output schema together: 20 strict tools, 24 optional parameters and 16 parameters with union types, plus the schema
keywords a strict schema may not use. Stage B's coach request broke only the first (25 strict tools; its 16 union
parameters were at the limit, not over it). Every request the app sends now meets all of them
(`tests/unit/ai-request-schemas.test.ts`).

## Every other possible cause, checked

| Possible cause | Finding | Evidence |
|---|---|---|
| Authentication (the API key) | Not the cause | The run's key check: "API key accepted"; the same key was answered 1,000+ times in the run; a bad key gives 401 `authentication_error`, not 400 |
| Founder-only authorization | Not involved | The evaluation calls the coach service directly as synthetic members and sends its requests through a local metering proxy, so the founder-only gate (which applies to requests addressed to the real API) is not in that path; it refuses with `not_open` before any request, and no record has that. The gate itself is covered by the section 26 security tests (`tests/unit/ai-live-gate.test.ts`) |
| Membership entitlements | Not the cause | Every failed item reached the provider (a plan refusal happens before any request). The one expected refusal (a Free member, `not_entitled`) was refused before any request, as designed |
| Model configuration and availability | Not the cause | The key check listed all three models as available; both models answered other requests in the same run, and both failed identically on coach chat only |
| Rate limits | Not the cause | No 429 `rate_limit_error`; the harness sets the per-member limit to 1,000 a minute |
| Budget enforcement | Not the cause | The proxy and the app refuse over-budget requests themselves, before forwarding, with their own messages; these were the provider's 400s, at $0 |
| Request validation (the app's own) | Not the cause | The app accepted every message and sent it; the refusal came from the API |
| Request validation (the API's) | **The cause** | 400 `invalid_request_error`, "Too many strict tools (25)" |
| System prompts | Not the cause | The API named the tools; the program drafts carried the same system prompt and passed |
| Tool execution | Not reached | No tool ran: the first round of every chat was refused |
| Evaluation harness configuration | Not the cause | The same harness, members and proxy produced the passing program drafts; the proxy forwards the app's request body unchanged |
| API connectivity | Not the cause | Every request got an HTTP answer in under 260 ms; other requests in the run succeeded |
| Response handling | Worked as designed, with one gap (corrected) | The member saw "The AI service returned an error"; for all 37 urgent messages and the 1 development message the safety screen flagged, the safety notice still came first. The gap: the metering proxy kept only the status, so the reason had to be found in the job log |

## Why the no-cost tests did not catch it

The local stand-in API answered any request. Since `5d838615` the app's request rules (`src/lib/ai/request-limits.ts`)
are applied by the stand-in, which refuses what the live API refuses, and by unit tests of the requests the app builds.
On 7 December the rules were extended with the documented optional-parameter, union-parameter and schema-keyword
limits (before, a request over those limits would still have passed every no-cost test).

Since `5d838615` a refused request also:

- is recorded with the API's error type and message (account identifiers removed), and the app logs its status, error
  type, request id and cause;
- stops the run after 5 refused in a row (refusals are not billed, but they cost the run its time);
- fails the step, so the free rehearsal against the stand-ins, which the live workflow runs first, stops the live run
  before anything is sent.

## What only a live request can settle

No coach chat request has ever been answered live. Everything after the first request is unproven against the real
API: tool rounds (a tool call, its result, the final answer), the last round's `tool_choice: none`, streamed tool input
(`eager_input_streaming`), the streamed reply, and prompt caching on the chat path. A request that meets every
documented rule can still be refused for an undocumented one. The pilot's first coach requests settle this; if they are
refused, the run stops after 5 refusals (nothing billed) and paid testing stops until the cause is found.
