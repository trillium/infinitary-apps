# A chosen program can change settings itself

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: `02c6c5ab7` `e24bf8cc0`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream serves its app actions to a connected program the captain chooses
- Forwarded: no
- Present in the tree: `src/core/connector/fork_adminControls.ts` `src/core/connector/fork_adminActs.ts` `src/core/connector/fork_adminAsks.ts` `src/shared/fork_hostActs.ts` `src/renderer/src/app/fork_windowOpens.ts` `src/core/accounts/fork_moveSignIn.ts` `docs/helper/fork_admin-controls.md`

## What

A service holding `adminControls` in `connector.json` is served `app_state`, `app_change`, `give_secret` and `move_sign_in`.
`app_change` also runs the settings the action catalog leaves to the captain's click: at once where the change is harmless, and otherwise only after the captain presses Allow on a card the app writes, which no program and no call's voice presses.
The settings a window's own program keeps ride the window ask as a second word, under the `admin-host-acts` contract change.

## Why

The captain asked for the program they talk to to change account settings and move sign-ins between their computers itself.
They later asked that no setting be closed to that program: where a change needs their consent it asks them, and it is never refused because the setting was a click's alone.

## Where it lives

src/core/connector/fork_adminControls.ts, src/core/connector/fork_adminActs.ts, src/core/connector/fork_adminAsks.ts, src/core/connector/fork_adminRecord.ts, src/shared/fork_adminAsk.ts, src/shared/fork_hostActs.ts, src/shared/channels/fork_ownWindow.ts, src/shared/contract-changes/admin-host-acts.md, src/renderer/src/app/fork_windowOpens.ts, src/main/fork_hostActs.test.ts, src/core/accounts/fork_moveSignIn.ts, src/core/connector/store.ts, src/core/connector/connector.ts, src/core/connector/connectorTools.ts, src/core/connector/grants.ts, src/core/connector/fork_startBindings.ts, tests/e2e/fork_admin-consent.spec.ts, docs/helper/fork_admin-controls.md

Hooks in upstream files: `src/shared/channels/ownWindow.ts` (the window open ask's declaration, one line naming `windowOpenChannel`), `src/core/windowRunChannels.ts` (`hostActOn`, the window ask's second word), `src/main/windowRuns.ts` and `src/shared/windowRun.ts` (the ask's `host`), `src/renderer/src/app/shellCommands.ts` (one call of `answerWindowOpen`) and `src/core/orchestrator/voiceClickOnly.ts` (a call's voice never presses the consent card).

## Checked against upstream

Upstream's connected programs change settings only through the first mate, on cited words.

## For the merge

Keep. A new catalog line that only the captain's click runs needs an act in `ADMIN_ACTS`, with `consent: true` unless the change is harmless.
A new setting of a window's own program needs a `HOST_ACTS` name and its case in `fork_windowOpens.ts`.
If upstream changes the window ask's `open` kind, keep its second word and the `admin-host-acts` change.
