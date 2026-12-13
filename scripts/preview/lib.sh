# Shared by scripts/preview/start.sh and watchdog.sh (sourced, from the repository root).
PREVIEW_STATUS_FILE="${PREVIEW_STATUS_FILE:-.preview/status.json}"
APP_PORT="${PREVIEW_APP_PORT:-3001}"
# The preview's own AI spending limits in US dollars (the same figures as PREVIEW_AI_BUDGET_USD in
# src/lib/demo/preview-live-ai.ts; tests/unit/preview-live-ai.test.ts checks they agree): the whole preview at most
# $3 a UTC day and $10 a calendar month, the founder's account at most $10 a month, two AI requests at once.
PREVIEW_AI_DAILY_USD=3
PREVIEW_AI_MONTHLY_USD=10
PREVIEW_AI_MEMBER_USD=10
PREVIEW_AI_CONCURRENT=2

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

# Docker inside the codespace. The codespace starts it itself (the docker-in-docker feature's starter), but that
# starter gives Docker five seconds to answer, stops it and tries again, five times, and then gives up for good: on a
# machine that is busy starting up, Docker never gets its five seconds. So when Docker isn't answering, the preview
# starts it itself and waits properly: first directly, then with the codespace's starter. Before either, it clears
# what a stopped machine leaves behind (a lock file naming a process that no longer exists stops Docker from starting
# at all) and makes sure no half-started Docker is in the way.
start_docker() { # "direct" or "starter"
  local as_root="" starter=/usr/local/share/docker-init.sh pid
  [ "$(id -u)" = "0" ] || { sudo -n true 2>/dev/null && as_root="sudo -n"; }
  [ "$(id -u)" = "0" ] || [ -n "$as_root" ] || { echo "[preview] cannot start Docker: no administrator rights here" >> .preview/docker.log; return 0; }
  echo "[preview] $(date -u +%FT%TZ) Docker is not answering: starting it ($1)" >> .preview/docker.log
  $as_root pkill -x dockerd 2>/dev/null && sleep 3
  $as_root pkill -x containerd 2>/dev/null && sleep 2
  for pid in /var/run/docker.pid /run/docker.pid /var/run/docker/containerd/containerd.pid /run/docker/containerd/containerd.pid; do
    $as_root test -f "$pid" || continue
    echo "[preview] removing a lock file left by a Docker that is no longer running: $pid" >> .preview/docker.log
    $as_root rm -f "$pid"
  done
  # Docker sets up its networking through the machine's firewall, and there are two ways of talking to it ("legacy"
  # and "nft"). The codespace image is fixed to "legacy"; a machine that only offers "nft" then makes Docker stop
  # at once ("can't initialize iptables table nat: Table does not exist"). Use whichever one this machine accepts.
  local flags="" way chosen=""
  for way in "" -legacy -nft; do
    command -v "iptables${way}" >/dev/null 2>&1 || continue
    if $as_root "iptables${way}" -t nat -L -n >/dev/null 2>&1; then chosen="iptables${way}"; break; fi
  done
  if [ -z "$chosen" ]; then
    echo "[preview] this machine accepts neither firewall interface: starting Docker without firewall rules" >> .preview/docker.log
    flags="--iptables=false --ip6tables=false"
  elif [ "$chosen" != "iptables" ]; then
    echo "[preview] the firewall interface the image is set to isn't available here: switching to ${chosen}" >> .preview/docker.log
    $as_root update-alternatives --set iptables "$(command -v "$chosen")" >> .preview/docker.log 2>&1 || true
    command -v "ip6tables${chosen#iptables}" >/dev/null 2>&1 && $as_root update-alternatives --set ip6tables "$(command -v "ip6tables${chosen#iptables}")" >> .preview/docker.log 2>&1 || true
  fi
  if [ "$1" = "starter" ] && [ -x "$starter" ] && [ -z "$flags" ]; then
    ($as_root "$starter") >> .preview/docker.log 2>&1 9>&- < /dev/null &
  elif command -v dockerd >/dev/null 2>&1; then
    ($as_root sh -c "exec dockerd ${flags} >> /tmp/dockerd.log 2>&1") >> .preview/docker.log 2>&1 9>&- < /dev/null &
  fi
}

# Docker is answering: waits for the codespace's own start first, then starts it (directly, then with the starter).
docker_ready() {
  wait_for_docker 45 && return 0
  local how
  for how in direct starter direct; do
    say "Starting the test database" "starting Docker"
    start_docker "$how"
    wait_for_docker 150 && return 0
    { echo "[preview] Docker did not answer after 150 s ($how). The end of its own log:"; (sudo -n tail -n 15 /tmp/dockerd.log 2>/dev/null || tail -n 15 /tmp/dockerd.log 2>/dev/null); } >> .preview/docker.log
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

# Database changes that came with an update, added to a test database an earlier version made (what was logged in it
# stays). "supabase start" only applies them to a database it creates, so without this an updated codespace would run
# the new app on the old tables. Only ever this local test database: "--local" never reaches a hosted project. A
# database that is already up to date is left as it is (about a second).
database_up_to_date() {
  local try
  for try in 1 2; do
    npx supabase migration up --local >> .preview/database.log 2>&1 && return 0
    sleep 5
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

# Built but not yet released features, switched on in this test database only (Biblical AI and meal photo: simulated answers).
unreleased_features_on() {
  curl -fsS -m 10 -o /dev/null -X PATCH "${API_URL}/rest/v1/feature_flags?key=in.(biblical_ai,friends_challenges,accountability_partners,coach_feedback,meal_photo)" \
    -H "apikey: ${SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SERVICE_ROLE_KEY}" -H "content-type: application/json" -d '{"enabled":true}' || true
}

# The sample member's account id (the password never appears on a command line or in a log).
sample_member_id() {
  [ -n "${DEMO_ACCOUNT_EMAIL:-}" ] && [ -n "${DEMO_ACCOUNT_PASSWORD:-}" ] && [ -n "${API_URL:-}" ] || return 1
  node -e '
    fetch(process.env.API_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: process.env.ANON_KEY, "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.DEMO_ACCOUNT_EMAIL, password: process.env.DEMO_ACCOUNT_PASSWORD }),
      signal: AbortSignal.timeout(10000),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => process.stdout.write(String(j?.user?.id ?? "")), () => process.exit(1));
  '
}

# Live AI for the founder's own account (src/lib/demo/preview-live-ai.ts; docs/phase-5/FOUNDER-TEST-GUIDE.md). Only in
# a codespace, and only when the founder has added the PREVIEW_ANTHROPIC_API_KEY Codespaces secret on github.com. The
# key is never written to a file or a log, and never printed: the app inherits it from the codespace. This puts the
# sample member (the account the founder is signed in as) on this test database's live AI tester list and notes its id
# for the app (write_app_env). Anything that goes wrong leaves every AI reply simulated, and the preview still starts.
# .preview/live-ai says which, in words (shown in the report at <address>/_preview/report).
preview_live_ai() {
  : > .preview/live-ai-account
  if [ -z "${CODESPACE_NAME:-}" ] && [ -z "${PREVIEW_LIVE_AI_ANYWHERE:-}" ]; then
    echo "off (simulated replies): not running in a codespace" > .preview/live-ai
    return 0
  fi
  if [ -z "$(printf '%s' "${PREVIEW_ANTHROPIC_API_KEY:-}" | tr -d '[:space:]')" ]; then
    echo "off (simulated replies): no PREVIEW_ANTHROPIC_API_KEY Codespaces secret in this codespace" > .preview/live-ai
    return 0
  fi
  local id
  id="$(sample_member_id 2>/dev/null)" || id=""
  if ! printf '%s' "$id" | grep -Eqi '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then
    echo "off (simulated replies): the sample member's account could not be read" > .preview/live-ai
    return 0
  fi
  if ! curl -fsS -m 10 -o /dev/null -X POST "${API_URL}/rest/v1/ai_live_testers?on_conflict=user_id" \
    -H "apikey: ${SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SERVICE_ROLE_KEY}" -H "content-type: application/json" \
    -H "Prefer: resolution=merge-duplicates,return=minimal" \
    -d "{\"user_id\":\"${id}\",\"note\":\"Founder: the private preview's sample member\",\"expires_at\":null}" 2>/dev/null; then
    echo "off (simulated replies): the test database's live AI tester list could not be written" > .preview/live-ai
    return 0
  fi
  echo "$id" > .preview/live-ai-account
  # The tester list alone no longer opens live AI, and the sample member is a demo account, which founder live testing
  # never answers live (src/lib/ai/founder-test.ts). Say so plainly rather than "on".
  echo "key found, but replies stay simulated: the sample member is a demo account; live answers need an approved founder test on the founder's own account (ceiling \$$(founder_ceiling_usd)); limits \$${PREVIEW_AI_DAILY_USD} a day and \$${PREVIEW_AI_MONTHLY_USD} a month" > .preview/live-ai
}

# The deployment's ceiling on founder live testing (src/lib/ai/founder-test.ts), from PREVIEW_FOUNDER_AI_MAX_USD: a plain
# dollar amount from 0 to 25 with at most two decimal places, anything else (or nothing) is 0, which keeps it off. The
# ceiling alone opens nothing: the founder must still approve a total and daily cap on the admin Live AI page.
founder_ceiling_usd() {
  local v="${PREVIEW_FOUNDER_AI_MAX_USD:-}"
  local re='^[0-9]{1,2}(\.[0-9]{1,2})?$'
  if [[ "$v" =~ $re ]] && awk -v n="$v" 'BEGIN { exit !(n + 0 <= 25) }'; then
    printf '%s' "$v"
  else
    printf '0'
  fi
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
      # The run map's street-map background, in the private preview only (docs/premium-ux/MAP-PROVIDERS.md: OpenFreeMap,
      # free and key-less; production needs the owner's approval). Unreachable, the route is still drawn.
      echo "NEXT_PUBLIC_MAP_STYLE_URL=${PREVIEW_MAP_STYLE_URL-https://tiles.openfreemap.org/styles/dark}"
      # Empty (not unset), so nothing from a local .env file is loaded either: no payments, and the deployment's AI key
      # is never used (live AI for the founder's own account uses the preview's own key: preview_live_ai above).
      for k in STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET REVENUECAT_SECRET_API_KEY REVENUECAT_WEBHOOK_AUTH REVENUECAT_PUBLIC_KEY_IOS REVENUECAT_PUBLIC_KEY_ANDROID ANTHROPIC_API_KEY; do echo "${k}="; done
      # The preview's own AI spending limits, whatever the codespace's environment says (fixed, never scaled).
      echo "AI_GLOBAL_BUDGET_MODE=fixed"
      echo "AI_GLOBAL_DAILY_BUDGET_USD=${PREVIEW_AI_DAILY_USD}"
      echo "AI_GLOBAL_MONTHLY_BUDGET_USD=${PREVIEW_AI_MONTHLY_USD}"
      echo "AI_MEMBER_MONTHLY_BUDGET_USD=${PREVIEW_AI_MEMBER_USD}"
      echo "AI_MAX_CONCURRENT=${PREVIEW_AI_CONCURRENT}"
      # Passage planning is the private preview's default for Biblical AI since Stage N (docs/phase-5/STAGE-N-RESULTS.md).
      # Preview only: the app's own default stays off, and members and the public are unchanged.
      echo "BIBLICAL_AI_PASSAGE_PLANNER=on"
      # Live AI for the founder's own account, only once preview_live_ai has put it on the tester list; otherwise
      # empty (not unset), so nothing in the codespace's environment can switch it on. The key is not written here.
      if [ -s .preview/live-ai-account ]; then
        echo "PREVIEW_LIVE_AI=founder"
        echo "PREVIEW_LIVE_AI_USER_ID=$(cat .preview/live-ai-account)"
      else
        echo "PREVIEW_LIVE_AI="
        echo "PREVIEW_LIVE_AI_USER_ID="
      fi
      # Founder live testing's ceiling: 0 (off) unless set above (founder_ceiling_usd).
      echo "FOUNDER_AI_TEST_MAX_USD=$(founder_ceiling_usd)"
      [ -n "${AUTH_RATE_LIMIT_SCALE:-}" ] && echo "AUTH_RATE_LIMIT_SCALE=${AUTH_RATE_LIMIT_SCALE}"
      [ -n "${PREVIEW_VERSION:-}" ] && echo "PREVIEW_VERSION=\"${PREVIEW_VERSION}\""
    } > .preview/app.env
  )
}

with_app_env() { (set -a; . ./.preview/app.env; set +a; "$@"); }

# Built without the preview's AI key in its environment, so no build step can ever see it (the server reads it when asked).
build_app() { with_app_env env -u PREVIEW_ANTHROPIC_API_KEY npm run build >> .preview/build.log 2>&1; }
# A finished build is checked before it is used (scripts/preview/check-build.mjs): once, a build that finished without
# an error left a screen without one of its parts, and that screen answered with an error until the next build.
build_sound() { node scripts/preview/check-build.mjs .next >> .preview/build.log 2>&1; }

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
