# Go to the card's reply reaches a task's Crewmate box, and two keys go to a box and clear it

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/fork_crewmateBox.ts` `src/renderer/src/settings/fork_ReplyKeyCrewmateRow.tsx` `src/shared/contract-changes/reply-key-crewmate.md` `tests/e2e/fork_crewmate-chat-key.spec.ts`

## What

On a task's own card, Go to the card's reply (⇧⌘L) shows the Crewmate tab from Info, Timeline, Cards, Files or Activity and puts the caret in the box that tells the crewmate something; on the Crewmate tab it puts the caret back in that box with its draft. Until the tab it shows is ready and the box takes focus, the window holds the letters, Backspaces and a closing Enter typed after the key, then types them into the box and presses the Enter there, so a voice command's words that follow the key at once still land and send. It does so while the task's record, as its card last read it, shows the task's crewmate started and the task open; a task no crewmate started, or a closed one, refuses the key as before, so nothing changes there. Two new window commands go to a box and empty its words as Select All and Delete would, undoably: Go to the card's reply and clear it (⌃⇧⌘L) and Go to the main message and clear it (⌃⌘L), each refused where its plain command is; Linux and Windows give them no default key, since Ctrl already holds ⌘'s place there. Settings → Keyboard's "Reply keys reach the Crewmate box" switch (`replyKeyCrewmate` in the look, the `reply-key-crewmate` settings row written only while off) is on by default, as the fork ships each feature asked for; off, the reply keys refuse on a task's card as upstream's do, and the first mate can read and turn it (`reply-key-crewmate` in src/shared/appearanceActions.ts).

## Why

The captain works by voice: Talon's "chat <words>" presses Go to the card's reply and types, and on a task's card the words should go to its crewmate. "change chat" and "change agent" should go to the Crewmate box or the main message and clear it to start over; one key that does both, refused where there is no box, never empties another box the way a Select All and Delete typed after a refused or late focus would. The Talon side is two lines beside the captain's own chat and agent commands, outside this repository.

## Where it lives

src/renderer/src/app/fork_crewmateBox.ts (`followShownTask`, `crewmateBoxTask`, `toCrewmateTab`, `withTypedAhead`, `focusEmptied`), src/renderer/src/app/shellCommands.ts (`toCardReply`, the `crewmateBox` window fact, the two new commands and `followShownTask`'s start in `followShellCommands`), src/renderer/src/app/commandRefusals.ts (`cardReplyRefusal`), src/shared/keyboardCommands.ts (`focus.card-reply-clear`, `focus.main-message-clear`), src/renderer/src/settings/fork_ReplyKeyCrewmateRow.tsx and KeyboardTab.tsx, src/shared/preferences.ts, src/core/storage/settingsStore.ts, src/renderer/src/app/appearance.ts, src/shared/appearanceActions.ts, src/shared/settingValues.ts, src/shared/settingsPlaces.ts, src/shared/panelSettings.ts, src/shared/panelChanges.ts, src/shared/panelChangePlace.ts, src/shared/personal/contracts.ts, src/core/connection/cardCompatibility.ts and viewHello.ts, src/shared/contract-changes/reply-key-crewmate.md, docs/keyboard.md ("Go to the card's reply"), docs/task-card-tabs.md ("Keys"), docs/saved-data-compatibility.md ("Reply keys reach the Crewmate box"), the docs site's tasks-and-crewmates page and generated keyboard tables, commandRefusals.test.ts, commandRows.test.ts, keyboard.test.ts, settingsStore.test.ts, core.settingsParity.forkSwitches.test.ts and tests/e2e/fork_crewmate-chat-key.spec.ts, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream release v0.8.25 5a1e12f1d refuses Go to the card's reply on a task's record and its Crewmate tab ("This card takes no reply") and sends it to the crewmate's box only from the Browser tab's dock; it has no command that empties a box.

## For the merge

Keep. Through a conflict in shellCommands.ts's `focus.card-reply` entry, keep upstream's reply path inside `toCardReply` with the fork's `toCrewmateTab` check first and its `withTypedAhead` wrap. Through a conflict in commandRefusals.ts, keep the `crewmateBox` fact's line in `cardReplyRefusal` before the held-entry refusal. Through a conflict in `followShellCommands`, keep `followShownTask`'s start and its stop. A new upstream command listed in keyboard.test.ts's `SHELL_COMMAND_IDS` or commandRows.test.ts's "card" lists keeps the two fork rows beside `focus.card-reply`.
