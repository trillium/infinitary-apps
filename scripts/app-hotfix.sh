#!/bin/bash
# app-hotfix.sh - build the running app's own commit plus a reviewed fix, install it beside
# the running bundle and keep the fix, so a fix for a live outage reaches the Mac without
# waiting for fork main (docs/rebuild.md, "The hotfix lane"). It never switches by itself.
#
# usage: scripts/app-hotfix.sh --name <fix> <commit>... [--wait-idle <seconds>]
#
# options: [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>] [--repo <checkout>]
#   [--work-dir <dir>] [--version <X.Y.Z-fork.N>] [--keep-worktree]
#   rehearsal: [--app-switch <script>] [--facts <cmd>] [--build <cmd>] [--verify-release <cmd>]
#
# In order it:
#   1. reads the running bundle's commit and version from Contents/Resources/self-map.json;
#   2. makes a temporary worktree at that commit and cherry-picks each named commit onto it;
#      one that does not apply cleanly stops it (exit 3) naming the commit and its files,
#      for the builder to resolve and the reviewer to compare;
#   3. runs scripts/saved-data-facts.mjs for the result and goes on only when the verdict is
#      "same"; any other verdict stops it (exit 4): the captain must be asked;
#   4. picks the next unused X.Y.Z-fork.N, builds with the steps in the header of
#      electron-builder.fork.yml (signed by the fork's sign hook) and runs verify-fork-release.mjs;
#   5. installs the bundle beside the running one with scripts/app-switch.sh install;
#   6. adds the fix to the Mac's kept list (app-switch.sh fix add) under --name, with the
#      hotfix tree's last commit, which is what a bundle must descend from;
#   7. prints the switch command, with --detach, --wait-idle, --wait-hold and --force.
# The build is heavy: run the whole script under infinitary-load-axi run.
# Exit status: 0 built and installed, 1 failed, 2 bad usage, 3 a commit did not apply,
# 4 the saved data would change.
set -euo pipefail

HOME_DIR="${HOME:?}"
DATA_DIR="$HOME_DIR/Library/Application Support/infinitary"
APP_DIR="" SIDE_DIR="" WORK_DIR="" VERSION="" NAME="" FACTS="" BUILD="" VERIFY_RELEASE=""
REPO="$(cd "$(dirname "$0")/.." && pwd -P)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
APP_SWITCH="$SCRIPT_DIR/app-switch.sh"
WAIT_IDLE=900
KEEP_WORKTREE=0
COMMITS=()

fail() { echo "app-hotfix: $1" >&2; exit "${2:-1}"; }
say() { echo "app-hotfix: $1"; }

[[ $# -gt 0 ]] || { awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; exit 2; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; exit 0 ;;
    --name) NAME="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --side-dir) SIDE_DIR="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --work-dir) WORK_DIR="${2:-}"; shift 2 ;;
    --version) VERSION="${2:-}"; shift 2 ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --keep-worktree) KEEP_WORKTREE=1; shift ;;
    --app-switch) APP_SWITCH="${2:-}"; shift 2 ;;
    --facts) FACTS="${2:-}"; shift 2 ;;
    --build) BUILD="${2:-}"; shift 2 ;;
    --verify-release) VERIFY_RELEASE="${2:-}"; shift 2 ;;
    -*) fail "unknown option $1" 2 ;;
    *) COMMITS+=("$1"); shift ;;
  esac
done

[[ "$NAME" =~ ^[A-Za-z0-9_-]+$ ]] || fail "--name needs a fix name of letters, digits, dashes and underscores, not '$NAME'" 2
[[ ${#COMMITS[@]} -gt 0 ]] || fail "name at least one fix commit" 2
[[ "$WAIT_IDLE" =~ ^[0-9]+$ ]] || fail "--wait-idle needs a number of seconds" 2
OVERRIDDEN=""
[[ -z "$APP_DIR$SIDE_DIR" ]] || OVERRIDDEN=1
[[ -z "$APP_DIR" ]] && APP_DIR="$DATA_DIR/work/app"
[[ -z "$SIDE_DIR" ]] && SIDE_DIR="$DATA_DIR/work/app-side"
[[ -z "$WORK_DIR" ]] && WORK_DIR="$DATA_DIR/work/hotfix"
[[ -z "$VERSION" ]] || [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-fork\.[1-9][0-9]*$ ]] || fail "--version needs X.Y.Z-fork.N, not '$VERSION'" 2
LIVE="$APP_DIR/Infinitary.app"
[[ -d "$LIVE" ]] || fail "no running bundle at $LIVE" 1
REPO="$(cd "$REPO" && pwd -P)"

# plutil prints a value only when the key exists (macOS 15 writes its missing-key error to standard output).
map_get() { local v; if v="$(plutil -extract "$2" raw -o - "$1/Contents/Resources/self-map.json" 2>/dev/null)"; then printf '%s\n' "$v"; fi; }
git_repo() { git -C "$REPO" "$@"; }

LIVE_COMMIT="$(map_get "$LIVE" commit)"
LIVE_VERSION="$(map_get "$LIVE" version)"
[[ "$LIVE_COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "$LIVE names no source commit in Resources/self-map.json, so the fix cannot be built onto it" 1
git_repo cat-file -e "$LIVE_COMMIT^{commit}" 2>/dev/null || fail "the checkout $REPO does not know the running commit $LIVE_COMMIT; fetch it there first" 1
say "running bundle: ${LIVE_VERSION:-unknown} at $LIVE_COMMIT"

FULL=()
for c in "${COMMITS[@]}"; do
  full="$(git_repo rev-parse --verify --quiet "$c^{commit}")" || fail "$c is not a commit in $REPO; fetch it first" 2
  [[ "$(git_repo rev-list --parents -n 1 "$full" | wc -w | tr -d ' ')" -le 2 ]] || fail "$c is a merge commit; name the fix's own commits" 2
  if git_repo merge-base --is-ancestor "$full" "$LIVE_COMMIT" 2>/dev/null; then
    fail "$c is already in the running bundle's history; there is nothing to build" 1
  fi
  FULL+=("$full")
done

# --- the next unused version -------------------------------------------------

next_version() {
  [[ -z "$VERSION" ]] || { echo "$VERSION"; return; }
  [[ "$LIVE_VERSION" =~ ^(.*)-fork\.([0-9]+)$ ]] || fail "the running version '$LIVE_VERSION' is not X.Y.Z-fork.N; pass --version" 1
  local prefix="${BASH_REMATCH[1]}" max="${BASH_REMATCH[2]}" b v n
  for b in "$APP_DIR"/*.app* "$SIDE_DIR"/*.app*; do
    [[ -d "$b" ]] || continue
    v="$(map_get "$b" version)"
    if [[ "$v" =~ ^${prefix//./\\.}-fork\.([0-9]+)$ ]]; then n="${BASH_REMATCH[1]}"; (( n > max )) && max="$n"; fi
    v="$(basename "$b")"
    if [[ "$v" =~ ${prefix//./\\.}-fork\.([0-9]+) ]]; then n="${BASH_REMATCH[1]}"; (( n > max )) && max="$n"; fi
  done
  echo "$prefix-fork.$((max + 1))"
}
NEW_VERSION="$(next_version)"
CORE="${NEW_VERSION%%-*}"
say "the build will be $NEW_VERSION"

# --- the temporary worktree -------------------------------------------------

mkdir -p "$WORK_DIR"
WT="$(cd "$WORK_DIR" && pwd -P)/$(date +%Y%m%d-%H%M%S)-$$"
cleanup() {
  [[ -z "${STAND:-}" ]] || rm -rf "$STAND"
  [[ "$KEEP_WORKTREE" -eq 0 ]] || { echo "app-hotfix: worktree kept at $WT" >&2; return 0; }
  git_repo worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"
  git_repo worktree prune >/dev/null 2>&1 || true
}
# macOS bash 3.2 lets the last command of an EXIT trap replace the exit status.
trap 'rc=$?; cleanup; exit $rc' EXIT
git_repo worktree add --detach "$WT" "$LIVE_COMMIT" >/dev/null 2>&1 || fail "could not make a worktree at $LIVE_COMMIT in $WT" 1

IDENT=()
if [[ -z "${GIT_COMMITTER_NAME:-}" && -z "$(git -C "$WT" config user.name || true)" ]]; then
  IDENT=(-c user.name="Infinitary hotfix" -c user.email="hotfix@localhost")
fi
for full in "${FULL[@]}"; do
  if ! git -C "$WT" ${IDENT[@]+"${IDENT[@]}"} cherry-pick -x "$full" >/dev/null 2>&1; then
    files="$(git -C "$WT" diff --name-only --diff-filter=U | tr '\n' ' ')"
    git -C "$WT" cherry-pick --abort >/dev/null 2>&1 || true
    if [[ -z "${files// /}" ]]; then
      fail "$full leaves nothing to apply onto $LIVE_COMMIT: its change is already there" 3
    fi
    fail "$full does not apply cleanly onto the running commit $LIVE_COMMIT; conflicting files: ${files% }. The builder resolves it (git worktree add --detach <dir> $LIVE_COMMIT; git cherry-pick -x ${FULL[*]}) and the reviewer compares the result with the approved fix before anything is built" 3
  fi
done
HOTFIX_COMMIT="$(git -C "$WT" rev-parse HEAD)"
# A ref keeps the hotfix commits known to this checkout, which app-switch.sh reads to tell whether a bundle carries the fix.
git_repo update-ref "refs/hotfix/$NAME-$NEW_VERSION" "$HOTFIX_COMMIT"
say "applied ${#FULL[@]} commit(s); the hotfix tree is $HOTFIX_COMMIT (kept as refs/hotfix/$NAME-$NEW_VERSION)"

# --- the saved-data gate ----------------------------------------------------

# saved-data-facts.mjs reads only Resources/self-map.json of a bundle, so a folder holding that file answers before any build.
STAND="$(mktemp -d "${TMPDIR:-/tmp}/app-hotfix-facts.XXXXXX")"
mkdir -p "$STAND/Contents/Resources"
printf '{"version":"%s","commit":"%s"}\n' "$NEW_VERSION" "$HOTFIX_COMMIT" >"$STAND/Contents/Resources/self-map.json"
facts_run() { # facts_run <bundle>
  if [[ -n "$FACTS" ]]; then
    # shellcheck disable=SC2086
    $FACTS --bundle "$1" --live "$LIVE" --data-dir "$DATA_DIR" --repo "$REPO" 2>&1 || true
  else
    node "$SCRIPT_DIR/saved-data-facts.mjs" --bundle "$1" --live "$LIVE" --data-dir "$DATA_DIR" --repo "$REPO" 2>&1 || true
  fi
}
gate_saved_data() { # gate_saved_data <bundle> <what>
  local out verdict sentence
  out="$(facts_run "$1")"
  verdict="$(printf '%s' "$out" | sed -n 's/.*"verdict":"\([a-z]*\)".*/\1/p' | head -1)"
  sentence="$(printf '%s' "$out" | sed -n 's/.*"sentence":"\(.*\)","target".*/\1/p' | head -1 | sed 's/\\"/"/g')"
  if [[ "$verdict" != "same" ]]; then
    fail "stopped: the captain must be asked. The saved-data check of $2 says ${verdict:-unreadable}: ${sentence:-the facts could not be read at all}. A fix that changes saved data is not built by this lane." 4
  fi
  say "saved data: $sentence"
}
gate_saved_data "$STAND" "the hotfix tree"
rm -rf "$STAND"

# --- build, verify, install -------------------------------------------------

APP_OUT="$WT/dist/mac-universal/Infinitary.app"
export INFINITARY_RELEASE_VERSION="$NEW_VERSION" HOTFIX_WORKTREE="$WT" HOTFIX_VERSION="$NEW_VERSION" HOTFIX_COMMIT
if [[ -n "$BUILD" ]]; then
  say "building with the stand-in: $BUILD"
  (cd "$WT" && bash -c "$BUILD") || fail "the build failed" 1
else
  # The header of electron-builder.fork.yml holds the steps; stop if the tree's header no longer names the packaging step used below.
  grep -q -- "electron-builder --mac dir --universal --config electron-builder.fork.yml" "$WT/electron-builder.fork.yml" \
    || fail "the header of electron-builder.fork.yml at $LIVE_COMMIT no longer names the build steps this script runs; follow that header by hand" 1
  say "building $NEW_VERSION (signed through the fork's sign hook)"
  (
    cd "$WT"
    pnpm install --frozen-lockfile
    node scripts/generate-messages.ts --compiled
    node scripts/build-tailscale.ts
    pnpm exec electron-vite build
    node scripts/generate-self-source.mjs
    node scripts/release-notes.ts generate --dev --out packaging/generated/release-notes.json
    pnpm exec electron-builder --mac dir --universal --config electron-builder.fork.yml \
      -c.extraMetadata.version="$NEW_VERSION" -c.mac.bundleShortVersion="$CORE" -c.mac.bundleVersion="$CORE"
    node scripts/verify-local-codesign.mjs --packaged "$APP_OUT"
  ) || fail "the build failed" 1
fi
[[ -d "$APP_OUT" ]] || fail "the build left no $APP_OUT" 1

if [[ -n "$VERIFY_RELEASE" ]]; then
  bash -c "$VERIFY_RELEASE" || fail "the release check refused the build" 1
else
  node "$SCRIPT_DIR/verify-fork-release.mjs" artifact "$APP_OUT" --version "$NEW_VERSION" --source "$HOTFIX_COMMIT" \
    || fail "verify-fork-release.mjs refused the build" 1
fi
gate_saved_data "$APP_OUT" "the built bundle"

SWITCH_OPTS=(--app-dir "$APP_DIR" --side-dir "$SIDE_DIR" --data-dir "$DATA_DIR" --repo "$REPO")
install_out="$("$APP_SWITCH" install "$APP_OUT" "${SWITCH_OPTS[@]}")" || { echo "$install_out" >&2; fail "app-switch.sh install refused the bundle" 1; }
echo "$install_out"
DEST="$(printf '%s\n' "$install_out" | sed -n 's/^app-switch: installed \(.*\.app\); nothing in .*/\1/p' | head -1)"
[[ -d "$DEST" ]] || fail "could not tell where app-switch.sh installed the bundle" 1

"$APP_SWITCH" fix add "$NAME" "$HOTFIX_COMMIT" "${SWITCH_OPTS[@]}" || fail "the bundle is installed at $DEST but the fix was not added to the kept list; run: $APP_SWITCH fix add $NAME $HOTFIX_COMMIT" 1

cat <<EOF
app-hotfix: built and installed $NEW_VERSION at $DEST; nothing was switched.
app-hotfix: after the live proof is accepted, switch with:
  $APP_SWITCH switch '$DEST' --detach --wait-idle $WAIT_IDLE --wait-hold --force${OVERRIDDEN:+ --app-dir '$APP_DIR' --side-dir '$SIDE_DIR' --data-dir '$DATA_DIR' --repo '$REPO'}
app-hotfix: once the fix merges, add its commit on main: $APP_SWITCH fix add $NAME <merge commit>
EOF
