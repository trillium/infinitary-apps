# The app tells a card's author when it ended the card because it no longer applied

The captain asked for cards that are live but no longer relevant to be found, and the plan they approved has the app end such a card in place when a typed fact behind it has moved and a decision model is sure.
The author of that card, a crewmate or the first mate, would otherwise go on waiting for an answer to a card that no longer asks one.

What the first mate and a crewmate are now told:

- One wake, "The app ended your card ...", sent once per card and opening, naming the card's id and title, the fact that moved and when (in the third person: "the captain wrote a message ..."), and whether the captain had seen the card, so it stays on their stack as an ended card, or had not, so it left the stack. It says to show the card again under the same id with what changed if the question still matters, and to carry on if nothing is needed. The first mate's copy opens with the `[fm-op]` mark and names `emit_card`.

Home: the wake only. No prompt text, tool name or parameter changes.
The fixed context does not grow.
