# The phone reads a card aloud in the phone's own voice

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.17 df7f49162)
- Commits: `e34aa7f0a` `a4d3019de` `21696a9b4` `57758261a` `33d8ffd02` `c7e5031b6` `579a72370`
- Upstream change: none
- Lifetime: temporary
- Remove when: If upstream adds its own read-aloud, keep upstream's and drop this one.
- Forwarded: no

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card on the iPhone, the iPad and Android gets a speaker button. It reads the card's title, body and choices with the phone's own speech voices, and a strip pauses, steps between lines and sets the speed. Tapping a paragraph jumps there, and a speaker beside a reply or a thread message reads just that one, except over a task's browser, where no strip shows; beside a reply in the message box its 44-point touch target reaches past the reply row's 24 points, as the record pin does, so the box keeps the height it has without read-aloud and a card's thread keeps its room. Option-Command-S on the iPhone and iPad, and Ctrl+Alt+S on Android, start and stop it from a keyboard; a Siri phrase and a Shortcuts action read a card on the iPhone and iPad, and the Read my card app shortcut on Android. No voice is downloaded, and Android never uses a voice that needs the network.

## Why

The captain asked for audio feedback on what a card shows. The phone's own voices need no download and no account.

## Where it lives

ios/Infinitary/InfinitaryKit/Sources (CardReading.swift, PhoneFormats), ios/Infinitary/InfinitaryApp (CardReader, MessageComposer.swift, PhoneCardRead.swift, PhoneCardParts.swift, PhoneCardPane.swift, PhoneCardHead.swift, PhoneTurnKey.swift), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts, the phone catalog's read-aloud strings in every language, tests/browser/phone-read-aloud.test.ts, docs/ios.md ("Reading a card aloud"), the docs-site iphone-and-ipad pages, release-notes/changes/read-a-card-aloud-phone.json

On Android: android/kit (CardReading.kt, PhoneFormats.decimal), android/app (CardReader.kt, CardBodyRead.kt, CardBar, CardBack, HomeScreen, MessageBox, ConversationSheet, SettingsSheet, PhoneKeyCommands, PhoneWorkspace, CardSound, ShortcutActivity, res/xml/shortcuts.xml, the shortcut_read drawables), src/shared/readAloudFrame.ts bundled into the Android app's CardRead.generated.js by scripts/generate-phone-cards.ts, tests/browser/android-read-aloud.test.ts, the cards-media and shortcuts journeys, the two Siri-only phrases in tests/fixtures/phone-phrase-exceptions.json, docs/android.md ("Reading a card aloud"), release-notes/changes/read-a-card-aloud-android.json

## Checked against upstream

Upstream main has no speech code on the phone.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one. With the Android reader in, `tests/fixtures/phone-phrase-exceptions.json` keeps no read-aloud entry: only the two Siri-only phrases, `phoneShortcutPhraseRead` and `phoneShortcutReadDescription`, stay one-sided, in the App Intents and Siri group.

The iPhone's cards-media journey (ios/Infinitary/InfinitaryUITests/PhoneJourney+CardsMedia.swift) reads the message box's reply speaker, in one call of `readReplyAloud` (fork_PhoneJourney+CardsMedia.swift), right after the captain's reply under the harbour chart, before the test home's `thread-answer`: that answer also ends an old card with the captain's press (the card-id-links entry's ended-card fixture), which then becomes the message box's newest round and has no reply line. Since v0.8.23 the box beside a card's pager shows its last message only while it is focused (docs/ios.md, "Reading a card nearly full screen"), so the journey focuses the box first (`focusBoxForLastTurn`) and puts the keyboard away after Stop; any other check of `read-aloud-reply` with a card up needs the same. Android's cards-media journey (android/app/src/androidTest/kotlin/com/getinfinitary/app/journeys/CardsMediaJourney.kt, `readFromTheThread`) still taps the reply's speaker after that answer, so it misses the speaker the same way; the fork leaves it unchanged, since it builds and checks its changes for the iPhone only and runs no Android check (fork-skips-upstream-ci.md). If the fork runs Android checks again, or sends the card-id-links work upstream, move Android's reply reading before the answer too.

Command-backslash's UIKit key command (`PhoneTurnKey`) lives in ios/Infinitary/InfinitaryApp/PhoneTurnKey.swift, owned by every phone part in scripts/phone-part-owners.ts: upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and PhoneCards.swift reached it after the merge of upstream's v0.8.20. Since upstream split that file, PhoneCardPane.swift keeps the hook: one `PhoneCardReadingTurns` modifier, which holds what stops and starts a reading and the key's `.background`.

The two browser tests of the phones' read-aloud scripts, tests/browser/phone-read-aloud.test.ts and tests/browser/android-read-aloud.test.ts, read each script through the `phoneReadScript` browser command (tests/helpers/fork_phoneReadScripts.ts, one line each in upstream's tests/helpers/browserCommands.ts and browserProvided.ts), never by importing the generated file: since v0.8.23 git holds no phone generated file, and the branch check's browser job installs with `INFINITARY_PHONE_FILES=skip`, so the command runs scripts/generate-phone-cards.ts when the script is missing. Keep those two lines when the merge brings upstream's command list.

Upstream v0.8.23 draws the card from PhoneCardPane.swift and PhoneCardHead.swift, which it split out of PhoneCards.swift. The card's uses of the reader sit there: the Read cards aloud setting the speaker reads, the speaker in each side's head, the reading strip on each side, and the `PhoneCardReadingTurns` modifier. The rebuild on v0.8.23 first carried the reader without them, so no card offered a reading; c7e5031b6 put them back, and upstream's two SwiftUI Command-backslash shortcuts went again in favor of `PhoneTurnKey`. At the next take, check each of these uses is still drawn: the cards-media phone part reads `read-aloud-card` and the reading strip.
