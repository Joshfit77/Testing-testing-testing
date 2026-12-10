#!/usr/bin/env bash
# The private preview, started automatically in a GitHub Codespace (.devcontainer/devcontainer.json) and by nothing
# else: the real app in demo mode (sample member, Free/Pro switch, purchases off, AI replies simulated and labelled)
# with its own throwaway database, all behind the codespace's one private address. docs/PREVIEW.md.
#
# It never talks to a hosted database, Stripe or RevenueCat, and holds no real member's data. It talks to an AI provider
# only for the founder's own account, and only once the founder has added the preview's own key as a Codespaces secret
# (preview_live_ai in lib.sh; src/lib/demo/preview-live-ai.ts), within the preview's own small spending limits.
# Every step that can fail is retried or repaired here, so a start never needs anyone to type a command.
set -uo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .preview

# In a codespace, take the latest version of this branch first, so updating the preview is just stopping the codespace
# and opening it again. Never anywhere else (PREVIEW_SELF_UPDATE=1 is for the check that tests this). Nothing edited
# in the codespace is ever overwritten or moved: git only fast-forwards, and refuses by itself when an edited file
# stands in the way; that refusal is kept in .preview/update-problem and shown on the test guide and in the report.
# The script then starts again from the updated copy (the whole block is read before any of it runs).
if { [ -n "${CODESPACE_NAME:-}" ] || [ -n "${PREVIEW_SELF_UPDATE:-}" ]; } && [ -z "${PREVIEW_UPDATED:-}" ]; then
  {
    echo "--- $(date -u +%FT%TZ) at $(git rev-parse --short HEAD 2>/dev/null)" >> .preview/update.log
    rm -f .preview/update-problem
    updated=""
    for attempt in 1 2 3; do
      if git pull --ff-only >> .preview/update.log 2>&1; then updated=1; break; fi
      sleep 5
    done
    [ -n "$updated" ] || echo "This codespace could not take the latest version (see the end of the update log)." > .preview/update-problem
    PREVIEW_UPDATED=1 exec bash "$0" "$@"
  }
fi

# What is running, shown on the waiting page and at the foot of the test guide, so it can be read out if needed.
export PREVIEW_VERSION="$(TZ=UTC git log -1 --format='%h, %cd' --date=format-local:'%-d %b %Y %H:%M UTC' 2>/dev/null || echo unknown)"
[ -f .preview/update-problem ] && PREVIEW_VERSION="${PREVIEW_VERSION} (could not check for a newer version)"

PORT=3000
APP_PORT=3001
if [ -n "${CODESPACE_NAME:-}" ]; then
  ORIGIN="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  ORIGIN="${PREVIEW_PUBLIC_ORIGIN:-http://localhost:${PORT}}"
fi
export PREVIEW_PUBLIC_ORIGIN="$ORIGIN" PREVIEW_PORT="$PORT" PREVIEW_APP_PORT="$APP_PORT" PREVIEW_STATUS_FILE=".preview/status.json"
. scripts/preview/lib.sh

# A start that fails is tried again from the top, twice, before the waiting page reports it: most failures here are
# a service that wasn't ready yet (Docker after the machine woke, a download cut short).
ATTEMPT="${PREVIEW_ATTEMPT:-1}"
fail() {
  if [ "$ATTEMPT" -lt 3 ]; then
    say "$1" "$2; trying again in a moment (attempt $((ATTEMPT + 1)) of 3)"
    sleep 20
    PREVIEW_UPDATED=1 PREVIEW_ATTEMPT=$((ATTEMPT + 1)) exec bash "$0"
  fi
  say "$1" "$2" false true
  exit 1
}

# One start at a time: a second one (the codespace starting twice, or the watchdog) waits for the first.
exec 9> .preview/start.lock
flock -w 1800 9 || fail "Starting" "another start is still running"

stop_pid .preview/watchdog.pid
stop_pid .preview/app.pid
stop_pid .preview/front-door.pid

# The front door first, so the browser tab that opens has something to show while the rest gets ready.
say "Starting the test database" "waiting for Docker"
start_front_door

docker_ready || fail "Starting the test database" "Docker did not start"
# The app's packages: installed when missing, and again when an update changed the list of them.
LOCK="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ ! -d node_modules ] || { [ -f .preview/packages ] && [ "$(cat .preview/packages)" != "$LOCK" ]; }; then
  say "Starting the test database" "installing the app's packages"
  npm ci >> .preview/install.log 2>&1 || npm ci >> .preview/install.log 2>&1 || fail "Starting the test database" "the packages could not be installed"
fi
echo "$LOCK" > .preview/packages

say "Starting the test database" "downloading and starting it (the longest step the first time)"
start_database || fail "Starting the test database" "the database did not start"
load_database_env || fail "Starting the test database" "refusing: not a local database"

# An update can bring database changes: they are added to the test database this codespace already has, and what was
# logged in it stays. If they can't be added, the test database is rebuilt from nothing and the sample member is
# loaded again below, as in a new codespace (what was logged in this preview is lost in that one case).
if ! database_up_to_date; then
  say "Starting the test database" "rebuilding it for this version (the sample data is loaded again)"
  echo "[preview] $(date -u +%FT%TZ) this version's database changes could not be added; the test database is rebuilt" >> .preview/database.log
  { npx supabase db reset >> .preview/database.log 2>&1 && load_database_env; } || fail "Starting the test database" "the database could not be brought up to date"
  rm -f .preview/seeded
fi

# The local key for stored-memory encryption: made once per codespace, never committed, never shown.
[ -f .preview/memory.key ] || (umask 077; openssl rand -base64 32 > .preview/memory.key)

# The sample member: loaded once, so what you log in the preview is still there after the codespace sleeps and wakes
# (Reset demo, in the app's demo bar, puts the sample member back at any time). If the sample member can't sign in
# (the database lost its data, or a first start was cut short), it is loaded again; if even that fails, the test
# database is rebuilt from nothing and loaded once more.
export DEMO_CREDENTIALS_FILE=".demo-credentials.local" DEMO_BIBLICAL_AI=on
seed() { NEXT_PUBLIC_SUPABASE_URL="$API_URL" npx tsx --conditions=react-server scripts/demo/seed-demo.ts >> .preview/seed.log 2>&1; }
load_credentials
if [ ! -f .preview/seeded ] || ! sample_member_signs_in; then
  say "Loading the sample member"
  if ! seed; then
    say "Loading the sample member" "rebuilding the test database first"
    npx supabase db reset >> .preview/database.log 2>&1 || { npx supabase stop --no-backup >> .preview/database.log 2>&1; start_database; }
    load_database_env && seed || fail "Loading the sample member" "the sample data could not be loaded"
  fi
  load_credentials
  sample_member_signs_in || fail "Loading the sample member" "the sample member could not sign in"
  date > .preview/seeded
fi
# Everything that is built but not yet released is on in this test database only, so it can be tried here.
unreleased_features_on
# Live AI for the founder's own account, when the founder has added the preview's key as a Codespaces secret (otherwise,
# and if anything about it fails, every AI reply stays simulated and labelled). docs/phase-5/FOUNDER-TEST-GUIDE.md.
preview_live_ai

write_app_env
# The public address is built into the app, so it is rebuilt only when the address or the code changes, or when the
# build in .next is not the one the preview made (someone ran "npm run build" in this folder: that build is a
# production build without the preview in it, and it would be served here as if it were the preview).
BUILT_FOR="${ORIGIN} $(git rev-parse HEAD 2>/dev/null || echo unknown)"
if [ ! -f .next/BUILD_ID ] || [ "$(cat .preview/built-for 2>/dev/null)" != "$BUILT_FOR" ] || [ "$(cat .next/BUILD_ID)" != "$(cat .preview/built-id 2>/dev/null)" ]; then
  say "Building the app" "about 5 minutes"
  rm -f .preview/built-for .preview/built-id
  # A build that fails, or that finishes but does not pass its check, is thrown away and made again from nothing, once.
  # The second one is used as it is (its check is only written to the log), so the check can never keep the app shut.
  { build_app && build_sound; } || {
    say "Building the app" "building it again from a clean start (a few more minutes)"
    rm -rf .next
    build_app && { build_sound || true; }
  } || fail "Building the app" "the build failed"
  cat .next/BUILD_ID > .preview/built-id
  echo "$BUILT_FOR" > .preview/built-for
fi

say "Opening the app"
start_app || { sleep 3; start_app; } || fail "Opening the app" "the app did not start"
say "Opening the app" "ready" true
echo "[preview] Narrow Gate Fitness preview: ${ORIGIN}"

# Keeps it running: restarts the front door, the app or the test database if one of them stops.
flock -u 9
nohup bash scripts/preview/watchdog.sh >> .preview/watchdog.log 2>&1 9>&- &
echo $! > .preview/watchdog.pid
