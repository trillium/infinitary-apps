#!/bin/bash
# fleet-upgrade.sh - bring the fork build on every Mac of the tailnet (or one) to the
# newest fork version (docs/rebuild.md, "Upgrading the whole fleet"). Each Mac builds the
# target commit itself and signs it with its own local code identity (a built bundle never
# moves between Macs: docs/local-code-signing.md), installs it beside the running one with
# scripts/app-switch.sh install and switches with scripts/app-switch.sh switch, so the old
# bundle stays for rollback and nothing is deleted. It never asks: running it is the consent
# for the signing, the build and the switch on each machine it names.
#
# usage: scripts/fleet-upgrade.sh --all [options]
#        scripts/fleet-upgrade.sh <machine> [options]
#   <machine> is a tailscale short name, tailnet name or IP, found through `tailscale status`.
#   --all     every online Mac of the same tailscale user (this one included) that runs a fork build.
#             One that cannot be reached is reported and skipped; the others go on.
#
# options: [--version <fork version or commit>] [--as <fork version>] [--dry-run]
#   --version  the build to bring them to: a fork version (0.8.19+20261218.1430), or a commit, which
#              also needs its version through --as when no machine holds a bundle of that commit.
#              The default is the newest fork build any machine of the fleet runs; its commit
#              comes from that bundle's Contents/Resources/self-map.json.
#   --dry-run  probes the machines (it only reads) and prints what would happen on each.
#   --checkout <path>   the source checkout on each machine, default $HOME/infinitary-apps there.
#   --remote <name>     the git remote the target commit is fetched from when a checkout lacks it
#                       (default origin).
#   --user <name>       the ssh user, when it is not the one running this script.
#   --force             passed to `app-switch.sh switch` (the gap between switches).
#   --wait-idle <seconds>   still accepted and passed on; a switch no longer waits for load runs.
#   --log-dir <dir>     where each machine's full log goes (default
#                       $HOME/infinitary-builds/fleet-upgrade-logs/<time>).
#   rehearsal: [--ssh <cmd>] [--tailscale <cmd>] [--build-cmd <cmd>] [--stamp-cmd <cmd>]
#              [--go <path|none>] [--app-switch <script>]   (--go can also come from FLEET_UPGRADE_GO)
#
# Per machine it prints one line: <machine>: <version before> -> <version after>: <result>.
# Versions are read from the bundle's self-map.json, not Info.plist. A machine already on the
# target is skipped; one that fails is reported with its log and the rest go on. The exit status
# is 0 when every machine ended switched or skipped, 1 when one failed, 2 for a bad command line.
#
# On a machine: the target commit is made a detached git worktree of its checkout under
# ~/infinitary-builds/<version>/src (the checkout itself is left alone; its commit is fetched
# when missing), then pnpm install, the bundled Tailscale helper (a machine without the Go
# toolchain is given a built one from another machine of the fleet, matched by the hash of its
# sources), and the electron-builder.fork.yml build chain of that file's header. Real signing
# happens in that chain, with the machine's own material. Nothing is ever written into
# Infinitary.app or the app folder except through app-switch.sh.
# The script is sent to each machine over ssh and runs there; it needs jq, tailscale and ssh
# on the machine that runs it, and git, node, pnpm and plutil on each Mac.
set -euo pipefail

# ---------------------------------------------------------------------------
# Worker: runs on a Mac (locally for this one, over ssh for the others).
# ---------------------------------------------------------------------------
WORKER=0
if [[ "${1:-}" == "--worker" ]]; then WORKER=1; shift; fi

HELPER_ARCHES="darwin-arm64 darwin-x64"

# 0.8.19+20261218.1430 -> a sortable key; fails for anything that is not a fork version. A build
# named before names carried a time (0.8.19-fork.2) sorts under every stamped build of its upstream version.
fork_key() {
  [[ "$1" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-fork\.([0-9]+)|\+([0-9]{8})\.([0-9]{4}))$ ]] || return 1
  printf '%05d%05d%05d%s%05d\n' "$((10#${BASH_REMATCH[1]}))" "$((10#${BASH_REMATCH[2]}))" "$((10#${BASH_REMATCH[3]}))" \
    "${BASH_REMATCH[6]:-00000000}${BASH_REMATCH[7]:-0000}" "$((10#${BASH_REMATCH[5]:-0}))"
}

# "<version> <commit>" of a bundle, from the map the build wrote (never Info.plist).
selfmap() {
  local f="$1/Contents/Resources/self-map.json" v c
  [[ -f "$f" ]] || return 1
  v="$(plutil -extract version raw -o - "$f" 2>/dev/null)" || return 1
  c="$(plutil -extract commit raw -o - "$f" 2>/dev/null)" || return 1
  echo "$v $c"
}

helper_stamp() { # <vendor dir> -> the stamp when both architectures hold a built helper at one stamp
  local d="$1" arch s first=""
  for arch in $HELPER_ARCHES; do
    [[ -x "$d/tailscale/$arch/infinitary-tailscale" && -f "$d/tailscale/$arch/.infinitary-source" ]] || return 1
    s="$(tr -d '[:space:]' <"$d/tailscale/$arch/.infinitary-source")"
    [[ -n "$s" && ( -z "$first" || "$s" == "$first" ) ]] || return 1
    first="$s"
  done
  echo "$first"
}

worker_main() {
  local cmd="${1:-}"
  shift || true
  local CHECKOUT="" REMOTE="origin" VERSION="" COMMIT="" BUILD_CMD="" STAMP_CMD="" GO_OVERRIDE="${FLEET_UPGRADE_GO:-}" APP_SWITCH=""
  local FORCE=0 WAIT_IDLE="" DIR="" TREE=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --checkout) CHECKOUT="${2:-}"; shift 2 ;;
      --remote) REMOTE="${2:-}"; shift 2 ;;
      --version) VERSION="${2:-}"; shift 2 ;;
      --commit) COMMIT="${2:-}"; shift 2 ;;
      --build-cmd) BUILD_CMD="${2:-}"; shift 2 ;;
      --stamp-cmd) STAMP_CMD="${2:-}"; shift 2 ;;
      --go) GO_OVERRIDE="${2:-}"; shift 2 ;;
      --app-switch) APP_SWITCH="${2:-}"; shift 2 ;;
      --force) FORCE=1; shift ;;
      --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
      --dir) DIR="${2:-}"; shift 2 ;;
      --tree) TREE="${2:-}"; shift 2 ;;
      *) echo "fleet-upgrade: unknown worker option $1" >&2; exit 2 ;;
    esac
  done
  # A non-interactive ssh shell has only the system PATH; the tools live in the usual places.
  export PATH="$PATH:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/go/bin:$HOME/go/bin:$HOME/Library/pnpm:$HOME/.local/share/pnpm:$HOME/.volta/bin:$HOME/.local/bin"
  [[ -n "$CHECKOUT" ]] || CHECKOUT="$HOME/infinitary-apps"

  local WORK_DIR="$HOME/Library/Application Support/infinitary/work"
  local APP_DIR="$WORK_DIR/app" SIDE_DIR="$WORK_DIR/app-side" BUILD_ROOT="$HOME/infinitary-builds"
  # The folder of the build this Mac runs: the one launchd starts the run or the work job from, else
  # the one app-switch.sh last pointed them at (its link), else Infinitary.app. app-switch.sh's
  # live command owns this rule; it is repeated here because the worker reads it before any
  # checkout's scripts are chosen, and the checkout on a Mac may hold an app-switch.sh from before it.
  live_bundle() {
    local label prog b
    for label in com.getinfinitary.infinitary.run com.getinfinitary.infinitary.work; do
      prog="$("${FLEET_UPGRADE_LAUNCHCTL:-launchctl}" print "gui/$(id -u)/$label" 2>/dev/null | sed -n 's/^[[:space:]]*program = //p' | head -1)"
      b="${prog%/Contents/MacOS/*}"
      if [[ "$b" != "$prog" && -d "$b" && ( "$(dirname "$b")" == "$APP_DIR" || "$(dirname "$b")" == "$SIDE_DIR" ) ]]; then echo "$b"; return 0; fi
    done
    if [[ -L "$APP_DIR/.switch/live" && -d "$APP_DIR/.switch/live" ]]; then (cd "$APP_DIR/.switch/live" && pwd -P); return 0; fi
    echo "$APP_DIR/Infinitary.app"
  }
  local LIVE
  LIVE="$(live_bundle)"

  find_go() {
    local c
    if [[ -n "$GO_OVERRIDE" ]]; then
      [[ "$GO_OVERRIDE" != none ]] || return 1
      echo "$GO_OVERRIDE"
      return 0
    fi
    if c="$(command -v go 2>/dev/null)"; then echo "$c"; return 0; fi
    return 1
  }

  phase() { echo "@@PHASE $*"; }
  result() { echo "@@RESULT $1 $2"; }

  case "$cmd" in
    probe)
      echo "go=$(find_go || echo none)"
      if [[ -d "$CHECKOUT/.git" || -f "$CHECKOUT/.git" ]]; then echo "checkout=ok"; else echo "checkout=missing"; fi
      local sm b d s
      if sm="$(selfmap "$LIVE")"; then echo "live=$sm"; else echo "live=none"; fi
      for b in "$SIDE_DIR"/Infinitary-*.app; do
        [[ -d "$b" ]] || continue
        if sm="$(selfmap "$b")"; then echo "side=$sm $b"; fi
      done
      for d in "$CHECKOUT/vendor" "$BUILD_ROOT"/*/src/vendor; do
        [[ -d "$d" ]] || continue
        if s="$(helper_stamp "$d")"; then echo "helper=$s $d"; fi
      done
      ;;

    helper-send) # a built helper to stdout, for a machine without Go
      [[ -n "$DIR" ]] || { echo "fleet-upgrade: --dir is required" >&2; exit 2; }
      tar -C "$DIR" -cf - tailscale
      ;;

    helper-receive) # ... and where it lands
      [[ -n "$TREE" && -d "$TREE" ]] || { echo "fleet-upgrade: no build tree at '$TREE'" >&2; exit 1; }
      mkdir -p "$TREE/vendor"
      tar -C "$TREE/vendor" -xf -
      ;;

    upgrade)
      [[ -n "$VERSION" && -n "$COMMIT" ]] || { echo "fleet-upgrade: --version and --commit are required" >&2; exit 2; }
      local before_sm before="-" after core stamp go_bin="" have=0 sm side_sm bundle="" dest="" out rc=0 b
      core="${VERSION%%[-+]*}"
      before_sm="$(selfmap "$LIVE")" || { result failed "no fork build at $LIVE"; exit 1; }
      before="${before_sm%% *}"
      if [[ "$before" == "$VERSION" ]]; then
        echo "@@AFTER $before"
        result skipped "already on $VERSION"
        exit 0
      fi

      # An earlier run may have installed this build already (a switch refused by the gap, say):
      # switch to that copy instead of building again.
      for b in "$SIDE_DIR"/Infinitary-*.app; do
        [[ -d "$b" ]] || continue
        side_sm="$(selfmap "$b")" || continue
        if [[ "${side_sm%% *}" == "$VERSION" && "${side_sm##* }" == "$COMMIT"* ]]; then dest="$b"; fi
      done

      if [[ -z "$dest" ]]; then
        [[ -d "$CHECKOUT/.git" || -f "$CHECKOUT/.git" ]] || { result failed "no source checkout at $CHECKOUT (name it with --checkout)"; exit 1; }
        local full
        phase "taking commit ${COMMIT:0:12} from $CHECKOUT"
        if ! full="$(git -C "$CHECKOUT" rev-parse --verify --quiet "$COMMIT^{commit}")"; then
          git -C "$CHECKOUT" fetch "$REMOTE" >&2 || true
          full="$(git -C "$CHECKOUT" rev-parse --verify --quiet "$COMMIT^{commit}")" \
            || { result failed "commit ${COMMIT:0:12} is not in $CHECKOUT even after fetching $REMOTE (the fork's remote lacks it: push it there)"; exit 1; }
        fi
        TREE="$BUILD_ROOT/$VERSION/src"
        case "$TREE" in "$WORK_DIR"/*) result failed "the build folder $TREE is inside the app's own folder"; exit 1 ;; esac
        if [[ -d "$TREE" ]]; then
          [[ "$(git -C "$TREE" rev-parse HEAD 2>/dev/null)" == "$full" ]] \
            || { result failed "$TREE exists at another commit; move it aside, nothing is overwritten"; exit 1; }
        else
          mkdir -p "$BUILD_ROOT/$VERSION"
          git -C "$CHECKOUT" worktree add --detach "$TREE" "$full" >&2 || { result failed "could not make a worktree of $CHECKOUT at ${full:0:12}"; exit 1; }
        fi

        if [[ -n "$STAMP_CMD" ]]; then
          stamp="$(cd "$TREE" && eval "$STAMP_CMD")" || { result failed "could not hash the Tailscale helper's sources"; exit 1; }
        else
          stamp="$(cd "$TREE" && node -e 'import("./scripts/build-tailscale.ts").then((m) => process.stdout.write(m.sourceStamp("tailscale-helper")))')" \
            || { result failed "could not hash the Tailscale helper's sources (is node installed?)"; exit 1; }
        fi
        if [[ "$(helper_stamp "$TREE/vendor" 2>/dev/null || true)" == "$stamp" ]]; then have=1; fi
        go_bin="$(find_go || true)"
        if [[ -z "$go_bin" && "$have" -eq 0 ]]; then
          echo "@@NEED-HELPER $stamp $TREE"
          result failed "no Go toolchain, and no built Tailscale helper to use"
          exit 20
        fi

        phase "building $VERSION with this Mac's own signing identity"
        if [[ -n "$BUILD_CMD" ]]; then
          ( cd "$TREE" && INFINITARY_RELEASE_VERSION="$VERSION" INFINITARY_FLEET_CORE="$core" eval "$BUILD_CMD" ) >&2 \
            || { result failed "the build failed (see the log)"; exit 1; }
        else
          command -v pnpm >/dev/null 2>&1 || { result failed "pnpm is not installed here"; exit 1; }
          (
            cd "$TREE"
            export INFINITARY_RELEASE_VERSION="$VERSION"
            pnpm install --frozen-lockfile
            node scripts/generate-messages.ts --compiled
            if [[ -n "$go_bin" ]]; then PATH="$(dirname "$go_bin"):$PATH" node scripts/build-tailscale.ts; fi
            pnpm exec electron-vite build
            node scripts/generate-self-source.mjs
            node scripts/release-notes.ts generate --dev --out packaging/generated/release-notes.json
            pnpm exec electron-builder --mac dir --universal --config electron-builder.fork.yml \
              "-c.extraMetadata.version=$VERSION" "-c.mac.bundleShortVersion=$core" "-c.mac.bundleVersion=$core"
            node scripts/verify-local-codesign.mjs --packaged
          ) >&2 || { result failed "the build failed (see the log)"; exit 1; }
        fi
        # The helper this tree now holds is one a Mac without Go can take.
        if s="$(helper_stamp "$TREE/vendor" 2>/dev/null)"; then echo "@@HELPER $s $TREE/vendor"; fi

        for b in "$TREE"/dist/mac-universal/*.app; do [[ -d "$b" ]] && bundle="$b"; done
        [[ -n "$bundle" ]] || { result failed "the build left no bundle in $TREE/dist/mac-universal"; exit 1; }
        sm="$(selfmap "$bundle")" || { result failed "the built bundle has no self-map.json"; exit 1; }
        [[ "${sm%% *}" == "$VERSION" && "${sm##* }" == "$full" ]] \
          || { result failed "the built bundle says ${sm%% *} at ${sm##* }, not $VERSION at $full"; exit 1; }
        case "$(cd "$bundle" && pwd -P)" in "$APP_DIR"/*) result failed "refusing to install a bundle from inside $APP_DIR"; exit 1 ;; esac

        [[ -n "$APP_SWITCH" ]] || APP_SWITCH="$TREE/scripts/app-switch.sh"
        [[ -f "$APP_SWITCH" ]] || { result failed "$APP_SWITCH is not in that commit"; exit 1; }
        phase "installing $VERSION beside the running bundle"
        out="$(bash "$APP_SWITCH" install "$bundle" --repo "$TREE" 2>&1)" || rc=$?
        echo "$out" >&2
        if [[ "$rc" -ne 0 ]]; then result failed "app-switch install failed: $(echo "$out" | tail -1)"; exit 1; fi
        dest="$(echo "$out" | sed -n 's/^app-switch: installed \(.*\); nothing in .*/\1/p' | tail -1)"
        [[ -n "$dest" && -d "$dest" ]] || { result failed "app-switch install did not name the installed bundle"; exit 1; }
      else
        TREE="${TREE:-$BUILD_ROOT/$VERSION/src}"
        [[ -n "$APP_SWITCH" ]] || APP_SWITCH="$TREE/scripts/app-switch.sh"
        [[ -f "$APP_SWITCH" ]] || APP_SWITCH="$CHECKOUT/scripts/app-switch.sh"
        [[ -f "$APP_SWITCH" ]] || { result failed "no app-switch.sh to switch with"; exit 1; }
        phase "using the copy already installed at $dest"
      fi

      local sw_args=() repo="$TREE"
      [[ -d "$repo/.git" || -f "$repo/.git" ]] || repo="$CHECKOUT"
      [[ "$FORCE" -eq 0 ]] || sw_args+=(--force)
      [[ -z "$WAIT_IDLE" ]] || sw_args+=(--wait-idle "$WAIT_IDLE")
      phase "switching to $VERSION"
      rc=0
      out="$(bash "$APP_SWITCH" switch "$dest" --repo "$repo" ${sw_args[@]+"${sw_args[@]}"} 2>&1)" || rc=$?
      echo "$out" >&2
      LIVE="$(live_bundle)"
      after="$(selfmap "$LIVE" | cut -d' ' -f1 || true)"
      echo "@@AFTER ${after:-unknown}"
      local why
      why="$(echo "$out" | sed -n 's/^app-switch: result: //p;s/^app-switch: \(.*\)/\1/p' | tail -1)"
      case "$rc" in
        0) result switched "installed as $(basename "$dest") and switched; the old bundle is kept" ;;
        3) result rolled-back "v2 did not answer, switched back: ${why}" ; exit 1 ;;
        2) result refused "${why}"; exit 1 ;;
        *) result failed "app-switch failed: ${why}"; exit 1 ;;
      esac
      ;;

    *) echo "fleet-upgrade: unknown worker command '$cmd'" >&2; exit 2 ;;
  esac
}

if [[ "$WORKER" -eq 1 ]]; then
  worker_main "$@"
  exit $?
fi

# ---------------------------------------------------------------------------
# Orchestrator: runs where the captain runs it.
# ---------------------------------------------------------------------------
SCRIPT_PATH="$0"
SSH_CMD="ssh"
TAILSCALE="tailscale"
SSH_USER=""
TARGET_ARG=""
ALL=0
DRY_RUN=0
WANT_VERSION=""
AS_VERSION=""
CHECKOUT=""
REMOTE=""
FORCE=0
WAIT_IDLE=""
LOG_DIR=""
BUILD_CMD=""
STAMP_CMD=""
GO_OVERRIDE=""
APP_SWITCH=""

fail() { echo "fleet-upgrade: $1" >&2; exit "${2:-1}"; }
note() { echo "fleet-upgrade: $1" >&2; }

usage() {
  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) ALL=1; shift ;;
    --version) WANT_VERSION="${2:-}"; shift 2 ;;
    --as) AS_VERSION="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --checkout) CHECKOUT="${2:-}"; shift 2 ;;
    --remote) REMOTE="${2:-}"; shift 2 ;;
    --user) SSH_USER="${2:-}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --log-dir) LOG_DIR="${2:-}"; shift 2 ;;
    --ssh) SSH_CMD="${2:-}"; shift 2 ;;
    --tailscale) TAILSCALE="${2:-}"; shift 2 ;;
    --build-cmd) BUILD_CMD="${2:-}"; shift 2 ;;
    --stamp-cmd) STAMP_CMD="${2:-}"; shift 2 ;;
    --go) GO_OVERRIDE="${2:-}"; shift 2 ;;
    --app-switch) APP_SWITCH="${2:-}"; shift 2 ;;
    -h | --help) usage 0 ;;
    -*) echo "fleet-upgrade: unknown option $1" >&2; usage 2 ;;
    *) [[ -z "$TARGET_ARG" ]] || fail "one machine at a time, not '$TARGET_ARG' and '$1' (or use --all)" 2; TARGET_ARG="$1"; shift ;;
  esac
done

if [[ "$ALL" -eq 1 && -n "$TARGET_ARG" ]]; then fail "name a machine or give --all, not both" 2; fi
if [[ "$ALL" -eq 0 && -z "$TARGET_ARG" ]]; then usage 2; fi
command -v jq >/dev/null 2>&1 || fail "jq is needed to read tailscale status" 2

SCRIPT_TEXT="$(cat "$SCRIPT_PATH")"
SCRIPT_B64="$(printf '%s' "$SCRIPT_TEXT" | base64 | tr -d '\n')"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/fleet-upgrade.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
STAMP_NOW="$(date +%Y%m%d-%H%M%S)"
[[ -n "$LOG_DIR" ]] || LOG_DIR="$HOME/infinitary-builds/fleet-upgrade-logs/$STAMP_NOW"

# --- the machines ----------------------------------------------------------
# name, host name, tailnet name, first IPv4, OS, online, is this machine, same tailscale user, all IPs
STATUS_JSON="$("$TAILSCALE" status --json 2>"$WORK/ts.err")" || fail "tailscale status failed: $(head -1 "$WORK/ts.err")" 1
printf '%s' "$STATUS_JSON" | jq -r '
  .Self as $s
  | ([$s | .+{self: true}] + [(.Peer // {}) | .[] | .+{self: false}])
  | .[]
  | (((.DNSName // "") | rtrimstr(".")) as $dns
     | [ (if $dns != "" then ($dns | split(".") | .[0]) else (.HostName // "-") end),
         (.HostName // "-"),
         (if $dns != "" then $dns else "-" end),
         (((.TailscaleIPs // []) | map(select(test("^[0-9.]+$"))) | .[0]) // "-"),
         (.OS // "-"),
         ((.Online // .self) | tostring),
         (.self | tostring),
         ((.UserID == $s.UserID) | tostring),
         (((.TailscaleIPs // []) | join(",")) | if . == "" then "-" else . end) ]
     | @tsv)
' >"$WORK/machines.tsv" || fail "could not read tailscale status" 1
[[ -s "$WORK/machines.tsv" ]] || fail "tailscale status lists no machines" 1

mfield() { sed -n "${1}p" "$WORK/machines.tsv" | cut -f "$2"; }
mname() { mfield "$1" 1; }
mcount() { wc -l <"$WORK/machines.tsv" | tr -d ' '; }

resolve_named() {
  local needle matches
  needle="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  needle="${needle%.}"
  matches="$(awk -F'\t' -v n="$needle" '
    { ok = 0
      if (tolower($1) == n || tolower($2) == n || tolower($3) == n) ok = 1
      m = split($9, a, ","); for (i = 1; i <= m; i++) if (a[i] == n) ok = 1
      if (ok) print NR }' "$WORK/machines.tsv")"
  [[ -n "$matches" ]] || fail "no machine called '$1' in tailscale status" 2
  [[ "$(echo "$matches" | wc -l | tr -d ' ')" -eq 1 ]] || fail "'$1' names more than one machine in tailscale status" 2
  echo "$matches"
}

# The fleet: every Mac of the same tailscale user. --all works on all of it; a named machine
# is the one asked for, wherever it is.
FLEET=""
i=1
while [[ "$i" -le "$(mcount)" ]]; do
  if [[ "$(mfield "$i" 5)" == "macOS" && "$(mfield "$i" 8)" == "true" ]]; then FLEET="$FLEET $i"; fi
  i=$((i + 1))
done
if [[ "$ALL" -eq 1 ]]; then
  TARGETS="$FLEET"
else
  one="$(resolve_named "$TARGET_ARG")"
  [[ "$(mfield "$one" 5)" == "macOS" ]] || fail "$(mname "$one") is not a Mac (tailscale says $(mfield "$one" 5))" 2
  TARGETS="$one"
fi
[[ -n "${TARGETS// /}" ]] || fail "no Mac found in tailscale status" 1

# --- talking to a machine --------------------------------------------------
common_args() {
  local a=()
  [[ -z "$CHECKOUT" ]] || a+=(--checkout "$CHECKOUT")
  [[ -z "$REMOTE" ]] || a+=(--remote "$REMOTE")
  [[ -z "$BUILD_CMD" ]] || a+=(--build-cmd "$BUILD_CMD")
  [[ -z "$STAMP_CMD" ]] || a+=(--stamp-cmd "$STAMP_CMD")
  [[ -z "$GO_OVERRIDE" ]] || a+=(--go "$GO_OVERRIDE")
  [[ -z "$APP_SWITCH" ]] || a+=(--app-switch "$APP_SWITCH")
  [[ "$FORCE" -eq 0 ]] || a+=(--force)
  [[ -z "$WAIT_IDLE" ]] || a+=(--wait-idle "$WAIT_IDLE")
  [[ ${#a[@]} -eq 0 ]] || printf '%s\n' "${a[@]}"
}

# run_on <machine> <stdin file or -> <worker command> [args]: the worker runs on that Mac with
# stdin from the file (never a terminal, so nothing can prompt) and its output on stdout.
run_on() {
  local idx="$1" input="$2" cmd="$3" host quoted
  shift 3
  local args=()
  while IFS= read -r line; do [[ -z "$line" ]] || args+=("$line"); done < <(common_args)
  [[ "$input" != "-" ]] || input=/dev/null
  if [[ "$(mfield "$idx" 7)" == "true" ]]; then
    bash -c "$SCRIPT_TEXT" fleet-upgrade-worker --worker "$cmd" ${args[@]+"${args[@]}"} "$@" <"$input"
    return
  fi
  host="$(mfield "$idx" 4)"
  [[ "$host" != "-" ]] || host="$(mfield "$idx" 3)"
  [[ -z "$SSH_USER" ]] || host="$SSH_USER@$host"
  quoted="$(printf '%q ' "$cmd" ${args[@]+"${args[@]}"} "$@")"
  "$SSH_CMD" -o BatchMode=yes -o ConnectTimeout=10 "$host" \
    "W=\$(printf %s '$SCRIPT_B64' | openssl base64 -d -A); bash -c \"\$W\" fleet-upgrade-worker --worker $quoted" <"$input"
}

# --- probing ---------------------------------------------------------------
probe_machine() { # memoised; leaves $WORK/probe.<idx> or $WORK/unreachable.<idx>
  local idx="$1"
  [[ ! -e "$WORK/probe.$idx" && ! -e "$WORK/unreachable.$idx" ]] || return 0
  if [[ "$(mfield "$idx" 6)" != "true" ]]; then echo "offline in tailscale" >"$WORK/unreachable.$idx"; return 0; fi
  if run_on "$idx" - probe >"$WORK/probe.$idx" 2>"$WORK/probe.err.$idx"; then
    grep -q '^live=' "$WORK/probe.$idx" || { echo "unexpected answer from the probe: $(head -1 "$WORK/probe.err.$idx")" >"$WORK/unreachable.$idx"; rm -f "$WORK/probe.$idx"; }
  else
    { grep -v '^$' "$WORK/probe.err.$idx" | tail -1; } >"$WORK/unreachable.$idx" || true
    rm -f "$WORK/probe.$idx"
  fi
}
probe_ok() { [[ -f "$WORK/probe.$1" ]]; }
pfield() { sed -n "s/^$2=//p" "$WORK/probe.$1" | head -1; } # first line of one key
live_of() { local l; l="$(pfield "$1" live)"; [[ "$l" != none && -n "$l" ]] || return 1; echo "$l"; }
FLEET_PROBED=0
probe_fleet() {
  [[ "$FLEET_PROBED" -eq 0 ]] || return 0
  FLEET_PROBED=1
  local m
  for m in $FLEET; do probe_machine "$m"; done
}

# --- the target build ------------------------------------------------------
resolve_target() {
  local m best="" best_key key sm v c
  if [[ -z "$WANT_VERSION" ]]; then
    probe_fleet
    best_key=""
    for m in $FLEET; do
      probe_ok "$m" || continue
      sm="$(live_of "$m")" || continue
      key="$(fork_key "${sm%% *}")" || continue
      if [[ -z "$best_key" || "$key" > "$best_key" ]]; then best_key="$key"; best="$sm"; fi
    done
    [[ -n "$best" ]] || fail "no machine of the fleet runs a fork build, so there is no newest one: name one with --version" 1
    TARGET_VERSION="${best%% *}"
    TARGET_COMMIT="${best##* }"
    return
  fi
  probe_fleet
  if [[ "$WANT_VERSION" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
    TARGET_COMMIT="$WANT_VERSION"
    TARGET_VERSION=""
    for m in $FLEET; do
      probe_ok "$m" || continue
      while IFS= read -r sm; do
        v="${sm%% *}"; c="${sm#* }"; c="${c%% *}"
        if [[ "$c" == "$TARGET_COMMIT"* ]]; then TARGET_VERSION="$v"; TARGET_COMMIT="$c"; fi
      done < <(sed -n 's/^live=//p;s/^side=//p' "$WORK/probe.$m")
    done
    if [[ -z "$TARGET_VERSION" ]]; then
      [[ -n "$AS_VERSION" ]] || fail "no machine holds a build of commit $WANT_VERSION, so its fork version is unknown: add --as <version> (for example 0.8.19+$(date +%Y%m%d.%H%M))" 2
      TARGET_VERSION="$AS_VERSION"
    fi
  else
    fork_key "$WANT_VERSION" >/dev/null || fail "--version must be a fork version like 0.8.19+20261218.1430 or a commit, not '$WANT_VERSION'" 2
    TARGET_VERSION="$WANT_VERSION"
    TARGET_COMMIT=""
    for m in $FLEET; do
      probe_ok "$m" || continue
      while IFS= read -r sm; do
        [[ -n "$TARGET_COMMIT" ]] || { [[ "${sm%% *}" == "$TARGET_VERSION" ]] && TARGET_COMMIT="${sm#* }" && TARGET_COMMIT="${TARGET_COMMIT%% *}"; }
      done < <(sed -n 's/^live=//p;s/^side=//p' "$WORK/probe.$m")
    done
    [[ -n "$TARGET_COMMIT" ]] || fail "no machine holds a build of $TARGET_VERSION, so its commit is unknown: give the commit with --version <commit> --as $TARGET_VERSION" 2
  fi
  if [[ -n "$AS_VERSION" && "$AS_VERSION" != "$TARGET_VERSION" ]]; then fail "--as $AS_VERSION contradicts $TARGET_VERSION, which a machine already holds for that commit" 2; fi
  fork_key "$TARGET_VERSION" >/dev/null || fail "'$TARGET_VERSION' is not a fork version like 0.8.19+20261218.1430" 2
}

# --- helper donors (a Mac without Go takes a built Tailscale helper from one with it) -------------
find_donor() { # <stamp> -> "<machine> <vendor dir>"
  local stamp="$1" m line
  probe_fleet
  if [[ -f "$WORK/donors" ]] && line="$(awk -v s="$stamp" '$2 == s { print $1, substr($0, length($1) + length($2) + 3) }' "$WORK/donors" | head -1)" && [[ -n "$line" ]]; then echo "$line"; return 0; fi
  for m in $FLEET; do
    probe_ok "$m" || continue
    line="$(sed -n "s/^helper=$stamp //p" "$WORK/probe.$m" | head -1)"
    if [[ -n "$line" ]]; then echo "$m $line"; return 0; fi
  done
  return 1
}

# --- one machine -------------------------------------------------------------
RESULTS="$WORK/results.tsv"
record() { printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" "$5" >>"$RESULTS"; } # idx before after state text

upgrade_machine() {
  local idx="$1" name before log rc line res_state res_text after="" donor donor_m donor_dir stamp tree
  name="$(mname "$idx")"
  mkdir -p "$LOG_DIR"
  log="$LOG_DIR/$name.log"
  : >"$log"
  note "$name: starting (log: $log)"
  for attempt in 1 2; do
    set +e
    run_on "$idx" - upgrade --version "$TARGET_VERSION" --commit "$TARGET_COMMIT" 2>&1 | tee -a "$log" | while IFS= read -r line; do
      case "$line" in "@@PHASE "*) note "$name: ${line#@@PHASE }" ;; esac
    done
    rc="${PIPESTATUS[0]}"
    set -e
    if [[ "$rc" -eq 20 ]] && [[ "$attempt" -eq 1 ]] && line="$(grep '^@@NEED-HELPER ' "$log" | tail -1)"; then
      stamp="$(echo "$line" | cut -d' ' -f2)"
      tree="$(echo "$line" | cut -d' ' -f3-)"
      if ! donor="$(find_donor "$stamp")"; then
        record "$idx" "$(live_of_ver "$idx")" "$(live_of_ver "$idx")" fail "no Go toolchain here and no machine holds a built Tailscale helper for these sources: install Go on $name (brew install go) or upgrade a machine that has it first ($log)"
        return 0
      fi
      donor_m="${donor%% *}"
      donor_dir="${donor#* }"
      note "$name: no Go here, copying the Tailscale helper built on $(mname "$donor_m")"
      if run_on "$donor_m" - helper-send --dir "$donor_dir" >"$WORK/helper.tar" 2>>"$log" \
        && run_on "$idx" "$WORK/helper.tar" helper-receive --tree "$tree" >>"$log" 2>&1; then
        continue
      fi
      record "$idx" "$(live_of_ver "$idx")" "$(live_of_ver "$idx")" fail "could not copy the Tailscale helper from $(mname "$donor_m") ($log)"
      return 0
    fi
    break
  done
  before="$(live_of_ver "$idx")"
  after="$(sed -n 's/^@@AFTER //p' "$log" | tail -1)"
  [[ -n "$after" ]] || after="$before"
  line="$(grep '^@@RESULT ' "$log" | tail -1 || true)"
  if [[ -z "$line" ]]; then
    record "$idx" "$before" "$after" fail "the worker ended without a result (exit $rc; $log)"
    return 0
  fi
  res_state="$(echo "$line" | cut -d' ' -f2)"
  res_text="$(echo "$line" | cut -d' ' -f3-)"
  # The donor list grows with every helper a machine now holds.
  grep '^@@HELPER ' "$log" | while IFS=' ' read -r _ s d; do echo "$idx $s $d" >>"$WORK/donors"; done || true
  case "$res_state" in
    switched) record "$idx" "$before" "$after" ok "switched ($res_text)" ;;
    skipped) record "$idx" "$before" "$after" skip "$res_text" ;;
    *) record "$idx" "$before" "$after" fail "$res_state: $res_text ($log)" ;;
  esac
}

live_of_ver() { local sm; if probe_ok "$1" && sm="$(live_of "$1")"; then echo "${sm%% *}"; else echo "-"; fi; }

# --- main ------------------------------------------------------------------
: >"$RESULTS"
for m in $TARGETS; do probe_machine "$m"; done
resolve_target
note "target: $TARGET_VERSION at ${TARGET_COMMIT:0:12}"

# Machines with Go first: they build the helper a machine without it then takes.
ORDERED=""
for pass in go nogo; do
  for m in $TARGETS; do
    has_go=0
    if probe_ok "$m" && [[ "$(pfield "$m" go)" != none ]]; then has_go=1; fi
    if [[ "$pass" == go && "$has_go" -eq 1 ]] || [[ "$pass" == nogo && "$has_go" -eq 0 ]]; then ORDERED="$ORDERED $m"; fi
  done
done

for m in $ORDERED; do
  name="$(mname "$m")"
  if [[ -f "$WORK/unreachable.$m" ]]; then
    why="$(cat "$WORK/unreachable.$m")"
    if [[ "$ALL" -eq 1 ]]; then record "$m" - - skip "unreachable, skipped ($why)"; else record "$m" - - fail "unreachable ($why)"; fi
    continue
  fi
  before="$(live_of_ver "$m")"
  if [[ "$before" == "-" ]]; then
    if [[ "$ALL" -eq 1 ]]; then record "$m" - - skip "not running a fork build (no bundle in its app folder)"; else record "$m" - - fail "not running a fork build (no bundle in its app folder)"; fi
    continue
  fi
  if ! fork_key "$before" >/dev/null; then
    if [[ "$ALL" -eq 1 ]]; then record "$m" "$before" "$before" skip "not running a fork build"; else record "$m" "$before" "$before" fail "not running a fork build"; fi
    continue
  fi
  if [[ "$before" == "$TARGET_VERSION" ]]; then record "$m" "$before" "$before" skip "already on $TARGET_VERSION"; continue; fi
  if [[ "$DRY_RUN" -eq 1 ]]; then
    plan="would build ${TARGET_COMMIT:0:12} there with its own signing identity, then app-switch install and switch (the old bundle stays)"
    if [[ "$(pfield "$m" go)" == none ]]; then plan="$plan; no Go there, it would take a built Tailscale helper from another machine"; fi
    if [[ "$(pfield "$m" checkout)" == missing ]]; then plan="$plan; NOTE: no source checkout at ${CHECKOUT:-\$HOME/infinitary-apps}"; fi
    record "$m" "$before" "$TARGET_VERSION" ok "dry run: $plan"
    continue
  fi
  upgrade_machine "$m"
done

# One line per machine, in tailscale's order.
status=0
for m in $TARGETS; do
  line="$(awk -F'\t' -v i="$m" '$1 == i' "$RESULTS" | tail -1)"
  [[ -n "$line" ]] || continue
  name="$(mname "$m")"
  col_before="$(echo "$line" | cut -f2)"; col_after="$(echo "$line" | cut -f3)"; col_state="$(echo "$line" | cut -f4)"; col_text="$(echo "$line" | cut -f5-)"
  echo "$name: $col_before -> $col_after: $col_text"
  if [[ "$col_state" == fail ]]; then status=1; fi
done
exit "$status"
