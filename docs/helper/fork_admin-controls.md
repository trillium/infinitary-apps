# Admin controls for a connected program

A connected program holding `adminControls` changes Infinitary's settings itself, on the captain's words, without asking the first mate.
Fork only.

## Turning it on

Set `"adminControls": true` on the program's service in `connector/connector.json`.
No card, tick or Settings row gives it, and no program holds it by default.
A grant belongs to a name, so every client that connects under that name holds it (`docs/connector.md`, "An admin program").

## What it is served

- `app_state`: every action `app_change` can run, and one action's line, value and current value.
- `app_change`: one action, its value and the captain's words.
  It runs under the action catalog's rules as words that came through that program, and needs the consents those words need (`wordsConsentKinds`).
  A destructive action answers `confirm` and runs only on a second call with the same value and that id.
- `move_sign_in`: a saved Claude setup token moves to a paired computer that lists the same account, on the orders a saved token is already tried with (`docs/claude-client.md`).
  No answer, record or log holds the value.
  A browser sign-in does not move.
  Each try writes a line in `connector/admin-record.jsonl`.
- `add_connection`: a custom API connection is checked and saved on the captain's words, on the `account` consent (`docs/helper/fork_account-commands.md`, "A connected program").

## What it never runs

- Anything that changes what programs may do, its own included, and the words-act-like-clicks switch.
- A card's own buttons (`choose` presses those), a merge's card, a panel's consent and recovery.
- A sign-in, key, secret or joining link through `app_change`: those open in Infinitary's window, where the captain finishes them.
  `add_connection` is the one tool that adds a connection, and it takes no key: a server's key is read from the file the captain filed under that server's host name in the `connection-keys` folder.
- A project change, which goes through the first mate.

## What the program's word is worth

The host cannot check that the words are the captain's: the program passes them.
The second call on a destructive action is made by the same program, so it guards against a slip and not against a program that means to run it.
