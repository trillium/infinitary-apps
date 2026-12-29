#!/bin/bash
# refresh.sh - fetch the person's Talon words, then write the cheatsheet page again (README.md beside this file).
#
# usage: refresh.sh <page folder> [<ssh target of the computer Talon runs on>]
#
# Copies ~/.cursorless/state.json from the computer Talon runs on into <page folder>/state.json and
# keeps the last copy when that computer does not answer, so a computer that is asleep never empties
# the page's words. Then writes <page folder>/site/index.html with page.ts from this checkout.
# NODE names the node command when launchd's PATH lacks it.
set -euo pipefail
folder="${1:?usage: refresh.sh <page folder> [<ssh target>]}"
from="${2:-}"
here="$(cd "$(dirname "$0")" && pwd -P)"
mkdir -p "$folder/site"
if [ -n "$from" ]; then
  if ssh -o BatchMode=yes -o ConnectTimeout=8 "$from" 'cat ~/.cursorless/state.json' >"$folder/state.json.new" 2>/dev/null &&
    [ -s "$folder/state.json.new" ]; then
    mv "$folder/state.json.new" "$folder/state.json"
  else
    rm -f "$folder/state.json.new"
    echo "refresh.sh: $from did not answer; the page keeps the last words it had" >&2
  fi
fi
words=()
[ -f "$folder/state.json" ] && words=(--words "$folder/state.json")
exec "${NODE:-node}" "$here/page.ts" --out "$folder/site" ${words[@]+"${words[@]}"}
