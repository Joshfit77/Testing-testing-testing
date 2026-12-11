#!/usr/bin/env bash
# Takes a backup of one PostgreSQL database that you hold yourself: schema and data in pg_dump's custom format (roles
# are cluster-wide and are not part of it), a checksum file, the exact row count of every table at the moment of the
# dump, and a small info file. Optionally encrypted with age or gpg.
#
#   SOURCE_DATABASE_URL=postgresql://... bash scripts/ops/backup-database.sh --out-dir /path/outside/the/repo
#
# Options:
#   --out-dir DIR                   where the timestamped backup folder is created (required; or NGF_BACKUP_DIR)
#   --label NAME                    appended to the folder name (letters, digits, - and _ only)
#   --i-understand-this-is-remote   needed, together with NGF_CONFIRM_REMOTE_HOST=<exact host>, for any database
#                                   that is not on this computer. Every hosted database counts as production.
#   -- ARGS                         extra pg_dump options, from an allow-list only: --exclude-schema=, --schema=,
#                                   --exclude-table=, --exclude-table-data=, --table= (names and patterns of letters,
#                                   digits, _ . * -), --compress=0-9, --no-owner, --no-privileges, --no-acl,
#                                   --no-comments, --no-publications, --no-subscriptions, --no-security-labels,
#                                   --no-tablespaces, --verbose. Anything else (-h, -d, -p, -U, -f, a connection
#                                   string, ...) is refused before anything runs.
#
# Environment:
#   SOURCE_DATABASE_URL         the database to back up (required). Never pass it as an argument.
#                               Use a direct connection (port 5432 on Supabase), not the transaction pooler: the
#                               script exports a snapshot so the row counts and the dump see exactly the same data.
#   NGF_BACKUP_AGE_RECIPIENT    optional: an age public key (age1...); the dump is encrypted for it as it is written
#   NGF_BACKUP_GPG_RECIPIENT    optional: a gpg key id or email in your keyring; same, with gpg. Not both.
#   NGF_PG_CLIENT_IMAGE         optional: run pg_dump from this container image (when the installed client is older
#                               than the server)
#
# Output (folder mode 700, files 600): database.dump (or .age / .gpg), SHA256SUMS, backup-info.txt, row-counts.txt.
# Nothing it prints or writes contains the connection string or a password.
# docs/operations/BACKUP_AND_RESTORE.md is the full procedure.
set -euo pipefail
set +x
# shellcheck source=scripts/ops/backup-lib.sh
. "$(dirname "$0")/backup-lib.sh"

out_root=${NGF_BACKUP_DIR:-}
label=
remote_ok=0
extra=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --out-dir) out_root=${2:?--out-dir needs a folder}; shift 2 ;;
    --label) label=${2:?--label needs a name}; shift 2 ;;
    --i-understand-this-is-remote) remote_ok=1; shift ;;
    --) shift; extra=("$@"); break ;;
    -h | --help) sed -n '2,/^set -euo/{/^set -euo/d;p}' "$0"; exit 0 ;;
    *) ngf_die "unknown option '$1' (see --help). Connection strings go in SOURCE_DATABASE_URL, never on the command line." ;;
  esac
done
ngf_check_extra pg_dump "${extra[@]}"
[ -n "$out_root" ] || ngf_die "--out-dir (or NGF_BACKUP_DIR) is required: a private folder outside the repository"
[[ "$label" =~ ^[A-Za-z0-9_-]*$ ]] || ngf_die "--label may only hold letters, digits, - and _"
if [ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ] && [ -n "${NGF_BACKUP_GPG_RECIPIENT:-}" ]; then
  ngf_die "set NGF_BACKUP_AGE_RECIPIENT or NGF_BACKUP_GPG_RECIPIENT, not both"
fi
ngf_require_cmd sha256sum node
[ -n "${NGF_PG_CLIENT_IMAGE:-}" ] && ngf_require_cmd docker || ngf_require_cmd pg_dump psql pg_restore
[ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ] && ngf_require_cmd age
[ -n "${NGF_BACKUP_GPG_RECIPIENT:-}" ] && ngf_require_cmd gpg

ngf_db_load SRC SOURCE_DATABASE_URL
ngf_remote_guard "source database" "$SRC_HOST" "$remote_ok"
ngf_check_client SRC

umask 077
mkdir -p "$out_root"
ngf_refuse_inside_repo "$out_root"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dir="$out_root/ngf-backup-$stamp${label:+-$label}"
[ ! -e "$dir" ] || ngf_die "$dir already exists"
mkdir -m 700 "$dir"
work=$(mktemp -d)
snap_pid=
cleanup() {
  if [ -n "$snap_pid" ]; then kill "$snap_pid" 2> /dev/null || true; fi
  rm -f "$work"/fifo "$work"/plain.sha
  rmdir "$work" 2> /dev/null || true
}
trap cleanup EXIT

ngf_log "backing up $SRC_LABEL into $dir"
t0=$(ngf_now_ms)

# 1. Hold a read-only snapshot open and export it: the row counts and pg_dump then read the very same data, even while
#    members keep writing.
coproc SNAP { ngf_pg SRC -- psql -X -q -At -v ON_ERROR_STOP=1 2>&1; }
snap_pid=$SNAP_PID
printf '%s\n' "begin isolation level repeatable read read only; select pg_export_snapshot();" >&"${SNAP[1]}"
snapshot=
read -t 60 -r snapshot <&"${SNAP[0]}" || true
[[ "$snapshot" =~ ^[0-9A-F]+-[0-9A-F]+-[0-9]+$ ]] || ngf_die "could not export a snapshot (use a direct connection, not a transaction pooler): $snapshot"

ngf_q SRC "begin isolation level repeatable read read only; set transaction snapshot '$snapshot'; $NGF_ROW_COUNTS_SQL; commit;" > "$dir/row-counts.txt"
tables=$(wc -l < "$dir/row-counts.txt" | tr -d ' ')
rows=$(awk -F'|' '{ s += $2 } END { print s + 0 }' "$dir/row-counts.txt")
ngf_log "row counts recorded for $tables tables ($rows rows) in the dump's snapshot"

# 2. The dump itself, from the same snapshot.
dump_args=(--format=custom --no-password --lock-wait-timeout=120000 "--snapshot=$snapshot" "${extra[@]}")
plain_sha=
encryption=none
if [ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ] || [ -n "${NGF_BACKUP_GPG_RECIPIENT:-}" ]; then
  mkfifo "$work/fifo"
  sha256sum < "$work/fifo" | cut -d' ' -f1 > "$work/plain.sha" &
  sha_pid=$!
  if [ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ]; then
    encryption=age
    artifact=database.dump.age
    ngf_pg SRC -- pg_dump "${dump_args[@]}" | tee "$work/fifo" | age -r "$NGF_BACKUP_AGE_RECIPIENT" -o "$dir/$artifact"
  else
    encryption=gpg
    artifact=database.dump.gpg
    ngf_pg SRC -- pg_dump "${dump_args[@]}" | tee "$work/fifo" | gpg --batch --yes --trust-model always --encrypt -r "$NGF_BACKUP_GPG_RECIPIENT" -o "$dir/$artifact"
  fi
  wait "$sha_pid"
  plain_sha=$(cat "$work/plain.sha")
  toc_entries="not checked (encrypted; checked at restore)"
else
  artifact=database.dump
  ngf_pg SRC -- pg_dump "${dump_args[@]}" > "$dir/$artifact"
  plain_sha=$(ngf_sha256_file "$dir/$artifact")
  # The archive must be readable: list its table of contents.
  toc_entries=$(ngf_pg SRC -- pg_restore --list < "$dir/$artifact" | grep -c -v '^;' || true)
  [ "$toc_entries" -gt 0 ] || ngf_die "the dump's table of contents is empty or unreadable"
fi

# 3. Release the snapshot.
printf '%s\n' "commit;" >&"${SNAP[1]}" 2> /dev/null || true
exec {SNAP[1]}>&- 2> /dev/null || true
wait "$snap_pid" 2> /dev/null || true
snap_pid=

t1=$(ngf_now_ms)
server_version=$(ngf_q SRC "show server_version")
client_version=$(ngf_pg SRC -- pg_dump --version)
sysid=$(ngf_q SRC "select system_identifier from pg_control_system()" 2> /dev/null || echo unavailable)
migrations=$(ngf_q SRC "select coalesce(max(version), 'none') || ' (' || count(*) || ' applied)' from supabase_migrations.schema_migrations" 2> /dev/null || echo "no supabase_migrations table")
size=$(stat -c %s "$dir/$artifact")

cat > "$dir/backup-info.txt" << INFO
format=ngf-backup-1
created_utc=$stamp
source_label=$SRC_LABEL
source_host=$SRC_HOST
source_port=$SRC_PORT
source_dbname=$SRC_DB
source_system_identifier=$sysid
server_version=$server_version
client_version=$client_version
latest_migration=$migrations
artifact=$artifact
artifact_bytes=$size
encryption=$encryption
plaintext_sha256=$plain_sha
toc_entries=$toc_entries
tables_counted=$tables
rows_counted=$rows
duration_ms=$((t1 - t0))
roles_included=no (cluster-wide; recreate them from the provider, or restore into a project that already has them)
INFO
(cd "$dir" && sha256sum "$artifact" backup-info.txt row-counts.txt > SHA256SUMS)
chmod 600 "$dir"/*

ngf_log "done in $((t1 - t0)) ms: $artifact ($size bytes, encryption: $encryption), $tables tables, $rows rows"
printf '%s\n' "$dir"
