# One search over cards, tasks and knowledge

- Status: kept (nothing in upstream main or release v0.8.18 searches a card's body, a closed card or a task's reports)
- Commits: the commit titled feat(search): one search over cards, tasks and knowledge
- Upstream change: none

## What

One read, `inf:search:everything`, finds a card (open or closed, from any author), a task in any state and a knowledge entry by the words in its body as well as its title. Every word must appear; title and key hits come first, then newer. A search index in a file of its own beside the record (`search/record-search.db`, SQLite FTS5 with the knowledge index's porter tokenizer) is written only by the record process, which reads the record through its own read-only connection in slices of at most 40 ms; deleting it, or the Settings purge and reset, loses nothing because it is rebuilt. The record's saved format does not change.

The doors: command search lists Cards, Earlier cards, Tasks and Knowledge after its commands; `infinitary-axi search`; the connector's `search` tool under the read ability, limited to a project's cards and tasks for a client of one project; and a `search` parameter on the `tasks` tool of the first mate and every crewmate, sent to a computer that runs work only when its home lists the `tasks-search` change.

## Why

The review card "Where you struggle with Infinitary" could not be found by "experience", "retro" or "two weeks": its title lacks them and nothing searched a card's body or a closed card. The captain chose exact matching over a model that widens the words, so a word the record never uses finds nothing.

## Where it lives

docs/search.md, src/core/search (searchIndex.ts, recordIndexer.ts, searchService.ts, visibleWords.ts), src/shared/search.ts, src/shared/channels/search.ts, src/core/recordReads, src/renderer/src/app/CommandSearch.tsx with everythingSearchRows.ts and useEverythingSearch.ts, src/core/axi/captainCommands.ts, src/core/connector/connectorTools.ts, src/core/tasks/taskQuery.ts, src/core/pi/taskTools.ts, src/shared/contract-changes/tasks-search.md, src/core/prompts/contract-revisions/tasks-search.md

It adds one `find` to upstream's `KnowledgeStore` and `KnowledgeWindow`, a `search` member to the services and a `searchPath` to the record process's open message, and edits upstream's dispatcher.ts, index.ts, services.ts, ipc.ts, windowApi.ts, preload/api.ts, workTools.ts, helper/toolCallbacks.ts and homeCrew.ts at one place each, plus `shellSearch*` words in all 11 catalogs and one sentence on the Cards and decisions docs page in every language.

## Checked against upstream

Upstream main e217a3e23 and v0.8.18 have command search over open cards by title, project, key and author only, `task search` over key, title and goal, and the knowledge index's own search; none reads a card's body, a closed card or a task's reports.

## For the merge

Keep. Through a conflict in upstream's command search, keep the Earlier cards, Tasks and Knowledge rows after Cards, and keep `search` beside `recordReader` in the services. Regenerate docs/contract.json and the phone's message files with their scripts rather than merging them.
