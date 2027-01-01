# The crew host

In this fork a Mac can hold conversations in a process beside the app, so stopping or replacing the app cuts none of their turns (decision fork-1, `docs/architecture.md` section 14).
It holds scripted conversations only, with no model behind them, in a development run that asks for one; an installed app never starts one.

It is a computer that runs work,
for the home on this very computer:
the same orders under an order id,
numbered events from an outbox and callbacks under a call id (`docs/helper.md`,
"Nothing is done twice" and "Holding a conversation"),
held by the same `SessionHost` and read by the same `PlacedSession`.
What differs on one computer is below.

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
A host that has held nothing for a minute ends, and the app then removes its job and its folder.

## The link

The host opens a local door in its folder (`docs/view.md`, "The window on the first mate's own computer"): an address on loopback and a key in a folder only this account can read.
Nothing is paired and no computer is added; pairing, and its refusal of a computer that runs as the home's own user, are as they were.

Each start of the app takes the next run number, which `run-number.json` beside the record holds, and says it first on every link.
A host keeps the highest number it has heard, across its own restarts, and refuses a lower one; a higher one ends the earlier start's link.
A start whose file is lost takes a number past the highest any living host has heard.

An ask no app has answered waits for the next start and is answered once, as one from a computer out of reach is.
A start that returns hears each conversation from the first event the app had not kept, whatever the host was sending as the earlier one stopped.
An order for a conversation the host does not hold is refused as not open, marked as a work computer marks it (`src/shared/contract-changes/conversation-not-open.md`).
The link takes frames as large as the connection does (`CONNECTION_MAX_FRAME_BYTES`).

## Folders

| Folder | Holds | Written by |
| --- | --- | --- |
| `hosts/<id>/` | One host's lock, its note (`host.json`: process, start, build, highest run number), its door, job file and log, its shells' keys, its Secrets runs, its artifact pieces and its Chromium folder | That host; the app makes it with the job file and removes it once the host is gone |
| `run-number.json` | The number of the app's newest start | The app |
| `crewmates/<task>/host/` | `holder`, which names the one host that holds the task, and the conversation's outbox, orders, state and jobs, as `tasks/<task>/` holds them on a computer that runs work | The task's holder |
| `crewmates/<task>/placed/` | What the app answered and kept, as for a task on another computer | The app |
| `crewmates/<task>/sessions/` | The conversation's record, in the home's own folder, so nothing is copied | The task's holder |

A host that starts empties only its own places, so another host's shells keep their keys and its Secrets runs go on.
The record, the load line, the working-copy pool, its seeds and trash, and the account list keep one owner, the app: a host opens, builds and sweeps none of them.
The app makes the working copy and the temporary folder and names both as it opens the conversation.
`HOSTED_SPEC_FIELDS` (`src/core/crewHost/fork_hostCrossing.ts`) lists what crosses to a host and stays for another computer.

A host opens a task only when no `holder` is there or the process it names is gone, so two hosts never number one conversation's events.
A turn that was running when its host crashed ends once, as cut, when a host next takes the task.

## Writes and a power cut

Both sides write without waiting for the drive (`fork_plainWrites.ts` and the outbox thread's `plain`): what is written outlives either process ending, and only a power cut can lose it.
So a conversation last written before this computer started begins a new stay, whose events are numbered from 1 (`docs/helper.md`, "A task's stay"), and no number is used twice.
That stay is the one after the latest any file of either side names, the state a rewritten outbox starts with included, since a power cut can bring `state.json` back older or empty.
An order's own line is still synced, since it marks a change as begun.

## Trying it

A development run on a Mac reads two settings; an installed app reads neither:

- `INFINITARY_CREW_HOST=1` has the app take its run number, greet the hosts there are and start one when it needs it.
  A run on isolated data starts one only with the launchctl `INFINITARY_LAUNCHCTL` names.
- `INFINITARY_CREW_HOST_SCRIPT=<file>` names a conversation to play (`src/core/crewHost/fork_scriptedCrew.ts`):
  its task id,
  its two folders,
  the words and tool calls of its turn,
  and the file each start writes what it hears to.

## Not yet

- Real crew:
  the Claude and Pi factories,
  the store lease both processes read,
  the host's own git endpoint and task browsers,
  the load line's claims from a hosted shell,
  the resource roots a host reports,
  and the home's rows that read a hosted task.
- A switch of builds that leaves the hosts running; `scripts/app-switch.sh` still counts a host as a process to stop.
- Linux and Windows.

## Tests

- `src/core/crewHost/fork_crewHost.integration.test.ts`, over `tests/helpers/fork_crewHostWorld.ts`: the real host, link, outbox and ledger with two starts of the app in one process.
- `src/core/crewHost/fork_crewHost.owners.integration.test.ts`: a host's whole life changes nothing in the data folder outside its own folder and its task's.
- `src/core/crewHost/fork_taskHolder.integration.test.ts`, `fork_runNumber.test.ts` and `fork_hostJob.test.ts`: the holder and a crash, the run number, and the job that keeps its build's folder.
- `tests/e2e/fork_crew-host.spec.ts`, only on a Mac: the built app stopped while its host streams on, and started again.
