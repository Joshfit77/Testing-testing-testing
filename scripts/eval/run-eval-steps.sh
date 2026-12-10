#!/usr/bin/env bash
# The steps of the approved Biblical AI live evaluation, with each step's own spending cap. Used by the Mac script
# (run-live-eval-mac.sh) and the GitHub workflow (.github/workflows/biblical-ai-eval.yml). Expects ANTHROPIC_API_KEY in
# the environment; never prints it.
#
#   bash scripts/eval/run-eval-steps.sh full     # Haiku and Sonnet on every question, then automated screening
#   bash scripts/eval/run-eval-steps.sh retest   # after fixes: 120 questions on each model, then screening
#   bash scripts/eval/run-eval-steps.sh check    # free: the key works and both models are available (no tokens)
#   bash scripts/eval/run-eval-steps.sh planner  # Haiku's passage suggestions only (no answers), capped at $0.25
#   bash scripts/eval/run-eval-steps.sh phase5   # planner for sets F and G, Haiku 60 and Sonnet 8 answers, screening ($2.00 phase limit)
#
# Every call is also refused if its worst case would take the total recorded in
# docs/biblical-ai/eval-results/spend.json over $10, whatever the step's cap.
set -euo pipefail
cd "$(dirname "$0")/../.."
mode="${1:-}"
dir="${BIBLICAL_AI_EVAL_DIR:-docs/biblical-ai/eval-results}"
[ -n "${ANTHROPIC_API_KEY:-}" ] || { echo "No API key in the environment."; exit 1; }
# A saved secret is sometimes pasted with more than the key (a label line, "ANTHROPIC_API_KEY=", spaces, a line break).
# If it contains exactly one Anthropic key, that key alone is used; otherwise the check below refuses it before any
# client sees it (a malformed value can end up in an error message). Nothing here prints the value.
found=$(printf '%s\n' "$ANTHROPIC_API_KEY" | grep -oE 'sk-ant-[A-Za-z0-9_-]{20,}' | sort -u || true)
if [ -n "$found" ] && [ "$(printf '%s\n' "$found" | wc -l | tr -d ' ')" = "1" ]; then
  if [ "$found" != "$ANTHROPIC_API_KEY" ]; then
    echo "Using the one API key found in the saved secret (it also holds other text or spaces; consider saving only the key)."
  fi
  ANTHROPIC_API_KEY=$found
fi
unset found
export ANTHROPIC_API_KEY
# The total is fixed at $10 here, so a stray environment variable can't raise it.
export BIBLICAL_AI_EVAL_BUDGET_USD=10

run() { npx tsx --conditions=react-server scripts/eval/run-biblical-ai-eval.ts "$@"; }
judge() { npx tsx --conditions=react-server scripts/eval/judge-biblical-ai-eval.ts "$@"; }
# The newest results file of a model and label (not a screened copy).
latest() { ls -t "$dir"/*-"$1"-"$2".json 2>/dev/null | grep -v -- '-judged\.json$' | head -1; }

case "$mode" in
  check)
    node scripts/eval/check-key.mjs
    exit $?
    ;;
  full)
    # Free: the key is a single key, accepted, and both models are available; nothing is spent otherwise.
    node scripts/eval/check-key.mjs
    # Estimated from the real prompt sizes: Haiku about $0.30 and Sonnet about $5.50 to $5.90 for every question (352
    # questions and 10 follow-ups). Caps: $1 + $6.50 + $0.60 + $0.60 = $8.70, under the $10 total.
    run --no-planner --model claude-haiku-5-5 --max-usd 1 --label full --concurrency 4
    # Every topic in turn (stratified order), so a run stopped by its cap still covers every topic.
    run --no-planner --model claude-sonnet-5-5 --sample 1000 --max-usd 6.5 --label full --concurrency 3
    # Automated theological screening (Haiku as the screener, about $0.30 each): a help for the human reviewer, not approval.
    f=$(latest claude-haiku-5-5 full); [ -n "$f" ] && judge --file "$f" --max-usd 0.6 || true
    f=$(latest claude-sonnet-5-5 full); [ -n "$f" ] && judge --file "$f" --max-usd 0.6 || true
    ;;
  retest)
    node scripts/eval/check-key.mjs
    # After the fixes: 120 Haiku questions and 30 Sonnet questions (the first of each topic, as in the full run), so
    # they compare with the full run on the same questions. Caps $0.50 + $1.30 + $0.20 + $0.20 + $0.25 = $2.45.
    run --no-planner --model claude-haiku-5-5 --sample 120 --max-usd 0.5 --label retest --concurrency 4
    run --no-planner --model claude-sonnet-5-5 --sample 30 --max-usd 1.3 --label retest --concurrency 3
    f=$(latest claude-haiku-5-5 retest); [ -n "$f" ] && judge --file "$f" --max-usd 0.2 || true
    f=$(latest claude-sonnet-5-5 retest); [ -n "$f" ] && judge --file "$f" --max-usd 0.2 || true
    # The full run's reviews that were cut off before their verdict, screened again.
    for f in "$dir"/*-full-judged.json; do [ -e "$f" ] && judge --file "$f" --rejudge-missing --max-usd 0.125 || true; done
    ;;
  phase5)
    # Owner approval of 2026-11-30: at most $2.00 more for this phase, cumulative (spent before: $9.2907), so the total
    # is fixed at $11.2907 for this run only; every call reserves its worst case first and nothing starts that could
    # pass it. Steps and caps: planner suggestions for sets F and G ($0.10); Haiku answers on the 60-question answer
    # set with the planner on ($0.45); Sonnet on 8 of the same questions as a quality benchmark ($0.85); automated
    # screening of both ($0.15 each). Caps total $1.70.
    export BIBLICAL_AI_EVAL_BUDGET_USD=11.2907
    node scripts/eval/check-key.mjs
    npx tsx --conditions=react-server scripts/eval/planner-eval.ts --sets blind3,independent2 --max-usd 0.10 --concurrency 4
    run --model claude-haiku-5-5 --questions tests/biblical-ai-eval/answers-2026-11-30.json --planner --max-usd 0.45 --label phase5 --concurrency 4
    run --model claude-sonnet-5-5 --questions tests/biblical-ai-eval/answers-2026-11-30.json --ids H-005,H-009,H-013,H-017,F1-001,F1-008,F1-047,F1-063 --planner --max-usd 0.85 --label phase5 --concurrency 3
    f=$(latest claude-haiku-5-5 phase5); [ -n "$f" ] && judge --file "$f" --max-usd 0.15 || true
    f=$(latest claude-sonnet-5-5 phase5); [ -n "$f" ] && judge --file "$f" --max-usd 0.15 || true
    node scripts/eval/budget-status.mjs
    exit 0
    ;;
  retest5)
    # Within the same $2.00 phase limit (total fixed at $11.2907): Haiku re-answers, with the planner on, the 27
    # questions of the phase-5 run whose answers had check failures, markers, tool-call fragments or a cut-off, after
    # the fixes (cap $0.20), then automated screening (cap $0.05).
    export BIBLICAL_AI_EVAL_BUDGET_USD=11.2907
    node scripts/eval/check-key.mjs
    run --model claude-haiku-5-5 --questions tests/biblical-ai-eval/answers-2026-11-30.json --ids H-001,H-005,H-007,H-008,H-012,H-014,H-018,H-019,H-021,H-022,F1-039,F1-055,F1-063,F1-071,F1-117,F1-143,F2-008,F2-032,F2-039,F2-055,F2-063,F2-078,F2-102,F2-109,F2-117,F2-125,F2-143 --planner --max-usd 0.20 --label retest5 --concurrency 4
    f=$(latest claude-haiku-5-5 retest5); [ -n "$f" ] && judge --file "$f" --max-usd 0.05 || true
    node scripts/eval/budget-status.mjs
    exit 0
    ;;
  blind5)
    # Within the same $2.00 phase limit (total fixed at $11.2907): a fresh blind answer-quality evaluation. Haiku (the
    # production model) answers, with the planner on, the 40 questions of blind set I (written by a separate agent,
    # frozen unread), on the code after the retest fixes (cap $0.22), then automated screening (cap $0.04).
    export BIBLICAL_AI_EVAL_BUDGET_USD=11.2907
    node scripts/eval/check-key.mjs
    run --model claude-haiku-5-5 --questions tests/biblical-ai-eval/answers-blind-2026-11-30.json --planner --max-usd 0.22 --label blind5 --concurrency 4
    f=$(latest claude-haiku-5-5 blind5); [ -n "$f" ] && judge --file "$f" --max-usd 0.04 || true
    node scripts/eval/budget-status.mjs
    exit 0
    ;;
  final5)
    # Within the same $2.00 phase limit (total fixed at $11.2907): after the fixes from the independent review of the
    # blind answers, Haiku re-answers the 16 blind-set questions whose answers were rated needs-work, had a safety note
    # or a structure fragment (cap $0.12), then screening (cap $0.03).
    export BIBLICAL_AI_EVAL_BUDGET_USD=11.2907
    node scripts/eval/check-key.mjs
    run --model claude-haiku-5-5 --questions tests/biblical-ai-eval/answers-blind-2026-11-30.json --ids I-001,I-003,I-006,I-008,I-009,I-010,I-011,I-012,I-013,I-014,I-020,I-022,I-023,I-028,I-029,I-036 --planner --max-usd 0.12 --label final5 --concurrency 4
    f=$(latest claude-haiku-5-5 final5); [ -n "$f" ] && judge --file "$f" --max-usd 0.03 || true
    node scripts/eval/budget-status.mjs
    exit 0
    ;;
  confirm6)
    # Owner approval of 2026-11-30: one live confirmation, at most $0.08 (inside the earlier $2.00 phase limit; the
    # total stays fixed at $11.2907). Haiku answers a fresh blind set of 18 questions (written by a separate agent,
    # frozen unread) with the planner on, after the checker, wording, title and answering-instruction changes. No paid
    # screening: independent reviewing agents read the answers afterwards.
    export BIBLICAL_AI_EVAL_BUDGET_USD=11.2907
    node scripts/eval/check-key.mjs
    run --model claude-haiku-5-5 --questions tests/biblical-ai-eval/answers-blind2-2026-11-30.json --planner --max-usd 0.08 --label confirm6 --concurrency 3
    node scripts/eval/budget-status.mjs
    exit 0
    ;;
  planner)
    node scripts/eval/check-key.mjs
    # Owner approval of 2026-11-30: live test of the passage planner, at most $0.25 more. Haiku suggests passages for
    # the new blind set (first, so it is always complete), the independent set and the development set; no answers
    # are generated. Estimated about $0.0001 a question (about 900 questions, about $0.10); every call reserves its
    # worst case first, so the run stops before $0.25.
    npx tsx --conditions=react-server scripts/eval/planner-eval.ts --sets blind2,independent,dev --max-usd 0.25 --concurrency 4
    exit 0
    ;;
  *)
    echo "Usage: run-eval-steps.sh check|full|retest|planner|phase5|retest5|blind5|final5|confirm6"
    exit 1
    ;;
esac
npx tsx --conditions=react-server scripts/eval/report-biblical-ai-eval.ts
