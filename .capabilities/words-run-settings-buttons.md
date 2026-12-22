# The captain's typed words run the Settings buttons that were their click alone

- Status: kept (upstream main 7fdd090c2 and release v0.8.17 keep these buttons as the captain's click in `ACTION_EXCEPTIONS`)
- Commits: `5c26a6e4a`
- Upstream change: none

## What

Each consent and destructive channel that `ACTION_EXCEPTIONS` excused as the captain's click is a `yours` catalog line in `src/shared/wordsSettingsActions.ts`, or, for changing a computer's address, moving the first mate, keeping one of two first mates and forgetting a kept job, the change of the existing card line in `src/shared/handoverActions.ts`, run by the first mate on the captain's cited typed words: updating the app on a computer, installing or putting off an update, moving the first mate, keeping one of two first mates, pausing, removing or reticking a connected program, choosing where web searches go, removing kept files, a kept job, the usage connection or a search service, and the rest. A line in `wordsSettingsActions.ts` has a value that is the button's own request list, read by that channel's own schema.

Acts that cannot be undone read back first (`WORDS_DANGER`, `ActionLine.says`). Words that came through any connected program never pause, retick, remove or end the answer page of a program, so a program cannot change its own place; for the other lines it runs only what the program ticked (`wordsConsentKinds`). A client's answer link runs only to end it, since making or copying one puts its key in a message, and an allowance reader's command is read back whole.

The check, cancel and discover steps of a sign-in the captain started run on words, with a draft's or account's id and no key or code. These stay outside, each with its named reason: `inf:secrets:decide` (a device's signature), `inf:update:hold` (the window's own hold), `inf:app:reset-prepare` and `inf:home-reset:start` (the system's own confirmation), `inf:local-yes:answer` and `inf:local-yes:end` (the person at that computer), the four `inf:card-links:*` changes (a card anyone with its link opens) and `inf:settings:live-voice:set` (its approval screen and test call).

## Why

The captain works by voice and finds the Settings buttons hard to reach: what they say should have the authority of the click.

## Where it lives

src/shared/wordsSettingsActions.ts, src/shared/wordsAuthority.ts (`WORDS_DANGER`, `WORDS_ABOUT_PROGRAMS`, `wordsConsentKinds`), src/shared/actionCoverage.ts, src/shared/actionLine.ts (`ActionLine.says`), src/shared/panelChanges.ts, src/shared/panelSettings.ts, src/core/pi/appTools.ts (the readback), src/shared/handoverActions.ts, src/core/dispatcher.ts (`unqueued`), src/core/dispatcher/catalogDispatch.ts (`trailOnWords`), primitives/app-actions.md, docs/orchestrator-contract.md, docs/connector.md

It edits files shared with upstream: src/shared/actionCoverage.ts, src/shared/actionLine.ts (the `says`, `unqueued` and `trailOnWords` fields), src/shared/actions.ts, src/shared/crewActionsActions.ts, src/shared/panelChanges.ts, src/shared/panelSettings.ts, src/shared/handoverActions.ts, src/core/dispatcher.ts, src/core/dispatcher/catalogDispatch.ts, src/core/pi/appTools.ts.

## Checked against upstream

Upstream main 7fdd090c2 and release v0.8.17 keep every one of these channels in `ACTION_EXCEPTIONS` and have no `words` citation.

Upstream main a5f3b9c006 added 14 more such channels. Five are lines here: `hooks-change`, `home-update-check`, `home-update-channel`, `update-password-free-off` and `image-generation-set`. Two are claimed by the lines whose tools already do them: `inf:settings:runbooks:remove` by `panel-remove` and `inf:task:switch-model` by `task-actions`. The other seven stay outside, as listed under What.

Upstream main c6e78e76da also adds `inf:task:switch-effort` as an exception, beside `inf:task:switch-model`. The merge claims it on the `task-actions` words line in `src/shared/actions.ts`, as it claims `inf:task:switch-model`, and drops the exception, so `src/shared/wordsSettingsActions.test.ts` has no stay entry for it.

## For the merge

Keep. A channel upstream adds to `ACTION_EXCEPTIONS` as consent or destructive takes a line in `wordsSettingsActions.ts` here, or a named ground in the list that stays (`wordsSettingsActions.test.ts`).
