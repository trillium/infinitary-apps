# Screens

The first mate keeps which card each window and phone shows in front, so a program the captain allowed can read it, bring a card to the front of one screen, and see its press drawn where the captain sees the card.
`src/core/devices/screens.ts` keeps the screens, `src/shared/screens.ts` holds their shapes, the connector's `screens` and `show_card` tools read and move them (`docs/connector.md`), and the contract change `screens` carries them to paired devices (`src/shared/contract-changes/screens.md`).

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

The connector's `screens` ability, ticked per service on its connect card like the other abilities, serves two tools.
A service connected before the ability existed gets it once the captain ticks it under that service in Settings, Integrations, and its two tools appear once the program lists its tools again (`docs/connector.md`, "What is kept").
Settings offers that tick only when the home lists the `screens` change, since an older home refuses it (`abilitiesToTick` in `ConnectorsSection.tsx`).
`screens` lists every screen, on view first and then newest, with its computer, kind, whether it is on view, when it last changed and its front card.
A service that also holds `read` gets each front card with its title, version and buttons and questions, which `choose` takes; one without it gets the card's id alone.
Every argument `screens` takes is optional, and with none it answers as above; its description gives each one with a short example.
`machine` keeps the screens on one computer or phone, named as `on` shows it or by its own name, in any case (`deviceNamed`); when none is up there it lists none and its note names where screens are up.
`include` with `card` true gives each front card's whole contents, as `card` reads them with `full`, so one call with `machine` reads what one computer shows; it is refused to a service without `read`.
`screens` takes `after`, the revision it last read, and `wait_seconds` up to 50, and answers as soon as any screen changes after it.
`show_card` names a screen and an open card: the first mate sends `inf:screens:show` with both, the screen it names brings the card to the front (a window leaves Settings and pages its stack there, a phone turns to Home and shows it as a notification's tap does, once it has read the card), and the tool waits up to five seconds for that screen's report and says whether it shows the card.
It answers at once when the screen already shows it, and refuses a screen that is not up and a card that is not open.

## A program's press

When a service presses a card's button with `choose` (the `answer` ability, under the consents it holds), every screen that shows the card first draws the press: the first mate sends `inf:screens:show` with the card and the button, and waits `PRESS_SHOWN_MS`, the 700 ms of the button's one pass (`--dur-slow`), when a screen on view shows it.
A window draws the button with the design skill's program press (`components/core/Button.prompt.md`, "A program's press"); the card's other buttons wait, dimmed, and a click does nothing until the press ends.
The phone draws the same press on the button (`PhoneChoiceStyle`'s `programPress`, its dip a cut under Reduce Motion) and marks it selected for accessibility, and the card's other buttons wait the same way.
After the act the first mate sends the release, so a refused press, or one that left the card open, draws the buttons as they were; a card the press closed has already left.
A press on a card no screen shows is sent at once.

## Older sides

A view or phone whose hello lacks `screens` gets no `inf:screens:show` frame and reads every connected service without the `screens` ability, since a new member of a closed set it reads breaks it (`docs/contract.md`, "The version rule").
A first mate that does not list `screens` gets no report: each screen asks before it sends.
An older first mate refuses `show_card` and `screens` to every service, since it serves neither tool.
