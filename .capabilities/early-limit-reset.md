# Restart the work a limit stopped when it resets early

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `ec2b22282` `b41b31650`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/quota/earlyReset.ts` `src/core/quota/earlyReset.test.ts` `src/core/quota/earlyReset.home.test.ts` `src/shared/earlyResetActions.ts` `src/shared/contract-changes/early-limit-reset.md` `src/renderer/src/settings/EarlyResetRow.tsx` `tests/helpers/earlyResetCases.ts` `tests/e2e/early-limit-reset.spec.ts` `release-notes/changes/early-limit-reset.json`

## What

When a reading of a Claude login shows room again, every account of that login still held for its spent limit is let go before the reset the refusal named, on the home and on each computer that runs work, and the tasks it stopped go on by themselves. Two accounts are one login by the ids their rows carry (`AccountView.loginIds`), else by email. A switch in Settings, Intelligence (Restart work when a limit resets early) turns it off; it ships on.

## Why

A setup-token account's only readings are its own turns. Held for its limit it runs none, so a limit Claude reset days early kept its tasks stopped while the same login read 98% left on another account.

## Where it lives

src/core/quota/earlyReset.ts (the rule), called at each new reading in src/core/accounts/homeAccountUpkeep.ts.

Ending the hold: src/core/pi/accountVault.ts (`endSpentHold`), src/core/quota/homeQuota.ts, src/core/helper/accounts.ts, src/core/helper/signIns.ts, src/core/devices/deviceSignIns.ts, src/core/computers (`limit-reset`, `AccountNow.spentHold`, `AccountNow.loginIds`), src/shared/signIns.ts (`inf:sign-ins:limit-reset`).

The login's ids on an account row: src/core/claude/tokenLogin.ts (`loginIdsOf`), src/core/claude/claudeAuth.ts, src/core/accounts (`identity.loginIds`), src/core/pi/setupTokenAccounts.ts (`rowFacts`), src/core/pi/accountVault.ts (`loginIdsSync`), src/shared/accounts.ts.

The switch: src/renderer/src/settings/EarlyResetRow.tsx, src/shared/earlyResetActions.ts, src/core/storage/settingsStore.ts (key `early-reset`) and the settings channel files beside the other switches.

docs/quota.md ("A limit that resets early"), docs-site subscriptions-and-quota.

## Checked against upstream

Upstream v0.8.20 has no setup-token accounts, and an account it reads itself ends its own hold when a later reading shows more left (`AccountVault.noteReading`). It has no rule across two accounts of one login.

## For the merge

Keep. The hooks in upstream's files are a few lines each. `tests/helpers/earlyResetCases.ts` holds the cases `src/core/placed/placedCutOff.test.ts` runs, so upstream's file keeps one call at its end and the login its world takes as an option.
