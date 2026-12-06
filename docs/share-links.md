# Share links

A share link is a read-only web page that shows one project, or cards the captain picked, to someone outside the app.
The captain makes each link on the app's own share card, names whom it is for, and ends it at once with Remove.
Nothing an outside person does on the page reaches the app: the page has no buttons, runs no script and asks for nothing.

## Making a link

Three ways put up the share card, and none of them makes a link:

- Share this project by a link, in command search, for the project the top bar focuses (`share.project`).
- Share this card by a link, in command search, for the shown card, open or closed (`share.card`).
- The first mate's `share-link` line in `app_change`, when the captain asks it to share a project or some cards (`docs/orchestrator-contract.md`).
  It proposes, as `project-setup` does: it checks the project's key or the card ids, changes nothing and answers that the card is up.

`ShareLinks.propose` (`src/core/shares/shareLinks.ts`) checks the proposal against the stores and raises the host's share card, one per scope (`app-share-<digest>`), so a second proposal for the same project or cards revises the card in place.
The card lists exactly what the link would show: the project by name and key, or the titles of up to twelve picked cards and how many more.
It says what is never shown and asks three things: who the link is for (a required name), what each card shows, and how long the link lasts.

Only the captain's Create link click on that card makes a link (host op `create-share-link`, `src/core/orchestrator/hostOps.ts`).
The card action refuses the op from anywhere else (`cardActions.ts`): from a card body's frame, from a card any agent wrote, and from the captain's command, `infinitary-axi`, whose press would make a link the captain never read.
A window or a phone may press it, since each shows the card whole.
Not now (`decline-share-link`) makes nothing.
After Create link the window lands on Settings → General → Sharing with the new link's Copy link focused; on a computer that controls the first mate's, which draws no Copy link, the list itself takes focus.

A view whose hello does not list the `share-links` contract change gets the card with neither button (`src/shared/contract-changes/share-links.md`); the phone reads a host op as text and always gets both.

## What a link shows

A link's scope is fixed when it is made: one project, or a list of card ids.
What it shows of that scope is read from the task and card stores on every request, so a project link shows new tasks and cards as they come, and a picked card shows its newest words.
Since anyone holding a link may reload it at will, a list (the front page and a task's page) reads only each task's and card's row facts: its title, author, state and time (`TaskStore.head`, `CardStore.headsForTask`).
A card's body is read only for that card's own page, its body and its pictures, after its row says the link shows it.

- A project link lists every task of the project, most recently changed first, with each task's state and its cards.
  A task moved to another project leaves the link.
- A picked-cards link lists only those cards, grouped under their tasks; no other card of those tasks is shown.
- The app's own notices (cards the host writes about this computer, its accounts and its settings) are never shown: a project link leaves them out, a proposal naming one is refused, and Share this card refuses one shown in the window, open or closed.

What each card shows is the link's depth, chosen on the share card:

| Depth | Shows |
| --- | --- |
| `thread` (the default) | The card's words, figures and pictures, its thread, and its task's reports |
| `card` | The card's words, figures and pictures |
| `titles` | Task and card titles and states only; no card page opens |

## The page

The listener (`src/core/shares/shareServer.ts`) answers only paths under `/s/<key>/`, each relative to it, so the same page works behind any proxy:

| Path | Answers |
| --- | --- |
| `/s/<key>/` | The link's front page: the project's tasks, or the picked cards |
| `t/<task id>` | One task: its cards and, at depth `thread`, its reports |
| `c/<card id>` | One card: its title, state and time, its body in a frame and, at depth `thread`, its thread |
| `b/<card id>` | The card's body as its own document |
| `p/<card id>/<picture>` | A verified card picture the body names |

Every other request answers the same 404, whether the key was never made, was removed, has ended or is malformed, and whether the task, card or picture lies outside the link.
Only GET and HEAD are answered.
Nothing logs a request, so a key reaches no log.

The documents (`src/core/shares/sharePage.ts`) are plain markup built from the stores' facts, every word the app's own or escaped, in the language of the computer the app runs on.
A card's body renders as resting markup: the page frames it with a `sandbox` attribute holding no tokens, and the body's own response carries `SHARE_BODY_CSP`, whose `default-src 'none'` and `sandbox` keep any script in it from running even when it is opened by itself (`docs/live-prototype-security.md`, "Share links").
A body's buttons are hidden and its fields are still, since the frame runs no script and submits no form.
A frame cannot grow to fit its body without a script, so the card page guesses its starting height from the body, and the reader drags the frame's corner for more or opens the card by itself.
Its pictures are served only when the body names them, from the crewmate's verified picture folder.

## How long it lasts

A link lasts until the captain removes it, or ends after one day, seven days or 30 days, as the share card's last question says.
An ended link answers 404 and stays in the list, marked ended, until removed.
Remove ends a link at once: the store forgets its key, and its address no longer opens.
The listener checks whether any kept link can still open when the app starts and at each Create link, Copy link and Remove, and stops when none can; a link that reaches its end between those moments answers 404 while the listener runs.

## Links you shared

Settings → General → Sharing lists every link, newest first (`src/renderer/src/settings/ShareLinksSection.tsx`): whom it is for, what it shows, its depth, when it ends, and how often its front page was opened and when last.
Copy link asks the home for the address only when pressed (`inf:shares:link`) and writes it to the clipboard; the list itself never holds a key.
A copy that fails, such as for a link removed elsewhere while Settings stayed open, says "Could not copy the link." and reads the list again.
On a computer that controls the first mate's, the list draws no Copy link and says to copy the link on the first mate's computer, since the address opens only there ("Where it listens").
Remove ends the link (`inf:shares:remove`).
The first mate reads the same list as `share-remove`'s current value and can end a link by its id when the captain asks; no read it has carries a key.

## Where it listens

The listener listens on loopback only, at port 47625, or at a port the system picks when another program holds that one, while a kept link can still open ("How long it lasts" says when it checks).
Copy link's address names the port it took, so a link opens on the computer where the first mate lives.
Reaching it from another computer is a separate step in front of the listener, such as a proxy the captain runs; nothing in the app opens it to a network.
`inf:shares:link` stays on the first mate's computer, since its address is that computer's own.

## Saved data

The links are kept in `shares/shares.json` under the app's data folder, a 0600 file in a 0700 folder, whose one writer is `ShareStore` (`src/core/shares/shareStore.ts`).
Each link keeps its id, a 32-byte random key, its scope, whom it is for, its depth, when it was made and ends, and its open count.
A supplied key is matched by its digest against every kept link in constant time.

## Tests

- `src/core/shares/shareServer.test.ts`: scope, depth, the one 404, headers, pictures, ends and opens, and lists that read no card's body.
- `src/core/shares/shareLinks.test.ts`: proposals, the share card and what Create link keeps.
- `src/core/connection/taskAllow.test.ts`: older views get the share card without its buttons.
- `src/core/orchestrator/cardActions.share.test.ts`: only the captain's Create link click in a window makes a link; the same click from the captain's command or a body, and Not now, make none.
- `src/shared/plugins/containment.test.ts`: the page's and a body's policies load no script and nothing outside the link, and a body's sandbox has no token.
- `src/renderer/src/settings/ShareLinksSection.test.tsx`: a computer that controls the first mate's draws no Copy link and says where to copy it.
- `src/renderer/src/app/commandRefusals.test.ts`: Share this card refuses one of the app's own notices, open or closed.
- `tests/e2e/share-links.spec.ts`: the journey by keys: Share this project and Share this card, Create link and Not now, Copy link, the page in an outside browser with no script running and nothing loaded outside the link, new cards appearing, opens, Remove, a Copy link that fails, and Share this card refused on a closed notice.
