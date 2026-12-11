#!/usr/bin/env bash
# Copies every object of the private photo buckets (progress photos, Body Scan photos, avatars) out of Supabase
# Storage, through the Storage API with the service key, and writes a manifest of every object copied
# (bucket, path, size, sha256). Database backups do NOT contain these files: storage.objects holds only their names.
#
#   SUPABASE_URL=https://... SUPABASE_SERVICE_ROLE_KEY=... bash scripts/ops/copy-photos.sh --out-dir /private/folder
#
# Destinations (pick one):
#   --out-dir DIR                  files go to DIR/ngf-photos-<stamp>/<bucket>/<path> on this computer, with the
#                                  manifest beside them. With NGF_BACKUP_AGE_RECIPIENT set, each file is stored
#                                  encrypted (<path>.age); the manifest keeps the original size and sha256.
#   --to-buckets                   files go to buckets on DEST_SUPABASE_URL instead (another project), each
#                                  created private if it is missing; the destination is then listed and every size
#                                  compared with the manifest. The manifest is still written under --out-dir.
#   --dest-bucket-suffix SUFFIX    with --to-buckets (implied): the destination bucket is "<bucket><SUFFIX>". Needed
#                                  when the destination is the same server, which is otherwise refused. "Same server"
#                                  compares the lower-cased host and port, with every loopback spelling (localhost,
#                                  127.0.0.1, ::1) counted as one; on the same server no destination bucket may be a
#                                  source bucket or one of the app's photo buckets.
#   --overwrite                    with --to-buckets: allow copying into a destination bucket that already holds
#                                  objects, replacing objects of the same name. Without it, a non-empty destination
#                                  bucket is refused and nothing is ever replaced.
#
# Options:
#   --bucket NAME                   copy this bucket (repeatable). Default: progress-photos body-scans avatars
#   --i-understand-this-is-remote   needed, with NGF_CONFIRM_REMOTE_HOST=<exact host>, for a storage host that is not
#                                   this computer. If source and destination are both remote, list both exact
#                                   hosts in NGF_CONFIRM_REMOTE_HOST, separated by a space.
#
# Environment (keys are read from the environment only, sent in a header file readable only by you, never printed):
#   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY             the project to copy from
#   DEST_SUPABASE_URL, DEST_SUPABASE_SERVICE_ROLE_KEY   the destination project (bucket mode only)
#   NGF_BACKUP_AGE_RECIPIENT                            optional: encrypt each copied file (directory mode)
#
# It never deletes or changes anything in the source buckets. docs/operations/BACKUP_AND_RESTORE.md has the schedule.
set -euo pipefail
set +x
# shellcheck source=scripts/ops/backup-lib.sh
. "$(dirname "$0")/backup-lib.sh"

out_root=
dest_suffix=
to_buckets=0
overwrite=0
remote_ok=0
buckets=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --out-dir) out_root=${2:?--out-dir needs a folder}; shift 2 ;;
    --to-buckets) to_buckets=1; shift ;;
    --dest-bucket-suffix) dest_suffix=${2:?--dest-bucket-suffix needs a suffix}; to_buckets=1; shift 2 ;;
    --overwrite) overwrite=1; shift ;;
    --bucket) buckets+=("${2:?--bucket needs a name}"); shift 2 ;;
    --i-understand-this-is-remote) remote_ok=1; shift ;;
    -h | --help) sed -n '2,/^set -euo/{/^set -euo/d;p}' "$0"; exit 0 ;;
    *) ngf_die "unknown option '$1' (see --help). Keys go in environment variables, never on the command line." ;;
  esac
done
[ "${#buckets[@]}" -gt 0 ] || buckets=(progress-photos body-scans avatars)
[ -n "$out_root" ] || ngf_die "--out-dir is required (a private folder outside the repository)"
for b in "${buckets[@]}"; do [[ "$b" =~ ^[a-z0-9][a-z0-9._-]*$ ]] || ngf_die "invalid bucket name '$b'"; done
[[ "$dest_suffix" =~ ^[a-z0-9._-]*$ ]] || ngf_die "invalid --dest-bucket-suffix"
ngf_require_cmd curl jq sha256sum
[ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ] && [ "$to_buckets" = 0 ] && ngf_require_cmd age

url_host() { node -e 'try { process.stdout.write(new URL(process.argv[1]).hostname.replace(/^\[|\]$/g, "")) } catch { process.exit(2) }' "$1"; }
# url_server URL: "host:port" with the host lower-cased, the default port filled in, and every loopback spelling
# written as "loopback", so two spellings of one server compare equal.
url_server() {
  node -e '
    try {
      const u = new URL(process.argv[1]);
      let h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) h = "loopback";
      const port = u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");
      process.stdout.write(h + ":" + port);
    } catch { process.exit(2); }' "$1"
}
[ -n "${SUPABASE_URL:-}" ] || ngf_die "SUPABASE_URL is not set"
[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ] || ngf_die "SUPABASE_SERVICE_ROLE_KEY is not set (environment only)"
src_url=${SUPABASE_URL%/}
src_host=$(url_host "$src_url") || ngf_die "SUPABASE_URL is not a valid URL"
ngf_remote_guard "source storage" "$src_host" "$remote_ok"
mode=dir
if [ "$to_buckets" = 1 ]; then
  mode=bucket
  [ -n "${DEST_SUPABASE_URL:-}" ] || ngf_die "DEST_SUPABASE_URL is not set (bucket mode)"
  [ -n "${DEST_SUPABASE_SERVICE_ROLE_KEY:-}" ] || ngf_die "DEST_SUPABASE_SERVICE_ROLE_KEY is not set (bucket mode)"
  dest_url=${DEST_SUPABASE_URL%/}
  dest_host=$(url_host "$dest_url") || ngf_die "DEST_SUPABASE_URL is not a valid URL"
  ngf_remote_guard "destination storage" "$dest_host" "$remote_ok"
  if [ "$(url_server "$dest_url")" = "$(url_server "$src_url")" ]; then
    # The same server: every destination name must be new, never a source bucket or one of the app's photo buckets.
    for b in "${buckets[@]}"; do
      for taken in "${buckets[@]}" progress-photos body-scans avatars exercise-media; do
        if [ "$b$dest_suffix" = "$taken" ]; then
          ngf_die "refusing: the destination is the source server and the destination bucket '$b$dest_suffix' is a source or app bucket (that would write over the photos). Use --dest-bucket-suffix with a new name."
        fi
      done
    done
  fi
elif [ "$overwrite" = 1 ]; then
  ngf_die "--overwrite only applies with --to-buckets"
fi

umask 077
mkdir -p "$out_root"
ngf_refuse_inside_repo "$out_root"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dir="$out_root/ngf-photos-$stamp"
[ ! -e "$dir" ] || ngf_die "$dir already exists"
mkdir -m 700 "$dir"
work=$(mktemp -d)
trap 'rm -f "$work"/src.h "$work"/dst.h "$work"/obj "$work"/resp "$work"/page.*; rmdir "$work" 2> /dev/null || true' EXIT

# Request headers live in files only this user can read, so keys never appear in a process's arguments.
printf 'apikey: %s\nAuthorization: Bearer %s\n' "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY" > "$work/src.h"
if [ "$mode" = bucket ]; then
  printf 'apikey: %s\nAuthorization: Bearer %s\n' "$DEST_SUPABASE_SERVICE_ROLE_KEY" "$DEST_SUPABASE_SERVICE_ROLE_KEY" > "$work/dst.h"
fi
curl_src() { curl -sS --fail-with-body --retry 3 --retry-delay 2 --max-time 300 -H @"$work/src.h" "$@"; }
curl_dst() { curl -sS --fail-with-body --retry 3 --retry-delay 2 --max-time 300 -H @"$work/dst.h" "$@"; }
enc_path() { jq -rn --arg p "$1" '$p | split("/") | map(@uri) | join("/")'; }

# list_bucket SIDE BUCKET PREFIX: prints "path<TAB>size" for every object under PREFIX, walking folders.
# SIDE is src or dst (which project, and which key).
list_bucket() {
  local side=$1 bucket=$2 prefix=$3 offset=0 n folders base page
  if [ "$side" = src ]; then base=$src_url; else base=$dest_url; fi
  page=$(mktemp "$work/page.XXXXXX")
  while :; do
    "curl_$side" -X POST "$base/storage/v1/object/list/$bucket" -H 'Content-Type: application/json' \
      -d "$(jq -cn --arg p "$prefix" --argjson o "$offset" '{prefix: $p, limit: 1000, offset: $o, sortBy: {column: "name", order: "asc"}}')" > "$page"
    n=$(jq 'length' "$page")
    jq -r --arg p "$prefix" '.[] | select(.id != null) | [($p + .name), (.metadata.size // -1 | tostring)] | @tsv' "$page"
    folders=$(jq -r --arg p "$prefix" '.[] | select(.id == null) | $p + .name + "/"' "$page")
    if [ -n "$folders" ]; then
      while IFS= read -r f; do list_bucket "$side" "$bucket" "$f"; done <<< "$folders"
    fi
    [ "$n" -lt 1000 ] && break
    offset=$((offset + 1000))
  done
  rm -f "$page"
}

ensure_dest_bucket() {
  local b=$1
  if ! curl_dst "$dest_url/storage/v1/bucket/$b" > /dev/null 2>&1; then
    curl_dst -X POST "$dest_url/storage/v1/bucket" -H 'Content-Type: application/json' \
      -d "$(jq -cn --arg b "$b" '{id: $b, name: $b, public: false}')" > /dev/null
    ngf_log "created private destination bucket $b"
  fi
}

manifest="$dir/photo-manifest.tsv"
printf 'bucket\tpath\tsize\tsha256\n' > "$manifest"
t0=$(ngf_now_ms)
total_files=0
total_bytes=0
ngf_log "copying ${buckets[*]} from $src_host to $([ "$mode" = dir ] && printf '%s' "$dir" || printf '%s (bucket suffix %s)' "$dest_host" "$dest_suffix")"
for bucket in "${buckets[@]}"; do
  if ! curl_src "$src_url/storage/v1/bucket/$bucket" > /dev/null 2>&1; then
    ngf_log "bucket $bucket does not exist on the source: skipped"
    continue
  fi
  if [ "$mode" = bucket ]; then
    ensure_dest_bucket "$bucket$dest_suffix"
    existing=$(list_bucket dst "$bucket$dest_suffix" "")
    if [ "$overwrite" = 0 ] && [ -n "$existing" ]; then
      ngf_die "refusing: the destination bucket $bucket$dest_suffix already holds objects. Choose a new --dest-bucket-suffix, or pass --overwrite to replace objects of the same name."
    fi
  fi
  files=0
  bytes=0
  listing=$(list_bucket src "$bucket" "")
  while IFS=$'\t' read -r path listed_size; do
    [ -n "$path" ] || continue
    case "/$path/" in */../* | */./* | //*) ngf_die "refusing an unsafe object name in $bucket" ;; esac
    ep=$(enc_path "$path")
    curl_src -o "$work/obj" "$src_url/storage/v1/object/$bucket/$ep"
    size=$(stat -c %s "$work/obj")
    sha=$(ngf_sha256_file "$work/obj")
    if [ "$listed_size" != -1 ] && [ "$listed_size" != "$size" ]; then
      ngf_die "$bucket object size changed while copying (listed $listed_size, downloaded $size); run again"
    fi
    if [ "$mode" = dir ]; then
      mkdir -p "$dir/$bucket/$(dirname "$path")"
      if [ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ]; then
        age -r "$NGF_BACKUP_AGE_RECIPIENT" -o "$dir/$bucket/$path.age" "$work/obj"
      else
        mv "$work/obj" "$dir/$bucket/$path"
      fi
    else
      ctype=$(file -b --mime-type "$work/obj" 2> /dev/null || echo application/octet-stream)
      # x-upsert stays false unless --overwrite was given: an object that appeared meanwhile is never replaced.
      curl_dst -X POST "$dest_url/storage/v1/object/$bucket$dest_suffix/$ep" -H "Content-Type: $ctype" -H "x-upsert: $([ "$overwrite" = 1 ] && echo true || echo false)" \
        --data-binary @"$work/obj" > "$work/resp"
    fi
    rm -f "$work/obj"
    printf '%s\t%s\t%s\t%s\n' "$bucket" "$path" "$size" "$sha" >> "$manifest"
    files=$((files + 1))
    bytes=$((bytes + size))
  done <<< "$listing"
  # In bucket mode, list the destination and compare every size with the manifest: exactly equal for a bucket that
  # started empty; with --overwrite, every manifest entry must be there (older objects may remain beside them).
  if [ "$mode" = bucket ]; then
    want=$(awk -F'\t' -v b="$bucket" '$1 == b { print $2 "\t" $3 }' "$manifest" | sort)
    have=$(list_bucket dst "$bucket$dest_suffix" "" | sort)
    if [ "$overwrite" = 1 ]; then
      [ -z "$(comm -23 <(printf '%s\n' "$want" | sed '/^$/d') <(printf '%s\n' "$have" | sed '/^$/d'))" ] ||
        ngf_die "destination bucket $bucket$dest_suffix is missing objects of the manifest after copying"
    else
      [ "$want" = "$have" ] || ngf_die "destination bucket $bucket$dest_suffix does not match the manifest after copying"
    fi
  fi
  ngf_log "$bucket: $files objects, $bytes bytes"
  total_files=$((total_files + files))
  total_bytes=$((total_bytes + bytes))
done
t1=$(ngf_now_ms)

cat > "$dir/copy-info.txt" << INFO
format=ngf-photos-1
created_utc=$stamp
source_host=$src_host
destination=$([ "$mode" = dir ] && printf 'directory' || printf 'bucket on %s with suffix %s' "$dest_host" "$dest_suffix")
buckets=${buckets[*]}
encryption=$([ -n "${NGF_BACKUP_AGE_RECIPIENT:-}" ] && [ "$mode" = dir ] && printf age || printf none)
objects=$total_files
bytes=$total_bytes
duration_ms=$((t1 - t0))
INFO
(cd "$dir" && sha256sum photo-manifest.tsv copy-info.txt > SHA256SUMS)
ngf_log "done in $((t1 - t0)) ms: $total_files objects, $total_bytes bytes; manifest $manifest"
printf '%s\n' "$dir"
