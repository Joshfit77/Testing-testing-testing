#!/usr/bin/env bash
# End-to-end LOCAL rehearsal of backup and restore. It never touches a hosted database and never changes the contents
# of the local main database:
#
#   bash scripts/ops/restore-rehearsal.sh [--keep-files] [--skip-photos] [--with-age]
#
#   --with-age   encrypt the backup with a throwaway age key made for this run (proves the encrypted path)
#
#   1. backs up the local database (127.0.0.1:54322/postgres) with backup-database.sh
#   2. creates a NEW database on the same local server, ngf_restore_rehearsal_<UTC timestamp>_<6 random hex digits>
#      (refused, and never dropped later, if a database of that name already exists)
#   3. restores into it with restore-database.sh (which runs scripts/verify-database.sql and compares the row count of
#      every table with the backup's snapshot)
#   4. proves the guards: a restore into the source, into a database that already has data, and into a hosted address
#      must all be refused
#   5. prints the key tables' row counts side by side
#   6. DROPS the rehearsal database (only a database whose name starts ngf_restore_rehearsal_), even on failure
#   7. photos: if local Storage (127.0.0.1:54321) answers, makes a temporary private bucket with a few synthetic files,
#      copies it (and the real photo buckets) with copy-photos.sh to a folder and to a second bucket, checks every
#      sha256 in the manifest against the originals, then deletes both temporary buckets
#
# Every address is local and fixed. NGF_REHEARSAL_SOURCE_URL / NGF_REHEARSAL_ADMIN_URL can point at another LOCAL
# server; anything that is not this computer is refused, with no override. The admin URL is the local stack's
# superuser (needed to restore Supabase's own schemas, owned by roles the postgres role cannot act as).
set -euo pipefail
set +x
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=scripts/ops/backup-lib.sh
. "$here/backup-lib.sh"

keep=0
photos=1
with_age=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --keep-files) keep=1; shift ;;
    --skip-photos) photos=0; shift ;;
    --with-age) with_age=1; shift ;;
    -h | --help) sed -n '2,/^set -euo/{/^set -euo/d;p}' "$0"; exit 0 ;;
    *) ngf_die "unknown option '$1'" ;;
  esac
done

# Local stack defaults (the Supabase CLI's public local credentials, the same ones package.json's db:verify uses).
export REH_SOURCE_URL=${NGF_REHEARSAL_SOURCE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
export REH_ADMIN_URL=${NGF_REHEARSAL_ADMIN_URL:-postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres}
ngf_db_load SRC REH_SOURCE_URL
ngf_db_load ADM REH_ADMIN_URL
ngf_is_loopback "$SRC_HOST" || ngf_die "the rehearsal only runs against this computer; $SRC_HOST is not local"
ngf_is_loopback "$ADM_HOST" || ngf_die "the rehearsal only runs against this computer; $ADM_HOST is not local"
[ "$SRC_PORT" = "$ADM_PORT" ] || ngf_die "source and admin URLs must point at the same local server"

# Client tools: if the installed pg_dump is older than the server, use the local database container's own image.
if [ -z "${NGF_PG_CLIENT_IMAGE:-}" ]; then
  server_major=$(($(ngf_q SRC "show server_version_num") / 10000))
  native_major=$( (pg_dump --version 2> /dev/null || echo 0) | sed -E 's/[^0-9]*([0-9]+).*/\1/')
  if [ "$native_major" -lt "$server_major" ]; then
    img=$(docker ps --filter "publish=$SRC_PORT" --format '{{.Image}}' 2> /dev/null | head -1)
    [ -n "$img" ] || ngf_die "pg_dump $native_major is older than the server ($server_major) and no local database container was found"
    export NGF_PG_CLIENT_IMAGE=$img
    ngf_log "using client tools from the local database image $img (installed pg_dump is $native_major, server is $server_major)"
  fi
fi

stamp=$(date -u +%Y%m%d_%H%M%S)_$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
rdb="ngf_restore_rehearsal_$stamp"
[[ "$rdb" =~ ^ngf_restore_rehearsal_[0-9]{8}_[0-9]{6}_[0-9a-f]{6}$ ]] || ngf_die "unexpected rehearsal database name"
umask 077
work=$(mktemp -d "${TMPDIR:-/tmp}/ngf-restore-rehearsal.XXXXXX")
chmod 700 "$work"
report="$work/rehearsal-report.txt"
created_db=0
bucket_tmp=
cleanup() {
  local rc=$?
  if [ "$created_db" = 1 ]; then
    if ngf_q ADM postgres "drop database if exists \"$rdb\" with (force)" > /dev/null; then
      ngf_log "dropped the rehearsal database $rdb"
    else
      ngf_log "WARNING: could not drop $rdb; drop it by hand"
    fi
  fi
  [ -n "$bucket_tmp" ] && photo_cleanup
  if [ "$keep" = 0 ]; then
    find "$work" -mindepth 1 -delete 2> /dev/null || true
    rmdir "$work" 2> /dev/null || true
  else
    ngf_log "files kept in $work"
  fi
  exit "$rc"
}
trap cleanup EXIT

say() { printf '%s\n' "$*" | tee -a "$report"; }
t_all=$(ngf_now_ms)
# timed LABEL CMD...: runs CMD, records its duration, returns CMD's status. CMD runs on the left of ||, where bash
# switches set -e off, so every step function below returns at its first failure itself (`|| return 1`).
timed() {
  local label=$1 t0 t1 rc=0
  shift
  t0=$(ngf_now_ms)
  "$@" || rc=$?
  t1=$(ngf_now_ms)
  say "TIME  $label: $((t1 - t0)) ms$([ "$rc" = 0 ] || printf ' (failed, exit %s)' "$rc")"
  return "$rc"
}

say "LOCAL REHEARSAL, NOT PRODUCTION. $(date -u +%Y-%m-%dT%H:%M:%SZ)"
say "source $SRC_LABEL; rehearsal database $ADM_HOST:$ADM_PORT/$rdb; client tools: ${NGF_PG_CLIENT_IMAGE:-installed}"
fails=0
pass() { say "PASS  $*"; }
fail() { say "FAIL  $*"; fails=$((fails + 1)); }

# 1. Backup (encrypted with a throwaway age key when --with-age).
if [ "$with_age" = 1 ]; then
  ngf_require_cmd age age-keygen
  age-keygen -o "$work/rehearsal.agekey" 2> /dev/null
  export NGF_BACKUP_AGE_RECIPIENT
  NGF_BACKUP_AGE_RECIPIENT=$(age-keygen -y "$work/rehearsal.agekey")
  export NGF_BACKUP_AGE_IDENTITY_FILE="$work/rehearsal.agekey"
  say "      encryption: age, with a throwaway key made for this run"
fi
backup_out="$work/backup.log"
do_backup() { SOURCE_DATABASE_URL="$REH_SOURCE_URL" bash "$here/backup-database.sh" --out-dir "$work" --label rehearsal > "$work/backup.dir" 2> "$backup_out" || return 1; }
timed "1. backup (pg_dump custom format + snapshot row counts)" do_backup || { cat "$backup_out" >&2; ngf_die "backup failed"; }
bdir=$(tail -1 "$work/backup.dir")
if [ "$with_age" = 1 ]; then
  [ -f "$bdir/database.dump.age" ] && [ ! -e "$bdir/database.dump" ] && pass "1a. only the encrypted dump is stored" || fail "1a. encrypted dump missing or plaintext dump stored"
fi
say "      $(grep -E '^(artifact|encryption|artifact_bytes|tables_counted|rows_counted|toc_entries|latest_migration)=' "$bdir/backup-info.txt" | tr '\n' ' ')"

# 2. A new, separate database on the same server.
# created_db is set only once CREATE DATABASE has succeeded: a database that already existed (another run's) is never
# dropped by this run.
do_create() {
  [ "$(ngf_q ADM postgres "select count(*) from pg_database where datname = '$rdb'")" = 0 ] || return 1
  ngf_q ADM postgres "create database \"$rdb\"" > /dev/null || return 1
  created_db=1
}
timed "2. create $rdb" do_create || ngf_die "could not create the rehearsal database $rdb (it may already exist); nothing was dropped"

# 3. Restore + verify + row-count comparison (inside restore-database.sh).
export REH_TARGET_URL="${REH_ADMIN_URL%/*}/$rdb"
# Checks and row counts run as the source's role (postgres), as they would on a hosted project.
export REH_VERIFY_URL="${REH_SOURCE_URL%/*}/$rdb"
restore_log="$work/restore.log"
do_restore() {
  TARGET_DATABASE_URL="$REH_TARGET_URL" SOURCE_DATABASE_URL="$REH_SOURCE_URL" VERIFY_DATABASE_URL="$REH_VERIFY_URL" \
    bash "$here/restore-database.sh" --backup-dir "$bdir" --skip-schema cron --skip-extension pg_cron > "$work/restore.out" 2> "$restore_log"
}
if timed "3. restore (pg_restore, one transaction) + verify-database.sql + row counts" do_restore; then
  pass "restore completed: $(tr '\n' ' ' < "$work/restore.out")"
else
  sed 's/^/      /' "$restore_log" | tail -40 | tee -a "$report"
  fail "restore failed"
fi
grep -E 'verify: ' "$restore_log" | sed 's/^/      /' | tee -a "$report"
grep -E 'row counts: |restoring [0-9]+ of' "$restore_log" | sed -E 's/^\[[0-9:]+\] /      /' | tee -a "$report"

# 4. The guards refuse what they must, before touching anything.
expect_refusal() { # expect_refusal LABEL PATTERN ENV... -- ARGS...
  local label=$1 pattern=$2 out rc
  shift 2
  local envs=()
  while [ "$1" != -- ]; do envs+=("$1"); shift; done
  shift
  # The variables are exported in a subshell, so no connection string appears in any process's arguments.
  set +e
  out=$(export "${envs[@]}"; bash "$here/restore-database.sh" "$@" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "$pattern"; then pass "$label"; else fail "$label (exit $rc): $(printf '%s' "$out" | tail -2)"; fi
}
src_before=$(ngf_q SRC "select count(*) from supabase_migrations.schema_migrations")
expect_refusal "4a. restore into the source database is refused" "refusing: the target" \
  "TARGET_DATABASE_URL=$REH_SOURCE_URL" -- --backup-dir "$bdir"
expect_refusal "4b. restore into a database that already holds data is refused" "already holds" \
  "TARGET_DATABASE_URL=$REH_TARGET_URL" -- --backup-dir "$bdir"
expect_refusal "4c. a hosted (production-looking) target is refused without the flag and confirmation" "is a hosted Supabase project" \
  "TARGET_DATABASE_URL=postgresql://postgres:not-a-password@db.rehearsal-placeholder.supabase.co:5432/postgres" -- --backup-dir "$bdir"
expect_refusal "4d. the flag alone is not enough" "NGF_CONFIRM_REMOTE_HOST" \
  "TARGET_DATABASE_URL=postgresql://postgres:not-a-password@db.rehearsal-placeholder.supabase.co:5432/postgres" -- --backup-dir "$bdir" --i-understand-this-is-remote
cp -r "$bdir" "$work/tampered"
printf 'x' >> "$work/tampered/row-counts.txt"
expect_refusal "4e. a changed backup is refused (checksums)" "checksums do not match" \
  "TARGET_DATABASE_URL=$REH_TARGET_URL" -- --backup-dir "$work/tampered"
src_after=$(ngf_q SRC "select count(*) from supabase_migrations.schema_migrations")
[ "$src_before" = "$src_after" ] && pass "4f. the source database's migration history is unchanged ($src_after)" || fail "4f. source changed ($src_before -> $src_after)"

# 5. Key tables side by side (backup snapshot vs restored).
say ""
say "      table                                    backup   restored"
for t in auth.users public.profiles public.workout_sessions public.workout_sets public.meals public.meal_items \
  public.weight_entries public.faith_journal_entries public.user_entitlements public.progress_photos public.body_scans \
  storage.buckets storage.objects supabase_migrations.schema_migrations; do
  b=$(awk -F'|' -v t="$t" '$1 == t { print $2 }' "$bdir/row-counts.txt")
  [ -n "$b" ] || continue
  schema=${t%%.*}
  table=${t#*.}
  r=$(ngf_q ADM "$rdb" "select count(*) from \"$schema\".\"$table\"" 2> /dev/null || echo missing)
  printf -v line '      %-40s %7s %10s %s' "$t" "$b" "$r" "$([ "$b" = "$r" ] && echo same || echo DIFFERENT)"
  say "$line"
  [ "$b" = "$r" ] || fails=$((fails + 1))
done
say ""

# 6. Drop happens in the exit trap; do it now so the timing is recorded.
do_drop() { ngf_q ADM postgres "drop database if exists \"$rdb\" with (force)" > /dev/null || return 1; created_db=0; }
timed "6. drop $rdb" do_drop || true
left=$(ngf_q ADM postgres "select count(*) from pg_database where datname = '$rdb'")
[ "$left" = 0 ] && pass "6. rehearsal database dropped" || fail "6. rehearsal database still exists"

# 7. Photos.
photo_cleanup() {
  local b
  for b in "$bucket_tmp" "$bucket_tmp-copy"; do
    curl -sS -X POST -H @"$work/st.h" "$st_url/storage/v1/bucket/$b/empty" > /dev/null 2>&1 || true
    curl -sS -X DELETE -H @"$work/st.h" "$st_url/storage/v1/bucket/$b" > /dev/null 2>&1 || true
  done
  rm -f "$work/st.h"
  bucket_tmp=
}
st_url=${NGF_REHEARSAL_STORAGE_URL:-http://127.0.0.1:54321}
st_host=$(node -e 'process.stdout.write(new URL(process.argv[1]).hostname)' "$st_url")
if [ "$photos" = 0 ]; then
  say "SKIP  7. photos (--skip-photos)"
elif ! ngf_is_loopback "$st_host"; then
  ngf_die "the rehearsal storage URL must be local"
elif ! curl -s -o /dev/null --max-time 5 "$st_url/storage/v1/status"; then
  say "NOT DONE  7. photos: local Storage is not running at $st_url (rehearsal of the photo copy not done)"
else
  key=${SUPABASE_SERVICE_ROLE_KEY:-}
  if [ -z "$key" ]; then
    key=$(cd "$here/../.." && npx --no-install supabase status -o env 2> /dev/null | sed -n -E 's/^SERVICE_ROLE_KEY="?([^"]*)"?$/\1/p')
  fi
  if [ -z "$key" ]; then
    say "NOT DONE  7. photos: no local service key (set SUPABASE_SERVICE_ROLE_KEY or start the stack with the Supabase CLI)"
  else
    umask 077
    printf 'apikey: %s\nAuthorization: Bearer %s\n' "$key" "$key" > "$work/st.h"
    bucket_tmp="ngf-rehearsal-${stamp//_/-}"
    t0=$(ngf_now_ms)
    curl -sS --fail-with-body -X POST -H @"$work/st.h" -H 'Content-Type: application/json' "$st_url/storage/v1/bucket" \
      -d "{\"id\":\"$bucket_tmp\",\"name\":\"$bucket_tmp\",\"public\":false}" > /dev/null
    mkdir -p "$work/originals"
    : > "$work/originals.tsv"
    for i in 1 2 3 4 5; do
      folder="00000000-0000-4000-8000-00000000000$((i % 2 + 1))"
      name="synthetic-$i.jpg"
      head -c $((20000 * i + 17)) /dev/urandom > "$work/originals/$i"
      curl -sS --fail-with-body -X POST -H @"$work/st.h" -H 'Content-Type: image/jpeg' \
        "$st_url/storage/v1/object/$bucket_tmp/$folder/$name" --data-binary @"$work/originals/$i" > /dev/null
      printf '%s\t%s/%s\t%s\t%s\n' "$bucket_tmp" "$folder" "$name" "$(stat -c %s "$work/originals/$i")" "$(ngf_sha256_file "$work/originals/$i")" >> "$work/originals.tsv"
    done
    say "      uploaded 5 synthetic files (random bytes, labelled synthetic) to the temporary private bucket $bucket_tmp"
    mkdir -p "$work/photos"
    if SUPABASE_URL="$st_url" SUPABASE_SERVICE_ROLE_KEY="$key" bash "$here/copy-photos.sh" --out-dir "$work/photos" \
      --bucket "$bucket_tmp" --bucket progress-photos --bucket body-scans --bucket avatars > "$work/photos.dir" 2> "$work/photos.log"; then
      pdir=$(tail -1 "$work/photos.dir")
      got=$(awk -F'\t' -v b="$bucket_tmp" 'NR > 1 && $1 == b' "$pdir/photo-manifest.tsv" | sort)
      want=$(sort "$work/originals.tsv")
      [ "$got" = "$want" ] && pass "7a. folder copy: manifest path, size and sha256 match all 5 originals" || fail "7a. folder copy manifest differs from the originals"
      ok_files=0
      enc_note=
      while IFS=$'\t' read -r b p s h; do
        f="$pdir/$b/$p"
        if [ -f "$f.age" ] && [ ! -e "$f" ]; then # stored encrypted (--with-age): decrypt in a pipe to compare
          enc_note=" (stored encrypted with age; decrypted to compare)"
          [ "$(age -d -i "$NGF_BACKUP_AGE_IDENTITY_FILE" "$f.age" | sha256sum | cut -d' ' -f1)" = "$h" ] && ok_files=$((ok_files + 1))
        else
          [ "$(ngf_sha256_file "$f")" = "$h" ] && ok_files=$((ok_files + 1))
        fi
      done <<< "$got"
      [ "$ok_files" = 5 ] && pass "7b. every copied file's sha256 matches the manifest$enc_note" || fail "7b. $ok_files/5 copied files match"
      say "      $(grep -E '^(objects|bytes|duration_ms)=' "$pdir/copy-info.txt" | tr '\n' ' ') (real photo buckets: $(grep -E 'progress-photos:|body-scans:|avatars:' "$work/photos.log" | sed -E 's/^\[[0-9:]+\] //' | tr '\n' ';'))"
    else
      sed 's/^/      /' "$work/photos.log" | tail -10 | tee -a "$report"
      fail "7a. folder copy failed"
    fi
    if SUPABASE_URL="$st_url" SUPABASE_SERVICE_ROLE_KEY="$key" DEST_SUPABASE_URL="$st_url" DEST_SUPABASE_SERVICE_ROLE_KEY="$key" \
      bash "$here/copy-photos.sh" --out-dir "$work/photos-to-bucket" --bucket "$bucket_tmp" --dest-bucket-suffix -copy > /dev/null 2> "$work/photos2.log"; then
      pass "7c. bucket-to-bucket copy into $bucket_tmp-copy: destination listing matches the manifest"
    else
      sed 's/^/      /' "$work/photos2.log" | tail -10 | tee -a "$report"
      fail "7c. bucket-to-bucket copy failed"
    fi
    made="'$bucket_tmp', '$bucket_tmp-copy'"
    photo_cleanup
    gone=$(ngf_q SRC "select count(*) from storage.buckets where id in ($made)")
    [ "$gone" = 0 ] && pass "7d. temporary buckets removed" || fail "7d. $gone temporary buckets left"
    say "TIME  7. photos (upload synthetic, copy to folder, copy to bucket, clean up): $(($(ngf_now_ms) - t0)) ms"
  fi
fi

say "TIME  total: $(($(ngf_now_ms) - t_all)) ms"
if [ "$fails" = 0 ]; then say "RESULT: PASS (local rehearsal, not production)"; else say "RESULT: FAIL ($fails)"; exit 1; fi
