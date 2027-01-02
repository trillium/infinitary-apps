# Project cards: one card per project

Each project has a card of its own that gathers what waits on you, what runs, what holds work back, what is next and what finished this week.
It exists because the Tasks panel and the task board list every project's work together, so one project's state is never in one place.
The Projects panel and the card are a fork feature (`.capabilities/project-cards.md`), behind the Project cards switch in Settings → General, on by default in every home.

## The panel and its card

`src/panels/fork_projects/` is an ordinary app panel folder (`docs/ui-plugins.md`,
"The app's own panels are ordinary folders"):
`manifest.json`,
`panel.tsx` (the rail list),
`cards/project.tsx` (the card view),
`projects.ts` (the pure grouping,
tested in `projects.test.ts`),
`numbers.ts` (the card's counts and paging numbers in the form the frame document's locale gives them,
`docs/i18n.md`,
"Formats") and its words in `src/shared/i18n/messages/en/projects.json` under `projectsPanel`.
Its panel id is `projects`:
a folder the fork adds carries the `fork_` prefix,
which a panel's id may not hold,
so `FORK_FRAME_PANELS` names the panels whose folder is `src/panels/fork_<id>/` (`builtinPanelSource`,
`src/shared/plugins/frameLib.ts`).
It reads `tasks.board` and `settings.current`.
The rail reads the board with `{ closed: false }` and the card reads every row the board keeps, so Done in 7 days lists work the rail never reads.
The card reads the settings to write its keys with project names while the Task keys switch is on (`usePanelKeyLabels`), as the Tasks panel's board does.

The card is wide and fills the stage's height; its id is `project:<project id>`, so a second open brings the same card forward.
Its head has the project's name and key, its repositories, four counts and three buttons:

| Count | Counted as |
| --- | --- |
| Waiting on you | Tasks in the board's `waiting` group |
| Working now | Tasks in `working` whose `workingLightOf` is `now` |
| Open | Tasks that are open or active |
| Done in 7 days | Tasks in `landed`, never counting work closed before the board's week (`closedPastWeek`) |

- **Focus on this project** is `point.focusProject`, the top bar's project pill.
- **Open on task board** is `point.openBoard`, which focuses the window on the project and puts up the Tasks panel's board, whose project chip is that focus.
- **Ask about it** is `point.draft` with the project's name, for the person to finish and send.

The sections follow the task board's grouping (`nowGroupsOf`) and its marks (`TaskStatusMark`), and page five rows at a time as a board lane does (`SECTION_PAGE`):

1. **Waiting on you**: the latest report line and Open card (`point.showCard`).
   A row opens the task as a Tasks row does.
2. **Working**: working now first, then idle, each with its change (repository and branch) and either what it waits on (checks or a batch) or its latest line.
3. **Holds work back**: the three open tasks whose finishing frees the most live tasks.
   A task frees every live task, in any project, that names it in `blockedBy`; closed tasks are never freed, and a task that frees none is not listed.
4. **Next**: Queued, then Backlog, each with its wait: the home's dated start-wait line, else the tasks it waits on, else why it waits.
5. **Done in 7 days**: the count and the newest three, with how many more the board holds.

## The Projects rail panel

The rail lists the projects with open work, the one with the most waiting on you first, then by name; an archived project and one with nothing open are not listed.
A row opens that project's card.
The panel summarizes the total waiting on you while collapsed.
On the iPhone the Panels tab shows the same list, and a row puts the card up on Home.
A phone has no project focus and no task board, so the card's Focus and Open on task board answer nothing there.

## Ways in

- **The panel's rows**, from the keyboard with the arrows and Enter.
- **Command search**: Open <project> rows (`fork_projectCardRows.ts`) beside the Focus on <project> rows (`projectSearchRows.ts`).
  A project's Open row is offered with one project too, since a card is worth opening where a focus is not.
- **A task key's project part**:
  a click or Enter on the project part of a key the window draws opens the project's card;
  the number part still opens the task (`SplitKeyLink`,
  `src/renderer/src/cards/TaskKey.tsx`).
  The same holds for a key in a card's body or a task record's body (`taskKeyGesture`).
  A key in a panel's own frame, and any key while the switch is off, still opens the task.
- **Commands**:
  Show projects,
  Focus on this project,
  Open project on task board and Ask about this project,
  each a named command in command search,
  the last three acting on the project card on screen;
  with no project card on screen they put the cursor on the projects list instead,
  to pick one.

The window-side opening is `openProject` (`src/renderer/src/plugins/point/fork_openProject.ts`),
the way `openKnowledge.ts` opens the Knowledge browser;
it answers false while the panel is off or the board does not list the project,
and the key then opens its task.

## Window focus

Opening a card focuses the window on that project while the card is open (the captain's answer to the plan's question, "Yes: the window shows only that project while its card is open").
The card goes up first and the focus after, so the focus the window had is known when the card appears.
Hide lets go: the focus the window had before comes back, but only while the window is still focused on the card's project, so a focus the person changed meanwhile is kept (`startProjectCardFocus`).
Paging away from the card keeps it and its focus.
A hidden card hands the focus it found to any card opened over it that names its project, so the last Hide never restores a project whose card is gone.
The window's storage keeps which focus each open card set,
and the next start lets go of one a card set before the window closed,
once the saved layout is read,
since the stack starts empty and the focus reads as All projects until then.
Opening a card that is already open, or one of the project the window is already focused on, changes nothing to let go of.

## The switch

`settings.projectCards` is a row of its own (`inf:settings:project-cards`, `src/shared/contract-changes/project-cards-switch.md`), a build that does not know it reads it as on.
The panel's gate, `project-cards`, is open while it is on, the same gate the first mate's and the phone's panel lists read (`appPanelGates`).
No migration or store: the row is a plain settings value.
A journey launch and the phone test home save the switch off before the app starts (`seedProjectCardsOff`,
`tests/e2e/hatsOff.ts`),
as they do Cursorless hats,
so a journey about something else never meets the Projects panel;
the journey about it names `projectCards: true` (`tests/e2e/fork_project-cards.spec.ts`) and the phone part sends `project-cards-on`.
