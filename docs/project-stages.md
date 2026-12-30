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

## The canvas

The task board's Map view draws the map as a canvas, beside Board, Backlog, Done and By tag (`src/panels/now/fork_map/mapView.tsx`); the Show the project map command opens it.
The tab shows while Project map is on at the home, and a home that lacks the `project-map-canvas` contract change shows none.

Every project's canvas has a column for Not checked yet and one for each stage.
Each project's box stands in the stage it works toward, or under Not checked yet until a gate of its has a result, inside the frame of its track; projects on no track stand under Track not set.
A dashed wire joins it to the box of the goal the captain set, labelled with the gates to go, and the box counts its open work and what waits on the captain.

One project's canvas has a frame for each stage of its track.
A gate's box shows its newest result and the date, whether it is shared or the project's own, and how far the main line moved since.
The open tasks that serve a gate stand under it, work aimed at the stage with no gate stands under Other work, and Now and Goal are joined by a dashed wire at the top.
Dropped tasks are left out.

The home lays the canvas out and draws it (`src/core/projectStages/fork_canvas.ts`,
`src/shared/fork_projectCanvas/`):
boxes from the project's data,
placed by the fork's layout module and drawn by the card diagram's drawer with its width cap lifted (`drawCanvasDiagram`).
Every reader then shows the same drawing, and no page carries the layout.
A layout with a fault is refused as a card's diagram is: the view shows the fault's words and no drawing.
Every word a box shows is fitted to its width first, so a long name never makes a fault.

The view owns what moves,
with code copied from Glimmervoid (`src/panels/now/fork_map/vendor/`,
MIT,
named in `NOTICE`):
its camera,
whose zoom cap grows with the canvas,
its stepping along wires,
and its stack motion.
A canvas whose words read when the whole of it is fitted to the view opens fitted.
A wider one opens at a reading size instead (`openingCamera`,
`fork_map/camera.ts`):
every project's canvas on the chosen project under its column's head,
and a project's own on Now over the first gate of the stage it works toward;
the corner map shows the rest,
and 0 fits the whole.

### Stacks

Finished work under a gate or a stage is a stack: its first card on a pile, titled with how many it holds.
Enter or a double click on the top card opens the stack in place, its cards moving out to where they stand, and Esc closes it again.
Stack finished work, in the bar, opens every stack at once or stacks them all; the view starts stacked.
Opening changes what is drawn and never where a card stands, so nothing else moves.

### Keys

The canvas is one Tab stop.

| Key | Every project | One project |
| --- | --- | --- |
| Arrows | Choose a project; right and left go along its wire to its goal | Up and down choose in a stage; right and left step to the next stage and the one before |
| Enter | Opens the project's canvas | Opens a stack in place, or a task |
| Esc, Backspace | | Closes the opened stack the choice is in, else goes back to every project |
| Shift and arrows | Pan | Pan |
| + − 0 | Zoom in, zoom out, fit | The same |
| / | Find | Find |
| N, Shift N | Next match, the one before | The same |
| R | | Check again |
| F | Full screen: the card takes the whole stage, and F again gives its own width back | The same |

Dragging pans, Ctrl or Cmd and the wheel zoom about the pointer, the wheel alone pans, and a double click on empty canvas zooms in or back to the fit.
A corner map shows the frames with the part in view outlined, on one project's canvas and on every project's once it is zoomed in; a press on it centres the view there.
The chosen box's words show under the canvas, where a screen reader hears them.
They take three lines whatever the box says, and longer words scroll, so the canvas keeps its size as the choice moves or a result is swapped in.

### Find

Find matches a key, a title, a gate, a state or a goal as typed, on both levels at once (`fork_map/find.ts`).
Matches stay lit and everything else steps back;
a project's box on every project's canvas says how many matches it holds inside,
and the count beside Find says how many are here and how many elsewhere.
N and Enter in the field walk the whole list, opening a project when the next match is inside it; a match a stack hides is shown on the stack's top card.

### Stale while it rechecks

The canvas answers from what is stored, at once, and never waits on git.
How far the main line moved since each result costs git runs, so the home keeps its last measure for each project.
A one-project answer carries those kept counts,
says when they were taken and whether a new measure runs (`recheck`),
and starts one in the background when the kept one is a minute old (`RECHECK_AFTER_MS`) or a reader pressed Check again.
A chip over the canvas's corner shows the measure's age, "checking again" while one runs, and Check again; the gates' dots pulse, and the results and their counts stay in sight meanwhile.
A gate's box keeps three lines whatever the measure says, so when the measure ends and the new drawing is swapped in, no box moves.
The view keeps the last drawing up until the next arrives,
with the chosen box where it was and the camera at the size it had,
so a level being read,
a stack opening and a recheck ending never blank the canvas or move it.

The home says `project_map_changed` after every write to the stored map and when a measure ends, and the read `projects.map` reads again on it; a change to a task the canvas draws reads it again too.

### Asking the first mate

The first mate opens the Map view in the captain's desktop windows with the `show-project-map` catalog line,
on every project or on one named by its id,
key or name;
nothing is stored and the keyboard stays where it is.
It draws the map on a card by reading `project.canvas`,
which answers a figure to put in the card's body as it is:
a diagram block marked `canvas`,
which the card tool draws with no width cap,
since its reader opens it to pan and zoom.
On a card a stack is its top card, titled with the count.
On phones the map shows only this way, on a card.

## The setting

Project map, in Settings, General, is on by default for the whole home.
Off, the read answers no projects (the ladder and tracks still answer) and the first mate's catalog line refuses changes in words; what was recorded stays kept.
The first mate reads and changes the setting through the `project-map` catalog line, and a window on another computer that controls the home shows the row when the home lists the `project-stages` contract change.

## Where it is kept

Rows of the `settings` table with the prefix `project-stages:` hold the switch, the ladder, the tracks and each project's goal, gates, results and task links.
No migration adds them, and an older build ignores them; a row that cannot be read is treated as absent.
`src/core/projectStages/store.ts` reaches them through `SettingsStore.prefixed`, which stays the table's one writer.
A value that would not read back, or a write over a row this build cannot read, is refused in words and saves nothing.
