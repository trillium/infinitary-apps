# Project stages

The project map keeps one release ladder, a goal for each project and the results of each gate, so the captain can see where a project is and where it heads.
The first mate reads and changes it on the captain's ask, and the Project map switch in Settings, General turns it off.

## The ladder

Five stages, in order: Alpha 1 "Works for you", Alpha 2 "Safe for a few testers", Beta "Open to real people", Pre-release "Ready to announce" and Release "Out and kept healthy".
Seventeen gates are spread over them: three, three, five, four and two.
A gate is a name and how it is checked, written once and shared by every project (`DEFAULT_LADDER` in `src/shared/projectStages.ts`).
Asking the first mate to rewrite the ladder changes it for every project.
The first mate's current value lists each project's stage, goal, track and gate counts; the named read `project.map` gives one project's gates with their newest results, evidence and commits since, and its task links, so it can say what is left.
The first mate never records a result itself.

## Tracks

A track is a named list of stages a project may reach, for example `production`, up to Release, and `personal`, which ends at Alpha 1 and carries its own gates.
The first mate adds, changes and removes tracks on the captain's ask; a track in use cannot be removed.
A track's own gates replace all the shared ones for the projects on it, and a project's own gates are added to its list.
A project's goal names the stage it heads for, within its track, and keeps the captain's own words.

## Gates and results

A project may add gates of its own: a name, a stage and how it is checked.
A result is `passes`, `partly`, `fails` or `unchecked`, with one line of evidence, the commit checked, the date and the task that checked it.
Results are kept as history for each project and gate, the newest 25.
A crew command records one: `infinitary-task-axi gates`, which reads a project's gates and records a result (tool `project_gates`, served on every computer that runs work: a computer other than the first mate's asks the first mate, and a commit it names must be one the first mate's repository holds).
The host never judges a gate; only a task that ran the check records what it saw.

## The stage

A project's stage is computed, never typed: the highest stage whose gates, and every earlier stage's gates, all have `passes` as their newest result (`stageOf`).
A project with no gate has none.
Each reading shows how many commits the main line moved since the commit a result checked.

## Tasks

A task serves one gate or names the stage it aims at.
The first mate sets it on the captain's ask; for a project with a goal, the decision model fills it when the task is filed, as it does tags (`src/core/projectStages/stageLinker.ts`).
A link the captain or first mate set is never overwritten by the decision model.
The decision model is asked under the Tag tasks automatically switch, as tags are.
A task that moves to another project takes its link along, an aim whole and a gate only where the new project has it; otherwise the decision model is asked again.
When repositories join another project and empty theirs, its map goes with them, but only onto a project that has none.

## The setting

Project map, in Settings, General, is on by default for the whole home.
Off, the read answers no projects (the ladder and tracks still answer) and the first mate's catalog line refuses changes in words; what was recorded stays kept.
The first mate reads and changes the setting through the `project-map` catalog line, and a window on another computer that controls the home shows the row when the home lists the `project-stages` contract change.

## Where it is kept

Rows of the `settings` table with the prefix `project-stages:` hold the switch, the ladder, the tracks and each project's goal, gates, results and task links.
No migration adds them, and an older build ignores them; a row that cannot be read is treated as absent.
`src/core/projectStages/store.ts` reaches them through `SettingsStore.prefixed`, which stays the table's one writer.
A value that would not read back, or a write over a row this build cannot read, is refused in words and saves nothing.
