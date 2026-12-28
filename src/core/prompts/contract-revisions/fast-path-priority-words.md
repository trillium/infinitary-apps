# Priority 0 is the captain's fast path

The captain asked for a fast path label (the plan answering "Plan a fast-path label that moves work up the load line", part fast-path-press). The window now has a Fast path press that writes priority 0 as the captain, and the heavy-run line already starts a waiting run of a priority 0 task before every other run.
The one home is `create_task`'s `priority` description, which `update_task` and `spawn_crewmate` already point to ("As create_task's priority."): it now says 0 is the captain's fast path, that the task's waiting heavy runs go ahead of every other run in each computer's line, that a running run is never stopped, and that room and memory pressure are still checked.
No served sentence is removed or altered; one sentence is added to the parameter description, about 45 tokens.
`node scripts/served-sentences.ts` lists the `priority` description as altered with its earlier words kept.
