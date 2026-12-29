# The captain's typed words run the Settings acts their click runs

FORK-737's approved plan, part 1 (FORK-801): what the captain types or dictates to the first mate carries the authority of their click for the Settings acts, so a person who works by voice need not find a button.
`app_change` takes `from`, which cites the captain's words for an act: `turn`, the id of a card they replied under, `crewmate-tab` or `standing` (the last two with `task`).

What the first mate is now told:

- The `app_change` description says a hands or yours action also runs on cited words, that the host checks the words are the captain's and where they came from, that an action marked readback answers first with host-written words and an id and runs only after a yes typed later, and that `undo true` takes back the latest act on their words.
- `app_state` gives each action an `onCitedWords` fact (`runs`, `opens` its place in the captain's window, or `stays` their click) and `readback` for the acts marked destructive or permanent.
- The line texts of the device, private-site, diagnostics, sharing, purge and panel actions now say that cited words run them instead of saying only the click does.
- `evidence` for `words-act-like-clicks` needs the captain's typed words, like the other own-words actions.

Homes: the citation is the `from` and `task` parameters' and the description's; the per-line reach and readback are `app_state`'s; the refusals are the host's in words.
The host reads none of the words: it checks the cited message is the captain's, its through mark, the switch Your words act like your clicks, and, for words that came through a connected program, every consent kind the click needs.
The fixed context grows by the longer `app_change` description and the three parameters, about 90 tokens, inside the budget (`tests/firstmate-fixed-context.test.ts`).

Served sentences removed or altered (`node scripts/served-sentences.ts`):

1. tool app_change
   - Before: evidence quotes the captain's ask (their message, card choice or schedule), never your own, except a judgment action's reason; project-remove, panel-remove, integration-remove, delete-outside, forge-commit-identity, forge-sign-out, dictation, account-keep-going, account-use-reset, account-use-saved-resets, account-disconnect, custom-connection-file, projects-folder, panel-retry, private-site-remove, secret-end-read need their typed words.
   - After: the same sentence with words-act-like-clicks first in the list of actions that need their typed words.
   - Mark: kept (says all it did, and adds the switch to the own-words list).
