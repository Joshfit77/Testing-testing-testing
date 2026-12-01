# Shared by scripts/preview/start.sh and watchdog.sh (sourced, from the repository root).
PREVIEW_STATUS_FILE="${PREVIEW_STATUS_FILE:-.preview/status.json}"
APP_PORT="${PREVIEW_APP_PORT:-3001}"

say() { # step, detail, ready, failed
  printf '{"step":"%s","detail":"%s","ready":%s,"failed":%s}\n' "$1" "${2:-}" "${3:-false}" "${4:-false}" > "$PREVIEW_STATUS_FILE"
  echo "[preview] $(date +%H:%M:%S) $1 ${2:-}"
}
fail() { say "$1" "$2" false true; exit 1; }

# Processes are stopped by the ids this preview wrote, never by name (a name pattern can match an unrelated command).
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
stop_pid() { [ -f "$1" ] && kill "$(cat "$1")" 2>/dev/null; rm -f "$1"; return 0; }

wait_for_docker() { # seconds
  local i
  for i in $(seq 1 $(($1 / 2))); do docker info >/dev/null 2>&1 && return 0; sleep 2; done
  return 1
}

# A codespace starts Docker itself (the docker-in-docker feature's starter). When Docker isn't answering, this clears
# what a stopped machine can leave behind (a lock file naming a process that no longer exists stops Docker from
# starting at all) and starts it: with the codespace's own starter where there is one, directly otherwise.
start_docker() {
  local as_root="" starter=/usr/local/share/docker-init.sh pid
  [ "$(id -u)" = "0" ] || { sudo -n true 2>/dev/null && as_root="sudo -n"; }
  [ "$(id -u)" = "0" ] || [ -n "$as_root" ] || { echo "[preview] cannot start Docker: no administrator rights here" >> .preview/docker.log; return 0; }
  for pid in /var/run/docker.pid /run/docker.pid /var/run/docker/containerd/containerd.pid /run/docker/containerd/containerd.pid; do
    [ -f "$pid" ] || continue
    if ! kill -0 "$($as_root cat "$pid" 2>/dev/null)" 2>/dev/null || ! $as_root grep -qE 'dockerd|containerd' "/proc/$($as_root cat "$pid" 2>/dev/null)/cmdline" 2>/dev/null; then
      echo "[preview] removing a lock file left by a Docker that is no longer running: $pid" >> .preview/docker.log
      $as_root rm -f "$pid"
    fi
  done
  if [ -x "$starter" ]; then
    ($as_root "$starter") >> .preview/docker.log 2>&1 9>&- &
  elif command -v dockerd >/dev/null 2>&1; then
    ($as_root nohup dockerd) >> .preview/docker.log 2>&1 9>&- &
  fi
}

# Docker is answering: waits for the codespace's own start first, then starts it (twice if needed).
docker_ready() {
  wait_for_docker 60 && return 0
  local try
  for try in 1 2; do
    say "Starting the test database" "starting Docker"
    start_docker
    wait_for_docker 120 && return 0
  done
  return 1
}

start_front_door() {
  nohup node scripts/preview/front-door.mjs >> .preview/front-door.log 2>&1 9>&- &
  echo $! > .preview/front-door.pid
}

# The local test database. Containers left from before the codespace slept can block a plain start: then they are
# stopped cleanly (the data stays) and it is started again; a third try covers Docker still settling.
start_database() {
  local try
  for try in 1 2 3; do
    npx supabase start >> .preview/database.log 2>&1 && database_answers && return 0
    echo "[preview] database start attempt ${try} failed; stopping its containers and trying again" >> .preview/database.log
    npx supabase stop >> .preview/database.log 2>&1 || true
    sleep $((try * 5))
  done
  return 1
}

load_database_env() {
  eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
  case "${API_URL:-}" in http://127.0.0.1:* | http://localhost:*) ;; *) return 1 ;; esac
  export API_URL ANON_KEY SERVICE_ROLE_KEY SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY"
}

# The database's API answers (sign-in service and tables), asked on the standard local port.
database_answers() {
  local url="${API_URL:-http://127.0.0.1:54321}"
  curl -fsS -m 8 -o /dev/null "${url}/auth/v1/health" 2>/dev/null && curl -sS -m 8 -o /dev/null -w '%{http_code}' "${url}/rest/v1/" 2>/dev/null | grep -qE '^(200|401)$'
}

load_credentials() {
  [ -f "${DEMO_CREDENTIALS_FILE:-.demo-credentials.local}" ] || return 1
  set -a
  . "./${DEMO_CREDENTIALS_FILE:-.demo-credentials.local}"
  set +a
}

# The sample member can sign in to the test database (the password never appears on a command line or in a log).
sample_member_signs_in() {
  [ -n "${DEMO_ACCOUNT_EMAIL:-}" ] && [ -n "${DEMO_ACCOUNT_PASSWORD:-}" ] && [ -n "${API_URL:-}" ] || return 1
  node -e '
    fetch(process.env.API_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: process.env.ANON_KEY, "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.DEMO_ACCOUNT_EMAIL, password: process.env.DEMO_ACCOUNT_PASSWORD }),
      signal: AbortSignal.timeout(10000),
    }).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1));
  '
}

# Built but not yet released features, switched on in this test database only (Biblical AI: simulated answers).
unreleased_features_on() {
  curl -fsS -m 10 -o /dev/null -X PATCH "${API_URL}/rest/v1/feature_flags?key=in.(biblical_ai,friends_challenges,accountability_partners,coach_feedback)" \
    -H "apikey: ${SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SERVICE_ROLE_KEY}" -H "content-type: application/json" -d '{"enabled":true}' || true
}

# What the app runs with, kept for restarts (local test keys and the sample member's sign-in only; never committed).
write_app_env() {
  (
    umask 077
    {
      echo "DEMO_MODE=true"
      echo "NODE_ENV=production"
      echo "NEXT_PUBLIC_SITE_URL=${PREVIEW_PUBLIC_ORIGIN}"
      echo "NEXT_PUBLIC_SUPABASE_URL=${PREVIEW_PUBLIC_ORIGIN}/_sb"
      echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}"
      echo "SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}"
      echo "SUPABASE_INTERNAL_URL=${API_URL}"
      echo "MEMORY_ENCRYPTION_KEY=$(cat .preview/memory.key)"
      echo "DEMO_ACCOUNT_EMAIL=${DEMO_ACCOUNT_EMAIL}"
      echo "DEMO_ACCOUNT_PASSWORD=${DEMO_ACCOUNT_PASSWORD}"
      # Empty (not unset), so nothing from a local .env file is loaded either: no payments, no AI provider.
      for k in STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET REVENUECAT_SECRET_API_KEY REVENUECAT_WEBHOOK_AUTH REVENUECAT_PUBLIC_KEY_IOS REVENUECAT_PUBLIC_KEY_ANDROID ANTHROPIC_API_KEY; do echo "${k}="; done
      [ -n "${AUTH_RATE_LIMIT_SCALE:-}" ] && echo "AUTH_RATE_LIMIT_SCALE=${AUTH_RATE_LIMIT_SCALE}"
      [ -n "${PREVIEW_VERSION:-}" ] && echo "PREVIEW_VERSION=\"${PREVIEW_VERSION}\""
    } > .preview/app.env
  )
}

with_app_env() { (set -a; . ./.preview/app.env; set +a; "$@"); }

build_app() { with_app_env npm run build >> .preview/build.log 2>&1; }

app_answers() { curl -fsS -m 8 -o /dev/null "http://127.0.0.1:${APP_PORT}/api/health" 2>/dev/null; }

start_app() {
  stop_pid .preview/app.pid
  (
    set -a
    . ./.preview/app.env
    set +a
    nohup node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$APP_PORT" >> .preview/app.log 2>&1 9>&- &
    echo $! > .preview/app.pid
  )
  local i
  for i in $(seq 1 45); do app_answers && return 0; sleep 2; done
  return 1
}
