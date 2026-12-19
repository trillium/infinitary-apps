# The sentence being read aloud lights up on iPhone and iPad

- Status: kept (compared with upstream main 9a0b34be0)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `ios/Infinitary/InfinitaryApp/PhoneReadLight.swift` `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/ReadSentences.swift` `phoneReadHighlight`

## What

While the phone reads a card, a thread message or a reply aloud, the sentence being said is lit on screen and kept in view, in the title, the body, the choices and the messages. A picture, or a choice's row, is lit whole. Someone who scrolls away keeps their place until the sentence shows again or a new reading starts. Highlight each sentence, under Read cards aloud in Settings, turns the light off; it is on at first. Both voices drive it: the phone's own voice by the word it reports, tiny-voca by the sentence its sound has reached.

## Why

Someone listening can follow along and find their place again, which a voice alone does not show.

## Where it lives

The kit's ReadSentences.swift (which sentence a spoken place falls in) and CardReading.swift (`heard`, `light`), the app's PhoneReadLight.swift (the light on the phone's own words, the marks on rows, keeping it in view), CardReader.swift, CardWebView.swift, PhoneCardRead.swift, PhoneCards.swift, PhoneCardFoot.swift, PhoneCardParts.swift, PhoneConversationSheet.swift, MessageComposer.swift, PhoneReadVoiceRow.swift and PhoneSettingsSheet.swift (the switch), TinyVoca/ (a sentence's start in the sound), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts (the light inside a card's body), every language's phone.json (`phoneReadHighlight`, `phoneReadHighlightHint`), docs/ios.md ("The sentence being said"), the iPhone page of the docs site, and the tests CardReadingTests.swift, ReadSentencesTests.swift, PhoneReadLightTests.swift, TinyVocaSpeechTests.swift, tests/browser/phone-read-aloud.test.ts and the cards-read-aloud journey.

## Checked against upstream

Upstream main 9a0b34be0 reads nothing aloud on any surface: no `AVSpeechSynthesizer`, `CardReader`, `infRead` or `phoneReadSetting`.

## For the merge

Keep. It stands on the fork's Read cards aloud and tiny-voca voice, so it goes or stays with them. Regenerate the phone's message files and CardRead.generated.js with their scripts rather than merging them.
