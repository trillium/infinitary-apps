# A panel reads each computer's line of waiting runs

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `eab63356b` `00bd9296d`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/panelLoad.ts` `src/shared/panelLoad.test.ts` `src/shared/contract-changes/panel-computer-load.md`

## What

The panel read `computers.resources` gives each computer a `load`: its line's runs by task id, state, runs ahead, priority, demand, reason (`disk` when the disk holds it), time waited and time running. A computer that sent no line reads unknown with no runs, never an empty line. Run ids, process facts, commands and paths stay out.

## Why

A panel showing where work waits needs each computer's line, and the projection dropped it, so no panel could see it.

## For the merge

The fork's lines in upstream's files are one import and one `load: panelComputerLoad(computer.load)` line in `panelComputerResources` (`src/shared/panelResources.ts`), `panelLoad.ts` in the card code list of `scripts/phone-card-modules.ts`, the optional `load` field on each computer of `PanelComputerResources` in `src/shared/personal/computerContracts.ts`, where upstream moved that type, the optional types (`PanelComputerLoad`, `PanelComputerLoadRun`, `PanelComputerResourcesWithLoad`) in `src/shared/personal/contracts.ts`, and a few sentences in docs and the personal-panel skill. The projection lives in `src/shared/panelLoad.ts`.

## Where it lives

`src/shared/panelLoad.ts`, `src/shared/panelResources.ts`, `scripts/phone-card-modules.ts`, `src/shared/personal/contracts.ts`, `src/shared/personal/computerContracts.ts`, `docs/personal-panels.md`, `docs/heavy-runs.md`.
