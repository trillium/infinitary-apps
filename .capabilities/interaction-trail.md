# An interaction trail of each press, exported from the Help menu

- Status: kept (compared with upstream main bfa628bf0)
- Commits: `db5da7941` `c1020ac19`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/interactionTrail` `docs/interaction-trail.md`

## What

The window records each press: the control by its markup hooks, where it sits, what the window showed, each request it started, and whether it ended in success, a no-op or an error, with errors and their stacks tied to the press. One 16-character id follows the press from the window through the app's process to the first mate on another computer, which keeps its own side when it lists the `interaction-trail` contract change. Every record carries the app's version, build and system and the controlled first mate's version, and the app asks the first mate whether the pressed card and task exist there. Export Interaction Trail… in the Help menu, and the `trail.export` command, save the last ten minutes of both sides as one JSON file in Downloads.

## Why

A press that does nothing in a window controlling a first mate on another computer (Show the card on a Waiting-on-you card) left no record that could prove where it stopped or whether the two versions differed.

## Where it lives

src/core/interactionTrail, src/main/ipc/trail.ts, src/main/ipc/trailSelf.ts, src/main/buildIdentity.ts, src/renderer/src/cards/recordBodyActions.ts, src/preload/trail.ts, src/renderer/src/app/interactionTrail.ts, src/renderer/src/app/trailElement.ts, src/renderer/src/frameRealm/trailClicks.ts, src/shared/interactionTrail.ts, src/shared/contract-changes/interaction-trail.md, src/core/dispatcher/homeSelfHandlers.ts, docs/interaction-trail.md, the docs site's Get help page in every language; it also edits files shared with upstream: src/main/ipc/registry.ts (the invoke follower), src/main/ipc/index.ts, src/main/shell.ts (`shownId`), src/main/work.ts (its build identity read moved to `buildIdentity.ts`, which the trail shares), src/main/app.ts, src/main/appMenu.ts, src/main/view/viewBackend.ts, src/core/connection (connection.ts, connectionTypes.ts, stagedText.ts), src/core/devices/homeLink.ts, src/core/dispatcher.ts (its `inf:app:healthcheck` handler moved to `homeSelfHandlers.ts`, so the file stays under the size warning line), src/core/paths.ts, scripts/limits.ts, src/shared/connection.ts, src/shared/channels (shell.ts, upkeep.ts), src/shared/keyboardCommands.ts, src/shared/windowRun.ts, src/shared/windowApi.ts, src/shared/actionCoverage.ts, src/preload (api.ts, index.ts), src/renderer/src/main.tsx, src/renderer/src/frameRealm/runtime.tsx, src/renderer/src/plugins (panelActions.ts, frames/FrameMount.tsx), src/renderer/src/cards/RecordCard.tsx (its body's action ids moved to `recordBodyActions.ts`, which the trail reads), src/renderer/src/app (shellCommands.ts, commandRefusals.ts), and the catalogs and glossaries

## Checked against upstream

Upstream main bfa628bf0 has no path that records presses, ties a request to the press that started it, or exports such a record; its only correlation ids are the panel bridge's request ids.

## For the merge

Keep. Upstream changes to the invoke registry, `HomeLink.send`, the connection's `answer` or `packInvokeFrames` meet this change: keep the follower, the `trail` field and the contract change gate, and in src/preload/api.ts the trail-wrapped `ipc` under upstream's `createChangeDoor`. An upstream edit to the `inf:app:healthcheck` handler in `src/core/dispatcher.ts` lands in `src/core/dispatcher/homeSelfHandlers.ts`.

`windowFacts` in src/renderer/src/app/shellCommands.ts reads `trailKept` through a getter, so only `trail.export`'s refusal touches `window.infinitary.trail`. Upstream's window tests stand in a bridge with only the parts their commands read (v0.8.20's voiceMove.test.ts and callTestKit.ts have no `trail`), and an eager read failed every one of their command checks. Keep it a getter.

In tests/e2e/interaction-trail.spec.ts the export waits until the window's press has left its settle window (`trail.pressing()` reads null): after the merge of upstream's v0.8.20 the first mate's computer dropped the pressed card about 200 ms after the press, and the export came before the window wrote the press's outcome. Keep that wait through any change to the journey.

The window API's trail types, `TrailPress` and `WindowTrail`, live in src/shared/interactionTrail.ts, and src/shared/fork_windowApi.ts imports `WindowTrail` for `ForkWindowApi.trail`, which `FirstmateApi` takes through `& ForkWindowApi`: upstream's size check refuses a change that grows a code file past 1,800 lines, and windowApi.ts reached it after the merge of upstream's v0.8.20.
