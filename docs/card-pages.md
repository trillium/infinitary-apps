# Card pages

An agent gathers a few cards for the captain onto one page, so a review is a curated short set and not the whole stack.
The agent names card ids; the home keeps the page and shows the captain a note.
`src/shared/cardPages.ts` holds the shapes, `src/core/cardPages/` the store, the note and the lifecycle.

## The tool

`gather_cards` is served to the first mate and every crewmate, and is the `gather` verb of the crew's `card` command (`src/core/axi/appToolRegistry.ts`).
It takes 1 to 12 card ids, a title of at most 64 characters and an optional one-line why of at most 200.
A computer that runs work sends it home as `inf:work:gather-cards` (`src/shared/workTools.ts`); a home without it leaves the tool unserved there.
`CardStore.look` answers each id: an id the store never held is refused by name, a closed card stays on the page read-only, and a call whose every id is unknown or closed makes no page.
The answer holds the page's id and the kept and refused ids, never the page's address or key.

## The store

`CardPageStore` is the one writer of `card-pages.json` in the data folder, mode 0600, written through a temporary file and a rename.
Each page keeps its id (`pg-` and 12 hex digits), title, why, card ids, asking task (a task id, or `firstmate`), made and ended times, and a 192-bit key in base64url.
`list`, `live` and `get` return pages without the key; `addressKey` is the one way a key leaves the store, to `CardPages.open`.
Ending a page deletes its key, so an address that was shared stays dead.

## The note

`CardPages` raises one host note per page, `card-page-<page id>`, listing the card titles with a closed mark beside each closed card.
Its two buttons are host operations, `open-card-page` and `end-card-page`, whose argument is the page's id.
The same task naming the same ids again revises the note's title and why in place and keeps its page and key.
A card closing redraws the note once, from the card stack's change hook, so the closed marks follow.
A restart keeps each live note, which the stack restores with its other cards, and sweeps the pages once.

Open the page asks the home for the address at the press.
`inf:cards:act` answers with an `open` effect whose target is `card-page` and whose `cardPage.address` is the address; only the pressing view gets it, and the window or phone hands it to that device's browser.
Both phone apps list the change in their hello, which Android's `PhoneSessionTest` and the iPhone's `PhoneCardPagesTests` read, and press both buttons as any card button; one that cannot hand the address on says so in the catalog's words, never with the address.
Both operations are the window's alone for a connected program (`src/core/connector/grants.ts`).
Until the page's listener is given to `CardPages.serveWith`, as the core does once it has bound its requests, `gather_cards` is refused with a plain answer, so no note promises a page that cannot open.
At most 8 pages are up at once; a ninth is refused with how a page ends.
A view that does not list the `card-pages` contract change gets the note with no buttons (`src/shared/contract-changes/card-pages.md`).

## The page

`CardPageServer` listens on loopback and this computer's tailnet addresses, port 47627 or a free one when that is taken, and only while a page is up.
It shares no listener with a client's answer page, and uses the web view's checks on the peer, `Host` and `Origin` (`src/core/connection/webDoor.ts`).
The address is `http://<tailnet address>:<port>/c/<page id>#key=<key>`; a browser never sends the fragment, the page keeps the key in its tab's session storage and sends it in a header with each request.
A wrong key, an ended page and a card outside the page all answer the same 404.

Each card draws whole in the frame a client's answer page uses (`docs/connector.md`), with its pictures inline, and below it what a client never sees: risk, the steps only the captain can do, files, the thread and a Reply field.
The merge strip is part of the card's body, so it draws as the window draws it.
Recordings and sounds do not play; their poster stands in.
A press sends what the window's footer sends (`windowAnswers.ts`) through `inf:cards:act` with the card's offer and lifecycle, recorded `through` `page` and read From the card page, so every check the window's click meets still runs.
The default button waits for the required questions, as in the window.
A card that changed refuses the press and offers Reload, and a closed card shows how it ended.
Choices are plain buttons in the window's order and send only when pressed, so Enter in a field decides nothing; what was picked or typed stays through a redraw of the same version of a card, and a press the app refuses by throwing shows its reason.
A button that opens a screen of the app records the press, tells the captain to open that screen in Infinitary, and links into the web view while it is on (`docs/web-view.md`); that link carries the web view's token.

A secret is never approved, kept or brought in from the page: those buttons become Send to your phone, which brings the card to the front of a phone enrolled to approve (`docs/secrets.md`), and a card that enrolls a phone for approvals is sent to the phone as well, so its Not now is pressed in the window or on the phone.
The phone is found by the paired device the approval key was enrolled for, so renaming it changes nothing.

When this computer has no tailnet address, only loopback listens, and Open the page pressed from a phone or another computer is refused with words that the page opens only on the computer the app runs on.
A press or reply from another device's browser is recorded with no place for the captain; one from this computer counts as the captain being here (`docs/devices.md`, "Where the captain is").

## When a page ends

A page ends when every card on it is closed, after 7 days, or at End the page; the sweep runs on the home's ticker and after each change of the stack.
Its note is withdrawn with the reason on the record.

## Keyboard

The note's buttons are card buttons, so they take Tab and the card's keys like any other (`docs/keyboard.md`); the note adds no window command.

## What the key never touches

No tool answer, card body, log, task record or agent context holds the key.
`src/core/cardPages/cardPages.test.ts` reads a gathered page's tool answer and its note for the key, and `src/core/cardPages/homeCardPages.test.ts` reads the stack's broadcasts after a press.
The window opens the address with this device's browser through the app's open-external handler, which logs a refused or failed open without the address and tells the person in words when the address is not one it opens.
