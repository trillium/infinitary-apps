# A task's record on the phone has the Mac record's pin

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: `063f38325` `9d60332f4`
- Upstream change: none
- Lifetime: temporary
- Remove when: If upstream puts its own pin on the phone record, keep upstream's and drop this one with its switch.
- Forwarded: no

## What

A task's record on iPhone, iPad and Android ends its top row with a pin, as the record on a computer does. A tap pins or unpins the task, on every record whatever the task's state, and the glyph is filled while the task is pinned. Show a pin on each task under Settings, Appearance turns it off on that device; it starts on. Pin and Unpin in a Tasks row's touch-and-hold menu are upstream's and stay as they are, whatever the switch says.

## Why

The maintainer asked for the pin in the phone's own view. The phone could pin only from the touch-and-hold menu, which nothing on the screen points to.

## Where it lives

ios/Infinitary/InfinitaryApp/PhoneRecordPin.swift (the pin and its switch), one call each in PhoneTaskRecord.swift and PhoneSettingsSheet.swift; android/app/src/main/kotlin/com/getinfinitary/app/RecordPin.kt (the pin, its row and its switch), one call each in TaskRecord.kt and SettingsSheet.kt; `phoneRecordPinSetting` and `phoneRecordPinSettingScope` in the phone catalog, English only; ios/Infinitary/InfinitaryUITests/PhoneJourney+RecordPin.swift, android RecordPinJourney.kt and RecordPinTest.kt; docs/ios.md and docs/android.md ("The pin on a task's record"), the docs-site iphone-and-ipad page, release-notes/changes/phone-record-pin.json

## Checked against upstream

Upstream's phone record draws no pin; its phone apps pin only from the Tasks row's touch-and-hold menu.

## For the merge

Keep. If upstream puts its own pin on the phone record, keep upstream's and drop this one with its switch. The `talk-tasks` part runs upstream's touch-and-hold steps with the switch off, between `turnRecordPinOff` and `pinFromRecord`; without this feature, drop those two calls and the steps stand as upstream wrote them.
