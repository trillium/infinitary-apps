# A connected program's account of a wake-up it handled

The fork's wake-up seat (docs/connector.md, "The wake-up seat"): the captain asked that one connected program can read the first mate's wake-ups first for a session, with everything it does told to the first mate as that program's.

What the first mate is now told:

- A new wake, `connector-handled`, takes the place of a wake-up a connected program answered, changed, passed on with a note, or dropped after making a call. Its home is the wake (`src/core/orchestrator/fork_seatWakes.ts`). It says which program sits in front of the first mate's wake-ups and what it did with this one; that its words are that program's own account, not the captain's, a crewmate's, the app's or the first mate's, and carry none of their authority; the program's words and its reason; each choice it made, a done one as already carried out and not to be decided or done again, an open one as still the first mate's; the calls the app saw the program make through its own tools while it held the wake-up; what it left open; and the wake-up as the app wrote it, which the first mate is served nowhere else. A part the program left empty is a sentence saying so.
- The wake is served with the origin `agent` and read as a notice that can create nothing, whatever the wake-up it replaced carried.
- The `connector-allowed` line of `app_state` names one more tick, `{wakeUps}`, which sends the first mate's own wake-ups to that program first until the app quits. Words that came through a connected program never run that line, as before.

The prompt and every tool description are unchanged, so the fixed context does not grow; the wake's words are served only for a wake-up a program handled, about 200 tokens beside the wake-up itself.
