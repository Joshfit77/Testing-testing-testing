# shellcheck shell=bash
# Shared helpers for the backup, photo copy and restore scripts in this folder. Sourced, never run on its own.
# docs/operations/BACKUP_AND_RESTORE.md explains how the scripts fit together.
#
# Rules every script here follows:
#   - Connection strings and keys come from environment variables only, never from command-line arguments, and are
#     never printed. Logs name a database as host:port/dbname and nothing more.
#   - A database or storage address that is not on this computer (loopback) is treated as production. Using one needs
#     BOTH the script's --i-understand-this-is-remote flag AND NGF_CONFIRM_REMOTE_HOST set to exactly that host name
#     (several exact names separated by spaces when two hosted projects are involved).
#   - PostgreSQL client tools run natively, or inside the container image named by NGF_PG_CLIENT_IMAGE when the
#     installed client is older than the server (pg_dump refuses to dump a newer server). The image gets the
#     connection through PG* environment variables, never through its arguments.

# Turn off command tracing even when a caller ran `bash -x`: tracing would print PGPASSWORD and request headers.
set +x

ngf_log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
ngf_die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# ngf_now_ms: milliseconds since the epoch, for step timings.
ngf_now_ms() { date +%s%3N; }

# ngf_require_cmd NAME...: stop with a clear message when a tool is missing.
ngf_require_cmd() {
  local c
  for c in "$@"; do command -v "$c" > /dev/null 2>&1 || ngf_die "'$c' is not installed (needed by $(basename "$0"))"; done
}

# ngf_is_loopback HOST: true for this computer only (localhost, an IPv4 literal 127.x.y.z, ::1, or no host: the local
# socket). Everything else counts as production, including DNS names that merely start with "127.".
ngf_is_loopback() {
  case "$1" in
    localhost | ::1 | '') return 0 ;;
  esac
  [[ "$1" =~ ^127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$ ]]
}

# ngf_check_extra TOOL ARGS...: the arguments given after -- may only be options from a short allow-list. Connection
# and target options (-d, -h, -p, -U, --dbname, --host, --port, --username, a positional connection string, -f) and
# destructive ones (--clean, --create, --if-exists) would bypass the guards, which only ever check the URL in the
# environment, so anything not listed is refused before any tool runs. The refused value itself is never printed (it
# could be a connection string).
ngf_check_extra() {
  local tool=$1 a ok name
  local pattern_re='^[A-Za-z0-9_.*-]+$'
  shift
  for a in "$@"; do
    ok=0
    case "$tool:$a" in
      pg_dump:--exclude-schema=* | pg_dump:--exclude-table=* | pg_dump:--exclude-table-data=* | pg_dump:--schema=* | pg_dump:--table=*)
        [[ "${a#*=}" =~ $pattern_re ]] && ok=1 ;;
      pg_dump:--compress=[0-9]) ok=1 ;;
      pg_dump:--no-owner | pg_dump:--no-privileges | pg_dump:--no-acl | pg_dump:--no-comments | pg_dump:--no-publications | \
        pg_dump:--no-subscriptions | pg_dump:--no-security-labels | pg_dump:--no-tablespaces | pg_dump:--verbose) ok=1 ;;
      pg_restore:--no-owner | pg_restore:--no-privileges | pg_restore:--no-acl | pg_restore:--no-comments | \
        pg_restore:--no-publications | pg_restore:--no-subscriptions | pg_restore:--no-security-labels | \
        pg_restore:--no-tablespaces | pg_restore:--verbose) ok=1 ;;
    esac
    if [ "$ok" != 1 ]; then
      name=${a%%=*}
      [[ "$name" =~ ^--[a-z-]+$ ]] || name="(not shown)"
      ngf_die "refusing the $tool argument $name after --: only a short list of options may be passed through (see --help). Connection, target and destructive options (-d, -h, -p, -U, --dbname, --host, --clean, --create, -f, a connection string) are never passed through: the guards check only the URL in the environment."
    fi
  done
}

# ngf_remote_guard WHAT HOST FLAG: refuse a non-loopback host unless FLAG is 1 AND NGF_CONFIRM_REMOTE_HOST == HOST.
ngf_remote_guard() {
  local what=$1 host=$2 flag=${3:-0}
  ngf_is_loopback "$host" && return 0
  local kind="a hosted database or service"
  case "$host" in
    *.supabase.co | *.supabase.com | *.supabase.net) kind="a hosted Supabase project (treated as production)" ;;
  esac
  # NGF_CONFIRM_REMOTE_HOST holds the exact host name (or several, separated by spaces, for a copy between two
  # hosted projects). No wildcards, no partial matches.
  local confirmed=0
  case " ${NGF_CONFIRM_REMOTE_HOST:-} " in *" $host "*) confirmed=1 ;; esac
  if [ "$flag" != 1 ] || [ "$confirmed" != 1 ]; then
    ngf_die "refusing: the $what ($host) is $kind, not this computer. If that is really intended, pass --i-understand-this-is-remote AND set NGF_CONFIRM_REMOTE_HOST to exactly '$host'."
  fi
  ngf_log "the $what is remote ($host); confirmed by flag and NGF_CONFIRM_REMOTE_HOST"
}

# ngf_url_fields VAR: prints host, port, user, password, dbname, sslmode, each NUL-terminated, from the postgres URL held
# in the environment variable VAR. The URL is read from the environment by node, so it never appears in any argv.
ngf_url_fields() {
  local var=$1
  [ -n "${!var:-}" ] || ngf_die "$var is not set (a postgresql:// connection string, given as an environment variable)"
  ngf_require_cmd node
  NGF_URL_VAR="$var" node -e '
    const raw = process.env[process.env.NGF_URL_VAR] || "";
    let u;
    try { u = new URL(raw); } catch { process.stderr.write("the connection string is not a valid URL\n"); process.exit(2); }
    if (!/^postgres(ql)?:$/.test(u.protocol)) { process.stderr.write("the connection string must start with postgresql://\n"); process.exit(2); }
    const d = (s) => decodeURIComponent(s || "");
    const f = [u.hostname.replace(/^\[|\]$/g, ""), u.port || "5432", d(u.username), d(u.password), d(u.pathname.replace(/^\//, "")) || "postgres", u.searchParams.get("sslmode") || ""];
    process.stdout.write(f.join("\0") + "\0");
  '
}

# ngf_db_load PREFIX VAR: sets PREFIX_HOST, PREFIX_PORT, PREFIX_USER, PREFIX_PASSWORD, PREFIX_DB, PREFIX_SSLMODE and
# PREFIX_LABEL (host:port/dbname, safe to print) from the URL in VAR.
ngf_db_load() {
  local prefix=$1 var=$2 fields=() f
  while IFS= read -r -d '' f; do fields+=("$f"); done < <(ngf_url_fields "$var")
  [ "${#fields[@]}" -eq 6 ] || ngf_die "could not read the connection string in $var"
  printf -v "${prefix}_HOST" '%s' "${fields[0]}"
  printf -v "${prefix}_PORT" '%s' "${fields[1]}"
  printf -v "${prefix}_USER" '%s' "${fields[2]}"
  printf -v "${prefix}_PASSWORD" '%s' "${fields[3]}"
  printf -v "${prefix}_DB" '%s' "${fields[4]}"
  printf -v "${prefix}_SSLMODE" '%s' "${fields[5]}"
  printf -v "${prefix}_LABEL" '%s' "${fields[0]}:${fields[1]}/${fields[4]}"
}

# ngf_pg PREFIX [DBNAME] -- TOOL ARGS...: runs a PostgreSQL client tool against the database loaded under PREFIX
# (optionally a different database name on the same server). Connection details travel as PG* environment variables.
ngf_pg() {
  local prefix=$1 db
  shift
  if [ "$1" != "--" ]; then db=$1; shift; else db=; fi
  [ "$1" = "--" ] || ngf_die "ngf_pg: expected --"
  shift
  local h="${prefix}_HOST" p="${prefix}_PORT" u="${prefix}_USER" w="${prefix}_PASSWORD" d="${prefix}_DB" s="${prefix}_SSLMODE"
  local tool=$1
  shift
  (
    # Drop every libpq variable the caller may have set (PGHOSTADDR, PGSERVICE, PGSERVICEFILE, PGOPTIONS, PGSYSCONFDIR,
    # PGTARGETSESSIONATTRS, ...): any of them could send the tool to a different server or database than the one the
    # guards approved. Only certificate-trust files are kept; they cannot change where the tool connects.
    local v
    for v in $(compgen -e); do
      case "$v" in
        PGSSLROOTCERT | PGSSLCRL | PGSSLCRLDIR) ;;
        PG*) unset "$v" ;;
      esac
    done
    export PGHOST="${!h}" PGPORT="${!p}" PGUSER="${!u}" PGPASSWORD="${!w}" PGDATABASE="${db:-${!d}}" PGAPPNAME="ngf-backup-scripts" PGCONNECT_TIMEOUT=15
    if [ -n "${!s}" ]; then export PGSSLMODE="${!s}"; else unset PGSSLMODE; fi
    if [ -n "${NGF_PG_CLIENT_IMAGE:-}" ]; then
      local mounts=()
      [ -n "${NGF_PG_MOUNT:-}" ] && mounts=(-v "${NGF_PG_MOUNT}:${NGF_PG_MOUNT}:ro")
      docker run --rm -i --network host "${mounts[@]}" \
        -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGAPPNAME -e PGCONNECT_TIMEOUT -e PGSSLMODE \
        --entrypoint "$tool" "$NGF_PG_CLIENT_IMAGE" "$@"
    else
      "$tool" "$@"
    fi
  )
}

# ngf_q PREFIX [DBNAME] SQL: one query, unaligned, tuples only, stop on error.
ngf_q() {
  local prefix=$1 db=
  if [ "$#" -eq 3 ]; then db=$2; shift; fi
  ngf_pg "$prefix" $db -- psql -X -q -At -F '|' -v ON_ERROR_STOP=1 -c "$2"
}

# ngf_check_client PREFIX: the client tools must be at least as new as the server, or pg_dump refuses.
ngf_check_client() {
  local prefix=$1 server client
  server=$(ngf_q "$prefix" "show server_version_num") || ngf_die "cannot connect to ${prefix} database"
  server=$((server / 10000))
  client=$(ngf_pg "$prefix" -- pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
  if [ "$client" -lt "$server" ]; then
    ngf_die "pg_dump $client is older than the server ($server). Install the PostgreSQL $server client, or set NGF_PG_CLIENT_IMAGE to a trusted image that has it (locally: the Supabase database image, e.g. the image of the supabase_db_* container)."
  fi
  ngf_log "PostgreSQL server $server, client tools $client${NGF_PG_CLIENT_IMAGE:+ (from the container image)}"
}

# Row counts of every table the connecting role can read, outside the system schemas, as schema.table|count lines.
NGF_ROW_COUNTS_SQL="select n.nspname || '.' || c.relname || '|' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
  and n.nspname not like 'pg_temp%' and has_table_privilege(c.oid, 'select')
order by 1"

# ngf_sha256_file FILE: the hex digest only.
ngf_sha256_file() { sha256sum "$1" | cut -d' ' -f1; }

# ngf_refuse_inside_repo DIR: backups hold members' data; never write them into the git work tree unless git ignores
# that path.
ngf_refuse_inside_repo() {
  local dir=$1 top
  top=$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2> /dev/null) || return 0
  case "$(cd "$dir" && pwd -P)/" in
    "$(cd "$top" && pwd -P)/"*)
      git -C "$top" check-ignore -q "$dir" || ngf_die "refusing to write backups inside the repository ($dir): it is not ignored by git, and backups hold members' data. Choose a folder outside the repository."
      ;;
  esac
}
