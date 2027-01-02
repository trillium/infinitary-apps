A card's optional `screenStep` may carry the optional `input`: `pointer` when the step needs real mouse or keyboard input on its screen, `none` when it does not.
It may also carry the optional `waitsFor`, the id of the card holding its screen, which a home sets on the cards it sends its views while the screen lock holds that step back and Show screen steps is on; no author writes it.
A home leaves `input` and `waitsFor` out of the screen steps it sends a desktop that lists `card-screen-step` but not this change, in the card list and in card search answers, since that desktop reads a step strictly; a phone ignores them.
The work request `inf:work:card` carries `input` only to a home that lists this change; an older home gets the step without it.
A side without this change reads every step as taking no screen lock.
