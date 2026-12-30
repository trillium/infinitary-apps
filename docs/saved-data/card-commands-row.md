# The card commands settings row

The settings store may carry a `cardCommands` row:
`on` (Run card commands from any window) and a `terminals` map from a computer's id to a terminal (`herdr`, `wezterm`, `iterm` or `system`; `docs/required-actions.md`, "Run on a computer from any window").
An earlier build never reads the row, and its settings writes leave other rows alone, so it keeps showing Run in Terminal as before.
A row an earlier build lost reads in this build as the switch on and each computer's default terminal.
No database migration runs and the format revision stays 1.
