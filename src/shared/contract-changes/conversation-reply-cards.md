# A reply keeps the cards it acted on

A conversation round of kind `message` may carry `cards`: the cards the first mate showed, revised, closed or answered in a card's thread while it answered that message, each as a round's card already is (`conversationCardSchema`), in the order it acted on them and each once (`src/shared/conversation.ts`).
They come from the message's saved delivery facts (`captain_asks.delivery_facts`), so a reply that only names a card in words carries none, a card deleted since it acted carries none, and an action about work, a setting or a record is no card.
A view draws one tile under that reply for each, which opens its card; a home from before sends no `cards`, and a view from before ignores it.
The phone draws the same tiles under the reply, from the same field (`docs/ios.md`, "Talk and tasks").
A round of kind `reply` for a line typed under the first mate's own card may carry `cards` the same way, leaving out the round's own card, which is its tile above.
