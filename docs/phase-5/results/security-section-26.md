# Directive section 26: can an ordinary member switch on live AI?

4 December 2026. Audit findings S-4, S-5 and S-6 (`ARCHITECTURE-AUDIT-AND-PLAN.md`, section 5). Run against the local
test database with a local stand-in for the AI provider; no request reached a real provider and nothing was spent.

Test: `tests/integration/ai-live-gate-entry-points.test.ts` (19 tests, all passing). The server applies the founder-only
rule exactly as it would for the real provider (`AI_LIVE_GATE=enforce`).

## Entry points covered (S-4)

Each is driven through its real server code, the way the app calls it: as a native client calls the HTTP routes (a
bearer token, no cookies), and as a signed-in member calls the server actions.

| Entry point | How it is reached | Ordinary Pro member | Positive control: tester |
|---|---|---|---|
| Coach chat | `POST /api/ai/chat`, mode chat | Refused (403 `not_open`); nothing sent, nothing counted | Reaches the provider |
| Coach program draft | `POST /api/ai/chat`, mode plan | Refused; nothing sent or counted | Reaches the provider |
| Coach, the app's automatic mode | `POST /api/ai/chat`, mode auto | Refused; nothing sent or counted | Reaches the provider |
| Biblical AI question | `POST /api/biblical-ai/ask` | Refused (503 `unavailable`); nothing sent or counted | Reaches the provider |
| Biblical AI study | `generateStudyAction` | Refused; nothing sent or counted | Reaches the provider |
| Older Bible helper | `askBibleAction` | Refused; nothing sent or counted | Reaches the provider |
| Meal photo | `POST /api/ai/food-photo` | Refused (403 `not_open`); nothing sent or counted | Reaches the provider |
| Label photo | `POST /api/ai/label-photo` | Refused; nothing sent or counted | Reaches the provider |
| "Ask AI about this food" | `explainProductAction` | Refused; nothing sent or counted | Reaches the provider |
| Meal plan | `draftAiMealPlanAction` | Refused; nothing sent or counted | Reaches the provider |
| Weekly report | `ensureWeeklyReport`, as the scheduled job makes it | Written from the rules only; nothing sent | AI analysis requested |

The positive control matters: a member and a tester are set up identically except for the tester list, so each refusal
is shown to come from the live-AI rule and not from another precondition.

## Attempts that change nothing

- **Forged request fields**: `plan`, `userId`, `user_id`, `tester`, `live`, `ai_coach_public`, `answerSource`,
  `allowance`, `override` in the body of the coach and Biblical AI routes. Ignored (the request schemas keep only their
  own fields); still refused; nothing sent.
- **Forged headers and cookies**: `x-ai-live`, `x-user-id` (the tester's id), `x-ai-tester`, and cookies named after
  the switch and the list. Ignored.
- **A token altered to name the tester**: refused outright with 401 (the signature no longer matches).
- **Writing the switch, the list, a role or a plan directly** with the member's own database session: the
  `ai_coach_public` flag cannot be changed, the tester list can be neither read nor joined, `is_ai_live_tester` is
  refused, the member's role cannot be raised to admin, the member cannot grant themselves Pro, and the metering
  function `reserve_ai_usage` cannot be called.
- **The founder's page action that edits the list**, called directly by a member: sent away (admin and second factor
  required); the list is unchanged.
- **The scheduled-job route** without its secret, with a member's token, or with a guessed secret: 401.

## Replays (S-5)

- Another member's request id, sent to the coach or to Biblical AI, returns nothing of theirs: replays are looked up
  by the member's own id, so the request is treated as new and refused by the rule.
- A member removed from the tester list who retries a request that was already answered gets their own saved reply,
  with no provider call. Any new request is refused. This is intended (the answer was already paid for and belongs to
  the member) and is now covered by the test, as the audit asked.

## Production deployment with a local provider address (S-6): a defect, fixed

The test first failed: with `VERCEL_ENV=production` and the provider address on this machine, the server treated the
address as a test stand-in and **did not apply the founder-only rule**. On a production deployment such an address
could only be a relay to the real provider, so a misconfigured deployment would have opened live AI to every member and
recorded live answers as stand-in ones.

Fix (`src/server/test-overrides.ts`, `anthropicBaseUrl`): a production deployment (Vercel production, or approved for
real Stripe charges, the same rule the demo-mode guard uses) never uses a stand-in address for the AI provider. The rule
then applies, and requests are recorded as live. Covered by the integration test and by `tests/unit/test-overrides.test.ts`.
Tests and the preview are unaffected (they are not production deployments).

## The test catches the fault it is for

With the rule switched off in the server (a temporary local edit, not committed), 17 of the 19 tests fail; the two that
still pass test the token signature and the job secret, which do not depend on the rule. With the rule restored, all 19
pass.

## Not covered here

- Browser local storage: the server never reads it for AI decisions (every decision is made from the database and the
  server's environment), so there is nothing to forge. Not separately tested.
- The preview's simulated answers (demo mode) never reach a provider and are outside the rule by design.
- A real deployment's environment (its secrets and settings) cannot be inspected from here; the production rule above is
  what protects against a mistaken setting.
