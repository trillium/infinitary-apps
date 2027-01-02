# Screens

The first mate keeps which card each window and phone shows in front,
and how that screen views the card,
so a program the captain allowed can read both,
bring a card to the front of one screen,
scroll it,
size it and open a picture of it there,
and see its press drawn where the captain sees the card.
`src/core/devices/screens.ts` keeps the screens, `src/shared/screens.ts` holds their shapes, the connector's `screens` and `show_card` tools read and move them, its `screenshot` tool takes a picture of one and its `zoom` tool sizes a computer's window ("Zoom" below; `docs/connector.md`), and the contract change `screens` carries them to paired devices (`src/shared/contract-changes/screens.md`).

## Reading the screens

A screen is one desktop window, on the first mate's own computer or on a computer that controls it, one iPhone or iPad app, or one web view page.
Each one names itself with an id it keeps across its reloads (a window's session storage; the phone's saved screen id, `PhoneScreens.savedScreen`) and reports `inf:screens:shown`: that id, the open card its stack shows in front or none, and whether it is on view (a window in front and not hidden, the phone app in the foreground).
A window reports none while Settings, the card list at rest, the conversation, a task's record, a past card or a browser is in front; a phone reports none while Tasks, Activity or Panels shows in Home's place, a task's record stands over Home, or Home shows a past card or a panel's own card.
It reports when that changes, at each welcome, and once its stack has loaded, and only to a first mate whose welcome lists `screens` (a window reads `ThisMac.screens` or the healthcheck's changes); an unchanged view sends nothing.
`inf:screens:shown` is a viewer channel: the dispatcher answers it with the asking connection or window, and the record drops every screen of a connection when it goes (`BrowserViewer.onGone`), so a phone out of reach leaves the list without a goodbye.
Every window and web page of one app shares that app's one connection to a first mate, so the app says each window's goodbye for it (`WindowScreens`, `src/main/view/windowScreens.ts`): when the window closes, loads another page, or starts over on another first mate, it sends `inf:screens:shown` with `closed` over the connection the window reported on, which a switch keeps open in the background, and the record drops that screen if that connection still holds it.
A window of the app that runs the first mate itself reaches it over the local door's one connection like any other (`LocalWindow`; `docs/view.md`, "The window on the first mate's own computer"), so the app says its goodbye as well.
Only a window that asks its first mate directly, when the door does not open, is its own viewer: the app says it is gone once per page, and the record drops that page's screens then.
A connection keeps at most 8 screens, which bounds one whose windows went without a goodbye.
A web view page is a screen of its own ("A web view page" below).
The record names each screen's computer from the paired device the connection is, or the first mate's own computer for its own windows, and marks phones by the device's system.

## A web view page

Each page mints `page-<id>` in its tab's session storage (`screenIdOfWindow`, `src/renderer/src/app/screenReport.ts`; a window's is `window-<id>`) and reports `inf:screens:shown` with `kind` `browser` and what is in front: the open card, or, when a task is in front instead, its `record` with the tab that shows (`info`, `timeline`, `cards`, `files`, `activity`, `browser` or `crewmate`).
The page never says what it may do or where it is: the app that serves it stamps the reach (`watch` or `full`, the web view's) and the computer from the page's own connection (`pageReport`, `src/shared/screens.ts`), and a page may claim only a `page-` id, never a window's, while a window or phone may not claim a page's (`windowReport`, `Screens.said`).
The computer is the paired device whose name is the machine name Tailscale's `whois` gives the page's address (`machineNamer`, `src/main/webView/tailnetOwner.ts`), else that machine name, else the first mate's own computer for a loopback page.
A page that only watches may send this one report (`WATCHING_PAGE_MAY_REPORT`, `src/main/webView/webView.ts`), since it changes nothing the person made; every other change stays refused.
`screens` lists a page with kind `browser`, its `reach` and its `record`; `screenshot` refuses it in words, since a page in a browser takes no picture.
A page reports only to a first mate whose welcome lists `page-screens` (`pageScreens` of `ThisMac`), and an older window or either phone app is sent none of the new fields (`src/shared/contract-changes/page-screens.md`).
A browser tab keeps its id through a reload and drops it when its connection does.

## How a screen views its card

With the card in front, a screen says how it views it in `view` (`cardViewSchema`, `src/shared/fork_screenView.ts`): `maximized`, and `open`, what the card opened over the whole screen, or null.
`open` has a `kind` - `picture`, `diagram`, `recording`, `log`, `part` or `file` - and, for a picture or diagram, its `number` and how many the card has (`of`).
How far down the card is, is its `place` ("Moving what a screen shows" below).
`view` is null while no card is in front or the card is not drawn yet, and absent from a screen built before the contract change `screen-view`.

- A window or page reads its shown card's own size and what `CardLayer.tsx` has open over it (`openOverCard`,
  `useShownCardView`,
  `src/renderer/src/app/stage/fork_useShownCardView.ts`),
  lent to its screen's report through `src/renderer/src/app/fork_shownCardView.ts` once the card rests on the stage.
  A file or a sent picture opened from outside the card's body counts through `useOpenOver`.
- A phone's pane reads its own size and what `CardWebHost` has open (`fork_PhoneCardViewing.swift`).
  A file or a sent picture opened from outside the card's body counts through `phoneOverCard`.

### A picture's number

A card's pictures are numbered from 1 in the order its body draws them,
each `<img>` a press opens and each diagram (`numberedPictures` in `src/shared/plugins/framePictureScript.ts`),
so a program counts them in the body it reads.
A demo's poster, a picture inside a control and the other theme's copy have no number, since no press opens them.
The viewer opens on the same set a press on that picture opens, and stepping inside it moves the number.
The host asks a body for one with the bridge's `picture` message and the body answers `picture-set`; a body that does not open pictures answers none.

## A run on a screen

`window run` and `window commands` (`infinitary-axi window ... --on <screen>`,
the connector's `window_run` and `window_commands`) take a screen id from `screens` for a page,
a window or a phone (`docs/keyboard.md`,
"From outside the window").
A run for a page, by its id or for `browser` (the page used last), is answered in the process that serves the web view, through `servePageRuns` (`src/core/fork_pageRuns.ts`), so a home whose first mate runs in the background beside its window reaches its pages: the window beside it holds none.
Where the process serves no web view, a run for `browser` goes to this computer's window as before.
A page that only watches takes the commands that navigate or view and the four screen moves ("Moving what a screen shows"); a press follows its reach.
A run for a window by its id goes to that window alone, which `WindowScreens` found by the id it reported (`windowPages`, `src/main/fork_windowPages.ts`), never the focused one, and fronts that window when asked to; a window whose build lacks `page-screens` is told it is not reachable.
A run for a phone by its id goes to that phone over its own connection, as one for `phone:<name>` does.
An id that no screen of the right kind has is the caller's mistake (exit 2).

## Moving what a screen shows

Four moves reach any window, web view page, iPhone or iPad by the id `screens` lists, by `browser`, by a computer's name or by `here`; they are `screens` with a place, `show`, `place` and `scroll`.
They are behind Settings,
Integrations,
Connected services:
Let programs move what your screens show,
on in every home until the person turns it off;
`connector/connector.json` carries `moveOff: true` only while it is off (`docs/saved-data/fork_connector-screen-moves-switch.md`).
The person's typed words turn it (`connector-moves`, `src/shared/wordsSettingsActions.ts`), never a connected program's.
While the switch is off, `show` and `scroll` are refused in words naming it; listing and reading stay.
`infinitary-axi screen` is the captain's own terminal and is not governed by the switch.
Each move is one window run of a `screen.*` command whose `target` carries the move as JSON (`src/shared/fork_screenMoves.ts`),
so it takes the route every window run takes:
a window by its id goes to that window alone,
a page is answered in the process that serves the web view,
and another computer's window or a phone is asked only if its hello lists the contract change `screen-moves`,
and for a size or a picture only if it lists `screen-view` too.
A page that only watches takes all four, since they change nothing the person made (`watchersMayRun`, `src/main/windowRuns.ts`).
The move itself runs in the shell page (`src/renderer/src/app/fork_screenMoves.ts`),
and on a phone in the app ("On an iPhone or iPad" below).

**Reading.**
A screen reports `place` with `inf:screens:shown`,
and `screens` gives each row `front` (the card's id and title,
or the task and its tab),
`pinned` (who holds it),
`view` ("How a screen views its card" above) and `place`:
`top` and `bottom`,
the view's edges as fractions from 0 to 1 of everything the front card or record holds,
`at_end`,
and `heading`,
the topmost heading in the view's upper third,
else the last heading above it (`headingInView`).
`screen` keeps one row,
and `include.headings` lists every heading of each front card or record with its fraction and anchor;
headings need the `read` ability,
fractions do not,
and the heading in view is words of the card,
so a row without `read` carries no `heading`;
`view` names no words of the card,
so every row carries it.
The fraction reads the one scroller that holds the reading area (`readingOf`,
`src/renderer/src/app/fork_screenPlace.ts`),
as `readingAnchor` of `src/renderer/src/cards/cardMaximize.ts` reads a place to keep across a change of width.
The headings of a card page's frame come through Find in this card's frame route:
the page's find read carries each heading's span in its words,
its id and its top (`FRAME_HEADINGS_SCRIPT`, `src/shared/plugins/fork_frameHeadings.ts`).
A page holds one finding at a time,
so a read for a place only peeks (`headings-read`):
it takes the headings and leaves the page's finding and its marks as they are,
whoever has them open,
such as Find in this card or a call showing a section (`docs/live-voice/sections.md`).
Only a scroll to a heading or an anchor starts a finding of its own,
since a mark of the heading's span opens the closed section holding it and gives its box.
While the person's own Find is open the scroll peeks too,
then peeks once more naming where the heading's words start (`open`):
the page opens the closed sections holding them and answers with its top,
so the scroll lands there and Find keeps its words,
its count and its lit matches (`tests/browser/fork_scrollWithFindOpen.ts`).
A place change is reported once the scroll rests (300 ms), so `screens` with `after` and `wait_seconds` can wait for the person to read on.

**Show.**
`show` opens a card,
or a task's record with an optional tab (`info`,
`timeline`,
`cards`,
`files`,
`activity`,
`crewmate`,
`browser`),
through `goToPlace` (`src/renderer/src/app/goTo.ts`),
then with `at` goes to a point.
With a card,
`maximized` sizes it and `picture` opens one of its pictures or diagrams by its number,
or with null closes whatever is open over the card,
a recording,
log,
part or file included;
what a program leaves out stays as it is.
The screen closes what the program asked closed,
sizes the card,
goes to the point,
which is a place in the words at that size,
then opens the picture over it;
the answer's `view` is how the screen views the card after,
and its `place` is where the card rests once its words are drawn at that size (`readingSettled`).
A picture number the card does not have is refused as the caller's mistake and opens nothing, so what is open stays.
A program's size lasts that visit and is never kept: the window's Keep cards maximized stays as the person left it, and the next card opens at the person's size.
A page at a phone's width has no size control, so a size asked there is answered as not taken.
A web view page opens a picture by its name and number but cannot draw one the host keeps,
by hand or for a program,
since it loads from the `app-frame:` scheme a browser lacks (`docs/web-view.md`,
"Not done").
`pin` holds it in front: against a card that holds its place, against another program's show, and against anything else that takes the front, which is put back once per change.
Another program's show is refused in words naming who pinned it,
and `show_card` is too;
so is any other window run that moved the front,
which the screen answers once the pin has put its place back (`pinPutBacks`,
`src/renderer/src/app/fork_screenPin.ts`).
The pinning program's own show or `show_card` moves the pin or lifts it.
The person's own key, click or tap on that screen, a show with `pin` false by the program that pinned it, or the card closing lifts the pin.
Only a trusted event lifts it, or the key or press the card page's frame reports (`src/renderer/src/plugins/frames/fork_framePress.ts`), so a program's own moves never do.
A pin is kept in the page, so a reload of the page lifts it.
A move that has not finished in 4.5 seconds is answered as not finished, since a window or page has 5 seconds to answer a run.

**Scroll.**
`scroll` goes to a fraction, a heading's words (exact, then starting with, then holding them, in any case), an `#anchor` id, `top` or `end`.
It is smooth unless `instant` is given or Reduce Motion is on; the person's wheel, key or press stops it where it is.
It opens the closed sections above the point,
leaves `--space-6` above it and marks it for a moment with `--accent-dim`,
the way an area link of a card's thread does (design skill,
`components/cards/CardThread.prompt.md`),
and answers the place once it has rested.
In a card page's frame the find read hands out each element with an id as well as each heading,
so an anchor is found there too;
one a closed section hides is opened by the mark,
as a heading is,
and one with no words is gone to by its top,
with no mark.
While Find in this card is open a card page's heading or anchor is gone to with no mark,
since the page lights Find's matches the same way;
Find opened while a mark is still drawn lights its matches in the mark's place.
For two seconds the screen puts the point back each time the words move,
as they do while a card's frame draws again after a change of size,
in place of the part the frame was keeping (`holdPoint`,
`src/renderer/src/cards/fork_heldPoint.ts`),
until the person scrolls, clicks or presses a key.
`screen list` names a task by its key, as `screen show --task` takes it.

**On an iPhone or iPad.**
The phone reports `place` and `view` as a window does, once the card has rested for 300 ms, and answers the three moves itself (`PhoneScreenMoves`, `ios/Infinitary/InfinitaryKit`).
`show` opens a card or a task's record with a tab, and sizes a card and opens its picture as above.
A card or a task's record shown this way, by `show_card` or by a window command closes what stands over Home, as a call's voice does (`clearHome`):
Settings,
Filter,
the Conversation and a summary.
A card closes a task's record too,
in an iPad's sidebar as in a sheet.
The command that asks for the message box closes the same,
and leaves a record in an iPad's sidebar open.
Words and photos waiting in a record's Crewmate tab are there when the record opens again.
`show` answers once the card is drawn and at rest.
It takes no `pin`, since a phone has no key or click of its own to lift one with.
`scroll`, and `show` with `at`, go to a fraction, `top` or `end` of a card: a heading, an anchor and a task's record are refused in words that say what passes, and its `place` names no heading.
The phone holds an asked place while the card's content settles at its new size, until the person moves the card.
It opens a picture only once the card stands clear (`uncovered`):
what the card or its rows had open is closed and has left first,
and under what a program does not close,
such as the camera open for a reply,
the picture opens neither then nor later,
and the move is answered as not finished.
An ask whose card another card replaced, or that did not finish in time, is dropped, so it never moves a card later.
On an iPhone or an upright iPad, whose card has no size control, a maximized card takes the message box's room, the pager stays, and the card carries Restore card until it is restored or leaves.
Asking the phone for the message box,
from its widget or with a draft,
ends a program's maximized size;
a program's restore stays,
or an iPad's own kept size (`PhoneCardMaximized`) would take the box's room again.

## What a program does with them

The connector's `screens` ability,
ticked per service on its connect card like the other abilities,
serves six tools:
`screens`,
`show_card`,
`show` and `scroll` ("Moving what a screen shows" above),
`screenshot` ("A picture of a screen" below) and `zoom` ("Zoom" below).
A service connected before the ability existed gets it once the captain ticks it under that service in Settings, Integrations, and its tools appear once the program lists its tools again (`docs/connector.md`, "What is kept").
Settings offers that tick only when the home lists the `screens` change, since an older home refuses it (`abilitiesToTick` in `ConnectorsSection.tsx`).
`screens` lists every screen, on view first and then newest, with its computer, kind, whether it is on view, when it last changed and its front card.
A service that also holds `read` gets each front card with its title, version and buttons and questions, which `choose` takes; one without it gets the card's id alone.
Every argument `screens` takes is optional, and with none it answers as above; its description gives each one with a short example.
`machine` keeps the screens on one computer or phone, named as `on` shows it or by its own name, in any case (`deviceNamed`); when none is up there it lists none and its note names where screens are up.
`include` with `card` true gives each front card's whole contents, as `card` reads them with `full`, so one call with `machine` reads what one computer shows; it is refused to a service without `read`.
`include` with `screenshot` true gives each listed screen's picture as `screenshot` takes it ("A picture of a screen" below), all asked at once (`picturesOf`, `src/core/connector/screensTool.ts`), so one call with `machine` and `card` reads what one computer shows and how it looks.
The answer's text is the list and the pictures follow it as MCP images in the screens' order; each screen's `picture` names its image by its place, counted from 1, with its type, size and the time it was taken.
A screen that cannot take one, such as a phone, says why in its own `picture` as `not_taken`, in the words `screenshot` refuses it with, and the other screens still answer.
It is refused to a service without `read`, as `screenshot` is, and a call that does not ask for it takes no picture.
`screens` takes `after`, the revision it last read, and `wait_seconds` up to 50, and answers as soon as any screen changes after it.
`show_card` names a screen and an open card:
the first mate sends `inf:screens:show` with both,
the screen it names brings the card to the front (a window leaves Settings and pages its stack there,
a phone turns to Home,
closes what stands over it and shows the card,
once it has read it),
and the tool waits up to five seconds for that screen's report and says whether it shows the card.
It answers at once when the screen already shows it,
still asking a phone,
which names its card under Settings too,
to close what stands over it,
and refuses a screen that is not up and a card that is not open.

## A program's press

When a service presses a card's button with `choose` (the `answer` ability, under the consents it holds), every screen that shows the card first draws the press: the first mate sends `inf:screens:show` with the card and the button, and waits `PRESS_SHOWN_MS`, the 700 ms of the button's one pass (`--dur-slow`), when a screen on view shows it.
A window draws the button with the design skill's program press (`components/core/Button.prompt.md`, "A program's press"); the card's other buttons wait, dimmed, and a click does nothing until the press ends.
The phone draws the same press on the button (`PhoneChoiceStyle`'s `programPress`, its dip a cut under Reduce Motion) and marks it selected for accessibility, and the card's other buttons wait the same way.
After the act the first mate sends the release, so a refused press, or one that left the card open, draws the buttons as they were; a card the press closed has already left.
A press on a card no screen shows is sent at once.

## A picture of a screen

`screenshot` answers a picture of one screen as the app that draws it draws it at the call, as an MCP image beside the screen's row: its computer, kind, whether it is on view, its front card, and the picture's type, size and the time it was taken.
It needs `read` beside `screens`, since a picture shows every word the screen draws, so the front card carries its title as `screens` gives it to a reading service.
A program names the screen by its id, or by the computer or phone it is on, by either of its names in any case as `machine` takes them (`onMachine`), which takes that computer's screen on view, else its newest, in the order `screens` lists them.
The first mate asks the app that draws the screen (`screenPictures`, `src/core/devices/screenPictures.ts`): the window of the computer the screen is on, over that computer's connection, with the window ask `inf:window:picture` and the screen's id (`docs/view.md`, "What the first mate asks of a window"), or at once a window that reports to it directly and is its own viewer.
That app finds the window that said it shows the screen (`WindowScreens.picture`) and takes the frame the window draws after the ask, never an earlier one, with Chromium's own screenshot command, which makes even a hidden window draw (`windowPicture`, `src/main/view/windowPicture.ts`); with the window's developer tools open it takes the frame the window drew last, since those tools hold the page's one debugger.
It scales the picture so its longer side is at most 1,600 pixels (`SCREEN_PICTURE_LONGEST`), and answers a PNG, or a JPEG when the PNG would not fit a message's picture (`TURN_IMAGE_MAX_BYTES`).
A second picture of one window waits for the first, and a page in a browser that the app serves takes none.
With `words` (and the `talk` ability), the same picture goes with them to the first mate as `talk_to_first_mate` sends them, about the card the screen shows, and the answer waits up to `wait_seconds` for its reply the same way.
With `to` as well, a task's key, the words and the picture go to that task's crewmate as `steer_task` sends words instead, and a refused steer is said beside the picture.
A phone takes no picture yet, and a window whose hello lacks the contract change `screen-pictures` is from before it: the first mate refuses either at once in words that name the computer, with no ask sent, and says so when a window asked sends nothing within 10 seconds (`PICTURE_WAIT_MS`).

## Zoom

The `zoom` tool, in the same `screens` ability, reads or sets the zoom of Infinitary's window on one computer, so the captain can tell a program the words are too small to read (`src/core/connector/zoomTool.ts`).
It takes `machine`, the computer's name as `screens` shows it or its own name in any case, and an optional `zoom`: a percent of the Size list (`UI_SIZES`, 80 to 150) or `larger`, `smaller` or `reset`, a step as the size keys take one (`steppedSize`, `src/shared/preferences.ts`).
With no `zoom` it answers the window's zoom and the list; a set answers the new zoom and the one it had as `was`, and a step at either end of the list, or the zoom the window already has, asks nothing.
It reads and makes the catalog's `window-size` change, the one Size in Settings, Appearance and the first mate's `app_change` make, so the whole window grows or shrinks and every card's frame with it, as Size does (`window-size.spec.ts`); the rest of the look stays as that window has it.
The first mate's own computer changes its own Size; another computer that controls it is asked through its window as the first mate asks one, carrying the value read just before (`docs/view.md`, "What the first mate asks of a window"), so a Size the person moved there since is left as it is and the tool says so.
A window not connected, or from before window asks, changes nothing and the tool says so in the window asks' words.
A phone or tablet is refused, since its words follow its own Text Size with no zoom of Infinitary's (`docs/ios.md`, "Text size"), and so is a computer that only runs work, an unknown name and one name that fits two computers; the refusals of a computer that only runs work and of an unknown name list the computers that show a window.

Settings, Integrations, Connected services shows Let programs zoom your windows (`ConnectorZoomRow.tsx`), on until the person turns it off; while it is off, every `zoom` call is refused in words naming it and nothing is read or asked.
`window_run` of the size keys' commands, `size.larger`, `size.smaller` and `size.reset` (`WINDOW_SIZE_COMMANDS`, `src/shared/windowRun.ts`), is refused in the same words while it is off, so the switch stops every program's zoom.
The switch is the home's: `inf:connector:zoom:get` and `inf:connector:zoom:set` read and set it, and `ConnectorStore` keeps it in `connector/connector.json` as `zoomOff: true` only while it is off, so an older build that drops the field leaves it on (`docs/saved-data-compatibility.md`, "A connected program's zoom switch").
Words typed to the first mate can turn it (`connector-zoom` in `wordsSettingsActions.ts`), but never words that came through a connected program (`WORDS_ABOUT_PROGRAMS`), and a panel cannot.
A home from before the switch refuses both requests, and the row stays hidden there (`src/shared/contract-changes/connector-zoom.md`).

## Older sides

A view or phone whose hello lacks `screens` gets no `inf:screens:show` frame and reads every connected service without the `screens` ability, since a new member of a closed set it reads breaks it (`docs/contract.md`, "The version rule").
A first mate that does not list `screens` gets no report: each screen asks before it sends.
An older first mate refuses `show_card`, `screens`, `screenshot` and `zoom` to every service, since it serves none of them.
A first mate that does not list `screen-view` gets reports without `view`, which it would refuse.
A screen whose hello lacks `screen-view` is listed without a view and is asked no size or picture,
so a `show` that names one is refused in words that say its Infinitary is from before it;
the same `show` without them still works there (`src/shared/contract-changes/screen-view.md`).
