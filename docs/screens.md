# Screens

The first mate keeps which card each window and phone shows in front, so a program the captain allowed can read it, bring a card to the front of one screen, and see its press drawn where the captain sees the card.
`src/core/devices/screens.ts` keeps the screens, `src/shared/screens.ts` holds their shapes, the connector's `screens` and `show_card` tools read and move them, its `screenshot` tool takes a picture of one and its `zoom` tool sizes a computer's window ("Zoom" below; `docs/connector.md`), and the contract change `screens` carries them to paired devices (`src/shared/contract-changes/screens.md`).

## Reading the screens

A screen is one desktop window, on the first mate's own computer or on a computer that controls it, or one iPhone or iPad app.
Each one names itself with an id it keeps across its reloads (a window's session storage; the phone's saved screen id, `PhoneScreens.savedScreen`) and reports `inf:screens:shown`: that id, the open card its stack shows in front or none, and whether it is on view (a window in front and not hidden, the phone app in the foreground).
A window reports none while Settings, the card list at rest, the conversation, a task's record, a past card or a browser is in front; a phone reports none while Tasks, Activity or Panels shows in Home's place, a task's record stands over Home, or Home shows a past card or a panel's own card.
It reports when that changes, at each welcome, and once its stack has loaded, and only to a first mate whose welcome lists `screens` (a window reads `ThisMac.screens` or the healthcheck's changes); an unchanged view sends nothing.
`inf:screens:shown` is a viewer channel: the dispatcher answers it with the asking connection or window, and the record drops every screen of a connection when it goes (`BrowserViewer.onGone`), so a phone out of reach leaves the list without a goodbye.
Every window and web page of one app shares that app's one connection to a first mate, so the app says each window's goodbye for it (`WindowScreens`, `src/main/view/windowScreens.ts`): when the window closes, loads another page, or starts over on another first mate, it sends `inf:screens:shown` with `closed` over the connection the window reported on, which a switch keeps open in the background, and the record drops that screen if that connection still holds it.
A window of the app that runs the first mate itself reaches it over the local door's one connection like any other (`LocalWindow`; `docs/view.md`, "The window on the first mate's own computer"), so the app says its goodbye as well.
Only a window that asks its first mate directly, when the door does not open, is its own viewer: the app says it is gone once per page, and the record drops that page's screens then.
A connection keeps at most 8 screens, which bounds one whose windows went without a goodbye.
The record names each screen's computer from the paired device the connection is, or the first mate's own computer for its own windows, and marks phones by the device's system.

## What a program does with them

The connector's `screens` ability, ticked per service on its connect card like the other abilities, serves four tools: `screens` and `show_card` here, `screenshot` ("A picture of a screen" below) and `zoom` ("Zoom" below).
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
`show_card` names a screen and an open card: the first mate sends `inf:screens:show` with both, the screen it names brings the card to the front (a window leaves Settings and pages its stack there, a phone turns to Home and shows it as a notification's tap does, once it has read the card), and the tool waits up to five seconds for that screen's report and says whether it shows the card.
It answers at once when the screen already shows it, and refuses a screen that is not up and a card that is not open.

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

## Reading a head's state

The first mate's `app_state` read `screens` answers what each head runs and shows, so it can debug the exact head the captain has in front of them (`inf:screens:state`, `src/core/devices/screenStates.ts`).
A head is one desktop window, one page the web view serves, or one phone app; a row's `kind` says which.
A bare read answers at once from what the home holds: first the home's own build (its version, commit, and whether it is a release or a run from source), then one row for each head with its computer or phone, whether it is live or out of reach and since when it has been, the app version and commit its hello said, whether that is the home's build (`compareBuilds`), the card it draws in front by id and title, whether it is on view, when it last said what it shows, and whether it can be asked for more.
The window or web page on the first mate's own computer connects through the local door.
Only one beside a first mate a command started is its own process and carries its own build and the changes it lists in its hello, which the row reads; one in the home's own process lists its changes but no build and reads as the home's build.
A beside window's hello names a commit but no app version, so its row is the home's build only when that commit is the home's, and says nothing of it when the home names none.
A window's hello carries its `build` as a work computer's does (`ViewBackend` and `LocalWindow` pass HomeLink's `build`), and a hello that said none reads as not said; a paired computer or phone with no live connection is listed out of reach.
A read that names `screen`, a screen id from the bare read or the words a window run names a screen by (`resolveScreen`), also asks that head for its own state with the window ask `inf:window:screen-state`, waiting 10 seconds (`SCREEN_STATE_WAIT_MS`), behind the contract change `screen-state`.
The window's page answers what only it knows (`readPageState`, `src/renderer/src/app/screenState.ts`): its size, whether it is focused or hidden, its theme, the interaction trail's window state, the kind and id of the entry in front, the task record and tab open, whether the conversation shows, the side panels and sheet open, and how its link to the first mate stands.
The app around the page adds its build (version, commit, release or source, the uncommitted files of a source run, the commit the page's own code was built from, Electron and the system), the window's frame, and the last 20 errors since the app started: the trail's error records, or for a web page the error lines the web view kept from that page alone, found by the page's own log id, cut and redacted with `redactLogText`, with the home folder written as `~` (`windowStateRuns`, `src/main/windowState.ts`).
It answers ids and kinds only: never a card's body, words typed, or a secret.
The task is named by its key, or by its id until the board is read.
A head whose hello lists no `screen-state` is never asked (a connected computer that reports no screen gets the older-app note only when its hello lists none, else the note says no window of it is open), and a phone answers none yet; each gets its bare row and the reason in `note`.
A head that sends nothing in time, answers in a way the home does not read, or whose connection dropped gets its row and the reason too.
A computer's window is asked, not one window among several of the same app: when another page answers, the read says which.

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
