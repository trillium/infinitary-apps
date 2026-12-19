#!/bin/bash
# app-hotfix.sh - build the running app's own commit plus a reviewed fix, install it beside
# the running bundle and keep the fix, so a fix for a live outage reaches the Mac without
# waiting for fork main (docs/rebuild.md, "The hotfix lane"). It never switches by itself.
#
# usage: scripts/app-hotfix.sh --name <fix> <commit>... [--wait-idle <seconds>]
#
# options: [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>] [--repo <checkout>]
#   [--version <X.Y.Z+YYYYMMDD.HHMM>]
#   rehearsal: [--app-switch <script>] [--build <cmd>] [--verify-release <cmd>]
#
# In order it:
#   1. reads the running bundle's commit and version from Contents/Resources/self-map.json;
#   2. makes a temporary worktree at that commit and cherry-picks each named commit onto it;
#      one that does not apply cleanly stops it (exit 3) naming the commit and its files,
#      for the builder to resolve and the reviewer to compare;
#   3. asks app-switch.sh facts (scripts/saved-data-facts.mjs) about the result, before and after the
#      build, and goes on only when the verdict is "same"; any other verdict stops it (exit 4): the captain must be asked;
#   4. names the build after the running one's upstream version and this computer's date and
#      24-hour time (0.8.19+20261218.1430), builds with the steps in the header of
#      electron-builder.fork.yml (signed by the fork's sign hook) and runs verify-fork-release.mjs;
#   5. installs the bundle beside the running one with scripts/app-switch.sh install;
#   6. adds the fix to the Mac's kept list (app-switch.sh fix add) under --name, with the
#      hotfix tree's last commit, which is what a bundle must descend from;
#   7. prints the switch command, with --detach, --wait-idle, --wait-hold and --force, and the step
#      for a rejected live proof (fix remove) so the kept list never names a build that was not used.
# The build is heavy: run the whole script under infinitary-load-axi run.
# Exit status: 0 built and installed, 1 failed, 2 bad usage, 3 a commit did not apply,
# 4 the saved data would change.
set -euo pipefail

HOME_DIR="${HOME:?}"
DATA_DIR="$HOME_DIR/Library/Application Support/infinitary"
APP_DIR="" SIDE_DIR="" VERSION="" NAME="" BUILD="" VERIFY_RELEASE=""
REPO="$(cd "$(dirname "$0")/.." && pwd -P)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
APP_SWITCH="$SCRIPT_DIR/app-switch.sh"
WAIT_IDLE=900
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
    --version) VERSION="${2:-}"; shift 2 ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --app-switch) APP_SWITCH="${2:-}"; shift 2 ;;
    --build) BUILD="${2:-}"; shift 2 ;;
    --verify-release) VERIFY_RELEASE="${2:-}"; shift 2 ;;
    -*) fail "unknown option $1" 2 ;;
    *) COMMITS+=("$1"); shift ;;
  esac
done

[[ "$NAME" =~ ^[A-Za-z0-9_-]+$ ]] || fail "--name needs a fix name of letters, digits, dashes and underscores, not '$NAME'" 2
[[ ${#COMMITS[@]} -gt 0 ]] || fail "name at least one fix commit" 2
[[ "$WAIT_IDLE" =~ ^[0-9]+$ ]] || fail "--wait-idle needs a number of seconds" 2
[[ -z "$APP_DIR" ]] && APP_DIR="$DATA_DIR/work/app"
[[ -z "$SIDE_DIR" ]] && SIDE_DIR="$DATA_DIR/work/app-side"
[[ -z "$VERSION" ]] || [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+\+[0-9]{8}\.[0-9]{4}$ ]] || fail "--version needs X.Y.Z+YYYYMMDD.HHMM, such as 0.8.19+20261218.1430, not '$VERSION'" 2
LIVE="$APP_DIR/Infinitary.app"
[[ -d "$LIVE" ]] || fail "no running bundle at $LIVE" 1
REPO="$(cd "$REPO" && pwd -P)"
WORK_DIR="$DATA_DIR/work/hotfix"
SWITCH_OPTS=(--app-dir "$APP_DIR" --side-dir "$SIDE_DIR" --data-dir "$DATA_DIR" --repo "$REPO")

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

# --- the build's name --------------------------------------------------------

# The running build's upstream version and now, in this computer's own time. A live -fork.N build
# is from before names carried a time, and only its upstream version is read.
new_version() {
  [[ -z "$VERSION" ]] || { echo "$VERSION"; return; }
  [[ "$LIVE_VERSION" =~ ^([0-9]+\.[0-9]+\.[0-9]+)(-fork\.[0-9]+|\+[0-9]{8}\.[0-9]{4})$ ]] || fail "the running version '$LIVE_VERSION' is not a fork build's (X.Y.Z+YYYYMMDD.HHMM or the older X.Y.Z-fork.N); pass --version" 1
  local core="${BASH_REMATCH[1]}" stamp b v
  stamp="$(date +%Y%m%d.%H%M)"
  # Names order by their time, so one no later than a build already here would read as older than
  # it: the clock was set back, or that build was made this same minute.
  for b in "$APP_DIR"/*.app* "$SIDE_DIR"/*.app*; do
    [[ -d "$b" ]] || continue
    v="$(map_get "$b" version)"
    if [[ "$v" == "$core+"* && ! "$stamp" > "${v#"$core+"}" ]]; then
      fail "$core+$stamp would not be newer than $v, which is already in $(dirname "$b"); run this again after that time, or pass --version" 1
    fi
  done
  echo "$core+$stamp"
}
NEW_VERSION="$(new_version)"
CORE="${NEW_VERSION%%+*}"
say "the build will be $NEW_VERSION"

# --- the temporary worktree -------------------------------------------------

mkdir -p "$WORK_DIR"
WT="$(cd "$WORK_DIR" && pwd -P)/$(date +%Y%m%d-%H%M%S)-$$"
cleanup() {
  [[ -z "${STAND:-}" ]] || rm -rf "$STAND"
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
  if ! pick_out="$(git -C "$WT" ${IDENT[@]+"${IDENT[@]}"} cherry-pick -x "$full" 2>&1)"; then
    files="$(git -C "$WT" diff --name-only --diff-filter=U | tr '\n' ' ')"
    git -C "$WT" cherry-pick --abort >/dev/null 2>&1 || true
    if [[ -n "${files// /}" ]]; then
      fail "$full does not apply cleanly onto the running commit $LIVE_COMMIT; conflicting files: ${files% }. The builder resolves it (git worktree add --detach <dir> $LIVE_COMMIT; git cherry-pick -x ${FULL[*]}), the reviewer compares the result with the approved fix, and the resolved commits go back in by running this script again with them named" 3
    fi
    if [[ "$pick_out" == *"now empty"* || "$pick_out" == *"nothing to commit"* ]]; then
      fail "$full leaves nothing to apply onto $LIVE_COMMIT: its change is already there" 3
    fi
    fail "git could not apply $full onto $LIVE_COMMIT, and not by a conflict: $pick_out" 1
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
gate_saved_data() { # gate_saved_data <bundle> <what>
  local out verdict sentence
  out="$("$APP_SWITCH" facts "$1" "${SWITCH_OPTS[@]}" 2>&1 || true)"
  verdict="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data (\([a-z]*\)): .*/\1/p' | head -1)"
  sentence="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data ([a-z]*): //p' | head -1)"
  if [[ "$verdict" != "same" ]]; then
    fail "stopped: the captain must be asked. The saved-data check of $2 says ${verdict:-unreadable}: ${sentence:-$out}. A fix that changes saved data is not built by this lane." 4
  fi
  say "saved data: $sentence"
}
gate_saved_data "$STAND" "the hotfix tree"
rm -rf "$STAND"

# --- build, verify, install -------------------------------------------------

APP_OUT="$WT/dist/mac-universal/Infinitary.app"
export INFINITARY_RELEASE_VERSION="$NEW_VERSION" HOTFIX_VERSION="$NEW_VERSION" HOTFIX_COMMIT
if [[ -n "$BUILD" ]]; then
  say "building with the stand-in: $BUILD"
  (cd "$WT" && bash -c "$BUILD") || fail "the build failed" 1
else
  # The header of electron-builder.fork.yml holds the steps; stop if the tree's header no longer names the packaging step used below.
  grep -q -- "electron-builder --mac dir --universal --config electron-builder.fork.yml" "$WT/electron-builder.fork.yml" \
    || fail "the header of electron-builder.fork.yml at $LIVE_COMMIT no longer names the build steps this script runs; follow that header by hand" 1
  say "building $NEW_VERSION (signed through the fork's sign hook)"
  # Chained with &&: set -e does not reach a subshell that `|| fail` follows, so a failed step would be skipped over.
  (
    cd "$WT" \
      && pnpm install --frozen-lockfile \
      && node scripts/generate-messages.ts --compiled \
      && node scripts/build-tailscale.ts \
      && pnpm exec electron-vite build \
      && node scripts/generate-self-source.mjs \
      && node scripts/release-notes.ts generate --dev --out packaging/generated/release-notes.json \
      && pnpm exec electron-builder --mac dir --universal --config electron-builder.fork.yml \
        -c.extraMetadata.version="$NEW_VERSION" -c.mac.bundleShortVersion="$CORE" -c.mac.bundleVersion="$CORE" \
      && node scripts/verify-local-codesign.mjs --packaged "$APP_OUT"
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

install_out="$("$APP_SWITCH" install "$APP_OUT" "${SWITCH_OPTS[@]}")" || { echo "$install_out" >&2; fail "app-switch.sh install refused the bundle" 1; }
echo "$install_out"
DEST="$(printf '%s\n' "$install_out" | sed -n 's/^app-switch: installed \(.*\.app\); nothing in .*/\1/p' | head -1)"
[[ -d "$DEST" ]] || fail "could not tell where app-switch.sh installed the bundle" 1

"$APP_SWITCH" fix add "$NAME" "$HOTFIX_COMMIT" "${SWITCH_OPTS[@]}" || fail "the bundle is installed at $DEST but the fix was not added to the kept list; run fix add $NAME $HOTFIX_COMMIT with app-switch.sh" 1

q() { printf '%q' "$1"; }
FOLDERS="--app-dir $(q "$APP_DIR") --side-dir $(q "$SIDE_DIR") --data-dir $(q "$DATA_DIR") --repo $(q "$REPO")"
cat <<EOF
app-hotfix: built and installed $NEW_VERSION at $DEST; nothing was switched.
app-hotfix: after the live proof is accepted, switch with:
  $(q "$APP_SWITCH") switch $(q "$DEST") --detach --wait-idle $WAIT_IDLE --wait-hold --force $FOLDERS
app-hotfix: if the live proof rejects this build, take its fix off the kept list before building again under the same name:
  $(q "$APP_SWITCH") fix remove $(q "$NAME") $FOLDERS
app-hotfix: once the fix merges, add its commit on main: $(q "$APP_SWITCH") fix add $(q "$NAME") <merge commit> $FOLDERS
EOF
