# Audit: Phase 1–5 improvements that are off, bypassed or left out of evaluations

10 December 2026. Asked for by the founder with the Stage N approval: "audit all previous Phase 1–5 improvements for
features that may have been disabled, bypassed or unintentionally excluded from evaluations. I do not want to spend
time or money rebuilding functionality that already exists." No cost. Every finding below was checked in the code.
Nothing in this audit needs rebuilding: each item either already exists behind a switch, or is a gap in how the
evaluations reproduce the app.

## Summary

| Feature | In the app | In the evaluations | Finding | Action |
| --- | --- | --- | --- | --- |
| Small-model safety check (`AI_SAFETY_MODEL_CHECK`) | **On** by default since `e7f7064a` (9 Dec) | Coach: yes (the coach runner calls the app's own `coachTurn`). Biblical: **never** (the runner rebuilds the steps and did not ask it) | **Unintentionally excluded** from every Biblical evaluation. Earlier coach stages ran before it was on by default | **Fixed** (`a391fe1a`): `--model-check` in the Biblical runner asks it as the app does. Tested, no cost. To be used in the 336-item evaluation |
| Passage planner (`BIBLICAL_AI_PASSAGE_PLANNER`) | Off by default | Measured on retrieval (30 Nov, Stage P retrieval only); never in a live answer comparison until Stage N | Built and measured, **left off** | Stage N measured it live (`STAGE-N-RESULTS.md`); now **on in the private preview**, still off in the app's default and for members |
| Program catalog cache (`AI_CACHE_PROGRAM_CATALOG`) | Off | Built, with a cache-check case (`coach-draft-larger-1h-catalog`), **never run live** | Built, never measured | None now; a cache-check run would cost cents. Not proposed without need |
| 1-hour cache for the larger model (`AI_CACHE_LARGER_MODEL_TTL=1h`) | Off | Checked live in Stage P's cache check | Measured, **left off** by choice (the cold write costs more; `ECONOMICS-UPDATE-2026-12-09.md`) | None |
| Scalable app-wide budget | Off; the preview forces fixed limits | Tested without cost | **Off by the founder's instruction** | Keep off |
| Name-chapter retrieval candidates | Weight 0 (`EXPANSION_WEIGHTS.names`) | Measured on development sets | Built, **switched off** because it gave no gain | None |
| Retrieval round 3 patch | Not merged | Measured on development sets | No gain | None |
| Embeddings | None | Measured 30 Nov (`PASSAGE-PLANNER-INVESTIGATION.md`) | No new evidence of benefit | Keep out, as instructed |
| Food IQ score (`FOOD_IQ_SCORE`) | Off (experimental, labelled) | n/a | Off pending approval | None |
| Form analysis (`FORM_ANALYSIS_ENABLED = false`) | Off (development status) | n/a | Off by design | None |
| Database feature flags (Biblical AI, Friends, accountability, coach feedback, meal photo) | On in the private preview only; off for members | n/a | As intended | None |

## Details

**The Biblical safety check (the one real gap).** The app asks the small model on every Biblical question where the
fixed rules found no crisis, after the passage planner and before the answer, with the last two questions and any
shared text; a crisis it finds brings the crisis guidance and the crisis passages (`src/server/services/biblical-ai.ts`).
The evaluation runner (`scripts/eval/phase5-biblical-answers.ts`) reproduces the app's steps itself and never asked it,
so Stages B, E, D, V and N measured the Biblical AI's crisis recognition with the rules alone, which understates what
members get. With `--model-check` the runner now asks it in the same place, with the same arguments, and records
whether it was asked, answered and found a crisis. It is off by default so that earlier commands, Stage N included,
are unchanged. Its measured cost is $0.000068 a question (840 checks, `safety-model-check-pilot-762894c5.json`), about
$0.01 for the 166 Biblical items of the 336-item evaluation. The coach runner already goes through the app's own coach
code, so coach evaluations from 9 December on include the check; Stage D's coach results predate it (the handoff
records this: "all 3 misses were rules misses with the model check then off").

**Not a gap: the empty documents list in the Biblical runner.** Retrieval returns approved historical documents only
when an approved source is loaded, and none is, so the app sends none either.

**Embeddings** stay out: the 30 November measurement found no gain worth their cost, and nothing since changes that.
