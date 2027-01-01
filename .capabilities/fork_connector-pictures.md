# A connected program hands over pictures with its words

- Status: kept (compared with upstream main 876de5239)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/connector/fork_connectorPictures.ts` `src/core/tasks/fork_programPictures.ts`

## What

`talk_to_first_mate`, `reply`, `steer_task` and `new_task` take up to four pictures, in the shape `choose` and `done` take, and they reach the first mate's message, the card's thread and the crewmate as the message box's own do. A picture comes in base64 or by the path of a picture file on the first mate's computer, which carries one too large for a request, such as a phone's screenshot; a program limited to one project names no path. A task started with pictures keeps their copies on its own record, so its crewmate gets them whenever it starts.

## Why

A connected program had the captain's iPhone screenshot and could only describe it: the four calls took text files or nothing, and only a button press took pictures.

## Where it lives

src/core/connector/fork_connectorPictures.ts (the one shape, and the read of a path), src/core/connector/connectorTools.ts (`call` and the tools), src/core/connector/newTaskTool.ts, src/core/connector/fork_toolLayerShares.ts, src/core/orchestrator/fork_moveStartedTask.ts (`connectorTaskMoves`, which now wires `startTask` too), src/core/tasks/fork_programPictures.ts, src/core/tasks/taskCapture.ts (one line in `pictures`), src/core/services.ts, scripts/timeline-readers.ts (the note's key among those a long timeline keeps), docs/connector.md ("Pictures"), docs/task-capture.md, docs/saved-data/fork_program-pictures.md

## Checked against upstream

Upstream main 876de5239 has no src/core/connector, and no upstream issue or pull request asks for pictures from a connected program. Everything under the connector is upstream's and unchanged: `inf:converse`, `inf:cards:reply` and `inf:task:steer` already take pictures, and `TaskIntake.commission` already takes a caller's writes beside the new row (`alongside`).

## For the merge

Keep. In upstream's taskCapture.ts keep the line in `pictures` that reads a `note` event; where upstream gives `note` events pictures of its own, read both. It rides on the connector entry (axi-connector.md) and the new task entry (connector-new-task.md).
