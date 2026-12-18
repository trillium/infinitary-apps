# A read-only log page for the first mate

- Status: kept (nothing in upstream main or release v0.8.18 serves the first mate's conversation or the host log to a browser)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

Settings, Integrations, Log links makes a link per named device. Whoever holds a link opens `/log` on the web view's listener and reads the first mate's conversation and the host log, newest at the bottom, with a filter, keys 1, 2, / and End, at a phone's width. A program can read the same two answers with the key as a bearer.

The page and its two reads sit behind the web view's peer, Host and Origin checks, take GET only, and answer every refusal with one 401, no CORS header and no-store. A link's key is shown once and kept only as a SHA-256 digest; End link ends it. Reads go through Observe's detail read and `redactObserveText` and `redactLogText`; they hide credentials and the system prompt and keep the person's own words, so the link is the privacy boundary. Every fork build opens Observe's gate for this (`isForkVersion`).

## Why

The captain wanted to read the first mate's log more easily, in a browser, with grants per device. Nothing in the web view served a log, and the fork's builds had Observe off.

## Where it lives

src/core/logLinks, src/main/webView (webView.ts, start.ts), src/renderer/src/logPage, src/renderer/log.html, src/renderer/src/settings/LogLinksSection.tsx, src/shared/logLinks.ts, src/shared/contract-changes/log-links.md, src/core/observe/gate.ts, src/core/helper/runAgent.ts (runLogFile), docs/web-view.md, docs/dev-observe.md
