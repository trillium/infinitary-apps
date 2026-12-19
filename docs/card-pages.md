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
Its two buttons are host operations, `open-card-page` and `end-card-page`, whose argument is the page's id; the log page's card uses the first with the argument `log` (`docs/web-view.md`, "The log page").
The same task naming the same ids again revises the note's title and why in place and keeps its page and key.
A card closing redraws the note once, from the card stack's change hook, so the closed marks follow.
A restart keeps each live note, which the stack restores with its other cards, and sweeps the pages once.

Open the page asks the home for the address at the press.
`inf:cards:act` answers with an `open` effect whose target is `card-page` and whose `cardPage.address` is the address; only the pressing view gets it, and the window or phone hands it to that device's browser.
When this device's browser cannot open it, the note comes back to the front with the reason as its alert (`sayOnReturn` in `src/renderer/src/app/cardActions.ts`); while the captain types in the card now shown or reads the conversation, it waits behind with the reason.
The press took the note down and the home's push that raises it again can trail the browser's refusal, so the window reads the cards again before it shows the reason.
When that read brings no note, as when the link to the first mate's computer drops, the note keeps the reason for the next list that holds it and waits behind the card now shown.
`cardActions.test.ts` ("Open the page on a card page's note") owns both orders, the failed read and the note behind an open conversation.
Both phone apps list the change in their hello, which Android's `PhoneSessionTest` and the iPhone's `PhoneCardPagesTests` read, and press both buttons as any card button; one that cannot hand the address on says so in the catalog's words, never with the address.
A connected program presses both on its `app` consent, and its answer names the page without the address (`docs/connector.md`, "Consents").
Until the page's own listener is serving (`CardPages.serveWith`), `gather_cards` is refused with a plain answer, so no note promises a page that cannot open; `serveWith` redraws every live note.
A view that does not list the `card-pages` contract change gets the note with no buttons (`src/shared/contract-changes/card-pages.md`).

## When a page ends

A page ends when every card on it is closed, after 7 days, or at End the page; the sweep runs on the home's ticker and after each change of the stack.
Its note is withdrawn with the reason on the record.

## Keyboard

The note's buttons are card buttons, so they take Tab and the card's keys like any other (`docs/keyboard.md`); the note adds no window command.

## What the key never touches

No tool answer, card body, log, task record or agent context holds the key.
`src/core/cardPages/cardPages.test.ts` reads a gathered page's tool answer and its note for the key, and `src/core/cardPages/homeCardPages.test.ts` reads the stack's broadcasts after a press.
The window opens the address with this device's browser through the app's open-external handler, which logs a refused or failed open without the address.
The reason the window shows on the note is the catalog's own sentence, never the address.
