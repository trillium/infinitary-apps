#!/bin/bash
# serve.sh - serve the cheatsheet page's folder over HTTP to the tailnet alone (README.md beside this file).
#
# usage: serve.sh <site folder> [<address>]
#
# Binds the address given, or this computer's first Tailscale IPv4 address, so the page is reached
# from the person's own computers and from no other network. PORT picks the port (8799 by default);
# TAILSCALE names the tailscale command when launchd's PATH lacks it.
set -euo pipefail
site="${1:?usage: serve.sh <site folder> [<address>]}"
address="${2:-$("${TAILSCALE:-tailscale}" ip -4 | head -1)}"
[ -n "$address" ] || { echo "serve.sh: no Tailscale IPv4 address on this computer" >&2; exit 1; }
exec /usr/bin/python3 -I -m http.server "${PORT:-8799}" --bind "$address" --directory "$site"
