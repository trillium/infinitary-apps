#!/bin/bash
# app-switch.sh - keep two builds of the app side by side and switch between
# them without ever copying onto the one that runs (docs/rebuild.md, "Switching
# between two builds"). v1 is the running build, v2 the new one; they open the
# same data folder, one at a time. Nothing is ever deleted: both bundles stay.
#
# usage: scripts/app-switch.sh install <bundle.app>      copy v2 complete, verified, beside v1
#        scripts/app-switch.sh verify <bundle.app>       signature, files and helper versions
#        scripts/app-switch.sh facts <bundle.app>        does v2 change the saved-data format?
#        scripts/app-switch.sh switch <bundle.app> [--detach] [--dry-run] [--wait-idle <s>] [--hold-runs <d>] [--min-gap <d>] [--force] [--wait-hold]
#        scripts/app-switch.sh rollback [--detach] [--wait-idle <s>] [--hold-runs <d>] [--wait-hold]   the same switch, back to the bundle it replaced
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
#   [--wait-idle <seconds>] [--hold-runs <duration>] [--min-gap <duration>] [--force] [--wait-hold] [--now <epoch>]
#
# The app dir holds only Infinitary.app (v1, what the agents run): the app's own
# start-up deletes every other .app beside it. Every other bundle is kept as
# Infinitary-<version>.app in the side folder (<work>/app-side, next to the app
# dir). `install` writes only a new name there.
# `switch` quits the window, stops the run and work agents, waits until nothing
# runs from v1, renames v1 to its own versioned name and v2 to Infinitary.app,
# starts the agents, waits for v2 to answer (default two minutes) and only then
# reopens the window if it was open. If v2 does not answer, it runs the same
# switch the other way once. It refuses to run inside the app's own process tree: from a
# crewmate's shell, use --detach, which starts it as its own one-shot launchd
# job that writes switch.log and result.json under <app-dir>/.switch/<time>/.
# `switch` and `rollback` always run as that job unless this shell is already
# outside the tree and --foreground is given (rehearsals); by hand they start the
# job and follow its log until its result file appears.
# `switch` bounces the app for 20-100 seconds, so run it once per batch of work, not once per
# build: `install` (and `verify`) can run as often as needed, since they never touch what runs.
# `switch` and `rollback` refuse while an infinitary-load-supervisor or load-run process runs from the live bundle
# (it prints their pids); --wait-idle <seconds> waits that long for them to finish first, and asks the
# running build's load lines to start no new run for --hold-runs at a time (default 60m, then as long
# with runs starting again; 0 never asks), so overlapping runs cannot starve it. `switch`
# also refuses within --min-gap of the last finished switch (default 2h; a number of seconds or
# 90s, 30m, 2h); --force skips that gap for a hotfix or after a wait-idle that starved. `rollback`
# is never held back by the gap, and refuses when a newer switch was cut off before it wrote its
# result, since what that one replaced is not recorded. The first-start order is: agents, then the
# answer probe, and only then the window, so the window cannot take over the home from a run agent
# still starting.
# `switch` and a `rollback` started by hand refuse inside the hold and from 5 minutes before it;
# --wait-hold leaves the wait to the one-shot job, which starts at the hold's end, and --force never skips it.
# The job reads the hold again after its --wait-idle wait; the switch's own automatic return never does. `switch` also refuses a bundle whose commit descends from none
# of the commits of a kept fix, naming the fix; `rollback` is exempt and says which fix goes away
# (docs/rebuild.md, "The hold" and "Fixes the Mac must keep"). --now <epoch> sets the clock the
# hold reads, for a rehearsal.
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
HOLD_RUNS="60m"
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
    --accept-unknown-format) ACCEPT_UNKNOWN=1; shift ;;
    --detach) DETACH=1; shift ;;
    --foreground) FOREGROUND=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --wait-idle) WAIT_IDLE="${2:-}"; shift 2 ;;
    --hold-runs) HOLD_RUNS="${2:-}"; shift 2 ;;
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
LIVE="$APP_DIR/Infinitary.app"
# Beside the app dir, never in it: on every start the run agent deletes each .app next to the
# recorded copy (retireStrays in src/core/helper/background.ts), so a kept bundle there would go.
if [[ -z "$SIDE_DIR" ]]; then SIDE_DIR="$(dirname "$APP_DIR")/app-side"; fi
if [[ -d "$SIDE_DIR" ]]; then SIDE_DIR="$(cd "$SIDE_DIR" && pwd -P)"; fi
SWITCH_DIR="$APP_DIR/.switch"
# The home's own load line, and the line of the agent that works for another home.
LINE_DIRS=("$DATA_DIR/load" "$DATA_DIR/work/load")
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

# --- processes --------------------------------------------------------------

# Processes whose program lives in the bundle: the command starts with its path.
bundle_pids() {
  ps -axo pid=,command= | awk -v b="$1/" '{ pid = $1; sub(/^ *[0-9]+ +/, ""); if (index($0, b) == 1) print pid }'
}

# The window is the bundle's own executable with no words after it, or with --start-here; the agents carry "run" or "work run".
window_pids() {
  local exe
  exe="$1/Contents/MacOS/$(bundle_exe "$1")"
  ps -axo pid=,command= | awk -v e="$exe" '{ pid = $1; sub(/^ *[0-9]+ +/, ""); if ($0 == e || index($0, e " --start-here") == 1) print pid }'
}

# Load runs and their supervisors outlive the agents' stop, so a switch during one only times out.
# A run a load line answered as only waiting is not busy: its group, and the wrapper that leads it, start
# nothing while the line holds new runs back, and the app's quit ends them and keeps their place in line.
busy_pids() { # busy_pids <bundle>: pid and command of each load-supervisor or load-run from the bundle
  local waiting
  # Read before the processes, so a run that starts after the answer still shows its supervisor.
  waiting="$(waiting_runs | tr '\n' ' ')"
  ps -axo pid=,ppid=,pgid=,command= | awk -v b="$1/" -v me="$$" -v waiting="$waiting" '
    BEGIN { n = split(waiting, w, " "); for (i = 1; i <= n; i++) waits[w[i]] = 1 }
    {
      pid = $1; parent = $2; group = $3; sub(/^ *[0-9]+ +[0-9]+ +[0-9]+ +/, "")
      if (pid in waits) leads[parent] = 1
      if (pid == me || index($0, b) == 0 || $0 !~ /load-(supervisor|run)/) next
      if (group in waits && $0 !~ /load-supervisor/) next
      row[++rows] = pid; text[rows] = $0
    }
    END { for (i = 1; i <= rows; i++) if (!(row[i] in leads)) print row[i] "  " text[i] }'
}
idle() { [[ -z "$(busy_pids "$1")" ]]; }

duration_seconds() { # 90, 90s, 30m, 2h -> seconds; empty when not a duration
  case "$1" in
    *[!0-9smh]* | "") return 1 ;;
  esac
  local n="${1%[smh]}" u="${1: -1}"
  [[ "$n" =~ ^[0-9]+$ ]] || return 1
  case "$u" in m) echo $((n * 60)) ;; h) echo $((n * 3600)) ;; *) echo "$n" ;; esac
}

# --- asking the load lines to start no new run ------------------------------

# Crew runs overlap, so on a busy Mac no moment without one may ever come by itself. While this ask
# stands, the running build's load lines start no new run and answer with the runs that only wait
# (src/core/placed/fork_switchHold.ts; docs/heavy-runs.md, "An app switch"). A build without that never
# answers, so its waiting runs stay busy here: it may start one the moment the running ones end.
# The ask ends by itself at its time, or once this process is gone, however it ended.
RUNS_ASK="" # the ask's text while it stands
# The longest a switch and its return take once nothing runs, so an ask never ends inside one.
SWITCH_TIME=$((QUIT_TIMEOUT + STOP_TIMEOUT * 2 + ANSWER_TIMEOUT * 2 + 60))

waiting_runs() { # the group leader of each run a line answered as only waiting
  local dir
  [[ -n "$RUNS_ASK" ]] || return 0
  for dir in "${LINE_DIRS[@]}"; do
    awk -v ask="$RUNS_ASK" 'NR == 1 { if ($0 != ask) exit; next } { print }' "$dir/app-switch-answer" 2>/dev/null || true
  done
}

hold_runs() { # hold_runs <seconds>
  local dir
  RUNS_ASK="{\"pid\":$$,\"until\":$(($(now) + $1))}"
  for dir in "${LINE_DIRS[@]}"; do
    [[ -d "$dir" ]] || continue
    # Renamed into place, so a line never reads half an ask and starts a run on it.
    if ! { printf '%s\n' "$RUNS_ASK" >"$dir/app-switch-ask.json.new" && mv -f "$dir/app-switch-ask.json.new" "$dir/app-switch-ask.json"; }; then
      say "could not ask the load line in $dir to start no new run"
    fi
  done
}

release_runs() {
  local dir
  [[ -n "$RUNS_ASK" ]] || return 0
  RUNS_ASK=""
  for dir in "${LINE_DIRS[@]}"; do rm -f "$dir/app-switch-ask.json" "$dir/app-switch-ask.json.new" "$dir/app-switch-answer"; done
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

stop_agent() { # stop_agent <label> <var that receives the plist path>
  local file
  file="$(agent_file "$1")"
  if [[ -z "$file" ]]; then say "agent $1 is not loaded; nothing to stop"; return 0; fi
  printf -v "$2" '%s' "$file"
  "$LAUNCHCTL" bootout "$DOMAIN/$1" >/dev/null 2>&1 || true
  say "stopped agent $1"
}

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

none_from() { [[ -z "$(bundle_pids "$1")" ]]; }
no_window() { [[ -z "$(window_pids "$1")" ]]; }

quit_window() { # the window quits as any quit does: SIGTERM, which the app turns into its normal exit
  local pid
  if [[ -z "$(window_pids "$1")" ]]; then say "window is not open"; return 0; fi
  WINDOW_WAS_OPEN=1
  for pid in $(window_pids "$1"); do kill -TERM "$pid" 2>/dev/null || true; done
  if wait_for "$QUIT_TIMEOUT" no_window "$1"; then say "window quit"; else
    # Still open: reopening it afterwards would make a second window.
    WINDOW_WAS_OPEN=0
    say "the window did not quit within ${QUIT_TIMEOUT}s"
    return 1
  fi
}

# Everything that runs from the bundle must be gone before it is renamed: a helper
# launched from a path that moved is what crashed the run agent (FORK-168).
stop_everything() { # stop_everything <bundle>
  quit_window "$1" || return 1
  stop_agent "$RUN_LABEL" RUN_PLIST
  stop_agent "$WORK_LABEL" WORK_PLIST
  if wait_for "$STOP_TIMEOUT" none_from "$1"; then say "nothing runs from $1"; return 0; fi
  say "still running from $1 after ${STOP_TIMEOUT}s:"
  ps -axo pid=,command= | awk -v b="$1/" '{ pid = $1; sub(/^ *[0-9]+ +/, ""); if (index($0, b) == 1) print "  " pid "  " $0 }' >&2
  return 1
}

# --- the result -------------------------------------------------------------

# Set when the script starts, which for the one-shot job is when the switch starts.
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RESULT_STATE="refused"
RESULT_REASON=""
RESULT_FROM=""
RESULT_TO=""
RESULT_FACTS=""
RESULT_PROBE=""
RESULT_NOTE=""
RESULT_V1_NAME=""
RESULT_BACKUP=""
BACKUP_WANTED=0
BACKUP_FAILED=0

result_field() { sed -n "s/^  \"$2\": \"\(.*\)\",\$/\1/p" "$1/result.json"; } # result_field <run dir> <field>

# A failed run left v2 live only when v2 was started and gave no answer ("no: ...") and then could
# not be switched back; every other failed run leaves v1 live and records "not tried".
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
  local renamed
  if still_running "$1"; then fail "a switch is still running ($1 has no result yet); run rollback again once it has ended" 2; fi
  renamed="$(sed -n 's/^app-switch: renamed: //p' "$1/switch.log" | tail -1)"
  fail "the switch in $1 was cut off before it wrote its result, so the build it replaced, if any, is not recorded, and rollback never guesses it from an older switch; ${renamed:+its log last says: $renamed; }go back by name instead, from outside the app, with: scripts/app-switch.sh switch '$SIDE_DIR/<build>.app' --force; a kept fix that build lacks refuses it, so take that fix off first with: scripts/app-switch.sh fix remove <name>" 1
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
    printf '  "liveBundle": "%s",\n' "$(json_escape "$LIVE")"
    printf '  "from": "%s",\n' "$(json_escape "$RESULT_FROM")"
    printf '  "to": "%s",\n' "$(json_escape "$RESULT_TO")"
    printf '  "replacedBundle": "%s",\n' "$(json_escape "$RESULT_V1_NAME")"
    printf '  "dataBackup": "%s",\n' "$(json_escape "$RESULT_BACKUP")"
    printf '  "windowWasOpen": %s,\n' "$([[ "$WINDOW_WAS_OPEN" -eq 1 ]] && echo true || echo false)"
    printf '  "savedData": "%s",\n' "$(json_escape "$RESULT_FACTS")"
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
  release_runs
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
# or in the 5 minutes before it; outside, sets HOLD_IN to the seconds until those begin. A hold file
# that cannot be read refuses rather than lets a switch by.
HOLD_FROM="" HOLD_TO="" HOLD_ZONE="" HOLD_LEFT=0 HOLD_IN=86400 HOLD_WAITED=0
hold_active() {
  HOLD_IN=86400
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
    HOLD_IN=$(((guard - s + 86400) % 86400))
    return 1
  fi
  HOLD_LEFT=$(((to - s + 86400) % 86400))
}

# No switch or rollback starts in the hold: the shell that asks refuses it (or, with --wait-hold, leaves
# the wait to the job), and the job reads it again after its idle wait, before it stops anything. The
# switch back inside a running switch never comes here.
enforce_hold() {
  local told=0
  while hold_active; do
    HOLD_WAITED=1
    if [[ "$WAIT_HOLD" -eq 0 ]]; then
      fail "refusing: the hold is $HOLD_FROM to $HOLD_TO $HOLD_ZONE, and a switch does not start from 5 minutes before it until it ends (${HOLD_LEFT}s from now); --wait-hold waits for its end and then starts, and --force never skips the hold" 2
    fi
    # No switch starts in these hours, so the crew's runs go on in them.
    release_runs
    if [[ "$told" -eq 0 ]]; then say "waiting for the hold to end ($HOLD_FROM to $HOLD_TO $HOLD_ZONE, ${HOLD_LEFT}s from now)"; told=1; fi
    local nap=$HOLD_LEFT
    [[ "$nap" -le 300 ]] || nap=300
    sleep "$nap"
  done
  [[ "$told" -eq 0 ]] || say "the hold has ended"
}

# Waits up to --wait-idle for the load runs to end; returns 1 when one still runs then, or at once when
# the hold begins, which its caller reads next. The load lines start no new run for --hold-runs at a
# time, and then as long with runs starting again, so one run that outlasts that never stops the crew
# for the whole wait.
wait_idle() {
  local limit turn=0 t span
  limit=$(($(now) + WAIT_IDLE))
  while :; do
    t="$(now)"
    if [[ "$t" -ge "$turn" ]]; then
      if hold_active; then return 1; fi
      span="$HOLD_IN"
      if [[ "$HOLD_RUNS" -gt 0 && "$HOLD_RUNS" -lt "$span" ]]; then span="$HOLD_RUNS"; fi
      if [[ -n "$RUNS_ASK" ]]; then
        release_runs
        say "a load run outlasted the ask, so new runs start again for up to ${span}s"
      elif [[ "$HOLD_RUNS" -gt 0 ]]; then
        hold_runs "$((span + SWITCH_TIME))"
        say "asked the load line to start no new run for up to ${span}s"
      fi
      turn=$((t + span))
    fi
    if idle "$LIVE"; then
      if [[ -n "$RUNS_ASK" || "$HOLD_RUNS" -eq 0 ]]; then return 0; fi
      # Free by itself while runs may start: ask first, then look again.
      turn=0
      continue
    fi
    [[ "$t" -lt "$limit" ]] || return 1
    sleep 0.5
  done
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

# Rename the live bundle to <aside> and <incoming> to Infinitary.app; undo the
# first rename when the second fails, so a half-done swap never stands.
swap_bundles() { # swap_bundles <aside name> <incoming>
  mv "$LIVE" "$1" || return 1
  if ! mv "$2" "$LIVE"; then mv "$1" "$LIVE" || true; return 1; fi
}

probe_once() {
  if [[ -n "$PROBE" ]]; then APP_SWITCH_LIVE="$LIVE" bash -c "$PROBE" >/dev/null 2>&1; return; fi
  "$LIVE/Contents/MacOS/$(bundle_exe "$LIVE")" status --json 2>/dev/null | grep -q '"running":true'
}

# Two answers in a row, an interval apart, inside the time allowed: a run that
# starts and dies at once answers once.
answers() {
  local limit=$(($(now) + ANSWER_TIMEOUT)) streak=0
  while [[ "$(now)" -lt "$limit" ]]; do
    if probe_once; then streak=$((streak + 1)); else streak=0; fi
    [[ "$streak" -ge 2 ]] && return 0
    sleep "$PROBE_INTERVAL"
  done
  return 1
}

# One switch: stop v1 (the live bundle), swap names, start what ran before. Returns 0 only
# when everything it stopped runs again from the swapped-in bundle and it answers.
# Before a switch whose saved-data verdict is "changes", with everything stopped so no write is half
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

switch_once() { # switch_once <aside name> <incoming>
  local aside="$1" incoming="$2"
  if ! stop_everything "$LIVE"; then
    say "could not stop everything; putting back what was stopped, no name was changed"
    restore_old
    return 2
  fi
  if [[ "$BACKUP_WANTED" -eq 1 ]]; then
    BACKUP_WANTED=0
    if ! backup_data; then
      BACKUP_FAILED=1
      say "could not copy the saved data; nothing was renamed, putting back what was stopped"
      restore_old
      return 2
    fi
  fi
  if ! swap_bundles "$aside" "$incoming"; then
    say "a rename failed; names are as they were"
    restore_old
    return 2
  fi
  say "renamed: $(basename "$aside") is the bundle that ran; Infinitary.app is now $(bundle_version "$LIVE")"
  # Agents first, the window only once they answer: a window opened while the run agent still
  # starts takes over the home and leaves the run agent unloaded. A failed start is a failed switch.
  start_agents || { say "an agent did not start from the swapped-in bundle"; return 1; }
  answers || return 1
  open_window "$LIVE"
}

# Put back what a refused step stopped: agents, then the window once they answer. Never touches data.
restore_old() {
  if ! start_agents; then RESULT_NOTE="An agent could not be started again after the refused step; start it by hand."; return 0; fi
  answers && open_window "$LIVE" || true
}

engine() { # the switch, in this process
  local target="$1" v1_version v2_version aside lock
  RESULT_FROM="$LIVE"
  RESULT_TO="$target"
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
  trap 'release_runs; rm -rf "$SWITCH_DIR/lock"' EXIT

  # The order matters for --wait-hold: the hold first, since a load run can start or end in hours of
  # waiting; then the load runs, which would outlast the agents' stop and time it out; then the hold once
  # more, since the idle wait ends where it begins. A wait there goes round again, and without --wait-hold
  # the hold refuses. Nothing is stopped until all three agree, and no new run starts from the last look
  # at the load runs until this switch has its result.
  while :; do
    enforce_hold
    if [[ "$WAIT_IDLE" -gt 0 ]] && ! idle "$LIVE"; then
      say "waiting up to ${WAIT_IDLE}s for load runs to finish:"; busy_pids "$LIVE" >&2
      wait_idle || true
    fi
    HOLD_WAITED=0
    enforce_hold
    [[ "$HOLD_WAITED" -eq 0 ]] || continue
    if [[ -z "$RUNS_ASK" && "$HOLD_RUNS" -gt 0 ]]; then hold_runs "$SWITCH_TIME"; fi
    if ! idle "$LIVE"; then
      RESULT_PROBE="not tried"
      finish refused 2 "load-supervisor or load-run processes run from Infinitary.app (pid: $(busy_pids "$LIVE" | awk '{ printf "%s ", $1 }')); nothing was stopped; retry when they end, or pass --wait-idle <seconds>"
    fi
    break
  done

  v1_version="$(bundle_version "$LIVE")"
  v2_version="$(bundle_version "$target")"
  aside="$(free_name "$v1_version")"
  RESULT_V1_NAME="$aside"
  say "switching: Infinitary.app ($v1_version) -> $(basename "$target") ($v2_version)"
  say "the replaced bundle will be kept as $(basename "$aside")"

  local rc=0
  if [[ "$FACTS_VERDICT" == "changes" ]]; then BACKUP_WANTED=1; fi
  switch_once "$aside" "$target" || rc=$?
  if [[ "$rc" -eq 0 ]]; then
    RESULT_PROBE="yes: v2 answered twice within ${ANSWER_TIMEOUT}s"
    finish switched 0 "Infinitary.app is now $v2_version; $(basename "$aside") is the build it replaced"
  fi
  if [[ "$rc" -eq 2 && "$BACKUP_FAILED" -eq 1 ]]; then
    RESULT_PROBE="not tried"
    finish failed 1 "the saved data could not be copied before the switch (see the log); nothing was renamed, and the old agents were started again"
  fi
  if [[ "$rc" -eq 2 ]]; then
    RESULT_PROBE="not tried"
    finish failed 1 "the switch could not stop everything running from the old bundle, or a rename failed; nothing was renamed or the names were put back, and the old agents were started again"
  fi

  # v2 did not answer in time: the same switch the other way, once.
  RESULT_PROBE="no: v2 did not answer within ${ANSWER_TIMEOUT}s"
  say "v2 did not answer within ${ANSWER_TIMEOUT}s; switching back"
  rc=0
  switch_once "$target" "$aside" || rc=$?
  if [[ "$rc" -eq 2 ]]; then
    RESULT_NOTE="The new bundle may still be running."
    finish failed 1 "the new bundle ($v2_version) did not answer within ${ANSWER_TIMEOUT}s and the switch back could not stop it or rename: Infinitary.app is still $v2_version, which did not answer; $(basename "$aside") ($v1_version) is kept; look at its logs, or switch back by hand from outside the app: first end by process id what still runs from Infinitary.app (this run's log lists what did not stop), but leave the run and work agents loaded, since launchd restarts them and the command stops them itself; then run, which is exempt from the fixes this Mac keeps and names the one that goes away: scripts/app-switch.sh rollback"
  fi
  if [[ "$rc" -eq 0 ]]; then
    RESULT_NOTE="v1 answers again."
  else
    RESULT_NOTE="v1 is back as Infinitary.app but did not answer within ${ANSWER_TIMEOUT}s either; look at the data folder (the saved-data statement) and the agents' logs.${RESULT_BACKUP:+ A copy of the saved data from before the switch is at $RESULT_BACKUP.}"
  fi
  FACTS_VERDICT=""
  read_facts "$LIVE"
  if [[ "$FACTS_VERDICT" == "refuses" ]]; then
    RESULT_NOTE="$RESULT_NOTE v1 REFUSES the saved data now: v2 changed it before it stopped answering."
    if [[ -n "$RESULT_BACKUP" ]]; then
      RESULT_NOTE="$RESULT_NOTE Restore the copy at $RESULT_BACKUP, taken before the switch, by the steps in docs/rebuild.md, \"Restoring the copy\"."
    else
      RESULT_NOTE="$RESULT_NOTE No copy of the saved data was taken (its format was not known to change); the data folder holds the only version."
    fi
  fi
  finish rolled-back 3 "v2 did not answer within ${ANSWER_TIMEOUT}s and the switch was reversed: Infinitary.app is $v1_version again and v2 is kept as $(basename "$target")"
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
      --quit-timeout "$QUIT_TIMEOUT" --stop-timeout "$STOP_TIMEOUT" --wait-idle "$WAIT_IDLE" --hold-runs "$HOLD_RUNS"; do echo "<string>$(xml_escape "$arg")</string>"; done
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
  read_facts "$(abs "$BUNDLE_ARG")"
  say "saved data ($FACTS_VERDICT): $FACTS_SENTENCE"
  [[ "$FACTS_VERDICT" == "same" || "$FACTS_VERDICT" == "changes" ]]
}

cmd_status() {
  local dir
  dir="$(readlink "$SWITCH_DIR/last" 2>/dev/null || true)"
  [[ -n "$dir" && -f "$dir/result.json" ]] || fail "no switch result in $SWITCH_DIR" 1
  say "last switch: $dir"
  cat "$dir/result.json"
}

# Every loaded agent must run from Infinitary.app: one that runs from another path is not
# something renaming the bundle can restart, so the switch would leave it on the old build.
check_agent_programs() {
  local label out prog
  for label in "$RUN_LABEL" "$WORK_LABEL"; do
    out="$("$LAUNCHCTL" print "$DOMAIN/$label" 2>/dev/null || true)"
    [[ -n "$out" ]] || continue
    prog="$(printf '%s\n' "$out" | sed -n 's/^[[:space:]]*program = //p' | head -1)"
    [[ "$prog" == "$LIVE/"* ]] || fail "agent $label runs ${prog:-an unknown program}, not a file inside $LIVE/; this script only switches the bundle the agents run from" 1
  done
}

# Follow the one-shot job's log until its result file appears, then print it and exit with its code.
follow_job() { # follow_job <run dir> <label>
  local dir="$1" label="$2" shown=0 total waited=0 limit state
  limit=$((ANSWER_TIMEOUT * 2 + QUIT_TIMEOUT + STOP_TIMEOUT * 2 + WAIT_IDLE + 120))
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
  local target v1_version swap unrecorded held
  held="$(duration_seconds "$HOLD_RUNS")" || fail "--hold-runs '$HOLD_RUNS' is not a duration (seconds, or 90s, 30m, 2h; 0 never asks)" 2
  HOLD_RUNS="$held"
  if [[ "$COMMAND" == "rollback" ]]; then
    swap="$(last_swap)"
    unrecorded="$(last_unrecorded "${swap:+$(result_field "$swap" finishedAt)}")"
    [[ -z "$unrecorded" ]] || refuse_unrecorded "$unrecorded"
    [[ -n "$swap" ]] || fail "no earlier completed switch in $SWITCH_DIR to roll back from" 1
    target="$(result_field "$swap" replacedBundle)"
    [[ -n "$target" && -d "$target" ]] || fail "the bundle the last switch replaced is not at '$target'" 1
    say "rolling back to $target, the bundle the last switch replaced"
  else
    need_bundle
    target="$(abs "$BUNDLE_ARG")"
  fi
  [[ -d "$LIVE" ]] || fail "$LIVE is not there; nothing to switch from" 1
  [[ "$target" != "$LIVE" ]] || fail "$target is already Infinitary.app" 2
  [[ -d "$SIDE_DIR" && "$(dirname "$target")" == "$SIDE_DIR" ]] || fail "$target is not in $SIDE_DIR; install it there first (scripts/app-switch.sh install), so both renames stay on one volume and the app's own clean-up never sees it" 2
  [[ "$(/usr/bin/stat -f %d "$target")" == "$(/usr/bin/stat -f %d "$LIVE")" ]] || fail "$target and $LIVE are on different volumes" 2
  check_agent_programs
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
  say "plan: quit the window, stop agents $RUN_LABEL and $WORK_LABEL, wait until nothing runs from Infinitary.app ($v1_version)"
  say "      rename Infinitary.app to $(basename "$(free_name "$v1_version")"), $(basename "$target") to Infinitary.app, start the agents, wait for v2 to answer$([[ -n "$(window_pids "$LIVE")" ]] && echo ', then reopen the window')"
  if [[ "$FACTS_VERDICT" == "changes" ]]; then say "      before any rename, with everything stopped, copy the database, knowledge folder and format marker into the run folder's data-backup"; fi
  say "      if v2 does not answer within ${ANSWER_TIMEOUT}s, switch back once; both bundles stay"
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
  status) cmd_status ;;
  hold) cmd_hold ;;
  fix) cmd_fix ;;
  *) echo "app-switch: unknown command $COMMAND" >&2; usage 2 ;;
esac
