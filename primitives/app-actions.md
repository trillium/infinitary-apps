# App actions

The app action catalog is the one door through which the captain's own controls and the first mate change an app or project setting, with the same checks, the same trail and the same refusals.

## Intended use

Every changing core channel that is an app setting is a catalog line in `src/shared/actions.ts`: its area, a strict value schema, how to read its current value, its permission tier, the request it sends and the words its feed line uses.
Settings, the View menu, keys, command search and the first mate's `app_change` all reach a setting through that line and the core dispatcher, so a change behaves the same whoever makes it.
The first mate reads the catalog through `app_state` (value, tier, `captainAllowed` / `firstmateAllowed`, and `allowedNow` for the current wake) and changes it through `app_change` with an action, a value and evidence.
Presentation preferences (theme, size, wash, default card size, rails and panels) are app settings like the rest, held by the core.

## When to use it, and when not

Add a catalog line when a new feature has a setting or an act either actor may run; claim each field of a claimed request object with `fields`, or name it in `ACTION_FIELD_EXCEPTIONS` with its ground.
Do not add a private IPC setter, a panel-only write path, or a first mate tool that writes one setting: that is the parallel system the catalog replaced, and the parity check refuses it.
Do not keep a presentation preference in `localStorage` or the shell store alone: presentation preferences live in the core (`src/shared/preferences.ts`), never in `localStorage` or the shell store alone.
Conversation, card clicks, sign-in interaction and a crewmate's own work are not settings; a consent or destructive button is a line that runs on the captain's words (see "Your words").
The rest stay outside the table as named `ACTION_EXCEPTIONS` in `src/shared/actionCoverage.ts` (see "What stays outside the catalog").
Task, card and panel-removal abilities keep their own execution paths ([tasks.md](tasks.md), [cards-and-consent.md](cards-and-consent.md), [panels.md](panels.md)).
Panels and plugins gain no change ability through the catalog.
A panel reads a line only through its panel value (`PANEL_SETTINGS`, `src/shared/panelSettings.ts`, served as `settings.current`, [live-reads.md](live-reads.md)); a new line names its panel value or a ground for having none, or the catalog does not compile.
Keyboard commands are a separate catalog (`KEYBOARD_COMMANDS` in `src/shared/keyboardCommands.ts`, `docs/keyboard.md`) with their own resolver and handlers, not this dispatcher; a key that changes a setting makes the same catalog change as the control it mirrors (the size keys make the `window-size` change the Size picker makes).

Every new Settings row names its place in `src/shared/settingsPlaces.ts`, using a prefix for a family and a separate registration when the row is not a generic landing target.

## What stays outside the catalog

Every changing core request is a catalog line or an excuse in `ACTION_EXCEPTIONS`, and every changing request the window's own program answers (`surface: "host"`) is a catalog line, such as the key reminder's switch, or an excuse in `HOST_ACTION_EXCEPTIONS`.
Each excuse, and each field excuse in `ACTION_FIELD_EXCEPTIONS`, names its ground from the closed set `EXCEPTION_GROUNDS`, then why in words.
The grounds are a credential (a sign-in, key, secret value or joining link), the captain's consent the app holds for their own click, an act that cannot be undone or ends running work (`destructive`), another computer's own report or act, a recorded captain ruling, a request only the crew or a panel's own code sends (`crew-only`), the window's own program on the computer the captain is at (`window`), and a report, view stamp or conversation nobody chooses (`not-a-setting`).
The captain's click alone is no ground: a control with none of these is a catalog line.

## Owner and entry points

- The catalog: `ACTIONS`, `actionRefusal` and `actionActors` in [`src/shared/actions.ts`](../src/shared/actions.ts); a line's shape, `ActionLine`, `ActionTier` and `HandoverOffer`, in [`src/shared/actionLine.ts`](../src/shared/actionLine.ts).
- The appearance lines, the panel line and the one-off acts: [`src/shared/appearanceActions.ts`](../src/shared/appearanceActions.ts), [`src/shared/panelActions.ts`](../src/shared/panelActions.ts) and [`src/shared/settingsActs.ts`](../src/shared/settingsActs.ts), spread into `ACTIONS`.
- Coverage and exceptions: `EXCEPTION_GROUNDS`, `ACTION_EXCEPTIONS`, `ACTION_FIELD_EXCEPTIONS`, `HOST_ACTION_EXCEPTIONS`, `unaccountedChanges`, `groundlessExcuses` and `uncoveredSettings` in [`src/shared/actionCoverage.ts`](../src/shared/actionCoverage.ts).
- The one dispatcher: `createCoreDispatcher` in [`src/core/dispatcher.ts`](../src/core/dispatcher.ts), whose catalog change (`createCatalogDispatch` in [`src/core/dispatcher/catalogDispatch.ts`](../src/core/dispatcher/catalogDispatch.ts)) enforces actor permissions independently of any tool and writes the trail (`SETTLE_MS`).
- The first mate's tools: `app_state` and `app_change` in `createAppTools` ([`src/core/pi/appTools.ts`](../src/core/pi/appTools.ts)), with `handoverOffer` for hand-over cards.
- Presentation preferences: the schemas in [`src/shared/preferences.ts`](../src/shared/preferences.ts), and `ShellPreferencesService` ([`src/core/preferences/shellPreferences.ts`](../src/core/preferences/shellPreferences.ts)) as the one writer over appearance/layout/panels, pushing the whole value as `inf:shell:preferences`.
- Project changes the first mate proposes: `ProjectChanges` ([`src/core/workspace/projectChanges.ts`](../src/core/workspace/projectChanges.ts)).

## Operations and lifecycle

- Read: `app_state` returns each line's current value from its `current` channel, trimmed by its `readValue` to what the action needs: never an install ID, a sign-in code, a login, an address or what a server runs.
  With `read` it returns one named read that `area: "reads"` lists (`APP_READS` in [`src/core/pi/appReads.ts`](../src/core/pi/appReads.ts)), on demand, through the read catalog's own entry where it has one ([live-reads.md](live-reads.md)).
- Answer: `app_change` returns that same current value after the change, or, for a line whose list is long and whose change moves one entry, its `changedValue`: that entry alone.
- Execute: the dispatcher checks the actor, parses the request, reads the value before, runs the handler and, for an applied change, writes one attributed feed line and one operation (never a card).
- Unchanged values and refusals leave no success trail; acts rather than values (`alwaysTrail`) always leave one.
- One step, one line: a line whose value another line on the same request also shows names that line (`saidBy`), and when both changed only that line's trail is written, so a panel's older crew labels switch and the crew labels choice never write two lines for one step.
- Acts: a line whose request does something besides set a value, such as Check for updates or Stop keeping a copy, writes its trail from the request and the handler's answer (`trailOf`), or none when the act found nothing to do, and an act on one of several settings (an integration's action, a computer's switch) names which one (`settlesAs`) so the captain's steps on it settle as one run; `app_change` answers what the handler said (`answers`) beside the value read after.
- A line that runs only part of its request's acts names the others in `refuses`, and the dispatcher refuses them for the first mate: turning a decision model use on, any secret action but ending a read, starting to keep a copy.
- Settle: a run of the captain's own steps on one setting is one feed line and one operation, rewritten in place until `SETTLE_MS` (10 seconds) pass, another line enters Activity, or another setting changes; a run that returns to its start is withdrawn (`TaskService.archive.withdrawOperation`).
- Each first mate change stays its own line and operation, so the answer check finds one action per captain message (`docs/task-capture.md`).
- Propose: a `proposes` line (such as `project-setup`) changes nothing; the host puts up its own card from typed facts, and only that card's button runs the change.
  `proposes: true` may be asked at any wake; `proposes: "when-asked"` only at a wake the captain began, for a change only the captain asks for ("A card whose press changes the setting").
- A window's own setting: a line on a window's own request (`WINDOW_CHANNELS`, its look, layout, update and key reminder) is marked `window: true` in `app_state`, and `app_change`'s `computer` names the Mac that controls this one whose window it changes; the core asks that window, which sets only the fields the request sets (`sets`, for a line that owns several) and only while each still reads as the first mate read it or already as asked, answering as its own Settings would (`ViewWindows`, docs/view.md, "What the first mate asks of a window"), and the trail reads the window's own before and after values and names the computer.
- `card-view` reads and changes the window's stack or list when asked, using the same appearance setting as the pager switch and its shortcut.
  A paired window must list `card-view-follows` to take the change; only the first mate's switch leaves an Activity line, naming the computer.
- Hand over: a `hands` line the first mate asks for becomes a host-written card (`HandoverOffer`) whose button opens the relevant Settings section; it never submits credentials.
  The person only grants permission: a mechanical step a hand-over still leaves them is a gap in the app to fix (`docs/principles.md`, "The captain decides and the fleet does the work").
- A hand-over card opens the exact place: its open effect names the Settings `section` and the `item` that section shows on arrival, a project in Projects, a computer in Devices, a page in Secrets, `inbox` in Integrations, `mcp?name=…&runs=…` in Integrations (the MCP form filled in), `slack?name=…` in Integrations (the Slack setup) or `kept:<id>` in Automation, the same `item` a panel's `point.openSettings` passes.
- A row of its own: an `item` the shared list of places names (`src/shared/settingsPlaces.ts`, each row's `data-setting`, its section and title) lands on that row wherever it comes from, a host card, an agent's open effect, `show-settings` or `point.openSettings`: Settings scrolls it into view, focuses its control with the ring and marks it until focus or a press leaves it, beside what the section's own `item` does; a listed row this window does not draw opens its section with one line saying this computer has no such setting.
- Only a card's own arrival carries an act the captain's click starts, such as `phone` (make a phone's link) or a computer's GitHub sign-in; an `item` only chooses and shows, so every control there stays the captain's.
- The custom connection, decision key and integration key lines open the exact box with the cursor in it (`custom-connection`, `decision-key:<model>`, `key:<integration>`); the key and integration lines take which one is meant and are checked against the known ones, and with none named only the page opens and the answer asks which.
  The captain types the value there, never through the first mate.
- The hand-over lines for acts that open a sign-in, a key or a joining link, or that wait for the click, are `device-invite` (a computer or a phone),
  `device-change-address`,
  `home-move`,
  `device-forge-sign-in`,
  `keep-home`,
  `secrets-page` and `integration-add` (kind inbox opens the Infinitary command's switch).
- Screens:
  `screen-show` and `screen-scroll` are `asked`,
  `unqueued` lines that open a card or a task's record on one of the captain's screens,
  or scroll it to a point,
  as the first mate and under the programs' moves switch;
  the reads `screens` and `screen-place` list the screens and say how far down one is (`docs/screens.md`,
  "The first mate moves screens too").
- Point: `show-task` and `show-settings` are `asked` lines that open a task's record or a Settings section and item in the captain's desktop windows, as `point.openRecord` and `point.openSettings` do; they change nothing, and each leaves one feed line.
  `show-settings` and `point.openSettings` take one shape and meet one check where they open: a section this window offers now, registered, shown on this kind of window and with its own gate open, and one it does not offer opens nothing.
  Each moves a window once, as it arrives: the same ask sent again after a connection drop moves nobody.
  Infinitary on iPhone and iPad does not follow either.
- A hand-over card whose act Settings shows only on the first mate's own computer (moving it,
  keeping one of two first mates,
  its Secrets) carries `fromHome`;
  on a computer that controls the first mate its button sends nothing,
  and the card stays up and names the computer to choose it on.
  The first mate refuses that click from any paired window, an older one or a phone included, so the card stays up wherever it was sent from.
  A computer card is offered only where its row shows the act, read by the row's own checks (`src/shared/deviceActs.ts`).
- Catalog writes are ordered, so overlapping Settings calls cannot duplicate a change or attribute the next value to the previous call.

## A card whose press changes the setting

Where Settings asks no review,
typed fact,
sign-in or device,
the captain's press on the app's card makes the change itself,
so nobody opens Settings to press again (`SettingPressCards`,
`src/core/orchestrator/settingPressCards.ts`).
Four lines work this way: `device-ability` (Can control and Can take work), `device-scheduler` (a computer's System resource scheduler), `standby-keep` (start keeping a copy) and `kept-job-forget`.

- One owner,
  `settingOffer` (`src/core/orchestrator/settingPressWords.ts`),
  gives each card's words,
  its refusals and a digest of what it says,
  from the home's own facts;
  what Settings asks before the change,
  such as runs waiting for the scheduler or a computer's last switch,
  is on the card.
- It is read three times: when the first mate asks, at the press before the card closes, and in the change's own step after any wait in the catalog's line (`stillStands` on the captain's actor).
  A press changes nothing when Settings would refuse it or ask something the card did not say; the card comes back with what stands now, or as a note saying why it cannot be changed.
- The button is the host operation `change-setting`,
  which `HostOps.checkSettingPress` runs only on the app's own card and only for the captain's own press:
  a card's script,
  a call's voice and a card another author wrote are refused.
- The press dispatches the line's request as the captain, so its Activity line and operation read as a press in Settings does.
- A computer's last switch has no such press: its card asks to remove the computer, and the button opens that question in Settings → Devices.
- The first mate hears once how a press went (`setting-change`), and nothing for Not now.
- The card is answered from any window or phone.
  A desktop window older than `setting-press` is sent it with Not now alone and a line saying where to answer it (`src/core/connection/taskAllow.ts`).
- Acts that need a review, a typed fact, a sign-in or a device stay hand-over cards, listed above.

To add one,
give the line `proposes: "when-asked"`,
name it in `SETTING_PRESS_ACTIONS` (`src/shared/settingPress.ts`),
write its case in `settingOffer` and its request in `SettingPressCards`,
and add its states to `settingPressCards.test.ts`.

## Authority

- The captain may run every line.
- `asked` and `own-words` are the first mate's at any wake, with the captain's ask as evidence (INF-751): `asked` takes the captain's message, choice on any card or a schedule the captain set; `own-words` takes only the captain's typed words.
- `judgment` is the first mate's own judgment, with its reason as evidence (INF-638); standing directions are such a line ([standing-directions.md](standing-directions.md)).
- `hands` delegates to the captain through a hand-over card, or a card whose press makes the change; `yours` is captain-only.
- Whether an ask is the captain's is the first mate's judgment; the host does not read the wake's words to decide it.
- The first mate cannot run a change outside the catalog, and a shared request object may change only in the fields its named action claims ("Only the named ... action may change").
- Settings writes through the same action-catalog dispatcher as `app_change project-settings`, and a refused configure is a feed line, not a silent revert.
- A project change from a click applies only on the app's exact-change card (Apply change), which refuses if the saved project changed since the offer ([projects-and-working-copies.md](projects-and-working-copies.md), `docs/fleet.md` "Changing a project").
- Recovery and plugin consent stay the captain's own click; every other `hands` and `yours` line runs on the captain's words (below).
- A panel the captain agreed may change named settings runs those lines as the captain, while the captain's own click or key is in it, the same focus gate as a task move; the host allowlist `PANEL_CHANGES` (`src/shared/panelChanges.ts`) gives every line a yes or a grounded excuse, and the feed names the panel (`docs/ui-plugins.md`, "Changing settings"); pressed in another computer's window, a window's own line changes that window and a line whose request stays with the first mate's computer is refused (`panelChangePlace`).

## Your words

The captain's typed words carry their click's authority (`src/shared/wordsAuthority.ts`).

- `app_change` takes `from`: `turn`, a card's id, `crewmate-tab`, or `standing` with `task`.
  The host checks it with the rule `heardDirection` and `captainWordsIn` use (`captainOverrides.ts`) and reads the cited message's `through` mark.
  A message the record cannot find is unknown and passes nothing; an override keeps the mark of the words it cites, so a standing citation answers as the same screen or program, and an override with no recorded mark passes nothing.
- A window, paired view or phone message and the `command` door pass.
  A `connector:<name>` message passes only when that service holds every consent kind the click needs (`wordsConsentKinds`: `app`, plus `danger` for the acts in `WORDS_DANGER`, plus the act's own kind such as `integration`, `install`, `account` or `secrets`).
  A card's click carries no `through`, so only a typed reply counts.
  Words spoken on a call are a transcript and pass nothing, as for a direction heard from `turn`.
  `turn` reads the words of the message the action names (`docs/task-capture.md`, "Mechanics"); a turn that also holds a program's message answers as that program.
  A scheduled wake never passes.
- On the `direction` line,
  `from` and `task` beside the value cite the direction's words as `value.from` and `value.task` do:
  the host takes them into the value and `heardDirection` checks them,
  so the change is heard there or refused with nothing saved,
  and a citation in both places that disagrees is refused naming `value.from` (`src/core/pi/fork_directionCitation.ts`).
- A passing citation runs `hands` and `yours` lines as the captain, except the lines in `WORDS_STAY_YOURS` (a card's close, a merge, a panel's consent, recovery), whose own button is the act.
  Without a citation, a `hands` line offers its card and a `yours` line refuses naming `from`.
  `app_state` says per line what cited words do (`onCitedWords`: runs, opens or stays).
- The lines in `WORDS_ARRIVAL_ONLY` (a sign-in, a key, a joining link, the Secrets page) and a `hands` line with no change channel of its own run the card's own arrival: the one window the words came from (this computer's when the record keeps no screen for them, as for a command, a program or a card's cited reply; for words from a phone, which opens nothing itself, this computer's window opens it and the answer says so, naming the phone only as where the words came from) opens the page its button would, and no card is filed; when no window takes the step the answer says so and the card is filed instead, and when a window never answers in time the answer says the outcome is unknown and no card is filed.
  `account-sign-in` takes an optional `provider`, checked against the providers the app offers, which starts a new account's sign-in, or an `accountId`, checked against the known accounts, which signs that account in again; with neither named it starts nothing and the answer asks which.
  The arrival is asked of that one window (`inf:window:open`), never pushed to every window or browser page.
  `open-log` opens the log in a computer's browser instead of Settings, on the computer its value names or the one the words came from; it counts as opened only once that browser loaded the page, and a phone gets the card, whose press opens it there (`docs/web-view.md`, "The log page").
  No typed value goes through the first mate, and a device's joining link shows only in Settings > Devices.
- An act in `WORDS_DANGER` that is destructive or permanent first returns host-written readback words, taken from the line's own offer, and an id; it runs only on a later call citing a typed message newer than the readback.
- Each act is one operation and one Activity line, "On your words (“...”, from the window on MacBook): ...", keeping the words, the ask id, the screen, only the values that changed and the reverse value.
  An arrival counts for the captain's message as any applied `app_change` does once a window opened it (`fileOnWords`, `src/core/orchestrator/arriveOnWords.ts`); when no window took it, the card filed in its place counts as a card, and one that may have opened counts nothing.
  `undo` reads the latest such act from its saved operation, restores the value it replaced when the line has a `reverse`, and refuses when the action it names is not the latest.
  A refusal by the channel reads as "Nothing changed" and records no undo.
- The consent and destructive buttons that `ACTION_EXCEPTIONS` used to excuse are `yours` lines in [`src/shared/wordsSettingsActions.ts`](../src/shared/wordsSettingsActions.ts), each the button's own request: its value is `{ args: [...] }`, the channel's own argument list, so a line never accepts what the button would not.
  They cover updating a computer's app,
  installing or putting off an update,
  moving the first mate,
  keeping one of two,
  a computer's address,
  Tailscale sign-out,
  web search choices and removals,
  the usage connection,
  Claude token files,
  kept files and kept jobs,
  an allowance reader,
  the captain's hooks,
  the plans pictures are made on,
  updates with no password,
  the Infinitary command switch,
  a task browser's questions,
  a paired browser's removal and the browser door's Tailscale certificate,
  what a move set aside,
  the Video generation row,
  adding,
  updating or turning back on a panel or runbook from the shared list,
  and a connected program's pause,
  ticks,
  removal and answer link.
  A line that was offered as a card before (a computer's address, moving the first mate, keeping one of two, forgetting a kept job) carries its change on its own `hands` line in `handoverActions.ts` and keeps the card's refusals.
  Every one in `WORDS_DANGER` reads back its `says` first,
  from the value and the line's `current` read so it names the computer,
  job,
  program,
  browser,
  folder or added item,
  and an allowance reader's command or a recommendation tool's program or address whole;
  `offerReads` adds a second read the words may use (an account on another computer is named from the computers' sign-ins).
  The ids a line takes come from a read the first mate has: a running sign-in's id from the cancel line's own value, and a task browser's handle and question number from the `tasks.browser` read.
  A connected program's pause, tick, removal and answer page key and a saved place's forgetting write their Activity line only when the row before differs from the answer, since their handlers answer the whole view either way.
  Each runs beside the catalog's one-at-a-time queue (`unqueued`), as its button did, so a Cancel or Update later never waits behind the sign-in or install it stops.
  Its trail is written for the first mate's act on cited words only (`trailOnWords`): the captain's own press leaves the Activity line it left before, and an answer that says nothing was done (`asked: false`, `false`, a refusal) leaves none.
  Words that came through any connected program never run a line in `WORDS_ABOUT_PROGRAMS` (a program's pause, ticks, removal and answer page), so a program cannot change its own place; the answer-page line runs only to end it, since making or copying one puts its key in a message.
  The check, cancel and discover steps of a sign-in the captain started are lines too and carry no key, code or password; starting a sign-in and answering its prompt stay outside as credentials.
  These stay in `ACTION_EXCEPTIONS` with their ground:
  `inf:secrets:decide` (a device's signature),
  `inf:update:hold` (the window's own hold),
  `inf:app:reset-prepare` and `inf:home-reset:start` (the system's confirmation),
  `inf:local-yes:answer` and `inf:local-yes:end` (the person at that computer),
  the four `inf:card-links:*` changes (a card anyone with its link opens),
  `inf:settings:live-voice:set` (its approval screen and test call) and `inf:browsers:push` (a paired browser's own subscription,
  after its own notification question),
  with the rest the list in `wordsSettingsActions.test.ts` names.
  Removing an added runbook or an added panel and switching a task to another model are claimed by the `panel-remove` and `task-actions` lines,
  since `install_plugin`,
  `personalize` and `update_task` already do them.
  A card's own buttons are pressed by `card-press` below.
- `card-press` (`src/shared/cardPressActions.ts`, `src/core/connector/cardPress.ts`) presses a declared button on an open card as the captain's click, through `CardActions.act`, on cited typed words: `value` is `card`, `version` (`<revision>/<lifecycle>`, the card's offer and lifecycle ids, as `cards` prints it), `button` and `answers` by question name as the window's footer sends them (`windowAnswers`).
  The host reads the button's consents with `consentKindsOf` and holds them against where the words came from: a window, paired view, phone or the `command` door passes; a connected program's words press only when it is connected and not paused, holds the `answer` ability and every kind the button asks for, and never a `connector` kind (a program's words never widen its own ticks).
  A press that opens a page refuses when no window can open it, and an answer written in words must be quoted from the cited words: a Something else row, `anything_else` and a free-text field; a pick, number or date is a typed fact.
  A card read at another version presses nothing and answers with the card as it is now.
  A button that goes with typed fields or an administrator's password (`windowOnlyReason`) refuses and brings its card to the front instead.
  A `danger` button or a `settle discard` first reads back the card's title and words and runs only on a newer typed yes, as the lines in `WORDS_DANGER` do.
  A Secrets approval still asks the home computer's own system confirmation, since the press only starts its flow.
  The press is recorded on the card's `action` observation as `fromWords` (`docs/card-evidence.md`).
- Settings > General has the switch `words-act-like-clicks` (`inf:settings:words-act:get/set`, on by default, shown in every window that reaches a home with the contract change `words-act-switch`).
  Words change it, and a program's words never turn it on or widen the service's own ticks.

## Compositions

- Settings → Projects and the first mate's `project-settings`, `project-runs-on`, `project-name` and `project-tags` share this path ([projects-and-working-copies.md](projects-and-working-copies.md); tags in `docs/task-tags.md`).
- Settings → Automation's edits are catalog lines over `inf:automation:list` ([automation.md](automation.md)).
- Settings → Intelligence (first mate model and account, crew slots, pins, routing, decision answerer) is catalog lines ([intelligence-buckets.md](intelligence-buckets.md)).
- Proposal and hand-over cards are ordinary host cards under [cards-and-consent.md](cards-and-consent.md); `show-card` brings a card forward and runs no effect.
- Card moves: `show-card` (`inf:cards:show`) and `card-aside` (`inf:cards:minimize`, putting aside only) are `asked` lines over the requests the window's minus and its show send, so the captain's own press and the first mate's move are one path (`src/shared/cardMoveActions.ts`, `docs/card-threads.md`, "Moving a card"); each reads every card off the stack by its place before and after, and only the first mate's move leaves a feed line.
  `card-aside` says to put a card aside only when the captain asks, never on the first mate's own judgment.
- The trail is the task record's `operation` rows and Activity's feed lines ([tasks.md](tasks.md)).

## Failure and recovery

- A refusal is returned as text naming what is missing (evidence, typed words, the captain's own Settings) and changes nothing.
- A refused project configure from Settings is a feed line, never a silent revert in the window.
- A settled run lives in memory: a restart ends it, and the record keeps what it settled.
- Account writes are acknowledgements; the value is read back through the account view.

## Uses

- Settings → Projects and `app_change project-settings`, through one dispatcher.
- The window Size picker, the size keys, the View menu and command search, all making the `window-size` change.
- Theme, wash and panel arrangement from Settings → Appearance or the first mate (`theme`, `panel`).
- Settings → Automation's edit, pause and delete (`automation-edit`, `automation-state`, `automation-pause-all`, `automation-delete`).
- Settings → Automation's Remove for good and Check on a job kept running (`kept-job-remove`, `kept-job-check`).
- Settings' undo and repair buttons, run by the first mate when asked: Keep it, Cancel a move, Stop keeping a copy, Fix it, Try again, Retry and Ask again on a panel, End now on a read of secrets, Remove on a private site, and turning a decision model use off.
- The first mate's `project-setup` proposal card and its hand-over cards.
- The first mate's `show-task` and `show-settings`, beside a panel's `point.openRecord` and `point.openSettings`.
- A panel's `settings.change`, for the lines its `actions` grant names (`src/core/personal/panelChange.ts`).
- A batched project's batches by hand, `project-batch-control` (Start now, Pause, Resume, Stop), from the Batches panel or the first mate (`docs/forge.md`, "Batch controls").

## Checks

- [`src/shared/actions.test.ts`](../src/shared/actions.test.ts): action permissions, channel parity and per-field claims.
- [`src/core/core.settings.test.ts`](../src/core/core.settings.test.ts): dispatch and refusals.
- [`src/core/core.settings.trail.test.ts`](../src/core/core.settings.trail.test.ts): settled runs, and the one operation and Activity line each change leaves.
- [`src/core/core.settingsParity.test.ts`](../src/core/core.settingsParity.test.ts): the first mate's Settings acts and their refusals in the whole core.
- [`src/core/core.settingsParity.windows.test.ts`](../src/core/core.settingsParity.windows.test.ts): a window's own setting changed at the named computer's window, and read back.
- [`src/core/viewWindows.test.ts`](../src/core/viewWindows.test.ts) and [`src/shared/windowAnswer.test.ts`](../src/shared/windowAnswer.test.ts): an ask answered only by the window asked, and how a window answers.
- [`tests/e2e/paired-window-settings.spec.ts`](../tests/e2e/paired-window-settings.spec.ts): the first mate changes a paired Mac's usage unit and key reminder at its window, and its own computer's key reminder at its own, in two apps.
- [`src/core/preferences/shellPreferences.test.ts`](../src/core/preferences/shellPreferences.test.ts): the one presentation writer.
- [`tests/e2e/activity-runs.spec.ts`](../tests/e2e/activity-runs.spec.ts): a run of steps is one Activity line.

## Where the detail lives

- [`docs/orchestrator-contract.md`](../docs/orchestrator-contract.md) "App action catalog (4.54, pieces 1–4)" and "Settled runs".
- [`docs/fleet.md`](../docs/fleet.md) "Changing a project" and "Asking the first mate to add a project".
- [`docs/automation.md`](../docs/automation.md) "One owner".
- [`docs/keyboard.md`](../docs/keyboard.md) "Handlers" for the size keys.
- [`docs/principles.md`](../docs/principles.md) "Standing product principle (captain, 2026-09-19)".
