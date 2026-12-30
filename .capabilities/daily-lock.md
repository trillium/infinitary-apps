# A daily lock until the money visualization is confirmed

- Status: kept (compared with upstream main; upstream has no lock)
- Commits: `6c0c742b4` `2c5f4620b` `eab434de6` `31329fd26` `fd69fd301` `d9709a6f4` `d823bc7eb` `253337ec5` `056fd75ce` `fca322512` `7b1385002` `63fa3f61d` `aeed7c391` `3bb12aa19` `024f342c0` `de370e5d5` `57fb73325` `1e5d3dac0` `b38e7c96a` `5ea83fb61` `e203dcd85` `495d86564` `4ebcb2183` `6f78e461e`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/dailyLock/` `src/shared/dailyLock.ts` `src/renderer/src/app/DailyLockCover.tsx` `ios/Infinitary/InfinitaryApp/PhoneDailyLockView.swift` `talon/infinitary_lock.talon` `docs/daily-lock.md` `src/shared/contract-changes/daily-lock.md`

## What

Every Infinitary window, the web view, the card overlay and the iPhone and iPad app show only a cover until the captain confirms that day's 3-minute money visualization by a press, Return or the Talon word `visualized`. A new day starts at 4:00 AM in the time zone of the first mate's computer. Crew, automations, merges, notifications and connected programs keep running. Settings, General has the switch, on by default.

## Why

The captain asked to be locked out of Infinitary until they confirm they did their money visualization every day.

## Where it lives

src/core/dailyLock, src/shared/dailyLock.ts, dailyLockActions.ts and channels/dailyLock.ts, src/renderer/src/app (DailyLockCover, dailyLockState, dailyLockKeys, hooks in App, HomeMate, shellCommands), src/renderer/src/overlay/CardOverlay.tsx, src/renderer/src/settings/DailyLockRow.tsx, src/main/commandServer/talonDoorSwitch.ts, src/core/storage/settingsStore.ts, ios/ (PhoneDailyLock, PhoneDailyLockView, ReadOnlySession, PhoneFrame), talon/infinitary_lock.talon, tests/e2e/hatsOff.ts (journeys save it off), docs/daily-lock.md.

## Checked against upstream

Upstream has no lock of any kind over its window or phone app.

## For the merge

Keep. The edits to upstream files are small hooks: App.tsx keeps one tree, folding the rails as Settings does, leaving out each covered part on `locked` and drawing the cover over it, and it draws upstream's phone layout (`PhoneShell`, a phone's browser since v0.8.23) only while unlocked, since that shell holds Home's cards, the tabs and the message box (tests/browser/fork_daily-lock-phone-layout.test.tsx), HomeMate takes `locked` (upstream's own `covered` is a phone page over the stage), shellCommands refuses commands, mainWindow takes the door's switch from talonDoorSwitch.ts, and ReadOnlySession.swift reads the lock among the reach reads.
