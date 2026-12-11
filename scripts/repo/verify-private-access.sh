#!/usr/bin/env bash
# Read-only check of the repository's privacy and access settings, after it is made private
# (docs/security/PRIVATE_ACCESS_VERIFICATION.md). It only READS through the GitHub API (GET requests via `gh api`);
# it never changes a setting, starts a workflow or reads a secret's value (GitHub never returns values).
#
# Usage:  bash scripts/repo/verify-private-access.sh OWNER/REPO [reader-login ...]
#   OWNER/REPO     the repository as it is named after the move, e.g. my-org/narrow-gate-fitness
#   reader-login   GitHub usernames that should have Read access only (optional)
# Needs: the GitHub CLI (gh), signed in as an owner or admin of the repository (some settings are visible only to
# admins). Each line prints PASS, FAIL or CHECK BY HAND (when the API would not answer, which is not a pass).
set -u
REPO="${1:?usage: verify-private-access.sh OWNER/REPO [reader-login ...]}"
shift
READERS=("$@")
fails=0; unknown=0
pass() { printf 'PASS            %s\n' "$1"; }
fail() { printf 'FAIL            %s\n' "$1"; fails=$((fails + 1)); }
hand() { printf 'CHECK BY HAND   %s\n' "$1"; unknown=$((unknown + 1)); }
get() { gh api -X GET -H "Accept: application/vnd.github+json" "$@" 2>/dev/null; }
# 0 = exists, 1 = GitHub answered 404 (does not exist), 2 = could not tell (no permission, network, anything else).
exists() { local err; err=$(gh api -X GET "$1" 2>&1 >/dev/null) && return 0; case "$err" in *"HTTP 404"*) return 1;; *) return 2;; esac; }

command -v gh >/dev/null || { echo "The GitHub CLI (gh) is not installed."; exit 2; }

# 1. Visibility and owner
get "repos/$REPO" >/dev/null || { echo "Cannot read repos/$REPO (wrong name, or not signed in with access)."; exit 2; }
vis=$(gh api "repos/$REPO" --jq '.visibility' 2>/dev/null || true)
[ "$vis" = "private" ] && pass "Repository is private" || fail "Repository visibility is '$vis', not private"
otype=$(gh api "repos/$REPO" --jq '.owner.type' 2>/dev/null || true)
[ "$otype" = "Organization" ] && pass "Owned by an organization (Read roles and environments available)" \
  || fail "Owner type is '$otype': on a personal private repository every collaborator has write access"

# 2. Release secrets must not be repository-level (they belong in their environments)
names=$(gh api "repos/$REPO/actions/secrets" --paginate --jq '.secrets[].name' 2>/dev/null) && {
  bad=$(printf '%s\n' "$names" | grep -E '^(TF_|ANDROID_UPLOAD_|DEMO_SUPABASE_|VERCEL_|CRON_SECRET$)' || true)
  [ -z "$bad" ] && pass "No release or deployment secrets at repository level" \
    || fail "Still at repository level (move into their environment, then delete): $(echo $bad)"
} || hand "Repository secrets list (Settings > Secrets and variables > Actions)"

# 3. Environments exist, with branch rules
for env in testflight android-release demo-preview billing; do
  exists "repos/$REPO/environments/$env"; e=$?
  [ $e -eq 1 ] && { fail "Environment '$env' does not exist (create it and move its secrets there)"; continue; }
  [ $e -eq 2 ] && { hand "Environment '$env' (could not read it)"; continue; }
  rules=$(gh api "repos/$REPO/environments/$env" --jq '(.deployment_branch_policy != null)' 2>/dev/null)
  reviewers=$(gh api "repos/$REPO/environments/$env" --jq '[.protection_rules[]? | select(.type=="required_reviewers")] | length' 2>/dev/null)
  [ "$rules" = "true" ] && pass "Environment '$env' limits which branches can use it" || fail "Environment '$env' allows every branch"
  if [ "$env" = "testflight" ]; then
    [ "${reviewers:-0}" -ge 1 ] 2>/dev/null && pass "Environment 'testflight' requires a reviewer" || fail "Environment 'testflight' has no required reviewer"
  fi
done

# 4. Collaborators: the named readers have Read (pull) only; list everyone with write or more
collab=$(gh api "repos/$REPO/collaborators?affiliation=all&per_page=100" --paginate --jq '.[] | "\(.login) \(.role_name)"' 2>/dev/null) && {
  printf '                Collaborators and roles:\n'; printf '%s\n' "$collab" | sed 's/^/                  /'
  for r in "${READERS[@]}"; do
    role=$(printf '%s\n' "$collab" | awk -v u="$r" 'tolower($1)==tolower(u){print $2}')
    case "$role" in read|triage) pass "$r has '$role' (no push, no workflows, no secrets)";; "") fail "$r is not a collaborator";; *) fail "$r has '$role', more than read";; esac
  done
} || hand "Collaborators and roles (Settings > Collaborators and teams)"

# 5. Rulesets on main (no force push, no deletion, pull request required)
rs=$(gh api "repos/$REPO/rules/branches/main" --jq '[.[].type] | join(",")' 2>/dev/null) && {
  for t in non_fast_forward deletion pull_request; do
    case ",$rs," in *",$t,"*) pass "main: rule '$t' in force";; *) fail "main: rule '$t' missing";; esac
  done
} || hand "Rulesets on main (Settings > Rules > Rulesets)"

# 6. Actions settings that matter on a private repository
pol=$(gh api "repos/$REPO/actions/permissions/workflow" --jq '.default_workflow_permissions' 2>/dev/null) && {
  [ "$pol" = "read" ] && pass "Default workflow token is read-only" || fail "Default workflow token permission is '$pol' (set Read)"
} || hand "Workflow permissions (Settings > Actions > General > Workflow permissions: Read)"
fork=$(gh api "repos/$REPO" --jq '.allow_forking' 2>/dev/null)
[ "$fork" = "false" ] && pass "Private forking is off" || hand "Private forking ('$fork'): turn off unless needed (Settings > General)"
hand "Artifact and log retention 14 days (Settings > Actions > General); the workflows already ask for 14"

# 7. GitHub Pages: should not publish the repository's documents
exists "repos/$REPO/pages"; e=$?
if [ $e -eq 0 ]; then
  src=$(gh api "repos/$REPO/pages" --jq '"\(.source.branch // "")/\(.source.path // "")"' 2>/dev/null)
  hand "GitHub Pages is on (source $src): confirm it publishes only the website, never docs/"
elif [ $e -eq 1 ]; then
  pass "GitHub Pages is not publishing from this repository"
else
  hand "GitHub Pages (could not read; Settings > Pages)"
fi

# 8. The paid evaluation workflow has not been started by the move
last=$(gh api "repos/$REPO/actions/workflows/phase5-live-eval.yml/runs?per_page=1" --jq '.workflow_runs[0] | "\(.created_at) \(.status) \(.conclusion)"' 2>/dev/null) \
  && printf 'INFO            Latest paid-evaluation run: %s (should predate the move)\n' "${last:-none}" \
  || hand "Paid evaluation workflow history (Actions > phase5-live-eval)"

echo
echo "Summary: $fails FAIL, $unknown CHECK BY HAND. Nothing was changed."
[ "$fails" -eq 0 ]
