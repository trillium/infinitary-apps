# The sentence being read aloud lights up on iPhone and iPad

- Status: kept (compared with upstream main 9a0b34be0)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `ios/Infinitary/InfinitaryApp/fork_PhoneReadLight.swift` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_ReadSentences.swift` `phoneReadHighlight`

## What

While the phone reads a card, a thread message or a reply aloud, the sentence being said is lit on screen and kept in view, in the title, the body, the choices and the messages. A picture, or a choice's row, is lit whole. Someone who scrolls away keeps their place until the sentence shows again or a new reading starts. Highlight each sentence, under Read cards aloud in Settings, turns the light off; it is on at first. The phone's own voice drives it by the word it reports.

## Why

Someone listening can follow along and find their place again, which a voice alone does not show.

## Where it lives

The kit's fork_ReadSentences.swift (which sentence a spoken place falls in) and CardReading.swift (`heard`, `light`), the app's fork_PhoneReadLight.swift (the light on the phone's own words, the marks on rows, keeping it in view), CardReader.swift, CardWebView.swift, PhoneCardRead.swift, PhoneCardHead.swift and PhoneCardPane.swift (the title lights), PhoneCardLinks.swift (the thread and Conversation light), PhoneCardFoot.swift, PhoneCardParts.swift, PhoneConversationSheet.swift, MessageComposer.swift, fork_PhoneReadHighlightRow.swift (drawn by main's shared `PhoneDeviceSwitchRow`), PhoneSettingsSheet.swift (the switch) and PhoneRecordPin.swift (`arrowsReachRecordPin` gives the switch its place in the page's arrow walk), PhoneStyle.swift (`PhoneChoiceFace`'s lit choice) and PhoneReviewSplit.swift (its `light`), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts (the light inside a card's body), every language's phone.json (`phoneReadHighlight`, `phoneReadHighlightHint`), docs/ios.md ("The sentence being said"), the iPhone page of the docs site, and `cards-read-aloud`'s exclusion in scripts/android-test-plan.ts and its line in docs/android.md ("The parity ledger"), the tests CardReadingTests.swift, fork_ReadSentencesTests.swift, fork_PhoneReadLightTests.swift, tests/browser/phone-read-aloud.test.ts the cards-read-aloud journey and the arrow count in PhoneJourney+RecordPin.swift.

## Checked against upstream

Upstream main 9a0b34be0 reads nothing aloud on any surface: no `AVSpeechSynthesizer`, `CardReader`, `infRead` or `phoneReadSetting`.

## For the merge

Keep. It stands on the fork's Read cards aloud, so it goes or stays with it. src/shared/readAloud.ts feeds main's src/shared/plugins/frameRead.generated.ts; regenerate it (generate-frame-read.ts) and re-pin `FRAME_BRIDGE_SHA256` in src/shared/plugins/frameScript.ts (frameBridgeHash.test.ts checks it). The phone's generated files are not held in git.

Upstream changes meet it in these places, each read as meeting this entry: `CardReader.start` takes lines with places, so main's fork_CardReaderCallTests.swift passes `CardReadingPlan.Line`s; `arrowsReachRecordPin` in PhoneRecordPin.swift (it stops on Highlight each sentence between Read cards aloud and the record pin, and the record-pin and call-away journeys, PhoneJourney+RecordPin.swift and fork_PhoneJourney+CallAway.swift, press one more arrow while that switch shows); `PhoneChoiceFace` in PhoneStyle.swift and `PhoneChoiceLight` in fork_PhoneReadLight.swift, which carry main's `armed` and `programPress`; `enclosingScroller()`, which fork_PhoneReadLight.swift declares on `UIView` and which PhoneTypingWebView.swift no longer declares; the `cards-read-aloud` part among the owners of PhoneSettingsSheet.swift and PhoneThemeTiles.swift in scripts/phone-part-owners.ts (its Settings group, with the expected list in tests/phone-part-owners.test.ts), and the `cards-read-aloud` entry in `IPHONE_PARTS_WITHOUT_ANDROID` with its line in docs/android.md.
