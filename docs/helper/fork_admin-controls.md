# Admin controls for a connected program

A connected program holding `adminControls` changes Infinitary's settings itself, on the captain's words, without asking the first mate.
Fork only.

## Turning it on

Set `"adminControls": true` on the program's service in `connector/connector.json`.
No card, tick or Settings row gives it, and no program holds it by default.
A grant belongs to a name, so every client that connects under that name holds it (`docs/connector.md`, "An admin program").

## What it is served

- `app_state`:
  every action `app_change` can run,
  by area,
  and this program's changes that wait for the captain;
  one action's line,
  value and current value;
  or,
  with `ask`,
  how a change the captain was asked about ended.
- `app_change`: one action, its value and the captain's words.
  A catalog action runs under the action catalog's rules as words that came through that program, and needs the consents those words need (`wordsConsentKinds`).
  A destructive catalog action answers `confirm` and runs only on a second call with the same value and that id.
  A project change runs as the captain's words about a project do (`ProjectChanges.request`), and a change of where a project lives waits on the app's exact-change card.
- `give_secret`: a secret the captain already keeps in Secrets is handed to a place that needs a key, by its reference ("No secret passes through a program").
- `move_sign_in`: a saved Claude setup token moves to a paired computer that lists the same account, on the orders a saved token is already tried with (`docs/claude-client.md`).
  No answer, record or log holds the value.
  A browser sign-in does not move.
  Each try writes a line in `connector/admin-record.jsonl`.
- `add_connection`: a custom API connection is checked and saved on the captain's words, on the `account` consent (`docs/helper/fork_account-commands.md`, "A connected program").

## The settings outside the catalog

The action catalog leaves some settings to the captain's own click: a switch whose turning on is an agreement, a removal with no way back, and the settings a window's own program keeps.
An admin program reaches each of them as an act of `ADMIN_ACTS` (`src/core/connector/fork_adminActs.ts`), listed by `app_state` beside the catalog's lines and run by `app_change` on the `app` consent.
An act holds what the catalog's line holds: what it does, the value it takes, its current value and the request it sends.
It sends the request Settings sends, as the captain, so the handler applies the rules it applies to their click.
No act is named as a catalog line is, and `app_state` says `consent` for the ones that ask.

| Area | Acts |
| --- | --- |
| voice | `voice-service`, `live-voice-model`, `live-voice-off` |
| intelligence | `persistent-reasoning`, `decision-egress`, `decision-use-on` |
| keyboard | `keys`, `overlay-key` |
| appearance | `private-details` |
| projects | `runbook-apply`, `project-panel-apply`, `project-panel-set`, `panel-allow` |
| panels | `remove-panel` |
| secrets | `secret-cancel-use`, `secret-end-allowance`, `secret-rule-remove`, `secret-always`, `secret-forget` |
| sharing | `card-link-create`, `card-link-update`, `card-link-end`, `card-link-show-decision`, `card-link-note-remove` |
| browser | `website-sign-in-remove`, `website-sign-ins-remove-all` |
| web-view | `web-view` |
| accounts | `install-client`, `device-sign-out` |
| app | `app-quit`, `command-stop`, `command-restart`, `first-mate-leave`, `first-mate-show` |

`live-voice-off`, `persistent-reasoning`, `keys` and `overlay-key` run at once; every other act asks the captain first.

## The captain's consent

A change that needs consent changes nothing when the program calls:
`app_change` answers `asked` with an ask's id,
and the app puts its own card in front of the captain (`AdminAsks`,
`src/core/connector/fork_adminAsks.ts`).
The card names the program, the setting, each value asked and the words the program says the captain gave.
Allow runs the change once, as the captain's own; Not now changes nothing.
`app_state` with the ask's id answers `waiting`, `running`, `done` with the change's answer, `failed` with why, or `declined`.

- No program presses that card: its buttons need the person, as a setting's card does (`windowOnlyReason`), and `choose` is refused whatever the program holds.
  A call's voice does not press it either (`clickOnlyForVoice`).
- The catalog's lines about what programs may do, and the words-act-like-clicks switch, ask the same way, so a program widens no program's place, its own included, without the captain's press.
- The value's shape is checked before the card goes up, and so is a catalog line's own refusal and the voice service's address, so the card asks about no change those would refuse.
  A refusal the setting's own request gives after the press is kept on the ask, which reads `failed` with its words.
- The same change asked again while its card waits is the same ask.
  A program holds ten waiting asks at most.
- Asks are kept in `connector/admin-asks.json`, so a card pressed after a restart still runs its change; one that was running when the app stopped reads `failed`, since its outcome is unknown.
- Removing the program takes its waiting cards down.
- Each ask and its ending writes a line in `connector/admin-record.jsonl` and, once answered, in Activity.

The card is the fork's own beside the catalog's setting cards (`primitives/app-actions.md`, "A card whose press changes the setting"), which the first mate proposes for four lines of the catalog.

## The window's own program

A window keeps some settings in its own program: the keyboard shortcuts, the card overlay's key, Show private details, and which first mate it shows.
Quit, and stopping or restarting the command, are that program's too.
The core asks a window for one of these as a second word of the window open ask (`hostActOn` in `src/core/windowRunChannels.ts`,
`HOST_ACTS` in `src/shared/fork_hostActs.ts`,
declared in `src/shared/channels/fork_ownWindow.ts`),
and the window answers through the same API its own Settings uses (`src/renderer/src/app/fork_windowOpens.ts`).
The act's `computer` names a computer whose window controls this first mate; without it the window on the first mate's own computer is asked.
Only a window that lists the `admin-host-acts` contract change is asked, so an older window is refused in words and runs nothing.
With no window open, Show private details is set in the saved appearance instead.

## No secret passes through a program

- `give_secret` takes a secret's reference and a place: a decision model, a web search service, the usage report's connection, live voice, or a connection's variable.
  It needs the `app` and `secrets` consents, the captain approves it on Secrets' own card, and no answer carries a value (`docs/secrets.md`).
  Its input has no field for a value.
- A sign-in, key or joining link asked through `app_change` answers `opened`: its place opens in Infinitary's window, where the captain finishes it.
  `add_connection` takes no key: a server's key is read from the file the captain filed under that server's host name in the `connection-keys` folder.
- `secret-forget` passes Secrets' own confirmation inside the host; its answer holds the list of what is kept and never that pass.
- `web-view` answers the switch, its reach and its addresses, and never a link, since a link carries the token that opens the page.

## What stays a card's own button

- A card's own buttons, a merge's card and a panel's consent: `choose` presses those, on the consents each asks for.
- Recovery, which needs the person at the computer.
- The first mate's screen moves,
  `screen-show` and `screen-scroll`:
  a program moves a screen with `show` and `scroll`,
  which check what it may see and who pinned it,
  and its move is never recorded as the first mate's.
- A catalog line that only tells the first mate which tool does a thing and changes nothing: `app_state` lists the act that does.

## What the program's word is worth

The host cannot check that the words are the captain's: the program passes them.
The second call on a destructive catalog action is made by the same program, so it guards against a slip and not against a program that means to run it.
The consent card is the guard against that program: its press is the captain's alone.
