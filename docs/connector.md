# The connector

Programs on the first mate's computer connect to Infinitary through `infinitary-axi mcp --as <name>`, an MCP server on stdio, after the captain allows them on a connect card.
Through 23 tools a service does what the captain does in the window: decides cards, talks to the first mate, steers the crew, runs tasks, relays chats that have no threads, and reads and moves the cards each screen shows (`docs/screens.md`).
Through four resources it reads the open cards, one card, the conversation and one task, and hears when one it subscribed to changes.
`src/core/connector/` owns it, `src/shared/connector.ts` holds its shapes, and `src/core/axi/captainCommands.ts` runs the three commands that reach it.

## How a line travels

The launcher (`resources/axi-bin/infinitary-axi`) reads one JSON-RPC line at a time from stdin and answers each in the background, so a long wait for the first mate never holds the calls behind it.
It writes the line to a file and runs itself as the hidden `mcp-call <service> --session <id> -` reading that file, with the `--abilities` and `--grants` it was given, then prints the one line it answers, one at a time under a lock.
The session is 32 hex digits the launcher makes from `/dev/urandom` when it starts: one run of the client, which its subscriptions belong to.
A line over 1 MiB is answered by the launcher itself with an error naming its id, because the door takes at most that.
`mcp-call` posts to the local door like every other verb of the command, as the `captain.connector` operation, and `CommandDoor` hands it to `Connector.handle`.
Nothing but the session's subscriptions is held between lines, so a service may start and stop at will; what lasts is in `connector.json`.
The door's checks stand: a program Infinitary started is refused, and the inbox switch in Settings, Integrations, turns the connector off with the rest of the command.

## Connecting

A service's first call that needs its tools or resources (`tools/list`, `tools/call` or a `resources/` method) records it as pending and puts up the card `card-connector-<name>`.
It lists the six abilities and the nine consents, each ticked as the service asked and ticked or cleared by the captain.
The service asks with the launcher's `--abilities` and `--grants`, comma lists of the words below, such as `infinitary-axi mcp --as deploy-bot --abilities read,answer --grants merge`; with neither, every ability is ticked and no consent.
A word the connector does not know is refused on every call, naming the words it takes, and puts up no card; the launcher itself refuses anything but lowercase letters, commas, dashes and underscores, or more than 200 of them.
A service still waiting that asks again for other rows has its card redrawn with them; once it is connected, what the captain allowed stands until it is removed.
Allow connects it with what stayed ticked (the host ops `connector-allow` and `connector-decline`); Not now leaves it refused until it is removed in Settings.
Until the captain answers, every call is refused naming the card.

## The 23 tools

| Ability | Tools |
| --- | --- |
| read | `home`, `cards`, `card`, `card_media`, `conversation`, `tasks`, `task`, `activity`, `knowledge` |
| answer | `choose`, `done`, `close_card` |
| talk | `talk_to_first_mate`, `reply`, `take_back`, `steer_task`, `interrupt_task`, `chat_send`, `chat_updates` |
| run | `task_button` |
| notes | `note` |
| screens | `screens`, `show_card` |

A tool is served only when its ability is ticked.
A grant binds only a program that goes through `mcp`: a program that runs `infinitary-axi` directly still has the window's authority, including over a connect card's Allow.
Every tool calls the published contract's own requests as the captain's command does (`inf:cards:act`, `inf:converse`, `inf:task:steer`, and so on), so a window's rules apply unchanged.
`choose` names the card version the service read and is refused when the card was redrawn or closed since; the refusal is a version conflict carrying the card as it is now (`ToolConflict`).
It carries every answer, the card's field as words, files and pictures, and answers with the card as it stands after the press: still open at its new version, or closed with how it ended.
Every screen that shows the card draws a `choose` press before it is sent, whatever the service's abilities (`docs/screens.md`, "A program's press").
It sends what the window's footer click sends (`windowAnswers.ts`): every question the card asks, a question it leaves out as the window sends it untouched (a skippable one as its Default, marked skipped), and each option's label.
It refuses an option the question does not offer, words on a question with no Something else row or past the 500 characters that row holds, and more than one value on a question that takes one; blank words are no answer, and it holds the default button until every required question has an answer, as the window does.
A Not until is a button of the card like any other; its answer says when the card comes back.
`card` names each question's options, recommended and prefilled answers and whether it takes several values (`questionReadings` in `src/shared/cardQuestions.ts`), and marks `window_only` a button only the captain's window presses.
A chat numbers the same options, so every number it offers is one a press accepts.
The tool descriptions follow the program's own abilities and grants: a program without answer reads that it may not press a card's buttons and why, and `choose` names the consents it holds and lacks.
`talk_to_first_mate` with a card presses nothing there: the first mate reads the words beside the card.
`reply` writes in a card's thread and presses nothing; its answers are what the window's reply sends with the captain's words, the same as a press's but without the card's field, since the reply's words are what that field holds.
Answers on a reply need the answer ability, because giving a card's questions answers is answering cards: a program without it is not offered them in `reply`'s input, reads why in its description, and is refused with that reason if it sends them anyway, while its words alone still reach the thread.
`talk_to_first_mate` waits up to 50 seconds for the reply line and any new card, and answers with the message's id (the newest round's `askId` once the round with its words appears), which `take_back` names.
`cards` with `past` lists the cards closed most recently, newest first, each with how it ended, the button chosen and when, up to `limit` (40 unless named, at most 80); `card` reads any of them by its id.
`card` lists the pictures, demos and files a card carries by the names `card_media` reads, for a live card and for a past one; the pictures a window attaches to a choice are not served there.
`tasks` lists the board, live work and work closed this week; with `search` the task with exactly that key always comes first, open, closed at any age or dropped, from the key index (`inf:tasks:keys`), so newer tasks naming a key in their goals never push that key's own task out.
After it come the newest tasks whose key, title or goal holds the words: the board's matches, then the closed work the board leaves out (`inf:tasks:search`, its newest 50), up to 80 rows; older matches drop out, and narrower words reach them.
Every tool that names a task by key (`task`, `activity`, `steer_task`, `interrupt_task`, `task_button` and the task a message is about) finds it through the key index at any age, and an unknown key is refused in words naming `tasks`.
`cards` with a task's key, with or without `past`, lists every card that task showed, open and past, newest first, with how each past one ended (`inf:tasks:detail`); `card` reads a past one by its id.
`card_media` answers as MCP content the client can show: a picture or a whole GIF as an image, a whole sound clip as audio, and anything else, such as a recording, a part of one or a file, as an embedded resource with a text item giving its size, and the next offset when the part does not reach the end.
A service keeps 32 chat channels; opening one more drops the one read least recently and says so in the new channel's first item.

## Consents

`consentKindsOf` (`grants.ts`) reads a button's typed effect and flags, never its words, and names every one of nine kinds that applies, all of which a service must hold: `merge`, `discard`, `request_write`, `allows`, `validation`, `required_action`, `browser`, `integration`, `danger`.
`CardActions.act` refuses a press of a kind the asking service holds no grant for, before anything is recorded, and the refusal keeps the pick for the captain's own click.
A connected service's pick shows on its card in the window, never pressed: the footer names the service and the button, and that button's rest label and accessible description say the same (`connectorPicks.ts` reads the integrations view's `connectors`); Settings lists it too.
A kind is pressed only on its own grant; one grant never opens another.
The connect card is desktop only: a service is allowed, paused, removed and has its abilities and consents ticked in the desktop window, and the iPhone and iPad app does not list `connector-services`, so it neither shows the connect card's Allow and Not now nor the connected services.
The connect card's own buttons (`connector-allow`, `connector-decline`) set the grants, so no grant covers them: `CardActions.act` refuses them to every service (`ConnectorWindowOnly`) and only the captain's desktop window presses them.
The connector never presses a Secrets approval, and no grant opens it: a secret is only ever allowed by the captain's own click in the window.
`secrets-decision`, `secrets-keep` and `secrets-bring` are window-only, like the other host operations that spend, install or reach (`HOST_OP_PLACE` in `grants.ts` sorts every host operation, so a new one cannot ship unplaced).
Also window-only: `stop-task` and `spent-start-answer`, a standing write (Yes, and make it standing) and every button that opens a window screen except the browser's.
The refusal tells the program the reason for that kind of button (`windowOnlyReason` in `grants.ts`): the connect card's buttons and the window-only host operations set what a service may do, spend or keep secret; a standing write makes the captain's yes standing for later writes; and an open button opens a window screen only the captain opens, so a program's press would close the card with nothing opened.
A validation approval is the button of a task's requested validation permission, read from the task's record, never from a field on the card.
`task_button` stop and drop need the `danger` grant, and the host refuses them to a service without it.
`close_card` closes only a card its author ended, never a live one, which the window's minus would put aside without telling its author.

## A client of one project

A connected service the captain limits to one project, with the project row in Settings, Integrations (the `project` tick of `inf:connector:allowed`), is a client.
A client sees and presses every open card of that project's tasks, with no offer mark on each card, and a press acts at once, marked From the client's name like any service's.
The host enforces the limit, never the program's own care:

- `ConnectorStore.tick` keeps a client's abilities at `CLIENT_ABILITIES` (`read`, `answer`) and its grants empty, and refuses ticks of any other ability or consent; a file edited to say otherwise is read back the same way.
- `Connector` lists and `ConnectorTools.call` serves only `CLIENT_TOOLS`: `card`, `cards`, `card_media`, `choose` and `done`.
  Its `holds` answers false for every consent kind, so it is never given a grant.
- An open card is read through `ConnectorTools.cards(service)`, which keeps the open cards whose `taskId` is a task of the project on the board; a past card is read through `pastOf`, which reads a past card's task from the key index by the card's own task key, at any age, and keeps the card only when that task's id is the card's and its project is the client's.
  `cards` with `past` lists, through `closedOf`, only the cards `pastOf` would keep, reading their tasks from the key index in one read.
  `cards` with a task lists only a task of the project and, of its cards, only the open ones `cards(service)` keeps and the past ones `pastOf` keeps; another project's task is refused in the same words as a key no task has.
  `card_media` reads a picture or demo only under the card in the project that lists it, named as `card`.
- `connectorCardGate` refuses a press on a card whose task is not in the project (`ConnectorOutOfScope`) before any other check; `choose` and `done` read the card through the same filtered list, so a card outside the project is never found to press.
- A client reads only a card's title, words, pictures, buttons and questions: its card reads leave out the task id, author and thread (`thread` is ignored), and a past card is built from an allow-list (title, words, buttons, files, how it ended and the answers), so the model, task title, thread and the crew's own steps never reach it.
  A client never hears the chat relay's replies and reports.
- A client is served no resources ("Resources"): each `resources/` method is refused with the reason, and `ResourceWatch` tells its sessions nothing, so a change to another project's card never reaches it.

Removing the project from the service lifts the limit but leaves its abilities as the client had them, so the captain ticks the rest again.

## Resources

`resources/list` names `infinitary://cards` and `infinitary://conversation`, and `resources/templates/list` names `infinitary://card/{id}` and `infinitary://task/{key}`.
Each reads as JSON text with what its tool answers: `cards`, `conversation`, `card` with `full` and `thread`, and `task`, so a past card reads as its past card.
Resources are in the read ability; a service without it, or a client of one project, is refused, and a URI the connector does not serve, or a card or task that does not exist, is refused with error -32002.

A service subscribes to a resource with `resources/subscribe` and stops with `resources/unsubscribe`, under its session, at most 32 resources a session.
`ResourceWatch` marks the subscribed resources each push of the core can change (`inf:cards`, `inf:cards:thread`, `inf:event`, `inf:tasks`, `inf:tasks:delta`), reads them again a quarter of a second later and compares each with what it read last, so a push that changed nothing a resource shows tells nobody.
A changed resource waits for its session's next listen.
A service that does not hear, such as one paused, one whose read tick is cleared or a client, is told nothing; once it hears again, each of its sessions hears every subscribed resource that changed meanwhile, once.
A listen already waiting when the service is resumed in Settings, allowed again, has read ticked again or its project limit lifted answers then, not when its wait ends.
A round that fails before it tells every session tells none, and reads its changed resources again with no push, so each session hears the change once.
A read that fails is no change: its round fails too, and the retry reads that resource again; a refusal, such as a card that is gone, is what the resource reads.
That retry waits 2 seconds, twice as long after each further failed round, up to a minute (`RETRY_CEILING_MS`); a push still reads them a quarter of a second later, and a round that passes starts the wait at 2 seconds again.
From its client's first `resources/subscribe` the launcher keeps one listen open, the hidden `mcp-listen <service> --session <id> [--since <run>]` as the `captain.connector-listen` operation, which answers within 45 seconds: the core's run on the first line, then one `notifications/resources/updated` line per changed resource, which the launcher prints to the client.
A client that never subscribes keeps no listen, since each listen is a command process of the app's.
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

## What is kept

`connector/connector.json` in the data folder, mode 0600, written only by `ConnectorStore`: each service's state, abilities, grants, project, what it asked for, last use, the presses its grants did not cover, its channels and its sessions' subscriptions.
A client's abilities are kept under `clientAbilities`, and its `abilities` and `grants` are written empty, so a build from before the limit, which drops `project`, serves it nothing (`docs/saved-data-compatibility.md`, "A connected program's one-project limit").
Settings, Integrations lists each service with Pause and Remove through `inf:connector:pause` and `inf:connector:remove`; the same list is the integrations view's `connectors` field.
A connected service's abilities and consents are ticks there too, shown when the home lists the `connector-allowed` change: `inf:connector:allowed` applies one tick to the current lists and raises no new connect card, and it changes only a connected service.
A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again, such as when it restarts, because the one-line bridge cannot tell it the list changed.

## A new feature

A new tool goes in `connectorTools.ts` under one of the six abilities and in the table above.
A new resource goes in `CONNECTOR_RESOURCES` or `CONNECTOR_RESOURCE_TEMPLATES` with the tool that reads it (`resourceTool`), and in `ResourceWatch`'s pushes that can change it.
A new consent kind goes in `CONSENT_KINDS`, `consentKindsOf`, the catalog words in every language and this page.
