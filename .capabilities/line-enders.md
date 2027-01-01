# Line enders send a dictated message

- Status: kept (upstream has no line enders)
- Commits: `d8f497f6c` `35b0ab79b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneLineEnders.swift` `ios/Infinitary/InfinitaryApp/fork_PhoneLineEnderField.swift` `ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+LineEnders.swift` `tests/helpers/fork_phoneLineEnders.ts` `src/shared/fork_lineEnderCases.ts` `scripts/fork_generate-phone-line-enders.ts` `src/shared/lineEnders.ts` `src/shared/lineEnders.test.ts` `src/renderer/src/design/core/useLineEnder.ts` `src/renderer/src/design/core/dictated.ts` `src/renderer/src/app/lineEndersState.ts` `src/renderer/src/settings/LineEnderRows.tsx` `docs/composer.md` `tests/browser/line-ender-message.test.tsx` `tests/browser/line-ender-overlay.test.tsx` `tests/browser/line-ender-reply.test.tsx` `tests/browser/line-ender-crewmate.test.tsx` `tests/browser/line-ender-settings.test.tsx`

## What

A message box whose last word is a line ender (bravely, beverly, gravely, briefly or lap by default) is tinted for a second, then drops the word and sends the rest. It works in the first mate's box, the card layer's box, a card's reply and the Crewmate tab, on Mac and Linux desktop and in the web view, and in the iPhone and iPad app's message box, card reply and task message box; the Android app has none. On the phone, words and a line break that arrive together send too, because a dictation keyboard with a line ender of its own, such as SayType, takes the word out and leaves a line break; a Return pressed by hand keeps adding a line. Settings → Keyboard → Line enders switches it and edits the words; it is on by default and saved as `settings.lineEnders`.

## Why

A person who dictates with another app, or by voice control, can send without reaching for the keyboard.

## Where it lives

src/shared/lineEnders.ts (the match and the catalog line), src/renderer/src/design/core/useLineEnder.ts (the wait), a small hook in src/renderer/src/design/core/ComposerField.tsx, src/core/storage/settingsStore.ts and the `inf:settings:line-enders` channels, src/renderer/src/settings/LineEnderRows.tsx, docs/composer.md, and the catalog words, English only (`.capabilities/english-only/messages.txt`).

## Checked against upstream

Upstream has nothing that sends a message on a spoken word.

## For the merge

Keep. Regenerate the phone contract, `docs/contract.json` and the compiled messages after the merge.
The phone reads the setting through `ReadOnlySession.readLineEnders` and the `line-enders-settings` change; upstream edits to a phone field must keep its `lineEnder` modifier and `typed` binding.
The phone journeys' steps live in `fork_PhoneJourney+LineEnders.swift`: keep the one call to each, in `composeAndSend` in `PhoneJourney+TalkCompose.swift` between `verifyTakeBack` and `verifyInterrupt` (`verifyLineEnder`, `verifyLineEnderSetting`, `verifyLineBreakEnder`, `verifyCardReplyLineEnder`: each sends a message, and upstream's steps before them read the last message sent; the first types into an empty message box, and `verifyInterrupt` leaves a draft in it) and in `PhoneJourney+TalkTasks.swift` (`verifyLineEnderSteer`, after the iPad's `recordPinStaysReachable`, since the steer box holds Tab while it has the keyboard), the test home's three hooks for `tests/helpers/fork_phoneLineEnders.ts` in `tests/helpers/phoneHome.ts` (its controls, `lineEnders.heard` and `lineEnders.command`), that helper's line in `scripts/affected-phone.ts`, and the owner rows in `scripts/fork_phone-part-owners.ts`.
`scripts/phone-work.json`'s `talk-tasks` amounts count the steer step's screen reads; its `talk-compose` amounts are main's and do not count the four compose steps yet, whose share is still to be added from a phone check of every part (FORK-2322). Where upstream changes a counted line, take its amount and add the steps' share again from a phone check of that part.
`lineEnders.heard` stays where the computer takes each of the phone's asks, beside `moveReach.heard`; the helper's controls read no request, so the place of the `lineEnders.command` line among the other helpers' lines does not matter.
Upstream edits to `ComposerField.tsx` must keep its `useLineEnder` calls: the change handler, composition end, Enter and the long paste.
The `line-enders` Settings place in `src/shared/settingsPlaces.ts` must stay with its row.
