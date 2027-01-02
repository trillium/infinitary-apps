# The crew host

In this fork a Mac can hold conversations in a process beside the app, so stopping or replacing the app cuts none of their turns (decision fork-1, `docs/architecture.md` section 14).
In a development run that asks for hosts, each Claude crewmate of the home opens in one; an installed app never starts one.

It is a computer that runs work,
for the home on this very computer:
the same orders under an order id,
numbered events from an outbox and callbacks under a call id (`docs/helper.md`,
"Nothing is done twice" and "Holding a conversation"),
held by the same `SessionHost` and read by the same `PlacedSession`.
What differs on one computer is below.
A crewmate held in a host stays a crewmate of the home: its record names no computer, and it keeps the home's working copy, sign-ins, panel tools and words.

## The process

`<app> work crew-host <folder>` is the app's own program in a mode of its own (`src/main/fork_crewHost.ts`): no window, no Dock icon, no core and no record.
Each host is a launchd job of its own, labelled `<the run's label>.crew-host.<id>`, apart from the run's: stopping the run or booting its job out leaves every host running.

- Its job file sits in the host's own folder, never in `~/Library/LaunchAgents`, so no login starts one.
- launchd starts it again after a crash and never after an end of its own.
- It starts from its build's own folder,
  with every link in the path followed,
  so its command line names that folder and a clean-up of builds leaves it alone while the host lives (`folderRuns`,
  `src/core/helper/fork_runsFrom.ts`).

The app starts a host when a conversation opens and no host of its own build lives (`CrewHosts`, `src/core/crewHost/fork_crewHosts.ts`).
It never stops one.
A host of an older build keeps each turn it runs and gives each conversation up as it comes to rest; its next turn opens in the newest build's host.
The app asks it whether the conversation rests,
the crew then puts down its own session of it (`CrewSessions.releaseConversation`),
and only after that the host is asked to let go,
so no words reach a conversation its host gave up.
A host that has held nothing for a minute ends, and the app then removes its job and its folder.

## Who opens in a host

`HomeCrew` (`src/core/crewHost/fork_homeCrew.ts`) stands in front of the home's Claude sessions and opens a crewmate's own rolling conversation in a host, whatever kind of task it is.
These stay in the app's process:

- The first mate, one-shot questions, a program's script and the app's own search, which are not crew.
- Pi and the clients that speak ACP.
- A task whose commands run in a container, since its container's driver is the app's.
- Any task while no host can be started, which the log says.

The rest of the app asks `src/core/crewHost/fork_hostedCrew.ts` instead of the record:
`heldBeside(task)` where it means "held outside this process",
and `awaitsHost(task)` where a message must wait for a host that is not greeted yet.
With no hosts both answer false, so nothing else of the app changes.
Most of what the crew does otherwise for a held task - whose turn to ask about,
what an update would stop,
how much one delivery takes - is put around the crew's own methods in one place as the app makes them (`besideCrew`,
`src/core/crewHost/fork_besideCrew.ts`).

What a host holds is known before the core starts (`withCrewHosts`, `src/main/fork_crewHosts.ts`), from the `holder` file in each task's folder.
So a start ends no turn that still runs in a host, returns none of its messages, and writes no `turn-resumed` row; a quit cuts none.
A host that ended or that this computer's restart took is not held: its turn is this start's to recover, as any turn of the app's own.

A reopen of a held task first asks its host for the conversation it holds (`reattach`,
`src/shared/contract-changes/reattach-only-open.md`),
and routes a model and an account only once the host says it holds none.
One the crew let go of for a rule - its account may no longer run its model or serve its project,
or the crew's approval changed (`releaseLeftOut`) - is not asked for:
the next open is a new one under the rules as they are now.
What its client says as it goes is taken without opening it again (`HeldSessions.takeUnheard`).

## What a host has of its own, and what it asks the app

`openCrewWork` (`src/core/crewHost/fork_crewWork.ts`) makes what a host holds a conversation with:

| Thing | Where |
| --- | --- |
| The Claude client, on the account folder the app named | The host; it refuses an open that names no account, never picking one |
| The shell, its background jobs and their output | The host; long output goes to the task's own `command-output/` |
| The task's browser | The host's own windows; the app reads and drives it ("The task's browser") |
| The task's command channel | The host, for every command but those below |
| The git endpoint | The host, its keys in its own folder |
| The working copy, its installs, the record, cards, the gate, hooks' asks, GitHub, integrations, Secrets, files | The app, by the callbacks any computer makes |

Beside those callbacks a host asks the app for what no other computer does (`OwnAsks`, `src/core/crewHost/fork_hostAsks.ts`), each under its call id:

- `host:tool`: the panel tools, and search, pictures and videos, which spend an account's allowance the app alone counts.
- `host:command`: `infinitary-load-axi`, `infinitary-feedback-axi` and `infinitary-share-axi`, whose state the app keeps.
  The load line stays one per computer.
- `host:git`: a code host's sign-in, which Secrets may hold, and which branches a push may move.
  The host remembers the last answer in memory, so git goes on while no app is there.
- `host:choose-files`, `host:pick` and `host:open-app`: the app's own window for a task's page, its file picker here or on the computer the captain's window is on, and an app link opened outside.
- `host:note`: what the Claude client said of its account (its allowance, a refusal, a missing sign-in), a file about to be edited, a branch created, and the host's programs.

Each open also names the switch "Update without stopping the crew" as the app reads it then,
so a conversation whose prompt moved with an update goes on in a host as it does in the app (`docs/claude-client.md`,
"A conversation kept across an update").

An ask is answered once, also across a start of the app (`AnsweredOnce`, `src/core/crewHost/fork_answeredOnce.ts`).
One the app was doing as it stopped and that would do twice what it is asked twice, such as placing a panel, fails with where to look.

The host tells the app the process roots, groups and shells it starts, each second while they change and before each claim on the load line.
So the memory and disk watches, the privacy watches and the load line read a hosted crewmate's programs as its own, and never end the host itself (`HeardPrograms`).
The hard memory limit (`docs/run.md`) is the app's guard, so nothing stops a runaway command of a host in the moments no app is there.

## The task's browser

The app reads and drives a held crewmate's browser with the code that does it for another computer's (`PlacedBrowsers`,
`docs/task-browser.md`,
"On another computer"):
each fact,
picture and press crosses the link.
`besideHosts` (`src/core/crewHost/fork_hostBrowsers.ts`) adds every host to it as one more computer that no list shows,
and keeps this computer's words:
no name on the page,
no "out of reach",
the captain's window counted as there,
and a page from the project opened in the same browser.

- A press while a host is being greeted waits for it, up to 5 s.
- The facts are read whole again when a host is greeted or goes, and when a conversation opens in one.
- A host tells a fact again within half a second once it reads otherwise, such as a page's title that came after its address.
- A page still open as its host lets the task go is kept with the task, as at a quit, so Open again brings it back.

## Limits that stand still

Three limits bound an app that is there and does not answer: the action gate's 60 seconds, the minute after which a command's process is stopped, and the launcher's 120 seconds.
While no app is on the link the first two count nothing (`LinkedTime`, `src/core/axi/fork_countedTime.ts`) and go on from where they stood when one returns.
The launcher reads `INFINITARY_AXI_MAX_TIME`, which a hosted shell sets to a day, so the channel's own bound decides.
A shell's own limit, which the crewmate chose, still counts.

## The Claude store

A refresh token is single use, and both the app and its hosts start clients on one account's folder.
The guard that keeps a renewal and a live client apart (`src/core/claude/claudeStoreLease.ts`) therefore also reads marks in files while there are hosts (`SharedStores`,
`src/core/claude/fork_sharedStores.ts`):
`claude-store-leases/<store>/` holds one file per live session or list read and one for the task that rewrites the store,
each naming its process.
Each side writes its own mark before it reads the other's, so of two that start together at least one sees the other: a client waits, a background renewal gives way.
A mark whose process is gone holds nothing up, and one on its way off the disk holds the other side up a moment longer.
No token passes between the two; each reads the account's folder itself.

## The link

The host opens a local door in its folder (`docs/view.md`, "The window on the first mate's own computer"): an address on loopback and a key in a folder only this account can read.
Nothing is paired and no computer is added; pairing, and its refusal of a computer that runs as the home's own user, are as they were.

Each start of the app takes the next run number, which `run-number.json` beside the record holds, and says it first on every link.
A host keeps the highest number it has heard, across its own restarts, and refuses a lower one; a higher one ends the earlier start's link.
A start whose file is lost takes a number past the highest any living host has heard.

An ask no app has answered waits for the next start and is answered once, as one from a computer out of reach is.
A start that returns hears each conversation from the first event the app had not kept, whatever the host was sending as the earlier one stopped.
It follows a turn that still runs before any words waiting for that crewmate go, since a host refuses words sent as a new turn into one that runs (`HeldSessions.ready`).
An order for a conversation the host does not hold is refused as not open, marked as a work computer marks it (`src/shared/contract-changes/conversation-not-open.md`).
The link takes frames as large as the connection does (`CONNECTION_MAX_FRAME_BYTES`).
A delivery to a held crewmate is cut to fit one, as another computer's is (`CrewFacts.deliverableRows`), and a longer order is refused alone, before it could end the link.

## Folders

| Folder | Holds | Written by |
| --- | --- | --- |
| `hosts/<id>/` | One host's lock, its note (`host.json`: process, start, build, highest run number), its door, job file and log, its shells' keys, its Secrets runs, its artifact pieces and its Chromium folder | That host; the app makes it with the job file and removes it once the host is gone |
| `run-number.json` | The number of the app's newest start | The app |
| `crewmates/<task>/host/` | `holder`, which names the one host that holds the task, and the conversation's outbox, orders, state and jobs, as `tasks/<task>/` holds them on a computer that runs work | The task's holder |
| `crewmates/<task>/placed/` | What the app answered and kept, as for a task on another computer | The app |
| `crewmates/<task>/sessions/` | The conversation's record, in the home's own folder, so nothing is copied | The task's holder |
| `claude-store-leases/` | Who uses each Claude account's folder now | The app and every host, each its own marks |
| `Partitions/task-browser-kept/`, `task-browser-chrome-kept/`, `task-browser-edge-kept/` | The kept browser profiles, one for each engine (`docs/task-browser.md`, "Signed-in sites") | The first process that opens one, which locks `task-browser-kept-use/` until it ends; a browser elsewhere runs without kept sites meanwhile |

A host that starts empties only its own places, so another host's shells keep their keys and its Secrets runs go on.
The record, the load line, the working-copy pool, its seeds and trash, and the account list keep one owner, the app: a host opens, builds and sweeps none of them.
The app makes the working copy and the temporary folder and names both as it opens the conversation.
`HOSTED_SPEC_FIELDS` (`src/core/crewHost/fork_hostCrossing.ts`) lists what crosses to a host and stays for another computer.

A host opens a task only when no `holder` is there or the process it names is gone, so two hosts never number one conversation's events.
A turn that was running when its host crashed ends once, as cut, when a host next takes the task, and its crewmate is told each background job that ended with it.

A host lets a conversation go once the app says it took every event, those after its last turn included.
The app has a host let a conversation go (`HostedCrew.letGo`) only while it has no session of it, and an open that comes meanwhile waits for the host's answer (`HeldSessions.leave`).
It does so for a host of an older build, and where something else is about to write the conversation's files: words from outside being replaced, a move to another computer, and a task that is over.
Once it has, `host/` and `placed/` go too, since they hold the same words, and the next conversation begins the next stay.

## Writes and a power cut

Both sides write without waiting for the drive (`fork_plainWrites.ts` and the outbox thread's `plain`): what is written outlives either process ending, and only a power cut can lose it.
So a conversation last written before this computer started begins a new stay, whose events are numbered from 1 (`docs/helper.md`, "A task's stay"), and no number is used twice.
That stay is the one after the latest any file of either side names, the state a rewritten outbox starts with included, since a power cut can bring `state.json` back older or empty.
An order's own line is still synced, since it marks a change as begun.

## Trying it

A development run on a Mac reads two settings; an installed app reads neither:

- `INFINITARY_CREW_HOST=1` has the app take its run number, greet the hosts there are and open its Claude crew in one, started when it is needed.
  A run on isolated data starts one only with the launchctl `INFINITARY_LAUNCHCTL` names.
- `INFINITARY_CREW_HOST_SCRIPT=<file>` names a conversation to play (`src/core/crewHost/fork_scriptedCrew.ts`):
  its task id,
  its two folders,
  the words and tool calls of its turn,
  and the file each start writes what it hears to.

## Not yet

- Pi and ACP crew, and a task whose commands run in a container.
- A switch of builds that leaves the hosts running; `scripts/app-switch.sh` still counts a host as a process to stop.
- Signing out of one website in Settings while a host has the kept profile open: it takes effect once that host ends.
- Linux and Windows.

## Tests

- `src/core/crewHost/fork_crewHost.integration.test.ts`, over `tests/helpers/fork_crewHostWorld.ts`: the real host, link, outbox and ledger with two starts of the app in one process.
- `src/core/crewHost/fork_crewHost.owners.integration.test.ts`: a host's whole life changes nothing in the data folder outside its own folder and its task's.
- `src/core/crewHost/fork_taskHolder.integration.test.ts`, `fork_runNumber.test.ts` and `fork_hostJob.test.ts`: the holder and a crash, the run number, and the job that keeps its build's folder.
- `tests/e2e/fork_crew-host.spec.ts`, only on a Mac: the built app stopped while its host streams on, and started again.
- `src/core/crewHost/fork_answeredOnce.test.ts`: one answer per call across a start of the app.
- `src/core/claude/fork_sharedStores.integration.test.ts`: two real processes on one Claude store.
- `src/core/axi/fork_countedTime.test.ts`: limits that stand still.
- `src/core/crewHost/fork_hostPrograms.test.ts`: a host's programs on the app's watches, however often it tells of them.
- `src/core/crewHost/fork_besideCrew.test.ts`: a held crewmate's turn left to its host by the quiet check, an update and a quit.
- `src/core/usageReport/fork_heldSessionTelemetry.test.ts`: the crew hears first that a held conversation is in a turn.
- `tests/e2e/fork_crew-host-claude.spec.ts`,
  only on a Mac:
  two Claude crewmates,
  one waiting for its model and one inside a command as the app quits,
  whose next asks wait past the gate's limit for the app to return.
- The existing crew journeys run with every launch's crew in hosts under `INFINITARY_E2E_CREW_HOST=1` (`tests/e2e/fork_crewHosts.ts`), on a Mac.
  One about what a quit takes from a crewmate, such as its browser, ends the hosts between its launches (`endCrewHosts`).
