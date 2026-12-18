# The phone app built as the fork's own alpha beside the App Store app

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.17 df7f49162)
- Commits: `5a382286c` `16baff253`
- Upstream change: none

## What

A build-time overlay, `ios/Infinitary/Alpha.xcconfig`, builds the iPhone and iPad app as "Infinitary α" with its own ids (`com.trillium.infinitary`), team, icon and link scheme (`infinitary-alpha`), so it installs beside the App Store app; `AlphaSimulator.xcconfig` is the same overlay as an unsigned simulator build. The project file's top level holds upstream's values as `INF_*` defaults, so a build without the overlay is the App Store app as before. Keychain groups and the link scheme come from each part's Info.plist through `PhoneVariant.current` instead of a typed team id. The alpha never asks for notifications or calls the push relay, and its Devices page says notifications come through the App Store app.

## Why

The fork's owner wants their own alpha of the fork's phone app on their phone, signed with their own team, beside the App Store app, while upstream merges stay small and the phone checks keep upstream's ids.

## Where it lives

ios/Infinitary/Alpha.xcconfig, ios/Infinitary/AlphaSimulator.xcconfig, ios/Infinitary/SimulatorAlpha*.entitlements, the AppIcon-Alpha icon set, ios/Infinitary/Infinitary.xcodeproj/project.pbxproj (the `INF_*` defaults), the Info.plist and entitlements files of the app, widget and notification parts, ios/Infinitary/InfinitaryKit/Sources/InfinitaryGlance/PhoneVariant.swift, PhoneGlance.swift and PhonePushSeal.swift (the groups), PhonePushApp.swift and PhoneSettingsSheet.swift (no pushes), the phone catalog's phoneSettingsNotificationsViaStore, scripts/render-phone-icon.mjs, scripts/phone-part-owners.ts, tests/phone-release-process.test.ts, tests/phone-test-plan.test.ts, docs/ios.md ("The fork's alpha variant")

## Checked against upstream

Upstream main and v0.8.17 have none of the overlay's settings, files or `PhoneVariant`, and upstream's project builds one app: id `com.getinfinitary.app`, team `Y44V95NP6K`, icon `AppIcon`, Debug and Release only. Its `PhoneGlanceStore.group` and `PhonePushStore.group` still type that team id. Upstream's alpha releases are a different feature that shares the word: the desktop app's alpha channel and its Homebrew and Linux package names. Upstream's phone project file, Info.plist files, entitlements and icon set are unchanged since the sync point.

## For the merge

Keep. Upstream changes after the carried commit edit files this feature also edits: docs/ios.md (36f46f08f, 5440d72e1, db2b6e040), scripts/phone-part-owners.ts (5440d72e1), tests/phone-test-plan.test.ts (db2b6e040) and the phone catalogs (b9bab8e07); a trial merge from the carried commit merges those cleanly. The generated phone message files conflict: regenerate them with their script. An upstream change to the project file's build settings, an Info.plist or an entitlements file must keep the `INF_*` references and defaults.

## Stable build sharing the alpha's key and computers

A second overlay, `Stable.xcconfig` ("Infinitary S", `com.trillium.infinitary.stable`, `AppIcon-Stable`, `infinitary-stable`, `StableSimulator.xcconfig` and `SimulatorStable*.entitlements`), builds beside the alpha under the same team. Both overlays set `INF_SHARED_GROUP` and `INF_ENTITLEMENTS` (`InfinitaryShared.entitlements`), adding a shared Keychain group and app group. `PhoneVariant` reads the group from Info.plist; `PhoneIdentity`, `PhoneSSHKey` and `ApprovalKey` then use the shared Keychain group (`PhoneSharedKeychain.swift`), and `KeptMacs.json`, its staging folder and `TrustedHomes.json` live in the app group's folder (`PhoneSharedPlaces.swift`, `PhoneModel.swift`). The first open copies a build's own key and computers into empty shared places and never deletes its own. The shared record carries a `format` number in `PhoneKeptMacsFiles`: a build never rewrites a record it cannot decode or of a newer format, and refuses join, forget and switch with `phoneModelSharedListHeld` in every catalog language. The model re-reads the record each time the app comes to the front. Each build's Tailscale device name ends `-alpha` or `-stable` (`INF_DEVICE_SUFFIX`). Where it lives also includes ios/Infinitary/InfinitaryShared.entitlements, PhoneTailscale.swift, LibtailscaleBackend.swift, the phone catalog's `phoneModelSharedListHeld`, docs/ios.md ("The fork's stable variant", "One shared place for the stable and the alpha"). Upstream has none of it: its phone project builds one app, and upstream main 736d425cd and v0.8.18 have no `INF_SHARED_GROUP`, `INF_DEVICE_SUFFIX`, `PhoneSharedKeychain` or `PhoneSharedPlaces`. For the merge: keep; the project file's build settings must keep the `INF_SHARED_GROUP`, `INF_ENTITLEMENTS` and `INF_DEVICE_SUFFIX` defaults, and the generated phone message files are regenerated with their script.

## Crew build for crew test runs on the owner's phone

A third overlay, `Crew.xcconfig` ("Crew test", `com.trillium.infinitary.crew`, `AppIcon-Crew`, `infinitary-crew`, `INF_DEVICE_SUFFIX` `crew`), builds the app a crew tests on a physical phone, so a test never installs over, opens or closes the owner's alpha, stable or App Store app. It sets no `INF_SHARED_GROUP`, so it keeps its own phone key and kept computers: a Leave, Forget or Switch in a test never changes the alpha's and the stable's. `scripts/phone-crew-device.ts` wraps `xcodebuild` and `xcrun devicectl` for those runs, adds `Crew.xcconfig` to a build that names no overlay, and refuses before anything runs a run whose arguments, build settings, test sources, built test run or installed app name the owner's ids, any other overlay, and any `devicectl` command but the few a test run needs, so `device reboot` and stopping a process by its number are refused. The owner's own alpha or stable is installed only when they ask, with `xcrun devicectl` directly. Where it lives: ios/Infinitary/Crew.xcconfig, the AppIcon-Crew icon set, scripts/render-phone-icon.mjs (`INFINITARY_ICON_VARIANT=crew`), scripts/phone-part-owners.ts, scripts/phone-crew-device.ts, tests/phone-crew-device.test.ts, AGENTS.md ("The owner's phone"), docs/ios.md ("The fork's crew variant"). Upstream has none of it: upstream main d89de8d2b has no overlay but `SimulatorTests.xcconfig`, one icon set and no device guard. For the merge: keep; the guard reads the owner's ids from the project file's `INF_BASE_ID` defaults and the two other overlays, so it needs no edit when they move.
