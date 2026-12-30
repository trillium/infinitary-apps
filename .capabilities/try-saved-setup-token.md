# Try a saved Claude setup token before the sign-in card

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `61dcaa61d` `80c9cbcda`
- Upstream change: none

## What

When a computer's Claude sign-in for an account is refused or still missing, and the app has already saved a setup token for that login, the home tries each saved token before raising "Sign in to … once more" (`SavedSetupTokenTries`). A token in the home's folder is placed there, or sent once in a secret order to the computer that needs it. A token saved on another computer is read the same way and then placed. The card is raised only when every saved token is refused. The token is never printed or logged. A try that does not join its file to the account removes that file again, and a file the person already has is never replaced. A computer that adopts no token files, or does not list the change, is never sent or read from. A switch in Settings, Intelligence (Try a saved setup token before asking to sign in) turns it off; it ships on, and off the card is raised as before.

## Why

The once-more card's default is Sign in. A saved setup token was already the choice taken on that card, so the app now tries it before asking.

## Where it lives

src/core/accounts/fork_savedSetupTokenFirst.ts, the hooks in claudeAccountCards.ts, claudeAccountCardsHost.ts, homeAccountCards.ts, homeClaudeCards.ts and src/core/services.ts, the orders in src/shared/signIns.ts and src/core/helper/signIns.ts, src/core/devices/deviceSignIns.ts, src/shared/contract-changes/try-saved-setup-token.md, docs/claude-client.md and docs/helper.md. The switch: src/renderer/src/settings/fork_SavedTokenFirstRow.tsx, src/shared/fork_savedTokenFirstActions.ts and src/core/storage/settingsStore.ts (key `saved-token-first`).

## Checked against upstream

Upstream has no setup-token folder and no once-more card button for one (see claude-setup-token-pool.md).

## For the merge

Keep, with the pool's entry. Through a conflict in the sign-in orders, keep upstream's orders and these two beside them.
