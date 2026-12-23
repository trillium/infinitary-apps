# A card's code block names its language

FORK-966 found that a card's code block gets code scopes (function, class) only with a `language-*` or `lang-*` class or a `data-language`, and none of 201 code blocks in 143 saved cards named one.
`CARD_AUTHORING` gains one sentence beside the card's prose-classes line: a block of code is `<pre><code class="language-ts">`, naming one of 12 of the 13 languages the app parses (jsonc, which parses as json, is left out), and a block with no language class gets no code scopes.
The sentence speaks for every project and names no setting of this repository.
It is the only home of the rule; the host changes nothing.
The fixed part grows by about 63 tokens.

The ledger entry that comes with it:

FORK-1015: a card's code block names its language, so code scopes answer on real cards.
