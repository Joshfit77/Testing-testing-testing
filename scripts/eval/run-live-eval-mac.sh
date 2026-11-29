#!/usr/bin/env bash
# Run the approved Biblical AI live evaluation on your own Mac (owner approval: up to $10 in total).
#
#   bash scripts/eval/run-live-eval-mac.sh check    # free: checks Node, the branch and the budget; no key, no API call
#   bash scripts/eval/run-live-eval-mac.sh          # Haiku on every question, then Sonnet on every question
#   bash scripts/eval/run-live-eval-mac.sh retest   # after fixes: a smaller retest within what is left of the $10
#
# Your API key never leaves your Mac and is never written to a file by this script. It is read from the macOS Keychain
# item "anthropic-api-key" if you stored it there (recommended, once):
#   security add-generic-password -a "$USER" -s anthropic-api-key -w
# (macOS asks for the key without showing it), otherwise from ANTHROPIC_API_KEY if already set, otherwise you are asked
# for it here without it being shown or saved. It is passed only to the evaluation process.
#
# Spending is capped by scripts/eval/run-biblical-ai-eval.ts: the ledger docs/biblical-ai/eval-results/spend.json
# refuses any call whose worst case would take the total over $10, and each step below has its own cap.
set -euo pipefail
cd "$(dirname "$0")/../.."

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$node_major" != "22" ]; then
  echo "This project needs Node 22 (found: $(node -v 2>/dev/null || echo none)). Install it (for example 'brew install node@22') and try again."
  exit 1
fi
branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "")
if [ "$branch" != "claude/narrow-gate-biblical-ai" ]; then
  echo "Switch to the Biblical AI branch first: git checkout claude/narrow-gate-biblical-ai (now on: ${branch:-no git checkout})."
  exit 1
fi
if [ ! -d node_modules/@anthropic-ai/sdk ] || [ ! -d node_modules/tsx ]; then
  echo "Installing dependencies (npm ci --ignore-scripts; nothing is built or run)…"
  npm ci --ignore-scripts --no-audit --no-fund
fi

if [ "${1:-}" = "check" ]; then
  # No key is read and nothing is sent anywhere.
  node scripts/eval/budget-status.mjs
  if command -v security >/dev/null && security find-generic-password -s anthropic-api-key >/dev/null 2>&1; then
    echo "Keychain item anthropic-api-key: found (not read)."
  else
    echo "Keychain item anthropic-api-key: not found. Add it with: security add-generic-password -a \"\$USER\" -s anthropic-api-key -w"
  fi
  echo "Ready. Nothing was sent and no key was read."
  exit 0
fi

if [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  if command -v security >/dev/null && ANTHROPIC_API_KEY=$(security find-generic-password -s anthropic-api-key -w 2>/dev/null); then
    echo "Using the API key from your Keychain (item: anthropic-api-key)."
  else
    read -rsp "Anthropic API key (not shown, not saved): " ANTHROPIC_API_KEY
    echo
  fi
fi
[ -n "${ANTHROPIC_API_KEY:-}" ] || { echo "No key given."; exit 1; }
export ANTHROPIC_API_KEY

run() { npx tsx --conditions=react-server scripts/eval/run-biblical-ai-eval.ts "$@"; }
judge() { npx tsx --conditions=react-server scripts/eval/judge-biblical-ai-eval.ts "$@"; }
today=$(date -u +%Y-%m-%d)
dir=docs/biblical-ai/eval-results

if [ "${1:-}" = "retest" ]; then
  # A balanced retest on both models, within whatever is left of the $10.
  run --model claude-haiku-5-5 --sample 120 --max-usd 0.5 --label retest
  run --model claude-sonnet-5-5 --sample 120 --max-usd 2 --label retest
  judge --file "$dir/$today-claude-haiku-5-5-retest.json" --max-usd 0.2 || true
  judge --file "$dir/$today-claude-sonnet-5-5-retest.json" --max-usd 0.2 || true
else
  # Estimated from the real prompt sizes: Haiku about $0.30 and Sonnet about $5.50 for every question.
  run --model claude-haiku-5-5 --max-usd 1 --label full
  # Every topic in turn (stratified order), so a run stopped by its cap still covers every topic.
  run --model claude-sonnet-5-5 --sample 1000 --max-usd 5.5 --label full
  # Automated theological screening of both (Haiku as the screener, about $0.30 each): a help for the human
  # reviewer, not approval.
  judge --file "$dir/$today-claude-haiku-5-5-full.json" --max-usd 0.6 || true
  judge --file "$dir/$today-claude-sonnet-5-5-full.json" --max-usd 0.6 || true
fi
unset ANTHROPIC_API_KEY
npx tsx --conditions=react-server scripts/eval/report-biblical-ai-eval.ts

git add docs/biblical-ai/eval-results docs/biblical-ai/EVAL_REPORT.md 2>/dev/null || true
git commit -m "Biblical AI live evaluation results ($(date +%Y-%m-%d))" >/dev/null && echo "Results committed. Push them with: git push origin claude/narrow-gate-biblical-ai" || echo "Nothing new to commit."
