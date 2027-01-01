# The screen command

`screen [list | show | place | scroll]` is the window's own screen moves (`docs/screens.md`,
"Moving what a screen shows"):
`list` names every window,
web view page and phone with the card or task record in front,
who pinned it,
how far down it is,
whether the card is maximized and what it has open over the screen;
`show <screen> --card <id>` or `--task <key> [--tab <tab>]` opens it there,
with `--pin`,
`--unpin` and `--at <point>`,
and sizes the card with `--maximize` or `--restore`,
and opens one of its pictures with `--picture <number>` or closes what is open with `--close-picture`;
`place <screen> [--headings]` reads the place and every heading with its fraction and anchor;
`scroll <screen> <point>` goes smoothly to a fraction,
a heading's words,
`#anchor`,
`top` or `end`,
or at once with `--instant`.
An iPhone or iPad takes no pin,
and scrolls to a fraction,
`top` or `end`.
The screen is named as `window run --on` names it, and the terminal is not governed by the switch that governs connected programs.
