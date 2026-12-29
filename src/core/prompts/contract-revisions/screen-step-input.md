# A screen step says whether it needs pointer or keys, and such a card waits for its screen

FORK-1935, the captain's words relayed on Dec 28: only point-and-click tasks take a screen lock before the captain is asked for a go, so no two of them overlap, while tasks that work through Infinitary's own actions or Interceptor without clicking or typing run alongside.

What the first mate and a crewmate are now told:

- `emit_card`'s `screen_step` takes a required `input`, `pointer` or `none`; a step without it, with another value, or with `pointer` at the task browser is refused naming what passes. Home: the top-level parameter's description (`CARD_PARAMS.screen_step`), which names the two values; the refusals say what each means.
- Card authoring, for every author: input is pointer when the step needs real mouse or keyboard input on that screen, the captain's or an agent's, and none for Infinitary's own actions, the task browser or Interceptor without clicking or typing; a pointer card waits while another task's pointer step at its screen is open, so keep it open while the screen is in use, the go asked in its thread or by the guide and its button ending the step. Home: `CARD_AUTHORING` (`src/core/prompts/cardContract.ts`), one sentence after the screen step's own.
- A crewmate whose card waits for its screen hears it in the emit answer, with the card that holds the screen, and that it reaches the captain once that task's such steps there end or are put aside. Home: the crewmate card emit answer (`screenWaitWords`).

The host reads only typed facts: the step's `input` and `where`, the open cards' age, task and whether the captain put them aside, and which task held each screen at its last read. The fixed context grows by about 90 tokens for the first mate and the same for a crewmate (one sentence of authoring text and two words of the parameter).

The altered sentences, from `node scripts/served-sentences.ts --base 974af7c9948`:

1. Crewmate and first mate, tool `emit_card` · `screen_step`, and the crewmate's `infinitary-card-axi emit` · `--screen-step`: kept. It says all it did and adds "input (pointer or none)" between kind and open.
