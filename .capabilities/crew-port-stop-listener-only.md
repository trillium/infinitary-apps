# Crewmates stop a server by ending only the program listening on its port

- Status: superseded (compared with upstream release v0.8.23 6808758448)
- Commits: `e43ab0075` `5a0a9744c`
- Upstream change: `3d96fe63e`
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Crewmates are told to stop a server by its port by ending only the program listening on it.

## Why

lsof -ti tcp:PORT lists clients too, and one stop ended the app.

## Where it lives

src/core/pi/piResources.ts (CREWMATE_STOPS_LINE), docs/leftover-programs.md

## Checked against upstream

Upstream's piResources.ts shares none of the fork's added lines. Adjacent: 6148d4d19 lets a task cancel its own heavy runs and forbids stops by command text; it does not cover a port stop.

## For the merge

Keep. The served line is in a conflicting prompt file.

## Superseded

Upstream v0.8.23's 3d96fe63e rewrote `CREWMATE_STOPS_LINE` to stop a server only by its job id, its registered stop or its listener alone, never by program name or every process on its port.
The rebuild on v0.8.23 takes upstream's sentence; the fork's test of the listener-only sentence now holds upstream's wording, and docs/leftover-programs.md describes it.
