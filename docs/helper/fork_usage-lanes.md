# A task's own usage lane

In this fork the captain can say exactly which allowance a task uses (fable-cw5.53.2):
"how do we explicitly use an exact usage bucket from an exact subscription lane".
A lane is one account of one computer and one exact model.
The two together decide which allowance windows the work draws on,
so a launch names all three and the task is pinned to all three.
It builds on a task's own account (`docs/helper/fork_task-own-account.md`): every check and refusal there applies here too.

- **The setting.**
  `WorkShape.model_ask` holds the exact model (`provider/id`) beside `account_ask`,
  and the same id is written as `override_model_id`,
  which is how routing reads it.
  Both are on the task's record, so they outlive a restart.
  `account any` clears the pin; the model then stays named and can be changed again.
- **How it is asked.**
  The first mate's `update_task` with `account`, `runs_on` and `override_model_id` in one call, with `start_now` to start it.
  A connected program's `new_task` and `start_task` with `account`, `computer` and `model` (`docs/connector.md`, "Starting a task").
  The model is named by its id or in plain words such as "Fable week" or "Fable 5.2" (`laneModelOf`):
  a family word stands for the newest model of that family the account lists,
  the answer says which one,
  and words that fit two families are refused with the ids to choose from.
- **Which buckets a lane uses** (`laneReading`, `src/core/computers/fork_laneAsk.ts`).
  It reads the account's own allowance reading by the rule routing reads it with (`classifyProviderWindows`, `scopeAppliesToModel`):
  the windows every model draws on, such as the session and the week,
  and the windows of that model alone, such as Fable weekly.
  What the reading leaves out is said in words and never filled in:
  a missing 5-hour session,
  a reading that lists no model's own week (so whether Fable has one there is not known),
  and a refusal whose week names no model.
- **What is refused beyond the account's own refusals.**
  A model the account does not list, or an account that has not said which models it serves.
  A model its own Use when rule holds now: naming a model passes over that rule for any other task, and a pin never does.
  A computer whose version does not list `fork-only-asked-model`, since its client could answer on another model.
  An account on Only when I say is refused while it is not Prefer for crew work, as at any pick.
- **Never another model.**
  A start whose model would be any other is refused (`ASKED_MODEL_NOT_SERVING`), and so is a client that opens on another.
  Every move is refused with "asked to run on one model" (`modelMoveLeavesAsk`):
  the captain's or the first mate's switch,
  a carry-on after a limit,
  a repair at another level and a reroute when a level's models change.
  Claude Code hands a refused turn to another model by default, Fable's to Opus;
  a pinned task's session turns that off and keeps its subagents on the same model (`SessionSpec.onlyModel`).
  Should a client answer on another model all the same, its turn is stopped and the timeline says so (`fork_laneStop.ts`).
- **A spent bucket.**
  The task waits for the reset, and the answer and the timeline say so.
  It never starts on credits: an account past its allowance reads as spent for a pinned task, whatever Keep going on credits says.
- **What the record says.**
  The timeline line "Only model" names the model, each bucket, how much of it was used at the launch and when it resets.
  A connected program's `task` answers `lane`: `asked`, `ran_on` and `kept`, which is false when it ran on anything else.
- **The list.**
  `usage_lanes` answers each account of each computer, the models placed at a level, their buckets,
  and whether a launch would start now, wait or be refused, and why (`lanesNow`, `src/core/orchestrator/fork_lanes.ts`).
  The verdict is the launch's own check, so the list and the launch agree.
- **Not covered.**
  A review or a part a pinned task leads to is a task of its own and is routed as any other.
  Claude Code's own small calls, such as a summary of a command, use a small model that draws on the session and the week every model shares, never on another model's week.
  A turn already running when its allowance ends may finish on credits when the account itself has extra usage switched on at Anthropic.
