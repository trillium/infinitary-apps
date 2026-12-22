# One morning note holds the notes that ask nothing, and their tasks close

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

Each morning from 7:00 AM, the crewmates' notes from the day before that ask nothing, and have no other card open about their task, go into one first mate note, Notes from yesterday: one line per note naming its task, then every note's words under a fold. Each note is then read through its own button as the app's press, which closes its task as the captain's press would. The decision model's `note-digest` use keeps out a note whose words name work still to do; it is on by default, and turning it off is the feature's only switch. An answer note reads Got it, not Done, while another card with choices is open about its task, so Done can no longer retire an unanswered plan card.

## Why

Notes that ask nothing piled up on the stack one by one, each needing its own press before its task could close.

## Where it lives

src/core/decisions/noteDigest.ts (the fork's own file), one wiring block in services.ts with its field in coreServices.ts and its stop in index.ts, `readForDigest` and `turnRunning` in crewSupervisor.ts, the `host` press and the Done guard in cardService.ts (`pressNote`, `readNote`, `finishAnswer`, `answerNoteForTask`), the `note-digest-day` row in settingsStore.ts, the `note-digest` entry in src/shared/decisionUses.ts and DecisionsGroup.tsx, `noteDigestHour` in standIns.ts, docs/card-threads.md ("The morning digest"), docs/decision-models.md ("The uses"), docs/saved-data-compatibility.md ("The morning digest's day") and the docs site's cards-and-decisions page

## Checked against upstream

Upstream main 7fdd090c2 has no digest of notes and no `note-digest` use (git grep for "noteDigest" and "morning digest" finds only an automation rule a test names Morning digest), and its `answerNoteForTask` names an answer note whatever else is open about the task.

## For the merge

Keep. Re-add the hook lines if upstream reshapes `CardService.pressNote`, `finishAnswer`, `answerNoteForTask` or `CrewSupervisor.pressNote`, and keep `note-digest` last in `DECISION_USE_IDS` after upstream's own uses.
