# The first mate moves the captain's screens

FORK-1875, part first-mate-moves of FORK-1806's approved plan, whose mover answer was "Also the first mate, so \"show me\" works by voice".
`app_change` gains the asked actions `screen-show` and `screen-scroll`, and `app_state` gains the reads `screens` and `screen-place`.
They are the moves a connected program's `show` and `scroll` make on a window or web view page, made as the first mate and under the same Settings switch, Let programs move what your screens show; the switch off refuses a move in its own words and leaves the reads.
The action lines own the rules and nothing else is served: use them when the captain asks to see something on a screen or to be pointed at a part of a card, name the screen by an id the read lists, and say in the reply which screen moved and where.
The record marks each move as the first mate's: the catalog's one feed line and operation, and a pin it holds reads "first mate" to the captain and to a program.
The two new action names and the two read names move the fixed part by a few tokens, inside its budget.

The ledger entry that comes with it:

FORK-1875. app_change gains screen-show and screen-scroll (asked), and app_state reads screens and screen-place: the first mate opens a card or a task's record on a screen, pins it, reads how far down it is and scrolls smoothly to a fraction, heading, anchor or edge, under the programs' moves switch.
