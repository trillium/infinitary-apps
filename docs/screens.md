# Screens

The first mate keeps which card each window and phone shows in front, and how that screen views the card, so a program the captain allowed can read both, bring a card to the front of one screen, size, scroll and open a picture of it there, and see its press drawn where the captain sees the card.
`src/core/devices/screens.ts` keeps the screens, `src/shared/screens.ts` holds their shapes, the connector's `screens` and `show_card` tools read and move them, its `screenshot` tool takes a picture of one and its `zoom` tool sizes a computer's window ("Zoom" below; `docs/connector.md`), and the contract changes `screens` and `screen-view` carry them to paired devices (`src/shared/contract-changes/`).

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

## How a screen views its card

With the card in front, a screen says how it views it (`cardViewSchema`): `maximized`; `scroll`, how far down the card is, from 0 at its top to 1 at its end in hundredths, or null when the card fits whole; and `open`, what the card opened over the whole screen, or null.
`open` has a `kind` - `picture`, `diagram`, `recording`, `log`, `part` or `file` - and, for a picture or diagram, its `number` and how many the card has (`of`).
`view` is null while no card is in front or the card is not drawn yet, and absent from a screen built before `screen-view`.
A place is said once the card has rested for 250 ms, so one scroll is one word.

- A window reads its shown card's own scroller (`useShownCardView`) and what `CardLayer.tsx` has open over it (`openOverCard`), lent to its screen's report through `shownCardView.ts` from the body's first drawing on the stage; the hook reaches those viewers through `ShownViewers` to follow an ask.
  A file or a sent picture opened from outside the card's body counts through `useOpenOver`.
- A phone's pane reads its face's scroller and what `CardWebHost` has open (`PhoneCardViewing.swift`).
  A file or a sent picture opened from outside the card's body counts through `phoneOverCard`.

`show_card` takes the same three, `maximized`, `scroll` and `picture`, and the frame carries them as `view` (`cardViewAskSchema`); what a program leaves out stays as it is.
The screen follows an ask once it has drawn the card: it closes what the program asked closed, sizes the card, then puts it at the place and keeps it there while its content settles at the new size, then opens the picture.
`picture: null` closes whatever is open over the card, a recording, log, part or file included.
A picture number the card does not have opens nothing: what is open stays, and the tool answers `not yet` with the screen's own view.
A phone opens a picture only once the card stands clear (`uncovered`): what the card or its rows had open is closed and has left first, and under a sheet of the app's own, such as Settings, the picture opens neither then nor later, so the tool answers `not yet`.
A card that fits whole is at every place, so a scroll ask on it is met.
An ask whose card another card replaced, or which no card took within the tool's five seconds, is dropped, so it never moves a card later.

A program's size lasts that visit and is never kept: the window's Keep cards maximized and a device's own kept size (`PhoneCardMaximized`) stay as the person left them, and the next card opens at the person's size.
On an iPhone or an upright iPad, whose card has no size control, a maximized card takes the message box's room, the pager stays, and the card carries Restore card until it is restored or leaves.
Asking a phone for the message box, from its widget or with a draft, ends a program's maximized size; a program's restore stays, or an iPad's own kept size would take the box's room again.

## A picture's number

A card's pictures are numbered from 1 in the order its body draws them, each `<img>` a press opens and each diagram (`numberedPictures` in `src/shared/plugins/framePictureScript.ts`), so a program counts them in the body it reads.
A demo's poster, a picture inside a control and the other theme's copy have no number, since no press opens them.
The viewer opens on the same set a press on that picture opens, and stepping inside it moves the number.
The host asks a body for one with the bridge's `picture` message and the body answers `picture-set`; a body that does not open pictures answers none.

## The switch

Settings, Integrations has **Let programs see and guide your screens** at the top of Connected services, on until the person turns it off.
It is the home's, so it holds for every window and phone and every connected service at once, beside the per-service `screens` ability.
Off, `screens`, `show_card` and `screenshot` are refused with the setting's name, at once and for every service; nothing is asked of any screen.
It does not reach the window's commands, which are an ability of their own: a service ticked for `commands` still runs `cards.go-to` or `cards.maximize` through `window_run`, and the setting's note says so.
`zoom` has a switch of its own ("Zoom" below), and this one leaves it alone.
The first mate turns it on the person's own typed words (`connector-screens`, `primitives/app-actions.md`, "Your words"), never on words that came through a connected program.
Screens keep reporting, so turning it on again needs no restart, and a `choose` press is still drawn on them, since that shows the person what a program pressed.
It is kept as `screensOff` in `connector/connector.json`, written only when it is off (`docs/saved-data-compatibility.md`, "The switch over the screens"); `inf:connector:screens:get` and `set` read and set it, and a window shows it only when the home lists `screen-view`.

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
With a view in the ask it waits for the screen to view the card that way, and the answer carries the view the screen said last.
It answers at once when the screen already shows the card as asked, and refuses a screen that is not up and a card that is not open.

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
A screen whose hello lacks `screen-view` is listed without a view and gets no frame that carries one: a program that asks it for a size, a place or a picture is refused, told the computer to update, and can still bring a card to its front.
