# The connector

Programs on the first mate's computer connect to Infinitary through `infinitary-axi mcp --as <name>`, an MCP server on stdio, after the captain allows them on a connect card.
Through 23 tools a service does what the captain does in the window: decides cards, talks to the first mate, steers the crew, runs tasks, relays chats that have no threads, and reads and moves the cards each screen shows (`docs/screens.md`).

Services on the captain's private network reach the same server over HTTP ("The private network").
`src/core/connector/` owns it, `src/shared/connector.ts` holds its shapes, and `src/core/axi/captainCommands.ts` runs the two commands that reach it.

## How a line travels

The launcher (`resources/axi-bin/infinitary-axi`) reads one JSON-RPC line at a time from stdin and answers each in the background, so a long wait for the first mate never holds the calls behind it.
It writes the line to a file and runs itself as the hidden `mcp-call <service> -` reading that file, then prints the one line it answers, one at a time under a lock.
A line over 1 MiB is answered by the launcher itself with an error naming its id, because the door takes at most that.
`mcp-call` posts to the local door like every other verb of the command, as the `captain.connector` operation, and `CommandDoor` hands it to `Connector.handle`.
Nothing is held between lines, so a service may start and stop at will; what lasts is in `connector.json`.
The door's checks stand: a program Infinitary started is refused, and the inbox switch in Settings, Integrations, turns the connector off with the rest of the command.

## Connecting

A service's first call that needs its tools (`tools/list` or `tools/call`) records it as pending and puts up the card `card-connector-<name>`.
It lists the six abilities and the nine consents, each ticked as the service asked and ticked or cleared by the captain.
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
`card` lists the pictures, demos and files a card carries by the names `card_media` reads, for a live card and for a past one; the pictures a window attaches to a choice are not served there.
A service keeps 32 chat channels; opening one more drops the one read least recently and says so in the new channel's first item.

## Consents

`consentKindsOf` (`grants.ts`) reads a button's typed effect and flags, never its words, and names every one of nine kinds that applies, all of which a service must hold: `merge`, `discard`, `request_write`, `allows`, `validation`, `required_action`, `browser`, `integration`, `danger`.
`CardActions.act` refuses a press of a kind the asking service holds no grant for, before anything is recorded, and the refusal keeps the pick in Settings for the captain's own click.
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
- Every read goes through `ConnectorTools.cards(service)`, which keeps the cards whose `taskId` is a task of the project on the board, and `pastOf` does the same for a past card; a task the board does not list leaves its cards out.
  `card_media` reads a picture or demo only under the card in the project that lists it, named as `card`.
- `connectorCardGate` refuses a press on a card whose task is not in the project (`ConnectorOutOfScope`) before any other check; `choose` and `done` read the card through the same filtered list, so a card outside the project is never found to press.
- A client reads only a card's title, words, pictures, buttons and questions: its card reads leave out the task id, author and thread (`thread` is ignored), and a past card is built from an allow-list (title, words, buttons, files, how it ended and the answers), so the model, task title, thread and the crew's own steps never reach it.
  A client never hears the chat relay's replies and reports.

Removing the project from the service lifts the limit but leaves its abilities as the client had them, so the captain ticks the rest again.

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

## The private network

A switch in Settings, Integrations, under Connected services, makes `ConnectorNetwork` (`network.ts`) listen on `127.0.0.1` at the fixed port `CONNECTOR_PORT` (47680), and the switch is kept in `connector.json`.
The door speaks TLS 1.3 with a key made new each run and kept nowhere, as the local door does, so there is no plain listener even on loopback.
Infinitary opens nothing to the network itself: the person points their own Tailscale Serve at the port, such as `tailscale serve --bg --https=443 https+insecure://127.0.0.1:47680` (`https+insecure` because Serve does not check the certificate), and Settings shows that line and whether the port is bound or why not.
Every request goes through the same `Connector.handle` as a line from the launcher, as the service its credential names, so abilities, grants, Pause and the consent rules apply unchanged.

- `POST /mcp` takes one JSON-RPC message in the body (MCP's Streamable HTTP, answering JSON, no event stream and no session); a notification answers 202 and `GET` answers 405.
- A call with no good credential answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`, which is how an MCP client finds the sign-in.
- The door's checks stand here too (`ConnectorNetwork.crewCalled`): a program Infinitary started, or one left running in a crewmate's shell group, is refused as `CommandDoor` refuses it, and a caller the system will not list passes, as Tailscale's proxy, which runs as root, is one.
  A crew program that goes out through the person's own Serve address arrives as that proxy and is guarded only by the connect card.
- While the inbox switch in Settings, Integrations, is off, every request answers 503, as the command does.
- Only a host name the person's own tailnet uses is served (loopback, `*.ts.net`, a Tailscale address or a name with no dot), and a request whose `Origin` is any other site is refused, so a web page cannot reach it by rebinding a name.

A service signs in by one of two ways:

- **OAuth**, by MCP's rules: `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` describe it, `/register` registers a public client, `/authorize` and `/token` run the authorization code with PKCE (`S256` only), and a refresh token renews it once.
  A client's id is its name and redirect addresses signed with a secret kept in `connector.json`, so nothing is stored for registrations; a redirect must be `https` or a loopback `http` address and an unregistered one is never redirected to.
  The service's name is its client's own, made into a service name, and the connect card is the approval: `/authorize` puts the card up and shows a page that waits, and the captain's Allow ends the wait with a code.
  The client whose `/authorize` raised a card is recorded on that service, and the Allow on that card is what approves it: a key made for the same name leaves the waiting client waiting, and the Allow still approves the client when its sign-in ended first, so its retry gets a code at once.
  At most ten services raised by the network wait on a card at once; past that `/authorize` answers `temporarily_unavailable`.
  A client that only claims the name of a service already connected is a different client, so it signs in as `<name>-2` on a card of its own, and the captain's Allow for a name is never reused by another client.
- **A key**, made by Make a key in Settings (`inf:connector:key`), is shown once.
  A new name puts up its connect card first, as any service does, and Settings makes the key when the captain's Allow connects it; a refused name gets none.
  A key for a service already connected carries that service's own abilities and grants, so a key for a service granted merges can merge, and a leaked one can until Pause or Remove.

Only the SHA-256 of a key, access token or refresh token is kept, with the service it belongs to.
Remove deletes the service and so every one of them; Pause refuses the calls and keeps them.
An access token lasts an hour and a refresh token thirty days; a key does not expire.
A service keeps 20 tokens, the oldest going first.

## What is kept

`connector/connector.json` in the data folder, mode 0600, written only by `ConnectorStore`: each service's state, abilities, grants, project, last use, the presses its grants did not cover, its channels and the digests of its keys and tokens, with the private network switch and the secret that signs client ids.

Settings, Integrations lists each service with Pause and Remove through `inf:connector:pause` and `inf:connector:remove`; the same list is the integrations view's `connectors` field.
A connected service's abilities and consents are ticks there too, shown when the home lists the `connector-allowed` change: `inf:connector:allowed` applies one tick to the current lists and raises no new connect card, and it changes only a connected service.
A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again, such as when it restarts, because the one-line bridge cannot tell it the list changed.

## A new feature

A new tool goes in `connectorTools.ts` under one of the six abilities and in the table above.
A new consent kind goes in `CONSENT_KINDS`, `consentKindsOf`, the catalog words in every language and this page.
