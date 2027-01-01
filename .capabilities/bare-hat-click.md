# Saying a hat alone clicks what it is on

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: none yet
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `talon/fork_infinitary_bare_hat.py` `talon/fork_infinitary_bare_hat.talon` `talon/fork_infinitary_bare_hat_words.py` `src/shared/fork_bareHatClick.ts` `src/renderer/src/commandServer/fork_clickHat.ts` `src/renderer/src/commandServer/fork_bareHatState.ts` `src/renderer/src/commandServer/fork_caretInTextField.ts` `tests/fork_talon-bare-hat.test.ts` `tests/browser/fork_bare-hat-click.test.ts` `tests/e2e/fork_bare-hat-click.spec.ts`

## What

With Talon, saying one Cursorless hat alone, such as air, bat or blue air, clicks the button, link, choice or text box its word is in, as follow air does; where no control holds the word the window answers with the hat's character and Talon presses the key the words pressed before. A switch in Settings, Keyboard, Cursorless, on by default and saved as its own row `settings.cursorlessBareHat`, turns it off. The window tells Talon the switch in `talon-state.json` as `bareHatClick`, and the door request is `infinitary.clickHat`.

## Why

A person who speaks to Infinitary can press what a hat names without the word follow.

## Where it lives

The files above, src/shared/channels/settings.ts, src/shared/ipc.ts, src/core/storage/settingsStore.ts, src/shared/hatsActions.ts (the catalog line), src/renderer/src/settings/CursorlessRows.tsx (the row), src/renderer/src/commandServer/talonState.ts and runRequest.ts, talon/infinitary_buttons.py (sets both tags), src/shared/fork_changePresses.ts (the press class), src/renderer/src/app/typingMarkState.ts (a frame's word on a text field), src/renderer/src/hats/windowEditor.ts, src/renderer/src/hats/hatActions.ts, src/shared/plugins/frameHatsScript.ts and ios/Infinitary/CardRuntime/cardHost.ts (follow on a text box word places the caret, for every caller), docs/talon-door.md, docs/hats.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Talon door.

## For the merge

Keep. The shared follow change reaches upstream files (windowEditor.ts, hatActions.ts, frameHatsScript.ts, cardHost.ts), which the next upstream merge must carry. Regenerate the phone contract, `docs/contract.json` and the compiled messages after the merge.
