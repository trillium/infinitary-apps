# Task keys written with the project's name

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `1b3d454d7` `4f5ce2d05` `7709526fb` `c6cef3e42` `1182adf06`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

An Appearance switch in Settings, below the theme tiles and on by default, draws every task key with the project's name, such as lighthouse-4 instead of LIGH-4. Stored keys never change, and either form finds its task.
The iPhone, iPad and Android apps have the same switch in their own Settings, Appearance, on by default and kept on the device, and draw the name in a card's head and the task record; a card's head also names its project in full on a line under its bar, since the bar cuts a long key.

## Why

The captain tells tasks of several projects apart at a glance.

## Where it lives

src/shared/taskKeys.ts, src/renderer/src/settings/AppearanceTab.tsx, src/core/storage/projectKeyNames.ts, src/renderer/src/app/taskKeyNames.ts, src/renderer/src/design/panel/TaskKey.tsx, src/renderer/src/cards/TaskKey.tsx, docs/task-keys.md, tests/e2e/hatsOff.ts, scripts/fork_phone-task-key-names-readings.ts, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneTaskKeyNames.swift, ios/Infinitary/InfinitaryApp/fork_PhoneDrawnTaskKeys.swift, android/kit/src/main/kotlin/com/getinfinitary/kit/PhoneTaskKeyNames.kt, android/app/src/main/kotlin/com/getinfinitary/app/TaskKeyNames.kt, tests/helpers/fork_phoneTaskKeyNames.ts

## Checked against upstream

No upstream file handles project key names. Adjacent: 7b3df1d00 annotates a selected task key or link on a card.

## For the merge

Keep. TaskKey.tsx is a conflict file. 4f5ce2d05 also raised crewPrograms.test.ts's whole-file timeout to 15 s; upstream's per-test COMBINE_BUDGET is the same fix, so the whole-file setting is dropped (by the upstream merge c8823ea9c, named in the catch-up entry) and docs/test-cohorts.md takes upstream's row.

On Appearance, this switch and upstream's Show views side by side on wide windows and Group crew animation by project sit below the theme tiles, so the tiles still show at the smallest window, with two projects or more too; upstream keeps both of its switches above them.
Keep that order in AppearanceTab.tsx and in the Appearance list of docs-site's settings page in every language when upstream changes any of them.

Being on by default is the fork's own choice: a missing `taskKeyNames` reads on (`appearance.ts`, `settingValues.ts`, `homeNotifier.ts`), `SettingsStore.setAppearance` writes the row either way, and `launchApp` saves it off for journeys (`seedTaskKeyNamesOff`). If upstream takes the switch off by default, keep the fork's default.
On the phones, the rows in upstream files are one or two lines each in PhoneSettingsSheet.swift, PhoneCardHead.swift, PhoneCardPane.swift, PhoneAppearance.swift, PhoneHomeReadings.swift, ReadOnlySession.swift, SettingsSheet.kt, HomeScreen.kt, CardPageParts.kt, PhoneAppearance.kt and PhoneLook.kt, a few in CardBar.kt and in the record's head and Waiting on banner of PhoneTaskRecord.swift and TaskRecord.kt; the rest lives in the fork's own files above.
The journeys' upstream files read the named key with one or two lines each: `runEnv` in tests/e2e/commandRun.ts seeds the switch off, tests/helpers/phoneScene.ts gives the record's Waits on its drawn keys, and phoneCrewCards.ts registers the long-name card.

A project's name and number is read as a stored key by `storedKeyNamedIn` in src/core/storage/projectKeyNames.ts, which `TaskStore.byKey` calls: upstream's size check refuses a change that grows a code file past 1,800 lines, and src/core/storage/taskRecords.ts reached it after the merge of upstream's v0.8.20.
