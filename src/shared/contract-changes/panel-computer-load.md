The panel read `computers.resources` adds `load` to each computer: its line's runs by task id, state, runs ahead, priority, demand, reason, time waited and time running.
A run id, process facts, launch commands and paths never reach a panel.
A computer that sends no line, as an older work computer does, reads `load: { status: "unknown" }` with no `runs`, never an empty list; an older window shows no `load` at all, which a panel reads the same way.
