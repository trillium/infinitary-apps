# A connected program's status switch

`connector/connector.json` may carry `statusOff: true` beside `services`,
the person's Let programs read the first mate's status turned off (`docs/connector.md`,
"The first mate's status");
it is written only while the switch is off,
and a write with the switch on leaves it out.
An earlier build serves no `first_mate_status` tool, so the field changes nothing there; its next write drops it, so a later build reads the switch on again and the person turns it off again.
This build reads a file without it, or with any value but `true`, as the switch on.
The format revision therefore stays at 1.
