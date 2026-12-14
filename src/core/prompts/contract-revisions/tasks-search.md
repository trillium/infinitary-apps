# The tasks tool searches a task's whole record

FORK-450's approved plan, part one-search: the captain asked for one search over every card, task and knowledge entry, and an agent that looks for earlier work had only `text`, a substring over a task's title and goal.
The captain chose exact word matching for the search: it reads no model and does not widen a word the record never uses.

The first mate's and every crewmate's `tasks` tool gains one optional parameter, `search`.
It takes words that must all appear in a task's title, goal, the captain's words, reports or outcome, or in the words of one of its cards, and lists those tasks best first: a title or key hit, then newer.
It combines with `project` and `status`, and a list answers the same compact rows as any other.
The rule lives in that one parameter's description; no prompt line repeats it.
The fixed context grows by the parameter's description, about 40 tokens (`tests/firstmate-fixed-context.test.ts`, `tests/crewmate-fixed-context.test.ts`).
