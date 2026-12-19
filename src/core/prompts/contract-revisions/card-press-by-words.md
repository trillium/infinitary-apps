# The first mate presses a card's button on the captain's words

A person who works by voice asked that what they type or say act like their clicks.
Part one let their cited words run settings acts; this part lets the first mate press a declared button on an open card.

What changed for the first mate:

- `app_change` gains the line `card-press`: `value` is the card id, its version (`<revision>/<lifecycle>`), the button id and answers by question name. It runs only with `from` citing the captain's own typed words.
- A press on a card read at another version presses nothing and answers with the card as it is now.
- A danger or discard button reads back first and presses only on a later call citing a newer typed message.
- A button that needs the card's own typed fields or an administrator's password refuses and the host brings the card to the front.
- A connected program's words press only with its `answer` ability and the ticks the button's consents need.
- An answer written in words (a Something else row, `anything_else` or a free-text field) must be quoted from the cited words, and a readback names the answers it will send.

The line text grows by about 220 tokens of fixed context (characters / 4).
Homes: `src/shared/cardPressActions.ts` (the line) and `src/core/connector/cardPress.ts` (the refusals).
