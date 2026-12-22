# The Mac window reads a card aloud in the computer's own voice

- Status: kept (compared with upstream main 9a0b34be0)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card in the window gets a speaker button in its head, and Option-Command-S presses it. It reads the card's title, body and choices with the system's speech voices through the Web Speech API, in the card's language, and a strip pauses, stops, steps between lines and sets the speed. A click on a body line jumps the reading there. It reads the same lines as the phone, from the one reading rule both apps share, and stops on the same events: an answer, the card closing or leaving the front, a sound clip, a revision and the switch turned off. No voice is downloaded.

## Why

The captain's plan for reading a card aloud put the Mac part second, after the phone's, and asked both to read one rule.

## Where it lives

src/shared/readAloud.ts (now with lineAt), scripts/generate-frame-read.ts and src/shared/plugins/frameRead.generated.ts, src/shared/plugins/frameReadScript.ts and the bridge's read and read-jump messages (bridge.ts, frameScript.ts, frameController.ts and its reading owner frameReadAloud.ts, the phone card bundles regenerated with the bridge), src/renderer/src/cards (cardReading.ts, cardReader.ts, CardReadAloud.tsx, StackedCard.tsx, ResponseCard.tsx), the readCardsAloud setting (preferences, settingsStore, appearanceActions, AppearanceTab, src/shared/contract-changes/read-cards-aloud.md), the cards.read-aloud keyboard command, English-only catalog words, tests/browser/card-read-aloud.test.tsx, tests/e2e/card-read-aloud.spec.ts, docs/card-authoring.md ("Reading a card aloud"), the docs-site cards-and-decisions and settings sections, release-notes/changes/read-a-card-aloud-mac.json

## Checked against upstream

Upstream main has no speech code in the window and no command on Option-Command-S.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one, with the phone's entry (phone-read-a-card-aloud.md).
