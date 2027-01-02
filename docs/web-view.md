# The web view

The Mac that runs Infinitary serves the window's own page over HTTP, and a browser (a computer's, a tablet's or a phone's), on this Mac or another device on the same tailnet, draws it, with this Mac doing the work.
It is a second transport for the window's API beside Electron's IPC: the same requests and pushes, as JSON frames over one WebSocket.

## Turning it on

On by default in the one process that runs an installed home's own first mate on the account's own data folder: the windowless run, or a window that runs the first mate itself (`webViewSwitchKind`, `src/main/webView/start.ts`).
With nothing saved it listens on `tailnet` and a page acts as the person (`full`), so an install, a restart, a crash or Start it here never leaves it off.
A person's Off in Settings is saved and stays off across starts.
Every other process serves nothing unless asked: `pnpm dev` and other runs from source, an isolated or test home, a window that views another computer's home, a computer that only runs work, and a window beside a command (below), so no journey listens on the port unasked.
A home whose organization's managed policy leaves no network kind open at launch listens on loopback alone (`docs/managed-policy.md`, "Remote access by kind"), so its web view also serves only when asked, and a window beside its command reads nothing saved as off.
It then starts when the Settings switch is on or the run sets `INFINITARY_WEB_VIEW`:

- Settings → General → Web view starts and stops it while the app keeps running ("The setting").
- `tailnet` serves loopback and every Tailscale address on this Mac's interfaces, IPv4 and IPv6, so a short name such as `http://m1studio0:47624/` works whichever family it resolves to (`webViewAsksAllTailnet`, `tailnetInterfaceAddresses`).
  An address that will not bind is logged and skipped; with no tailnet address it serves loopback alone.
- `1` serves loopback (`127.0.0.1`) alone.
- This Mac's Tailscale address (in `100.64.0.0/10` or `fd7a:115c:a1e0::/48`) serves loopback and that address.
  Any other address is refused and the web view does not start: a home or office range (`10.x`, `172.16.x`, `192.168.x`, `fc00::/7`), link-local, public, or a wildcard (`tailnetAddress`).
  The address then goes through `listenAddresses` (`docs/connection.md`, "When and where it listens"), so it must be on one of this Mac's own interfaces now.

`INFINITARY_WEB_VIEW_PORT` names the port (47624 by default).
`INFINITARY_WEB_VIEW_REACH=full` gives a page the captain's full reach, `watch` only reads; with neither and nothing saved a page acts as the person where the web view is on by default, and watches elsewhere ("What a page may ask").
The environment variables win at launch: a value that asks for it starts the web view with its own address, and `0`, `false`, `off` or `no` keeps it off for the run, whatever is saved.
The switch then stops and restarts it with that value.

## The setting

Settings → General → Web view is a switch with, while it is on, each link with a Copy button and a QR code of the Tailscale link a phone reads.
Turning it on starts the web view at once with `tailnet`, unless the run set `INFINITARY_WEB_VIEW`, whose value is used instead.
Turning it off closes it, and every open page is dropped.
Under the switch, Page reach is a saved pick between Watch and Act as you.
Picking one saves it and, while the web view listens, starts it again with it, so its links change.
Under them, "Open with no link from your own devices" (`keyless`, on by default, and on for a file from before it existed) decides whether a device signed in as you opens the page with no link ("No key on the tailnet"); turning it off drops every page opened with no key at once and refuses every keyless device, with the running links unchanged.
The choices are saved in `<user data>/web-view.json` (`{"on": true, "reach": "full", "keyless": true}`, `on` and `reach` only once a person chose them), written by `src/main/webView/control.ts` alone.
A field not saved reads as its default, so a file from before the reach pick, holding `on` alone, keeps its on or off and takes the default reach; a file that cannot be read is off, keyless devices too, since every doubt refuses.
A saved on starts it at launch; a start that fails leaves the switch off and says why.
The run token changes at every start, so the links change too; the section reads them again after each change.
`inf:webview:state`, `inf:webview:set`, `inf:webview:reach` and `inf:webview:keyless:set` are window-only host channels, so a page in a browser is refused them and never sees a link.

## A window beside a command

A window opened beside a command (`docs/run.md`) runs no first mate and starts no second server on the port.
Its Settings → General → Web view shows and sets the command's: the switch, Page reach, Open with no link from your own devices, each link and the phone's code.
The window asks the command's first mate over its local door, through `inf:run-web-view:state`, `inf:run-web-view:set`, `inf:run-web-view:reach` and `inf:run-web-view:keyless` (`reach: "home"`, answered by `webViewHandlers` from the command's own control, `src/core/dispatcher/webViewHandlers.ts`).
They are program-only core channels (`PROGRAM_ONLY_CHANNELS`): neither a page of the web view, the window's own page nor `infinitary-axi` is served them, and a paired view is refused as for every home channel.
So the run's token stays in the command's memory, behind the checks the local door already makes, and is written nowhere.
The window's page reaches them through `inf:webview:state`, `inf:webview:set`, `inf:webview:reach` and `inf:webview:keyless:set`, host channels of this computer's own window, so a browser page is refused and never sees a link.
While no command answers, the section shows the web view as not listening, with the saved reach and no-link switch.

## The link

The link a person opens carries the run's token, so it is never written to the log.
A device the owner check below admits opens the bare address with no link at all.
At start the run writes a key, as the one header line `x-infinitary-web-view-key: <key>`, to `<data folder>/web-view/key`, readable by this account alone, and removes it when the web view closes.
The log names the command that shows the link, never the key or the link:

`curl -sX POST -H @'<data folder>/web-view/key' 'http://127.0.0.1:<port>/web-view/link?qr=1'`

It answers each link, one a line, once.
A link names an IPv6 Tailscale address in brackets (`http://[fd7a:115c:a1e0::5]:47624/#token=...`), the only way a URL can carry one with a port.
Asked with `?qr=1` (`.../web-view/link?qr=1`), the same single showing also draws the tailnet link as a terminal QR code a phone's camera reads, or says no tailnet address is listening; the code is made in the run from the app's own phone-code maker and is never logged.
The door answers it only from this Mac's loopback, only with no `Origin` (so no page can ask it), and only with the key; a second ask is refused (`410`): start Infinitary again for a new link and token.

## Who gets in

- **The peer.**
  Every request and socket comes from loopback or the tailnet (`peerIsOurs`), or it is refused (`403`), whichever address it reached; a computer on the local network that routes to this Mac's Tailscale address is refused too.
- **Any browser.**
  The door looks at no user agent: a phone's browser, an iPad's and a computer's are answered the same, under every other check here.
  The page fits a phone's width ("A phone's width"), and the companion app remains the phone's own way in (`docs/ios.md`).
- **The token.**
  Each run makes a new 192-bit token, held in the run's memory and never written by this Mac.
  The page reads it from the address's fragment, which a browser sends nowhere, and sends it as the socket's first frame.
  Once this Mac welcomes it, the page keeps it in the tab's session storage and removes it from the address bar.
  A browser holds that storage for the one tab and the one address (scheme, host and port) and drops it when the tab closes; a browser that restores closed tabs may keep it with them, and it works only until Infinitary starts again.
  So a reload, the person's or the page's own after a dropped connection, connects again with no new link, while another tab at the bare address gets no token.
  A link's token wins over a kept one; a kept token this Mac refuses, as after Infinitary started again, is tried once with no key (a device the owner check admits needs none) and forgotten when that gets in; if the no-key try is refused too, the page shows the refused words and the next load asks for a link.
  A browser that refuses the page storage keeps nothing, and a reload there needs the link again.
  A socket that has not said hello with the right token in 10 seconds, or says it wrong, is closed; the comparison does not depend on how much matched.
- **No key on the tailnet.**
  A hello with no token is let in only from a tailnet peer (never loopback) that the owner check admits: a device signed in to Tailscale as the same user as this Mac, with no tags, that is not this Mac itself (`src/main/webView/tailnetOwner.ts`, `ownedAsYou`).
  This Mac's own tailnet addresses are refused, since a program on it reaches them and would act as the person: `status --json` `Self.ID` equal to `whois --json` `Node.StableID` names this Mac for both address families, and a missing id on either side is a no.
  A browser on this Mac opens the page by its link, like any keyed page.
  The check asks Tailscale's command line on this Mac (the program on the host's search path, which includes the Homebrew and installer folders, then the Mac app's or Windows install), `status --json` for this Mac's user and `whois --json` for the device, through a child process with `hostEnv()` and `TAILSCALE_BE_CLI=1`, each for at most 2 seconds, and concurrent asks for one address share one check; a missing command, a failed or slow one, or an answer that does not read is a no, and each definitive answer stands for a minute.
  A no, or an error, closes the socket with 4401 as a wrong token does.
  A page with neither a link nor a kept token says hello with no token once; refused, it shows the no-link words.
  Every other device, and every keyed hello, keeps the token as above.
  The Settings switch "Open with no link from your own devices" must be on for the check to run: off, every keyless hello is closed with 4401 whatever the check would answer (`keylessPeerFor`), and the switch is read at each ask, so it reaches a running page at once.
- **Usage on the tailnet.**
  `GET /usage.json` answers the crew and account use read (`docs/usage-now.md`) as JSON to a device the same keyless owner check admits: a tailnet peer, never loopback, signed in as the same user with no tags, while "Open with no link from your own devices" is on (`keylessPeerFor`).
  A request that carries an `Origin`, any other peer, or a read refused because Settings, Integrations, Serve crew and account use is off, answers 403.
  It serves one read-only document and nothing else, a request another site's page can read carries an `Origin` and is refused, so no such page reads it, and no token is involved.
- **The page is the app's own public bundle**, served to anyone who can reach the port; it carries nothing of the person's.
- **Host and Origin.**
  A request whose `Host` is not an address, `localhost`, a one-label name or a `.ts.net` name is refused (421), which stops a page of another site reaching the port by a name of its own.
  The socket's upgrade must carry an `Origin` equal to `http://<its own Host>`; any other request that carries an `Origin` must carry that one.
- **At most eight pages** at once.
- **A page that stops reading is let go.**
  A page in a computer gone to sleep, or in a tab the browser froze, stays connected while everything sent to it waits in this Mac's own process.
  Once more than 32 MiB of pushes wait for one page, the server drops its connection, as the home's connection does for a device (`docs/connection.md`, close code 4408); the page reloads when it is back ("How it is built").
  Answers do not count, so a page on a slow link keeps its connection while it reads the large pictures sent with a message.
- **What a page may ask.**
  A page watches unless its reach is full, which is the default where the web view is on by default: it is answered the core's read requests (`effect: "read"` in the contract) and refused every change with "This web view only watches" (`reachAllows`), and the window's own answers that change this Mac, such as which panels are open, are refused too (`localChanges`).
  Reach `full`, from `INFINITARY_WEB_VIEW_REACH=full` or the saved Page reach, lifts that, so the page acts as the captain.
  A watching page may send one change, its screen report (`inf:screens:shown`, `WATCHING_PAGE_MAY_REPORT`), which only says what it shows ("docs/screens.md", "A web view page").
  A watching page refuses Snooze as it refuses Put aside (`inf:cards:snooze` under `reachAllows`); a page that changes things reaches it through the same minus and key as the Mac.
- **Only the core's channels.**
  `src/main/webView/webView.ts` forwards a request only if its channel is in `CORE_INVOKE_CHANNELS` and not in `PROGRAM_ONLY_CHANNELS`, to `shell.dispatch`, which validates it against the contract as the desktop window's does.
  The channels that are this computer's window's own (windows, system dialogs, folder pickers, microphone, Reset, Quit, joining another Mac) are answered with what a browser can honestly say, or refused with "This is not available in the web view".
  That refusal is English wire text, so the page does not ask for a picker at all: the bridge marks the page (`data-web-view-page`, `src/renderer/src/webView/webViewPage.ts`), and each folder or file picker press says in the person's language that the picker is not available in the web view, to use Infinitary on the computer that serves it.
  Those presses are Settings → Projects' Folder on this computer, the new-projects folder's Choose folder and Migrate a kunchenguid/firstmate setup, the stage greeting's folder and kunchenguid/firstmate starters, a card's Choose folder button, and Settings → Intelligence's Connection file Choose file.
  Add files on the message box, a card's reply and a task's Crewmate tab box says it on the quiet line under its input (`file-picker-web-view`, `docs/composer.md`, "Files").
  No plain HTTP listener is added for the connection or the pairing: this door is separate from `docs/connection.md`, which still refuses any request with an `Origin`.

## A phone's width

A browser narrower than the smallest Mac window (`PHONE_LAYOUT_BELOW_PX`, 640 px, against `SMALLEST_WINDOW.width` of 960; `src/shared/smallestWindow.ts`) draws the page for a phone, and a window at 960 px and up is as it was.
The rules extend the iPhone app's (design skill `components/devices/PhoneView.prompt.md`, "In a browser").

- **Settings is a list, then a page.**
  Below 640 px Settings opens on one list, each row a section's name with a chevron at least 44 px tall: General, Appearance, Projects, Intelligence, Runbooks, Usage, Automation, Integrations and Devices, in the desktop's order, as the iPhone app lists them.
  The panels' arrangement (the rails draw no panels there), Secrets (a secret typed over plain http) and Observe stay off the list, and so does Keyboard on a device with no keyboard.
  A row opens that section's page at the full width, and Back, the top bar's button and Escape, returns to the list before it leaves Settings (`settingsBack`, `settingsPage` in the shell store).
  A screen that asks for a section, such as a card's sign-in, opens its page directly.
  At 640 px and up the tabs stand beside the page as before.
  Only a browser page through the web view takes the list (`isWebViewPage`): the Mac window, never narrower than 960 px, keeps its tabs at any width it reads.
  While a screenshot captures past the window's edge, as a journey's picture of a section taller than the window does, Chromium reads every max-width query as matching for a moment, and the list would then end the shown section with its state, such as an open project's page.
  A row's control wraps below its words at phone width, so the words keep a readable column (`SettingRow`).
  A control on the title's line, Version's update buttons, wraps under the title at the row's end when the two do not fit on one line, and two buttons too wide for the row wrap under one another, so the row ends with the other rows instead of past them.
- **No key hints where there is no keyboard.**
  A device with no fine pointer and no hover (`(any-pointer: fine), (any-hover: hover)` matches nothing; `isTouchOnly`, `src/renderer/src/design/core/device.ts`) draws no key on a button, no key in a control's rest label, no key reminder, no next-keys strip, and the message box says "message your first mate" with no dictation key and draws no key-cap hint in its foot row; General's Dictation row keeps its switch and drops the button that names the key, since no key can be pressed there.
  `commandKeys`, `Button` and the message box's `HintLine` hold this once, so a control that names its key needs no check of its own; a control still names its key to assistive technology.
- **The view switch rests open.**
  On such a device the card view switch beside the pager shows every view it offers, its track and the lit view on its circle at all times (`ViewSegments` in `CardStack.tsx`), where a computer shows only the lit view until the pointer or the keyboard comes to it: a finger enters the switch only while it is down, so the other views would show only during a tap.
- **A list row's quick actions rest shown.**
  On such a device a card list row shows its Put aside minus, and a note's check, in place of the time it arrived at all times (`data-card-list-touch` in `CardList.tsx`, `cardList.css`), where a computer shows them only under the pointer: no pointer rests on a row there, and buttons hidden under the time would still take a tap where it reads, putting a card aside or marking a note done unseen.
- **A wide table scrolls inside its card.**
  On such a device a table in a card's body takes the width of its content and scrolls sideways inside the body (`FRAME_BASE_STYLE`), where it was cut at the body's edge.
  The rule is in the card stylesheet the iPhone and Android apps' card hosts also carry (`CardHost.generated.js`), so a table scrolls there too.
- **The page never raises the keyboard.**
  On such a device focus is not landed in the message box by the page itself (the window's first frame, a card's close, Settings' return, `landLostFocus` and `HomePrompt`'s focus request), because the on-screen keyboard then covers the box and the card's buttons; only a tap in the box does, and sending by a tap keeps the caret in the box, as a chat app does.
- **A card's height follows the page that shows.**
  The card's cap and the stage's squeeze read `100dvh`, not `100vh`: a phone's browser keeps `vh` at the page with its toolbars away, so a card ran under the view switch and the last turn while they showed.
- **The rails take no room.**
  Below 640 px the panel rails are hidden: a browser draws no panels, and the create-your-own slot's 300 px left the first-run heading and every other line on the stage about a hundred pixels.
- **The top bar** keeps 16 px at its start, not the 80 px a Mac keeps clear for its window buttons.
- **The open project row stays clear of the bar's buttons.**
  Beside Update, music and Settings the bar has about 240 px at 402 px, room for All projects, a +N pill and the closing arrow, so the other projects go behind the +N pill, and the row gives way further when December's Wrapped button, Reduce motion's badge or the line naming the first mate on another computer takes more (`docs/project-focus.md`, "Opening and closing the row").
- **A card list row is two lines.**
  The row's dot, kind chip, task key and time leave its title about 50 px at 402 px, one word and an ellipsis, so below 640 px they keep the first line and the whole title wraps on a line of its own under them, from the chip's edge to the row's end, as in the list's column beside a card on a wide window (`twoLineRowGrid` in `CardList.tsx`).
- **The conversation's head** draws its heading and its Everything and Cards pills as the head line's own items, not one pair (`conversation.css`).
  Beside the card's corner buttons the line has about 220 px at 402 px, less than the pair needs, so the heading stays level with the corner and the pills move under it whole, on one line.
- **The find field takes a line of its own.**
  Beside the conversation's heading and pills, a card's kind chip, or the status pill of a task's record or Crewmate tab, a head at 402 px has less than the 240 px the find field asks for, so Find in this card puts the field under them at the head's whole width, under the corner's buttons too, with room for the words and its buttons clear of Fast path, the pin, the card menu, Maximize and Hide (design skill `components/cards/ResponseCard.prompt.md`, "Find in this card"; `findFieldRoom.ts`, which `ResponseCard.tsx` and `RecordPaneChrome.tsx` call).
- **A task record's head wraps.**
  Beside a task record's Fast path and pin buttons and the corner buttons the line holds about 170 px at 402 px (worked out from the buttons' widths, not measured), and a Waiting on you pill takes about 135 of it, so a status reason that does not fit beside the pill whole, with less than 240 px there to wrap in, moves under the pill onto a row of its own and wraps there by words, and the task key follows it whole or takes the next row, the pill level with the corner (`RecordPaneChrome.tsx`, design skill `components/cards/TaskRecord.prompt.md`).
  The Crewmate tab's head is the same.
- **A task record's action bar wraps whole buttons.**
  Drop task, Close as done and Show the card, or Continue or Start, are wider together than a record at 402 px, so the bar keeps Drop task at its left edge and moves Close as done down with the next step to the right edge of a line of their own, inside the card (`RecordPaneFooter`, design skill `components/cards/TaskRecord.prompt.md`).

`tests/e2e/web-view.spec.ts` opens the page with an iPhone user agent at 402 x 874 and answers a card by tap; `tests/browser/settings-phone.test.tsx` holds the list, the page and Back, `tests/browser/settings-keeps-project-page.test.tsx` the Mac window's open project page through a moment it reads a phone's width, `tests/browser/setting-row-phone.test.tsx` a row's control and Version's buttons, `tests/browser/conversation-filter-phone.test.tsx` the conversation's pills, `tests/browser/conversation-find-phone.test.tsx` its find field, `tests/browser/record-head-phone.test.tsx` a task record's head, `tests/browser/record-find-phone.test.tsx` the find field in a task's record and Crewmate tab, `tests/browser/card-list-phone.test.tsx` the card list's rows, `tests/browser/record-bar-phone.test.tsx` a task record's action bar, `tests/browser/project-focus-phone.test.tsx`, `project-focus-phone-aside.test.tsx` and `project-focus-phone-direction.test.tsx` the open project row, `tests/browser/project-focus-long-menu.test.tsx` its +N pill's menu of more projects than the page's height holds, `tests/browser/card-list-room.test.tsx` a long card list with its put-aside fold open staying above the pager there and in the smallest window, `tests/browser/view-switch-quiet.test.tsx` the view switch resting open on a page that reads no fine pointer and no hover, and `tests/browser/card-list-touch.test.tsx` a list row's quick actions at rest on a page whose device answers no fine pointer and no hover.

## The project focus

A page's own top bar pill focuses that page on one project, and the page keeps the pick in its browser, never in the computer's layout (`docs/project-focus.md`, "In the web view"): a reload keeps it, and a pick in one browser moves neither the Mac's window nor another browser.
The page's card list groups its rows by project as the window's does (`docs/renderer.md`, "The list view").
`src/renderer/src/app/projectFocus.webView.test.ts` holds the kept pick.

## A page that is not a secure context

A browser defines `crypto.randomUUID`, `navigator.clipboard`, `navigator.mediaDevices` and `navigator.share` only on `https` or `localhost`.
The web view is opened over plain `http` at a private address, so on another device none of them exists, and an unguarded call throws.

- Ids come from `randomId()` (`src/shared/randomId.ts`), which falls back to `getRandomValues`; the renderer never calls `crypto.randomUUID` itself.
- Copying words goes through `copyText()` (`src/renderer/src/clipboard.ts`), which falls back to `execCommand("copy")`.
- Copying a picture needs `navigator.clipboard.write` and says so when it is missing; the microphone is already guarded (`voiceInput.ts`).
- The window spends a frame's user activation through Web Share as focus leaves the frame (`spend`, `src/renderer/src/plugins/frames/frameActivation.ts`, `docs/ui-plugins.md` "Focus and the frames"); a page without `navigator.share` spends nothing, since a frame whose script could take focus is served over the app's own scheme and never draws in a browser.
- The design system's fonts are built as files, never inlined as `data:` URLs, because the page's `font-src` is `'self'` and the frame scheme and a browser enforces the same policy the window does.
  The policy is not widened.
- The tab's icon a browser asks for (`/favicon.ico`) is answered `204`, not `404`.
- A new renderer call to a browser API that a secure context gates needs a guard of this kind.
  `pnpm check` refuses a direct `crypto.randomUUID` or `navigator.clipboard.writeText` in `src/renderer` outside `clipboard.ts` (`tests/lint/renderer-secure-context.grit`), so code brought in from elsewhere cannot bring one back unseen.

## What the page tells the host

The page reports its own problems, so the person does not copy them from a console.
`src/renderer/src/webView/clientLog.ts` takes `console.error` and `console.warn` (the page's own console still prints), uncaught errors and unhandled promise rejections.
Each line is cut to 2,000 characters, has the run's token and anything shaped like a secret replaced with `[redacted]` (`redactLogText`, `src/shared/webView.ts`), and goes as a `log` frame on the socket after the hello.
Lines wait until the socket is open; the page sends at most about five a second (a burst of twenty), and keeps its last hundred.

The host (`src/main/webView/webView.ts`) redacts and cuts again, keeps a line once however often it is sent, allows each page sixty lines in ten seconds (the rest become one "not kept" line) and writes each one to its log:

`web view client [<address> page=<id>] <level>: <text>`

The address is the page's own; the id is new on each load; the level is `error`, `warn`, `uncaught` or `rejection`.
The host holds the last 500 lines across pages.

To read them, send the run's token as a bearer:

`GET /web-view/client-logs` with `Authorization: Bearer <token>` answers `{ "clients": n, "lines": [...] }`.
`?limit=n` bounds it (100 by default, 500 at most).
`?refresh=1` first asks every open page, with a `logs-wanted` frame, to send again what it still holds, and waits under a second, so a line the rate limit dropped can still be read.
It answers `401` without the token, and sets no CORS header, so a page of another site cannot read it.

## The log page

`/log` on the same listener shows the first mate's conversation and the host log to a device whose browser holds a log link, so the fork's own log reads in a browser (`docs/dev-observe.md`).
It answers only while the web view is on, behind the same peer, Host and Origin checks as every other route.
The page and its reads take `GET` only, and the swap of a pass `POST` only (`405` otherwise).

- **The link.**
  Settings, Integrations, Log links lists each device with when its link was made and last read, and **End link**; **New log link** names a device (40 characters at most) and copies `http://<computer>:<port>/log#key=<key>` once.
  The computer that keeps the links builds the whole address from its own web view (`HostCapabilities.webViewPage`, `changeLogLinks`), so a link made from any window, a paired view or a home window showing another kept first mate opens on the computer that holds it; with that web view off the section says so and makes no link.
  `LogLinkStore` (`src/core/logLinks/store.ts`) is the one writer of `log-links.json` in the data folder (mode 0600) and keeps each link's id, name, times, the id of the paired device whose browser took it from a pass, and the SHA-256 digest of a 192-bit base64url key; the key is never stored, logged, listed, or put in a card, tool answer or record.
  A link copied by hand comes only from a press in Settings (`inf:log-links:change`, a core channel with reach views): a window or a paired view makes one, a web page only where its reach is Act as you (`full`), whether Page reach, `INFINITARY_WEB_VIEW_REACH` or the home's default set it, and the connector and the crew never do.
- **Opened for the person.**
  Nobody has to make or copy a link: asked in the person's own words, the first mate's `open-log` (`src/shared/logActions.ts`) opens the log in the browser of the computer they name, or of the one they spoke from, and that browser takes a link of its own.
  - The address it is handed carries a one-time pass, `http://<computer>:<port>/log#open=<pass>` (`LogPasses`, `src/core/logLinks/passes.ts`).
    A pass is 192 random bits, works once, for 5 minutes, and lives only in the run's memory by its digest.
    The page takes it out of the address bar and swaps it at `POST /log/api/open` for a key, which makes the link at that moment, so an address no browser opened leaves no link.
    It swaps even behind another tab, and reads once, so the list shows the device has read the log.
  - On the person's words the window on that computer is asked to open the address (`openLogOnWords`, `src/core/logLinks/openLog.ts`), and the act counts, for the captain's message too (`docs/task-capture.md`, "Answer delivery"), only when a browser swapped the pass within 20 seconds; otherwise the pass ends and the card below goes up.
    The window opens a plain http address only when it is this page's, on a tailnet host, with a pass (`isLogPassAddress`).
  - A phone opens a page only from a press in its own app, so for one, with no window open on that computer, or with no words cited, a card goes up with **Open the log** (`open-card-page` with the argument `log`).
    Its press answers the pressing view alone with the address, for that device's browser, and is refused while the web view is off with the card left up.
    Pressed by the person's words (`card-press`), it opens on the computer they were typed on, whose browser takes the link; typed on a phone they are refused, with the card left up for a press there.
  - A device opened again replaces the link it had; a link made by hand, or one a web view page's browser took, replaces none.
  - The pass and the key are in no card, tool answer, Activity line or saved operation.
- **Its name.**
  A browser keeps the key for one address, so the address handed out, by hand or with a pass, names the computer as a person types it: the short name MagicDNS gives its tailnet address, once a lookup shows that name leads back to it (`TailnetName`, `src/main/webView/tailnetName.ts`), else the address in numbers.
  The name is looked up as the web view starts to listen, so the first address handed out carries it, and a later lookup with no answer keeps the name already found.
- **The page.**
  `/log` is a static page (`src/renderer/src/logPage`, built as `log.html`) with Conversation and Host log tabs, a filter, the newest line at the bottom and a Live dot; keys `1`, `2`, `/` and `End`.
  It keeps the key in that browser's local storage, removes it from the address bar and sends it only as `Authorization: Bearer <key>`; a `401` makes it forget the key.
  A pass that was used or ran out leaves a key already kept in use, and with none kept the page says how to open the log again.
- **The reads.**
  `/log/api/conversation` (`before` cursor, `limit` up to 500, 200 by default) answers the newest entries of the first mate's conversation through `ObserveService`'s detail read, with its parsers and redaction, polled every 2 seconds while the tab is visible; the page redraws its rows only when an answer differs from what it shows, so a selection or a find-in-page highlight stays.
  `/log/api/host` (`lines` up to 5,000, `timing` 0 or 1) reads the end of the run's log, at most 2 MiB: the file the login agent names, else the session agent's, else the data folder's `run.log` (`runLogFile`).
  When there is no file, or it cannot be read, the answer says so as a typed note (`no-file`, `unreadable`) and the page draws it in the browser's language.
  Lines are cut at 2,000 characters, `[ticker]` timing lines are hidden unless `timing=1`, and each goes through `redactObserveText` and `redactLogText`.
- **Refusals.**
  No key, a wrong key, an ended key and a pass that no longer works all get the same `401`; no response sets a CORS header, and every response is `Cache-Control: no-store`.
- The redaction hides credentials and the system prompt and keeps the person's own words, card text, task titles and paths, so a link is the privacy boundary: make one only for a device that may read all of it.
  The page never touches Tailscale Serve or Funnel; it is reachable where the web view is.

## Commands

A command run for one page by its id (`--on page-<id>`, from `screens`; `docs/screens.md`, "A web view page") goes to that page alone, and one run for `browser` (`infinitary-axi window run <id> --on browser`, `docs/keyboard.md`, "From outside the window") to the page the person used last (a key, a press or focus there, sent as an `active` frame), whichever machine it is on (`WebView.activePage`, `src/main/webView/webView.ts`), as one `inf:keyboard:run-asked` frame to that page alone, and the page answers by the ask's id on `inf:keyboard:run-answer` (`start.ts`'s local answers).
The core hands the run to the process that serves the web view (`servePageRuns`, `src/core/fork_pageRuns.ts`), so it works on a home whose first mate runs in the background beside its window.
With no page connected the answer is `Infinitary is not open on a browser.` at once.
A page that only watches takes the commands that navigate or view,
a panel's and the screen moves,
which only move what it already shows,
and says `window run` cannot press or change from it for any other;
a page with full reach runs them as the window does.

## Signing in from a page

A sign-in that sends the person to a provider's page works from a phone's browser with no visit to the Mac and no remote desktop (INA-441's plan, "web-view-sign-in").

- **Open link opens in the page's own browser.**
  `inf:app:open-external` is a window-only request (`surface: "host"`), so the server never answers it.
  The page's bridge (`openInThisBrowser`, `src/renderer/src/webView/webBridge.ts`) answers it itself: after the same allowed-address check the window uses (`isAllowedOpenExternalUrl`, `src/shared/openExternal.ts`) it calls `window.open(address, "_blank")` and cuts the new tab's `opener`, so the tab has no handle on the page that holds the token.
  It runs before the request's first await, inside the press that made it, because Mobile Safari blocks a tab opened after the press's gesture has passed.
  An address the check refuses answers `{ ok: false, refused: true }`; a tab the browser blocked rejects, which the home's own sign-in step answers by offering the address to copy; a computer's Open the link shows nothing then.
  Nothing opens on the Mac serving the page, and a page that only watches may do it, since it changes nothing there.
- **A Claude sign-in asked from a page runs with no browser on the Mac.**
  The server runs each page's request under `asAWebPage` (`src/core/askedFromAView.ts`), a marker narrower than `asAView`: it has no paired device, and nothing else `asAView` changes applies.
  `loginWithBrowser` (`src/core/claude/claudeAuth.ts`) then starts the client with `BROWSER` set to no browser, shows its link and paste box in the page, and does not ask the host to open the link.
  A computer that runs work signs in over its own order, so its link always opens in the page.
  For the home's own account the marker holds only where this program's core answers the page directly, as the windowless command a run agent starts does.
  In a program with a window,
  `shell.dispatch` forwards the page's request to the core over the local door or a link,
  where `AsyncLocalStorage` does not travel and the door's actor carries no view,
  so the client there still opens a browser on the Mac,
  unless "Asking your approving devices" is on,
  which sends a page's request straight to the core.
  Other sign-ins asked from a page keep opening on the Mac as before.
- **A card's Sign in lands on the row.**
  The once-more card's Sign in (`restore-account`) answers with the open effect that names the account, and the page lands on that computer's row with its sign-in started, as a window does (`arrivalOf`, `src/renderer/src/settings/accountArrival.ts`).
- **The code travels once.**
  The pasted code is sent only inside the sign-in's answer (`inf:sign-ins:answer` for a computer that runs work, the prompt's reply for the home's own) as a frame on the page's socket.
  The server logs no request's arguments, a page's console line is cut and redacted before it leaves the page, and no record keeps the code (`tests/e2e/web-view-sign-in.spec.ts` searches the web view's client logs, the run's output, the computer's own log and say lines and data folder, the sign-in views and the home's saved folder).
- **A sign-in that returns to the Mac's loopback** (Google's, `docs/view.md`, "A sign-in that returns to the first mate's computer") is not made to work from a page: it still opens on the Mac.

## Asking your approving devices

A page is opened from a phone or another computer, so nobody may be at the screen of the computer that serves it.
**Ask your approving devices from a web view page** (Settings → General, on by default) keeps a page's press from opening anything on that screen.
With it on, a press on a page that needs the person confirmed asks no fingerprint, password, file chooser or administrator prompt on the first mate's computer:

- **A secret use's card.**
  Only this time, Allow for this task, For this project, Always allow and Allow for 10 minutes pressed on a page ask nothing on the first mate's computer and allow nothing.
  The use keeps waiting and the card keeps every answer.
  Its status line names each device set up to approve,
  such as "A web view page cannot confirm it is you,
  so allow from Kun's iPhone.",
  or,
  with none set up,
  says to allow in Infinitary on the first mate's computer or to set one up in Settings → Devices.
  An approving device allows the use with its own Face ID,
  Touch ID or Windows Hello and signs it with its own key (`docs/secrets.md`,
  "Remote decisions");
  the card then leaves the page,
  as it leaves every window.
  Not now needs no confirmation and works from a page as before.
- **Secrets in Settings, a Bring and a move.**
  Backup,
  Restore,
  Start over,
  Unlock,
  Copy value,
  a question on a row,
  an approving device's code card (which stays up),
  a Bring that hands a kept key to its program and a move's Secrets (the move waits for a window that can approve) each answer a page without asking that computer (`docs/secrets.md`,
  "From a web view page").
- **A Linux package install.**
  A deb or rpm install asks for the password through pkexec, so a page's Install installs nothing and says where to install.
- **The file change service's restart.**
  The card's restart is refused for a page before macOS's administrator prompt, with the line a window on another computer gets (`docs/fseventsd.md`).

`start.ts` runs each page's request under `asAPagePress` (`src/core/fork_pagePress.ts`) inside `asAWebPage`.
The Secrets owner's own person check answers no for a marked request without asking (`heldForAPage`,
`src/core/secrets/fork_pagePress.ts`),
so a path this page does not list still opens no prompt;
the hooks above only choose what the page is told.
The mark notes a check it left unasked, which is how a card's status line knows to name the approving devices.
The switch is one row of the settings table, `unattended-page-press` (`src/core/storage/fork_pageApprovals.ts`), read at each press, and the first mate turns it with `app_change`.
Turned off, a page's press asks on the first mate's computer's screen as before.

The mark holds only where this program's core answers the page directly,
as `asAWebPage` does ("Signing in from a page"):
the windowless command a run agent starts,
which is how an installed first mate runs.
In a program with a window, `shell.dispatch` sends a page's request straight to the core it runs (`mode.core.dispatch`), never over the local door, so the mark travels there too.

What a page still opens on the first mate's computer: a card's Run in Terminal, a sign-in that opens a browser there ("Signing in from a page"), and the task browser's own windows.

## How it is built

- `src/main/webView/webView.ts`:
  the server (static files from the built renderer,
  the socket,
  the link,
  the checks above);
  `start.ts` reads the settings,
  names the key's file,
  answers the window-only channels and runs each page's request under `asAWebPage` and `asAPagePress`.
- `src/main/ipc/index.ts`: `onPush` gives the server every push a window hears.
- `src/shared/webView.ts`: the frames, and the redaction of a logged line.
- `src/renderer/src/webView/clientLog.ts`: what the page reports.
- `src/renderer/src/entry.ts` is the page's first script: with Electron's preload present it loads the app as before; in a browser `webView/webBridge.ts` builds `window.infinitary` with the preload's own `createApi` over the socket, so every answer and push is validated against the contract by the same code, and marks the page as a web view's (`webView/webViewPage.ts`).
  A page whose connection returns after a drop reloads, since it missed pushes, and connects again with the token its tab kept; one whose kept token is refused when it tries again, as after Infinitary started again, reloads too, and that load goes on as a refused kept token does ("Who gets in", "The token").

## Not done

- A pairing flow: the link and its code are shown in Settings, and nothing hands them to a phone on its own.
- A sign-in whose page sends the browser back to the Mac's own loopback address, such as Google's, from a page.
- A page's press in a program with a window, and a card's Run in Terminal, still open on the first mate's computer's screen ("Asking your approving devices").
- A page signs nothing itself: a browser holds no approval key, so a page's Allow always waits for an approving device or the first mate's computer.
- Tasks, Activity and the other panels at a phone's width: they draw in no browser (below).
- Plugin panels and card frames, which draw in the `app-frame:` scheme a browser lacks; the page logs a warning for each (`"Activity" could not be mounted`).
- Cursorless hats: the page answers the key recording with a bare answer and never sends the keys back, so no hat could be named; it draws none and refuses Show or hide hats and Take a word by its hat in words (`docs/hats.md`).
- The window's own keys, system file pickers (the presses above say so), dropped file paths, voice and notifications.
- The task browser's pictures reach a page through the same viewer a window uses but were not exercised in a browser.
- TLS: the traffic is plain HTTP, so use it on loopback or a private network such as a tailnet, which encrypts it.
