# Cursorless cheatsheet panel

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `e522d0bbf` `0cb32e153` `2fecfcf08` `b225e834e` `56b77b1e5` `d14dae0f1` `92735703e` `16c2a8b46`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/panels/cursorless/` `src/shared/cursorlessCheatsheet.ts` `src/shared/cursorlessWords.ts` `src/main/cursorless/spokenForms.ts` `src/renderer/src/hats/cheatsheetWords.ts` `src/renderer/src/hats/cursorlessSupport.ts` `src/renderer/src/hats/cheatsheetBuild.ts` `src/renderer/src/hats/cheatsheetState.ts` `src/renderer/src/cursorless/lib-common/cheatsheet/` `scripts/generate-cursorless-cheatsheet.ts` `docs/hats.md` `tests/browser/cursorless-cheatsheet.test.ts` `tests/browser/fork_cursorless-cheatsheet-notes.test.tsx` `tests/e2e/cursorless-cheatsheet.spec.ts` `tests/helpers/phoneCheatsheetOff.ts`

## What

A right-rail panel, Cursorless, with a Find field and a short list of actions, scopes and hat mode keys, and a wide card in Cursorless's own cheatsheet layout drawn in Infinitary's tokens. Open cheatsheet (header button and command, ⌃⌥/) opens the card. It lists only what the window answers, from one typed support table over every Cursorless action id, which the Talon door and the window's editor read for their refusals too. The panel waits on the Cursorless switch and a new Cheatsheet panel switch (Settings → Keyboard → Cursorless, on by default, saved as its own row `settings.cursorlessCheatsheet`), and declares no presence of its own, so it is on its rail as soon as both are on. The page shows the person's own Talon words from `~/.cursorless/state.json` on the window's own computer (host channel `inf:cursorless:spoken-forms`, read `cursorless.cheatsheet`) and says in its subtitle when it falls back to Cursorless's. Its Notes name the actions the window refuses by name, and the message box note the actions that work in a card's text box, in the person's own words. Talon's `cursorless.showCheatsheet` request runs the command, and `talon/infinitary_cursorless.py` overrides cursorless-talon's cheat sheet action in Infinitary's window so no browser tab opens.

## Why

Cursorless has a help page of what it supports; a person who speaks to Infinitary needs the same page for what works there.

## Where it lives

src/panels/cursorless (manifest, panel, card, generated data), src/shared/surfaces.ts and src/shared/plugins/frameLib.ts (the folder and its gate), src/core/personal/appPanelsServed.ts and src/renderer/src/plugins/builtin/index.ts (the gate on each side), src/core/storage/settingsStore.ts and the `inf:settings:cursorless-cheatsheet` channels (the switch), src/main/view/hatsRequests.ts (the switch's requests refused to a home without it), src/shared/hatsActions.ts (the catalog line), src/renderer/src/settings/CursorlessRows.tsx (the row), src/renderer/src/commandServer/runRequest.ts (the door), talon/infinitary_cursorless.py, src/renderer/src/hats/cursorlessSupport.ts, docs/hats.md, docs/talon-door.md, docs/keyboard.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Cursorless support of any kind.

## For the merge

Keep. Regenerate the phone contract, `docs/contract.json`, the personal-panel environment and the compiled messages after the merge. Keep the phone test home's `seedCheatsheetOff(userData)` call in `tests/helpers/phoneHome.ts`, before its core boots: a computer serves the Cursorless panel to a phone, and without the call the iPhone and iPad panels and project-filter parts wait for a Panels tab that never leaves. Keep the browser test homes' `seedCheatsheetOff(home)` call in `bootAndRead` in upstream's `tests/helpers/browserFreshHome.ts`, beside `saveHatsLineHeightOff`: the panel stands on the right rail as soon as its gate opens, and without the call every browser test window draws it, which narrows measured layouts and leaves its frame's `inf:frames:alive` ask unanswered.

Its Settings switch, `cursorless-cheatsheet`, has its place in upstream's src/shared/settingsPlaces.ts (Keyboard, after `cursorless`), which tests/settings-place-coverage.test.ts holds to the rows drawn. Keep that place through any merge that moves the Cursorless rows.
`appPanelGates` always answers the `cursorless-cheatsheet` gate, shut with no settings to read, so upstream's src/core/runbooks/runbooks.scanReads.test.ts lists it in the gates it expects. Keep it there when upstream edits that test.
