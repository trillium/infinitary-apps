# A screen step's input and the screen lock

What a card needs from the captain's screen (`docs/card-authoring.md`, "A card for a screen step") may carry whether it needs pointer or keys.
That is the optional `input` inside the step's existing JSON, so no migration adds it, and a step saved without it reads as taking no screen lock.
A build from before `input` reads a step that carries it as no step at all, since it reads the column strictly and leaves off what it cannot read (`screenStepOf`):
the card draws as before, with no tag, and a card that build writes again keeps no step.
A desktop that lists `card-screen-step` but not `card-screen-step-input` is sent the step without `input` or `waitsFor`, and so is such a home by a computer that runs work.
The screen lock saves nothing:
the first mate's computer remembers who holds each screen in its own process,
and `waitsFor` is set only on the copies of the cards it sends its views (`EndedCards.stack`), never on a card it writes.
