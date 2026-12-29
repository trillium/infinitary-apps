# A card's boxes and wires written as data

FORK-99 planned and the captain approved, with "Build part 2 with a careful review", a card figure of boxes and wires written as data and drawn by the app with the layout core of `src/shared/glimmervoidLayout/`.
The captain chose a still drawing made as the card is emitted (a reader needs no update and the agent sees faults in the same turn) and refusal of a card with faults (the agent fixes it before the captain sees it).

What the crewmate and the first mate are now told:

- One sentence in `CARD_AUTHORING` offers the block for box-and-wire figures only, never as a default shape, and lists its fields. That sentence is the home of the field list; a refusal for a malformed block repeats the list beside the field it refused.
- A card whose drawing has a box over a box or a frame title, a wire through a box, or a cut title is refused with each fault and its fix. A box may name in `covers` a box or frame it overlaps on purpose. Crossings, bends and crowded sides are named in the `emit_card` answer and refuse nothing.
- No sentence is removed or altered; `no figure shape is prescribed` (v2.5) and one accent per figure (v2.6) still hold, and `lit` marks the one accented box.

Who is told: a crewmate on a computer that does not list the `card-diagrams` contract change is served the authoring text without the sentence (`CREWMATE_CARD_AUTHORING_WITHOUT_DIAGRAMS`), since its `emit_card` would not draw the block. The first mate runs where the change is.

The fixed context grows by about 150 tokens (characters / 4).
