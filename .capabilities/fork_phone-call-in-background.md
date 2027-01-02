# A call goes on while the iPhone app is off screen

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `f0274e1a4`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneBackgroundCall.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneBackgroundCallRow.swift` `ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/fork_PhoneBackgroundCallTests.swift` `ios/Infinitary/InfinitaryTests/fork_PhoneBackgroundModesTests.swift` `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+CallAway.swift` `ios/Infinitary/InfinitaryTests/fork_CardReaderCallTests.swift` `scripts/fork_phone-part-owners.ts`

## What

On the iPhone and iPad, a call with the first mate that is on goes on while Infinitary is off screen, with another app in front or the phone locked: the microphone is still heard and the voice still plays. Keep a call going in the background (`PhoneBackgroundCall`) is a device switch under Show a pin on each task in Settings → Appearance, on unless the person turns it off, as the fork ships every feature the captain asks for behind a setting turned on. Off, a call ends as the app leaves the screen, as upstream's does. A call still connecting as the app leaves ends either way, since iOS opens no microphone from the background.

The app declares the audio background mode, so iOS keeps it running while the call's sound session is active. Telling the phone's model that the app left the screen ends the call and, at the end of the background time iOS gives a trip away, closes the connection to the computer; while a call goes on off screen the model is told nothing, and it is told once that call ends there (`PhoneModel.leftScreen`, `PhoneCallAway`).

A card read aloud (`CardReader`, the fork's own) takes the phone's sound session and gives it back only when no call is on, as a sound clip does: taking it would turn a call's microphone off, and giving it back as the app leaves would end the sound that keeps a held call, and the app, running.

The fork's own rows of the phone check's owner table now live in `scripts/fork_phone-part-owners.ts`, which upstream's table spreads in: this entry's rows for the call and call-away parts, and the Cursorless hats rows moved there unchanged, so upstream's file carries fewer fork lines than before.

## Why

The captain holds calls with the first mate through their own voice service and found that a call on the iPhone stops once the app is minimized; they asked that it go on.

## Where it lives

The files above, ios/Infinitary/Info.plist (`audio` in `UIBackgroundModes`), ios/Infinitary/InfinitaryApp/InfinitaryApp.swift (the scene's background phase calls `model.leftScreen()` in place of `model.active(false)`, and one `.onAppear` calls `model.readingsHearCalls()`), ios/Infinitary/InfinitaryApp/CardReader.swift (`onCall` and the session a reading takes), ios/Infinitary/InfinitaryApp/PhoneSettingsSheet.swift (the record pin's row is drawn by `PhoneLastDeviceSwitches` in fork_PhoneDeviceSwitchRow.swift, with this switch under it), ios/Infinitary/InfinitaryUITests/PhoneJourney+Call.swift (one line, `callsEndOnLeaving()`, starts the call part with the switch off for its step that leaves the app, and `CallState`, `callState` and `callReads` are shared with the fork's file), scripts/phone-test-plan.ts (the `call-away` part, whose test is `testCallGoesOnAway` in the fork's file), scripts/test-phone.ts (that part's computer gets the call part's stand-in voice), scripts/android-test-plan.ts and docs/android.md (the part has no Android check), its rows in scripts/phone-part-times.json and scripts/phone-work.json, scripts/phone-part-owners.ts (one import and one spread of the fork's rows), tests/fixtures/phone-phrase-exceptions.json, the `phoneBackgroundCall` messages in src/shared/i18n/messages/en/phone.json, tests/e2e/fork_voice-service-call.spec.ts (a Mac-only case: a desktop call goes on while the window is minimized, which needed no app change), docs/ios.md ("A call that goes on in the background"), docs/live-voice.md ("What ends it"), docs/fork_voice-service.md and the docs site's iPhone and iPad page, whose sentence that leaving the app ends a call is corrected in every language.

## Checked against upstream

Upstream release v0.8.23 6808758448 ends a call as the app leaves the screen (`PhoneModel.active(false)` calls `call.left()` for every call), declares only `remote-notification` in `UIBackgroundModes`, and says so in docs/ios.md and docs/live-voice.md: "Neither app holds a call in the background or behind the lock screen".

## For the merge

Keep. Where upstream edits the scene phase's handler in InfinitaryApp.swift, keep the background phase calling `model.leftScreen()`, which calls `model.active(false)` itself once no call is held, and keep the `.onAppear` that calls `model.readingsHearCalls()`. Upstream's comment in `PhoneModel.active`, that Infinitary plays no sound in the background, is left as upstream wrote it, since that file may carry no more fork lines; in the fork that line is reached only once no call is held. Keep `audio` in `UIBackgroundModes`. Where upstream edits Settings → Appearance, keep `PhoneLastDeviceSwitches` where the record pin's row stood. Where upstream edits the call part's journey, keep `callsEndOnLeaving()` before its launch, and `CallState`, `callState` and `callReads` without `private`. Add no step of the fork's to that test, which ran past 85% of its time limit with them in it: they stay in the `call-away` part. Take upstream's newer rows for `call` in scripts/phone-part-times.json and scripts/phone-work.json. Where upstream edits scripts/phone-part-owners.ts, keep the import and the `...FORK_PART_GROUPS` spread. If upstream ships background calls of its own, drop this entry's files and hooks and take upstream's, keeping the owner rows' file.
