# Task keys

A task's key is `<PROJECT_KEY>-<seq>`, such as `INTE-4`: the project's short code, a hyphen and the task's number.
The stored key (`projects.key`, `tasks.key`, events, saved references, branch names and everything an agent is told) never changes; the window can draw it differently.

## The setting

Settings, Appearance, "Write task keys with project names" is the `task-key-names` line of the app action catalog (`src/shared/appearanceActions.ts`), held as `appearance.taskKeyNames` (`src/shared/preferences.ts`).
It is off by default and saved in its own `task-key-names` settings row only while on, so a profile with nothing chosen needs no migration and an older build ignores the row (`docs/saved-data-compatibility.md`, "Task keys").
The first mate sets it as any asked setting, and panels read it through `settings.current` as `{ on }`.

## The name part

`src/shared/taskKeys.ts` is the one place a name part is made.
`projectNameParts` gives each project's name part by short code: its name, trimmed, with each run of whitespace as one hyphen, in lowercase (`nameToPart`; the case a project is named in is the other choice).
A project keeps its short code, and is absent from the map, when its name part is empty, is another project's name part, or equals another project's short code, since a part that could mean two projects would resolve to the wrong task.
`displayTaskKey` draws a key from that map.
The map comes from the board's projects, so a rename redraws every key.

## What is drawn

With the setting on, every place that draws a key draws the name part and keeps the stored key as its identity.

- The key primitives (`SplitTaskKey`, `TaskKey`, `TaskKeyText`, `ProjectKeyPart`, `src/renderer/src/design/panel/TaskKey.tsx`) take the drawn words as a prop; handlers, `data-task-key` and the links keep the stored key.
- The window reads the names once (`src/renderer/src/app/taskKeyNames.ts`); a panel reads them through `usePanelKeyLabels` and `usePanelTaskKeys` (`tasks.board` and `settings.current`, so its manifest lists both).
- A card body's keys are linked by its frame's bridge: the host's `tasks` message carries `labels` (each project's name part by short code, so words written by name link) and `named` (draw them), and the bridge redraws keys already linked when either changes; both fields are optional, so the bridge version stays and an older frame script ignores them.
- Plain-text spots - Tasks rows and board tiles, the record's head and parts, crew summaries, the Cards list, command search and this computer's notifications - draw through the same names.
- Settings, Projects keeps the short code, and a phone keeps its own words.

## What is read

A person's or an agent's `name-number` names the task `INTE-4` does, in any case, with a hyphen, an en dash or spaces: `TaskWriter.resolve` and `taskRecords.byKey` (`storedKeyOfNamed`), and the tasks tool's project filter, which also takes a project's name part.
A stored key always wins over a name.
In words, `taskKeysNamedIn` and `taskKeyParts` find both forms for recorded tasks only: a name-shaped word that names no recorded task stays text.
