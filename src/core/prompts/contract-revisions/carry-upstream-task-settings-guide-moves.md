# Rare task settings read from the guides, carried from upstream

The rebuild on upstream v0.8.23 put the first mate's fixed-context reading at 29,457 tokens, 153 past its 29,304 budget: upstream v0.8.23 reads 29,180, and the fork's own features add the rest.
Upstream main's 8987a379e (bring the first mate back under budget) moves five rare task settings out of tool text into the delivery and task-settings guides the first mate already reads.
This revision carries those moves word for word, ahead of the merge that brings them, so the next merge meets the same lines.
The first mate now reads 28,984 tokens.

Not carried: 8987a379e's move of `app_change`'s action list to the state read. The fork already serves that action as a plain name whose values `app_state` lists, so there is no list left to move.

The field names, accepted values, consent rules and the guide list's triggers do not change.

## Marked served text

- **Moved:** `spawn_crewmate` shape `unsafe_data_reader` now says "True only on a read-only task, given the read-only constraint, whose brief reads words strangers can write. Read task-settings before choosing it."; the task-settings guide holds its whole rule, `create_task`'s `unsafe_data_reader` included.
- **Moved:** `spawn_crewmate` `leave_merging_to_project` now says "See the delivery guide before setting merging from a direction or leaving it to the project."; the delivery guide holds its whole rule.
- **Moved:** `move_task` `stay_from` now says "Keep this task on its computer (task-settings guide)."; the task-settings guide holds its whole rule.
- **Moved:** `update_task` `direction` now says "Record the standing direction id (d:...) behind this edit; see the delivery guide for autonomy."; the delivery guide holds the rest, with the start direction holds.
- **Moved:** `update_task` `override` now says "Pass or withdraw soft holds on the captain’s words (delivery guide)."; the delivery guide holds its whole rule.
- **Kept:** the guide list and its triggers, with two added sentences naming the moments for the moved rules: "Task-settings also covers choosing an unsafe data reader or keeping work on its computer. Delivery also covers passing soft holds or applying a merge direction at start."
- **Dropped:** no instruction.

The first mate's ledger names each moved rule's new home (`tests/firstmate-ledger/fork_action-catalog-carried.ts`).
