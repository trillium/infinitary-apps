#!/bin/bash
# fork-build-chain.sh - sourced by scripts/app-hotfix.sh and scripts/fork-home-install.sh, so the signed
# build chain that follows the header of electron-builder.fork.yml lives in one place.

# plutil prints a value only when the key exists (macOS 15 writes its missing-key error to standard output).
map_get() { local v; if v="$(plutil -extract "$2" raw -o - "$1/Contents/Resources/self-map.json" 2>/dev/null)"; then printf '%s\n' "$v"; fi; }

# fork_build_chain <worktree> <fork version> <upstream core> [<stand-in command>]
# Leaves <worktree>/dist/mac-universal/Infinitary.app, signed by the fork's sign hook; a stand-in command
# replaces the chain in a rehearsal. Returns 1 with its reason on standard error.
fork_build_chain() {
  local wt="$1" version="$2" core="$3" stand="${4:-}"
  local app_out="$wt/dist/mac-universal/Infinitary.app"
  if [[ -n "$stand" ]]; then
    echo "building with the stand-in: $stand"
    (cd "$wt" && bash -c "$stand")
    return
  fi
  # The header holds the steps; stop if the tree's header no longer names the packaging step used below.
  if ! grep -q -- "electron-builder --mac dir --universal --config electron-builder.fork.yml" "$wt/electron-builder.fork.yml"; then
    echo "the header of electron-builder.fork.yml in $wt no longer names the build steps this script runs; follow that header by hand" >&2
    return 1
  fi
  echo "building $version (signed through the fork's sign hook)"
  # Chained with &&: set -e does not reach a function that `||` follows, so a failed step would be skipped over.
  (
    cd "$wt" \
      && pnpm install --frozen-lockfile \
      && node scripts/generate-messages.ts --compiled \
      && node scripts/build-tailscale.ts \
      && pnpm exec electron-vite build \
      && node scripts/generate-self-source.mjs \
      && node scripts/release-notes.ts generate --dev --out packaging/generated/release-notes.json \
      && pnpm exec electron-builder --mac dir --universal --config electron-builder.fork.yml \
        -c.extraMetadata.version="$version" -c.mac.bundleShortVersion="$core" -c.mac.bundleVersion="$core" \
      && node scripts/verify-local-codesign.mjs --packaged "$app_out"
  )
}
