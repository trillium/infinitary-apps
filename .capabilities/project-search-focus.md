# Command search focuses a project by typing its name

- Status: kept (compared with upstream main 9d6fd513b and release v0.8.18 3941e74d6)
- Commits: `75cc97851` `b56972fb3`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/projectSearchRows.ts` `src/renderer/src/app/projectSearchRows.test.ts`

## What

Command search (Cmd-K) lists a Projects group with Focus on <name> for each project, found by "filter by project", the name or the project's key, and a few of the name's letters in order are enough ("filter by project qlab" finds quota-lab, closer matches first). Enter focuses the window on that project, as the top bar's pill does; a project already focused says It is focused now and runs nothing. "filter by project" also finds Focus on a project and Show all projects, so the way back to every project takes the same words.

## Why

The project focus pill was the only way to focus a project from the keyboard's command search, and a person who knows the project's name had to find the pill first.

## Where it lives

src/renderer/src/app/projectSearchRows.ts, src/renderer/src/app/CommandSearch.tsx, the words in src/shared/i18n/messages/*/command.json and refuse.json, docs/project-focus.md, docs/keyboard.md, docs-site projects pages.

## Checked against upstream

Upstream main 9d6fd513b has the project focus itself (src/renderer/src/app/projectFocus.ts, with Focus on a project and Show all projects as commands), but its command search has no projectSearchRows.ts and no "filter by project" words; the Projects group of Focus on <name> rows is fork-only.

## For the merge

Keep. The conflict is in CommandSearch.tsx at `const { projectNames } = useProjectFocus();`: upstream adds `shown: projectsShown` (used by its `projects: projectsShown || ...` line), while the fork writes `const focus = useProjectFocus()`. Keep both: upstream's `shown` and the fork's `focus`, with the Projects group reading the fork's rows. Upstream also edits docs/project-focus.md, docs/keyboard.md, docs-site projects.md and tests/e2e/project-focus.spec.ts; keep its changes beside this commit's.
