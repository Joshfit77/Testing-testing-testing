# Biblical AI: independent audit of the spending caps (2026-11-30)

A separate reviewing agent read the Biblical AI service, the shared AI request wrapper, the budget migrations and the
chat screen, without changing anything. Each finding was then checked against the code before anything was changed.
This is an engineering review by an AI agent, not a security certification.

## Findings and what was done

| # | Finding | Status |
|---|---|---|
| H1 | A question the member cancelled after it was sent, or that the model declined, was charged only to the app's totals: the member's own monthly budget, AI message pool and larger-model share never saw it. A Pro member who cancelled every deep study could run the larger model up to the daily question limit every day | **Fixed.** Such a request is now charged to the member's own allowance (`chargeMember`, opt-in on the shared wrapper; other AI features unchanged). Integration test |
| M2 | Budget was held at a generic figure while an answer ran (below the measured cost of a deep study), and no per-request ceiling was wired on this path | **Fixed in part.** The hold is now the measured cost ($0.0045 everyday, $0.090 deep). The most one request can cost is bounded by the answer-length limits and the number of attempts; a unit test fixes those ceilings (under $0.15 on the everyday model, under $0.75 for a deep study on the larger one). Spending above the hold is recorded in full, so an overshoot is limited to the two requests a member can have running |
| M3 | What had been billed before a later attempt failed was lost, the planner's cost included | **Fixed** (`billedSoFar`, `onCost`). Integration test |
| M4 | A study that ran out of time was counted while the message said it wasn't | **Fixed.** It isn't counted and says so; one the member cancels is counted and says so. Integration test |
| M5 | A cancel said only "Cancelled." though the question may count; a time-out promised "you won't be counted twice", which wasn't true | **Fixed.** The messages say what happens and the count on screen is reloaded |
| M6 | The limit message named both limits without saying which was reached or when questions come back; the footer said "the next 24 hours" for a used-up month; Pro members saw a dangling "includes more." | **Fixed.** Unit tests |
| L7 | The passages-only fallback isn't counted against the daily questions | **Accepted, as before** (the member gets no AI text; the money budget and the monthly pool still count it) |
| L8 | A deep study answered by the everyday model, once the month's larger-model share is used, wasn't announced | **Fixed.** A note on the answer says so and gives the date |
| L9 | One counter truncates the month in the database session's time zone | **Not changed.** Supabase databases run in UTC; confirm on the production database before launch |
| – | The SDK's own retries of a failed network call aren't metered | **Not changed.** Failed calls are normally not billed; the app's totals come from the provider's usage figures for every call that returns |
| – | A deep study that runs past the server's time limit is charged to the app's totals, not the member (it isn't the member's doing) | **By design.** At most two can run at once per member; the app's daily limit bounds it |

## Verified as not a problem

Reservations are atomic (advisory locks in the database). A replayed request id is answered once. Depth, plan and model
are decided on the server, also for direct server-action calls. Members can't write the counters. Negative costs are
clamped. Costs come from the provider's usage figures. Input size is bounded.

## What a member sees at each limit

| Limit | Message |
|---|---|
| Daily questions | "You've used today's 3 Biblical AI questions. They come back over the next 24 hours. The Bible is always free to read and search." |
| Monthly questions | "You've used this month's 60 Biblical AI questions. They come back on 1 December. The Bible is always free to read and search." |
| Shared monthly AI messages (Pro) | "You've used all 150 AI messages for this month. They come back on 1 December. The Bible is always free to read and search." |
| Too many at once | "That's a lot of questions at once. Please wait a minute." |
| Member's monthly AI budget | "This month's AI capacity is used up early, because of several unusually long requests. It renews on {date}; nothing extra is charged and everything else in the app keeps working." |
| App-wide daily limit | "AI features are paused for everyone for the rest of today (they resume at midnight UTC). Everything else in the app keeps working as usual." |
| Feature off | Pages are "not found"; the route answers "Biblical AI is temporarily unavailable. The Bible is free to read and search." |
| AI data sharing off | "Allow AI data sharing first: choose Allow on the Biblical AI screen. Reading and searching the Bible never need it." |
| Cancelled | "Cancelled. A question already sent to the AI still counts toward your limit." |

No message shows a dollar amount.

## Not covered by an automated test

The Free $0.30 money cap and the app-wide daily limit reached through Biblical AI (the same database function
enforces them for every AI feature and is tested for the AI Coach; no test drives them through this path); two
different questions racing the daily counter (the database lock covers it; likewise untested through this path).
