# Infinitary Listen, a second app that speaks cards

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `1e0e1eeb8` `2eacd244d`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Infinitary Listen is a second Electron app, run from a working copy with `pnpm listen`, on the same first mate and agents. It draws only a card's charts and graphics, speaks a short summary of each main point (condensed from the card by the Claude client, cached, with an outline fallback), reads the card's choices and takes the captain's answers by voice.

## Why

The captain wanted an audio-first, trimmed-down front end without changing the main app or asking agents for extra steps. Its own words are English only (`.capabilities/english-only/messages.txt`).

## Where it lives

src/listen/, electron.vite.listen.config.ts, src/shared/i18n/messages/en/listen.json, docs/listen.md

## Checked against upstream

Upstream has no audio-first front end or second app.

## For the merge

Keep. Listen's hello lists the contract changes the window lists but the ones that route an ask to a window (`LISTEN_CHANGES`); add any new window-routed change there. Its button predicate follows `windowOnlyReason` and `needsWindow` in src/core/connector/grants.ts.
