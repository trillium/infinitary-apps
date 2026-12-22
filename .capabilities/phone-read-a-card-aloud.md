# The phone reads a card aloud in the phone's own voice

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.17 df7f49162)
- Commits: `e34aa7f0a`
- Upstream change: none

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card on the iPhone and iPad gets a speaker button. It reads the card's title, body and choices with the phone's own speech voices, and a strip pauses, steps between lines and sets the speed. Tapping a paragraph jumps there, and a speaker beside a reply or a thread message reads just that one. Option-Command-S starts and stops it from a keyboard, and a Siri phrase and a Shortcuts action read a card. No voice is downloaded.

## Why

The captain asked for audio feedback on what a card shows. The phone's own voices need no download and no account.

## Where it lives

ios/Infinitary/InfinitaryKit/Sources (CardReading.swift, PhoneFormats), ios/Infinitary/InfinitaryApp (CardReader, PhoneCardRead.swift, PhoneCardParts.swift, PhoneCards.swift, PhoneTurnKey.swift), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts, the phone catalog's read-aloud strings in every language, tests/browser/phone-read-aloud.test.ts, docs/ios.md ("Reading a card aloud"), the docs-site iphone-and-ipad pages, release-notes/changes/read-a-card-aloud-phone.json

## Checked against upstream

Upstream main has no speech code on the phone.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one. The iOS entry for the read-aloud phrases in `tests/fixtures/phone-phrase-exceptions.json` stays until the Android reader (FORK-975) lands, then goes.

Command-backslash's UIKit key command (`PhoneTurnKey`) lives in ios/Infinitary/InfinitaryApp/PhoneTurnKey.swift, owned by every phone part in scripts/phone-part-owners.ts: upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and PhoneCards.swift reached it after the merge of upstream's v0.8.20. PhoneCards.swift keeps only its `.background` hook.
