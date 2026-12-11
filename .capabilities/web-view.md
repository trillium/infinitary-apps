# Web view on the tailnet and in a phone's browser

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `a2df7fadc` `9b6025960` `1554ecf8a` `42982fb79` `a83fddf64` `0982c7fc0` `7661670cb` `508f5c7ef` `7d955434f` `14b8f8514` `9b0e4919e` `73c97dc74` `e401a11ff` `a33c22cc5` `148a06646` `b03f8b194` `307909fbd` `b54b0e4a3` `d7e442667` `28315a965`
- Upstream change: none

## What

The host serves the window's page to a browser, so a person can use the app in a browser on the tailnet, including a phone's, from a link shown once and offered as a terminal QR code; an IPv6 Tailscale address is bracketed in the link, a tab stays connected through a reload, and the page works where it is not a secure context: with no Web Share there, spending a frame's activation as focus leaves it does nothing instead of throwing. A Settings switch starts and stops the web view and it listens on every tailnet address, and a Claude sign-in asked from the page finishes there: the page opens the link it shows, and the host starts no browser. The web page's copyText falls back to execCommand("copy"); a journey's private clipboard stand-in refuses that fallback so its missing-clipboard step leaves no way to copy.

The page also fits a phone's width. Below 640 px Settings is a list that opens a full-width page with Back, a Settings row's control wraps below its words, Version's update buttons go under its title when the two do not fit on one line and under one another when the pair is wider than the row, wide card tables scroll sideways inside the card (the iPhone and Android card hosts take this too), a card list row draws its whole title on a line under its chip, key and time, a task record's action bar wraps whole buttons so Show the card stays inside the card, the welcome heading wraps, and the conversation's Everything and Cards pills move under its heading whole where the head is too narrow for both beside the corner. At any width a card's find field moves under the head's chips onto a line of its own where they leave it less than 240 px, so at a phone's width it has room to type beside the conversation's heading and pills or a kind chip. A task record's head, and its Crewmate tab's, wraps the line beside its corner, so a status reason that does not fit beside the status pill, with less than 240 px there to wrap in, moves under the pill onto a row of its own, and the task key follows it whole. At any width, the Mac window's included, the resting card list stays within the room the stage gives a card and scrolls its waiting rows and its opened put-aside rows, where upstream's list caps only its waiting rows, so a long list or an opened put-aside fold ran under the pager and the top bar. On a device with no fine pointer and no hover, key hints and key-teaching notices are hidden, the message box uses its words without the key, the page lands no focus in the message box itself, the card view switch rests open with every view shown, since upstream's quiet switch opens only under a pointer or the keyboard, and a card list row shows its Put aside and Done buttons in its time's place at rest, since upstream's row shows them only under a pointer.

## Why

The captain wants to reach the app from a phone browser without installing the phone app, and without exposing it beyond the tailnet.

## Where it lives

src/main/webView, src/shared/webView.ts, src/renderer/src/webView, tests/e2e/web-view.spec.ts, tests/browser/conversation-filter-phone.test.tsx, tests/browser/conversation-find-phone.test.tsx, tests/browser/record-head-phone.test.tsx, tests/browser/card-list-touch.test.tsx, tests/browser/record-bar-phone.test.tsx, tests/browser/card-list-room.test.tsx, tests/browser/frame-activation-no-share.test.ts, tests/e2e/forge-signin.spec.ts (the clipboard stand-in refuses the copy fallback), docs/web-view.md; the phone fit also edits files shared with upstream: src/renderer/src/design/core (device.ts, Button.tsx), src/renderer/src/design/voice/VoiceInput.tsx (HintLine), src/renderer/src/design/cards (ResponseCard.tsx, CardFind.tsx), src/renderer/src/cards/RecordPaneChrome.tsx, src/renderer/src/design/cards/CardStack.tsx (ViewSegments) with its touch-only test in tests/browser/view-switch-quiet.test.tsx and the browser layer's touch emulation lines in docs/testing.md, src/renderer/src/settings (SettingsScreen.tsx, settingRows.tsx, GeneralTab.tsx's DictationRow, settingsBack.ts), src/renderer/src/app (focusLanding.ts, HomePrompt.tsx, TopBar.tsx, KeyReminder.tsx, NextKeysHint.tsx, keyHints.ts, App.tsx, store.ts, UpdateStepView.tsx, stage/CardLayer.tsx, stage/CardList.tsx, stage/cardList.css, conversation.css), src/shared/smallestWindow.ts, src/renderer/src/design/styles.css, src/renderer/src/plugins/frames/frameStylesheet.ts, src/renderer/src/plugins/frames/frameActivation.ts (spend's Web Share guard), and the generated ios and android CardHost.generated.js

## Checked against upstream

No upstream path named webView or web view serving exists; upstream's web-view mentions are the phone apps' card web views. Adjacent but different: 04f390294, ef5b5b1e9 and 8aad1a0f5 show Tailscale state in Your devices.

## For the merge

Keep. src/core/askedFromAView.ts conflicts with upstream's paired-view actor: keep both `askingViewActor` and the fork's `asAWebPage` and `askedFromAWebPage`.
In src/renderer/src/design/cards/CardStack.tsx, keep `useTouchOnly` in `ViewSegments`' `open` through any change upstream makes to the quiet switch.
In src/renderer/src/plugins/frames/frameActivation.ts, keep `spend`'s return when `navigator.share` is not a function through any change upstream makes to how the window spends a frame's activation.
In src/renderer/src/app/stage/CardList.tsx, keep `data-card-list-touch` from `useTouchOnly` on the list, and its two rules in cardList.css, through any change upstream makes to a row's quick actions.
In src/renderer/src/app/stage/CardList.tsx, keep the list surface's `CARD_MAX_HEIGHT` cap and the opened put-aside rows' `ASIDE_ROOM` through any change upstream makes to the list's heights.
