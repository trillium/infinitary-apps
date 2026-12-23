# A complete context after a fold carries a short index

FORK-1158's part short-reload, the captain's "We should also build that": on the record of Dec 22 the context after a condense held 395,250 characters (crew 181,433, open cards 109,414), about 45,000 tokens more than a short one, and 13 condenses followed in 32 minutes.

What the first mate is now told, while the Short reload after a condense switch is on (the default):

- A complete context, after a fold and in a new conversation, lists the crew as running tasks (key, status, title cut at 60 characters) and the other started tasks as keys by status; open cards as id, title and whose turn; and the captain's open messages with the unanswered and not-started ones first, 80 characters of words each, the rest as a count. Repositories, project scopes, directions, computers, schedules, tasks assigned to the first mate and quota stay whole: no read returns a repository's delivery or a scope's words, so an index of them would lose facts. The other started tasks are `key=task_id` by status, since a later `removed` names task ids. A title is cut before it is marked.
- `DELIVERY_COMPLETE` and `FOLD_RECOVERY` say the rows are short, that a task is read whole by key with `tasks` and a card or message by id with `open_work`, and that no full `open_work` read is needed.
- The saved view still records every full row as held, so a later context sends a row that changed whole and nothing else.

With the switch off the context is today's text, byte for byte.

Homes: the index shape is the context block (`src/core/orchestrator/foldIndex.ts`); the two lines of wording are the context's own `delivery` and `recovery`, and name tools through `seatTool`.
The fixed context grows by one enum value alone: `short-reload` joins `app_change`'s action enum (a few tokens). `ACTIONS["short-reload"].line` (`src/shared/shortReloadActions.ts`) is served only when the first mate reads `app_state`: it says Short reload after a condense (Settings, General) can be turned on or off when the captain asks. The index wording itself is served in a context block, not in the prompt.

Served sentences removed or altered (`node scripts/served-sentences.ts`), first mate: none. The two lines are new constants beside the unchanged `DELIVERY_COMPLETE` and `FOLD_RECOVERY`, served only while the switch is on.
