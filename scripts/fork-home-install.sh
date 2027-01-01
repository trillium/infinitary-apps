#!/bin/bash
# fork-home-install.sh - bring the home's running build to fork main's newest commit, the
# job the first mate runs each night (docs/rebuild.md, "The nightly home install"). It is the
# fork's own tool, not the app's, and runs under the captain's standing direction
# d:fork-always-sign-and-install: signing with the local code-signing keychain through the
# fork's sign hook and the install by app-switch.sh need no consent card.
#
# usage: scripts/fork-home-install.sh [--check] [--accept-data-change]
#
# options: [--remote <name>] [--branch <name>] [--core <X.Y.Z>] [--version <X.Y.Z+YYYYMMDD.HHMM>]
#   [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>] [--repo <checkout>]
#   rehearsal: [--app-switch <script>] [--build <cmd>] [--verify-release <cmd>]
#
# In order it:
#   0. prints how the last switch ended when it was not "switched" (the switch outlives this script); after one that
#      answered, deletes the side-folder builds older than the one it replaced, keeping that backup, anything
#      newer, any bundle a kept fix names, the running build and any build a process still runs from (the one
#      place in the scripts that deletes a bundle);
#   1. reads the running bundle's source commit and version from Contents/Resources/self-map.json, in the folder
#      app-switch.sh live names;
#   2. fetches the branch (default origin main) and compares: when the running commit already
#      holds fork main, it prints one line saying so and exits 0, building and touching nothing;
#   3. with --check it stops there, having deleted nothing, printing the commits, and exits 10 when main is newer;
#   4. otherwise asks app-switch.sh facts about main's saved data and goes on only for "same";
#      any other verdict stops it (exit 4): "changes" leaves the running build unable to open the
#      data, so the captain is told and --accept-data-change is the yes for a later run (app-switch.sh
#      then copies the data first and says where); "refuses" and "unknown" are not helped by it;
#   5. builds main in a temporary worktree with the steps in the header of electron-builder.fork.yml
#      (signed by the fork's sign hook), runs verify-fork-release.mjs artifact and asks
#      app-switch.sh install, which verifies the signature (codesign --verify --deep --strict)
#      and copies the bundle complete beside the running one; a bundle of main's commit already
#      installed there is used without building again;
#   6. starts app-switch.sh switch with --detach --wait-hold and prints where its
#      result goes. The switch leaves the old bundle in its folder, writes only the program into the run
#      agent's plist (so its environment keys stay), restarts the agents on the new build, and points
#      them back at the old one when the new one does not answer (its --answer-timeout, 120 seconds).
# --wait-idle <seconds> is still accepted from an older job line and waits for nothing: a load run goes on
# running from its own build's folder through the switch.
# --branch may name a tag instead (a pinned release such as pre-merge-2026-12-27). The script switches to
# a pinned tag only when it descends from the running commit; an older tag, or one on another line of
# history such as a hotfix's, is built and installed beside the running bundle like any other but never
# switched to, since that would move the home back. The saved-data check is skipped then too, as nothing
# opens the data, and the build is named by the upstream version the tag's own
# ios/Infinitary/UpstreamRelease.xcconfig names. A tag equal to the running commit exits as current. The
# script prints the switch line and the fork-publish-release.mjs line for the bundle it installed.
# The build is named by the newest upstream version main stands on (the larger of the running
# version's and main's newest v tag's) and this computer's date and 24-hour time.
# Build and install are heavy: run the whole script under infinitary-load-axi run.
# Exit status: 0 current or switch started, 1 failed, 2 bad usage, 4 the saved data would change,
# main cannot open it or a fact could not be read, 10 (--check) main is newer. A pinned tag that is not newer
# than the running build exits 0 once its bundle is installed beside (with --check, before building).
set -euo pipefail

HOME_DIR="${HOME:?}"
DATA_DIR="$HOME_DIR/Library/Application Support/infinitary"
APP_DIR="" SIDE_DIR="" VERSION="" CORE="" BUILD="" VERIFY_RELEASE=""
REMOTE="origin" BRANCH="main" CHECK=0 ACCEPT_DATA=0 WAIT_IDLE=900
REPO="$(cd "$(dirname "$0")/.." && pwd -P)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
APP_SWITCH="$SCRIPT_DIR/app-switch.sh"

fail() { echo "fork-home-install: $1" >&2; exit "${2:-1}"; }
say() { echo "fork-home-install: $1"; }
usage() { awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h | --help) usage; exit 0 ;;
    --check) CHECK=1; shift ;;
    --accept-data-change) ACCEPT_DATA=1; shift ;;
    --remote) REMOTE="${2:-}"; shift 2 ;;
    --branch) BRANCH="${2:-}"; shift 2 ;;
    --core) CORE="${2:-}"; shift 2 ;;
    --version) VERSION="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --side-dir) SIDE_DIR="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --app-switch) APP_SWITCH="${2:-}"; shift 2 ;;
    --build) BUILD="${2:-}"; shift 2 ;;
    --verify-release) VERIFY_RELEASE="${2:-}"; shift 2 ;;
    *) usage >&2; fail "unknown argument $1" 2 ;;
  esac
done

[[ "$WAIT_IDLE" =~ ^[0-9]+$ ]] || fail "--wait-idle needs a number of seconds" 2
[[ -z "$CORE" || "$CORE" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "--core needs X.Y.Z, not '$CORE'" 2
[[ -z "$VERSION" || "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+\+[0-9]{8}\.[0-9]{4}$ ]] || fail "--version needs X.Y.Z+YYYYMMDD.HHMM, not '$VERSION'" 2
[[ -n "$APP_DIR" ]] || APP_DIR="$DATA_DIR/work/app"
[[ -n "$SIDE_DIR" ]] || SIDE_DIR="$DATA_DIR/work/app-side"
REPO="$(cd "$REPO" && pwd -P)"
SWITCH_OPTS=(--app-dir "$APP_DIR" --side-dir "$SIDE_DIR" --data-dir "$DATA_DIR" --repo "$REPO")
# Each build runs from a folder of its own, so the switch says which one the jobs start from.
LIVE="$("$APP_SWITCH" live "${SWITCH_OPTS[@]}")" || fail "app-switch.sh could not say which build is running" 1
[[ -d "$LIVE" ]] || fail "no running bundle at $LIVE" 1
git_repo() { git -C "$REPO" "$@"; }
source "$SCRIPT_DIR/fork-build-chain.sh"

LIVE_COMMIT="$(map_get "$LIVE" commit)"
LIVE_VERSION="$(map_get "$LIVE" version)"
[[ "$LIVE_COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "$LIVE names no source commit in Resources/self-map.json, so it cannot be compared with $REMOTE/$BRANCH" 1

# An orderable key for a build name: X.Y.Z+YYYYMMDD.HHMM, with the older X.Y.Z-fork.N names before every stamped build.
version_key() {
  local v="$1" core stamp
  [[ "$v" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(\+([0-9]{8})\.([0-9]{4}))? ]] || { echo "unknown"; return; }
  stamp="${BASH_REMATCH[5]:-00000000}${BASH_REMATCH[6]:-0000}"
  printf '%05d%05d%05d%s' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "$stamp"
}

# A process runs from a folder when its command line names a path inside it: a program whose own path begins
# there, or a script started with a shell, as a load run and a connected program's bridge are.
# The list is read before it is searched, and searched in this shell: a search program given the folder
# would be in the list itself, and every folder would read as run from.
runs_from() { # runs_from <folder>...: true when a process runs from any of them
  local list folder
  list="$(ps -axo command=)" || return 1
  for folder in "$@"; do [[ "$list" != *"$folder/"* ]] || return 0; done
  return 1
}

# After a switch that answered, the side folder keeps the build it replaced (the backup) and anything newer; every
# older nightly build goes, since each is about 1.2 GB and one more arrives each night main moves. A bundle a kept
# fix names (its commit is one the fix list holds) stays, so does anything whose version cannot be read. The
# running build stays whatever its age, since a rollback leaves an older build running from the side folder, and
# so does a build a process still runs from, such as a load run started before the switch: it goes on a later night.
prune_side_folder() { # prune_side_folder <replaced bundle>
  local backup="$1" b given key limit commit fixes="$APP_DIR/.switch/fixes"
  [[ -d "$backup" ]] || return 0
  backup="$(cd "$backup" && pwd -P)"
  limit="$(version_key "$(map_get "$backup" version)")"
  [[ "$limit" != unknown ]] || return 0
  for b in "$SIDE_DIR"/Infinitary-*.app; do
    [[ -d "$b" ]] || continue
    given="$b"
    b="$(cd "$b" && pwd -P)"
    [[ "$b" != "$backup" && "$b" != "$LIVE" ]] || continue
    key="$(version_key "$(map_get "$b" version)")"
    [[ "$key" != unknown && "$key" < "$limit" ]] || continue
    commit="$(map_get "$b" commit)"
    if [[ -n "$commit" && -f "$fixes" ]] && grep -q -- "$commit" "$fixes"; then continue; fi
    # A process names the folder as it was started: through a link in the path, or by the real path.
    if runs_from "$given" "$b"; then say "keeping $b for now: a process still runs from it"; continue; fi
    say "removing $b, older than the backup $(basename "$backup")"
    rm -rf -- "$b"
  done
}

# The switch runs detached and this script is gone before it ends, so the next run reports how it ended:
# without this a rolled-back or failed switch would go unseen and main's bundle would be tried again each night.
last_out="$("$APP_SWITCH" status "${SWITCH_OPTS[@]}" 2>/dev/null || true)"
last_state="$(printf '%s\n' "$last_out" | sed -n 's/.*"state": *"\([a-z-]*\)".*/\1/p' | head -1)"
if [[ -n "$last_state" && "$last_state" != "switched" ]]; then
  say "the last switch ended $last_state:"
  printf '%s\n' "$last_out"
fi
if [[ "$last_state" == "switched" && "$CHECK" == 0 ]]; then
  replaced="$(printf '%s\n' "$last_out" | sed -n 's/.*"replacedBundle": *"\(.*\)".*/\1/p' | head -1)"
  [[ -z "$replaced" ]] || prune_side_folder "$replaced"
fi

# A failed fetch must never read as "current": a home that cannot see main would then never update.
# A name that is a tag on the remote and no branch there is a pinned release.
PINNED=0 SWITCH=1 FETCH_REF="$BRANCH"
# ls-remote answers 2 for "no such ref"; any other failure must not read as "no such tag".
ls_remote_has() { # ls_remote_has <--tags|--heads> <ref>; 0 present, 1 absent
  local rc=0
  git_repo ls-remote --exit-code "$1" "$REMOTE" "$2" >/dev/null 2>&1 || rc=$?
  case "$rc" in 0) return 0 ;; 2) return 1 ;; *) fail "could not list $2 on $REMOTE in $REPO (git exit $rc)" 1 ;; esac
}
HAS_TAG=0 HAS_HEAD=0
ls_remote_has --tags "refs/tags/$BRANCH" && HAS_TAG=1
ls_remote_has --heads "refs/heads/$BRANCH" && HAS_HEAD=1
if [[ "$HAS_TAG" == 1 && "$HAS_HEAD" == 0 ]]; then
  PINNED=1 FETCH_REF="refs/tags/$BRANCH"
fi
git_repo fetch --quiet "$REMOTE" "$FETCH_REF" || fail "could not fetch $BRANCH from $REMOTE in $REPO" 1
TARGET="$(git_repo rev-parse --verify --quiet 'FETCH_HEAD^{commit}')" || fail "fetching $BRANCH from $REMOTE gave no commit" 1
if ! git_repo cat-file -e "$LIVE_COMMIT^{commit}" 2>/dev/null; then
  fail "the checkout $REPO does not know the running commit $LIVE_COMMIT, so it cannot say whether $BRANCH is newer; fetch it there first" 1
fi
# The branch's commit sits in the running build's history: the home already runs fork main, or a build
# made from a commit past it.
if [[ "$PINNED" == 1 && "$TARGET" != "$LIVE_COMMIT" ]] && ! git_repo merge-base --is-ancestor "$LIVE_COMMIT" "$TARGET"; then
  SWITCH=0
  say "the tag $BRANCH ($TARGET) is older than the running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT, or not built on it: it is built and installed beside it, and the home is not switched back to it"
elif git_repo merge-base --is-ancestor "$TARGET" "$LIVE_COMMIT"; then
  say "the home runs fork $BRANCH (running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT; $REMOTE/$BRANCH is $TARGET)"
  exit 0
fi
if [[ "$CHECK" == 1 && "$SWITCH" == 0 ]]; then
  say "$REMOTE/$BRANCH at $TARGET is older than the running build, or not built on it; a run without --check builds and installs it beside, never switching"
  exit 0
fi
if [[ "$CHECK" == 1 ]]; then
  say "$REMOTE/$BRANCH at $TARGET is newer than the running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT"
  exit 10
fi
[[ "$SWITCH" == 0 ]] || say "running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT; $REMOTE/$BRANCH is newer at $TARGET"

# --- the run agent's plist ---------------------------------------------------

# Names only: its values can hold keys. The switch writes the new build's program into this file and
# restarts the agent from it.
RUN_PLIST="$HOME_DIR/Library/LaunchAgents/com.getinfinitary.infinitary.run.plist"
if [[ -f "$RUN_PLIST" ]]; then
  keys="$(plutil -extract EnvironmentVariables json -o - "$RUN_PLIST" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(Object.keys(JSON.parse(s)).sort().join(" "))}catch{}})' || true)"
  say "the switch writes only the program into the run agent's plist; its environment keys: ${keys:-none}"
fi

# --- the build's name --------------------------------------------------------

new_version() {
  [[ -z "$VERSION" ]] || { echo "$VERSION"; return; }
  local core="$CORE" live_core="" tag_core="" tag stamp b v
  if [[ -z "$core" && "$SWITCH" == 0 ]]; then
    # An older tag is named by the upstream version it stands on, never the running build's.
    core="$(git_repo show "$TARGET:ios/Infinitary/UpstreamRelease.xcconfig" 2>/dev/null | sed -n 's/^INF_UPSTREAM_RELEASE *= *\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p' | head -1)"
    if [[ -z "$core" ]]; then
      tag="$(git_repo describe --tags --match 'v[0-9]*' --abbrev=0 "$TARGET" 2>/dev/null || true)"
      [[ "$tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+) ]] && core="${BASH_REMATCH[1]}"
    fi
    [[ -n "$core" ]] || fail "no upstream version found in $BRANCH's UpstreamRelease.xcconfig or a v tag below it; pass --core" 1
  fi
  if [[ -z "$core" ]]; then
    [[ "$LIVE_VERSION" =~ ^([0-9]+\.[0-9]+\.[0-9]+) ]] && live_core="${BASH_REMATCH[1]}"
    tag="$(git_repo describe --tags --match 'v[0-9]*' --abbrev=0 "$TARGET" 2>/dev/null || true)"
    [[ "$tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+) ]] && tag_core="${BASH_REMATCH[1]}"
    core="$(printf '%s\n%s\n' "$live_core" "$tag_core" | grep . | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)"
    [[ -n "$core" ]] || fail "no upstream version found in the running build or in a v tag of $BRANCH; pass --core" 1
  fi
  stamp="$(date +%Y%m%d.%H%M)"
  # Names order by their time, so one no later than a build already here would read as older than it.
  for b in "$APP_DIR"/*.app* "$SIDE_DIR"/*.app*; do
    [[ -d "$b" ]] || continue
    v="$(map_get "$b" version)"
    if [[ "$v" == "$core+"* && ! "$stamp" > "${v#"$core+"}" ]]; then
      fail "$core+$stamp would not be newer than $v, which is already in $(dirname "$b"); run this again after that time, or pass --version" 1
    fi
  done
  echo "$core+$stamp"
}

gate_saved_data() { # gate_saved_data <bundle> <what>
  local out verdict sentence
  [[ "$SWITCH" == 1 ]] || return 0
  out="$("$APP_SWITCH" facts "$1" "${SWITCH_OPTS[@]}" 2>&1 || true)"
  verdict="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data (\([a-z]*\)): .*/\1/p' | head -1)"
  sentence="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data ([a-z]*): //p' | head -1)"
  if [[ "$verdict" != "same" ]]; then
    if [[ "$verdict" == "changes" ]]; then
      if [[ "$ACCEPT_DATA" == 1 ]]; then
        say "saved data changes, accepted: $sentence The running build cannot open the data after the new one has run; the switch copies it first and says where."
        return
      fi
      fail "stopped: $2 changes the saved data: $sentence The running build cannot open the data after the new one has run. The captain must be told; run again with --accept-data-change once they agree." 4
    fi
    if [[ "$verdict" == "refuses" ]]; then
      fail "stopped: $2 cannot open the home's saved data, which is newer than it reads: $sentence It runs once main catches up; --accept-data-change does not help." 4
    fi
    fail "stopped: the saved-data check of $2 could not read a fact (${verdict:-unreadable}): ${sentence:-$out}. Fix that first; --accept-data-change does not help." 4
  fi
  say "saved data: $sentence"
}

# --- an already-installed copy of main's commit ------------------------------

DEST=""
for b in "$SIDE_DIR"/*.app; do
  [[ -d "$b" ]] || continue
  if [[ "$(map_get "$b" commit)" == "$TARGET" ]]; then DEST="$b"; fi
done

if [[ -z "$DEST" ]]; then
  NEW_VERSION="$(new_version)"
  BUILD_CORE="${NEW_VERSION%%+*}"
  say "the build will be $NEW_VERSION"
  WORK_DIR="$DATA_DIR/work/fork-home-install"
  mkdir -p "$WORK_DIR"
  WORK_DIR="$(cd "$WORK_DIR" && pwd -P)"
  # A run killed outright (SIGKILL) skips its EXIT trap and leaves its whole build behind, so a folder here named
  # for a process id that is gone is a dead run's leftover.
  for old in "$WORK_DIR"/*-[0-9]*; do
    [[ -d "$old" ]] || continue
    pid="${old##*-}"
    [[ "$pid" =~ ^[0-9]+$ ]] && ! kill -0 "$pid" 2>/dev/null || continue
    say "removing $old, left by a run that ended without cleaning up"
    git_repo worktree remove --force "$old" >/dev/null 2>&1 || rm -rf "$old"
  done
  git_repo worktree prune >/dev/null 2>&1 || true
  WT="$WORK_DIR/$(date +%Y%m%d-%H%M%S)-$$"
  STAND=""
  cleanup() {
    [[ -z "$STAND" ]] || rm -rf "$STAND"
    git_repo worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"
    git_repo worktree prune >/dev/null 2>&1 || true
  }
  # macOS bash 3.2 lets the last command of an EXIT trap replace the exit status.
  trap 'rc=$?; cleanup; exit $rc' EXIT
  git_repo worktree add --detach "$WT" "$TARGET" >/dev/null 2>&1 || fail "could not make a worktree at $TARGET in $WT" 1

  # saved-data-facts.mjs reads only Resources/self-map.json of a bundle, so a folder holding that file answers before any build.
  STAND="$WORK_DIR/facts-$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -p "$STAND/Contents/Resources"
  printf '{"version":"%s","commit":"%s"}\n' "$NEW_VERSION" "$TARGET" >"$STAND/Contents/Resources/self-map.json"
  gate_saved_data "$STAND" "$BRANCH"

  APP_OUT="$WT/dist/mac-universal/Infinitary.app"
  export INFINITARY_RELEASE_VERSION="$NEW_VERSION" HOTFIX_VERSION="$NEW_VERSION" HOTFIX_COMMIT="$TARGET"
  fork_build_chain "$WT" "$NEW_VERSION" "$BUILD_CORE" "$BUILD" || fail "the build failed" 1
  [[ -d "$APP_OUT" ]] || fail "the build left no $APP_OUT" 1

  if [[ -n "$VERIFY_RELEASE" ]]; then
    bash -c "$VERIFY_RELEASE" || fail "the release check refused the build" 1
  else
    node "$SCRIPT_DIR/verify-fork-release.mjs" artifact "$APP_OUT" --version "$NEW_VERSION" --source "$TARGET" \
      || fail "verify-fork-release.mjs refused the build" 1
  fi
  gate_saved_data "$APP_OUT" "the built bundle"

  # app-switch.sh install runs codesign --verify --deep --strict on the bundle and its copy.
  install_out="$("$APP_SWITCH" install "$APP_OUT" "${SWITCH_OPTS[@]}")" || { echo "$install_out" >&2; fail "app-switch.sh install refused the bundle" 1; }
  echo "$install_out"
  DEST="$(printf '%s\n' "$install_out" | sed -n 's/^app-switch: installed \(.*\.app\); nothing in .*/\1/p' | head -1)"
  [[ -d "$DEST" ]] || fail "could not tell where app-switch.sh installed the bundle" 1
else
  say "$DEST already holds $TARGET; not building again"
  gate_saved_data "$DEST" "the installed bundle"
fi

# --- switch -------------------------------------------------------------------

if [[ "$SWITCH" == 0 ]]; then
  q() { printf '%q' "$1"; }
  say "$DEST stays installed beside the running build, not switched to."
  say "publish its release with: node $(q "$SCRIPT_DIR/fork-publish-release.mjs") $(q "$DEST") --repo $(q "$REPO")"
  say "switch to it on purpose with: $(q "$APP_SWITCH") switch $(q "$DEST") --detach --wait-hold --force --app-dir $(q "$APP_DIR") --side-dir $(q "$SIDE_DIR") --data-dir $(q "$DATA_DIR") --repo $(q "$REPO")"
  exit 0
fi
# --detach: this shell may sit inside the app being replaced, which the switch stops.
"$APP_SWITCH" switch "$DEST" --detach --wait-hold "${SWITCH_OPTS[@]}" \
  || fail "app-switch.sh switch refused to start; the new build stays installed at $DEST" 1
say "switch to $DEST started as its own job; read its result with: $APP_SWITCH status ${SWITCH_OPTS[*]}"
