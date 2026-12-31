# A Fast path press puts a task's waiting heavy runs first

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `14ef1c73f` `a49133a67` `53c74ee07` `f5163b0c7` `8022e635a` `83ecee9cb` `0abbad4bc`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/tasks/taskFastPath.ts` `src/shared/taskFastPath.ts` `src/core/placed/fastPath.test.ts` `src/core/prompts/contract-revisions/fast-path-priority-words.md` `src/shared/contract-changes/fast-path-presses.md`

## What

The load line already starts a waiting heavy run by its task's priority, 0 urgent first, and sends each work computer that order. Nothing in the window set a priority. A Fast path press, beside Pin on a task's record, as a bolt on a Tasks row and as an entry in a board tile's menu, writes priority 0 as the captain through `inf:task:fast-path` (`TaskService.setFastPath`), keeping the priority the task had in the history entry it writes; Leave fast path restores that priority, or normal when there is none. It is offered for open or active work only. The window command `task.fast-path` (⌘⌥⇧F) presses the shown record's own; it is also the press's command id for a spoken word (`docs/talon-door.md`, "Command ids"), refused on a hat outside every card. Settings, Appearance, Fast path buttons, on by default, hides the presses only. The first mate's priority words say 0 is the captain's fast path. A running run is never stopped, and room and memory pressure are still checked. Phones keep the Urgent mark and have no press.

## Why

The captain asked for a fast path label after a contacts build, 23 runs back in a computer's line and held for memory pressure, could not be moved up (the plan "Plan a fast-path label that moves work up the load line").

## Where it lives

src/core/tasks (taskFastPath.ts, taskRowChannels.ts, taskService.ts), src/shared (taskFastPath.ts, channels/talk.ts, actionCoverage.ts, appearanceActions.ts, preferences.ts, keyboardCommands.ts, uiActions.ts, personal/contracts.ts, windowApi.ts), src/core/storage/settingsStore.ts, src/core/connection (cardCompatibility.ts, viewHello.ts), src/preload/api.ts, src/renderer/src (cards/RecordCard.tsx, cards/RecordPaneChrome.tsx, design/core/FastPathGlyph.tsx, plugins/panelTasks.ts, plugins/panelActions.ts, plugins/panelPoint.ts, frameRealm/panelProps.ts, app/shellCommands.ts, app/commandRefusals.ts, hats/uiActionRun.ts, settings/AppearanceTab.tsx), src/panels/now (row.tsx, group.tsx, panel.tsx, rows.ts, boardMoves.ts, cards/board.tsx, panel.css), src/core/pi/taskTools.ts, the English task, settings, command, refuse, now and panel catalogs (their ids are in `english-only/messages.txt`), docs/task-graph.md ("The captain's fast path"), docs/heavy-runs.md, docs/keyboard.md, and the tests src/core/placed/fastPath.test.ts and src/core/tasks/taskFastPath.test.ts

## Checked against upstream

Upstream release v0.8.20 has no `inf:task:fast-path`, `setFastPath` or Fast path words; its `create_task` priority words stop at "0 urgent, 1 high, 2 normal (default), 3 low".

## For the merge

Keep. The press rides `PanelProps.tasks.fastPath` and `PanelView.fastPath`, both optional (panelActions.ts makes the tasks action per request and is where the fast path runner is passed), and the `task.fast-path` key; keep the `fast-path-presses` look field and row exactly as homes saved them. After merging, regenerate the catalogs, contract.json and the phone files with their scripts rather than merging them. The comments above panel.css's fold rule and its controls' inset rule name the bolt beside Start and the pin, all of which sit before a task's parts, and so do the row-controls comment and the pin-and-bolt square-size comment; keep it named when upstream rewords them.

A leave reads the press's note back (`priorityBeforePress`), so keep `fastPath` in `KEPT_KEYS.note` (src/core/storage/keptLines.ts) and `from: "beside"` in `LASTING_KEYS` (scripts/timeline-readers.ts) when upstream rewrites either list: without them a long task's press note folds and a leave restores normal instead of the priority it replaced (src/core/tasks/taskFastPath.test.ts, "past the compaction cap").

Keep now-hover.spec.ts's dependency-inspection journey resting on its row's key (`[data-now-title-key]`), not the row's middle: with the bolt beside Start and the pin, a Tasks row's hover controls reach past the middle of a row the dependency lanes narrow, and a rest there lands on Start and opens no summary for the row. The doc comments on `restOnRow` (`tests/e2e/rails.ts`) and `RowControls` (`row.tsx`) name the bolt beside Start and the pin; keep it named when upstream rewords them.
