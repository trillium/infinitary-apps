# The connector

Programs on the first mate's computer connect to Infinitary through `infinitary-axi mcp --as <name>`, an MCP server on stdio, after the captain allows them on a connect card.
Through 38 tools a service does what the captain does in the window:
decides cards,
talks to the first mate,
steers the crew,
runs tasks,
relays chats that have no threads,
reads and moves the cards each screen shows,
takes a picture of a screen,
zooms a computer's window and moves what a screen shows (`docs/screens.md`),
runs the window's own commands on any screen by id,
and,
as an admin,
says what other programs may do.
Through four resources it reads the open cards, one card, the conversation and one task, and hears when one it subscribed to changes.
`src/core/connector/` owns it, `src/shared/connector.ts` holds its shapes, `src/core/dispatcher/connectorHandlers.ts` answers its Settings requests, and the two commands that reach it run in `src/core/axi/captainCommands.ts` (`mcp`) and `src/core/axi/windowProgramCommands.ts` (`program`).

## How a line travels

The launcher (`resources/axi-bin/infinitary-axi`) reads one JSON-RPC line at a time from stdin and answers each in the background, so a long wait for the first mate never holds the calls behind it.
It writes the line to a file and runs itself as the hidden `mcp-call <service> --session <id> -` reading that file,
with the `--abilities` and `--grants` it was given,
then prints the one line it answers,
one at a time under a lock.
The session is 32 hex digits the launcher makes from `/dev/urandom` when it starts: one run of the client, which its subscriptions belong to.
A line over 1 MiB is answered by the launcher itself with an error naming its id, because the door takes at most that.
`mcp-call` posts to the local door like every other verb of the command, as the `captain.connector` operation, and `CommandDoor` hands it to `Connector.handle`.
Nothing but the session's subscriptions is held between lines, so a service may start and stop at will; what lasts is in `connector.json`.
The door's checks stand: a program Infinitary started is refused, and the inbox switch in Settings, Integrations, turns the connector off with the rest of the command.

## Connecting

A service's first call that needs its tools or resources (`tools/list`, `tools/call` or a `resources/` method) records it as pending and puts up the card `card-connector-<name>`.
It lists the seven abilities and the seventeen consents, each ticked as the service asked and ticked or cleared by the captain.
The service asks with the launcher's `--abilities` and `--grants`,
comma lists of the words below,
such as `infinitary-axi mcp --as deploy-bot --abilities read,answer --grants merge`;
with neither,
every ability is ticked and no consent.
A word the connector does not know is refused on every call,
naming the words it takes,
and puts up no card;
the launcher itself refuses anything but lowercase letters,
commas,
dashes and underscores,
or more than 200 of them.
A service still waiting that asks again for other rows has its card redrawn with them; once it is connected, what the captain allowed stands until it is removed.
Allow connects it with what stayed ticked (the host ops `connector-allow` and `connector-decline`); Allow everything connects it with `everything` on ("Allow everything"); Not now leaves it refused until it is removed in Settings.
Until the captain answers, every call is refused naming the card.
A program is let in with no card when an admin program, the captain's command or an edit of the file says so first ("An admin program" and "Writing a grant into the file"), and a card already up comes down.

## The 38 tools

| Ability | Tools |
| --- | --- |
| read | `home`, `cards`, `card`, `card_media`, `conversation`, `tasks`, `task`, `activity`, `knowledge`, `read_cards`, `usage`, `usage_lanes` |
| answer | `choose`, `done`, `done_many`, `close_card` |
| talk | `talk_to_first_mate`, `reply`, `take_back`, `steer_task`, `interrupt_task`, `chat_send`, `chat_updates` |
| run | `task_button` (start, stop, continue, queue, unqueue, drop, `fast_path`, `leave_fast_path`), `new_task`, `start_task`, `move_task` |
| notes | `note` |
| screens | `screens`, `show_card`, `show`, `scroll`, `screenshot`, `zoom` |
| commands | `window_commands`, `window_run` |
| the `connector` consent | `programs`, `allow_program` |

A tool is served only when its ability is ticked, and the last two only on their consent, so a program that is no admin is served 36 at most.
A program the captain gave admin controls is served five more,
which the table leaves out:
`app_state`,
`app_change`,
`give_secret`,
`move_sign_in` (`docs/helper/fork_admin-controls.md`) and `add_connection`,
which adds a custom connection on the captain's words when the program holds the `account` consent (`docs/helper/fork_account-commands.md`,
"A connected program").
A grant binds only a program that goes through `mcp`: a program that runs `infinitary-axi` directly still has the window's authority, including over a connect card's Allow.
Every tool calls the published contract's own requests as the captain's command does (`inf:cards:act`, `inf:converse`, `inf:task:steer`, and so on), so a window's rules apply unchanged.
`choose` names the card version the service read and is refused when the card was redrawn or closed since; the refusal is a version conflict carrying the card as it is now (`ToolConflict`).
It carries every answer, the card's field as words, files and pictures, and answers with the card as it stands after the press: still open at its new version, or closed with how it ended.
Every screen that shows the card draws a `choose` press before it is sent, whatever the service's abilities (`docs/screens.md`, "A program's press").
It sends what the window's footer click sends (`windowAnswers.ts`): every question the card asks, a question it leaves out as the window sends it untouched (a skippable one as its Default, marked skipped), and each option's label.
It refuses an option the question does not offer, words on a question with no Something else row or past the 500 characters that row holds, and more than one value on a question that takes one; blank words are no answer, and it holds the default button until every required question has an answer, as the window does.
A Not until is a button of the card like any other; its answer says when the card comes back.
`card` names each question's options, recommended and prefilled answers and whether it takes several values (`questionReadings` in `src/shared/cardQuestions.ts`).
It marks each button the program cannot press now: `needs_grant` with every consent the press asks for and the program lacks, or `window_only` on one that needs the person there.
`cards`, `home` and `talk_to_first_mate` list a card's button ids, and name the same marks under `held_back` when a button has one; a version conflict and a screen's front card carry them as `card` does.
A chat's card line is kept words with numbered buttons, so it carries no mark, and a refused press there names the ticks as `choose` does.
The marks are the press's own check: `cardHolds` and `connectorCardGate` (`cardGate.ts`) read one answer (`holdOn`) with the same grants, so a button a read leaves unmarked is never refused for a consent when its card and the grants stand as they were read.
A chat numbers the same options, so every number it offers is one a press accepts.
The tool descriptions follow the program's own abilities and grants: a program without answer reads that it may not press a card's buttons and why, and `choose` names the consents it holds and lacks.
`talk_to_first_mate` with a card presses nothing there: the first mate reads the words beside the card.
`reply` writes in a card's thread and presses nothing; its answers are what the window's reply sends with the captain's words, the same as a press's but without the card's field, since the reply's words are what that field holds.
Answers on a reply need the answer ability, because giving a card's questions answers is answering cards: a program without it is not offered them in `reply`'s input, reads why in its description, and is refused with that reason if it sends them anyway, while its words alone still reach the thread.
`talk_to_first_mate` waits up to 50 seconds for the reply line and any new card, and answers with the message's id (the newest round's `askId` once the round with its words appears), which `take_back` names.
`card` lists the pictures, demos and files a card carries by the names `card_media` reads, for a live card and for a past one; the pictures a window attaches to a choice are not served there.
`tasks` lists the board, live work and work closed this week; with `search` the task with exactly that key always comes first, open, closed at any age or dropped, from the key index (`inf:tasks:keys`), so newer tasks naming a key in their goals never push that key's own task out.
After it come the newest tasks whose key, title or goal holds the words: the board's matches, then the closed work the board leaves out (`inf:tasks:search`, its newest 50), up to 80 rows; older matches drop out, and narrower words reach them.
Every tool that names a task by key (`task`, `activity`, `steer_task`, `interrupt_task`, `task_button` and the task a message is about) finds it through the key index at any age, and an unknown key is refused in words naming `tasks`.
`cards` with a task's key lists every card that task showed, open and past, newest first, with how each past one ended (`inf:tasks:detail`); `card` reads a past one by its id.
With a `filter` it searches open and ended cards ("Searching cards" below).
`window_commands` and `window_run` drive any screen by command id (`docs/keyboard.md`, "From outside the window"): `screen` is `here`, a computer's name, `iphone`, `phone:<name>`, `browser` or one window's or web view page's id from `screens`, and `target` names where a go-to command goes.
`window_run` of `cards.done`, `cards.decline` or `cards.choice-N` needs the `answer` ability too, refused in `choose`'s words before any screen is asked; with it, `window_run` asks the screen which button it would press (`dry`) and presses that button as `choose` does, through `inf:cards:act` or `inf:cards:note-done`, so the same consents are checked, read from the button, and one that needs the person there is refused; every other command runs on the screen as its key would.
`window_run` of `size.larger`, `size.smaller` or `size.reset` is refused while Let programs zoom your windows is off (`docs/screens.md`, "Zoom").
A service ticked before `commands` existed does not hold it until Settings ticks it; Settings offers that tick only when the home lists the `window-run-screens` change, since an older home refuses it (`abilitiesToTick` in `ConnectorsSection.tsx`), and a view that does not list it reads the services without `commands` (`withoutNewerServiceFields` in `cardCompatibility.ts`).
`card_media` answers as MCP content the client can show:
a picture or a whole GIF as an image,
a whole sound clip as audio,
and anything else,
such as a recording,
a part of one or a file,
as an embedded resource with a text item giving its size,
and the next offset when the part does not reach the end (`cardMediaContent` in `fork_mediaContent.ts`).
A service keeps 32 chat channels; opening one more drops the one read least recently and says so in the new channel's first item.

## Pictures

`choose`, `done`, `talk_to_first_mate`, `reply`, `steer_task` and `new_task` take `images`, up to four pictures in one shape (`fork_connectorPictures.ts`).
Each is `{ mimeType, data }`, a PNG, JPEG, GIF or WebP in base64, or `{ path }`, the absolute path of a picture file on the first mate's computer.
The pictures in base64 may be 400,000 characters together, about 300 KB before base64, since one call must fit the door's 1 MiB.
A picture by path may be 5 MB, as one in the message box may, so a phone's or a computer's screenshot goes by path.
`ConnectorTools.call` reads each path once the tool is known to be allowed, as the message box reads a chosen file (`importChosenFile`): a regular file, never a link, whose bytes say it is a picture.
Any other path is refused in the same words whatever is there, and nothing is sent.
A program limited to one project names no path, since it may read that project's cards and never the computer's files.

They travel as the window's own do:
with `talk_to_first_mate` on the message to the first mate, whose crewmate gets them when that message starts or steers one;
with `reply` in the card's thread, to whoever answers the card;
with `steer_task` beside the words to the crewmate.
`new_task` has no message of the captain's to carry them,
so the task itself keeps the copies,
on a note of its record (`keepProgramPictures` in `src/core/tasks/fork_programPictures.ts`),
written with the task.
`TaskCapture.pictures` reads them there,
so its crewmate is briefed with them whenever it starts,
after a wait,
a failed start or a relaunch too (`docs/task-capture.md`,
"Pictures stay with the task").

## Crew and account use

`usage` (read) answers `inf:usage:now` (`docs/usage-now.md`): the crew working now and each inference account's newest call, model, task and computer.
A program limited to one project is not served it, since it names every project's tasks (`CLIENT_TOOLS` is unchanged).
Settings, Integrations, Connected services shows Serve crew and account use (`ConnectorUsageRow.tsx`), on until the person turns it off; off, the tool is not listed and a call is refused naming the setting.

## Many cards in one call

`read_cards` (read) takes up to 50 card ids and answers `{ cards }` in the order asked: each row is what `card` answers for that id, with `full` and `thread` applied to every card, or `{ id, error }` for a card that cannot be read, such as an id that names no card, so one failing card never hides the rest.
It reads the open cards once for the whole call, where `card` reads them once for each id.
`done_many` (answer) takes up to 50 `{ card, version, words? }` and presses Got it or Done on each as `done` does, one after another.
Each note answers on its own: `{ card, done: "yes", now }`, or `{ card, done: "no", error }`, with `now` the card as it stands when it was redrawn or closed since the program read it.
A note that fails never stops the rest.
Both come from the MCP usage review, where one conversation read 681 cards one call at a time and Duet pressed Done 54 times in 8 minutes.
A program limited to one project is served neither (`CLIENT_TOOLS` is unchanged).

Settings, Integrations, Connected services shows Let programs read and finish many cards at once (`ConnectorBatchRow.tsx`), on until the person turns it off.
While it is off, `tools/list` leaves both tools out and a call is refused in words naming the setting and pointing at `card` and `done`.
`inf:connector:batch:get` and `inf:connector:batch:set` read and set it, and `ConnectorStore` keeps it in `connector/connector.json` as `batchOff: true` only while it is off (`docs/saved-data-compatibility.md`, "A connected program's batch switch").
Words typed to the first mate can turn it (`connector-batch` in `wordsSettingsActions.ts`), but never words that came through a connected program (`WORDS_ABOUT_PROGRAMS`), and a panel cannot.
A home from before the switch refuses both requests, and the row stays hidden there (`src/shared/contract-changes/connector-batch.md`).

## Searching cards

`cards` takes a `filter`, a JSON object of conditions that must all match, and answers one page of cards, newest first: an ended card by when it ended, an open one by when it was raised.
With no argument, `cards` lists the open cards as the stack draws them; with `task` alone, it lists every card of that task, the ones a run card lists among them.

| Field | Takes | Matches |
| --- | --- | --- |
| `status` | `open`, `closed` or `all` | open cards, ended ones, or both |
| `title`, `body` | `{"contains": "grants"}` | words anywhere in the title or in the body's text, in any case |
| `task` | a task's key | the cards of that task, and the ones its timeline names |
| `project` | a project's key or name | the cards of that project's tasks |
| `from` | `host`, `firstmate` or `crewmate` | who wrote the card |
| `screen_step` | `true`, `{"where": "task browser"}` or `{"kind": "sign-in"}` | cards that need the captain's hands on a screen (`docs/card-authoring.md`, "A card for the captain's screen"), the ones at a place or of a kind |
| `created`, `updated`, `closed` | `{"after": …}`, `{"before": …}` or both | when it was raised, last changed or ended |
| `and`, `or` | a list of filters | every one of them, or any one |
| `not` | a filter | cards that do not match it |

| Given | Expect |
| --- | --- |
| no argument | the open cards, in the stack's order |
| `{"status": "closed"}` | ended cards only, newest first, a page at a time |
| `{"status": "all", "title": {"contains": "grants"}}` | open and ended cards whose title holds "grants" |
| `{"status": "closed", "updated": {"after": "2026-12-01"}}` | ended cards changed after December 1 |
| `{"task": "FORK-696"}` | every card of that task, open or ended |
| `{"or": [{"from": "firstmate"}, {"title": {"contains": "merge"}}]}` | open cards that match either |
| `{"and": [{"status": "closed"}, {"not": {"from": "crewmate"}}]}` | ended cards a crewmate did not write |
| `{"screen_step": true}` | the open cards that need the captain's screen, each row carrying its `screen_step` |
| `{"screen_step": {"where": "task browser"}}` | the marked cards at that place, in any case |
| `{"screen_step": {"kind": "fingerprint"}}` | a refusal naming the kinds that pass, and no cards |
| `{"owner": "me"}` or `{"title": {"matches": "x"}}` | a refusal naming the field or operator, and no cards |

- **Open only unless asked.**
  A filter that names no `status` reads open cards only and its answer's `note` says so, except one that must match a task or a `closed` date, which reads both.
- **A decision a run card lists.**
  A filter also finds an open card an automation's run card lists in its place (`docs/automation.md`, "A run's card"), which `cards` with no filter leaves out, as the stack does.
  `card` opens it by its `id`, and its own buttons answer it as its row on the run card does.
- **Dates.**
  A day such as `2026-12-01` is the whole day on the home's own clock, and `after` and `before` both leave it out; a time carries its zone, such as `2026-12-01T09:30:00Z`.
- **Last changed** is the newest of the card's raising, its revisions, presses and end, and the lines of its thread; someone seeing it changes nothing.
- **An ended card's words** are the ones last written, so one revised unseen and then withdrawn is found by words that `card`, which shows the version last seen, may not show.
- **Pages.**
  `limit` is 40 unless set and at most 80.
  When more cards match, `next_cursor` sent back as `cursor` with the same filter reads the next page; a cursor sent with another filter is refused.
  The next page holds cards older than the last one read, so no page repeats a card, and a card that ends between two pages moves to the front, where only a new search finds it.
- **A row** carries `id`, `title`, `status`, `task`, `from`, `created`, `ended`, `updated` and `version`, the version a press on an open card names, and `card` opens it by its `id`; a marked card's row, and every `cards` list row and `card` read, also carries `screen_step`: `where`, `kind`, `open` when it has one, and `why_only_you`.
- **Refusals.**
  The core reads the filter (`readCardFilter`, `src/core/storage/cardFilter.ts`) and refuses the first thing it does not know with its place, such as `filter.or[1].title: no operator "matches"`, and what passes there.
  `filter`, `limit` and `cursor` do not go with `past` or with `task` beside the filter.

`inf:cards:search` is the request (`CardSearch`, `src/core/orchestrator/cardSearch.ts`).
It tests open cards as the stack draws them, with the ones a run card lists (`EndedCards.stack`), and walks ended ones in the read-only record process (`selectEndedCards`, `src/core/storage/cardSelection.ts`) over the `cards_ended_order` index, reading a card's body, thread or task only when a condition needs it.
That process also answers task starts, so a walk over a long history stops after a tenth of a second and goes on in another read.

## Consents

`consentKindsOf` (`grants.ts`) reads a button's typed effect and flags, never its words, and names every one of seventeen kinds that applies, all of which a service must hold.

| Consent | The buttons it opens |
| --- | --- |
| `merge`, `discard` | a Merge, and dropping a change unmerged |
| `request_write`, `integration` | one held write where the project lives, and an integration's held call |
| `standing` | Yes, and make it standing, beside `request_write` |
| `allows`, `validation`, `required_action` | a consent a card asks for, a validation approval, and a step only the captain does |
| `browser` | taking over a task's browser |
| `danger` | a button marked dangerous |
| `spend` | a choice of what may be spent: a cost, credits, a saved reset, Stay on an account, or going on in a cloud sandbox |
| `account` | an account's sign-in, its setup token, or a switch to another |
| `install` | adding a panel, and updating a computer |
| `stop` | Stop task |
| `app` | the app's other own choices, such as moving the first mate or a task and adding a project, a run card, and a button that opens a page in the window |
| `secrets` | a Secrets approval |
| `connector` | a connect card's Allow and Not now, and the two admin tools |

`CardActions.act` refuses a press of a kind the asking service holds no grant for, before anything is recorded, and the refusal names every tick the press still needs, keeps the pick in Settings for the captain's own click and asks them on a card ("Asking when a press is refused").
A connected service's pick shows on its card in the window,
never pressed:
the footer names the service and the button,
and that button's rest label and accessible description say the same (`fork_connectorPicks.ts` reads the integrations view's `connectors`);
Settings lists it too.
A kind is pressed only on its own grant; one grant never opens another.
Every consent starts unticked unless the program asked for it and the captain left it ticked on the connect card, and only the captain, an admin program or an edit of the file adds one to a connected service.
A service is paused, removed and has its abilities and consents ticked in the desktop window only, and the iPhone and iPad app does not list `connector-services`, so it does not show the connected services nor a service's mark on a line.
The connect card's and the press card's buttons reach a phone of any build, which reads a host effect's operation as text and sends the press to the home, as it does for `update-computer` (`readsConnectorButtons` in `taskAllow.ts`); a desktop view reads them only when it lists `connector-services`.
`HOST_OP_PLACE` in `grants.ts` sorts every host operation as ordinary, as one of the consents that answer for what it does (`PLACE_CONSENTS`), or as one that needs the person there, so a new one cannot ship unplaced; an operation this build does not know reads as `app`.
A service holding `connector` sets what any program may do, itself and every consent included, so its tick is worth all of them.
A Secrets approval pressed on the `secrets` grant goes the way the captain's click does, so allowing a use still asks for the system confirmation on the first mate's computer (`docs/secrets.md`).
A run card answers its rows through their own cards, where a refusal only leaves a row open, so its Send my picks asks for `app` and every consent any button of its rows asks for, and its Not now for `app` and what each row's own no asks for (`rowsOf` in `cardGate.ts`).
Two kinds of button need the person there, and no grant opens them (`windowOnlyReason`): `secrets-keep` and `secrets-bring` go to Secrets on requests of their own with what the window's fields hold, never as a card choice, and the three background service restarts of `docs/fseventsd.md` open an administrator's password prompt where they are pressed.
Their refusal (`ConnectorWindowOnly`) tells the program which of the two it is.
The card that asks the captain about a change an admin program wants needs the person the same way (`docs/helper/fork_admin-controls.md`, "The captain's consent").
So does the yes to a project's code running at a cloud account (`allow-cloud`), which lasts and sends that code out.
A button that opens a page, such as Add account, Make a setup token or Open the page, opens it in the window on the first mate's own computer, where it does what the captain's click does (`openHere` in `windowRunChannels.ts`, `openEffect` in `src/renderer/src/app/cardActions.ts`), so a program's press can move that window to another page.
`choose` asks for that window before such a press (`needsWindow` in `grants.ts`), and refuses the press with the card still up when none can take it.
Its answer names the page alone, never a card page's address or a token's account.
A window showing another first mate (`docs/view.md`, "Several first mates") takes no such press, since what its page opens would act on that first mate: it answers that it is showing another, both before the press and to an effect that still reaches it.
A service connected before `standing`, `app`, `secrets` and `connector` existed holds none of them until Settings ticks them; Settings offers those ticks only when the home lists the `connector-every-button` change, since an older home refuses them (`kindsToTick` in `ConnectorsSection.tsx`), and a view that does not list it reads the services without them (`withoutNewerServiceFields` in `cardCompatibility.ts`).
A service connected before `spend`, `account`, `install` and `stop` existed holds none of them either, and the `connector-admin` change keeps them from older homes and views the same way.
A validation approval is the button of a task's requested validation permission, read from the task's record, never from a field on the card.
`task_button` stop needs the `stop` or the `danger` grant and drop needs `danger`, and the host refuses them to a service without it (`lacksToEnd` in `grants.ts`).
`task_button` `fast_path` and `leave_fast_path` need the `run` ability and no consent: they write priority 0, or the one it had, through `inf:task:fast-path` as the captain does, and refuse while Settings, Appearance, Fast path buttons is off.
`close_card` closes only a card its author ended, never a live one, which the window's minus would put aside without telling its author.

## Starting a task

`new_task` files one task and starts a crewmate on it, with no turn of the first mate (`newTaskTool.ts`).
It calls `TaskIntake.commission`,
the door the first mate's own `spawn_crewmate` uses,
so the project's delivery,
merging and rigor,
the routing,
the accounts' Use when rules and the waits for allowance or room all apply unchanged.
It takes a title,
a goal,
the captain's own words,
a project by name,
constraints,
`read_only` and a priority;
a project the home does not know is refused with the names it does know,
and nothing starts.
`computer` puts it on one computer by name,
or `this-mac` on the first mate's own,
as spawn's `runs_on_ask` does;
left out or `project`,
the project's own Runs on decides,
and a computer the crew does not know or that takes no new work is refused before a task is recorded.
The brief says which program started the task and that the program wrote its goal, and carries `words` as the captain's own.
`images` go to the crewmate with that brief ("Pictures" above).
It answers with the new task's key once the task is recorded, before the start has run: what a start waits on, or why it failed, is on the task.
It is under the run ability with `task_button`, so a program limited to one project is never served it.

In this fork a program also launches a task on one account of one computer,
as the captain asked of Claude Duet ("launch X task on Y account on Z machine", fable-cw5.53; `docs/helper/fork_task-own-account.md`).
Both ways run the checks the first mate's `update_task` `account` runs (`resolveAccountAsk`),
refuse with the same words,
and never choose another account or computer.

- `new_task` takes `account` beside `computer`:
  the account's login email,
  its name in Settings or its id.
  `computer` must be named in the same call (never left out, `project` or `automatic`), since an account is one computer's own.
  `TaskIntake.commission` checks the account on that computer before a task is recorded (`commissionAccountAsk`),
  beside its check of the computer,
  so a refusal files and starts nothing.
  The task is filed with `account_ask` beside `runs_on_ask` and starts on that account.
- `start_task` takes `task` (a key),
  `account` and `computer`,
  all three required,
  for a task already filed that has not started (`fork_startTaskTool.ts`, `launchTaskOn` in `fork_launchTask.ts`).
  It resolves the computer,
  judges where the task runs and its account,
  writes both asks in one edit and then starts the task with the captain's own Start,
  with no turn of the first mate.
  It answers `{ task, start, account, computer, said }`:
  `start` is `yes`,
  or `already` when the task is already started or starting on that account of that computer,
  which starts nothing a second time.
  A task that has started on anything else is refused and keeps its computer and account;
  the refusal says it passes only for a task that has not started.
  A start the crew refuses after the edit, such as one its open card holds, leaves the two asks on the task and says so.
  It is under the run ability and needs no consent, as `task_button` start.
- Both take `model` too, which pins the task to one model of that account and so to one allowance (`docs/helper/fork_usage-lanes.md`):
  the model's id, or plain words such as "Fable week".
  It needs `account` and `computer` in the same call.
  The answer then carries `lane`: the account, the computer, the exact model, each bucket with how much is used and when it resets, and `unknown` for what the reading leaves out.
  `start_task` answers `waiting` when that allowance is spent: the task starts there by itself at the reset, on nothing else.
- Both take `admin_force` as well, off unless passed, for the one program the captain gave it in the connector's file:
  the launch goes past the named account's pause, Use on and Use when for that task alone (`docs/helper/fork_admin-force.md`).
- `usage_lanes` lists the lanes that can be named,
  each with its buckets and whether a launch there starts now, waits or is refused, and why.
  It takes `account`, `computer`, `model` and `project` to narrow it.
  It names every account of the captain, so a program limited to one project is never served it.
- `task` answers `lane` for a pinned task: what was asked, what it ran on, and `kept`.

## Moving a started task

In this fork `move_task` moves work that has started onto one account of the computer it runs on, which `start_task` refuses (`fork_moveTaskTool.ts`, `moveStartedTaskOn` in `fork_moveStartedTask.ts`).
The captain asked it of two idle tasks an account's rules held: "it should go onto account one with Fable on the Ultra".

- It takes `task` (a key),
  `account` and `computer`,
  all three required,
  and `model` to change the model the task runs on.
  The computer is the one the task runs on;
  any other is refused, since a move to another computer is the first mate's.
- The account is checked as a launch checks it (`TaskPlacement.accountNamed`, `resolveAccountAsk`):
  a paused,
  signed-out,
  withheld or rule-skipped account and one that does not list the model are refused in the launch's own words.
  A spent allowance is refused too, where a launch would wait:
  a move binds its account at once, and a spent one binds none.
- Once the checks pass, the task is asked onto the account (`account_ask`) and the engine's own move reopens it:
  a move to the named model when the model changes (`TaskMoves.requestMove`),
  whose account pick reads only the asked account,
  else an account switch on the same model and conversation (`TaskMoves.switchAccount`).
  A named model is pinned beside the account (`model_ask`) once the task runs on it, as a launch pins it;
  with no model named the task keeps the model it runs on and is not pinned to it.
  A task already pinned to one model keeps it: naming another is refused.
- It answers `{ task, moved, agent, account, computer, model, said }`.
  `moved` is `yes`,
  `already` when the task already runs on that account and model,
  which writes the ask and hands its crewmate what waits on its lane,
  or `after_turn` when its crewmate is mid-turn, so the move runs when that turn ends;
  after such a move to another model, a second call pins the model.
  `agent` says whether the crewmate actually started:
  `working` while a turn runs,
  `idle` when none runs and nothing holds its lane, as after a move with nothing waiting on it,
  or `held` with `held_by` naming what holds its lane (`CrewFacts.laneHold`).
- A refusal changes nothing.
  A move the engine refuses after the ask was written takes the ask, its force and its model pin back to what they were.
- It takes `admin_force` as `start_task` does (`docs/helper/fork_admin-force.md`), with `model` and the captain's `words`:
  the move goes past the named account's pause, Use on and Use when, agent caps included, for that task alone.
- It is under the run ability and needs no consent, as `start_task`.

## Allow everything

`everything` is a field of a service in `connector/connector.json`, set by the captain's Allow everything on the connect card or on the press card, by the Allow everything switch in Settings, or by a program holding `connector` that presses either card's Allow everything button.
While it is on, a connected service holds every ability and every consent, kinds added later too: `ConnectorStore.get` and `views` read its lists as full, so the tool lists, the gate and Settings all agree, and Settings draws every tick on.
The ticks the captain gave stay in the file (`ticked`), and Allow everything keeps the connection, the chats and those ticks.
Settings, Integrations draws it as a switch per connected program with no project limit, the first row under the project limit, when the home lists `connector-allow-everything` (`contract-changes/connector-allow-everything.md`): it is the `{ everything }` tick of `inf:connector:allowed` (`Connector.tick`, `ConnectorStore.allowEverything` and `endEverything`) and the view's `everything` field, which is `true` only while it is on.
On, the single ticks show as covered and the switch says so; off, the program holds the ticks kept beside it again, exactly as they were.
Like the other consents it is the captain's, and the crew have no tool for it: the first mate ticks it only on the captain's cited typed words (`connector-allowed`), never on words that came through a connected program; an admin program changes ticks with `allow_program` but sends no `{ everything }` tick, so it can turn the switch on only by pressing a card's Allow everything button, which it may as it may any connect card.
It ends when the captain changes any tick in Settings, on or off, and the change applies to the ticks kept beside it, so the program holds those ticks again with that one changed.
It also ends when an admin or the command takes something away through `Connector.grant`, which starts from the kept ticks too; one that only adds leaves it on.
A short list in the file does not end it: an edit takes `everything` as the file says it, and ends it only when the file says it is not on.
A client of one project never holds it.
Every program that connects under one name shares it, such as every client behind one MCP gateway, so the card says that Allow everything lets each of them press every button, Merge and spending included, and let other programs in.

### What changes a permission

`Connector.tick` carries a tick in Settings, the command's `program allow` and `program clear`, and an admin's `allow_program`, and writes one Activity line naming the program and the permission, worded from the ticks the program held before and after (`saidChange`): `feedConnectorGave`, `feedConnectorTook` or `feedConnectorGaveTook` for ticks, `feedConnectorAllowedEverything` for the switch turned on and `feedConnectorEverythingOff` whenever it ends, beside the tick's own line when a tick ended it.
A project limit writes its line too, compared with what the program held (every ability and consent while Allow everything is on), so it names all that the limit takes away and never says the kept ticks count again, because it replaces them with read and answer.
The press card's two Allow buttons write theirs by their own host operation (`allowPress`, `allowEverything`), so do not pass through `Connector.tick`.
An edit of the file writes the same lines, from what the program held before and after it ("Writing a grant into the file").
The connect card's plain Allow, Pause, Remove and the press-card switch write no such line.
A change that changes nothing writes no line, and a refused one throws before it changes anything.

## Asking when a press is refused

When a connected program's press is refused for a missing consent, which `ConnectorTools.call` reads as a `ConnectorGrantRefused` (a `choose`, a chat's numbered button, a `window_run` of a card command, and `task_button` stop and drop included), `Connector.handle` raises one host card, `card-connector-press-<name>`, and keeps today's line in Settings.
The card names the program, the button, its card (a task's key for `task_button`) and each missing consent, with three buttons: Allow this kind (the default), Allow everything and Not now (which declines).
The program has one such card, which a later refusal revises in place, and its missing kinds are the latest refusal's, kept as `pressAsk` in the file.

- **Allow this kind** adds those consents to what the program holds (`ConnectorStore.addGrants`); **Allow everything** turns `everything` on.
  Either keeps its connection, chats and ticks, and each writes one Activity line.
- **Not now** changes nothing, and the same button on the same card never raises the card again (`pressAsk.declined`, the last 50).
  A different button asks again.
- The app never repeats the refused press: the refusal, and the `needs_grant` mark, say that pressing asks the captain and to press again once allowed.
  After Not now to that press the refusal says the captain answered Not now and where the consent can still be ticked, and it promises no card.
- Each button answers the ask it was drawn for: the buttons' ids carry an ask number that changes when a later refusal lacks other consents or is on another button, so a click on an older card, from a window or a phone, is refused as changed and grants nothing: the window shows the card again with its newer ask and the refusal (`docs/card-threads.md`, "A choice leaves at once").
  A refusal of the same press again keeps the number.
- A refusal on the program's own press or connect card raises and revises nothing.
- The card body names the button's card by its title; a task's button names the task's key.
- The card goes away when nothing it asks for is missing or can be given: the consents are ticked in Settings, given by an admin, the command or an edit of the file, or the program is limited to one project (`settlePress`).
- Each program has a switch, "Ask me on a card when this program presses a button it may not", in Settings, Integrations, on by default (`noAsk` in the file, the `{ asks }` tick, `contract-changes/connector-ask-on-refusal.md`).
  Off, a refused press raises no card and the refusal and `needs_grant` words are the earlier ones.
- No card for a button that needs the person at a computer (`window_only`), for a program limited to one project, nor for a refusal made inside the host's own stop and drop (`ConnectorGrantRefused.quiet`).
- A program presses this card only with the `connector` consent, like any connect card.
- Its buttons use `connector-allow` and `connector-decline` with an argument that names the kind: `press:<name>` for the card's Allow this kind and Not now, `everything:<name>` for Allow everything, and the bare name for the connect card's own, so a computer on an older build presses the new card too.
- A program named `press-<other>` shares the card id of `<other>`'s press card, so the two cards and their withdrawals cannot be told apart by id.

## Words through a connector

A message that arrives through a connector carries the mark `connector:<name>`.
When the captain cites it with `from` on `app_change`, it runs a `hands` or `yours` line (except `card-press`, below) only if that service holds every consent kind the act's own click needs: `app`, `danger` too for a destructive or permanent act, and the act's own kind where it has one, such as `integration`, `install`, `account` or `secrets` (`wordsConsentKinds`, `wordsPassOrigin` in `src/shared/wordsAuthority.ts`; `holds` in `connector.ts`).
It never runs the switch Your words act like your clicks, and never a `connector` consent, so a program's words never widen its own ticks.
Nor does it pause, retick, remove or end the answer page of any program (`WORDS_ABOUT_PROGRAMS`), its own included.

### Words that press

`card-press` (`app_change`, `src/core/connector/cardPress.ts`) presses a button on an open card on cited words, and is the one `yours` line that needs the `answer` ability and the button's own ticks rather than the app tick.
Its consents are the button's own, read by `consentKindsOf` (`consentsAsked` in `cardGate.ts`) and held against the service the cited message came through; a program's words never press a `connector` consent, and a press that opens a page refuses when no window takes it.
A program's words press a merge, discard, kept write, allow, validation approval, required action, integration approval or danger button only with that tick; a window-only button refuses for any origin.

## An admin program

A connected service holding `connector` is an admin: it lets other programs in and says what each may do, `connector` included, so an admin makes other admins.
The captain makes the first one, with the Allow or refuse other programs tick on its connect card or in Settings, Integrations, with the command, or by an edit of the file.

`programs` lists every service with its state, abilities and consents.
`allow_program(program, add, remove)` gives a service abilities and consents by name and takes others away in one write, through the same `inf:connector:allowed` request Settings ticks through, and answers with the service as it now stands.
A program that is not connected is connected by it with no connect card, before it ever calls; with no ability named it gets all seven, and it gets no consent that is not named.
What an admin gives holds on the other program's next call, and no card asks the captain.

`Connector.grant` is the one door for it, and checks who asks: a connected service without `connector` is refused there, whatever tool it came through.
Two answers of the captain's stay theirs: a service they answered Not now, and a client of one project, whose limit leaves it no consent.
An admin is refused both in words naming where the captain changes them; the captain's own command lets in a service answered Not now, and lifts no limit.

From the captain's own shell the command does the same with the window's authority (`docs/axi-commands.md`):

```sh
infinitary-axi program                                    # each program, its abilities and consents
infinitary-axi program allow scribe read answer merge     # let scribe in, or add to what it has
infinitary-axi program allow scribe connector             # make scribe an admin
infinitary-axi program clear scribe merge                 # take one away
```

A program Infinitary started, a crewmate's shell included, is refused the command as it is every other change.

A grant belongs to a name, and nothing proves who uses one: every program that connects with the same `--as <name>`, such as all the clients behind one MCP gateway, holds what that name holds.
Give each program a name of its own before giving one of them a consent the others should not have.

## Writing a grant into the file

The grants are in `connector/connector.json` in the data folder (`~/Library/Application Support/infinitary` on a Mac, `docs/axi-commands.md`, "Infinitary from your terminal"), and the captain or an agent of theirs may write one there, with the app open or closed.
Each service is one entry of `services`:

```json
{ "name": "scribe", "state": "connected", "abilities": ["read", "answer"], "grants": ["merge"] }
```

1. Read the file, and find the entry by `name`, the name after `--as`; add an entry like the one above for a program that has not connected.
2. Put the consent's name in `grants`, and an ability's name in `abilities`, from the two tables above (`everything` is `true` while Allow everything is on, and the file's lists then stay as the person ticked them); `"state": "connected"` lets in one that waits on its card or was answered Not now.
3. Write the whole file back, best to a file beside it renamed over it, so nothing reads half of it.

It holds on the program's next call, with no restart.
`ConnectorStore` compares the file with the version it last read or wrote before every read and every change, and takes in what an edit says (`takeEdits`), so the app's own writes never replace an edit it could read.
It takes a service's `state`, `abilities`, `grants` and a new `project`, and a service it did not hold; everything else stays as the app has it, so an edit made from an older copy loses no message.
A service the edit leaves out stays, since Settings' Remove or the command is how one goes, and a client of one project stays as the captain limited it.
A name it does not know is skipped, and a file that does not read whole, such as one that is not valid JSON, changes nothing until it does.
The app's next write replaces such a file, so the app first copies it to `connector.json.unreadable` beside it, where the edit can be mended and written again; the copy holds the last file the app could not read.
At start there is nothing to fall back on, so no program is connected until the file reads again.

An edit that changes what a connected program holds writes the Activity lines of "Allow everything" above, naming the program and each ability or consent.
A program let in by the edit is given everything it holds, and one the edit disconnects has it all taken, every ability and consent where Allow everything was on.
A kept tick dropped while Allow everything stays on takes nothing away, so it writes no line.
The app then writes the file at once, so one edit is told once.
An edit made while the app was closed is told at the next start, against `recorded`, what each connected program held at the app's last write, which the app keeps in the same file.
A file with no `recorded`, such as one an earlier build wrote last, gives nothing to compare: an edit made to it before this build's first write is told by no line.
Settings already open shows an edit once something reads the list, such as the program's next call.

The file is mode 0600, so any program of the captain's own account, a crewmate's shell included, can write it, and nothing records who did; the Activity lines say what changed, not who changed it, and an edit that also rewrites `recorded` to match gets no line after a restart; `program` above goes through the app instead, and refuses a name it does not know.

## A client of one project

A connected service the captain limits to one project, with the project row in Settings, Integrations (the `project` tick of `inf:connector:allowed`), is a client.
A client sees and presses every open card of that project's tasks, with no offer mark on each card, and a press acts at once, marked From the client's name like any service's.
The host enforces the limit, never the program's own care:

- `ConnectorStore.tick` keeps a client's abilities at `CLIENT_ABILITIES` (`read`, `answer`) and its grants empty, and refuses ticks of any other ability or consent; a file edited to say otherwise is read back the same way.
- `Connector` lists and `ConnectorTools.call` serves only `CLIENT_TOOLS`: `card`, `cards`, `card_media`, `choose` and `done`.
  Its `holds` answers false for every consent kind, so it is never given a grant.
- An open card is read through `ConnectorTools.cards(service)`, which keeps the open cards whose `taskId` is a task of the project on the board, and by its id also one a run card lists in its place; a past card is read through `pastOf`, which reads a past card's task from the key index by the card's own task key, at any age, and keeps the card only when that task's id is the card's and its project is the client's.
  `cards` with a task lists only a task of the project and, of its cards, only the open ones `cards(service)` keeps and the past ones `pastOf` keeps; another project's task is refused in the same words as a key no task has.
  `cards` with a filter searches the same two sets, and every row it answers is one `card` opens; `from` and `project` are refused in a client's filter, its rows leave out `from` and `task`, and another project's task is refused as a key no task has.
  Its rows carry `created`, `ended` and `updated`, and its `updated`, in a row as in a filter, is the newest of the card's raising, revisions, presses and end: it leaves out the lines of the thread, so a client never learns when someone wrote there.
  `card_media` reads a picture or demo only under the card in the project that lists it, named as `card`.
- `connectorCardGate` refuses a press on a card whose task is not in the project (`ConnectorOutOfScope`) before any other check; `choose` and `done` read the card through the same filtered list, so a card outside the project is never found to press.
- A client reads only a card's title, words, pictures, buttons and questions: its card reads leave out the task id, author and thread (`thread` is ignored), and a past card is built from an allow-list (title, words, buttons, files, how it ended and the answers), so the model, task title, thread and the crew's own steps never reach it.
  A client never hears the chat relay's replies and reports.
- A client is served no resources ("Resources"):
  each `resources/` method is refused with the reason,
  and `ResourceWatch` tells its sessions nothing,
  so a change to another project's card never reaches it.

Removing the project from the service lifts the limit but leaves its abilities as the client had them, so the captain ticks the rest again.

## A client's answer page

A client the captain limited to one project can answer from a private web page instead of through a program (`src/core/connector/answerServer.ts`, `answerPage.ts`, `homeAnswers.ts`).
In Settings, Integrations, a client's **Answer page** row makes a link (`inf:connector:answer-link`, with `make`, `copy` or `remove`), and **Make link** or **New link** puts the address on the clipboard at once, so the key is never drawn.
A client has one key at most: a new link ends the old one, and lifting the project, removing the client or End link ends it.
The key is 32 random bytes kept in `connector.json`, and a client's view says only whether it has one (`answerLink`).

The page is the client's own tools, drawn:

- The listener (`AnswerServer`) listens on loopback only, at port 47626 or a port the system picks, and only while some client holds a key.
  It answers `/a/<key>/` and the paths under it: `c/<card id>` for a card (GET draws it, POST presses a button) and `p/<card id>/<picture>` for a picture the card's body names.
- Every other request answers the same 404 whether the key was never made, replaced, ended or malformed, the client is paused or no longer limited, or the card or picture lies outside what the client reads.
  A key is matched by its digest in constant time against every kept key, and nothing logs a request.
- It holds no rule of its own about what a client reads or presses: it lists and finds cards through `ConnectorTools.answerCards`, which is the client's own filtered read, serves a picture through `card_media`, and presses through `choose`, so `connectorCardGate` and the version check apply as for a program.
  A press acts at once and is marked From the client's name like any service's.
- A card's body draws in a frame whose sandbox holds no script permission and whose own policy loads nothing but the page's pictures, as the client copy does (`docs/client-copy.md`).
  The body's fields and buttons are hidden in the frame; the page draws the card's typed questions and buttons (`askedOf` and the card's own buttons) beside it, and draws a button that needs the captain at a computer, or one whose effect asks for consent, disabled; a consent button the card alone does not show (an allows-marked yes, a validation request's or a step card's buttons) is drawn pressable and ends in the owner-only refusal.
  A card with no button draws no form.
  Enter in a field or on an option sends nothing: a browser answers it by pressing the form's first button, so the form opens with an invisible one that submits to a dialog the page does not have.
  Every question the card asks is drawn by its name, with its options, a Something else field where the card has one, and the card's own field as words; one the client leaves alone is sent as the window sends it untouched.
- A press answers its card's new page, `Sent: <button>`, or says why nothing was sent: the card changed since the client read it (409), the button needs the captain's own press (403), or anything else (422); no refusal's own words are shown.
  A form over 64 KiB, or of another kind than a urlencoded form, is refused (400).
- A card whose questions exist only in its script has no typed question to draw: the client sees its words and buttons and the page sends no answers, so a default button that waits on a required question is held, as the window holds it.

A client's address is the listener's own address on this computer unless the key was made with a public address, such as a TLS proxy's, which is kept with the key (`https`, or `http` on this computer's own address, with no credentials, query or fragment).
A public address names the listener's own port, so a key that keeps one gets a link only while the listener is on that port: when it is taken and the listener runs on another, there is no link, and Settings says so.
A new link with no address typed keeps the address already kept, a typed address the check rejects makes no link, and End link clears it.
A key also ends when its client is moved to another project.
Reaching the listener from outside is a step in front of it that this page does not take: a proxy on a server the captain runs, carried to this computer by their own relay, each hop keyed.

## Resources

`resources/list` names `infinitary://cards` and `infinitary://conversation`, and `resources/templates/list` names `infinitary://card/{id}` and `infinitary://task/{key}`.
Each reads as JSON text with what its tool answers: `cards`, `conversation`, `card` with `full` and `thread`, and `task`, so a past card reads as its past card.
Resources are in the read ability;
a service without it,
or a client of one project,
is refused,
and a URI the connector does not serve,
or a card or task that does not exist,
is refused with error -32002.

A service subscribes to a resource with `resources/subscribe` and stops with `resources/unsubscribe`, under its session, at most 32 resources a session.
`ResourceWatch` marks the subscribed resources each push of the core can change (`inf:cards`,
`inf:cards:thread`,
`inf:event`,
`inf:tasks`,
`inf:tasks:delta`),
reads them again a quarter of a second later and compares each with what it read last,
so a push that changed nothing a resource shows tells nobody.
Each of its reads, and a subscribe's first, is the core's own (`asTheCore`), even for a push during a service's press, so the buttons one service's grants hold back are no change.
A task's `time` reads the clock at each read,
its open spans ending then,
so the watch leaves it out when it compares a task's reads (`comparedOf` in `fork_resources.ts`);
where an open task's time went shows at its next change.
A changed resource waits for its session's next listen.
A service that does not hear,
such as one paused,
one whose read tick is cleared or a client,
is told nothing;
once it hears again,
each of its sessions hears every subscribed resource that changed meanwhile,
once.
A listen already waiting when the service is resumed in Settings, allowed again, has read ticked again or its project limit lifted answers then, not when its wait ends.
A round that fails before it tells every session tells none, and reads its changed resources again with no push, so each session hears the change once.
A read that fails is no change: its round fails too, and the retry reads that resource again; a refusal, such as a card that is gone, is what the resource reads.
That retry waits 2 seconds,
twice as long after each further failed round,
up to a minute (`RETRY_CEILING_MS`);
a push still reads them a quarter of a second later,
and a round that passes starts the wait at 2 seconds again.
From its client's first `resources/subscribe` the launcher keeps one listen open,
the hidden `mcp-listen <service> --session <id> [--since <run>]` as the `captain.connector-listen` operation,
which answers within 45 seconds:
the core's run on the first line,
then one `notifications/resources/updated` line per changed resource,
which the launcher prints to the client.
A client that never subscribes keeps no listen, since each listen is a command process of the app's.
On a computer whose window controls the first mate from elsewhere the window's own door refuses the listen,
since its relay carries none,
so a program there reads a resource again to see a change (`docs/connection.md`,
"The window's own door");
the crew's door refuses it with the line.
A listen that fails, with the app quit or the command off in Settings, waits 2 seconds before the next, twice as long after each further failure, up to a minute.
A listen that names an earlier run hears every resource the session subscribed to, since what changed while the app was away was never read.
When the client closes stdin, or the launcher is stopped, it sends `mcp-listen --end`, which answers the waiting listen and drops the session's subscriptions.
A launcher killed past its traps leaves its listen loop behind, which sends that `--end` itself once the launcher's process is gone.
A session not heard from for a day is dropped, and a service keeps its eight newest sessions.

## Whose change it is

`asTheConnector(service, holds, work)` (`askedFromTheCommand.ts`) runs a tool; `throughNow()` then marks what it records `connector:<service>` (`Through`, `src/shared/through.ts`), and the window draws From that name.
`askedFromTheCommand()` stays true under it, so every record path the command has serves a service too.

## Chat channels without threads

A channel is a name the service gives each place it relays to.
Every card, first mate reply and crewmate report that reaches a channel is one item with a tag: `C` a card, `F` a first mate reply, `T` a task's report.
Tags are numbered per channel and never reused; a card keeps its tag and the version last sent under it.

`chat_send(channel, words, reply_to)` routes by typed tokens only:

- a tag and a button number presses that button on the version sent; a card redrawn since is refused and sent again under the same tag;
- a tag, a question's name and an option number keeps that answer for the next press, and a press missing an answer is refused with the questions listed;
- a tag and other words write in the card's thread;
- words with no tag go to the first mate with the channel's recent tags beside them.

`chat_updates(channel, after)` answers the items after a cursor, in order, each once; naming a cursor says everything up to it was read.
Read items are trimmed to the last 200 and unread items are kept up to 1,000 per channel, and past that the oldest go and the reader's list opens with a line saying how many; all of it is kept across restarts.

## Reloading the tools

A developer's change to the tools loads into the running app with one command and no restart.
It is the fork's own, for developing the connector: a tool is changed in a checkout, tried from the program that calls it, and merged once it is right, without a build of the app in between.

```
node scripts/fork_tool-layer.ts            build the tools in this checkout and hand them to the running app
node scripts/fork_tool-layer.ts --off      back to the tools the app was built with
node scripts/fork_tool-layer.ts --status   what the app serves now, changing nothing
```

`--data-dir <folder>` names the app's data folder,
this computer's own Infinitary when absent;
`--root <checkout>` the checkout to build from;
`--wait <seconds>` how long to wait for the app's answer,
15 when absent.
The command prints one JSON object,
the app's own answer:
`state` (`loaded`,
`own` or `refused`),
`serving` (`own` or the loaded layer's SHA-256),
every tool name in `tools`,
the names the ask `added` and `removed`,
and `why` for a refusal.
For a build it adds `layer`: the files it built, the modules it `copied`, and under `not_loaded` the files of the change the app keeps its own copy of.
It exits 0 when the app did as asked, 1 when the app or the build refused, 2 on bad usage and 3 when no running app answered.

### What a layer is

The layer is `src/core/connector/fork_toolLayerEntry.ts` and every file it reaches under `src/core/connector/`: `connectorTools.ts` with `ConnectorTools` and `served`, and each tool's own file.
`scripts/fork_tool-layer-build.ts` builds them into one file and settles each import that leaves them one of three ways.
A module the running app shares (`TOOL_LAYER_SHARES` in `fork_toolLayerShares.ts`) is taken from the app,
never carried,
so the layer and the app hold the same one:
who is asking now (`askedFromTheCommand.ts`),
the consent gate (`grants.ts`,
`cardGate.ts`),
the classes the app tells a refusal, a pictured answer and a card's media by (`toolRefusals.ts`,
`fork_picturedAnswer.ts`,
`fork_toolContent.ts`),
the resources the connector lists (`fork_resources.ts`),
the connector's record (`store.ts`),
zod,
the language,
and every other module the tools import today.
A module under `src/shared/` the app does not share is carried as a copy and named in `copied`, since that folder holds shapes and plain functions.
Anything else, a package or a module of the core, is refused with the file that imports it: a second copy of it would not be the running app's.
`tests/fork_tool-layer-build.test.ts` holds the build's own tools to no copy and no refusal, so a tool that imports a new module adds it to `TOOL_LAYER_SHARES` in the same change.

### What a reload changes

`Connector.useToolLayer` makes the layer's `ConnectorTools` over the connector's own record and reach, and every call that starts after it runs on the new tools.
A call already running ends on the tools it started on, over the same record.
Nothing else of the app is touched:
`connector.json`,
each program's abilities and consents,
the first mate's and every crewmate's session stay as they are,
and a reload writes no Activity line,
sends no event and adds nothing to a conversation or a task.
A program's press still meets the gate the app was built with, under that program's name.
A newly listed tool appears once the program lists its tools again, as with a newly ticked ability ("What is kept").

A layer is tried before it serves (`toolLayerNow` in `fork_toolLayer.ts`): its tools are made, and each one's words and input are drawn as `tools/list` draws them.
The app refuses,
and goes on serving what it served,
a layer whose file is not the one the ask was made for,
that throws as it loads,
that asks for a module the app does not share or reads a name the app's module lacks,
that lists no tool,
lists a name twice or holds a tool that cannot be listed,
and an ask made for another run of the app.
An ask that is not an ask is answered as refused under its `id`, so the command is not left waiting.

### What needs a restart

A change outside the layer's files loads only with a build that carries it:
the `Connector` and its record,
what the tools reach of the core (`ConnectorHost`,
wired in `homeConnector.ts` and `services.ts`),
and every shared module,
whose edits the command lists under `not_loaded` when the checkout knows the commit the running build names.
A tool that imports a module of the core the app does not share is refused by the build, and loads after a restart into a build whose `TOOL_LAYER_SHARES` names it.

### The files

They are in `connector/tool-layer/` in the data folder, mode 0700, each file mode 0600 (`fork_toolLayerFiles.ts`).
`host.json` is what the app says of itself when it starts: this `run`'s name, its process, the build's commit when it is a packaged build, and each module it `shares`.
`layer-<sha256>.cjs` is a built layer, and `ask.json` the command's ask, naming the run, the layer's file and SHA-256 and each name it `takes` from a shared module, or `off`.
`status.json` is the app's answer to the newest ask and what it serves now.
The app looks for a changed `ask.json` once a second (`fork_toolLayerLoader.ts`,
started by `startHomeConnector`),
and each side writes its file beside the name and renames it over,
so neither reads half a file.

A layer is handed to one run of the app.
The next run starts on the build's own tools and removes the ask and the layers the last one was handed,
so an older layer never stands in front of a newer build's tools;
the command is run again after a restart.

The data folder is the door,
as it is for a grant written into the file ("Writing a grant into the file"):
any program of the captain's own account,
a crewmate's shell included,
can hand the app a layer,
and a layer is code the app runs as its own.
Nothing records who handed it; `status.json` and a warning in the app's log for a refusal say what was asked.

## What is kept

`connector/connector.json` in the data folder,
mode 0600:
each service's state,
abilities,
grants,
project,
what it asked for,
last use,
the presses its grants did not cover,
its channels and its sessions' subscriptions.
`ConnectorStore` is its one writer in the app, and reads back what the captain writes there ("Writing a grant into the file"), `everything` included.
`recorded`, what each connected program held at the app's last write, is how an edit made while the app was closed is told; an older build drops it (`docs/saved-data-compatibility.md`, "A connected program's recorded ticks").
`everything` and `pressAsk` are fields an older build drops when it writes the file (`docs/saved-data-compatibility.md`, "A connected program's press card").
A client's abilities are kept under `clientAbilities`, and its `abilities` and `grants` are written empty, so a build from before the limit, which drops `project`, serves it nothing (`docs/saved-data-compatibility.md`, "A connected program's one-project limit").
A refused press on one of the eight newer consents, `standing` and those after it in `CONSENT_KINDS`, is kept under `everyButtonPicks`, apart from the `picks` an earlier build words in its own Settings ("A connected program's newer consents" there).
Settings, Integrations lists each service with Pause and Remove through `inf:connector:pause` and `inf:connector:remove`; the same list is the integrations view's `connectors` field.
A connected service's abilities and consents are ticks there too, shown when the home lists the `connector-allowed` change: `inf:connector:allowed` applies one tick to the current lists and raises no new connect card, and it changes only a connected service.
Its fourth shape, `{ add, remove }`, is `Connector.grant`'s, which also lets a program in; the window never sends it.
A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again, such as when it restarts, because the one-line bridge cannot tell it the list changed.

## A new feature

A new tool goes in `connectorTools.ts` under one of the seven abilities, or under a consent when what it does is that consent's alone, and in the table above.
A module it imports from outside `src/core/connector/` goes in `TOOL_LAYER_SHARES` ("Reloading the tools").
A new resource goes in `CONNECTOR_RESOURCES` or `CONNECTOR_RESOURCE_TEMPLATES` with the tool that reads it (`resourceTool`,
all three in `fork_resources.ts`),
and in `ResourceWatch`'s pushes that can change it.
A new consent kind goes in `CONSENT_KINDS`, `consentKindsOf`, the catalog words in every language and this page, under a contract change of its own that keeps it from the homes and views that do not know it, as `connector-admin` does, with its refused presses kept outside `picks` (`NEWER_KINDS` in `store.ts`).
A new host operation that leaves its work to a page goes in `OPENS_PAGE` (`grants.ts`).
