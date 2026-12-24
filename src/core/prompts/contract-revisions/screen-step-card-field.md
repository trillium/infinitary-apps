# emit_card takes screen_step, and card authoring tells every author to mark a card for the captain's screen

FORK-1511's approved plan, part screen-step-mark: the cards that need the captain's hands on a screen say so in a typed field, so a window queue and a connected guide can work them one at a time.

What the first mate and a crewmate are now told:

- `emit_card` takes an optional `screen_step` with `where` (a computer's name, `phone` or `task browser`), `kind` (sign-in, code, password, privacy-switch, secrets, terminal, by-hand, look), `open` (a page address, a System Settings pane address or a command) and `why_only_you`. An unknown kind is refused naming the kinds that pass. Home: the top-level parameter's description (`CARD_PARAMS.screen_step`), which also says the app marks browser hand-offs, Secrets cards and steps with a terminal command or a site itself.
- Card authoring, for every author: mark a card whose next step needs the captain's hands on a screen, and keep the captain's part to what only they can do (passwords, codes, privacy switches, Secrets ticks, physical steps), leaving the rest to the guide that walks them through the marked cards. Home: `CARD_AUTHORING` (`src/core/prompts/cardContract.ts`), once.

The host reads only typed facts to mark a card itself: a browser hand-off, a Secrets keep or bring card's id, and a required step's terminal command or site; it reads none of a card's words. The fixed context grows by about 120 tokens for the first mate and the same for a crewmate (one sentence of authoring text and one parameter description).
