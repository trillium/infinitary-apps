# The phone reads a card aloud in the phone's own voice

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.17 df7f49162)
- Commits: `e34aa7f0a` `a4d3019de`
- Upstream change: none

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card on the iPhone, the iPad and Android gets a speaker button. It reads the card's title, body and choices with the phone's own speech voices, and a strip pauses, steps between lines and sets the speed. Tapping a paragraph jumps there, and a speaker beside a reply or a thread message reads just that one. Option-Command-S on the iPhone and iPad, and Ctrl+Alt+S on Android, start and stop it from a keyboard; a Siri phrase and a Shortcuts action read a card on the iPhone and iPad, and the Read my card app shortcut on Android. No voice is downloaded, and Android never uses a voice that needs the network.

## Why

The captain asked for audio feedback on what a card shows. The phone's own voices need no download and no account.

## Where it lives

ios/Infinitary/InfinitaryKit/Sources (CardReading.swift, PhoneFormats), ios/Infinitary/InfinitaryApp (CardReader, PhoneCardRead.swift, PhoneCardParts.swift, PhoneCardPane.swift (the read-aloud switch, the one `PhoneCardReadingTurns` hook, the back's button and the reading strips), PhoneCardHead.swift (the face's speaker button), PhoneCardActions.swift, PhoneTurnKey.swift), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts, the phone catalog's read-aloud strings in every language, tests/browser/phone-read-aloud.test.ts, docs/ios.md ("Reading a card aloud"), the docs-site iphone-and-ipad pages, release-notes/changes/read-a-card-aloud-phone.json

On Android: android/kit (CardReading.kt, PhoneFormats.decimal), android/app (CardReader.kt, CardBodyRead.kt, CardBar, CardBack, HomeScreen, MessageBox, ConversationSheet, SettingsSheet, PhoneKeyCommands, PhoneWorkspace, CardSound, ShortcutActivity, res/xml/shortcuts.xml, the shortcut_read drawables), src/shared/readAloudFrame.ts bundled into the Android app's CardRead.generated.js by scripts/generate-phone-cards.ts, tests/browser/android-read-aloud.test.ts, the cards-media and shortcuts journeys, the two Siri-only phrases in tests/fixtures/phone-phrase-exceptions.json, docs/android.md ("Reading a card aloud"), release-notes/changes/read-a-card-aloud-android.json

## Checked against upstream

Upstream main has no speech code on the phone.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one. With the Android reader in, `tests/fixtures/phone-phrase-exceptions.json` keeps no read-aloud entry: only the two Siri-only phrases, `phoneShortcutPhraseRead` and `phoneShortcutReadDescription`, stay one-sided, in the App Intents and Siri group.

Command-backslash's UIKit key command (`PhoneTurnKey`) lives in ios/Infinitary/InfinitaryApp/PhoneTurnKey.swift, owned by every phone part in scripts/phone-part-owners.ts: upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and PhoneCards.swift, at 1,773 lines at upstream's v0.8.20, reached it. Upstream's split (alpha.277, 2ecbeabeb9) moved the pane into PhoneCardPane.swift, which keeps only the one `PhoneCardReadingTurns` hook (about line 408), applying the turn key as a `.background` modifier.
