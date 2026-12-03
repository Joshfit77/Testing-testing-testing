# Phase 4 AI coach: cost estimates

2026-12-03, branch `claude/sharp-cray-8y0uuv`. Covers section 16 of the Phase 4 directive.

> **Corrected on 3 December 2026, in Phase 5.** The first version of this note modelled a budget rule the server does
> not apply (the larger model stopping at 75% of a member's budget; migration 066's rule, replaced by migration 068).
> The figures that came from it were wrong: "72 of 150 requests" is about **114 of 150**, the mixed-cache month is
> **$1.14** rather than $1.33, and the rare worst month is about **$2.32** rather than $2.13. They are corrected in
> place below and marked. Everything else stands. The cost model was corrected with them
> (`scripts/ai-eval/cost-model.ts`, tested by `tests/unit/ai-cost-model.test.ts`).

**Every dollar figure here is an estimate.** No live model call was made in Phase 4: paid evaluation runs need the
founder's authorization (section 19). What is measured and what is assumed:

| Input | Status | Source |
| --- | --- | --- |
| Model prices | Verified | See [Prices](#prices) |
| Size of every request the coach builds | **Measured** (characters) | `scripts/ai-eval/prompt-sizes.ts`: all 48 requests the coach built for the Fitness evaluation's development set (36 items, 8 synthetic members), on the local test stack |
| Tokens per character | Estimated | About 3.1 characters a token for the 5.5 models. `messages.count_tokens` would give exact counts, but it needs a provider key |
| Output length, tool rounds, cache warmth | **Assumed** | `ASSUME` in `scripts/ai-eval/cost-model.ts` |
| Request mix per member (light, typical, heavy) | Assumed | `PROFILES` in `scripts/ai-eval/cost-model.ts`; heavy is the whole Pro allowance |

To reproduce:

```
npx tsx --conditions=react-server --import ./tests/integration/setup.ts scripts/ai-eval/prompt-sizes.ts
npx tsx scripts/ai-eval/cost-model.ts
```

After an authorized live run, `npx tsx scripts/ai-eval/cost-model.ts <run>/results.json` replaces the assumptions
with measured costs per turn.

Nothing in this step changes a price, an allowance, a budget or the billing setup. Pro stays at $24.99 a month and
$149.99 a year. The Pro AI policy also stays as it is:

- 150 requests a month;
- 10 of them on the larger model, program drafts included;
- a $1.40 monthly AI budget per member;
- no AI on Free.

## Summary

- **Typical member: about $0.43–0.92 a month.** The low figure is with a warm prompt cache, the high one with a cold
  cache.
  - That is 5–11% of what the lowest-paying channel leaves: App Store yearly at 30% commission, $8.62 a month.
  - It is 2–4% of the web monthly net ($23.79).
- **Light member: $0.16–0.32 a month.**
- **Heavy member (all 150 requests): $0.89–1.84 a month before the budget.** The server stops AI spending at the $1.40
  member budget whatever happens.
- **Rare worst case per member: about $2.32 a month** (corrected; first given as $2.13). Two expensive larger-model
  requests can start while what is held for them still fits the budget. Even then the lowest channel still leaves
  $5.06 a member-month.
- **Founder decision needed (section 16: allowances are not changed silently).**
  - Phase 4 made every coach request larger.
  - On a cold cache, a member who uses the larger model early in the month now reaches the $1.40 budget after
    about **114 of their 150 requests** (corrected; first given as 72).
  - With the earlier request sizes, the whole allowance fit at about $1.38 on a cold cache.
  - Nothing has been changed. The options are under
    [What needs a decision](#what-needs-a-decision).

## Prices

The prices are Anthropic's first-party API prices in US dollars per million tokens, using the 5-minute cache.

- On 2026-12-03 they were checked against the Claude API reference that ships with Claude Code (its models and
  pricing table).
- They match `scripts/ai-eval/pricing.ts` and `MODEL_PRICES` in `src/lib/domain/ai-economics.ts`.
- Those two files cite the public pricing page as read on 2026-11-02.
- **Re-check the public page before launch.**

| Model | Role in the app | Input | Cache write | Cache read | Output |
| --- | --- | --- | --- | --- | --- |
| Claude Haiku 5.5 | Routine coaching (most requests) | $0.10 | $0.125 | $0.01 | $0.50 |
| Claude Haiku 5.5, prompts over 100,000 tokens | Not reached: see [worst case](#the-most-one-request-or-one-member-can-cost) | $0.50 | $0.625 | $0.05 | $2.50 |
| Claude Sonnet 5.5 | Program drafts; pain, injury and medical questions; reviews over weeks | $2.00 | $2.50 | $0.10 | $10.00 |
| Claude Opus 5.5 | Evaluation judge only, never members | $4.00 | $5.00 | $0.20 | $20.00 |

## Measured request sizes

Characters were measured on 2026-12-03. Tokens are estimated at 3.1 characters each.

| Part of a request | Phase 4 (now) | Phase 3 (`f295a8cf`) | 2026-11-02 model | Cached? |
| --- | --- | --- | --- | --- |
| Coaching prompt (`COACH_STATIC_PROMPT`) | 49,235 chars | 40,169 | 38,292 | yes, shared by every member |
| Christian identity instructions (always on since Phase 2) | 9,105 | 8,904 | 7,945 (members with the faith section on) | yes |
| Tool definitions (chat only) | 21,084 | 19,338 | 14,818 | yes (before the cached system blocks) |
| **Cached prefix, chat** | **79,424 chars ≈ 25,620 tokens** | 68,411 ≈ 22,070 | 61,055 ≈ 19,700 | |
| **Cached prefix, program draft** (no tools) | **58,340 ≈ 18,820 tokens** | 49,073 | 46,237 | |
| Member context block: new / median / richest synthetic member | 900 / 3,132 / 5,906 chars | not re-measured | 424 / 3,246 / 5,601 | no |
| Program draft: instructions and exercise catalog (217 exercises) | 18,771 | not re-measured | 11,866 (157 exercises) | no |
| Program draft: structured-output schema | 2,031 | not measured | not measured | no |
| Tool results: median / largest | 2,817 / 4,814 | not measured | assumed 1,500 tokens | no |

Phase 4 added 11,013 characters (16%) to the cached chat prefix:

- the coaching prompt grew by 9,066 characters: coaching knowledge, safety guidance, the evidence and data rules;
- the tool definitions grew by 1,746 characters: food log analysis and exercise details.

Earlier phases had already grown it by 7,356 characters since the cost model of 2026-11-02, which the budget and the
allowance were sized from.

## Assumptions

These assumptions are unchanged from the 2026-11-02 model unless noted.

- 1.5 model rounds per chat turn: about half of questions call a tool. The self-test averaged 1.38, but its replies
  are scripted, so that is not evidence.
- Output per round: 900 tokens on Haiku and 1,600 on Sonnet (the reply plus adaptive thinking at effort "medium").
- **8,000 output tokens per program draft, up from 6,000.** Phase 4 programs include warm-ups, alternatives, a deload
  and notes. The cap is 16,000.
- About 1,200 tokens of earlier conversation re-sent with each question, and 60 tokens per message.
- Cache warmth:
  - **Cold**: the first round of every request writes the shared prefix. That is low traffic, or more than 5 minutes
    between requests on the same model.
  - **Warm**: steady traffic keeps the prefix cached. It is the same for every member, so any member's request keeps
    it warm for everyone.
  - **Mixed**: Haiku warm, Sonnet cold. This is the likely state at launch, when routine traffic is steady and
    larger-model requests are sparse.

## Per request

| Request | Cold | Mixed | Warm | Held while running (`EXPECTED_COST_MICROS`) |
| --- | --- | --- | --- | --- |
| Chat, Haiku 5.5 | $0.0044 | $0.0015 | $0.0015 | $0.0034 |
| Chat, Sonnet 5.5 | $0.099 | $0.099 | $0.037 | $0.080 |
| Program draft, Sonnet 5.5 | $0.145 | $0.145 | $0.100 | $0.100 |

The amounts held while a request runs were sized from the 2026-11-02 model, so they are now below the cold estimates.

- A hold is temporary: when the request finishes, the real cost from the provider's usage report replaces it.
- An under-sized hold only lets requests that are already running overshoot the budget slightly. The per-request
  ceilings bound that overshoot.
- These figures were **not changed**. They also size the allowance check in `tests/unit/ai-economics.test.ts` ("the Pro
  allowance fits inside the budget at expected costs"). Raising them to these estimates would make that check fail,
  which is the decision below. It should be decided on measured costs.

## Per member per month

| Member | Requests | Cold | Mixed | Warm |
| --- | --- | --- | --- | --- |
| Light | 18 Haiku + 1 Sonnet chat + 1 program draft | $0.32 | $0.27 | $0.16 |
| Typical | 54 Haiku + 4 Sonnet chats + 2 program drafts | $0.92 | $0.77 | $0.43 |
| Heavy (the whole Pro allowance) | 140 Haiku + 5 Sonnet chats + 5 program drafts | $1.84, capped by the budget | $1.43 | $0.89 |

For comparison, the 2026-11-02 model had a typical member at $0.70 cold and $0.37 warm.

The heavy member uses the larger model first, which reaches the budget soonest. The server's rules for that case:

- a larger-model request is granted only while the member's spending, plus what is held for that request ($0.08 for
  a chat, $0.10 for a draft), plus a standard hold ($0.0034) for every request left in their allowance, fits the
  budget. Otherwise a chat runs on Haiku and a program draft is refused;
- any request is refused when the member's spending plus what would be held for it passes the budget.

(Corrected: this list first said "from 75% of the budget, chat runs on Haiku and program drafts are refused".)

| Cache | Requests served (of 150) | AI spend | What happened |
| --- | --- | --- | --- |
| Cold | 114 (corrected; first given as 72) | $1.40 | All 5 program drafts and 2 Sonnet chats ran; 3 Sonnet chats ran on Haiku; then the money budget stopped AI for the month |
| Mixed | 150 | $1.14 (corrected; first given as $1.33) | All 5 program drafts and 2 Sonnet chats ran; 3 Sonnet chats ran on Haiku; the whole allowance fit |
| Warm | 150 | $0.89 | The whole allowance fit, with all 10 larger-model requests |

When the budget stops a member, they see "This month's AI capacity is used up early, because of several unusually long
requests. It renews on [date]; nothing extra is charged and everything else in the app keeps working." Everything that
isn't AI keeps working. (Corrected: this note first quoted a different wording, which is not in the app.)

## Against the price

`channelEconomics()` in `src/lib/domain/ai-economics.ts` works out what is left per member-month. It deducts store or
payment fees, 2% for refunds and $1.00 of other operating cost (an estimate).

| AI cost per member-month | Lowest channel: App Store yearly at 30% ($8.62 net) | Web monthly ($23.79 net) |
| --- | --- | --- |
| Typical, warm ($0.43) | $6.95 left (AI 5.0% of net) | $21.86 left (1.8%) |
| Typical, cold ($0.92) | $6.45 left (10.7%) | $21.37 left (3.9%) |
| At the $1.40 member budget | $5.97 left (16.2%) | $20.89 left (5.9%) |
| Rare worst case (about $2.32; corrected, first given as $2.13) | $5.06 left (26.8%) | $19.98 left (9.7%) |

Only the rare worst case passes the guideline that AI should take at most 20% of the lowest net, and only on the
lowest channel.

## The most one request, or one member, can cost

These bounds come from the server's own limits (`worstChatRequest` and `worstPlanRequest` in the cost model):

- a cold prefix;
- the richest member context;
- the full 24,000-character history;
- the longest message;
- the largest tool results;
- rounds continuing until the per-request ceiling, then a final 2,000-token answer.

| Request | Ceiling enforced | Most it can cost |
| --- | --- | --- |
| Chat, Haiku | $0.015, then one final round | about $0.022 |
| Chat, Sonnet | $0.40, then one final round | about $0.54 |
| Program draft, Sonnet | one request, 16,000 output tokens | about $0.24 |

The largest prompt in these cases is about 75,000 tokens, below the 100,000-token threshold for Haiku's higher
long-context price.

Most one member can cost in a month:

- The $1.40 budget, plus what the member's requests already running can add. At most 2 run at once.
- A Sonnet chat can start while the member's spending plus its $0.08 hold fits the budget. Two can be running at
  once, so both can start when the member has spent up to $1.40 − 2 × $0.08 = $1.24.
- So the worst case is two Sonnet chats started at that point, each running to its ceiling: about
  $1.24 + 2 × $0.54 ≈ **$2.32**.
- (Corrected: this first said Sonnet stops at 75% of the budget, giving $2.13.) The same arithmetic applies to any
  budget: the worst month is the budget plus about $0.92.

## Across members

These figures assume every member is typical, and the money budgets apply on top.

| | Warm | Mixed | Cold |
| --- | --- | --- | --- |
| 100 typical members a month | $43 | $77 | $92 |
| 1,000 typical members a month | $429 | $765 | $924 |

The app-wide monthly budget defaults to $100. Raise it before a paid launch.

- `docs/pro/AI_COST.md` suggests "Pro members × typical cost × 1.5".
- With the Phase 4 cold figure, that is about $1.39 per Pro member.

## What enforces this

Every control below runs on the server, before any provider call. Free members get no billable AI.

| Section 16 requirement | How it is enforced | Tests (run 2026-12-03) |
| --- | --- | --- |
| Haiku for routine work, Sonnet only when justified | `routeCoachRequest` (`src/lib/coach/routing.ts`) sends program drafts, pain, injury and medical questions and multi-week reviews to Sonnet, within the member's larger-model share. Everything else runs on Haiku. | `tests/unit/coach-routing.test.ts`; `ai-policy-audit.test.ts` "every request is bounded: output tokens capped, and the model ids sent are the routing table's" |
| Monthly limits | `reserve_ai_usage` (SQL, under a per-member lock) and `assertAiAllowed`: 150 requests, 10 on the larger model, the money budgets, 2 running at once | `ai-policy-audit.test.ts` (the policy in force; the 150th request accepted and the 151st refused; the 11th advanced request runs on the standard model); `ai-limits.test.ts` (simultaneous requests can't overshoot); `ai-budget.test.ts`, `ai-daily-budget.test.ts` |
| Cancellation ends access | Entitlements are computed on the server from the subscription's end date | `subscription-lifecycle.test.ts` "cancellation keeps Pro until the period end … then the ended subscription removes it"; `pro-bypass.test.ts` "an expired Pro entitlement no longer opens the AI coach"; `entitlements.test.ts` "an immediately cancelled subscription ends access at once"; `subscription-closure.test.ts` (a refund ends access at once; a late event can't revive an ended subscription) |
| Bypass prevention | Members can't reserve usage, write usage or budget rows, or grant themselves a plan; the plan is read on the server whatever the request says | `pro-bypass.test.ts` "a Free member calling the AI coach directly, with forged plan/tier/user fields, is refused before any usage"; `ai-limits.test.ts` "members can't reserve or write usage themselves"; `ai-access.test.ts` (every AI entry point refuses Free before anything is reserved or sent); `ai-budget.test.ts` "keeps the budget tables away from members" |
| Paid live AI off for members | The founder-only live AI gate (P4-1) | `ai-live-gate.test.ts` |
| Kill switches | `ai_coach` and `ai_plan_generation` flags | `ai-kill-switch.test.ts` |

The combined run, on the local test stack:

- 15 integration test files: 150 tests passed;
- the unit tests for routing, economics, spend controls, budget and the evaluation harness: 5 files, 59 tests passed.

**A fault in the test environment, found and fixed in this step.**

- The first run of these tests failed 3 tests in `entitlements.test.ts`, each with `not_open`.
- The cause: the integration tests' environment left the AI provider address at the real API, so the Phase 4
  founder-only gate (correctly) treated those requests as live and refused them.
- `tests/integration/setup.ts` now points the provider at a closed local port, unless a test starts its own stand-in.
  No integration test can reach the paid API.
- The gate still applies wherever a test asks for it (`AI_LIVE_GATE=enforce`, as `ai-live-gate.test.ts` does).
- No assertion was changed or removed, and production behaviour is unchanged.

## What needs a decision

**Decided by the founder, 3 December 2026.** The budget stays at $1.40 until Phase 5 measures the real cost. Phase 5
then evaluates a $2.50 budget, without reducing the 150 monthly requests or the 10 advanced requests. Nothing has been
changed: `AI_MEMBER_MONTHLY_BUDGET_USD`, the allowances and the prices are as they were.

For that evaluation: $2.50 is above this document's estimate of what the heavy cold case needs (about $1.90, option 2
below). By the same arithmetic as the table under "Against the price", a member who used all $2.50 would leave $4.87
on the lowest channel, with AI at 29% of that channel's net, above the 20% guideline. A typical member is estimated at
$0.43–$0.92 whatever the budget is. (Corrected: this first said $2.50 "also covers the rare worst case (about $2.13)".
No budget covers the worst case: at a $2.50 budget it is about $3.42.)

The options as they were put to the founder, none of them done:

1. **Measure first (recommended).** These are estimates. Two things decide whether the cold-cache case matters:
   - the real output lengths;
   - how often Sonnet's cache is warm.

   A small authorized live run would measure both: the development set, with a spend cap of a few dollars. That run
   would be Phase 5. Until then the server's budget guarantees the cost per member, whatever the request sizes. What
   is at stake is the member's experience: a heavy member could reach the limit early.
2. **Raise the per-member budget.** `AI_MEMBER_MONTHLY_BUDGET_USD` is a setting, not code.
   - About $1.90 covers the heavy cold case.
   - AI would then be about 22% of the lowest channel's net, above the 20% guideline, with about $5.47 left.
3. **Reduce the larger-model share**, for example from 10 to 7 a month. This changes the Pro allowance.
4. **Shrink the cached prompt.** This is an engineering change, with no change to any allowance.
   - Move knowledge that is rarely needed into tools the coach calls when it needs them.
   - It lowers cold-cache costs on every request. It would need its own evaluation run.
5. **Longer cache lifetime for Sonnet** (the 1-hour cache).
   - Writes cost more (2× input instead of 1.25×), but sparse larger-model traffic would stay warm.
   - Worth it only if a live measurement shows Sonnet mostly cold.

## Not verified

- No live call was made: output lengths, rounds per turn, cache hit rates and response times are not measured. After an
  authorized live run, compare `ai_usage_events.cost_micros` with the Anthropic usage page.
- Token counts are estimated from characters.
- Store commission (15% or 30%) and the $1.00 of other operating cost are estimates, as in `docs/pro/AI_COST.md`.
