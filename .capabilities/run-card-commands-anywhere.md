# A card's command runs on a computer from any window

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/shared/fork_cardCommands.ts` `src/core/terminalStep/fork_cardTerminals.ts` `src/core/terminalStep/fork_directRun.ts` `src/core/terminalStep/fork_cardCommandsHome.ts` `src/core/dispatcher/fork_cardCommandsHandlers.ts` `src/renderer/src/settings/fork_CardCommandsGroup.tsx` `src/renderer/src/cards/fork_runOverSshVariant.ts` `src/shared/contract-changes/card-commands-anywhere.md`

## What

A step that declares a command shows Run on a computer in every window, the web view and both phone apps, and the captain's typed words can press it. A press runs the exact command at once, with no Return, in the terminal Settings, Devices, Card commands picks for that computer (Herdr where installed, else WezTerm, else the system's own; WezTerm and iTerm also offered where installed; a computer that lacks the pick opens its own default). The window closes on exit 0 and stays open otherwise; the card comes back at a password prompt, after two minutes and on any failure, and a second order by run id hears the end. A computer that is not connected or runs an older build refuses the press. A window joined from another computer that also offers Run over SSH draws it as a secondary button beside Run on a computer, so the card keeps one primary button. The switch Run card commands from any window is on by default; off, Run in Terminal behaves as before.

## Why

The captain, on a phone, could only copy a command a card told them to run themselves, and asked for a way to run it in the terminal they designate on the connected computer.

## Where it lives

src/shared/terminalStep.ts, src/shared/publishedContract.ts, src/core/terminalStep/terminalSteps.ts, src/core/terminalStep/opener.ts, src/core/terminalStep/wrapper.ts, src/core/terminalStep/startTerminalSteps.ts, src/core/connection/terminalStepCompatibility.ts, src/core/connection/connection.ts, src/core/orchestrator/hostOps.ts, src/core/connector/cardPress.ts, src/core/helper/run.ts, src/core/storage/settingsStore.ts, src/core/prompts/fleetWork.ts, src/renderer/src/app/stage/StackedCard.tsx, scripts/generate-phone-contract.ts, docs/required-actions.md ("Run on a computer from any window")

## Checked against upstream

Upstream's Run in Terminal opens only from a window in front of a computer and waits for Return; it has no direct run, terminal choice or contract change of this name.

## For the merge

Keep. It adds small hooks to upstream's terminal step files; the bulk lives in the fork-owned files above. If upstream changes `TerminalStepRun` or `runInTerminal`, keep the `direct`, `terminal` and `forward` fields and the `waiting` result.
