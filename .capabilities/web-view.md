# Web view on the tailnet and in a phone's browser

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a2df7fadc` `9b6025960` `1554ecf8a` `42982fb79` `a83fddf64` `0982c7fc0` `7661670cb` `508f5c7ef` `7d955434f`
- Upstream change: none

## What

The host serves the window's page to a browser, so a person can use the app in a browser on the tailnet, including a phone's, from a link shown once and offered as a terminal QR code; an IPv6 Tailscale address is bracketed in the link, a tab stays connected through a reload, and the page works where it is not a secure context. A Settings switch starts and stops the web view and it listens on every tailnet address, and a Claude sign-in asked from the page finishes there: the page opens the link it shows, and the host starts no browser. The web page's copyText falls back to execCommand("copy"); a journey's private clipboard stand-in refuses that fallback so its missing-clipboard step leaves no way to copy.

## Why

The captain wants to reach the app from a phone browser without installing the phone app, and without exposing it beyond the tailnet.

## Where it lives

src/main/webView, src/shared/webView.ts, src/renderer/src/webView, tests/e2e/web-view.spec.ts, tests/e2e/forge-signin.spec.ts (the clipboard stand-in refuses the copy fallback), docs/web-view.md

## Checked against upstream

No upstream path named webView or web view serving exists; upstream's web-view mentions are the phone apps' card web views. Adjacent but different: 04f390294, ef5b5b1e9 and 8aad1a0f5 show Tailscale state in Your devices.

## For the merge

Keep. src/core/askedFromAView.ts conflicts with upstream's paired-view actor: keep both `askingViewActor` and the fork's `asAWebPage` and `askedFromAWebPage`.
