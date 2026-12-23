#!/bin/bash
# fork-home-install.sh - bring the home's running build to fork main's newest commit, the
# job the first mate runs each night (docs/rebuild.md, "The nightly home install"). It is the
# fork's own tool, not the app's, and runs under the captain's standing direction
# d:fork-always-sign-and-install: signing with the local code-signing keychain through the
# fork's sign hook and the install by app-switch.sh need no consent card.
#
# usage: scripts/fork-home-install.sh [--check] [--accept-data-change] [--wait-idle <seconds>]
#
# options: [--remote <name>] [--branch <name>] [--core <X.Y.Z>] [--version <X.Y.Z+YYYYMMDD.HHMM>]
#   [--app-dir <dir>] [--side-dir <dir>] [--data-dir <dir>] [--repo <checkout>]
#   rehearsal: [--app-switch <script>] [--build <cmd>] [--verify-release <cmd>]
#
# In order it:
#   1. reads the running bundle's source commit and version from Contents/Resources/self-map.json;
#   2. fetches the branch (default origin main) and compares: when the running commit already
#      holds fork main, it prints one line saying so and exits 0, building and touching nothing;
#   3. with --check it stops there, printing the commits, and exits 10 when main is newer;
#   4. otherwise asks app-switch.sh facts about main's saved data and goes on only for "same";
#      any other verdict stops it (exit 4), since a build that changes the data format leaves the
#      running build unable to open the data: the captain is told and --accept-data-change is the
#      yes for a later run (app-switch.sh then copies the data first and says where);
#   5. builds main in a temporary worktree with the steps in the header of electron-builder.fork.yml
#      (signed by the fork's sign hook), runs verify-fork-release.mjs artifact and asks
#      app-switch.sh install, which verifies the signature (codesign --verify --deep --strict)
#      and copies the bundle complete beside the running one; a bundle of main's commit already
#      installed there is used without building again;
#   6. starts app-switch.sh switch with --detach --wait-idle --wait-hold and prints where its
#      result goes. The switch keeps the old bundle in the side folder, never touches the run
#      agent's plist (so its environment keys stay), restarts the agents on the new build, and puts
#      the old bundle back when the new one does not answer (its --answer-timeout, 120 seconds).
# The build is named by the newest upstream version main stands on (the larger of the running
# version's and main's newest v tag's) and this computer's date and 24-hour time.
# Build and install are heavy: run the whole script under infinitary-load-run.
# Exit status: 0 current or switch started, 1 failed, 2 bad usage, 4 the saved data would change,
# 10 (--check) main is newer.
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
LIVE="$APP_DIR/Infinitary.app"
[[ -d "$LIVE" ]] || fail "no running bundle at $LIVE" 1
REPO="$(cd "$REPO" && pwd -P)"
SWITCH_OPTS=(--app-dir "$APP_DIR" --side-dir "$SIDE_DIR" --data-dir "$DATA_DIR" --repo "$REPO")
git_repo() { git -C "$REPO" "$@"; }
# plutil prints a value only when the key exists (macOS 15 writes its missing-key error to standard output).
map_get() { local v; if v="$(plutil -extract "$2" raw -o - "$1/Contents/Resources/self-map.json" 2>/dev/null)"; then printf '%s\n' "$v"; fi; }

LIVE_COMMIT="$(map_get "$LIVE" commit)"
LIVE_VERSION="$(map_get "$LIVE" version)"
[[ "$LIVE_COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "$LIVE names no source commit in Resources/self-map.json, so it cannot be compared with $REMOTE/$BRANCH" 1

# A failed fetch must never read as "current": a home that cannot see main would then never update.
git_repo fetch --quiet "$REMOTE" "$BRANCH" || fail "could not fetch $BRANCH from $REMOTE in $REPO" 1
TARGET="$(git_repo rev-parse --verify --quiet 'FETCH_HEAD^{commit}')" || fail "fetching $BRANCH from $REMOTE gave no commit" 1
if ! git_repo cat-file -e "$LIVE_COMMIT^{commit}" 2>/dev/null; then
  fail "the checkout $REPO does not know the running commit $LIVE_COMMIT, so it cannot say whether $BRANCH is newer; fetch it there first" 1
fi
# The branch's commit sits in the running build's history: the home already runs fork main, or a build
# made from a commit past it.
if git_repo merge-base --is-ancestor "$TARGET" "$LIVE_COMMIT"; then
  say "the home runs fork $BRANCH (running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT; $REMOTE/$BRANCH is $TARGET)"
  exit 0
fi
if [[ "$CHECK" == 1 ]]; then
  say "$REMOTE/$BRANCH at $TARGET is newer than the running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT"
  exit 10
fi
say "running ${LIVE_VERSION:-unknown} at $LIVE_COMMIT; $REMOTE/$BRANCH is newer at $TARGET"

# --- the run agent's plist ---------------------------------------------------

# Names only: its values can hold keys. The switch restarts the agent from this same file.
RUN_PLIST="$HOME_DIR/Library/LaunchAgents/com.getinfinitary.infinitary.run.plist"
if [[ -f "$RUN_PLIST" ]]; then
  keys="$(plutil -extract EnvironmentVariables json -o - "$RUN_PLIST" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(Object.keys(JSON.parse(s)).sort().join(" "))}catch{}})' || true)"
  say "the run agent's plist stays as it is; its environment keys: ${keys:-none}"
fi

# --- the build's name --------------------------------------------------------

new_version() {
  [[ -z "$VERSION" ]] || { echo "$VERSION"; return; }
  local core="$CORE" live_core="" tag_core="" tag stamp b v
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
  out="$("$APP_SWITCH" facts "$1" "${SWITCH_OPTS[@]}" 2>&1 || true)"
  verdict="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data (\([a-z]*\)): .*/\1/p' | head -1)"
  sentence="$(printf '%s\n' "$out" | sed -n 's/^app-switch: saved data ([a-z]*): //p' | head -1)"
  if [[ "$verdict" != "same" ]]; then
    if [[ "$ACCEPT_DATA" == 1 && "$verdict" == "changes" ]]; then
      say "saved data changes, accepted: $sentence The running build cannot open the data after the new one has run; the switch copies it first and says where."
      return
    fi
    fail "stopped: the saved-data check of $2 says ${verdict:-unreadable}: ${sentence:-$out}. The captain must be told; run again with --accept-data-change once they agree." 4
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
  WT="$(cd "$WORK_DIR" && pwd -P)/$(date +%Y%m%d-%H%M%S)-$$"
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
  STAND="$(mktemp -d "${TMPDIR:-/tmp}/fork-home-install-facts.XXXXXX")"
  mkdir -p "$STAND/Contents/Resources"
  printf '{"version":"%s","commit":"%s"}\n' "$NEW_VERSION" "$TARGET" >"$STAND/Contents/Resources/self-map.json"
  gate_saved_data "$STAND" "$BRANCH"

  APP_OUT="$WT/dist/mac-universal/Infinitary.app"
  export INFINITARY_RELEASE_VERSION="$NEW_VERSION" HOTFIX_VERSION="$NEW_VERSION" HOTFIX_COMMIT="$TARGET"
  if [[ -n "$BUILD" ]]; then
    say "building with the stand-in: $BUILD"
    (cd "$WT" && bash -c "$BUILD") || fail "the build failed" 1
  else
    grep -q -- "electron-builder --mac dir --universal --config electron-builder.fork.yml" "$WT/electron-builder.fork.yml" \
      || fail "the header of electron-builder.fork.yml at $TARGET no longer names the build steps this script runs; follow that header by hand" 1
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
          -c.extraMetadata.version="$NEW_VERSION" -c.mac.bundleShortVersion="$BUILD_CORE" -c.mac.bundleVersion="$BUILD_CORE" \
        && node scripts/verify-local-codesign.mjs --packaged "$APP_OUT"
    ) || fail "the build failed" 1
  fi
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

# --detach: this shell may sit inside the app being replaced, which the switch stops.
"$APP_SWITCH" switch "$DEST" --detach --wait-idle "$WAIT_IDLE" --wait-hold "${SWITCH_OPTS[@]}" \
  || fail "app-switch.sh switch refused to start; the new build stays installed at $DEST" 1
say "switch to $DEST started as its own job; read its result with: $APP_SWITCH status ${SWITCH_OPTS[*]}"
