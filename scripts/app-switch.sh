#!/bin/bash
# app-switch.sh - keep the app's builds side by side, each in a folder of its own, and switch
# between them by pointing the run and work jobs at another build's folder (docs/rebuild.md,
# "Switching between two builds"). v1 is the running build, v2 the new one; they open the same data
# folder, one at a time. No bundle is renamed, written or deleted: each stays where it was installed.
#
# usage: scripts/app-switch.sh install <bundle.app>      copy v2 complete, verified, beside v1
#        scripts/app-switch.sh verify <bundle.app>       signature, files and helper versions
#        scripts/app-switch.sh facts <bundle.app>        does v2 change the saved-data format?
#        scripts/app-switch.sh switch <bundle.app> [--detach] [--dry-run] [--min-gap <d>] [--force] [--wait-hold]
#        scripts/app-switch.sh rollback [--detach] [--wait-hold]   the same switch, back to the build it replaced
#        scripts/app-switch.sh live                      the folder of the build the jobs start from
#        scripts/app-switch.sh status                    the last switch's result
#        scripts/app-switch.sh hold set <from> <to> <zone> | show | clear
#                                                         the daily hours no switch starts in
#        scripts/app-switch.sh fix add <name> <commit>... | remove <name> | list
#                                                         the fixes this Mac must keep
#
# options: [--app-dir <dir>] [--data-dir <dir>] [--repo <checkout>]
#   [--side-dir <dir>]
#   rehearsal: [--run-label <l>] [--work-label <l>] [--launchctl <cmd>] [--open <cmd>]
#              [--codesign <cmd>] [--verify-codesign <cmd>] [--facts <cmd>] [--probe <cmd>]
#              [--answer-timeout <s>] [--probe-interval <s>] [--quit-timeout <s>] [--stop-timeout <s>]
#              [--accept-unknown-format]
#   [--rehearse-timeout <seconds>]
#   [--min-gap <duration>] [--force] [--wait-hold] [--now <epoch>]
#
# Every build is kept as Infinitary-<version>.app in the side folder (<work>/app-side, next to the
# app dir), where `install` writes it under a new name. The app dir holds the switch's own records
# (.switch) and Infinitary.app, the build a Mac ran before its first switch by folder, which stays
# there like any other: the app's own start-up deletes every other .app beside it, so nothing else
# is kept in the app dir.
# The live build is the one the jobs start from (`live` prints its folder): the folder launchd starts
# the run job from, else the work job, else the folder the last switch pointed them at (.switch/live,
# a link to it), else Infinitary.app in the app dir.
# `switch` quits the window, stops the run and work agents, waits until the app's own programs have
# left v1's folder, writes v2's folder into each job's file as the program it starts (every other key
# of the file stays, its environment keys included), loads the jobs again, waits for v2 to answer
# (default two minutes) and only then reopens the window if it was open. If v2 does not answer, it
# runs the same switch the other way once. It refuses to run inside the app's own process tree: from a
# crewmate's shell, use --detach, which starts it as its own one-shot launchd job that writes
# switch.log and result.json under <app-dir>/.switch/<time>/.
# `switch` and `rollback` always run as that job unless this shell is already
# outside the tree and --foreground is given (rehearsals); by hand they start the
# job and follow its log until its result file appears.
# `switch` bounces the app for 20-100 seconds, so run it once per batch of work, not once per
# build: `install` (and `verify`) can run as often as needed, since they never touch what runs.
# A load run (infinitary-load-supervisor, infinitary-load-run) goes on running from v1's folder
# through a switch and never holds one back. --wait-idle and --hold-runs 0 are still accepted from an
# older command line: no switch waits for a run, so none asks a load line to start no new one.
# Two leftovers of the stopped agents hold no switch back either: it ends Electron's crash reporter,
# and lets a git cleanup the app or its git started finish from v1's folder.
# `switch` refuses within --min-gap of the last finished switch (default 2h; a number of seconds or
# 90s, 30m, 2h); --force skips that gap for a hotfix. `rollback`
# is never held back by the gap, and refuses when a newer switch was cut off before it wrote its
# result, since what that one replaced is not recorded. The first-start order is: agents, then the
# answer probe, and only then the window, so the window cannot take over the home from a run agent
# still starting.
# `switch` and a `rollback` started by hand refuse inside the hold and from 5 minutes before it;
# --wait-hold leaves the wait to the one-shot job, which starts at the hold's end, and --force never skips it.
# The job reads the hold itself before it stops anything; the switch's own automatic return never does. `switch` also refuses a bundle whose commit descends from none
# of the commits of a kept fix, naming the fix; `rollback` is exempt and says which fix goes away
# (docs/rebuild.md, "The hold" and "Fixes the Mac must keep"). --now <epoch> sets the clock the
# hold reads, for a rehearsal.
# Before `switch` or `rollback` stops anything, the new bundle's own code opens and migrates a private
# copy of the record (scripts/fork_data-rehearsal.sh; docs/rebuild.md, "The data rehearsal"): a bundle
# that cannot, or does not finish within --rehearse-timeout (300 seconds), ends the run refused with
# nothing stopped. A bundle built before the rehearsal existed is switched to without it.
# The script prints paths, versions and counts, never a file's contents.
set -euo pipefail

HOME_DIR="${HOME:?}"
APP_DIR="$HOME_DIR/Library/Application Support/infinitary/work/app"
DATA_DIR="$HOME_DIR/Library/Application Support/infinitary"
REPO="$(cd "$(dirname "$0")/.." && pwd -P)"
SCRIPT="$(cd "$(dirname "$0")" && pwd -P)/$(basename "$0")"
RUN_LABEL="com.getinfinitary.infinitary.run"
WORK_LABEL="com.getinfinitary.infinitary.work"
LAUNCHCTL="launchctl"
OPEN="open"
CODESIGN="codesign"
VERIFY_CODESIGN=""
FACTS=""
PROBE=""
ANSWER_TIMEOUT=120
PROBE_INTERVAL=2
QUIT_TIMEOUT=30
STOP_TIMEOUT=60
REHEARSE_TIMEOUT=300
ACCEPT_UNKNOWN=0
DETACH=0
FOREGROUND=0
DRY_RUN=0
RUN_DIR=""
DETACHED_RUN_DIR=""
DETACHED_LABEL=""
JOB_LABEL=""
SIDE_DIR=""
WAIT_IDLE=0
MIN_GAP="2h"
FORCE=0
WAIT_HOLD=0
AS_ROLLBACK=0
NOW_BASE=""
POS=()

# A refusal inside the one-shot job, or a switch run by hand with --foreground, still writes the result file;
# without one, a later rollback would take the run for a switch that was cut off.
fail() {
  echo "app-switch: $1" >&2
  if [[ "${FOREGROUND:-0}" -eq 1 && -n "${RUN_DIR:-}" ]]; then finish refused "${2:-1}" "$1"; fi
  exit "${2:-1}"
}
say() { echo "app-switch: $1"; }
stamp() { date +%Y%m%d-%H%M%S; }
now() { date +%s; }

usage() {
  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"
  exit "${1:-0}"
}

COMMAND="${1:-}"
[[ -n "$COMMAND" ]] || usage 2
shift || true
case "$COMMAND" in -h | --help) usage 0 ;; esac

BUNDLE_ARG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --run-label) RUN_LABEL="${2:-}"; shift 2 ;;
    --work-label) WORK_LABEL="${2:-}"; shift 2 ;;
    --launchctl) LAUNCHCTL="${2:-}"; shift 2 ;;
    --open) OPEN="${2:-}"; shift 2 ;;
    --codesign) CODESIGN="${2:-}"; shift 2 ;;
    --verify-codesign) VERIFY_CODESIGN="${2:-}"; shift 2 ;;
    --facts) FACTS="${2:-}"; shift 2 ;;
    --probe) PROBE="${2:-}"; shift 2 ;;
    --answer-timeout) ANSWER_TIMEOUT="${2:-}"; shift 2 ;;
    --probe-interval) PROBE_INTERVAL="${2:-}"; shift 2 ;;
    --quit-timeout) QUIT_TIMEOUT="${2:-}"; shift 2 ;;
    --stop-timeout) STOP_TIMEOUT="${2:-}"; shift 2 ;;
    --rehearse-timeout) REHEARSE_TIMEOUT="${2:-}"; shift 2 ;;
    --accept-unknown-format) ACCEPT_UNKNOWN=1; shift ;;
    --detach) DETACH=1; shift ;;
    --foreground) FOREGROUND=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --hold-runs) shift 2 ;;
    --min-gap) MIN_GAP="${2:-}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --wait-hold) WAIT_HOLD=1; shift ;;
    --as-rollback) AS_ROLLBACK=1; shift ;;
    --now) NOW_BASE="${2:-}"; shift 2 ;;
    --side-dir) SIDE_DIR="${2:-}"; shift 2 ;;
    --run-dir) RUN_DIR="${2:-}"; shift 2 ;;
    --job-label) JOB_LABEL="${2:-}"; shift 2 ;;
    -h | --help) usage 0 ;;
    -*) echo "app-switch: unknown option $1" >&2; usage 2 ;;
    *)
      case "$COMMAND" in
        hold | fix) POS+=("$1") ;;
        *) [[ -z "$BUNDLE_ARG" ]] || fail "one bundle at a time, not '$BUNDLE_ARG' and '$1'" 2; BUNDLE_ARG="$1" ;;
      esac
      shift ;;
  esac
done

# Physical path, so a comparison with what ps shows never trips on a symlink such as /var.
if [[ -d "$APP_DIR" ]]; then APP_DIR="$(cd "$APP_DIR" && pwd -P)"; fi
# One physical folder for git and the helpers, wherever --repo is linked (FORK-658).
if [[ -d "$REPO" ]]; then REPO="$(cd "$REPO" && pwd -P)"; fi
# The build a Mac ran before its first switch by folder; set to the live build by resolve_live.
LEGACY="$APP_DIR/Infinitary.app"
LIVE="$LEGACY"
# Beside the app dir, never in it: on every start the run agent deletes each .app next to the
# recorded copy (retireStrays in src/core/helper/background.ts), so a kept bundle there would go.
if [[ -z "$SIDE_DIR" ]]; then SIDE_DIR="$(dirname "$APP_DIR")/app-side"; fi
if [[ -d "$SIDE_DIR" ]]; then SIDE_DIR="$(cd "$SIDE_DIR" && pwd -P)"; fi
SWITCH_DIR="$APP_DIR/.switch"
LIVE_LINK="$SWITCH_DIR/live"
UID_NUM="$(id -u)"
DOMAIN="gui/$UID_NUM"

# --- small readers ----------------------------------------------------------

# Prints a value only when plutil found the key: macOS 15 writes the missing-key error to standard
# output, where it would read as the value.
plist_get() {
  local v
  if v="$(plutil -extract "$2" raw -o - "$1" 2>/dev/null)"; then printf '%s\n' "$v"; fi
}

abs() { # an existing directory's physical path, without a trailing slash
  [[ -d "$1" ]] || return 1
  (cd "$1" && pwd -P)
}

# The bundle's own version: the fork build's self-map names the full one
# (0.8.19+20261218.1430); a bundle without it has only Info.plist's numeric core.
bundle_version() {
  local v=""
  [[ -f "$1/Contents/Resources/self-map.json" ]] && v="$(plist_get "$1/Contents/Resources/self-map.json" version)"
  [[ -n "$v" ]] || v="$(plist_get "$1/Contents/Info.plist" CFBundleShortVersionString)"
  [[ -n "$v" ]] || v="unknown"
  echo "$v" | tr -c 'A-Za-z0-9._+\n-' '_'
}

bundle_exe() { plist_get "$1/Contents/Info.plist" CFBundleExecutable; }

# A name no bundle has: Infinitary-<version>.app, then -2, -3 ... so nothing is overwritten.
free_name() { # free_name <version>
  local n="$SIDE_DIR/Infinitary-$1.app" i=2
  while [[ -e "$n" ]]; do n="$SIDE_DIR/Infinitary-$1-$i.app"; i=$((i + 1)); done
  echo "$n"
}

json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\t' '  '; }

# --- which build is live ----------------------------------------------------

# Every build's folder: each bundle directly in the app dir or the side folder.
kept_bundles() {
  local b
  for b in "$APP_DIR"/*.app "$SIDE_DIR"/*.app; do
    if [[ -d "$b" ]]; then abs "$b"; fi
  done
}

# The kept build a program is the main executable of; fails for any other program.
kept_bundle_of() { # kept_bundle_of <program>
  local b
  case "$1" in */Contents/MacOS/*) b="${1%/Contents/MacOS/*}" ;; *) return 1 ;; esac
  [[ "$b" == *.app ]] && b="$(abs "$b")" || return 1
  case "$(dirname "$b")" in "$APP_DIR" | "$SIDE_DIR") echo "$b" ;; *) return 1 ;; esac
}

agent_program() { # the program launchd starts a loaded job from; empty when not loaded
  "$LAUNCHCTL" print "$DOMAIN/$1" 2>/dev/null | sed -n 's/^[[:space:]]*program = //p' | head -1 || true
}

# launchd is asked first: the app's own update of a computer that runs work, and a window that
# starts the run itself, write a job's file without this script, so the link can be behind.
live_bundle() {
  local label prog b
  for label in "$RUN_LABEL" "$WORK_LABEL"; do
    prog="$(agent_program "$label")"
    if [[ -n "$prog" ]] && b="$(kept_bundle_of "$prog")"; then echo "$b"; return 0; fi
  done
  if [[ -L "$LIVE_LINK" ]] && b="$(abs "$LIVE_LINK")"; then echo "$b"; return 0; fi
  echo "$LEGACY"
}
resolve_live() { LIVE="$(live_bundle)"; }

# The link is replaced by a rename, so a reader never finds it missing. The system's own mv: -h
# keeps it from moving the new link into the folder the old one names, and another mv on the
# search path does not know it.
record_live() { # record_live <bundle>
  mkdir -p "$SWITCH_DIR"
  rm -f "$SWITCH_DIR/.live.$$"
  ln -s "$1" "$SWITCH_DIR/.live.$$" && /bin/mv -fh "$SWITCH_DIR/.live.$$" "$LIVE_LINK"
}

# --- processes --------------------------------------------------------------

# The window is the bundle's own executable with no words after it, or with --start-here; the agents carry "run" or "work run".
window_pids() {
  local exe
  exe="$1/Contents/MacOS/$(bundle_exe "$1")"
  ps -axo pid=,command= | awk -v e="$exe" '{ pid = $1; sub(/^ *[0-9]+ +/, ""); if ($0 == e || index($0, e " --start-here") == 1) print pid }'
}

# A window of any kept build: one left open from an older folder would start the run itself, from
# its own folder, once it saw the run stop.
all_window_pids() {
  local b
  while IFS= read -r b; do window_pids "$b"; done < <(kept_bundles)
}

# Every process whose command starts inside a build's folder is one of four kinds. All but "home" can
# outlive the agents, and none of those holds a switch back:
#   load      a load run or its supervisor, built to outlive the app (docs/heavy-runs.md); it goes on
#             running from that folder, which is why no switch renames it
#   reporter  Electron's crash reporter, alive as long as any program that inherited its crash port,
#             such as a server a task left running
#   cleanup   git's cleanup of a repository, started by the app in a group of its own or by git in a
#             session of its own, and every git under it (repack, pack-objects, prune ...)
#   home      anything else: the app's own programs
# The app's cleanup is told by the end of its command line, since the folder after its -C can hold
# spaces; a git that git starts has its command right after the program.
processes_of() { # processes_of <kind> <bundle>: pid and command of each
  ps -axo pid=,ppid=,command= | awk -v want="$1" -v b="$2/" '
    function inside(command) { return index(command, b) == 1 ? substr(command, length(b) + 1) : "" }
    function cleans(rest) {
      return rest ~ /^Contents\/Resources\/git\/[^\/]+\/bin\/git (.* )?(maintenance run|prune-packed)( --[^ ]+)*$/ \
        || rest ~ /^Contents\/Resources\/git\/[^\/]+\/libexec\/git-core\/git (maintenance|gc|repack|prune|prune-packed)( |$)/
    }
    function kind(pid, rest,   p) {
      if (rest ~ /^Contents\/Resources\/(.*\/)?infinitary-load-(supervisor|run)( |$)/) return "load"
      if (rest ~ /^Contents\/Frameworks\/Electron Framework\.framework\/(Versions\/[^\/]+\/)?Helpers\/chrome_crashpad_handler( |$)/) return "reporter"
      if (rest ~ /^Contents\/Resources\/git\//) for (p = pid; p in line; p = parent[p]) if (cleans(inside(line[p]))) return "cleanup"
      return "home"
    }
    { pid = $1; parent[pid] = $2; sub(/^ *[0-9]+ +[0-9]+ +/, ""); line[pid] = $0 }
    END { for (pid in line) if ((rest = inside(line[pid])) != "" && kind(pid, rest) == want) print pid "  " line[pid] }' | sort -n
}
home_pids() { processes_of home "$1"; } # home_pids <bundle>

duration_seconds() { # 90, 90s, 30m, 2h -> seconds; empty when not a duration
  case "$1" in
    *[!0-9smh]* | "") return 1 ;;
  esac
  local n="${1%[smh]}" u="${1: -1}"
  [[ "$n" =~ ^[0-9]+$ ]] || return 1
  case "$u" in m) echo $((n * 60)) ;; h) echo $((n * 3600)) ;; *) echo "$n" ;; esac
}

# Refuse when this shell descends from a process of any bundle in the app dir or the side folder.
in_app_tree() {
  local pid=$$ line ppid cmd
  while [[ "$pid" -gt 1 ]]; do
    line="$(ps -o ppid=,command= -p "$pid" 2>/dev/null || true)"
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -n "$line" ]] || return 1
    ppid="${line%% *}"
    cmd="${line#* }"
    if [[ "$cmd" == "$APP_DIR/"*.app/Contents/* || "$cmd" == "$SIDE_DIR/"*.app/Contents/* ]]; then return 0; fi
    [[ "$ppid" =~ ^[0-9]+$ ]] || return 1
    pid="$ppid"
  done
  return 1
}

# --- verifying a bundle -----------------------------------------------------

VERIFY_FAILS=0
bad() { echo "app-switch: FAIL  $1" >&2; VERIFY_FAILS=$((VERIFY_FAILS + 1)); }
good() { echo "app-switch: ok    $1"; }

verify_bundle() { # verify_bundle <bundle>: prints each finding, returns 1 on any fault
  local b="$1" plist version build exe fw helper hv hbuild hexe
  VERIFY_FAILS=0
  [[ -d "$b" ]] || { bad "$b is not a folder"; return 1; }
  plist="$b/Contents/Info.plist"
  if [[ ! -f "$plist" ]] || ! plutil -lint "$plist" >/dev/null 2>&1; then
    bad "Contents/Info.plist is missing or not a valid property list"
    return 1
  fi
  good "Info.plist is valid"
  version="$(plist_get "$plist" CFBundleShortVersionString)"
  build="$(plist_get "$plist" CFBundleVersion)"
  exe="$(bundle_exe "$b")"
  if [[ -z "$exe" || ! -x "$b/Contents/MacOS/$exe" ]]; then bad "main executable '${exe:-?}' is missing or not executable"; else good "main executable $exe"; fi
  if [[ -z "$version" || -z "$build" ]]; then bad "Info.plist names no version or build"; else good "version $version (build $build), build name $(bundle_version "$b")"; fi

  fw="$b/Contents/Frameworks/Electron Framework.framework"
  if [[ -x "$fw/Electron Framework" && -f "$fw/Resources/Info.plist" ]]; then
    good "Electron Framework $(plist_get "$fw/Resources/Info.plist" CFBundleVersion)"
  else
    bad "Electron Framework is missing or incomplete (the shape of a copy that stopped half way)"
  fi

  local helpers=0
  for helper in "$b/Contents/Frameworks/"*Helper*.app; do
    [[ -d "$helper" ]] || continue
    helpers=$((helpers + 1))
    hexe="$(plist_get "$helper/Contents/Info.plist" CFBundleExecutable)"
    hbuild="$(plist_get "$helper/Contents/Info.plist" CFBundleVersion)"
    hv="$(plist_get "$helper/Contents/Info.plist" CFBundleShortVersionString)"
    if [[ -z "$hexe" || ! -x "$helper/Contents/MacOS/$hexe" ]]; then
      bad "helper $(basename "$helper") has no executable"
    elif [[ "$hbuild" != "$build" ]]; then
      bad "helper $(basename "$helper") is version ${hbuild:-none}, the app is $build"
    else
      good "helper $(basename "$helper") ${hv:-$hbuild}"
    fi
  done
  [[ "$helpers" -gt 0 ]] || bad "no helper apps in Contents/Frameworks"

  if "$CODESIGN" --verify --deep --strict "$b" >/dev/null 2>&1; then good "codesign --verify --deep --strict"; else bad "codesign --verify --deep --strict refused the bundle"; fi
  if [[ -n "$VERIFY_CODESIGN" ]]; then
    # shellcheck disable=SC2086 # a command and its arguments
    if $VERIFY_CODESIGN "$b" >/dev/null 2>&1; then good "carries this Mac's local code identity"; else bad "does not carry this Mac's local code identity"; fi
  else
    # A helper that exits 0 without printing a result for the bundle ran nothing: that is a failure.
    local signed
    if signed="$(node "$REPO/scripts/verify-local-codesign.mjs" --packaged "$b" 2>&1)"; then
      if printf '%s\n' "$signed" | grep -q '^ok  '; then good "verify-local-codesign.mjs --packaged"; else bad "verify-local-codesign.mjs ran nothing: it printed no result for the bundle (is --repo $REPO a checkout?)"; fi
    else
      bad "does not carry this Mac's local code identity (verify-local-codesign.mjs --packaged failed)"
    fi
  fi
  [[ "$VERIFY_FAILS" -eq 0 ]]
}

# --- the saved-data statement ----------------------------------------------

FACTS_VERDICT=""
FACTS_SENTENCE=""
read_facts() { # read_facts <bundle>: sets FACTS_VERDICT and FACTS_SENTENCE
  local out
  if [[ -n "$FACTS" ]]; then
    # shellcheck disable=SC2086
    out="$($FACTS --bundle "$1" --live "$LIVE" --data-dir "$DATA_DIR" --repo "$REPO" 2>&1)" || out=""
  else
    out="$(node "$REPO/scripts/saved-data-facts.mjs" --bundle "$1" --live "$LIVE" --data-dir "$DATA_DIR" --repo "$REPO" 2>&1)" || out=""
  fi
  FACTS_VERDICT="$(printf '%s' "$out" | sed -n 's/.*"verdict":"\([a-z]*\)".*/\1/p' | head -1)"
  FACTS_SENTENCE="$(printf '%s' "$out" | sed -n 's/.*"sentence":"\(.*\)","target".*/\1/p' | head -1 | sed 's/\\"/"/g')"
  if [[ -z "$FACTS_VERDICT" ]]; then
    FACTS_VERDICT="unknown"
    FACTS_SENTENCE="The saved-data facts could not be read at all."
  fi
}

# --- launchd and the window -------------------------------------------------

RUN_PLIST=""
WORK_PLIST=""
WINDOW_WAS_OPEN=0

agent_file() { # the plist a loaded job came from; empty when not loaded
  "$LAUNCHCTL" print "$DOMAIN/$1" 2>/dev/null | sed -n 's/^[[:space:]]*path = //p' | head -1
}

# The folders the app is leaving: the build being switched from, and any other a stopped job ran from.
LEAVING=()
leave() { # leave <bundle>
  local b
  for b in ${LEAVING[@]+"${LEAVING[@]}"}; do [[ "$b" != "$1" ]] || return 0; done
  LEAVING+=("$1")
}

stop_agent() { # stop_agent <label> <var that receives the plist path>
  local file from
  file="$(agent_file "$1")"
  if [[ -z "$file" ]]; then say "agent $1 is not loaded; nothing to stop"; return 0; fi
  printf -v "$2" '%s' "$file"
  if from="$(kept_bundle_of "$(agent_program "$1")")"; then leave "$from"; fi
  "$LAUNCHCTL" bootout "$DOMAIN/$1" >/dev/null 2>&1 || true
  say "stopped agent $1"
}

# bootout before and bootstrap here load the job anew, so launchd holds no code requirement made
# from the build an earlier load found at the job's program (the pin a login leaves, FORK-1609).
start_agent() { # start_agent <label> <plist path>
  [[ -n "$2" ]] || return 0
  if "$LAUNCHCTL" bootstrap "$DOMAIN" "$2" >/dev/null 2>&1; then say "started agent $1"; else say "could NOT start agent $1 from $2"; return 1; fi
}

start_agents() { local rc=0; start_agent "$RUN_LABEL" "$RUN_PLIST" || rc=1; start_agent "$WORK_LABEL" "$WORK_PLIST" || rc=1; return $rc; }

open_window() { if [[ "$WINDOW_WAS_OPEN" -eq 1 ]]; then "$OPEN" "$1" >/dev/null 2>&1 && say "reopened the window" || say "could not reopen the window"; fi; }

wait_for() { # wait_for <seconds> <command...>: true once the command succeeds
  local limit=$(($(now) + $1))
  shift
  while ! "$@"; do
    [[ "$(now)" -lt "$limit" ]] || return 1
    sleep 0.5
  done
}

home_gone() { # true once the app's own programs have left every folder it is leaving
  local b
  for b in "${LEAVING[@]}"; do [[ -z "$(home_pids "$b")" ]] || return 1; done
}
no_window() { [[ -z "$(all_window_pids)" ]]; }

left_behind() { # left_behind <kind>: the pids of that kind in every folder the app is leaving
  local b
  for b in "${LEAVING[@]}"; do processes_of "$1" "$b"; done | awk '{ print $1 }'
}
no_reporter() { [[ -z "$(left_behind reporter)" ]]; }

# Run once the app's own programs are gone, when a crash reporter has no app left to report on.
# A git cleanup is let finish: a git stopped between making a ref's lock and noting it for removal
# leaves a lock that fails later cleanups (src/core/workspace/gitLeftOverLocks.ts), and git keeps
# the next build's cleanup of the same repository out while this one runs.
settle_leftovers() {
  local pid pids
  pids="$(left_behind reporter)"
  if [[ -n "$pids" ]]; then
    for pid in $pids; do kill -TERM "$pid" 2>/dev/null || true; done
    if ! wait_for 5 no_reporter; then for pid in $(left_behind reporter); do kill -KILL "$pid" 2>/dev/null || true; done; fi
    say "ended the crash reporter the app left running (pid ${pids//$'\n'/ })"
  fi
  pids="$(left_behind cleanup)"
  [[ -z "$pids" ]] || say "left the app's git cleanup to finish from its own folder (pid ${pids//$'\n'/ })"
}

quit_window() { # the window quits as any quit does: SIGTERM, which the app turns into its normal exit
  local pid
  if no_window; then say "window is not open"; return 0; fi
  WINDOW_WAS_OPEN=1
  for pid in $(all_window_pids); do kill -TERM "$pid" 2>/dev/null || true; done
  if wait_for "$QUIT_TIMEOUT" no_window; then say "window quit"; else
    # Still open: reopening it afterwards would make a second window.
    WINDOW_WAS_OPEN=0
    say "the window did not quit within ${QUIT_TIMEOUT}s"
    return 1
  fi
}

# The app's own programs must have left the build's folder before another build opens the data
# folder: two runs never share it. A load run in that folder is left running, and what else the
# agents left there is settled once they are gone.
stop_home() { # stop_home <bundle>
  local b
  LEAVING=("$1")
  quit_window || return 1
  stop_agent "$RUN_LABEL" RUN_PLIST
  stop_agent "$WORK_LABEL" WORK_PLIST
  if wait_for "$STOP_TIMEOUT" home_gone; then
    say "the app's own programs have left $(basename "$1")"
    settle_leftovers
    return 0
  fi
  say "still running from $(basename "$1") after ${STOP_TIMEOUT}s:"
  for b in "${LEAVING[@]}"; do home_pids "$b" | sed 's/^/  /' >&2; done
  return 1
}

# --- the jobs' files --------------------------------------------------------

# Every file that can start the run or the work job: the one each loaded job came from, the one
# launchd reads at login, and the run job's own in the data folder. One that is not loaded is
# pointed too, or the next login would start the build this switch left.
job_files() {
  local f
  {
    for f in "$RUN_PLIST" "$WORK_PLIST" "$HOME_DIR/Library/LaunchAgents/$RUN_LABEL.plist" \
      "$HOME_DIR/Library/LaunchAgents/$WORK_LABEL.plist" "$DATA_DIR/run-agent.plist"; do
      if [[ -n "$f" && -f "$f" ]]; then echo "$f"; fi
    done
  } | awk '!seen[$0]++'
}

job_program() { plist_get "$1" ProgramArguments.0; }

# The copy a put-back restores: the file as this run found it, kept in the run folder. It can hold
# environment values, so it is readable by this user alone and never printed.
saved_job() { echo "$RUN_DIR/jobs/$(printf '%s' "$1" | cksum | cut -d' ' -f1)-$(basename "$1")"; }

# Only the program changes: plutil rewrites the one entry, so the label, the arguments after it, the
# environment keys, the log and the keep-alive rule stay as the app wrote them. An array entry is
# removed and inserted, since plutil's -replace on an index inserts beside the old value.
point_job() { # point_job <plist> <bundle>
  local plist="$1" exe tmp keep
  exe="$2/Contents/MacOS/$(bundle_exe "$2")"
  kept_bundle_of "$(job_program "$plist")" >/dev/null || return 0
  keep="$(saved_job "$plist")"
  if [[ ! -e "$keep" ]]; then
    mkdir -p "$RUN_DIR/jobs"
    (umask 077; cp "$plist" "$keep") || return 1
  fi
  tmp="$(dirname "$plist")/.$(basename "$plist").app-switch-$$"
  cp -p "$plist" "$tmp" || return 1
  if plutil -remove ProgramArguments.0 "$tmp" >/dev/null 2>&1 \
    && plutil -insert ProgramArguments.0 -string "$exe" "$tmp" >/dev/null 2>&1 \
    && { [[ -z "$(plist_get "$tmp" Program)" ]] || plutil -replace Program -string "$exe" "$tmp" >/dev/null 2>&1; } \
    && plutil -lint "$tmp" >/dev/null 2>&1 && [[ "$(job_program "$tmp")" == "$exe" ]]; then
    mv -f "$tmp" "$plist"
  else
    rm -f "$tmp"
    return 1
  fi
}

point_jobs() { # point_jobs <bundle>: every job file starts the bundle's own executable
  local f
  while IFS= read -r f; do
    point_job "$f" "$1" || { say "could not write $f"; return 1; }
  done < <(job_files)
  record_live "$1" || { say "could not write $LIVE_LINK"; return 1; }
  POINTED="$1"
}

# Each file this run wrote goes back byte for byte, so a job that started from another folder than
# the rest returns to its own.
restore_jobs() { # restore_jobs <bundle the files named before>
  local f keep tmp rc=0
  while IFS= read -r f; do
    keep="$(saved_job "$f")"
    [[ -e "$keep" ]] || continue
    tmp="$(dirname "$f")/.$(basename "$f").app-switch-$$"
    if cp -p "$f" "$tmp" && cat "$keep" >"$tmp" && mv -f "$tmp" "$f"; then :; else rm -f "$tmp"; say "could not put back $f"; rc=1; fi
  done < <(job_files)
  [[ "$rc" -eq 0 ]] || return 1
  record_live "$1" || { say "could not write $LIVE_LINK"; return 1; }
  POINTED="$1"
}

# --- the result -------------------------------------------------------------

# Set when the script starts, which for the one-shot job is when the switch starts.
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RESULT_STATE="refused"
RESULT_REASON=""
RESULT_FROM=""
RESULT_TO=""
RESULT_FACTS=""
RESULT_REHEARSAL=""
RESULT_PROBE=""
RESULT_NOTE=""
RESULT_V1_NAME=""
RESULT_BACKUP=""
# The build the jobs' files name now: the live one until this run points them elsewhere.
POINTED=""
BACKUP_WANTED=0
BACKUP_FAILED=0

result_field() { sed -n "s/^  \"$2\": \"\(.*\)\",\$/\1/p" "$1/result.json"; } # result_field <run dir> <field>

# A failed run left v2 live only when v2 was started and gave no answer ("no: ...") and then could
# not be switched back; every other failed run leaves v1 live and records "not tried". A record
# from before switches went by folder reads the same way: its replacedBundle is the side-folder
# name v1 was renamed to, which is the folder that build still has.
left_new_live() { # left_new_live <run dir>
  case "$(result_field "$1" state)" in
    switched) return 0 ;;
    failed) [[ "$(result_field "$1" answered)" == no:* ]] ;;
    *) return 1 ;;
  esac
}

# The newest run that left its new bundle live, read from the runs' own records: an earlier version
# of this script, which another checkout may still run, never moved last-switched for a failed one.
last_swap() {
  local dir at newest="" found=""
  for dir in "$SWITCH_DIR"/*/; do
    dir="${dir%/}"
    if [[ ! -f "$dir/result.json" ]] || ! left_new_live "$dir"; then continue; fi
    at="$(result_field "$dir" finishedAt)"
    if [[ "$at" > "$newest" ]]; then newest="$at"; found="$dir"; fi
  done
  echo "$found"
}

# The newest run that started (it has a log) and has no result, unless it last acted before <since>.
# Its log's last write stands in for the finish it never recorded; the time in its folder's name is
# local, so it repeats an hour when the clocks go back.
last_unrecorded() { # last_unrecorded <since, in finishedAt's form>
  local dir at newest="$1" found=""
  for dir in "$SWITCH_DIR"/*/; do
    dir="${dir%/}"
    if [[ ! -f "$dir/switch.log" || -f "$dir/result.json" ]]; then continue; fi
    at="$(TZ=UTC /usr/bin/stat -f %Sm -t %Y-%m-%dT%H:%M:%SZ "$dir/switch.log")"
    if [[ ! "$at" < "$newest" ]]; then newest="$at"; found="$dir"; fi
  done
  echo "$found"
}

# A switch still under way has no result either. The lock alone misses a job that is still verifying
# its bundle, which it does before it takes the lock; that job's command line names its run folder.
still_running() { # still_running <run dir>
  local pid
  pid="$(cat "$SWITCH_DIR/lock/pid" 2>/dev/null || true)"
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then return 0; fi
  [[ -n "$(ps -axo command= | awk -v c="/bin/bash $1/app-switch.sh " 'index($0, c) == 1')" ]]
}

# An older record would name the build some earlier switch replaced, so nothing is guessed from it.
refuse_unrecorded() { # refuse_unrecorded <run dir>
  local moved
  if still_running "$1"; then fail "a switch is still running ($1 has no result yet); run rollback again once it has ended" 2; fi
  # "renamed:" is what a switch from before they went by folder logged.
  moved="$(sed -n -e 's/^app-switch: pointed: //p' -e 's/^app-switch: renamed: //p' "$1/switch.log" | tail -1)"
  fail "the switch in $1 was cut off before it wrote its result, so the build it replaced, if any, is not recorded, and rollback never guesses it from an older switch; ${moved:+its log last says: $moved; }go back by name instead, from outside the app, with: scripts/app-switch.sh switch '$SIDE_DIR/<build>.app' --force; a kept fix that build lacks refuses it, so take that fix off first with: scripts/app-switch.sh fix remove <name>" 1
}

write_result() { # write_result <state> <reason>
  RESULT_STATE="$1"
  RESULT_REASON="$2"
  [[ -n "$RUN_DIR" ]] || return 0
  mkdir -p "$RUN_DIR"
  {
    printf '{\n'
    printf '  "state": "%s",\n' "$RESULT_STATE"
    printf '  "reason": "%s",\n' "$(json_escape "$RESULT_REASON")"
    printf '  "startedAt": "%s",\n' "$STARTED_AT"
    printf '  "finishedAt": "%s",\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf '  "liveBundle": "%s",\n' "$(json_escape "${POINTED:-$LIVE}")"
    printf '  "from": "%s",\n' "$(json_escape "$RESULT_FROM")"
    printf '  "to": "%s",\n' "$(json_escape "$RESULT_TO")"
    printf '  "replacedBundle": "%s",\n' "$(json_escape "$RESULT_V1_NAME")"
    printf '  "dataBackup": "%s",\n' "$(json_escape "$RESULT_BACKUP")"
    printf '  "windowWasOpen": %s,\n' "$([[ "$WINDOW_WAS_OPEN" -eq 1 ]] && echo true || echo false)"
    printf '  "savedData": "%s",\n' "$(json_escape "$RESULT_FACTS")"
    printf '  "dataRehearsal": "%s",\n' "$(json_escape "$RESULT_REHEARSAL")"
    printf '  "answered": "%s",\n' "$(json_escape "$RESULT_PROBE")"
    printf '  "note": "%s",\n' "$(json_escape "$RESULT_NOTE")"
    printf '  "log": "%s"\n' "$(json_escape "$RUN_DIR/switch.log")"
    printf '}\n'
  } >"$RUN_DIR/result.json.tmp"
  mv "$RUN_DIR/result.json.tmp" "$RUN_DIR/result.json"
  mkdir -p "$SWITCH_DIR"
  ln -sfn "$RUN_DIR" "$SWITCH_DIR/last"
  # A run that bounced the app counts for --min-gap; one that was refused before touching it does not.
  if [[ "$RESULT_STATE" != "refused" ]]; then touch "$SWITCH_DIR/last-finished"; fi
  # Here only for an earlier version of this script, whose rollback follows this link.
  if left_new_live "$RUN_DIR"; then ln -sfn "$RUN_DIR" "$SWITCH_DIR/last-switched"; fi
}

finish() { # finish <state> <exit code> <reason>
  write_result "$1" "$3"
  say "result: $1 - $3"
  [[ -z "$RUN_DIR" ]] || say "result file: $RUN_DIR/result.json"
  # A detached run unloads its own launchd job as its last act, after the result is written and
  # the lock is gone: the unload ends this process, so nothing may follow it.
  if [[ "$FOREGROUND" -eq 1 && -n "$JOB_LABEL" ]]; then
    if [[ "$(cat "$SWITCH_DIR/lock/pid" 2>/dev/null || true)" == "$$" ]]; then rm -rf "$SWITCH_DIR/lock"; fi
    "$LAUNCHCTL" bootout "$DOMAIN/$JOB_LABEL" >/dev/null 2>&1 || true
  fi
  exit "$2"
}

# --- the hold and the fixes the Mac keeps ----------------------------------

# The clock the hold reads: the real one, or --now's epoch moving on from this start.
STARTED_EPOCH="$(now)"
clock() { if [[ -n "$NOW_BASE" ]]; then echo $((NOW_BASE + $(now) - STARTED_EPOCH)); else now; fi; }

# The hold plus the 5 minutes before it must leave part of the day free, or it would wrap onto itself.
hold_hours_ok() { # hold_hours_ok <from HH:MM> <to HH:MM>
  [[ $((($(hm_seconds "$2") - $(hm_seconds "$1") + 86400) % 86400 + 300)) -lt 86400 ]]
}
valid_hm() { [[ "$1" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]]; }
hm_seconds() { echo $((10#${1:0:2} * 3600 + 10#${1:3:2} * 60)); }
hold_file_value() { sed -n "s/^$1=//p" "$SWITCH_DIR/hold" | head -1; }

# Sets HOLD_LEFT to the seconds until the hold ends and returns 0 while the clock is inside the hold
# or in the 5 minutes before it. A hold file that cannot be read refuses rather than lets a switch by.
HOLD_FROM="" HOLD_TO="" HOLD_ZONE="" HOLD_LEFT=0
hold_active() {
  [[ -f "$SWITCH_DIR/hold" ]] || return 1
  HOLD_FROM="$(hold_file_value from)"; HOLD_TO="$(hold_file_value to)"; HOLD_ZONE="$(hold_file_value zone)"
  if ! valid_hm "$HOLD_FROM" || ! valid_hm "$HOLD_TO" || ! hold_hours_ok "$HOLD_FROM" "$HOLD_TO" || [[ -z "$HOLD_ZONE" || ! -f "/usr/share/zoneinfo/$HOLD_ZONE" ]]; then
    fail "the hold file $SWITCH_DIR/hold cannot be read (from '$HOLD_FROM', to '$HOLD_TO', zone '$HOLD_ZONE'); set it again with: scripts/app-switch.sh hold set <from> <to> <zone>" 2
  fi
  local hms s from to guard
  hms="$(TZ="$HOLD_ZONE" /bin/date -r "$(clock)" +%H:%M:%S)"
  s=$((10#${hms:0:2} * 3600 + 10#${hms:3:2} * 60 + 10#${hms:6:2}))
  from="$(hm_seconds "$HOLD_FROM")"; to="$(hm_seconds "$HOLD_TO")"
  guard=$(((from - 300 + 86400) % 86400))
  if [[ $(((s - guard + 86400) % 86400)) -ge $(((to - guard + 86400) % 86400)) ]]; then
    return 1
  fi
  HOLD_LEFT=$(((to - s + 86400) % 86400))
}

# No switch or rollback starts in the hold: the shell that asks refuses it (or, with --wait-hold, leaves
# the wait to the job), and the job reads it again before it stops anything. The switch back inside a
# running switch never comes here.
enforce_hold() {
  local told=0
  while hold_active; do
    if [[ "$WAIT_HOLD" -eq 0 ]]; then
      fail "refusing: the hold is $HOLD_FROM to $HOLD_TO $HOLD_ZONE, and a switch does not start from 5 minutes before it until it ends (${HOLD_LEFT}s from now); --wait-hold waits for its end and then starts, and --force never skips the hold" 2
    fi
    if [[ "$told" -eq 0 ]]; then say "waiting for the hold to end ($HOLD_FROM to $HOLD_TO $HOLD_ZONE, ${HOLD_LEFT}s from now)"; told=1; fi
    local nap=$HOLD_LEFT
    [[ "$nap" -le 300 ]] || nap=300
    sleep "$nap"
  done
  [[ "$told" -eq 0 ]] || say "the hold has ended"
}

FIXES_FILE_NAME="fixes"
# No dot or other pattern character: the name is matched in the file with grep and sed.
valid_fix_name() { [[ "$1" =~ ^[A-Za-z0-9_-]+$ ]]; }
bundle_commit() { [[ -f "$1/Contents/Resources/self-map.json" ]] && plist_get "$1/Contents/Resources/self-map.json" commit || true; }

# Sets LACKING to the kept fixes (names) whose commits the bundle's commit descends from none of, and
# LACK_WHY when that cannot be told: the bundle names no commit, or the checkout does not know it.
LACKING="" LACK_WHY=""
fixes_lacking() { # fixes_lacking <bundle>
  LACKING="" LACK_WHY=""
  [[ -s "$SWITCH_DIR/$FIXES_FILE_NAME" ]] || return 0
  local commit line name rest c ok
  commit="$(bundle_commit "$1")"
  if [[ -z "$commit" ]]; then LACK_WHY="$(basename "$1") names no source commit in Resources/self-map.json"; return 0; fi
  if ! git -C "$REPO" cat-file -e "$commit^{commit}" 2>/dev/null; then
    LACK_WHY="the checkout $REPO does not know commit $commit of $(basename "$1"); fetch it there first"
    return 0
  fi
  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    name="${line%%:*}"; rest="${line#*:}"; ok=0
    for c in $rest; do
      git -C "$REPO" cat-file -e "$c^{commit}" 2>/dev/null || continue
      if git -C "$REPO" merge-base --is-ancestor "$c" "$commit" 2>/dev/null; then ok=1; break; fi
    done
    [[ "$ok" -eq 1 ]] || LACKING="${LACKING:+$LACKING, }$name"
  done <"$SWITCH_DIR/$FIXES_FILE_NAME"
}

cmd_hold() {
  local verb="${POS[0]:-}"
  case "$verb" in
    set)
      local from="${POS[1]:-}" to="${POS[2]:-}" zone="${POS[3]:-}"
      valid_hm "$from" && valid_hm "$to" || fail "hold set needs two hours as HH:MM (00:00 to 23:59), not '$from' and '$to'" 2
      [[ "$from" != "$to" ]] || fail "the hold's two hours are the same" 2
      hold_hours_ok "$from" "$to" || fail "the hold $from to $to leaves less than 5 minutes of the day free, and a hold starts being kept 5 minutes before it" 2
      [[ -n "$zone" && "$zone" != *..* && -f "/usr/share/zoneinfo/$zone" ]] || fail "'$zone' is not a time zone this Mac knows (America/Los_Angeles, for one)" 2
      mkdir -p "$SWITCH_DIR"
      printf 'from=%s\nto=%s\nzone=%s\n' "$from" "$to" "$zone" >"$SWITCH_DIR/hold.tmp"
      mv "$SWITCH_DIR/hold.tmp" "$SWITCH_DIR/hold"
      say "hold set: $from to $to $zone; no switch starts from 5 minutes before it until it ends"
      ;;
    show)
      if [[ -f "$SWITCH_DIR/hold" ]]; then
        say "hold: $(hold_file_value from) to $(hold_file_value to) $(hold_file_value zone)"
      else
        say "no hold: a switch may start at any hour"
      fi
      ;;
    clear) rm -f "$SWITCH_DIR/hold"; say "no hold: a switch may start at any hour" ;;
    *) fail "hold needs set <from> <to> <zone>, show or clear" 2 ;;
  esac
}

cmd_fix() {
  local verb="${POS[0]:-}" name="${POS[1]:-}" file="$SWITCH_DIR/$FIXES_FILE_NAME" line c commits=""
  case "$verb" in
    add)
      valid_fix_name "$name" || fail "fix add needs a name of letters, digits, dashes and underscores, not '$name'" 2
      [[ "${#POS[@]}" -ge 3 ]] || fail "fix add <name> <commit>... needs at least one commit" 2
      for c in "${POS[@]:2}"; do
        [[ "$c" =~ ^[0-9a-f]{7,40}$ ]] || fail "'$c' is not a commit id (7 to 40 lowercase hex digits)" 2
      done
      mkdir -p "$SWITCH_DIR"
      [[ ! -f "$file" ]] || commits="$(sed -n "s/^$name: //p" "$file" | head -1)"
      for c in "${POS[@]:2}"; do [[ " $commits " == *" $c "* ]] || commits="${commits:+$commits }$c"; done
      { [[ ! -f "$file" ]] || grep -v "^$name: " "$file" || true; echo "$name: $commits"; } >"$file.tmp"
      mv "$file.tmp" "$file"
      say "kept fix $name: $commits"
      ;;
    remove)
      valid_fix_name "$name" || fail "fix remove needs the name of a kept fix, not '$name'" 2
      [[ -f "$file" ]] && grep -q "^$name: " "$file" || fail "no kept fix named '$name'" 1
      { grep -v "^$name: " "$file" || true; } >"$file.tmp"
      mv "$file.tmp" "$file"
      say "removed kept fix $name; a later build no longer has to carry it"
      ;;
    list)
      if [[ -s "$file" ]]; then say "fixes this Mac keeps:"; cat "$file"; else say "no fixes kept: any build may switch in"; fi
      ;;
    *) fail "fix needs add <name> <commit>..., remove <name> or list" 2 ;;
  esac
}

# --- the switch itself ------------------------------------------------------

probe_once() { # probe_once <bundle>
  if [[ -n "$PROBE" ]]; then APP_SWITCH_LIVE="$1" bash -c "$PROBE" >/dev/null 2>&1; return; fi
  "$1/Contents/MacOS/$(bundle_exe "$1")" status --json 2>/dev/null | grep -q '"running":true'
}

# Two answers in a row, an interval apart, inside the time allowed: a run that
# starts and dies at once answers once.
answers() { # answers <bundle>
  local limit=$(($(now) + ANSWER_TIMEOUT)) streak=0
  while [[ "$(now)" -lt "$limit" ]]; do
    if probe_once "$1"; then streak=$((streak + 1)); else streak=0; fi
    [[ "$streak" -ge 2 ]] && return 0
    sleep "$PROBE_INTERVAL"
  done
  return 1
}

# Before a switch whose saved-data verdict is "changes", with the app stopped so no write is half
# done, copy what the new bundle may migrate: the database with its write-ahead log, the knowledge
# folder and the format marker. Restoring the copy is the person's step.
# A clone (cp -c) shares blocks, so a database of hundreds of megabytes copies in milliseconds
# (privateCopy in src/core/storage/privateCopy.ts); a volume that cannot clone gets a full copy.
backup_data() {
  local dest="$RUN_DIR/data-backup" f
  mkdir -p "$dest" || return 1
  for f in firstmate.db firstmate.db-wal firstmate.db-shm saved-data-format.json; do
    if [[ -e "$DATA_DIR/$f" ]]; then cp -cp "$DATA_DIR/$f" "$dest/$f" 2>/dev/null || cp -p "$DATA_DIR/$f" "$dest/$f" || return 1; fi
  done
  if [[ -d "$DATA_DIR/knowledge" ]]; then
    cp -cRp "$DATA_DIR/knowledge" "$dest/knowledge" 2>/dev/null || { rm -rf "$dest/knowledge"; cp -Rp "$DATA_DIR/knowledge" "$dest/knowledge" || return 1; }
  fi
  RESULT_BACKUP="$dest"
  say "copied the database, knowledge folder and format marker to $dest"
}

# One switch: stop the app in <from>, write <to> into the jobs' files, start what ran before.
# Returns 0 only when everything it stopped runs again from <to> and it answers; 2 when nothing was
# pointed anywhere and <from> was started again; 1 when the jobs name <to>, which did not start or
# answer. With "back" as a third word it is the return of a switch that did not answer: the files
# go back as this run found them.
switch_once() { # switch_once <from> <to> [back]
  local from="$1" to="$2" back="${3:-}"
  if ! stop_home "$from"; then
    say "could not stop everything; putting back what was stopped, no job's file was written"
    restore_old "$from"
    return 2
  fi
  if [[ "$BACKUP_WANTED" -eq 1 ]]; then
    BACKUP_WANTED=0
    if ! backup_data; then
      BACKUP_FAILED=1
      say "could not copy the saved data; no job's file was written, putting back what was stopped"
      restore_old "$from"
      return 2
    fi
  fi
  if [[ -n "$back" ]]; then
    if ! restore_jobs "$to"; then
      say "a job's file could not be put back; the jobs still start from $(basename "$from")"
      restore_old "$from"
      return 2
    fi
  elif ! point_jobs "$to"; then
    say "a job's file could not be written; putting every file back as it was"
    restore_jobs "$from" || true
    restore_old "$from"
    return 2
  fi
  say "pointed: the jobs now start from $(basename "$to") ($(bundle_version "$to")); $(basename "$from") is the build that ran and stays in its folder"
  # Agents first, the window only once they answer: a window opened while the run agent still
  # starts takes over the home and leaves the run agent unloaded. A failed start is a failed switch.
  start_agents || { say "an agent did not start from $(basename "$to")"; return 1; }
  answers "$to" || return 1
  open_window "$to"
}

# Put back what a refused step stopped: agents, then the window once they answer. Never touches data.
restore_old() { # restore_old <bundle the jobs still start from>
  if ! start_agents; then RESULT_NOTE="An agent could not be started again after the refused step; start it by hand."; return 0; fi
  answers "$1" && open_window "$1" || true
}

# The new bundle's own code opens and migrates a private copy of the record while everything still
# runs (scripts/fork_data-rehearsal.sh). The copy lives in the run folder, on the data's own volume
# so it is a clone, and is gone when this returns. A bundle that cannot ends the run refused.
# The helper is the one beside this script: the one-shot job carries its own copy of both, so a
# checkout that moves while the job waits out the hold changes neither.
rehearse_data() { # rehearse_data <bundle>
  local helper rc=0
  helper="$(dirname "$SCRIPT")/fork_data-rehearsal.sh"
  if [[ ! -f "$helper" ]]; then
    RESULT_REHEARSAL="could not be made: fork_data-rehearsal.sh is not beside $SCRIPT"
  else
    RESULT_REHEARSAL="$(bash "$helper" --bundle "$1" --data-dir "$DATA_DIR" --scratch "$RUN_DIR/data-rehearsal" --timeout "$REHEARSE_TIMEOUT")" || rc=$?
  fi
  say "data rehearsal: $RESULT_REHEARSAL"
  # 3: the bundle was built before the rehearsal existed, which a rollback's target can be.
  if [[ -f "$helper" && ( "$rc" -eq 0 || "$rc" -eq 3 ) ]]; then return 0; fi
  RESULT_PROBE="not tried"
  finish refused 2 "the data rehearsal of $(basename "$1") $RESULT_REHEARSAL; nothing was stopped"
}

engine() { # the switch, in this process
  local target="$1" from="$LIVE" v1_version v2_version lock
  RESULT_FROM="$from"
  RESULT_TO="$target"
  POINTED="$from"
  if in_app_tree; then
    finish refused 2 "this shell runs inside the app's own process tree, and the switch stops that tree; run it with --detach, or from a Terminal outside the app"
  fi
  mkdir -p "$SWITCH_DIR"
  lock="$SWITCH_DIR/lock"
  if ! mkdir "$lock" 2>/dev/null; then
    if kill -0 "$(cat "$lock/pid" 2>/dev/null || echo 0)" 2>/dev/null; then finish refused 2 "another switch is running (pid $(cat "$lock/pid"))"; fi
    rm -rf "$lock"
    mkdir "$lock"
  fi
  echo $$ >"$lock/pid"
  trap 'rm -rf "$SWITCH_DIR/lock"' EXIT

  # The shell that asked read the hold already; with --wait-hold the wait is here, hours after it.
  enforce_hold

  rehearse_data "$target"

  v1_version="$(bundle_version "$from")"
  v2_version="$(bundle_version "$target")"
  RESULT_V1_NAME="$from"
  say "switching: $(basename "$from") ($v1_version) -> $(basename "$target") ($v2_version)"
  say "the replaced build stays in its folder, $from"

  local rc=0
  if [[ "$FACTS_VERDICT" == "changes" ]]; then BACKUP_WANTED=1; fi
  switch_once "$from" "$target" || rc=$?
  if [[ "$rc" -eq 0 ]]; then
    RESULT_PROBE="yes: v2 answered twice within ${ANSWER_TIMEOUT}s"
    finish switched 0 "the jobs now start from $(basename "$target") ($v2_version); $(basename "$from") ($v1_version) is the build it replaced"
  fi
  if [[ "$rc" -eq 2 && "$BACKUP_FAILED" -eq 1 ]]; then
    RESULT_PROBE="not tried"
    finish failed 1 "the saved data could not be copied before the switch (see the log); no job's file was written, and the old agents were started again"
  fi
  if [[ "$rc" -eq 2 ]]; then
    RESULT_PROBE="not tried"
    finish failed 1 "the switch could not stop the app's own programs in the old build's folder, or could not write a job's file; the jobs start from $(basename "$from") as before, and the old agents were started again"
  fi

  # v2 did not answer in time: the same switch the other way, once.
  RESULT_PROBE="no: v2 did not answer within ${ANSWER_TIMEOUT}s"
  say "v2 did not answer within ${ANSWER_TIMEOUT}s; switching back"
  rc=0
  switch_once "$target" "$from" back || rc=$?
  if [[ "$rc" -eq 2 ]]; then
    RESULT_NOTE="The new build may still be running."
    finish failed 1 "the new build ($v2_version) did not answer within ${ANSWER_TIMEOUT}s and the switch back could not stop it or write a job's file: the jobs still start from $(basename "$target") ($v2_version), which did not answer; $(basename "$from") ($v1_version) stays in its folder; look at its logs, or switch back by hand from outside the app: first end by process id what still runs from $(basename "$target") (this run's log lists what did not stop), but leave the run and work agents loaded, since launchd restarts them and the command stops them itself; then run, which is exempt from the fixes this Mac keeps and names the one that goes away: scripts/app-switch.sh rollback"
  fi
  if [[ "$rc" -eq 0 ]]; then
    RESULT_NOTE="v1 answers again."
  else
    RESULT_NOTE="The jobs start from $(basename "$from") again, but it did not answer within ${ANSWER_TIMEOUT}s either; look at the data folder (the saved-data statement) and the agents' logs.${RESULT_BACKUP:+ A copy of the saved data from before the switch is at $RESULT_BACKUP.}"
  fi
  FACTS_VERDICT=""
  read_facts "$from"
  if [[ "$FACTS_VERDICT" == "refuses" ]]; then
    RESULT_NOTE="$RESULT_NOTE v1 REFUSES the saved data now: v2 changed it before it stopped answering."
    if [[ -n "$RESULT_BACKUP" ]]; then
      RESULT_NOTE="$RESULT_NOTE Restore the copy at $RESULT_BACKUP, taken before the switch, by the steps in docs/rebuild.md, \"Restoring the copy\"."
    else
      RESULT_NOTE="$RESULT_NOTE No copy of the saved data was taken (its format was not known to change); the data folder holds the only version."
    fi
  fi
  finish rolled-back 3 "v2 did not answer within ${ANSWER_TIMEOUT}s and the switch was reversed: the jobs start from $(basename "$from") ($v1_version) again and v2 stays in $(basename "$target")"
}

# --- the launchd job for --detach -------------------------------------------

detach() { # detach <bundle>: start the engine as its own one-shot launchd job
  local target="$1" run_dir plist label copy arg
  run_dir="$SWITCH_DIR/$(stamp)-$$"
  DETACHED_RUN_DIR="$run_dir"
  DETACHED_LABEL=""
  mkdir -p "$run_dir"
  copy="$run_dir/app-switch.sh"
  cp "$SCRIPT" "$copy"
  chmod 700 "$copy"
  # Its helper goes with it; a job without one refuses, naming it.
  cp "$(dirname "$SCRIPT")/fork_data-rehearsal.sh" "$run_dir/fork_data-rehearsal.sh" 2>/dev/null || true
  label="${JOB_LABEL:-com.getinfinitary.infinitary.app-switch.$(basename "$run_dir")}"
  plist="$run_dir/job.plist"
  DETACHED_LABEL="$label"
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
    echo '<plist version="1.0"><dict>'
    echo "<key>Label</key><string>$(xml_escape "$label")</string>"
    echo '<key>ProgramArguments</key><array>'
    echo "<string>/bin/bash</string><string>$(xml_escape "$copy")</string><string>switch</string><string>$(xml_escape "$target")</string><string>--foreground</string><string>--run-dir</string><string>$(xml_escape "$run_dir")</string><string>--job-label</string><string>$(xml_escape "$label")</string>"
    for arg in --app-dir "$APP_DIR" --side-dir "$SIDE_DIR" --data-dir "$DATA_DIR" --repo "$REPO" --run-label "$RUN_LABEL" --work-label "$WORK_LABEL" \
      --launchctl "$LAUNCHCTL" --open "$OPEN" --codesign "$CODESIGN" --answer-timeout "$ANSWER_TIMEOUT" --probe-interval "$PROBE_INTERVAL" \
      --quit-timeout "$QUIT_TIMEOUT" --stop-timeout "$STOP_TIMEOUT" --rehearse-timeout "$REHEARSE_TIMEOUT"; do echo "<string>$(xml_escape "$arg")</string>"; done
    [[ -z "$VERIFY_CODESIGN" ]] || echo "<string>--verify-codesign</string><string>$(xml_escape "$VERIFY_CODESIGN")</string>"
    [[ -z "$FACTS" ]] || echo "<string>--facts</string><string>$(xml_escape "$FACTS")</string>"
    [[ -z "$PROBE" ]] || echo "<string>--probe</string><string>$(xml_escape "$PROBE")</string>"
    [[ "$ACCEPT_UNKNOWN" -eq 0 ]] || echo "<string>--accept-unknown-format</string>"
    [[ "$WAIT_HOLD" -eq 0 ]] || echo "<string>--wait-hold</string>"
    [[ -z "$NOW_BASE" ]] || echo "<string>--now</string><string>$(clock)</string>"
    # The job runs as a switch; a rollback's job stays exempt from the kept fixes.
    [[ "$COMMAND" != "rollback" ]] || echo "<string>--as-rollback</string>"
    echo '</array>'
    echo '<key>RunAtLoad</key><true/>'
    echo "<key>EnvironmentVariables</key><dict><key>PATH</key><string>$(xml_escape "$PATH")</string><key>HOME</key><string>$(xml_escape "$HOME_DIR")</string></dict>"
    echo "<key>StandardOutPath</key><string>$(xml_escape "$run_dir/switch.log")</string>"
    echo "<key>StandardErrorPath</key><string>$(xml_escape "$run_dir/switch.log")</string>"
    echo '</dict></plist>'
  } >"$plist"
  plutil -lint "$plist" >/dev/null || fail "could not write a valid job file at $plist"
  "$LAUNCHCTL" bootstrap "$DOMAIN" "$plist" || fail "launchd would not start the job $label ($plist)"
  say "detached: the switch runs as launchd job $label"
  say "log:    $run_dir/switch.log"
  say "result: $run_dir/result.json (appears when it ends; read it with: scripts/app-switch.sh status)"
  say "the job unloads itself when it ends; if it is stuck, remove it with: launchctl bootout $DOMAIN/$label"
}

xml_escape() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

# --- commands ---------------------------------------------------------------

need_bundle() {
  [[ -n "$BUNDLE_ARG" ]] || fail "$COMMAND needs a bundle: scripts/app-switch.sh $COMMAND <bundle.app>" 2
  [[ -d "$BUNDLE_ARG" ]] || fail "$BUNDLE_ARG is not a folder" 2
}

cmd_install() {
  need_bundle
  local src version dest incoming
  src="$(abs "$BUNDLE_ARG")"
  mkdir -p "$SIDE_DIR"
  SIDE_DIR="$(cd "$SIDE_DIR" && pwd -P)"
  resolve_live
  [[ "$src" != "$LIVE" ]] || fail "$src is the running bundle itself; nothing is ever copied onto it" 2
  [[ "$src" != "$SIDE_DIR"/Infinitary-*.app ]] || fail "$src is already installed in $SIDE_DIR" 2
  # A source that is a partial copy is refused before anything is written beside v1.
  say "checking the source first"
  verify_bundle "$src" || fail "the source bundle did not verify; nothing was installed" 1
  version="$(bundle_version "$src")"
  dest="$(free_name "$version")"
  incoming="$SIDE_DIR/.$(basename "$dest").incoming-$(stamp)"
  say "copying $src -> $incoming (hidden until complete)"
  if command -v ditto >/dev/null 2>&1; then ditto "$src" "$incoming"; else cp -Rp "$src" "$incoming"; fi
  if ! verify_bundle "$incoming"; then
    fail "the copy did not verify; it stays at $incoming, never as a bundle, and Infinitary.app was not touched" 1
  fi
  mv "$incoming" "$dest"
  say "installed $dest; nothing in $APP_DIR was written"
  read_facts "$dest"
  say "saved data: $FACTS_SENTENCE"
  say "next: scripts/app-switch.sh switch '$dest' --detach"
}

cmd_verify() {
  need_bundle
  verify_bundle "$(abs "$BUNDLE_ARG")" || fail "the bundle did not verify" 1
  say "verified"
}

cmd_facts() {
  need_bundle
  resolve_live
  read_facts "$(abs "$BUNDLE_ARG")"
  say "saved data ($FACTS_VERDICT): $FACTS_SENTENCE"
  [[ "$FACTS_VERDICT" == "same" || "$FACTS_VERDICT" == "changes" ]]
}

cmd_live() { # the folder alone on standard output, for a script to read
  resolve_live
  [[ -d "$LIVE" ]] || fail "no build at $LIVE, the folder the jobs would start from" 1
  echo "$LIVE"
}

cmd_status() {
  local dir
  dir="$(readlink "$SWITCH_DIR/last" 2>/dev/null || true)"
  [[ -n "$dir" && -f "$dir/result.json" ]] || fail "no switch result in $SWITCH_DIR" 1
  say "last switch: $dir"
  cat "$dir/result.json"
}

# Every loaded agent must start from a build kept in the app dir or the side folder: one that
# starts another program has a file this script does not write, so the switch would leave it on
# that program.
check_agent_programs() {
  local label prog
  for label in "$RUN_LABEL" "$WORK_LABEL"; do
    [[ -n "$(agent_file "$label")" ]] || continue
    prog="$(agent_program "$label")"
    kept_bundle_of "$prog" >/dev/null || fail "agent $label runs ${prog:-an unknown program}, not the main program of a build in $APP_DIR or $SIDE_DIR; this script only switches between the builds kept there" 1
  done
}

job_ended() { ! "$LAUNCHCTL" print "$DOMAIN/$1" >/dev/null 2>&1; } # job_ended <label>

# Follow the one-shot job's log until its result file appears, then print it and exit with its code.
follow_job() { # follow_job <run dir> <label>
  local dir="$1" label="$2" shown=0 total waited=0 limit state
  limit=$((ANSWER_TIMEOUT * 2 + QUIT_TIMEOUT + STOP_TIMEOUT * 2 + REHEARSE_TIMEOUT + 120))
  [[ "$WAIT_HOLD" -eq 0 ]] || limit=$((limit + 86400))
  while [[ ! -f "$dir/result.json" ]]; do
    if [[ -f "$dir/switch.log" ]]; then
      total="$(wc -l <"$dir/switch.log" | tr -d ' ')"
      if [[ "$total" -gt "$shown" ]]; then tail -n +"$((shown + 1))" "$dir/switch.log"; shown="$total"; fi
    fi
    if ! "$LAUNCHCTL" print "$DOMAIN/$label" >/dev/null 2>&1 && [[ ! -f "$dir/result.json" ]]; then
      sleep 1
      [[ -f "$dir/result.json" ]] || fail "the job $label is gone and wrote no result; read $dir/switch.log" 1
    fi
    [[ "$waited" -lt "$limit" ]] || fail "no result after ${limit}s; the job $label may still be running; read $dir/switch.log" 1
    sleep 1
    waited=$((waited + 1))
  done
  # The job writes its result before it lets go of the lock and unloads itself: a command run right
  # after this one, such as the rollback a failed switch names, would be refused for that lock.
  wait_for 10 job_ended "$label" || say "the job $label has not unloaded itself yet"
  if [[ -f "$dir/switch.log" ]]; then
    total="$(wc -l <"$dir/switch.log" | tr -d ' ')"
    [[ "$total" -le "$shown" ]] || tail -n +"$((shown + 1))" "$dir/switch.log"
  fi
  state="$(sed -n 's/^  "state": "\(.*\)",$/\1/p' "$dir/result.json")"
  say "result file: $dir/result.json"
  case "$state" in
    switched) exit 0 ;;
    rolled-back) exit 3 ;;
    refused) exit 2 ;;
    *) exit 1 ;;
  esac
}

cmd_switch() {
  local target v1_version swap unrecorded
  resolve_live
  if [[ "$COMMAND" == "rollback" ]]; then
    swap="$(last_swap)"
    unrecorded="$(last_unrecorded "${swap:+$(result_field "$swap" finishedAt)}")"
    [[ -z "$unrecorded" ]] || refuse_unrecorded "$unrecorded"
    [[ -n "$swap" ]] || fail "no earlier completed switch in $SWITCH_DIR to roll back from" 1
    target="$(result_field "$swap" replacedBundle)"
    [[ -n "$target" && -d "$target" ]] || fail "the build the last switch replaced is not at '$target'" 1
    target="$(abs "$target")"
    say "rolling back to $target, the build the last switch replaced"
  else
    need_bundle
    target="$(abs "$BUNDLE_ARG")"
  fi
  [[ -d "$LIVE" ]] || fail "$LIVE is not there; nothing to switch from" 1
  [[ "$target" != "$LIVE" ]] || fail "$target is already the build the jobs start from" 2
  # The build a Mac ran before its first switch by folder stays in the app dir, and is a way back.
  [[ "$target" == "$LEGACY" || ( -d "$SIDE_DIR" && "$(dirname "$target")" == "$SIDE_DIR" ) ]] || fail "$target is not in $SIDE_DIR; install it there first (scripts/app-switch.sh install), so the app's own clean-up never sees it and it keeps a folder of its own" 2
  check_agent_programs
  if [[ "$WAIT_IDLE" != 0 ]]; then
    say "--wait-idle waits for nothing: a load run goes on running from its own build's folder through the switch"
  fi
  # The one-shot job (--foreground) was started by a shell that already passed this and the gap.
  # With --wait-hold the one-shot job waits, so the wait outlives this shell and follows the checks below.
  if [[ "$FOREGROUND" -eq 0 && "$WAIT_HOLD" -eq 0 ]]; then enforce_hold; fi
  # The one-shot job (--foreground) was already checked by the shell that started it.
  if [[ "$COMMAND" == "switch" && "$FORCE" -eq 0 && "$FOREGROUND" -eq 0 && -e "$SWITCH_DIR/last-finished" ]]; then
    local gap age
    gap="$(duration_seconds "$MIN_GAP")" || fail "--min-gap '$MIN_GAP' is not a duration (seconds, or 90s, 30m, 2h)" 2
    age=$(($(now) - $(/usr/bin/stat -f %m "$SWITCH_DIR/last-finished")))
    if [[ "$age" -lt "$gap" ]]; then
      fail "the last switch finished ${age}s ago, inside --min-gap $MIN_GAP: one switch per batch of work; pass --force for a hotfix" 2
    fi
  fi

  say "verifying $(basename "$target") before any switch"
  verify_bundle "$target" || fail "$(basename "$target") did not verify; nothing was changed" 1

  fixes_lacking "$target"
  if [[ "$COMMAND" == "rollback" || "$AS_ROLLBACK" -eq 1 ]]; then
    [[ -z "$LACKING" ]] || say "WARNING: the fix $LACKING goes away with $(basename "$target"); rollback is exempt from the fixes this Mac keeps (scripts/app-switch.sh fix list)"
    [[ -z "$LACK_WHY" ]] || say "WARNING: cannot tell which kept fix goes away: $LACK_WHY"
  else
    [[ -z "$LACK_WHY" ]] || fail "refusing: $LACK_WHY, so it cannot be shown to carry the fixes this Mac keeps (scripts/app-switch.sh fix list)" 1
    [[ -z "$LACKING" ]] || fail "refusing: $(basename "$target") lacks the fix $LACKING this Mac keeps: its commit descends from none of that fix's commits (scripts/app-switch.sh fix list); build it from a commit that carries the fix" 1
  fi

  read_facts "$target"
  RESULT_FACTS="$FACTS_SENTENCE"
  say "saved data: $FACTS_SENTENCE"
  case "$FACTS_VERDICT" in
    refuses) fail "refusing: $FACTS_SENTENCE" 1 ;;
    unknown) [[ "$ACCEPT_UNKNOWN" -eq 1 ]] || fail "refusing: the saved-data facts are unknown ($FACTS_SENTENCE); pass --accept-unknown-format to switch anyway" 1 ;;
  esac

  v1_version="$(bundle_version "$LIVE")"
  say "plan: first, with everything running, $(basename "$target")'s own code opens and migrates a private copy of the record; a bundle that cannot is refused there, and one built before the rehearsal existed skips it"
  say "      quit the window, stop agents $RUN_LABEL and $WORK_LABEL, wait until the app's own programs have left $(basename "$LIVE") ($v1_version); a load run there goes on"
  say "      write $(basename "$target") into the jobs' files as the program they start, load the jobs again, wait for v2 to answer$([[ -n "$(all_window_pids)" ]] && echo ', then reopen the window')"
  if [[ "$FACTS_VERDICT" == "changes" ]]; then say "      before any job's file is written, with the app stopped, copy the database, knowledge folder and format marker into the run folder's data-backup"; fi
  say "      if v2 does not answer within ${ANSWER_TIMEOUT}s, switch back once; both builds stay in their folders"
  if [[ "$DRY_RUN" -eq 1 ]]; then say "dry run: nothing was changed"; return 0; fi

  if [[ "$FOREGROUND" -eq 1 ]]; then
    [[ -n "$RUN_DIR" ]] || RUN_DIR="$SWITCH_DIR/$(stamp)-$$"
    mkdir -p "$RUN_DIR"
    # launchd made the job's log already; by hand, this is what shows a run started if it is cut off.
    touch "$RUN_DIR/switch.log"
    engine "$target"
  fi
  # By hand or detached the switch is the same one-shot launchd job, so it outlives this shell.
  if in_app_tree && [[ "$DETACH" -eq 0 ]]; then
    fail "this shell runs inside the app's own process tree, and the switch stops that tree; run it with --detach, or from a Terminal outside the app" 2
  fi
  detach "$target"
  if [[ "$DETACH" -eq 0 ]]; then follow_job "$DETACHED_RUN_DIR" "$DETACHED_LABEL"; fi
}

case "$COMMAND" in
  install) cmd_install ;;
  verify) cmd_verify ;;
  facts) cmd_facts ;;
  switch | rollback) cmd_switch ;;
  live) cmd_live ;;
  status) cmd_status ;;
  hold) cmd_hold ;;
  fix) cmd_fix ;;
  *) echo "app-switch: unknown command $COMMAND" >&2; usage 2 ;;
esac
