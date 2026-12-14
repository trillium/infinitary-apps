# The one search

One search finds a card (open or closed, from any author), a task in any state and a knowledge entry by the words in its body as well as its title.
Command search (⌘K), `infinitary-axi search`, the connector's `search` tool and the `search` parameter of the `tasks` tool the first mate and crewmates read all ask the same read, `inf:search:everything` (`src/shared/search.ts`, `src/shared/channels/search.ts`).

## What it matches

Every word typed must appear, in one record, as the knowledge index matches words: lower-cased, with English word forms (`searchTerms`, `src/core/knowledge/search.ts`), plus a number of two digits or more and a task key as written.
It matches the words a record holds and no others: a word the record never uses finds nothing, so "retro" does not find a review that says "history".
A person who does not know the record's words tries several related ones, and a `since` date narrows a crowded result; an agent's tool description says the same.

Per record the index holds:

| Record | Words |
| --- | --- |
| Card | its title, the words its body shows (text, figure labels and captions, the words behind a picture; never a script, a style or a hidden field), its thread, and what the captain chose or answered |
| Task | its key, title, goal, the captain's words, its reports and its outcome |
| Knowledge entry | its title, aliases and text, read from the knowledge index itself; directions stay out |

A card's row carries the key of its task, so a card hit and a task hit open the same task.

## The read

In: `words`, `kinds` (card, task, knowledge), `state` (open, closed or any; a task is open or closed as the board counts it), `project`, `since`, `until`, `limit` and `cursor`.
Out: rows of `kind`, `id`, `key`, `title`, `state`, `project`, `when`, `where` (the first place every word matched) and `snippet`, with `total`, the next `cursor` and `building`, true while the index is still being first built.
A title or key hit comes first, then the newer.
Knowledge has no project and no open or closed, so a filter on either leaves it out.

## The index

`SearchService` (`src/core/search/searchService.ts`) paces the indexer and merges the three kinds.
The index is one SQLite file with an FTS5 table (`porter unicode61`, the knowledge index's tokenizer) at `search/record-search.db` in the data folder, written only by the record process (`RecordIndexer`, `SearchIndex`), which reads the record through its own read-only connection, so no read runs on the main thread.
The task events whose words it reads have a partial index (`task_events_search_words`, `src/core/storage/queryIndexes.ts`), so the pass seeks.
A step compares each card's and task's fingerprint (lengths and counts that move whenever its words do) and reindexes only the changed ones, newest first, in slices of at most 40 ms; a queue still draining is not planned again until it empties, and the indexer rests two seconds when nothing waits, so a change is searchable within a few seconds.
Deleting the file loses nothing: the next step rebuilds it (so does a file SQLite cannot open), and it deletes removed text from its pages (`secure_delete`), and an index of another `SEARCH_INDEX_FORMAT` is deleted and rebuilt the same way.
The Settings purge and reset delete it, and it is rebuilt from what the record then holds.
The record's saved format is unchanged, so an older build opens the data after this one ran (`docs/saved-data-compatibility.md`).

## Where it is asked

- **Command search** lists, after the commands, **Cards** (open ones its body words found, after the title matches), **Earlier cards**, **Tasks** and **Knowledge**, up to five each; a row opens the card, the task's record or the Knowledge browser.
  Typing rests briefly before it asks, and one character asks nothing; it asks one read for each group, so newer cards never leave Tasks or Knowledge empty, and Enter on an Earlier cards row shows the card as a past card.
- **`infinitary-axi search <words>`** takes `--kind`, `--state`, `--project` (a key, name or id), `--since`, `--until`, `--limit` and `--cursor`.
- **The connector's `search` tool** is under the read ability; a program limited to one project is refused it, since the tool reads every project's records (`docs/connector.md`).
- **The `tasks` tool's `search`** lists the tasks whose own words or cards' words match, best first, with `project` and `status`; a computer that runs work sends it only to a home that lists `tasks-search` (`src/shared/contract-changes/tasks-search.md`).
