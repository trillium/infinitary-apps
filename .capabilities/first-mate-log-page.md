# A read-only log page for the first mate

- Status: kept (nothing in upstream main or release v0.8.18 serves the first mate's conversation or the host log to a browser)
- Commits: `1c80dd652` `c6bdbd45b` `af581e2a8`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Settings, Integrations, Log links makes a link per named device. Whoever holds a link opens `/log` on the web view's listener and reads the first mate's conversation and the host log, newest at the bottom, with a filter, keys 1, 2, / and End, at a phone's width. A program can read the same two answers with the key as a bearer.

The first mate opens it for the captain, who makes and copies nothing: `app_change open-log` on their cited words opens the log in the browser of a computer, and on a phone or with no words cited one press of the card's Open the log opens it on the pressing device. Words that press that button open it on the computer they were typed on, and words typed on a phone are refused, since only a press there opens a page. The address carries a one-time pass the page swaps for that browser's own link, so no key is in a card, an answer or a command line, and a device opened again replaces the link it had. The address names the computer by its tailnet short name.

The page and its two reads sit behind the web view's peer, Host and Origin checks, take GET only (the swap POST only), and answer every refusal with one 401, no CORS header and no-store. A link's key is shown once and kept only as a SHA-256 digest; End link ends it. Reads go through Observe's detail read and `redactObserveText` and `redactLogText`; they hide credentials and the system prompt and keep the person's own words, so the link is the privacy boundary. Every fork build opens Observe's gate for this (`isForkVersion`).

## Why

The captain wanted to read the first mate's log more easily, in a browser, with grants per device. Making a link per device and opening each by hand was then refused ("find a way to do this for me"), so the devices take their own. Nothing in the web view served a log, and the fork's builds had Observe off.

## Where it lives

src/core/logLinks, src/main/webView (webView.ts, start.ts, control.ts), src/renderer/src/logPage, src/renderer/log.html, src/renderer/src/settings/LogLinksSection.tsx, src/shared/logLinks.ts, src/shared/logActions.ts, src/shared/handoverActions.ts, src/core/askedOnWords.ts, src/shared/openExternal.ts, src/main/webView/tailnetName.ts, src/shared/contract-changes/log-links.md, src/core/observe/gate.ts, src/core/helper/runAgent.ts (runLogFile), docs/web-view.md, docs/dev-observe.md
