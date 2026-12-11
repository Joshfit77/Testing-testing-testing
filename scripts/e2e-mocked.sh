#!/usr/bin/env bash
# The browser suite as it must be run: against the production build, with the local AI (Anthropic) and food (Open Food
# Facts) mocks. Without the mocks, AI and food tests fail for the wrong reason. Needs `npm run build` and local Supabase.
#   bash scripts/e2e-mocked.sh [extra playwright args, e.g. e2e/coach.spec.ts]
# Optional: E2E_PORT (default 3015). The opt-in suites run with E2E_BUTTON_SWEEP=1 (tap every control) or E2E_DEMO=1.
set -uo pipefail
cd "$(dirname "$0")/.."
P=${E2E_PORT:-3015}; A=$((P + 1000)); O=$((P + 1001))
# Disk guard: screenshots, traces and reports fill a small disk fast, and a full disk loses logs and corrupts work in
# progress (the 11 December 2026 incident). Refuse to start below E2E_MIN_FREE_MB (default 500; 0 turns the check off).
MIN_FREE=${E2E_MIN_FREE_MB:-500}
FREE=$(df -Pm . 2>/dev/null | awk 'NR==2{print $4}')
if [ "$MIN_FREE" -gt 0 ] && [ -n "$FREE" ] && [ "$FREE" -lt "$MIN_FREE" ]; then
  echo "Only ${FREE} MB free here; the browser suite needs at least ${MIN_FREE} MB (set E2E_MIN_FREE_MB to change)."
  echo "Free space first, e.g. delete test-results/ and playwright-report/ from earlier runs."; exit 1
fi
# A server already answering on the port (a stale run) would be tested instead of this build: refuse to run.
if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:$P/" || true)" != "000" ]; then
  echo "Port $P is already serving (a stale server?); stop it or set E2E_PORT."; exit 1
fi
LOG=$(mktemp -t ngf-e2e-server.XXXXXX)
# In its own process group where setsid exists, so the exit trap stops the whole server: `next start` runs the actual
# server as a grandchild, which killing npx alone leaves running on the port.
LAUNCH=(); command -v setsid > /dev/null && LAUNCH=(setsid)
${LAUNCH[@]+"${LAUNCH[@]}"} env AUTH_RATE_LIMIT_SCALE=50 ANTHROPIC_API_KEY=e2e-test-key ANTHROPIC_BASE_URL=http://127.0.0.1:$A OFF_API_BASE_URL=http://127.0.0.1:$O \
  npx next start -p "$P" > "$LOG" 2>&1 &
SRV=$!
trap 'kill -- -$SRV 2>/dev/null; kill $SRV 2>/dev/null; pkill -P $SRV 2>/dev/null' EXIT
for _ in $(seq 1 60); do
  sleep 1
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$P/" || true)" = 200 ] && break
  if grep -q EADDRINUSE "$LOG"; then echo "Port $P is in use; set E2E_PORT."; exit 1; fi
done
E2E_BASE_URL=http://localhost:$P E2E_ANTHROPIC_MOCK_PORT=$A E2E_OFF_MOCK_PORT=$O \
  npx playwright test --project mobile --trace off "$@"
