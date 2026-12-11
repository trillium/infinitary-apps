# The interaction trail

The app keeps a trail of each press in its window: what was pressed, which requests it started, how it ended, and what the window and the first mate it controls held at that moment.
Its purpose is proof: a press that "does nothing" leaves a record that says so, with the versions on both sides, which a person exports in one step and attaches to an issue.
The trail stays on the computer that keeps it and leaves it only in the file the person exports.

## What a press leaves

Every record is one JSON object with a `kind`, the press's correlation `id`, a time `at` in milliseconds, the `side` that wrote it and an `env` stamp (`trailRecordSchema`, `src/shared/interactionTrail.ts`).

- **interaction**: the press itself.
  `via` is `press` for a click in the window's own page and `frame` for one inside a card's or a panel's frame; `element` names the control by its markup (`describeControl`, `src/renderer/src/app/trailElement.ts`): its tag, role and id and up to six of the app's `data-` hooks, each with its value only when the value is shaped like an id.
  `card`, `task`, `panel` and `region` say where the control sits, read from the entry, side panel and window region around it (`placeOf`).
  `state` is what the window showed then: its view, the Settings section on screen, center view, the shown entry, how many cards the stack holds, whether the list is open, and whether the press's target is in the window: the card it names among the window's cards, or when it names no card, any card or open record of its task (`windowState`, `src/renderer/src/app/interactionTrail.ts`).
- **handler**: one request or frame action the press started, by its channel or action name (`via` `call` or `frame`); a frame action naming a card or task carries them, and under a press in a panel's frame the window's `state` too.
  The window, the app and the controlled first mate each write their own handler record for the same request, under the same id.
- **outcome**: how the press, or one side's request, ended: `success`, `no-op` or `error`, with a message and the number of calls.
- **error**: an error the window raised, with its stack cut to 4,000 characters.
  One raised while a press is settling carries that press's id and makes its outcome an error; one raised later carries `sinceLastPressMs` instead.
- **snapshot**: what the controlled first mate holds for the press's card and task, written by the app: whether the card is in its stack, whether the task exists, its cards in the stack, the card it waits on and whether that card is in the stack (`readProbe`, `src/main/ipc/trail.ts`).
  It is read through `inf:cards:list` and `inf:tasks:detail`, which every first mate answers, so it works against a first mate of any version.

A record holds ids, channel names and markup hooks, never the words on a control, a card's body or anything a person typed.

### The env stamp

Each record carries `env`: the app's version, its build (`source`, the source commit, or the packaged commit from its self-source identity), the operating system and its version, and `controlled`, the version, contract and platform of the first mate the window controls (`trailEnvOf`, `src/core/interactionTrail/env.ts`).
The app reads the controlled first mate's `inf:app:healthcheck` at most every 30 seconds, and 5 seconds after a failed read; a failed read is kept as `controlled.unread` with its reason.
When the window shows another first mate (`Shell.shownId`), the next request the window sends reads it again at once, and until that answers a record's `controlled.unread` says the version is being read, never the earlier first mate's.
On the first mate's own side, `controlled` is itself.

### How the outcome is decided

The window's page reports a press as it lands and opens a settle window of one second (`TRAIL_SETTLE_MS`).
Each request the page sends during that second, and each frame action, is a handler of the newest press still settling.
When the second has passed and every handler has answered, the bridge writes the outcome (`trailOutcomeOf`):

1. `error`, when the window raised an error while settling or a handler failed, naming the first.
2. `success`, when a handler answered, naming those that did.
3. `no-op`, when every handler declined (a frame action answered `false`, as a pointing whose target is gone does), naming them and saying whether the window changed anyway.
4. `success`, when the press started no handler but elements came or went in the page or the window's state differs from before the press.
5. `no-op`, when no request left the window and nothing in it changed.

The key reminder a click on a control with a key brings up (docs/keyboard.md, "The key reminder") is no change: the page leaves elements inside `[data-key-reminder]` out of its count.

A press with a handler still unanswered 30 seconds after it ends as an `error` saying so (`TRAIL_OUTCOME_WAIT_MS`).
A request the window sends for another reason inside the same second is counted as the press's too; its handler record names it, so a reader can tell.

## One id across three sides

The press's id is 16 hex characters, made in the window's preload, and travels with each request the press started:

1. **The window.**
   The preload's bridge (`createTrail`, `src/preload/trail.ts`) sends the handler note on `inf:trail:note` just before the request itself, on the same pipe to the app's process, so the note always arrives first.
2. **The app.**
   `AppTrail.note` (`src/main/ipc/trail.ts`) keeps the id waiting under the window and channel; the invoke registry's follower (`followInvokes`, `src/main/ipc/registry.ts`) takes it as the request arrives, writes the app's handler and outcome records, and runs the request under the id in an `AsyncLocalStorage` scope (`asInteraction`, `src/core/interactionTrail/scope.ts`).
   A note no request follows within 5 seconds is dropped.
3. **The first mate.**
   When the window controls a first mate on another computer, `HomeLink` puts the scope's id in the request frame's `trail` field, only when that first mate lists the `interaction-trail` contract change (`src/core/devices/homeLink.ts`).
   The first mate's connection writes its handler record as the request arrives and its outcome as it answers (`HomeTrail`, `src/core/interactionTrail/homeTrail.ts`).
   A first mate without the change never receives the field, so the trail ends at the app and its records still name the first mate's version.

A press in a panel's frame reaches the window's page as the frame action `trail.clicked` (`PANEL_TRAIL_CLICK_ACTION`), sent by the frame realm's click follower (`followTrailClicks`, `src/renderer/src/frameRealm/trailClicks.ts`) with the control's descriptor, and placed by the frame around it.
Its later actions join that press (`traceFrameAction`), and an action naming a card or task adds to its handler record the window's `state` with whether that target is in the window, which the press placed by its frame could not say.
A panel's action no press came before, such as the board's peek on a hover, a kept place or a drawn body, is no press and is not recorded.
A card body's frame runs no click follower, so one of the card's declared actions with no press before it begins a press of its own.
Neither does a task record's body, so its two actions only a click raises, opening a Cards row's card and a Knowledge used row's entry (`RECORD_BODY_PRESSES`, `src/renderer/src/cards/recordBodyActions.ts`), begin one the same way, opening a card naming that card as the press's target; its `record-sections`, said on each disclosure's toggle, restores included, only joins one.
The click follower tells the window synchronously, without the focus gate key clicks use, so the press opens before the action it starts.

## Where it is kept

Each side writes one file, one record per line, in the app's `logs` folder:

| File | Writer | Holds |
| --- | --- | --- |
| `logs/trail.jsonl` (`AppPaths.trailLogPath`) | the app's trail, `src/main/ipc/trail.ts` | the window's and the app's records |
| `logs/home-trail.jsonl` (`AppPaths.homeTrailLogPath`) | the first mate's connection, through `HomeTrail` | the first mate's side of presses that came from another computer's window |

A file that grows past 2 MiB moves aside to `.old.jsonl`, replacing the one before, so a side never keeps more than twice that (`TrailLog`, `src/core/interactionTrail/trailLog.ts`).
A record that cannot be written is dropped: the trail never holds up a press.

## Exporting it

Export Interaction Trail… in the Help menu, and the window command `trail.export` ("Export interaction trail"), save the last ten minutes (`TRAIL_EXPORT_MINUTES`) as one file in Downloads, `infinitary-trail-<date>-<time>.json`, and say so in a box with Show in folder.

- The app reads its own file and asks the first mate it controls for its records since the same moment on `inf:trail:records`, a read core channel that views may ask.
- The records are merged in time order, at most 4,000 of them, and every copy of the computer's home folder in them becomes `~`; the first mate replaces its own the same way before it answers.
- The file holds `format` (`infinitary-interaction-trail`), `version`, `exportedAt`, `minutes`, the app's `env` and the `records`.
- When the first mate cannot be asked, or is a version without the change (a view refuses the read itself then, `viewTrailUpdateThere`), the file still holds the app's records and its `homeMissing` says why; the box says the first mate's side is missing.

`window run` refuses `trail.export`, as it does every command that writes a file (`STATE_CHANGES`, `src/shared/windowRun.ts`).

## What it does not follow

- A browser page of the web view keeps no trail: its API's `trail.kept` is false, its page follows no presses, and `trail.export` is refused there.
- A command run by its key, and a native menu item, are not presses; a control pressed with Return or Space is, since the page hears it as a click.
- A press only a script made (`isTrusted` false) is not followed.
