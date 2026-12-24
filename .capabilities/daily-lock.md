# A daily lock until the money visualization is confirmed

- Status: kept (compared with upstream main; upstream has no lock)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/dailyLock/` `src/shared/dailyLock.ts` `src/renderer/src/app/DailyLockCover.tsx` `ios/Infinitary/InfinitaryApp/PhoneDailyLockView.swift` `talon/infinitary_lock.talon` `docs/daily-lock.md` `src/shared/contract-changes/daily-lock.md`

## What

Every Infinitary window, the web view, the card overlay and the iPhone and iPad app show only a cover until the captain confirms that day's 3-minute money visualization by a press, Return or the Talon word `visualized`. A new day starts at 4:00 AM in the time zone of the first mate's computer. Crew, automations, merges, notifications and connected programs keep running. Settings, General has the switch, on by default.

## Why

The captain asked to be locked out of Infinitary until they confirm they did their money visualization every day.

## Where it lives

src/core/dailyLock, src/shared/dailyLock.ts, dailyLockActions.ts and channels/dailyLock.ts, src/renderer/src/app (DailyLockCover, dailyLockState, dailyLockKeys, hooks in App, HomeMate, shellCommands), src/renderer/src/overlay/CardOverlay.tsx, src/renderer/src/settings/DailyLockRow.tsx, src/main/commandServer/commandServerSwitch.ts, src/core/storage/settingsStore.ts, ios/ (PhoneDailyLock, PhoneDailyLockView, ReadOnlySession, PhoneFrame), talon/infinitary_lock.talon, tests/e2e/hatsOff.ts (journeys save it off), docs/daily-lock.md.

## Checked against upstream

Upstream has no lock of any kind over its window or phone app.

## For the merge

Keep. The edits to upstream files are small hooks: App.tsx keeps one tree, folding the rails as Settings does, leaving out each covered part on `locked` and drawing the cover over it, HomeMate takes `covered`, shellCommands refuses commands, mainWindow takes the door's switch from commandServerSwitch.ts, and ReadOnlySession.swift reads the lock among the reach reads.
