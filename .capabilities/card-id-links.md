# Card ids in the Conversation and card threads open their card

- Status: kept (compared with upstream main ca8c765a7 and release v0.8.17 df7f49162)
- Commits: `458dca6c6` `c0cb9385e` `71ca3a709` `ad057bb3e` `08dd10ff8` `e34850a8f` `54c9c7e71` `2f4da4089` `ad6c865b3` `78c74f4b4` `33ce72bd0` `94fa57e89` `f2aea12bb` `b7933a6c5` `753200da3` `50805d3dc` `1bc80b2e8` `9632a2dd6` `47dc91724` `720c8a22b` `53b45eba7` `c97be5369` `e1af37781` `2a37e0908` `e1e5ba67e` `0997ae405` `def3f1cfd` `688e62d0e` `7ea520565` `e28a0eebe` `68017b895` `3c19ca331` `3e28fa481` `a3e183fef` `6180d89b1` `e12a5c42c` `c4b8756cb` `fe7d346da` `60c082be5` `c65d3a283` `229a4e089` `b1aeafb38` `59513e343` `0e44856cd` `565d38989` `29ba39ac6`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A card id the first mate or a crewmate writes in a Conversation reply or a card's thread, such as `card-fm-13-dd1cb9`, becomes a link on the iPhone, iPad, Mac and web view once the computer confirms it keeps that card (the `inf:cards:named` read). An id it does not keep, such as `card-in-front`, stays text. A tap, click or Enter opens the card as the Conversation's tile does: one on the stage comes forward, one put aside comes back, an ended one opens as a past card, and a past card opened from a thread returns to that thread on Hide. On the phone, the task keys of the board's tasks in those words link too and open the task's record. The reply line above the message box stays a door to the Conversation.

## Why

Cards were named in words people could not follow without searching for them. The captain asked for card references to turn into links "so I can navigate to them easier" (FORK-157's plan, approved with every question as proposed: keys yes, words as the id written).

## Where it lives

src/shared/cardRefs.ts (the id rule), the `inf:cards:named` read (`EndedCards.named` in src/core/orchestrator/endedCards.ts, reached from src/core/dispatcher.ts) and its contract change, src/renderer/src/cards/LinkedText.tsx (which contains upstream's `KeyedText`; the Conversation's settled words use it) and cardLinks.ts, `openCardFromConversation` in src/renderer/src/app/stackActions.ts, ios/Infinitary/InfinitaryApp/PhoneCardLinks.swift, PhoneLinkedWords.swift in the phone kit, `PhoneMessageContext.openCard` in PhoneWorkspace.swift, the design skill's Card ids rule, docs/composer.md, docs/ios.md, docs/card-threads.md, docs/keyboard.md, release-notes/changes/card-ids-as-links.json

## Checked against upstream

Upstream main's Conversation and card threads draw card ids as plain text, and it has no `inf:cards:named` read.
The words in `PhoneLinkedLine` keep their two `contentShape`s through a merge: without the first an iPhone or iPad drops most taps on the first few points of a link that starts a reply, and without the second VoiceOver's target shrinks to the words, which the talk-compose part checks (`leadingLinkOpensFromItsEdge` in ios/Infinitary/InfinitaryUITests/fork_PhoneJourney+LinkEdge.swift).

## For the merge

Keep, unless upstream links card ids itself; then keep upstream's read and rule and drop this one. The fork's phone words and the Mac's `LinkedText` share one id rule, so a change to the rule on either side changes both and the generated phone fixtures.
