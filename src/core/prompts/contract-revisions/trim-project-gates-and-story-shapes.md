# Serve a story's risk and required-action shapes once, and the gates tool's words once

The prompt-budget check on main went red when the project map's `project_gates` tool joined every crewmate's tools: the largest crewmate reading (Claude, a pull request at the Careful level) went from 33,784 to 34,051 tokens against its 33,792 budget, and six other readings went over with it.
The tool's own words are 112 of its 267 tokens, so trimming them alone could not pass.

This change takes upstream's story-shape move from 8e5c38d527 word for word, ahead of the merge that brings it: as a typed tool, `prepare_change`'s `story` leaves `risk` and `requiredActions` open and says they take `emit_card`'s shapes, which a session on tools already holds in the same turn.
The story's own sentence adds the one key `emit_card`'s words leave out, that a step's `completion` names its `kind`.
Commands keep the whole shape, since a command's help is read alone, and the host still parses the whole draft and names the field it refuses.
That commit's other parts (the stops line's move to `infinitary-stops-axi add --help`, and the `read_workflow` and `download_artifact` wording) are not taken.
Then `project_gates` drops the words its own fields already say.

The largest crewmate reading now reads 33,391 tokens, 401 under its budget; the first mate's core is unchanged at 21,636.
It stops short of the 90% target (30,412): the rest is upstream's text, which the next upstream merge replaces, the fork's sentences an earlier trim already shortened, or text a test holds word for word.
Neither budget changes, and no protected sentence does.

## Schema fields the comparison does not list

`node scripts/served-sentences.ts` reads descriptions only, and the story's `risk` and `requiredActions` carry none of their own.
As a tool, the story stopped serving these fields of its schema, which commands still serve:

- `risk`: the seven dimensions, each with `level` (low, medium or high) and `why`.
  Mark: moved, a true repeat: emit_card's `risk` says "Key each of the seven dimensions to {level, why}" and names each dimension and level.
- `requiredActions[]`: each step's fields, and the fields inside them.
  Mark: moved, a true repeat: emit_card's `required_actions` names each one.
- `requiredActions[].completion.kind`.
  Mark: kept: emit_card's words never name this key, so the story's own sentence does: "a step's completion as {kind: manual|device-version|terminal} with that kind's fields".

`src/core/pi/crewmateTaskTools.test.ts` checks that the words served on tools name every field and fixed value of both shapes, and that a malformed risk or required action is still refused, naming its field, on Pi and on Claude.

## Marked served sentences

From `node scripts/served-sentences.ts`' comparison of main with this change, crewmate only.
The bridged command-help lines repeat the tool lines they bridge and carry the same marks.

1. tool prepare_change · story
   - Before: "requiredActions entries follow emit_card's required_actions rules; keep crew work in afterMerge."
   - After: "risk and requiredActions take emit_card's risk and required_actions shapes and rules, a step's completion as {kind: manual|device-version|terminal} with that kind's fields; keep crew work in afterMerge."
   - Mark: kept, and wider: it now also points to emit_card for risk and names completion's kind.
2. tool project_gates
   - Before: "record adds one result to a gate's history: gate id, status (passes, partly, fails or unchecked), one line of evidence, and the commit the check ran on."
   - After: "record adds one result to a gate's history."
   - Mark: dropped "gate id, status (passes, partly, fails or unchecked), one line of evidence, and the commit the check ran on" as a repeat; each field still says its own part: `gate` "record: the gate's id from read", `status`'s values passes, partly, fails and unchecked, `evidence` "record: one line saying what you saw and where, 300 characters at most" and `commit` "record: the commit the check ran on".
3. tool project_gates
   - Before: "Record only what you checked yourself, never a guess; the app works the stage out of results."
   - After: "Record only what you checked yourself, never a guess."
   - Mark: dropped "the app works the stage out of results"; it described what the app does and asked nothing of the crewmate, which has no way to set a stage.
4. tool project_gates
   - Before: "The project defaults to your task's."
   - Mark: dropped as a repeat; `project` says "A project's name or key; your task's by default".
5. command infinitary-change-axi prepare · --story
   - Mark: as 1.
6. command infinitary-task-axi gates
   - Mark: as 2, 3 and 4.
