# Zen mode takes this computer's window to the whole screen

- Status: kept (compared with upstream v0.8.20 205dcebba, the commit the fork carries; upstream has no such mode)
- Commits: `7642595c3` `04467873f` `e3700b289` `76caecca7` `631845188` `7ce5b74b3` `3f1ab558c` `c8b3363c5` `94d6e17d6` `cbb36ad40` `1a094f93d` `de203971b` `5c9187447` `a87000f32` `598d9aa9e` `050b5f05c` `674eda806` `81a93132a` `5664b1c60` `e67ba303e` `946253e00` `55063cbb9`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Settings, Appearance, "Zen mode" offers a mode that takes this computer's window to the whole screen, hides the top bar until the pointer has rested on the screen's top edge for 300 ms, and folds the side panels away through the fold a card and the main message already use. It is entered and left by one command, `window.zen` (⌥⇧⌘Z, Ctrl+Alt+Shift+Z on Linux and Windows), also reached by the top bar's Zen button before Settings, View, Enter Zen Mode or Leave Zen Mode, command search, `infinitary-axi window run`, a connected program's `window_run`, and the first mate's `zen-mode` line; the switch is the first mate's `zen-mode-offered` line. A window left in Zen opens in it again, and on Linux and Windows leaving full screen the system's way leaves Zen; a Mac's simple full screen has no such leave. A Mac takes simple full screen, which stays on the current desktop; Linux and Windows take the system's full screen; a browser's page asks for its own. Turned off, the switch removes the button, key and words and leaves Zen. It is on by default.

## Why

The captain asked for a mode that takes the entire screen of the whole desktop area and reduces the wasted space within the visual.

## Where it lives

src/main/windowZen.ts (`followWindowZen`), src/main/mainWindow.ts, src/main/appMenu.ts (the View item), src/renderer/src/app/zenMode.ts, src/renderer/src/app/pageFullScreen.ts, src/renderer/src/app/appearance.ts (`zenOffered`, `zen`), src/renderer/src/app/TopBar.tsx, src/renderer/src/app/shellLayout.ts (the `zen` fold), src/renderer/src/design/styles.css, src/renderer/src/app/stage/fork_zenFill.ts and fork_zenFill.css (the card and message box fill), src/renderer/src/settings/AppearanceTab.tsx, the `window.zen` command in src/shared/keyboardCommands.ts with its refusal and shell command, the `zen-mode` and `zen-mode-offered` appearance lines, src/shared/contract-changes/zen-mode.md, src/shared/settingsPlaces.ts (the place of `zen-mode-offered`, which tests/settings-place-coverage.test.ts holds to the rows drawn), docs/renderer.md ("Zen mode"), docs/keyboard.md, docs/saved-data-compatibility.md ("Zen mode"), the docs site's settings page, tests/e2e/zen-mode.spec.ts, tests/browser/zen-mode.test.tsx, tests/browser/fork_zen-fill.test.tsx and src/main/windowZen.test.ts

## Checked against upstream

Upstream v0.8.20 205dcebba has no full-screen mode of its own; its View menu's Toggle Full Screen is Electron's role and changes nothing in the window.

## For the merge

Keep. Zen mode's default key was ⌥⌘Z until upstream v0.8.24 gave that key to `cards.clear-brought-over`; src/shared/keyboard.test.ts fails when a later upstream command takes ⌥⇧⌘Z too. No saved-data migration: the switch is its own `zen-mode-offered` row, written only while off, and the window's state its own `zen-mode` row, written only while on, under a named contract change. Under Zen the card, its list or conversation column and the message box fill the screen (zen-fill); packing the card's own rows is the next part of the plan (zen-pack). The fill changes only `CardLayer.tsx`, by a few hook lines (its reading-room block moved whole to `fork_maximizedReadingRoom.ts` as `useMaximizedReadingRoom`), which a merge keeps beside upstream's own changes to it.

Keep the `frameElement` line in tests/browser/freshPage.ts and its test in tests/browser/page-isolation.test.ts too: without them an earlier browser test's scroll moves the runner's page, and Zen mode's browser test then misses the top edge. Drop both if upstream's setup or Vitest itself stops that page scrolling.
