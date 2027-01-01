# Follow-ups wait while Claude is ahead of pace for the week

- Status: kept (upstream has nothing that holds starts by weekly pace)
- Commits: this change
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream holds starts by weekly allowance pace
- Forwarded: no
- Present in the tree: `src/shared/fork_weeklyPace.ts` `tests/e2e/fork_weekly-pace.spec.ts`

## What

While the captain's own Claude logins have together used more of the week than has gone, a first start of a follow-up a crewmate filed waits, and starts by itself once use is under the even line or allowance would otherwise expire. Settings has a Weekly pace row with a switch (on by default) and Use it all until. `docs/fork_weekly-pace.md`.

## Why

The week's allowance ran out days before it reset, leaving hours with no Claude work, while routing only ranks accounts by pace and holds nothing until an account is spent.

## Where it lives

src/shared/fork_weeklyPace.ts, src/core/pace, src/core/orchestrator/fork_paceHold.ts, the settings row src/renderer/src/settings/fork_WeeklyPaceRow.tsx, and small hooks in upstream files: starts.ts, requestedStarts.ts, hostOps.ts, queueWait.ts, recordBar.ts, the phones' PhoneRecordRules and QueueWait, the phone scene generator, taskPlacement.ts, homeRouting.ts, accountHandlers.ts, the signIns channels, wordsSettingsActions.ts and settingsStore.ts.

## For the merge

Keep. The saved task field is `shape.weekly_pace`. If upstream gains a hold on starts by allowance, keep one of the two.
