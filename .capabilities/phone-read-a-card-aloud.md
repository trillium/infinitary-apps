# The phone reads a card aloud in the phone's own voice

- Status: kept (compared with upstream main c24fdfca9 and release v0.8.17 df7f49162)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card on the iPhone and iPad gets a speaker button. It reads the card's title, body and choices with the phone's own speech voices, and a strip pauses, steps between lines and sets the speed. Tapping a paragraph jumps there, and a speaker beside a reply or a thread message reads just that one. Option-Command-S starts and stops it from a keyboard, and a Siri phrase and a Shortcuts action read a card. No voice is downloaded.

## Why

The captain asked for audio feedback on what a card shows. The phone's own voices need no download and no account.

## Where it lives

ios/Infinitary/InfinitaryKit/Sources (CardReading.swift, PhoneFormats), ios/Infinitary/InfinitaryApp (CardReader, PhoneCardRead.swift, PhoneCardParts.swift, PhoneCards.swift), src/shared/readAloud.ts and ios/Infinitary/CardRuntime/readAloudScript.ts, the phone catalog's read-aloud strings in every language, tests/browser/phone-read-aloud.test.ts, docs/ios.md ("Reading a card aloud"), the docs-site iphone-and-ipad pages, release-notes/changes/read-a-card-aloud-phone.json

## Checked against upstream

Upstream main has no speech code on the phone.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one.
