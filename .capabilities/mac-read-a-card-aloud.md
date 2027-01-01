# The Mac window reads a card aloud in the computer's own voice

- Status: kept (compared with upstream main 9a0b34be0)
- Commits: `729c733b6` `54d4b55e3` `e15098a47` `53fa96d1e` `2e7202299` `f711c91f2` `7543ff512` `da14f3b6c` `590a8e05d` `da168c6f6` `4740b16ba` `eb69142b7` `47c31aaad` `e4e61dc93` `07d913a49` `90e404a2b` `7125612d2` `f3cf29217` `37fd0133d` `2ec8a42e9` none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: If upstream adds its own read-aloud, keep upstream's and drop this one, with the phone's entry (phone-read-a-card-aloud.md).
- Forwarded: no

## What

With Read cards aloud on, as it is until a person turns it off in Settings, Appearance, each card in the window gets a speaker button in its head, after the card menu and before Maximize, and Option-Command-R presses it (Option-Command-S is Snooze card's). It reads the card's title, body and choices with the system's speech voices through the Web Speech API, in the card's language, and a strip pauses, stops, steps between lines and sets the speed. A click on a body line jumps the reading there. It reads the same lines as the phone, from the one reading rule both apps share, and stops on the same events: an answer, the card closing or leaving the front, a sound clip, a revision and the switch turned off. No voice is downloaded.

## Why

The captain's plan for reading a card aloud put the Mac part second, after the phone's, and asked both to read one rule.

## Where it lives

src/shared/readAloud.ts (now with lineAt), scripts/generate-frame-read.ts and src/shared/plugins/frameRead.generated.ts, src/shared/plugins/frameReadScript.ts and the bridge's read and read-jump messages (bridge.ts, frameScript.ts, frameController.ts and its reading owner frameReadAloud.ts, the phone card bundles regenerated with the bridge), src/renderer/src/cards (cardReading.ts, cardReader.ts, CardReadAloud.tsx, StackedCard.tsx, ResponseCard.tsx), the readCardsAloud setting (preferences, settingsStore, appearanceActions, AppearanceTab, src/shared/contract-changes/read-cards-aloud.md), the cards.read-aloud keyboard command, English-only catalog words, tests/browser/card-read-aloud.test.tsx, tests/browser/card-menu.test.tsx (the head's button list), tests/e2e/card-read-aloud.spec.ts, docs/card-authoring.md ("Reading a card aloud"), .claude/skills/infinitary-design/components/cards/ResponseCard.prompt.md, the docs-site cards-and-decisions and settings sections, release-notes/changes/read-a-card-aloud-mac.json

## Checked against upstream

Upstream main has no speech code in the window and no command on Option-Command-R. Its card-menu browser test lists the head's buttons, so this fork adds Read aloud to that list, and the design skill's card-menu sentence counts five buttons while Read cards aloud is on.

## For the merge

Keep. If upstream adds its own read-aloud, keep upstream's and drop this one, with the phone's entry (phone-read-a-card-aloud.md).
