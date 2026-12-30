# Saying a card button's label presses it

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `ddbd02b73` `c31fa71cf` `a86f31d96` `e3e642aa7` `4322e8776` `2223a3eac` `1dc056b8a` `5a6020a84` `41e365602` `3521d389c` `34eb78592` `7575b410a` `467ae9224` `95b4cdfca` `b7ffa6c4d` `57c8f52ba`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `talon/infinitary_buttons.py` `talon/infinitary_buttons.talon` `talon/infinitary_card_words.py` `src/shared/cardButtonWords.ts` `src/main/commandServer/talonState.ts` `src/main/commandServer/talonDoorSwitch.ts` `src/renderer/src/commandServer/talonState.ts` `tests/talon-card-buttons.test.ts` `tests/e2e/talon-card-buttons.spec.ts`

## What

With Talon, saying the whole label of a footer button on the card in front presses it. The window writes `talon-state.json` in the Talon door's folder, `talon/infinitary_buttons.py` turns its labels into spoken words, and a said label sends the door request `infinitary.pressCardButton {card, version, button}`, refused for a changed card, an off button or a shared label. A switch in Settings, Keyboard, Say card buttons, is on by default and saved as its own row `settings.cardButtonWords`; the door's folder opens while it or Cursorless is on.

## Why

A person who speaks to Infinitary can answer the card in front without a hat or a key number.

## Where it lives

The files above, src/shared/channels/settings.ts and shell.ts, src/core/storage/settingsStore.ts, src/shared/hatsActions.ts (the catalog line), src/renderer/src/settings/KeyboardTab.tsx (the row), src/renderer/src/app/shellCommands.ts (the press), src/main/commandServer/commandServerDoor.ts and src/main/mainWindow.ts (the door's switch), docs/talon-door.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Talon door.

## For the merge

Keep. Regenerate the phone contract, `docs/contract.json` and the compiled messages after the merge.
