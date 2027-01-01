# Card pushes to the fork's own iPhone builds

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/devices/fork_ownPush.ts` `src/core/devices/fork_ownPushRecords.ts` `src/core/devices/fork_ownPush.test.ts` `src/shared/contract-changes/fork-phone-own-push.md` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneOwnPush.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneOwnPushSection.swift` `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/fork_PhoneOwnPushTests.swift` `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+OwnPush.swift` `tests/helpers/fork_phoneOwnPush.ts` `scripts/fork_android-test-plan.ts`

## What

The fork's alpha and stable iPhone builds show a notification for each new card and reply while Infinitary is closed there. The first mate's computer signs each push with the Apple push key of the builds' own team and posts it straight to Apple, sealed as upstream's pushes are. Settings → This phone → Notifications holds Notify me about new cards, a device switch that ships on, over one line that says whether cards arrive and what is missing where they do not. An App Store app and an Android phone go on through Infinitary's relay, unchanged.

## Why

The fork's owner runs their own signed build, whose Notifications page said only "This build sends no notifications. They come through the App Store app." They asked for it to be fixed for the fork's release. Infinitary's relay holds a push key for the App Store app alone, and Apple takes a push for a build only from a key of the team that signed it.

## Where it lives

The files above, and these hooks: src/core/devices/pairing.ts (the push records come from `fork_ownPushRecords.ts`, and `ownPush`), src/core/phoneAsks.ts (the answer to a registration says whether the key is here), src/core/phonePush.ts (the sender's `fetch` is the own-push one, and the phones' optional `ownPush`), src/shared/phonePush.ts (`own` in the answer) with docs/contract.json, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhonePush.swift (`own` in `PhonePushAnswer`), ios/Infinitary/InfinitaryApp/PhonePushApp.swift (the effects and the ask's line), PhoneModel.swift (the answer is read by `PhoneOwnPush.heard`), PhoneSettingsSheet.swift (the page and its row's On or Off), PhoneVariant.swift (`ownPushes`), Alpha.xcconfig and Stable.xcconfig (`INF_PUSHES = COMPUTER`), the English `phoneOwnPush` messages, scripts/phone-test-plan.ts, scripts/fork_phone-part-owners.ts and the lists of phone parts their tests keep (the `push-own` part), IPHONE_PARTS_WITHOUT_ANDROID in scripts/fork_android-test-plan.ts (the iPhone parts with no Android check, this part among them, which scripts/android-test-plan.ts exports in one line) with its lines in docs/android.md, tests/helpers/fork_phoneCommands.ts (its commands, which phoneHome.ts hands the launcher's controls), .architecture.json and src/core/.architecture.json (Apple's push service), docs/phone-push.md ("The fork's own iPhone builds"), docs/ios.md ("Card pushes in the fork's builds") and docs/architecture.md (the addresses).

## Checked against upstream

Upstream v0.8.25 sends every iPhone's push through its relay at push.getinfinitary.com, which pushes only to com.getinfinitary.app; its sender has no other route and its apps no switch of their own.

## For the merge

Keep. Where upstream edits `PairingPushRecords`, the fork's class of the same name extends it, so a changed `set`, `letterBoxes` or `forget` is followed in fork_ownPushRecords.ts. Where upstream changes the relay's payload, its statuses or the grant's shape, follow it in fork_ownPush.ts and in `PhoneOwnPush.grant`. Where upstream edits the phone's Notifications page or the ask, keep the two lines that choose the fork's. If upstream's relay ever pushes to another team's builds, drop this entry's files and hooks and set `INF_PUSHES = YES` in both overlays.
