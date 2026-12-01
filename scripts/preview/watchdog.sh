#!/usr/bin/env bash
# Keeps the private preview running after scripts/preview/start.sh: every half minute it checks the front door, the
# app and the test database, and restarts whichever has stopped (the data stays). If it can't, the waiting page says
# so. It never rebuilds or reloads data: a full start does that.
set -uo pipefail
cd "$(dirname "$0")/../.."
export PREVIEW_STATUS_FILE=".preview/status.json"
. scripts/preview/lib.sh
load_database_env || true
app_misses=0
db_misses=0
while sleep 30; do
  alive .preview/front-door.pid || { echo "[watchdog] $(date +%H:%M:%S) front door stopped: starting it"; start_front_door; }
  if database_answers; then db_misses=0; else db_misses=$((db_misses + 1)); fi
  if [ "$db_misses" -ge 2 ]; then
    echo "[watchdog] $(date +%H:%M:%S) test database not answering: starting it"
    say "Starting the test database" "it stopped; starting it again"
    if start_database; then say "Opening the app" "ready" true; db_misses=0; else say "Starting the test database" "the database did not start" false true; fi
  fi
  if app_answers; then app_misses=0; else app_misses=$((app_misses + 1)); fi
  if [ "$app_misses" -ge 2 ]; then
    echo "[watchdog] $(date +%H:%M:%S) app not answering: starting it"
    say "Opening the app" "it stopped; starting it again"
    if start_app; then say "Opening the app" "ready" true; app_misses=0; else say "Opening the app" "the app did not start" false true; fi
  fi
done
