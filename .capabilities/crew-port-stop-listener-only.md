# Crewmates stop a server by ending only the program listening on its port

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `e43ab0075`
- Upstream change: none

## What

Crewmates are told to stop a server by its port by ending only the program listening on it.

## Why

lsof -ti tcp:PORT lists clients too, and one stop ended the app.

## Where it lives

src/core/pi/piResources.ts (CREWMATE_STOPS_LINE), docs/leftover-programs.md

## Checked against upstream

Upstream's piResources.ts shares none of the fork's added lines. Adjacent: 6148d4d19 lets a task cancel its own heavy runs and forbids stops by command text; it does not cover a port stop.

## For the merge

Keep. The served line is in a conflicting prompt file. v0.8.18 shortened `CREWMATE_STOPS_LINE`; the merge took upstream's wording and put the fork's port sentence back after its "only stops what it borrowed" sentence, where piResources.crewmate.test.ts reads it.
