#!/usr/bin/env bash
# Restores a backup made by backup-database.sh into a SEPARATE, EMPTY target database, then proves it: it runs
# scripts/verify-database.sql against the target and compares the exact row count of every table with the counts
# recorded at backup time.
#
#   TARGET_DATABASE_URL=postgresql://... bash scripts/ops/restore-database.sh --backup-dir /path/ngf-backup-<stamp>
#
# Safety rules (none of them can be switched off by an environment variable alone):
#   - Never into the source: the target is refused when it is the database the backup came from (same host, port and
#     name; same cluster identifier and name; or the same as SOURCE_DATABASE_URL when that is set).
#   - Never over data: the target is refused when any table outside the system catalogs holds a row (only the
#     services' own migration bookkeeping, which a new Supabase project fills by itself, is not counted), and when a
#     table cannot be read by the connecting role, unless --force-empty-check is given.
#   - Never remote by accident: a target that is not on this computer needs --i-understand-this-is-remote AND
#     NGF_CONFIRM_REMOTE_HOST=<exact host>. Restoring over a live project is never the procedure: restore into a new
#     project and copy back only what was lost (docs/operations/BACKUP_AND_RESTORE.md).
#   - All or nothing: pg_restore runs in one transaction and stops at the first error.
#
# Options:
#   --backup-dir DIR                the folder backup-database.sh printed (required)
#   --force-empty-check             skip the "target holds no data" check (only for a target you checked by hand)
#   --i-understand-this-is-remote   see above
#   --skip-schema NAME              leave a schema out (repeatable), e.g. cron when the target is not the server's
#                                   main database (pg_cron lives in one database per server)
#   --skip-extension NAME           leave an extension out (repeatable), e.g. pg_cron
#   --no-verify                     skip verify-database.sql (row counts are still compared)
#   -- ARGS                         extra pg_restore options, from an allow-list only: --no-owner, --no-privileges,
#                                   --no-acl, --no-comments, --no-publications, --no-subscriptions,
#                                   --no-security-labels, --no-tablespaces, --verbose. Anything else (-d, -h, -p, -U,
#                                   --clean, --create, --if-exists, -f, ...) is refused before anything runs: it could
#                                   point pg_restore at a database the checks never saw.
#
# Environment:
#   TARGET_DATABASE_URL             the database to restore into (required). Never pass it as an argument.
#   SOURCE_DATABASE_URL             optional: also refuse this exact database as a target
#   VERIFY_DATABASE_URL             optional: the same target database, reached as the role used day to day (on
#                                   Supabase: postgres) for the checks and row counts. Defaults to TARGET_DATABASE_URL.
#                                   Restoring may need a more privileged role than the checks expect: the definitions
#                                   verify-database.sql reads depend on the role's search_path.
#   NGF_BACKUP_AGE_IDENTITY_FILE    path to the age identity file, for an .age backup
#   NGF_PG_CLIENT_IMAGE             optional: run the client tools from this container image
set -euo pipefail
set +x
# shellcheck source=scripts/ops/backup-lib.sh
. "$(dirname "$0")/backup-lib.sh"

backup_dir=
force_empty=0
remote_ok=0
verify=1
skip_schemas=()
skip_exts=()
extra=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --backup-dir) backup_dir=${2:?--backup-dir needs a folder}; shift 2 ;;
    --force-empty-check) force_empty=1; shift ;;
    --i-understand-this-is-remote) remote_ok=1; shift ;;
    --skip-schema) skip_schemas+=("${2:?--skip-schema needs a name}"); shift 2 ;;
    --skip-extension) skip_exts+=("${2:?--skip-extension needs a name}"); shift 2 ;;
    --no-verify) verify=0; shift ;;
    --) shift; extra=("$@"); break ;;
    -h | --help) sed -n '2,/^set -euo/{/^set -euo/d;p}' "$0"; exit 0 ;;
    *) ngf_die "unknown option '$1' (see --help). Connection strings go in TARGET_DATABASE_URL, never on the command line." ;;
  esac
done
ngf_check_extra pg_restore "${extra[@]}"
[ -n "$backup_dir" ] || ngf_die "--backup-dir is required"
[ -f "$backup_dir/backup-info.txt" ] && [ -f "$backup_dir/SHA256SUMS" ] || ngf_die "$backup_dir is not a backup made by backup-database.sh"
for n in "${skip_schemas[@]}" "${skip_exts[@]}"; do [[ "$n" =~ ^[a-z_][a-z0-9_]*$ ]] || ngf_die "invalid schema or extension name '$n'"; done
ngf_require_cmd sha256sum node
[ -n "${NGF_PG_CLIENT_IMAGE:-}" ] && ngf_require_cmd docker || ngf_require_cmd pg_restore psql
repo=$(cd "$(dirname "$0")/../.." && pwd)

info() { sed -n "s/^$1=//p" "$backup_dir/backup-info.txt" | head -1; }
same_host() { # loopback spellings are the same computer
  if ngf_is_loopback "$1" && ngf_is_loopback "$2"; then return 0; fi
  [ "$1" = "$2" ]
}

ngf_db_load TGT TARGET_DATABASE_URL
ngf_remote_guard "restore target" "$TGT_HOST" "$remote_ok"
if [ -n "${VERIFY_DATABASE_URL:-}" ]; then
  ngf_db_load VFY VERIFY_DATABASE_URL
  { same_host "$VFY_HOST" "$TGT_HOST" && [ "$VFY_PORT" = "$TGT_PORT" ] && [ "$VFY_DB" = "$TGT_DB" ]; } ||
    ngf_die "VERIFY_DATABASE_URL must reach the same database as TARGET_DATABASE_URL"
else
  ngf_db_load VFY TARGET_DATABASE_URL
fi

t_start=$(ngf_now_ms)
step_t=$t_start
step() { local now; now=$(ngf_now_ms); ngf_log "$1 ($((now - step_t)) ms)"; step_t=$now; }

# 1. The backup is intact.
(cd "$backup_dir" && sha256sum --quiet -c SHA256SUMS) || ngf_die "checksums do not match: the backup is damaged or was changed"
artifact=$(info artifact)
encryption=$(info encryption)
step "checksums match for $artifact (encryption: $encryption)"

# 2. Never into the source.
src_host=$(info source_host)
src_port=$(info source_port)
src_db=$(info source_dbname)
src_sysid=$(info source_system_identifier)
if same_host "$TGT_HOST" "$src_host" && [ "$TGT_PORT" = "$src_port" ] && [ "$TGT_DB" = "$src_db" ]; then
  ngf_die "refusing: the target $TGT_LABEL is the database this backup came from. Restore into a new, separate database."
fi
if [ -n "${SOURCE_DATABASE_URL:-}" ]; then
  ngf_db_load SRCNOW SOURCE_DATABASE_URL
  if same_host "$TGT_HOST" "$SRCNOW_HOST" && [ "$TGT_PORT" = "$SRCNOW_PORT" ] && [ "$TGT_DB" = "$SRCNOW_DB" ]; then
    ngf_die "refusing: the target is the same database as SOURCE_DATABASE_URL"
  fi
fi
ngf_check_client TGT
tgt_sysid=$(ngf_q TGT "select system_identifier from pg_control_system()" 2> /dev/null || echo unavailable)
if [ "$tgt_sysid" != unavailable ] && [ "$tgt_sysid" = "$src_sysid" ] && [ "$TGT_DB" = "$src_db" ]; then
  ngf_die "refusing: the target is the source database under another address (same cluster identifier and database name)"
fi
step "target $TGT_LABEL is not the source ($(info source_label))"

# 3. Never over data. Every table outside the system catalogs counts, in every schema, except the bookkeeping tables
#    in which Supabase's own services record their migrations (a new, empty project already has rows there). A table
#    the role cannot read is not skipped: it is reported, because it might hold data.
emptiness=$(ngf_q TGT "with t as (
    select n.nspname, c.relname, has_table_privilege(c.oid, 'select') as readable
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p')
      and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
      and n.nspname not like 'pg\_temp\_%' and n.nspname not like 'pg\_toast\_temp\_%'
      and (n.nspname, c.relname) not in (('auth', 'schema_migrations'), ('storage', 'migrations'),
        ('supabase_functions', 'migrations'), ('realtime', 'schema_migrations'))
  ), c as (
    select nspname, relname, readable,
      case when readable then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from (select 1 from %I.%I limit 1) s', nspname, relname), false, true, '')))[1]::text::int else 0 end as has_rows
    from t
  )
  select count(*) filter (where has_rows > 0) || '|' || count(*) filter (where not readable) || '|' ||
    coalesce(string_agg(nspname || '.' || relname, ', ' order by nspname, relname) filter (where has_rows > 0 or not readable), '')
  from c")
IFS='|' read -r nonempty unreadable which <<< "$emptiness"
[[ "$nonempty" =~ ^[0-9]+$ && "$unreadable" =~ ^[0-9]+$ ]] || ngf_die "could not check whether the target is empty"
which=$(printf '%s' "$which" | cut -c1-300)
if [ "$nonempty" != 0 ] || [ "$unreadable" != 0 ]; then
  if [ "$force_empty" = 1 ]; then
    ngf_log "WARNING: the target already holds data in $nonempty table(s) and has $unreadable table(s) this role cannot read ($which); continuing because --force-empty-check was given"
  elif [ "$nonempty" != 0 ]; then
    ngf_die "refusing: the target $TGT_LABEL already holds data in $nonempty table(s): $which. Restore into a new, empty database. --force-empty-check skips this check."
  else
    ngf_die "refusing: the target $TGT_LABEL has $unreadable table(s) this role cannot read, so it cannot be shown to be empty: $which. Check them as a role that can, then pass --force-empty-check."
  fi
fi
step "target holds no data ($nonempty non-empty tables, $unreadable unreadable)"

# 4. Decrypt (if needed) into a private temporary folder.
umask 077
work=$(mktemp -d)
cleanup() {
  [ -f "$work/database.dump" ] && shred -u "$work/database.dump" 2> /dev/null
  rm -f "$work/database.dump" "$work/toc.list" "$work/restore.list"
  rmdir "$work" 2> /dev/null || true
}
trap cleanup EXIT
case "$encryption" in
  none) dump="$backup_dir/$artifact" ;;
  age)
    ngf_require_cmd age
    [ -n "${NGF_BACKUP_AGE_IDENTITY_FILE:-}" ] || ngf_die "this backup is encrypted with age: set NGF_BACKUP_AGE_IDENTITY_FILE to the identity file's path"
    age -d -i "$NGF_BACKUP_AGE_IDENTITY_FILE" -o "$work/database.dump" "$backup_dir/$artifact"
    dump="$work/database.dump"
    ;;
  gpg)
    ngf_require_cmd gpg
    gpg --batch --quiet --decrypt -o "$work/database.dump" "$backup_dir/$artifact"
    dump="$work/database.dump"
    ;;
  *) ngf_die "unknown encryption '$encryption' in backup-info.txt" ;;
esac
[ "$(ngf_sha256_file "$dump")" = "$(info plaintext_sha256)" ] || ngf_die "the decrypted dump does not match the checksum recorded at backup time"
step "dump ready"

# 5. Restore: one transaction, stop at the first error, leaving out the schemas and extensions asked for.
ngf_pg TGT -- pg_restore --list < "$dump" > "$work/toc.list"
cp "$work/toc.list" "$work/restore.list"
for s in "${skip_schemas[@]}"; do
  grep -v -E "^[0-9]+; [0-9]+ [0-9]+ ([A-Z]+ )+$s |^[0-9]+; [0-9]+ [0-9]+ ([A-Z]+ )+- (SCHEMA )?$s( |\$)" "$work/restore.list" > "$work/restore.list.new" || true
  mv "$work/restore.list.new" "$work/restore.list"
done
for e in "${skip_exts[@]}"; do
  grep -v -E "^[0-9]+; [0-9]+ [0-9]+ (COMMENT - )?EXTENSION (- )?$e( |\$)" "$work/restore.list" > "$work/restore.list.new" || true
  mv "$work/restore.list.new" "$work/restore.list"
done
total=$(grep -c -v '^;' "$work/toc.list" || true)
kept=$(grep -c -v '^;' "$work/restore.list" || true)
ngf_log "restoring $kept of $total archive entries (left out: schemas [${skip_schemas[*]:-}] extensions [${skip_exts[*]:-}])"
list_arg="$work/restore.list"
[ -n "${NGF_PG_CLIENT_IMAGE:-}" ] && export NGF_PG_MOUNT="$work"
ngf_pg TGT -- pg_restore --no-password --exit-on-error --single-transaction -d "$TGT_DB" -L "$list_arg" "${extra[@]}" < "$dump"
step "pg_restore finished without errors"

# 6. Verify: the repository's read-only database checks.
verify_result="skipped (--no-verify)"
if [ "$verify" = 1 ]; then
  # verify-database.sql stops with an error (non-zero exit) when a check fails; its last line summarises the run.
  verify_out=$(ngf_pg VFY -- psql -X -q -At -F ' | ' -v ON_ERROR_STOP=1 < "$repo/scripts/verify-database.sql" 2>&1) ||
    { printf '%s\n' "$verify_out" | sed 's/^/  verify: /' >&2; ngf_die "verify-database.sql FAILED on the restored database"; }
  printf '%s\n' "$verify_out" | sed 's/^/  verify: /' >&2
  failed=$(printf '%s\n' "$verify_out" | grep -c 'FAILED' || true)
  [ "$failed" = 0 ] || ngf_die "verify-database.sql reported $failed FAILED line(s) on the restored database"
  verify_result=$(printf '%s\n' "$verify_out" | grep -E '^PASS: ' | tail -1 | sed -E 's/ Read only.*//')
  if [ -z "$verify_result" ]; then # older form of the file: one "name | ok" row per check
    checks=$(printf '%s\n' "$verify_out" | grep -c ' | ok$' || true)
    [ "$checks" -gt 0 ] || ngf_die "verify-database.sql returned no checks"
    verify_result="$checks checks ok"
  fi
  step "verify-database.sql: $verify_result"
fi

# 7. Row counts: every table counted at backup time must have exactly the same number of rows now.
target_counts=$(ngf_q VFY "$NGF_ROW_COUNTS_SQL")
compare=$(awk -F'|' -v skip=" ${skip_schemas[*]:-} " '
  NR == FNR { tgt[$1] = $2; next }
  { split($1, p, "."); if (index(skip, " " p[1] " ")) { skipped++; next } }
  !($1 in tgt) { missing++; bad = bad "\n  missing: " $1; next }
  tgt[$1] != $2 { diff++; bad = bad "\n  differs: " $1 " backup=" $2 " restored=" tgt[$1]; next }
  { same++; rows += $2 }
  END { printf "%d tables match (%d rows); %d differ; %d missing; %d left out%s\n", same, rows, diff, missing, skipped, bad }
' <(printf '%s\n' "$target_counts") "$backup_dir/row-counts.txt")
ngf_log "row counts: $compare"
case "$compare" in
  *"; 0 differ; 0 missing;"*) ;;
  *) ngf_die "row counts of the restored database do not match the backup" ;;
esac
step "row counts compared"

t_end=$(ngf_now_ms)
printf 'restore_target=%s\nverify=%s\nrow_counts=%s\nduration_ms=%s\n' "$TGT_LABEL" "$verify_result" "$(printf '%s' "$compare" | head -1)" "$((t_end - t_start))"
