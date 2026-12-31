# The screen command

`screen [list | show | place | scroll]` is the window's own screen moves (`docs/screens.md`,
"Moving what a screen shows"):
`list` names every window and web view page with the card or task record in front,
who pinned it and how far down it is;
`show <screen> --card <id>` or `--task <key> [--tab <tab>]` opens it there,
with `--pin`,
`--unpin` and `--at <point>`;
`place <screen> [--headings]` reads the place and every heading with its fraction and anchor;
`scroll <screen> <point>` goes smoothly to a fraction,
a heading's words,
`#anchor`,
`top` or `end`,
or at once with `--instant`.
The screen is named as `window run --on` names it, and the terminal is not governed by the switch that governs connected programs.
