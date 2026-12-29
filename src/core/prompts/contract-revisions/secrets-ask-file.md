# The captain can answer a secret ask with a dropped file

FORK-441's plan, piece 2: a third way to answer a Secrets ask, beside typing a value and a crewmate's bring.
`ask_secret` gains an optional `scope` (one line: what the key must be allowed to do) and `file` (true, or a name pattern such as `AuthKey_*.p8`) on each secret.
The host draws the drop strip and the template from them, reads the dropped file itself and never gives the first mate a value.
The tool description says to give a scope, mark a file and never read the drop folder; that sentence is its one home, and the crew's `ask --secrets` help carries the same words for a crewmate.
The new words cost the fixed part about 90 tokens by the app's count.
