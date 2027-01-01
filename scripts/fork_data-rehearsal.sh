#!/bin/bash
# fork_data-rehearsal.sh - a new build's own code opens and migrates a private copy of the record
# before scripts/app-switch.sh stops anything (docs/rebuild.md, "The data rehearsal").
#
# usage: scripts/fork_data-rehearsal.sh --bundle <bundle.app> --data-dir <dir> --scratch <new dir> [--timeout <seconds>]
#
# It makes <scratch>, copies into <scratch>/copy the record's firstmate.db with its write-ahead log,
# the knowledge collection (knowledge/knowledge.db with its log) and saved-data-format.json, as
# clones where the volume allows, and runs the bundle's own program on that copy:
#   <bundle>/Contents/MacOS/<executable> --user-data-dir=<scratch>/profile status --fork-rehearse-data <scratch>/copy
# (src/main/fork_rehearseData.ts). Then it removes <scratch>, whatever happened.
#
# The running app keeps writing while the copy is taken, so nothing is locked or stopped for it: a
# copy during which a database's own file changed is taken again. The build is never started on the
# copy: the record names real project folders, so only its open and migrations run.
#
# It prints one line on standard output, what happened and how long it took, and its steps on
# standard error. It prints paths and counts, never a file's contents.
# Exit status: 0 the build opened and migrated the copy
#              3 the build was made before the rehearsal existed, so nothing ran
#              1 the build could not open or migrate the copy, or did not finish in time
#              2 the rehearsal could not be made: bad usage, or a copy that failed
set -euo pipefail

BUNDLE=""
DATA_DIR=""
SCRATCH=""
TIMEOUT=300
while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle) BUNDLE="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --scratch) SCRATCH="${2:-}"; shift 2 ;;
    --timeout) TIMEOUT="${2:-}"; shift 2 ;;
    *) echo "fork_data-rehearsal: unknown option $1" >&2; exit 2 ;;
  esac
done

step() { echo "app-switch: data rehearsal: $1" >&2; }
unmade() { echo "could not be made: $1"; exit 2; }

[[ -d "$BUNDLE" && -n "$DATA_DIR" && -n "$SCRATCH" ]] || unmade "it needs --bundle <bundle.app>, --data-dir <dir> and --scratch <new dir>"
[[ "$TIMEOUT" =~ ^[0-9]+$ && "$TIMEOUT" -gt 0 ]] || unmade "--timeout '$TIMEOUT' is not a number of seconds"

# A build made before the rehearsal has no such start: given these words, it would answer with its
# status usage. A build carries its own source, so the mode's file there says the build has it.
if [[ ! -f "$BUNDLE/Contents/Resources/self-source/src/main/fork_rehearseData.ts" ]]; then
  echo "not rehearsed: $(basename "$BUNDLE") was built before the data rehearsal existed, so its own code cannot be asked"
  exit 3
fi
EXE_NAME="$(plutil -extract CFBundleExecutable raw -o - "$BUNDLE/Contents/Info.plist" 2>/dev/null)" || EXE_NAME=""
EXE="$BUNDLE/Contents/MacOS/$EXE_NAME"
[[ -n "$EXE_NAME" && -x "$EXE" ]] || unmade "$(basename "$BUNDLE") names no program to run"

now_ms() { /usr/bin/perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000' 2>/dev/null || echo $(($(date +%s) * 1000)); }
STARTED_MS="$(now_ms)"
took() { local ms=$(($(now_ms) - STARTED_MS)); echo "$((ms / 1000)).$((ms % 1000 / 100))s"; }

# Only a folder this run makes is ever removed.
[[ ! -e "$SCRATCH" ]] || unmade "$SCRATCH is already there, and the rehearsal only removes a folder it made"
mkdir -p "$(dirname "$SCRATCH")"
mkdir "$SCRATCH"
SCRATCH="$(cd "$SCRATCH" && pwd -P)"
PID=""
# Ends the build's process if this script is ended first, so the folder is never removed under it.
cleanup() {
  [[ -z "$PID" ]] || kill -KILL "$PID" 2>/dev/null || true
  rm -rf "$SCRATCH"
}
trap cleanup EXIT
trap 'exit 143' TERM INT HUP
COPY="$SCRATCH/copy"
mkdir "$COPY" "$SCRATCH/profile" "$SCRATCH/tmp"

clone() { /bin/cp -c "$1" "$2" 2>/dev/null || /bin/cp "$1" "$2"; }
# A file's size and last write: SQLite writes a database's own file only when it folds the log in.
written() { /usr/bin/stat -f '%z %Fm' "$1" 2>/dev/null || echo gone; }

# Copies a database and its write-ahead log while the app may be writing them. The log only grows
# between folds, so a copy of it is whole up to its last full commit; a fold between the two copies
# would leave the database's file and the log from different moments, so a copy during which the
# database's file was written is taken again.
copy_database() { # copy_database <source> <destination>
  local src="$1" dest="$2" before try
  [[ -e "$src" ]] || return 0
  for try in 1 2 3 4 5; do
    before="$(written "$src")"
    rm -f "$dest" "$dest-wal"
    clone "$src" "$dest" || return 1
    if [[ -e "$src-wal" ]]; then clone "$src-wal" "$dest-wal" || return 1; fi
    [[ "$(written "$src")" != "$before" ]] || return 0
    step "$(basename "$src") was written during copy $try; copying again"
  done
  return 1
}

copy_database "$DATA_DIR/firstmate.db" "$COPY/firstmate.db" || unmade "firstmate.db could not be copied whole from $DATA_DIR"
if [[ -d "$DATA_DIR/knowledge" ]]; then
  mkdir "$COPY/knowledge"
  copy_database "$DATA_DIR/knowledge/knowledge.db" "$COPY/knowledge/knowledge.db" || unmade "the knowledge collection could not be copied whole from $DATA_DIR"
fi
if [[ -e "$DATA_DIR/saved-data-format.json" ]]; then
  clone "$DATA_DIR/saved-data-format.json" "$COPY/saved-data-format.json" || unmade "saved-data-format.json could not be copied from $DATA_DIR"
fi
# The build opens only a folder that holds this mark and nothing but the record's files.
printf '{"madeAt":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$COPY/fork-data-rehearsal.json"
step "copied the database, the knowledge collection and the format marker into $COPY ($(took))"

# Chromium's own files and the build's temporary copies stay in the scratch folder too.
env -u ELECTRON_RUN_AS_NODE TMPDIR="$SCRATCH/tmp" "$EXE" "--user-data-dir=$SCRATCH/profile" status --fork-rehearse-data "$COPY" \
  >"$SCRATCH/answer" 2>"$SCRATCH/errors" </dev/null &
PID=$!
LIMIT=$(($(date +%s) + TIMEOUT))
OVERRAN=0
while kill -0 "$PID" 2>/dev/null; do
  if [[ "$(date +%s)" -ge "$LIMIT" ]]; then
    OVERRAN=1
    kill -TERM "$PID" 2>/dev/null || true
    sleep 1
    kill -KILL "$PID" 2>/dev/null || true
    break
  fi
  sleep 0.2
done
RC=0
wait "$PID" 2>/dev/null || RC=$?
PID=""

if [[ "$OVERRAN" -eq 1 ]]; then
  echo "failed after $(took): the new build's rehearsal did not finish within ${TIMEOUT}s and was ended"
  exit 1
fi

ANSWER="$(grep -m1 '^{"rehearsal":' "$SCRATCH/answer" || true)"
field() { printf '%s\n' "$ANSWER" | sed -n "s/.*\"$1\":\"\{0,1\}\([A-Za-z0-9-]*\).*/\1/p"; }
moved() { # moved <what> <from> <to>
  if [[ "$2" == "$3" ]]; then echo "$1 stayed at $3 migrations"; else echo "$1 went from $2 to $3 migrations"; fi
}

case "$(field rehearsal)" in
  passed)
    [[ "$RC" -eq 0 ]] || { echo "failed after $(took): the new build's rehearsal said passed and ended with status $RC"; exit 1; }
    KNOWLEDGE="the copy held no knowledge collection"
    [[ -z "$(field knowledgeTo)" ]] || KNOWLEDGE="$(moved "the knowledge collection" "$(field knowledgeFrom)" "$(field knowledgeTo)")"
    echo "passed in $(took): the new build opened and migrated a copy of the record; $(moved "the database" "$(field databaseFrom)" "$(field databaseTo)") and $KNOWLEDGE"
    exit 0
    ;;
  failed)
    DETAIL="$(printf '%s\n' "$ANSWER" | sed -n 's/.*"detail":"\(.*\)","ms":.*/\1/p' | sed -e 's/\\"/"/g' -e 's/\\\\/\\/g')"
    case "$(field step)" in
      database) WHY="the new build could not open or migrate the database on a copy of the record: $DETAIL" ;;
      history) WHY="the record holds database migrations the new build does not know, or its history could not be read" ;;
      format) WHY="the saved-data format marker is not one the new build reads" ;;
      knowledge) WHY="the new build could not open or migrate the knowledge collection on a copy of the record ($DETAIL)" ;;
      *) WHY="the new build refused the folder it was given as not a rehearsal copy ($DETAIL)" ;;
    esac
    echo "failed after $(took): $WHY"
    exit 1
    ;;
esac
LAST="$(tail -1 "$SCRATCH/errors" 2>/dev/null | cut -c1-200)"
echo "failed after $(took): the new build's rehearsal ended with status $RC and no answer${LAST:+ (its last words: $LAST)}"
exit 1
