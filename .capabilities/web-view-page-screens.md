# A web view page is a screen a program can read and drive

- Status: kept (upstream has no web view, screens or window run)
- Commits: `3da07fa72` `9354b3df7`
- Upstream change: none
- Present in the tree: `src/core/devices/screens.ts` `src/shared/screens.ts` `src/core/fork_pageRuns.ts` `src/main/fork_windowPages.ts` `src/main/webView/webView.ts` `docs/screens.md`

## What

Each web view page mints `page-<id>` in its tab's session storage and reports `inf:screens:shown` as a browser with what is in front: an open card, or a task record and its tab. The app that serves the page stamps its reach (watch or full) and its computer, from the paired device of that name, else the machine name Tailscale's `whois` gives, else the first mate's own computer for loopback; a page may claim only a `page-` id, never a window's. A page that only watches may send this one report. `screens` lists pages with their reach and record. `window run` and `window commands` (`infinitary-axi --on`, the connector's `screen`) take a screen id for a page or a window: a page's run is answered in the process that serves the web view, so a first mate that runs in the background beside its window reaches it, and a window's run by id goes to that window alone. Contract change `page-screens`; older windows and both phone apps are sent none of the new fields.

## Why

An agent could not point the captain at a card or task in a web view: the page was listed as one more window, a watching page was refused its report, and a run for the browser always answered that Infinitary was not open on a browser where the first mate runs in the background.

## Where it lives

src/shared/screens.ts, src/shared/windowRun.ts, src/shared/contract-changes/page-screens.md, src/core/devices/screens.ts, src/core/fork_pageRuns.ts, src/core/windowRunChannels.ts, src/main/windowRuns.ts, src/main/fork_windowPages.ts, src/main/view/windowScreens.ts, src/main/webView/webView.ts, src/main/webView/start.ts, src/main/webView/tailnetOwner.ts, src/renderer/src/app/screenReport.ts, docs/screens.md, docs/web-view.md, docs/keyboard.md, docs/axi-commands.md, docs/connector.md

## Checked against upstream

Upstream has no web view, screens or window run, so nothing there replaces it.

## For the merge

Keep. It rides on connector-screens.md, web-view.md and axi-window-run.md.
