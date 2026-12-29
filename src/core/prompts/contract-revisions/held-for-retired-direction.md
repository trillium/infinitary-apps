# Work a crew stopped for a standing direction is woken when that direction is retired

The person asked that the first mate wake every task whose last report says it is held for a hold once that hold is lifted, after four tasks stopped for a retired hard-stop direction waited in the backlog for two days.
The host reads the retirement against the stops that write the direction's id and tells the first mate; the first mate judges and starts each task, so the host starts nothing.

What the first mate is now told:

- A new wake, `held-for-retired-direction`: once per task's stay in the backlog and per retirement, when a standing direction is retired and the task's crew stop writes its whole `d:` id. It names the task, the direction with its last wording, the stop's why and until and whether a captain stop was recorded on it, and says to start the task with `update_task` `start_now` and a reason naming the retirement when that is what it waited until, and otherwise to leave it and handle the wait its stop names.
- `app_change` has one more line, `retired-direction-wakes`, the switch in Settings → General, on by default, which it turns on or off when asked.

What a crewmate is now told:

- The report's `stop.why` names a standing direction by its `d:` id.

Homes: the wake's words are the wake's (`src/core/orchestrator/fork_heldForRetiredDirection.ts`), the line is the action catalog's (`src/shared/fork_retiredDirectionWakesActions.ts`), and the crew's words are the report tool's `stop.why` description.
The first mate's fixed context grows by nothing: the wake is served only when it fires, and the catalog is read through `app_state`.
The crewmate's report tool grows by eight words.
