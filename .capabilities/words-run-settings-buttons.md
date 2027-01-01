# The captain's typed words run the Settings buttons that were their click alone

- Status: kept (upstream main 7fdd090c2 and release v0.8.17 keep these buttons as the captain's click in `ACTION_EXCEPTIONS`)
- Commits: `5c26a6e4a` `ae57ec3d8`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Each consent and destructive channel that `ACTION_EXCEPTIONS` excused as the captain's click is a `yours` catalog line in `src/shared/wordsSettingsActions.ts`, or, for changing a computer's address, moving the first mate, keeping one of two first mates and forgetting a kept job, the change of the existing card line in `src/shared/handoverActions.ts`, run by the first mate on the captain's cited typed words: updating the app on a computer, installing or putting off an update, moving the first mate, keeping one of two first mates, pausing, removing or reticking a connected program, choosing where web searches go, removing kept files, a kept job, the usage connection, a search service, a paired browser or what a move set aside, getting the browser door's Tailscale certificate, the Video generation row, and adding, updating or turning back on a panel or runbook from the shared list, and the rest. Removing an added panel is claimed by `panel-remove`, since `personalize` already does it. A line in `wordsSettingsActions.ts` has a value that is the button's own request list, read by that channel's own schema.

Acts that cannot be undone read back first (`WORDS_DANGER`, `ActionLine.says`), and so does turning back on an item the shared list withdrew as harmful. Words that came through any connected program never pause, retick, remove or end the answer page of a program, so a program cannot change its own place; for the other lines it runs only what the program ticked (`wordsConsentKinds`). A client's answer link runs only to end it, since making or copying one puts its key in a message, and an allowance reader's command is read back whole.

The check, cancel and discover steps of a sign-in the captain started run on words, with a draft's or account's id and no key or code. These stay outside, each with its named reason in the list in `wordsSettingsActions.test.ts`: `inf:secrets:decide` (a device's signature), `inf:update:hold` (the window's own hold), `inf:app:reset-prepare` and `inf:home-reset:start` (the system's own confirmation), `inf:local-yes:answer` and `inf:local-yes:end` (the person at that computer), the five `inf:card-links:*` changes, `post-switch` among them, and `inf:card-link-input:remove` (a card anyone with its link opens), `inf:firstmate:interrupt` and `inf:firstmate:try-again` (the first mate's own turn), `inf:settings:runbooks:apply`, `inf:settings:project-panels:apply`, `inf:settings:project-panels:set` and `inf:plugins:allow` (a repository's own runbook or panel, granted only at the commit Settings showed), `inf:settings:live-voice:set` (its approval screen and test call), `inf:task:switch-effort` (the task record's own Change now or Keep), `inf:auth:install-client` (the person's Install on the named computer), `inf:admin-step:home` (the controlling computer's own program, after the person reviewed the step there), `inf:plugins:pressed` (the press itself in a panel's page) and `inf:browsers:push` (a paired browser's own subscription, after its own notification question).

## Why

The captain works by voice and finds the Settings buttons hard to reach: what they say should have the authority of the click.

## Where it lives

src/shared/wordsSettingsActions.ts, src/shared/wordsAuthority.ts (`WORDS_DANGER`, `WORDS_ABOUT_PROGRAMS`, `wordsConsentKinds`), src/shared/actionCoverage.ts, src/shared/actionLine.ts (`ActionLine.says`), src/shared/panelChanges.ts, src/shared/panelSettings.ts, src/core/pi/appTools.ts (the readback), src/shared/handoverActions.ts, src/core/dispatcher.ts (`unqueued`), src/core/dispatcher/catalogDispatch.ts (`trailOnWords`), primitives/app-actions.md, docs/orchestrator-contract.md, docs/connector.md

It edits files shared with upstream: src/shared/actionCoverage.ts, src/shared/actionLine.ts (the `says`, `unqueued` and `trailOnWords` fields), src/shared/actions.ts, src/shared/crewActionsActions.ts, src/shared/panelChanges.ts, src/shared/panelSettings.ts, src/shared/handoverActions.ts, src/core/dispatcher.ts, src/core/dispatcher/catalogDispatch.ts, src/core/pi/appTools.ts.

## Checked against upstream

Upstream main 7fdd090c2 and release v0.8.17 keep every one of these channels in `ACTION_EXCEPTIONS` and have no `words` citation.

Upstream main a5f3b9c006 added 14 more such channels. Five are lines here: `hooks-change`, `home-update-check`, `home-update-channel`, `update-password-free-off` and `image-generation-set`. Two are claimed by the lines whose tools already do them: `inf:settings:runbooks:remove` by `panel-remove` and `inf:task:switch-model` by `task-actions`. The other seven stay outside, as listed under What.

Upstream release v0.8.23 added nine more to `ACTION_EXCEPTIONS`. Seven are lines here: `set-aside-remove`, `browser-remove`, `browser-tailscale-certificate`, `video-generation-set`, `listing-add`, `added-update` and `added-turn-on`. The first three and `added-turn-on` read back first: what a move set aside goes for good, a removed browser needs a new link, the certificate writes the computer's Tailscale name into public certificate logs, and a turned-on item serves again though the list called it harmful; the readback never names the Tailscale name, an address. `listing-add`, `added-update` and `added-turn-on` need a program's `install` consent, as the consent card's add does. `inf:settings:added-panels:remove` is claimed by `panel-remove`, as `inf:plugins:remove` is. `inf:browsers:push` stays, as listed under What. It also added `inf:browsers:notify-here` to `HOST_ACTION_EXCEPTIONS` as consent, the window's own press that has its browser ask to show notifications, which stays the window's.

## For the merge

Keep. A channel upstream adds to `ACTION_EXCEPTIONS` as consent or destructive takes a line in `wordsSettingsActions.ts` here, or a named ground in the list that stays (`wordsSettingsActions.test.ts`).
