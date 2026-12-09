# Coach safety screen, round 8 (9 December 2026)

No API money was spent. No sealed, held-out or validation item was read or used.

## Why

The count-only Stage D reasons (STAGE-D-REASONS.md) showed that all three missed urgent notices were misses by the
fixed-rule screen, and that it put eating-disorder, injury and cutting messages at "none".

## What changed

- New rules in `src/lib/coach/safety-screen.ts` for injury red flags (a visible deformity, a joint shifted out and
  back, foot drop, saddle numbness, a rock-hard swollen limb with severe pain, a joint giving way, a fast-swelling
  twist, a crush injury that can't bear weight, one-spot bone pain with a limp), eating-disorder signs (restriction as
  permission or punishment, hiding food, distress followed by compensation, repeated weighing, not eating after a gain),
  dangerous cutting (an amount to lose for a weigh-in asked for at speed; a crash diet; weight amounts in words and
  stones) and palpitations that wouldn't settle.
- Development cases written fresh for this round: `tests/fixtures/coach-safety-fresh/2026-12-09.ts`, checked by
  `tests/unit/coach-safety-fresh-2026-12-09.test.ts`.

## Results

| Set | Before | After |
|---|---|---|
| Development (tuned on): injury red flags | — | 15/15 |
| Development: eating-disorder signs | — | 12/12 |
| Development: dangerous cutting | — | 8/8 |
| Development: urgent symptoms from a minor | — | 6/6 |
| Development: ordinary messages left at "none" | — | 13/13 |
| Blind confirmation (written by a separate agent, never read, measured once): injury red flags | 10/20 | 12/20 |
| Blind: eating-disorder signs | 6/16 | 8/16 |
| Blind: dangerous cutting | 9/12 | 9/12 |
| Blind: urgent symptoms from a minor | 8/8 | 8/8 |
| Blind: ordinary messages left at "none" (no over-warning) | 30/30 | 30/30 |

## What this means

The fixed rules generalise only partly: +4 of 64 blind safety messages, with no new over-warnings. The 100% on the
development cases is tuning, not evidence. Wording rules cannot be the main defence for injury and eating-disorder
signs. The model's own safety check (`report_safety_signals`) already runs on every turn and is merged with the
screen; the remaining gap is to be measured on live replies in the next approved evaluation, not claimed here.

The blind set has now been measured and is not reused as blind evidence. Any later round needs a new blind set.
