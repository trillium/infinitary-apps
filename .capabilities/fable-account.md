# Keep Fable on one Claude account and swap it each week

- Status: kept (compared with upstream main b358959f8 and release v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/shared/fableAccount.ts` `src/core/routing/fableAccount.ts` `src/shared/contract-changes/fable-account.md`

## What

With two Claude logins or more, one login serves only Fable and the others serve every other Claude model, until the Fable login's own Fable allowance is spent, when it serves the others too. A clock step chooses the first Fable login, the one with the most Fable allowance left, and moves Fable to the next login once a week, saying each move in the feed. The account pick reads the rule beside Use on on every computer, so a Fable task binds the Fable login and a build on another model binds the others, and a task the rule leaves no account for waits, saying the Fable account holds it; a switch card offers each waiting task only an account the rule allows. Settings, Intelligence, Subscriptions holds the Fable account row (a switch, on by default, the login that serves Fable and when it moves, a Serves Fable select and Swap now), and the first mate reaches it as the asked action `fable-account`.

## Why

The captain plans on Fable and builds on other models with two Claude subscriptions. Fable has its own weekly allowance, so keeping Fable on one login for a week and the builds on the other spends one login's Fable allowance at a time, and swapping each week gives the other login its turn. Upstream's pick spreads every model across every Claude account by allowance left.

## Where it lives

src/shared/fableAccount.ts (setting, rule, weekly step), src/core/routing/fableAccount.ts (logins across computers `AccountLogins`, every computer's Claude logins and readings, the home's among them, as `claudeAccounts` over `FableFacts`, the account pick's rule `fableAllowsOn`, `fableAllowsTaskOn` and `fableSpentOn`, the clock step and the change), src/core/routing (accountRouter.ts one-line `fableAllows` and `fableAllowsTask`, `servesRules`, `fableHolds`, `roomElsewhere`, `candidatesFor`, `crewAccount`; computerPool.ts `PoolChoice.servesModel`; router.ts `useWhenCause` fable and `RoutingPool.fableRuled`; homeRouting.ts), src/core/computers/accountChoice.ts (`ReportedAccounts.logins`, `limitsThere`), src/core/accounts/claudeAccountCards.ts (`switchOffer` per waiting task), src/shared/placement.ts (`placeFableAccountWait`), src/core/storage/settingsStore.ts (`fableAccount`), src/shared/channels/signIns.ts (`inf:accounts:fable`, `inf:accounts:fable:read`), src/shared/accountUseWhenActions.ts (`fable-account`), src/renderer/src/settings/FableAccountRow.tsx, docs/use-when.md ("The Fable account"), scripts/second-copies-ledger.ts (the slice for `fableSpentOn`'s read of the selector's own allowance option, which stands as owns)

## Checked against upstream

Upstream main b358959f8 and release v0.8.20 205dcebba name Fable in routing only as a model (model slots, held readings and placement tests); their account pick (src/core/routing/accountRouter.ts, which v0.8.20 builds from each computer's account facts) has no rule that keeps a model on one login, and neither has a `fable-account` setting.

## For the merge

Keep. The rule rides the account pick's Use on filter in `candidatesFor` and its rules in `servesRules`, so a merge that reworks those methods carries the `fableAllows` filter onto upstream's versions. The fork's slice for src/core/routing/fableAccount.ts in scripts/second-copies-ledger.ts stands on its own: upstream's accounts-shape part removes only its own slices when it lands, so a merge that changes the selector's allowance option moves `fableSpentOn` to what replaces it and keeps or drops that slice to match.
