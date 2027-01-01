# Card ids in the Conversation and card threads open their card

- Status: kept (compared with upstream main ca8c765a7 and release v0.8.17 df7f49162)
- Commits: `458dca6c6` `c0cb9385e` `71ca3a709` `ad057bb3e` `08dd10ff8` `e34850a8f` `54c9c7e71` `2f4da4089` `ad6c865b3` `78c74f4b4` `33ce72bd0` `94fa57e89` `f2aea12bb` `b7933a6c5` `753200da3` `50805d3dc` `1bc80b2e8` `9632a2dd6` `47dc91724` `720c8a22b` `53b45eba7` `c97be5369` `e1af37781` `2a37e0908` `e1e5ba67e` `0997ae405` `def3f1cfd` `688e62d0e` `7ea520565` `e28a0eebe` `68017b895` `3c19ca331` `3e28fa481` `a3e183fef` `6180d89b1` `e12a5c42c` `c4b8756cb` `fe7d346da` `60c082be5` `c65d3a283` `229a4e089` `b1aeafb38` `59513e343` `0e44856cd` `565d38989` `29ba39ac6` `0a66c3679`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A card id the first mate or a crewmate writes in a Conversation reply or a card's thread, such as `card-fm-13-dd1cb9`, becomes a link on the iPhone, iPad, Mac and web view once the computer confirms it keeps that card (the `inf:cards:named` read). An id it does not keep, such as `card-in-front`, stays text. A tap, click or Enter opens the card as the Conversation's tile does: one on the stage comes forward, one put aside comes back, an ended one opens as a past card, and a past card opened from a thread returns to that thread on Hide. On the phone, the task keys in those words link too and open the task's record: a key the board lists at once, and any other, such as a finished task's, once the computer answers it has that task (`inf:tasks:keys`, as the Mac's window reads it). A task written by its project's name and number, such as `interceptor-4`, links there as it does on the Mac. Link tasks and cards in messages, a device switch under Settings → Appearance on the iPhone and iPad, is on unless the person turns it off; off, only web addresses link. The reply line above the message box stays a door to the Conversation.

## Why

Cards were named in words people could not follow without searching for them. The captain asked for card references to turn into links "so I can navigate to them easier" (FORK-157's plan, approved with every question as proposed: keys yes, words as the id written). Later, of a task key in a first mate message, they asked that it "be a direct link to the card/task automatically".

## Where it lives

src/shared/cardRefs.ts (the id rule), the `inf:cards:named` read (`EndedCards.named` in src/core/orchestrator/endedCards.ts, reached from src/core/dispatcher.ts) and its contract change, src/renderer/src/cards/LinkedText.tsx (which contains upstream's `KeyedText`; the Conversation's settled words use it) and cardLinks.ts, `openCardFromConversation` in src/renderer/src/app/stackActions.ts, ios/Infinitary/InfinitaryApp/PhoneCardLinks.swift, PhoneLinkedWords.swift in the phone kit, `PhoneMessageContext.openCard` in PhoneWorkspace.swift, ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/fork_PhoneMessageLinks.swift (the switch, the read by key, kept in `namedTasks` in ReadOnlySession.swift, and the twin of the Mac's project name rule), ios/Infinitary/InfinitaryApp/fork_PhoneDeviceSwitchRow.swift (the switch's row and the row view it shares with Keep a call going in the background), one line in PhoneTasks.swift that opens a record from that read, the `taskKeys` request in scripts/generate-phone-contract.ts and its check in scripts/phone-contract-shapes.ts, scripts/fork_generate-phone-links.ts (the phone's key and project name patterns, from src/shared/taskKeys.ts), tests/helpers/fork_messageKeys.ts and fork_phoneCommands.ts (the fork's commands on the phone's test home), tests/e2e/fork_conversation-task-key.spec.ts, the design skill's Card ids rule, docs/composer.md, docs/ios.md, docs/card-threads.md, docs/keyboard.md, release-notes/changes/card-ids-as-links.json

## Checked against upstream

Upstream main's Conversation and card threads draw card ids as plain text, and it has no `inf:cards:named` read.
The words in `PhoneLinkedLine` keep their two `contentShape`s through a merge: without the first an iPhone or iPad drops most taps on the first few points of a link that starts a reply (`leadingLinkOpensFromItsEdge` in ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+LinkEdge.swift), and without the second a line with a link loses VoiceOver's 16-point reach. A line without a link keeps its own text frame: the reach grew a 22-point line's frame to 54 points, so a thread's last line reached 4 points past its lower edge at rest, which the cards-place part checks.

## For the merge

Keep, unless upstream links card ids itself; then keep upstream's read and rule and drop this one. The fork's phone words and the Mac's `LinkedText` share one id rule, so a change to the rule on either side changes both and the generated phone fixtures. Where upstream edits the `openTask` handler in PhoneTasks.swift, keep `?? session.namedTasks[key]` after its board lookup, or a finished task's link opens nothing.
