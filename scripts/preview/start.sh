#!/usr/bin/env bash
# The private preview, started automatically in a GitHub Codespace (.devcontainer/devcontainer.json) and by nothing
# else: the real app in demo mode (sample member, Free/Pro switch, purchases off, AI replies simulated and labelled)
# with its own throwaway database, all behind the codespace's one private address. docs/PREVIEW.md.
#
# It never talks to a hosted database, Stripe, RevenueCat or an AI provider, and holds no real member's data.
set -uo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .preview

# In a codespace, take the latest version of this branch first, so updating the preview is just stopping the codespace
# and opening it again. Only when nothing was edited there, and never anywhere else. The script then starts again from
# the updated copy (the whole block is read before any of it runs).
if [ -n "${CODESPACE_NAME:-}" ] && [ -z "${PREVIEW_UPDATED:-}" ]; then
  {
    if [ -z "$(git status --porcelain 2>/dev/null)" ]; then git pull --ff-only >> .preview/update.log 2>&1 || true; fi
    PREVIEW_UPDATED=1 exec bash "$0" "$@"
  }
fi
PORT=3000
APP_PORT=3001
if [ -n "${CODESPACE_NAME:-}" ]; then
  ORIGIN="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  ORIGIN="${PREVIEW_PUBLIC_ORIGIN:-http://localhost:${PORT}}"
fi
export PREVIEW_PUBLIC_ORIGIN="$ORIGIN" PREVIEW_PORT="$PORT" PREVIEW_APP_PORT="$APP_PORT" PREVIEW_STATUS_FILE=".preview/status.json"

say() { # step, detail, ready, failed
  printf '{"step":"%s","detail":"%s","ready":%s,"failed":%s}\n' "$1" "${2:-}" "${3:-false}" "${4:-false}" > "$PREVIEW_STATUS_FILE"
  echo "[preview] $1 ${2:-}"
}
fail() { say "$1" "$2" false true; exit 1; }

# Stops what an earlier start left running, by the process ids it wrote (never by name: a name pattern can match an
# unrelated command).
stop_old() { [ -f "$1" ] && kill "$(cat "$1")" 2>/dev/null; rm -f "$1"; return 0; }
stop_old .preview/front-door.pid
stop_old .preview/app.pid

# The front door first, so the browser tab that opens has something to show while the rest gets ready.
say "Starting the test database" "waiting for Docker"
nohup node scripts/preview/front-door.mjs >> .preview/front-door.log 2>&1 &
echo $! > .preview/front-door.pid

for _ in $(seq 1 90); do docker info >/dev/null 2>&1 && break; sleep 2; done
docker info >/dev/null 2>&1 || fail "Starting the test database" "Docker did not start"
# The app's packages: installed when missing, and again when an update changed the list of them.
LOCK="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ ! -d node_modules ] || { [ -f .preview/packages ] && [ "$(cat .preview/packages)" != "$LOCK" ]; }; then
  say "Starting the test database" "installing the app's packages"
  npm ci >> .preview/install.log 2>&1 || fail "Starting the test database" "the packages could not be installed"
fi
echo "$LOCK" > .preview/packages

say "Starting the test database" "downloading and starting it (the longest step the first time)"
npx supabase start >> .preview/database.log 2>&1 || npx supabase start >> .preview/database.log 2>&1 || fail "Starting the test database" "the database did not start"
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
case "${API_URL:-}" in http://127.0.0.1:*|http://localhost:*) ;; *) fail "Starting the test database" "refusing: not a local database" ;; esac

# The local key for stored-memory encryption: made once per codespace, never committed, never shown.
[ -f .preview/memory.key ] || (umask 077; openssl rand -base64 32 > .preview/memory.key)

# The seed and the app's server reach the database directly; browsers reach it through the front door (/_sb).
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY"
export DEMO_CREDENTIALS_FILE=".demo-credentials.local" DEMO_BIBLICAL_AI=on
# Loaded once: what you log in the preview is still there after the codespace sleeps and wakes. (Reset demo, in the
# app's demo bar, puts the sample member back to its starting state at any time.)
if [ ! -f .preview/seeded ] || [ ! -f "$DEMO_CREDENTIALS_FILE" ]; then
  say "Loading the sample member"
  NEXT_PUBLIC_SUPABASE_URL="$API_URL" npx tsx --conditions=react-server scripts/demo/seed-demo.ts >> .preview/seed.log 2>&1 || fail "Loading the sample member" "the sample data could not be loaded"
  date > .preview/seeded
fi
set -a; . "./$DEMO_CREDENTIALS_FILE"; set +a

export DEMO_MODE=true NODE_ENV=production
export NEXT_PUBLIC_SITE_URL="$ORIGIN" NEXT_PUBLIC_SUPABASE_URL="${ORIGIN}/_sb" SUPABASE_INTERNAL_URL="$API_URL"
export MEMORY_ENCRYPTION_KEY="$(cat .preview/memory.key)"
# Empty (not unset), so nothing from a local .env file is loaded either: no payments, no AI provider.
export STRIPE_SECRET_KEY="" STRIPE_WEBHOOK_SECRET="" REVENUECAT_SECRET_API_KEY="" REVENUECAT_WEBHOOK_AUTH="" REVENUECAT_PUBLIC_KEY_IOS="" REVENUECAT_PUBLIC_KEY_ANDROID="" ANTHROPIC_API_KEY=""

# The public address is built into the app, so it is rebuilt only when the address or the code changes.
BUILT_FOR="${ORIGIN} $(git rev-parse HEAD 2>/dev/null || echo unknown)"
if [ ! -d .next ] || [ "$(cat .preview/built-for 2>/dev/null)" != "$BUILT_FOR" ]; then
  say "Building the app" "about 5 minutes"
  npm run build >> .preview/build.log 2>&1 || fail "Building the app" "the build failed"
  echo "$BUILT_FOR" > .preview/built-for
fi

say "Opening the app"
nohup node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$APP_PORT" >> .preview/app.log 2>&1 &
echo $! > .preview/app.pid
for _ in $(seq 1 60); do curl -fs -o /dev/null "http://127.0.0.1:${APP_PORT}/api/health" 2>/dev/null || curl -s -o /dev/null "http://127.0.0.1:${APP_PORT}/" && break; sleep 2; done
curl -s -o /dev/null "http://127.0.0.1:${APP_PORT}/" || fail "Opening the app" "the app did not start"
say "Opening the app" "ready" true
echo "[preview] Narrow Gate Fitness preview: ${ORIGIN}"
