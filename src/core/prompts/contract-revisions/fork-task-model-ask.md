`update_task`'s `account` description gains one sentence (fable-cw5.53.2, the captain's ask to use "an exact usage bucket from an exact subscription lane"; fork only).
It says: `override_model_id` in the same call pins that one model too, so only its allowance is used.
Behaviour that changes with it: `account` and `override_model_id` in one call used to name a model a later move could still change; the two now pin the task to both, and every move to another model is refused until `account any`.
No served sentence is removed, and no other tool, wake or context line changes.
The refusals are tool answers (`src/core/computers/fork_launchOn.ts`, `src/core/computers/fork_laneAsk.ts`).
The first mate's fixed context grows by about 20 tokens.
