# The connector

Programs on the first mate's computer connect to Infinitary through `infinitary-axi mcp --as <name>`, an MCP server on stdio, after the captain allows them on a connect card.
Through 21 tools a service does what the captain does in the window: decides cards, talks to the first mate, steers the crew, runs tasks and relays chats that have no threads.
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
It lists the five abilities and the nine consents, each ticked as the service asked and ticked or cleared by the captain.
The service asks with the launcher's `--abilities` and `--grants`, comma lists of the words below, such as `infinitary-axi mcp --as deploy-bot --abilities read,answer --grants merge`; with neither, every ability is ticked and no consent.
A word the connector does not know is refused on every call, naming the words it takes, and puts up no card; the launcher itself refuses anything but lowercase letters, commas, dashes and underscores, or more than 200 of them.
A service still waiting that asks again for other rows has its card redrawn with them; once it is connected, what the captain allowed stands until it is removed.
Allow connects it with what stayed ticked (the host ops `connector-allow` and `connector-decline`); Not now leaves it refused until it is removed in Settings.
Until the captain answers, every call is refused naming the card.

## The 21 tools

| Ability | Tools |
| --- | --- |
| read | `home`, `cards`, `card`, `card_media`, `conversation`, `tasks`, `task`, `activity`, `knowledge` |
| answer | `choose`, `done`, `close_card` |
| talk | `talk_to_first_mate`, `reply`, `take_back`, `steer_task`, `interrupt_task`, `chat_send`, `chat_updates` |
| run | `task_button` |
| notes | `note` |

A tool is served only when its ability is ticked.
A grant binds only a program that goes through `mcp`: a program that runs `infinitary-axi` directly still has the window's authority, including over a connect card's Allow.
Every tool calls the published contract's own requests as the captain's command does (`inf:cards:act`, `inf:converse`, `inf:task:steer`, and so on), so a window's rules apply unchanged.
`choose` names the card version the service read and is refused when the card was redrawn since; it carries every answer, the card's field as words, files and pictures.
A Not until is a button of the card like any other.
`talk_to_first_mate` waits up to 50 seconds for the reply line and any new card, and answers with the message's id (the newest round's `askId` once the round with its words appears), which `take_back` names.
`cards` with `past` lists the cards closed most recently, newest first, each with how it ended, the button chosen and when, up to `limit` (40 unless named, at most 80); `card` reads any of them by its id.
`card` lists the pictures, demos and files a card carries by the names `card_media` reads, for a live card and for a past one; the pictures a window attaches to a choice are not served there.
`card_media` answers as MCP content the client can show: a picture or a whole GIF as an image, a whole sound clip as audio, and anything else, such as a recording, a part of one or a file, as an embedded resource with a text item giving its size, and the next offset when the part does not reach the end.
A service keeps 32 chat channels; opening one more drops the one read least recently and says so in the new channel's first item.

## Consents

`consentKindsOf` (`grants.ts`) reads a button's typed effect and flags, never its words, and names every one of nine kinds that applies, all of which a service must hold: `merge`, `discard`, `request_write`, `allows`, `validation`, `required_action`, `browser`, `integration`, `danger`.
`CardActions.act` refuses a press of a kind the asking service holds no grant for, before anything is recorded, and the refusal keeps the pick for the captain's own click.
A connected service's pick shows on its card in the window, never pressed: the footer names the service and the button, and that button's rest label and accessible description say the same (`connectorPicks.ts` reads the integrations view's `connectors`); Settings lists it too.
A kind is pressed only on its own grant; one grant never opens another.
The connect card is desktop only: a service is allowed, paused and removed in the desktop window, and the iPhone and iPad app does not list `connector-services`, so it neither shows the connect card's Allow and Not now nor the connected services.
The connect card's own buttons (`connector-allow`, `connector-decline`) set the grants, so no grant covers them: `CardActions.act` refuses them to every service (`ConnectorWindowOnly`) and only the captain's desktop window presses them.
The connector never presses a Secrets approval, and no grant opens it: a secret is only ever allowed by the captain's own click in the window.
`secrets-decision`, `secrets-keep` and `secrets-bring` are window-only, like the other host operations that spend, install or reach (`HOST_OP_PLACE` in `grants.ts` sorts every host operation, so a new one cannot ship unplaced).
Also window-only: `stop-task` and `spent-start-answer`, a standing write (Yes, and make it standing) and every button that opens a window screen except the browser's.
A validation approval is the button of a task's requested validation permission, read from the task's record, never from a field on the card.
`task_button` stop and drop need the `danger` grant, and the host refuses them to a service without it.
`close_card` closes only a card its author ended, never a live one, which the window's minus would put aside without telling its author.

## Resources

`resources/list` names `infinitary://cards` and `infinitary://conversation`, and `resources/templates/list` names `infinitary://card/{id}` and `infinitary://task/{key}`.
Each reads as JSON text with what its tool answers: `cards`, `conversation`, `card` with `full` and `thread`, and `task`, so a past card reads as its past card.
Resources are in the read ability; a service without it is refused, and a URI the connector does not serve, or a card or task that does not exist, is refused with error -32002.

A service subscribes to a resource with `resources/subscribe` and stops with `resources/unsubscribe`, under its session, at most 32 resources a session.
`ResourceWatch` marks the subscribed resources each push of the core can change (`inf:cards`, `inf:cards:thread`, `inf:event`, `inf:tasks`, `inf:tasks:delta`), reads them again a quarter of a second later and compares each with what it read last, so a push that changed nothing a resource shows tells nobody.
A changed resource waits for its session's next listen.
A service that does not hear, such as one paused, is told nothing; once it hears again, each of its sessions hears every subscribed resource that changed meanwhile, once.
A listen already waiting when the service is resumed in Settings or allowed again answers then, not when its wait ends.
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

`connector/connector.json` in the data folder, mode 0600, written only by `ConnectorStore`: each service's state, abilities, grants, what it asked for, last use, the presses its grants did not cover, its channels and its sessions' subscriptions.
Settings, Integrations lists each service with Pause and Remove through `inf:connector:pause` and `inf:connector:remove`; the same list is the integrations view's `connectors` field.

## A new feature

A new tool goes in `connectorTools.ts` under one of the five abilities and in the table above.
A new resource goes in `CONNECTOR_RESOURCES` or `CONNECTOR_RESOURCE_TEMPLATES` with the tool that reads it (`resourceTool`), and in `ResourceWatch`'s pushes that can change it.
A new consent kind goes in `CONSENT_KINDS`, `consentKindsOf`, the catalog words in every language and this page.
