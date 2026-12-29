# A waiting run moves to the front from a queue view

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `a2cf1845f` `1811eb738` `a27d00a75`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/fork_fastPathButton.ts` `src/core/connector/fork_connectorFastPath.test.ts`

## What

The task record's Run row gives a run waiting behind others a Fast path button (`TaskResourceUse.tsx`), which puts its whole task on the fast path, so the row reads first in line at the next two-second feed push. A panel with the `moves` grant calls `PanelProps.tasks.fastPath(taskId, on)` with the `taskId` of a waiting run it read from `computers.resources`, gated like `tasks.pin`. The connector's `task_button` takes `fast_path` and `leave_fast_path` under the run ability. The switch Settings, Appearance, Fast path buttons hides all three. The moves consent words name the fast path.

## Why

The captain asked for a fast path label after a build 23 runs back in a computer's line could not be moved up; the queue view in a separate panel project calls this hook.

## Where it lives

src/renderer/src/design/core/TaskResourceUse.tsx, src/renderer/src/cards/RecordCard.tsx, src/core/connector/connectorTools.ts (a hook into the fork-owned fork_fastPathButton.ts), src/core/plugins/pluginInstaller.test.ts, src/core/plugins/consentWords.ts, src/shared/i18n/messages/en/card.json, docs/heavy-runs.md, docs/connector.md, docs/ui-plugins.md, docs/task-record.md, docs/task-graph.md, docs/personal-panels.md, resources/personal-workspace/skills/personal-panel/SKILL.md, .claude/skills/infinitary-design/components/cards/TaskRecord.prompt.md and docs-site/src/content/docs/settings.md; the panel and connector journeys that walk it are tests/e2e/panel-tasks.spec.ts, tests/fixtures/panel-cards/task-desk/panel.tsx and tests/e2e/connector-screens.spec.ts. The panel call itself is in `fast-path-press.md`.

## Checked against upstream

Upstream release v0.8.20 has none of these.

## For the merge

Keep. After merging, regenerate the catalogs and phone files with their scripts.
