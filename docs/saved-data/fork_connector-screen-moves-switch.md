# A connected program's screen-moves switch

`connector/connector.json` may carry `moveOff: true` beside `services`,
the person's Let programs move what your screens show turned off (`docs/screens.md`,
"Moving what a screen shows");
it is written only while the switch is off,
and a write with the switch on leaves it out.
An earlier build serves no `show` or `scroll` tool, so the field changes nothing there; its next write drops it, so a later build reads the switch on again and the person turns it off again.
This build reads a file without it,
or with any value but `true`,
as the switch on,
and reads an edit of the field written while it runs as it reads an edited grant ("A grant written into the connector's file" in `docs/saved-data-compatibility.md`).
The format revision therefore stays at 1.
