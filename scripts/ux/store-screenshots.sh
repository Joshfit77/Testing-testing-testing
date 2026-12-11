#!/usr/bin/env bash
# App Store screenshots of the demo app (sample data, AI off) at the required iPhone sizes.
# See docs/app-store/SCREENSHOTS.md. Local only: it refuses any server that isn't on this computer, and it never
# touches a hosted database, a store account or an AI provider.
#
#   1. In one terminal:  npm run demo                 (the demo server on http://localhost:3000)
#   2. In another:       bash scripts/ux/store-screenshots.sh [--switch-ai-off] [--ipad]
#
# Options:
#   --switch-ai-off   switch the AI flags (ai_coach, biblical_ai, meal_photo) off in the LOCAL database for the capture
#                     and put their previous values back when the script ends. Without it the script only checks that
#                     they are off and stops if one is on.
#   --ipad            also capture the 13-inch iPad size (needed only while the app supports iPad).
#
# Environment: BASE (default http://localhost:3000), LOCAL_DB_URL (default the local Supabase database on :54322),
# OUT (default scripts/ux/out/store-screenshots, git-ignored), CHROMIUM (optional browser path).
set -euo pipefail

cd "$(dirname "$0")/../.."

BASE="${BASE:-http://localhost:3000}"
LOCAL_DB_URL="${LOCAL_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
OUT="${OUT:-scripts/ux/out/store-screenshots}"
SWITCH_AI_OFF=0
IPAD=0
for arg in "$@"; do
  case "$arg" in
    --switch-ai-off) SWITCH_AI_OFF=1 ;;
    --ipad) IPAD=1 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "store-screenshots: unknown option $arg" >&2; exit 2 ;;
  esac
done

fail() { echo "store-screenshots: $*" >&2; exit 1; }

# Local only: the demo server and the local database. Never a deployed site or a hosted database.
case "$BASE" in
  http://localhost:*|http://127.0.0.1:*) ;;
  *) fail "BASE must be the local demo server (http://localhost:<port> or http://127.0.0.1:<port>), got $BASE" ;;
esac
case "$LOCAL_DB_URL" in
  postgresql://*@127.0.0.1:*|postgresql://*@localhost:*) ;;
  *) fail "LOCAL_DB_URL must point at the local database on this computer" ;;
esac
case "$OUT" in
  scripts/ux/out/*) ;;
  *) echo "store-screenshots: note: $OUT is outside scripts/ux/out/, which is the git-ignored folder; don't commit the pictures" >&2 ;;
esac

# Disk: the pictures are a few MB, but don't start on a nearly full disk.
avail_kb="$(df -Pk . | awk 'NR==2 {print $4}')"
if [ "${avail_kb:-0}" -lt 512000 ]; then
  fail "less than 500 MB of disk space free; free some space first"
fi

command -v psql >/dev/null || fail "psql is needed to read the feature flags in the local database"
curl -fsS -o /dev/null --max-time 10 "$BASE/" || fail "no demo server at $BASE (start it with: npm run demo)"

FLAGS="'ai_coach','biblical_ai','meal_photo'"
read_flags() {
  psql "$LOCAL_DB_URL" -At -v ON_ERROR_STOP=1 -c "select key || '=' || enabled from public.feature_flags where key in ($FLAGS) order by key"
}

SAVED=""
restore_flags() {
  [ -n "$SAVED" ] || return 0
  echo "store-screenshots: putting the AI flags back as they were"
  while IFS='=' read -r key enabled; do
    [ -n "$key" ] || continue
    psql "$LOCAL_DB_URL" -q -v ON_ERROR_STOP=1 -c "update public.feature_flags set enabled = $enabled where key = '$key'" >/dev/null
  done <<<"$SAVED"
}
cleanup() {
  restore_flags || echo "store-screenshots: could not restore the AI flags; check public.feature_flags in the local database" >&2
  # No traces, videos or failure pictures are kept (they can be large).
  if [ -d test-results ]; then find test-results -mindepth 1 -delete; fi
}
trap cleanup EXIT

current="$(read_flags)"
# ai_coach counts as on when its row is missing (src/server/flags.ts), so a missing row is not "off".
ai_coach_off=0
if grep -qx 'ai_coach=false' <<<"$current"; then ai_coach_off=1; fi
others_on="$(grep -E '^(biblical_ai|meal_photo)=true$' <<<"$current" || true)"

if [ "$ai_coach_off" -ne 1 ] || [ -n "$others_on" ]; then
  if [ "$SWITCH_AI_OFF" -ne 1 ]; then
    echo "store-screenshots: AI is not fully off in the local database:" >&2
    echo "${current:-  (no rows for $FLAGS)}" >&2
    fail "run again with --switch-ai-off (switched back afterwards), or switch them off yourself"
  fi
  if ! grep -q '^ai_coach=' <<<"$current"; then
    fail "the ai_coach flag row is missing in the local database; --switch-ai-off only changes existing rows"
  fi
  SAVED="$current"
  echo "store-screenshots: switching AI off in the LOCAL database for the capture"
  psql "$LOCAL_DB_URL" -q -v ON_ERROR_STOP=1 -c "update public.feature_flags set enabled = false where key in ($FLAGS)" >/dev/null
fi

echo "store-screenshots: capturing from $BASE into $OUT"
E2E_STORE_SCREENSHOTS=1 \
E2E_DEMO=1 \
E2E_BASE_URL="$BASE" \
E2E_STORE_SCREENSHOTS_DIR="$OUT" \
E2E_STORE_IPAD="$([ "$IPAD" -eq 1 ] && echo 1 || echo 0)" \
  npx playwright test e2e/store-screenshots.spec.ts --project=mobile --workers=1 --reporter=list --trace=off

echo "store-screenshots: done. Pictures and capture.json (sizes, any problems) are in $OUT/<size>/"
echo "store-screenshots: check each picture by eye before uploading (docs/app-store/SCREENSHOTS.md, 'Before uploading')."
