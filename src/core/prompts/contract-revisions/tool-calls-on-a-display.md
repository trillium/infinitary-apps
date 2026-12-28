# The first mate turns tool calls on a display on or off

FORK-1031: the captain asked that every Infinitary tool call and command show on their display, with the command that ran and the data it returned, like a program they already watch there.
`app_change` gains the action `tool-activity`, with the value `{ enabled }`.

What the first mate is now told:

- `app_state`'s line for `tool-activity` says it turns on or off the live page of each tool call and command, that it is on by default, and that off forgets every call shown and closes the page.
- It runs when the captain asks, in any form, like the other `asked` lines, and takes back to the value it replaced.

Homes: the rule is the catalog line's; the `app_change` description gains only the action's name in its list.
The host records each call itself; the first mate is told nothing about the page's routes or who reads it.
