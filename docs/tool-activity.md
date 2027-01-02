# Tool calls on a display

The first mate's computer serves a live page of every tool call and Infinitary command it runs, with what ran and what came back, for a display beside the person's screen, such as a Sidecar panel.
It is a fork feature (`.capabilities/tool-activity.md`), on by default, with one switch in Settings → Integrations, Tool calls on a display.

## What is recorded

`src/core/toolActivity/toolActivity.ts` keeps the feed: the newest 200 calls in memory, never on disk, each with its kind, its tool or program, the line that ran, who called it, ok or error, how long it took, its arguments and what came back.
Each call is recorded once, when it ends, by the one seam it passes through:

- The first mate's tools, wrapped where its seat builds them (`firstmateAgent.ts`); the caller is the id `firstmate`.
- A crewmate's tools on this computer, wrapped in `servedCrewmateSpec` (`crewSession.ts`) after the app tools a command answers are split away, so a bridged tool shows once, as its command; the caller is the task's key.
- A connected program's tool call through `infinitary-axi mcp` (`connector.ts`); the caller is the program's name.
- An `infinitary-axi` command, the crew's in `AxiChannel.handle` and the person's own at the command door in `AxiChannel.person` (`channel.ts`), and a `POST /command` request (`httpCommands.ts`); the caller is the task's key, or the id `crew` for the crew's programs at the door or `you` for the person.
  The page words each caller id from the catalog and shows a key or a program's name as it is.

A person's `mcp-call` is quiet at the door, since the connector records the tool call it relays.
The load wrapper's own requests (`claim`, `receipt`, `peak`, `own`) are quiet too: `infinitary-load-axi run -- <program>` runs its program in the shell, never through the channel (`resources/axi-bin/infinitary-load-run`), so a load run does not show at all.
A model program's own tools, such as a crewmate's shell, file and search tools, are not Infinitary's and are not recorded; an Infinitary command run in that shell is.
Calls that run on another computer reach this feed from there ("Calls on other computers").

## What a call keeps

Arguments are redacted with `redactDeep` and what came back and the line that ran with `redactObserveText` (`src/core/observe/redact.ts`), so a key, token or password in them shows as a mark where its field's name or its issuer's format tells it.
A key can also come as a field named only `key`, a header's `value` or a bare argument, in no known format, which no such rule can tell from other words.
So a request of `infinitary-axi` or `POST /command` that can carry one shows by its name alone, with who called it, ok or error and how long it took, its arguments as `[arguments hidden]` and its answer as `[answer hidden]`, since a refusal quotes the value it refuses (`src/core/toolActivity/credentialRequests.ts`):

- The requests that file lists: a custom connection's, a code host's, a sign-in's, a search service's or an integration's key, a computer's password, what a person types into a task's browser, and `inf:command:op`, which carries any other request inside its arguments.
  Three more hide their answer, a link that lets its holder in.
- Every Secrets request and every request only a computer that runs work asks, which the command refuses after the arguments came.
- A request whose name the contract does not know, once it was sent anything, since a key's request may be mistyped.

The rule holds under any verb of a command line and with flags before it, since the command refuses such a line but the page still records it.

`credentialRequests.test.ts` reads every core request's contract and fails for one whose name or fields say it takes a key until it is on that list or named there as carrying none.
A key that is a bare argument under a name that says nothing of it passes that test, so whoever adds such a request adds it to the list.
Arguments keep at most 2,000 characters, and so does the line that ran, which for a command typed in a shell is where its arguments are, inline JSON included; what came back keeps at most 4,000, and the event says how many more there were.
A tool's pictures are counted, never kept.
Recording never throws: a fault in the feed leaves the call's answer as it was.

## The setting

`SettingsStore` keeps `tool-activity`, read as on unless it is `false`.
The core reads it at start (`startToolActivity`, `src/core/index.ts`), and `inf:settings:tool-activity:set` turns it at once.
Off forgets every kept call, starts the count again from 1, and closes the page's listener; on opens it again at the same port.
The first mate turns it on the captain's ask with the `tool-activity` catalog line (`src/shared/toolActivityActions.ts`); a panel never does.
A window-only computer never starts the core, so it keeps nothing and listens nowhere; it sends its door's commands to the first mate its window shows.

## Calls on other computers

A crewmate placed on another computer runs its tools and commands there, and a computer whose window controls this first mate runs the person's commands at its own door (`windowDoor.ts`); each sends what it ran to this first mate's feed.
A computer whose app keeps no feed hands each call, redacted and cut there as here, to a sender (`sendToolActivity`) that `src/core/toolActivity/sendHome.ts` installs:

- A computer that runs work wraps a placed crewmate's tools where its `SessionHost` builds them, the command tool it holds with no task channel among them, and its task channel's `AxiChannel.handle` records the crewmate's commands, all under the task; `startConversations` sends them with the work request `inf:work:tool-activity`.
- A window that controls this first mate sends what its door ran for the person, with `inf:tool-activity:ran` over the view's link (`ViewBackend.sendToolActivity`), from the door `Shell.syncDoor` opens until it closes, which is before every switch away from that view; the door refuses the crew's programs before they run, so it sends none of theirs.
  Only that window's own program asks `inf:tool-activity:ran`: neither door's command nor a page reaches it (`PROGRAM_ONLY_CHANNELS`, `src/shared/ipc.ts`).

Each call goes in a request of its own, one at a time for each task or for the door, in the order the calls ended (`KeyedTurns`).
A request is said once, while this computer is in reach: one that fails is dropped with its call, which never shows.
Both senders wait for this computer to list `tool-activity-elsewhere` and send nothing to an older one.
The other computers have no switch of their own: this computer keeps a sent call only while its switch is on, and drops it otherwise (`keepSentToolActivity`).
It keeps a placed task's call under the task's key and the door's under `you`, each with the sending computer's name, and redacts the words again, so a sender's older patterns never decide alone what the page shows.
A request that can carry a key is hidden on the sending computer, by its own list ("What a call keeps"); a request newer than that computer's build is one its contract does not know, whose arguments it hides too.
A placed task's call is kept before the task's closed check, so a call that ended as the task closed still shows.
The page shows the computer's name beside the caller, in the large view and in the call's row; its time is that computer's clock, and the list is in the order calls arrived.
A computer whose own first mate runs keeps its own feed and sends nothing.

## The page

`src/main/toolActivity/feedServer.ts` listens in the app's main process on port 47625 (`TOOL_ACTIVITY_PORT`, `src/shared/toolActivity.ts`), on loopback and on each Tailscale address of this computer, looking again every minute for one that came up later.
Where the organization's managed policy allows no network kind, it listens on loopback alone, as the rest of the home does (`docs/managed-policy.md`, `networkOpen` in `src/main/app.ts`).
It answers GET and HEAD only:

- `/live`: the page (`livePage.ts`), self-contained in the app's look, with its words from the catalog; the newest call large, and the 40 most recent as a list where a press shows that call large instead.
- `/live/recent?limit=&since=`: `{ newest, kept, events }`, the events newer than `since`, oldest first.
- `/live/config`: `{ name, kept, newest }`.
- `/live/events`: a server-sent event stream, `hello` with the newest number, then every kept call and each new one; at most 50 at once.

The page follows the stream where it can and otherwise reads `/live/recent` every 2 seconds, which is how a Sidecar web view half reads it, since that half removes `EventSource`.
When the feed's newest number is lower than the page's, the switch was turned off and on, and the page starts over.

## Who reads it

The listener admits loopback, and a tailnet device only when the web view's owner check names it the captain's own and untagged (`keylessAdmitted`, `src/main/webView/webView.ts`).
It refuses a `Host` that is not this computer's (DNS rebinding), an `Origin` other than the page's own, and any method but GET and HEAD.
It sets no CORS header, caches nothing, and sends a content security policy that lets the page reach only its own address.

## Showing it on Sidecar

A Sidecar server reads the page through its proxy, whose allow list must name `http://<tailscale name>:47625`, the first mate's computer's Tailscale name; a home network's own name for that computer can point at an address the listener does not use.
Sidecar shows a web page as one half of a split app, whose web view answers the page's reads of `/live/recent`: `sidecar apps add <name> '/apps/split.html?l=<other half>&r=<percent-encoded http://<tailscale name>:47625/live>' --needs js`.
An app whose source is only the proxy's address draws "Not reached", since the page's reads then go to Sidecar's own address.
The page fits a narrow pane and polls.

## The event listener

Each recorded call is also sent to the fleet's event listener,
an OpenTelemetry Collector on the home computer's tailnet that hides keys a second time and copies each record to Sidecar (`src/core/toolActivity/fork_listenerSender.ts`).
A call goes as one OTLP/HTTP JSON log record named `infinitary.tool.call` (`fork_listenerFormat.ts`):
the name of the computer the call ran on,
the tool or program,
the caller,
the line that ran,
ok or error,
how long it took,
the arguments and what came back,
all already redacted and cut when recorded.
The listener's 7-day file keeps the computer's name,
the call id,
the command line,
the tool name,
the outcome (`success` and `process.exit.code`) and how long the call took,
with the time,
so what came back is never written to disk.
It posts to `http://ultra:4318/v1/logs` with the bearer token in `~/.config/otel-listener/sender.token`,
read for each request and never logged;
`INFINITARY_EVENT_LISTENER_URL` and `INFINITARY_EVENT_LISTENER_TOKEN_FILE` name others.
It follows the same switch as the page: off forgets every call waiting to go, even a batch about to leave.
Only a packaged home sends (`packaged` in `startListenerSender`), so a development run, a test or a journey never posts to the real listener.
Without a token file, or where the organization's policy leaves no network kind open (`someRemoteAllowed(NETWORK_KINDS)`), it sends nothing.
It posts with `postOtlpHttp` (`src/core/claude/claudeReporting.ts`);
`OrgTelemetry` is not used because it sends only to the administrator's managed destination and keeps that destination's own audit records,
while this goes to the fleet's own listener with its own token.
Calls go in batches of at most 50 a second;
a listener that is away or refuses holds the newest 200 and is asked again after 30 seconds,
then 1,
2,
4 and 5 minutes,
and a fault never changes a call's answer.
Every call the feed keeps goes, a crewmate's placed on another computer and a window-only computer's commands included, each under the name of the computer it ran on and its caller.
Each record also carries `fleet_shell.call_id`,
`fleet_shell.computer`,
`fleet_shell.tool`,
`process.exit.code` (0 or 1) and the returned text as `fleet_shell.stdout`,
the names the listener's Sidecar pipeline filters on and Sidecar's reader shows.

## In a journey

`tests/e2e/launch.ts` sets `INFINITARY_TOOL_ACTIVITY_PORT=0` and `INFINITARY_TOOL_ACTIVITY_TAILNET=0`, so each journey's app listens on loopback alone at a port the system picks and never on the computer's tailnet.
A spec that reads the page passes its own claimed port in `env`.
