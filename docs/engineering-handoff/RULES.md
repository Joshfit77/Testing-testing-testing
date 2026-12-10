# Rules for every handoff reviewer (read first, follow exactly)

Repository checkout: /tmp/claude-0/-home-user-Testing-testing-testing/b5f7be41-8a07-5fa2-949c-491c9ac58107/scratchpad/rc
(branch claude/sharp-cray-8y0uuv, commit 2fa01260, identical in content to main d22dd87e). Start every shell command with
`cd <that path> || exit 1`. READ-ONLY: do not edit, create, commit, push, stash, checkout or reset anything in the repository.
Write your output ONLY to the file named in your task, under .../scratchpad/handoff-drafts/.

## Never open, print, grep the contents of, or decompress (evaluation integrity; non-negotiable)
- Any `*.sealed.json.gz` file anywhere, and anything under tests/fixtures/stage-f/ except MANIFEST.json and spec.ts
  (spec.ts only for counts/structure), tests/fixtures/stage-e/ except MANIFEST.json.
- tests/fixtures/coach-eval/held-out.ts, tests/fixtures/coach-safety/held-out.ts, tests/fixtures/coach-intent/held-out.ts,
  tests/biblical-ai-eval/retrieval-heldout.ts, any other file with "held-out", "heldout", "validation", "blind" or
  "sealed" in its path, every MANIFEST.json except the two named above, tests/fixtures/coach-phase5*,
  tests/biblical-ai-eval/phase5-* (except phase5-2026-12/spec.ts), tests/fixtures/safety-challenge-2026-12d,
  tests/fixtures/safety-emergency, tests/unit/biblical-ai-retrieval-heldout-key.test.ts, tests/unit/coach-eval-set.test.ts.
- Everything under docs/phase-5/results/ and docs/phase-5/eval-requests/ and docs/biblical-ai/eval-requests/
  (use the markdown reports in docs/phase-5/*.md instead).
- No recursive grep/rg over tests/ (it would surface sealed or held-out content). Grep src/, scripts/, supabase/, docs/
  (excluding docs/phase-5/results), ios/, android/, .github/ freely. To learn what tests exist, list file NAMES only
  (e.g. `ls tests/unit tests/integration e2e`), and open a specific test file only if its name does not match the list above.
- Do not run: any evaluation script (scripts/eval/*, scripts/ai-eval/*), anything with --final, --set heldout, --misses,
  any GitHub workflow, any paid API, `npx playwright`, or anything that needs ANTHROPIC/Stripe/RevenueCat keys.
  Unit tests or tsc may be run only if your task says so. Never print environment variables or .env.local values.
- Do not read agent output files (tasks/*.output) or anything else in the scratchpad except this RULES file and your own output.

## Writing rules
- Evidence-based: every claim cites a file path (and line where useful) or a named doc. If you could not verify something,
  say "unverified" and why. Never invent results, numbers, studies or test outcomes. Never claim 100% accuracy or security.
- Distinguish: verified by running/reading code now vs. reported in an existing doc (name it) vs. unverified.
- Do not include secrets or key values; environment variable NAMES are fine.
- No AI model identifiers or vendor model names in prose (say "the smaller model" / "the larger model").
- Use they/them for people. Plain, concise engineering English; tables where they help.
- Return to the caller a summary of at most 25 lines: the file you wrote, its sections, and the 5-10 most important findings.
