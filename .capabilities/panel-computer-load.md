# A panel reads each computer's line of waiting runs

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `eab63356b`
- Upstream change: none
- Present in the tree: `src/shared/panelLoad.ts` `src/shared/panelLoad.test.ts` `src/shared/contract-changes/panel-computer-load.md`

## What

The panel read `computers.resources` gives each computer a `load`: its line's runs by task id, state, runs ahead, priority, demand, reason (`disk` when the disk holds it), time waited and time running. A computer that sent no line reads unknown with no runs, never an empty line. Run ids, process facts, commands and paths stay out.

## Why

A panel showing where work waits needs each computer's line, and the projection dropped it, so no panel could see it.

## For the merge

The fork's lines in upstream's files are: the `PanelComputerResourcesWithLoad` type import and `panelComputerLoad` from `./panelLoad` in `src/shared/resources.ts` (the load orders import on the line beside them is upstream's); the `load: panelComputerLoad(computer.load)` line in `panelComputerResources`, whose return type and doc comment the fork changed too; the optional types in `src/shared/personal/contracts.ts` beside upstream's `computerContracts` split; and a few sentences in docs and the personal-panel skill. The projection lives in `src/shared/panelLoad.ts`.

## Where it lives

`src/shared/panelLoad.ts`, `src/shared/resources.ts`, `src/shared/personal/contracts.ts`, `docs/personal-panels.md`, `docs/heavy-runs.md`.
