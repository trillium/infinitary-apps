# Step diagrams also draw top to bottom on narrow cards

FORK-115 planned and the captain approved, with "Step diagrams the app lays out" and "Build part 1 with a careful review", a top-to-bottom drawing of a card's step diagram for a narrow card, such as a phone held upright.
The captain chose the drawing the app makes from the diagram's data over one the author draws by hand.

What the crewmate and the first mate (in its on-demand figures guide) are now told:

- The paragraph in `CARD_AUTHORING` that offers a diagram as data (FORK-99) gains a sentence after it: a diagram whose boxes are all `"step"` or `"aside"` is also drawn top to bottom and shown on a narrow card. That sentence stays the only home of the diagram rules.
- Nothing else is said. The app writes the second drawing and its size rule; a fault in the left-to-right drawing refuses the card and names which drawing; a fault only in the top-to-bottom one keeps the left-to-right drawing alone, and the answer says why; and the `emit_card` answer says why a diagram with a box placed at a point or near another keeps one drawing.

No sentence is removed; the diagram sentence only gains one after it.
The crewmate's card rules grow by about 25 tokens (characters / 4); the first mate reads the sentence only in its figures guide, so its fixed context does not grow.
