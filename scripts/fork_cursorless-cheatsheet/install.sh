#!/bin/bash
# install.sh - run the cheatsheet page server from this checkout under launchd (README.md beside this file).
#
# usage: install.sh [--words-from <ssh target>] [--folder <dir>] [--agents <dir>] [--launchctl <command>]
#
# Writes the two launch agents the page server has always had, com.trillium.cursorless-cheatsheet
# (serve.sh, kept running) and com.trillium.cursorless-cheatsheet.refresh (refresh.sh at load and
# every hour), pointing at the scripts in this checkout, and starts them again in place of any
# earlier ones with the same labels. The page's folder (default ~/cursorless-cheatsheet) keeps the
# Talon words, the site and the two logs. --words-from names the computer Talon runs on, as ssh
# reaches it; without it the page shows Cursorless's own words. --agents and --launchctl stand in
# for ~/Library/LaunchAgents and launchctl in a rehearsal.
set -euo pipefail
LABEL="com.trillium.cursorless-cheatsheet"
folder="$HOME/cursorless-cheatsheet" agents="$HOME/Library/LaunchAgents" launchctl="launchctl" from=""
while [ $# -gt 0 ]; do
  case "$1" in
    --words-from) from="${2:?--words-from needs an ssh target}"; shift 2 ;;
    --folder) folder="${2:?--folder needs a folder}"; shift 2 ;;
    --agents) agents="${2:?--agents needs a folder}"; shift 2 ;;
    --launchctl) launchctl="${2:?--launchctl needs a command}"; shift 2 ;;
    *) echo "install.sh: unknown option $1" >&2; exit 2 ;;
  esac
done
here="$(cd "$(dirname "$0")" && pwd -P)"
node="$(command -v node)" || { echo "install.sh: no node on PATH" >&2; exit 1; }
tailscale="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
mkdir -p "$folder/site" "$agents"

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }
# One launch agent: label, the run's own keys, then its program and arguments.
agent() {
  local label="$1" keys="$2" args="" arg
  shift 2
  for arg in "$@"; do args+="<string>$(xml "$arg")</string>"; done
  cat >"$agents/$label.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$label</string><key>ProgramArguments</key><array>$args</array>$keys<key>EnvironmentVariables</key><dict><key>NODE</key><string>$(xml "$node")</string><key>TAILSCALE</key><string>$(xml "$tailscale")</string><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict></dict></plist>
PLIST
}
refresh_args=("$here/refresh.sh" "$folder")
[ -n "$from" ] && refresh_args+=("$from")
agent "$LABEL.refresh" "<key>RunAtLoad</key><true/><key>StartInterval</key><integer>3600</integer><key>StandardOutPath</key><string>$(xml "$folder/refresh.log")</string><key>StandardErrorPath</key><string>$(xml "$folder/refresh.log")</string>" "${refresh_args[@]}"
agent "$LABEL" "<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key><string>$(xml "$folder/serve.log")</string><key>StandardErrorPath</key><string>$(xml "$folder/serve.log")</string>" "$here/serve.sh" "$folder/site"

# The refresh agent loads first, so the page is written before the server answers.
domain="gui/$(id -u)"
for label in "$LABEL.refresh" "$LABEL"; do
  "$launchctl" bootout "$domain/$label" 2>/dev/null || true
  "$launchctl" bootstrap "$domain" "$agents/$label.plist"
done
echo "install.sh: $LABEL and $LABEL.refresh run from $here; the page is in $folder/site"
