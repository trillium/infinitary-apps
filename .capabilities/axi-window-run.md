# infinitary-axi window run and the spare command process

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162; every command, targets and screens with upstream main 9d6fd513b and release v0.8.18 3941e74d6)
- Commits: `92a86ab12` `3a70dcbb0` `51cf7f4a3` `22148dd54` `96f7c88fd` `b7c95c17f` `f24ec0359` `38b0eeb37` `9a9358ab8` `7d514344e` `edd50ac75` `772596a7a` `b527f9c17` `73df44cb6` `08d252b4a` `bc7a3241c` `f3b496b95` `a26fd6d15` `29deb083b` `119f74b74` `61fcc195c` `947cf2d1c` `c85028c8d` `61d2c9d07` `27105e976` `cd7fa1d39` `c84c74e82` `2a1edc22b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

`infinitary-axi window run <id>` runs one window command from outside the window, as pressing its key or choosing it in command search would. It takes every command of the keyboard catalog and every panel's command, including those that press or close a card, edit a message, or change saved or running state, such as Done, Pause all automations, Take or return browser control and Save what the viewer shows. No command is refused for what it does: an id that is no command is refused as unknown, and a screen that cannot run a command at that moment says why in its own words. A message command runs only while a message field has the caret.

`--target` takes a go-to command straight to a card id, a task key or a panel id. `--on` names the screen: this computer's window (the default), another computer's, a phone or the web view's page used last. The iPhone and Android apps answer a run for next and previous card, Go to a card, Go to a task, the task record's tabs, the message box and the shown card's Done and Decline, each through the navigation their links and buttons use; every other id is answered in words that it is not on the phone, and a phone with no live connection is answered by the first mate as not open. A web view page that only watches takes only the commands that navigate or show. `--front` first brings forward the window of the computer the command runs on, or for a web view page the window serving it. A run exits 0 when it ran, 1 when the screen refused it or is not open, and 2 for an id, target or screen that does not exist.

`window commands` lists every command a screen takes, with its words, its keys, what it takes and why it cannot run now. It prints the whole list unless `--limit` is given. Command search has Go to a task and Go to a panel, each with its own picker.

A connected program reaches the same two as `window_commands` and `window_run`, under their own ability, `commands` (Run Infinitary's commands on your screens). Pressing a card's button that way also needs the `answer` ability, and the button's consents are checked as `choose` checks them. A program the crew started is refused `window run`, even while Let the crew run it is on (crew-runs-infinitary-axi.md).

On a computer whose window controls another first mate, the window's own door (`<data folder>/local-door`) answers every window run for this computer from the window itself, `card open --newest`'s included (card-open-newest.md), with no trip to that first mate, and relays every other request, `mcp-call` and `card open --newest`'s reads of the cards included, to the first mate over the window's connection as the captain at this computer; it refuses the crew's programs always (Let the crew run it is the first mate's door's switch) and obeys the first mate's command switch.

The captain's door keeps a spare command process once a `window` command has answered, so the captain's next command skips a process start.

## Why

A voice control program or a script needs to run the window's own commands by id. Without it, such a program presses keys: it opens command search and types a command's words where the person sees them, and they can land in the wrong field.

It first took only the commands that navigate or show. The captain then chose every command, so that a program reaches what the keyboard reaches, and c85028c8d removed the refusals on purpose.

## Where it lives

src/shared/windowRun.ts, src/core/windowRunChannels.ts, src/main/windowDoor.ts, src/core/axi/commandRelay.ts, src/main/windowRuns.ts, src/main/shellWindowRuns.ts, src/renderer/src/app/goTo.ts (a place by its id or key), the phone side (ios/Infinitary/InfinitaryKit fork_PhoneWindowRuns.swift and the app's fork_PhoneRunBridge.swift; android/kit PhoneWindowRuns.kt; docs/ios.md, docs/android/fork_screen-commands.md), src/core/axi/cardWords.ts, src/shared/contract-changes (window-run.md, window-run-front.md, window-run-screens.md, window-run-phone.md), tests/e2e/window-run-from-outside.spec.ts, docs/keyboard.md ("From outside the window"), docs/axi-commands.md

It also edits files shared with upstream: src/core/axi/captainCommands.ts (the `window` command), src/core/axi/channel.ts (the spare process), src/core/viewWindows.ts, src/core/dispatcher.ts, src/core/connection (cardCompatibility.ts, viewHello.ts), src/main (app.ts, besideWindow.ts, shell.ts, ipc/index.ts, view/localWindow.ts, view/viewBackend.ts), src/preload/api.ts, src/renderer/src/app (shellCommands.ts, CommandSearch.tsx, commandRefusals.ts, store.ts, stage/CardList.tsx, stage/StackedCard.tsx), src/renderer/src/cards/taskLinks.ts, src/renderer/src/design/core/ComposerField.tsx, the phone apps' own files (Android HomeScreen.kt, PhoneWorkspace.kt, PhoneSession.kt and PhoneHello.kt; iPhone PhoneCards.swift, PhoneCardActions.swift, PhoneWorkspace.swift and ReadOnlySession.swift), src/shared (keyboardCommands.ts, windowAsks.ts, windowApi.ts, actionCoverage.ts, ipc.ts, channels/ownWindow.ts, channels/shell.ts), and the catalogs. The `commands` ability is in the connector's files (axi-connector.md), and the browser page's side in the web view's (web-view.md).

## Checked against upstream

git grep for windowRun and 'infinitary-axi window' over upstream main 9eb601623 finds only an unrelated test. Its axi commits 0e7363d73, 5c1f0784f, a50137c8f, 4d03c5a9e and 0c5730612, which the fork has carried since 7fdd090c2, add and fix other commands and do not add a window run.

Upstream main 9d6fd513b and release v0.8.18 still have no window run: the same grep finds only src/core/placed/diskBrakeWindow.test.ts, a disk test with a helper of that name. Three upstream commits since 7fdd090c2 meet it: 77e1ac07b adds Find a setting to command search, 202e491df removes the `updates.now` and `devices.update-now` commands, and f0b45730f adds a field to the integrations list that older windows cannot read.

## For the merge

Keep, and add no refusal list: `windowRunRefusal` in src/shared/windowRun.ts refuses only an id that is no command, on purpose. A command upstream adds to the catalog runs from outside with no edit there, and its own refusal in src/renderer/src/app/commandRefusals.ts says when it cannot run.

77e1ac07b clashes in src/renderer/src/app (shellCommands.ts, CommandSearch.tsx, store.ts, commandRefusals.ts) and src/shared (keyboardCommands.ts, keyboard.test.ts). Keep both: upstream's `only` and starting words in place of the cards-only flag, the fork's `picks` ("task" or "panel") for the two pickers, and `tasks.go-to` and `panels.go-to` beside `settings.find`. An open picker lists only its places, so leave upstream's settings rows out of it as well as the commands, first mates, projects and cards. It also clashes in the docs site's twelve keyboard.mdx pages (docs-site/src/content/docs), where Go to a task and Go to a panel meet Find a setting. The merge helper leaves those to you: once keyboardCommands.ts and the catalogs are merged, `node scripts/docs-site-keyboard.ts` rewrites every page with all three rows.

f0b45730f clashes twice in src/core/connection/cardCompatibility.ts: keep the fork's `COMMANDS_ABILITY_UNREAD` beside the connector's other unread names, and upstream's `runsAt`.

202e491df clashes in none of window run's own lines. Apart from generated files, its clashes are in the update and devices code, with their tests, docs and words; phone-presses-update-it.md says how to resolve the ones that meet that change. It also leaves src/core/core.settingsParity.test.ts asking `window run` for `updates.now`, which is then no command: ask for another command that changes state, such as `updates.later`.

Upstream's home-only ledger, scripts/home-only-ledger.ts (in v0.8.20), counts each core request only the first mate's own window may ask. `inf:window:run` and `inf:window:commands` are the fork's and sit there as `tool`: the command door and a connected program ask them, never a captain control in Settings. Keep both rows when upstream edits the ledger, and remove them only if the window commands open to every controlling window.

src/core/helper/conversations.ts keeps two lists of a work run's shell groups: the fork's own, which writes `shell-groups.json` for the window's door, and the one upstream's yes door reads (`options.shellGroups`, from f7c00bda0). Every shell goes to both through the one `shellGroups` there (`toEachShellGroups`). Drop upstream's `...(options.shellGroups ? { shellGroups: options.shellGroups } : {})` where a merge brings it back to the job manager or the task browsers: beside the fork's line it replaces the fork's list, and the file stays empty, as it did after the v0.8.20 merge.

The `window` command's code lives in src/core/axi/windowProgramCommands.ts with the connector's `program` command (axi-connector.md); captainCommands.ts keeps the command's entry, which runs it.
