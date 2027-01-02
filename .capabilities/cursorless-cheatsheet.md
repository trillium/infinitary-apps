# A Cursorless cheatsheet page, served over HTTP, lists what the window's spoken commands do

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `e522d0bbf` `0cb32e153` `2fecfcf08` `b225e834e` `56b77b1e5` `d14dae0f1` `93911816d` `16c2a8b46` `5cadacfab` `fdb43b314`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork_cursorless-cheatsheet/` `src/renderer/src/hats/fork_cheatsheetPage.ts` `src/shared/cursorlessCheatsheet.ts` `src/shared/cursorlessWords.ts` `src/main/cursorless/spokenForms.ts` `src/renderer/src/hats/cheatsheetWords.ts` `src/renderer/src/hats/cursorlessSupport.ts` `src/renderer/src/hats/fork_ownRefusal.ts` `src/renderer/src/hats/cheatsheetBuild.ts` `src/renderer/src/hats/cheatsheetState.ts` `src/renderer/src/cursorless/lib-common/cheatsheet/` `docs/hats.md` `tests/browser/cursorless-cheatsheet.test.ts` `tests/browser/fork_cursorless-refusal-words.test.ts` `src/renderer/src/hats/fork_cheatsheetPage.test.ts` `tests/fork_talon-cheatsheet.test.ts` `tests/e2e/cursorless-cheatsheet.spec.ts`

## What

Cursorless's own cheatsheet page for what Infinitary's window answers, served over HTTP from one of the person's computers and opened in the browser, as Cursorless opens its own. Open Cursorless cheatsheet (`hats.cheatsheet`, ⌃⌥/ on a Mac) and Talon's `cursorless.showCheatsheet` request open the address saved as the Cheatsheet page of Settings → Keyboard → Cursorless (its own saved row, `settings.cursorlessCheatsheetPage`, channels `inf:settings:cursorless-cheatsheet-page:*`, contract change `cursorless-cheatsheet-page`, the first mate's `cursorless-cheatsheet` line), with the Cursorless switch on or off. `talon/infinitary_cursorless.py` overrides cursorless-talon's cheat sheet action in Infinitary's window so it sends that request instead of asking for a local file. `scripts/fork_cursorless-cheatsheet/` writes the page (Cursorless's template with `buildCheatsheetData`'s rows from one typed support table, in the person's own Talon words, and a Refused section naming what the window refuses by the person's word) and serves it: `refresh.sh` copies `~/.cursorless/state.json` from the computer Talon runs on, `serve.sh` binds the tailnet address, and `install.sh` runs both as the launch agents `com.trillium.cursorless-cheatsheet` and `.refresh`.

Earlier this was a right-rail Cursorless panel with a wide in-app card and a Cheatsheet panel switch. The panel and card are gone; the switch's row and its `inf:settings:cursorless-cheatsheet:*` requests stay answered by the core for older windows, since a request leaves the contract only in a major change. The `cursorless.cheatsheet` read and its host channel `inf:cursorless:spoken-forms` stay as a published panel read; a paired browser, whose page can read no file, answers it as a file that cannot be read (src/web/fork_standIns.ts). The Talon door and the window's editor read the same channel when they refuse an action by name, so the refusal Talon prints and the hat status line shows names the action by the person's own Talon word.

## Why

Cursorless has a help page of what it supports; a person who speaks to Infinitary needs the same page for what works there. The captain asked for it as Cursorless does it, a full page served over HTTP, never a panel.

## Where it lives

scripts/fork_cursorless-cheatsheet (page, template, serve, refresh, install), src/renderer/src/hats/fork_cheatsheetPage.ts (the page's sections and HTML), src/renderer/src/hats/cheatsheetBuild.ts and cursorlessSupport.ts (the rows), src/renderer/src/hats/cheatsheetState.ts (the row and the open), src/shared/personal/panelReadNames.ts (`cursorless.cheatsheet`), src/shared/hatsCommands.ts and the `hats.cheatsheet` line in upstream's src/shared/keyboardCommands.ts, src/renderer/src/app/shellCommands.ts and commandRefusals.ts (the command and the door's answer before the Cursorless switch), src/renderer/src/commandServer/runRequest.ts, src/core/storage/settingsStore.ts and src/core/dispatcher/fork_handlers.ts (the row), src/shared/fork_reads.ts (the read entry, spread into reads.ts), src/shared/personal/fork_cheatsheetContracts.ts (the panel types), src/main/view/hatsGate.ts and src/main/view/viewBackend.ts (a home without the change), src/shared/hatsActions.ts (the catalog line), src/renderer/src/settings/CursorlessRows.tsx (the row), talon/infinitary_cursorless.py, docs/hats.md, docs/talon-door.md, docs/keyboard.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Cursorless support of any kind.

## For the merge

Keep. Regenerate the phone contract, `docs/contract.json`, the personal-panel environment and the compiled messages after the merge.

The Cheatsheet page row has its place in upstream's src/shared/settingsPlaces.ts as `cursorless-cheatsheet` (Keyboard, after `cursorless`), which tests/settings-place-coverage.test.ts holds to the rows drawn. Keep that place through any merge that moves the Cursorless rows.
