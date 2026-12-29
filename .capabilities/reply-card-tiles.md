# A reply in the Conversation keeps a tile for each card it acted on

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `e170afb46` `efcdf2d3c`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Under a first mate reply in the Conversation, on the Mac and in the iPhone and iPad sheet, a tile names each card that turn showed, revised, closed or answered, in the order it acted; a press opens that card. The cards come from the message's saved delivery facts (`replyCards` in conversationRead.ts) as an optional `cards` field on a message round, and on a reply round for a line typed under the first mate's own card, which leaves out that card's own tile. Tiles show under the reply, while the reply is still coming, and under an earlier message of a steered turn that never gets a reply. A reply that only names a card in words keeps none, and a home from before the field sends none.

## Why

A reply often acts on cards without naming them in its words, so the captain had no way from the Conversation to reach the cards a turn showed or answered.

## Where it lives

src/shared/conversation.ts (`cards` on the message and reply rounds), src/core/storage/conversationRead.ts (`replyCards`), src/renderer/src/app/ConversationCard.tsx and conversation.css, the iPhone's PhoneConversation.swift and PhoneConversationSheet.swift, the phone test readings scripts/generate-phone-conversation.ts records (PhoneConversation.generated.json for iPhone and Android), src/shared/contract-changes/conversation-reply-cards.md, docs/composer.md, docs/ios.md, the docs site's the-first-mate page, and the tests in tests/e2e/scenarios/replyCardTiles.ts, tests/e2e/lastTurn.ts, tests/helpers/phoneSentRows.ts and PhoneJourney+SentRows.swift

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no `replyCards` and no `cards` on a message round; their ConversationCard.tsx draws a tile only for the card a press or a typed line acted on. Upstream's ConversationCard.tsx commits since the recorded sync point (716db455c, 5859bd128, a6d730480) reword the view-start line and open the Cards view at Waiting on you; none draws tiles under a reply.

## For the merge

Keep, unless upstream draws a reply's cards itself; then keep upstream's and drop this one. Through a conflict in ConversationCard.tsx, keep both upstream's Cards view opening and the reply tiles, and regenerate PhoneConversation.generated.json with scripts/generate-phone-conversation.ts rather than merging it.
