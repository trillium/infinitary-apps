# Promised steps stay open

FORK-1158's part promised-steps, which the captain approved ("We should also build that"; "keep promised next steps as open items").
On Dec 22 a first mate's note told the captain what it would do next, the conversation condensed, and nothing carried the promise across: the steps lived only in the note's words.

What the first mate is now told:

- `emit_card` takes `owes`: on a note or thread reply that answers a captain message, each step it still owes, as `[{title, goal}]`, or `[]` when nothing is owed. The app files each step once as a task assigned to the first mate. It is listed in the context's `firstmate_tasks` with `promised_for_message`, handed over by the ready sweep, and stays until `settle_task` closes it with evidence or `update_task` drops it with a reason.
- A note for a captain message that has no work started and leaves `owes` out is refused once, saying to pass the steps or `[]`. A decision card is never refused.

The host reads no card words: it files only the typed list and checks only typed facts about the message. A revision of the same note files nothing again, since each step's message, card and place are its id. The result of the write names the tasks filed, or says why none were.
Settings, Intelligence has the switch Keep promised steps open, on by default; off, `owes` is ignored and nothing is refused.

Home: the `owes` parameter on `emit_card`; the refusal's words are the one rule that says to pass the list. The context row's `promised_for_message` names the message.
The first mate's fixed context grows by about thirty tokens for the parameter's description.
