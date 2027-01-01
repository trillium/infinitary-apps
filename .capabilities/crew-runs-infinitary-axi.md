# Let the crew's programs read and leave notes with infinitary-axi

- Status: kept (compared with upstream main 736d425cd)
- Commits: `fa3aab60d` `65958c93c` `7b22a5fc0`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/settings/InboxCrewRow.tsx` `src/shared/contract-changes/command-crew-switch.md`

## What

Let the crew run it, a second switch under the Infinitary command in Settings, Integrations, off until the captain turns it on, decides whether a program a crewmate started may run `infinitary-axi`. The switch is a file of its own, `crew` (0600), in the inbox's folder (`Inbox.crewMay`, `Inbox.letCrew`), set by the window's request `inf:integrations:command-crew:set` and removed by Delete in Data. No request through the command reaches that one; a program that writes the file itself turns the switch on (docs/axi-commands.md, "The crew's programs"). The launcher no longer refuses a shell that carries `INFINITARY_AXI_KEY`; it adds the header `x-infinitary-crew` (`AXI_CREW_HEADER`), and the door (`CommandDoor.serve`) decides (`askerOf` reads upstream's `callerRefusal` for an unreadable caller): a crew request, marked or found by `loopbackCaller` from the system's side, is refused with help naming the switch while it is off, and while it is on reaches only `crewReaches` (read-effect requests the command reaches), `watch`, and the inbox's `note` and `receipts`. Changes and `mcp` stay refused for the crew (`crewChangeRefused`), so nothing the crew asks is recorded as the captain's.

## Why

The captain chose to let a crewmate run an install step that sends one test note through `infinitary-axi`, such as a pull request watcher's install, instead of handing every such step back, and to keep that choice in a switch of its own, off at first.

## Where it lives

src/core/axi (commandDoor.ts, channel.ts, protocol.ts), resources/axi-bin/infinitary-axi and its identical copies, src/core/integrations/providers/inbox.ts, src/core/dispatcher/integrationHandlers.ts, src/core/dispatcher.ts, src/shared (integrations.ts, channels/signIns.ts, actionCoverage.ts, windowApi.ts, contract-changes/command-crew-switch.md), src/preload/api.ts, src/renderer/src/settings (InboxCrewRow.tsx, IntegrationsTab.tsx, integrations.css), every language's settings.json and the regenerated phone files, docs/axi-commands.md ("The crew's programs"), docs/integrations.md, the docs site's integrations page in every language, the regenerated contract.json, and the tests src/core/axi/captainCommands.test.ts, src/shared/ipc.test.ts and tests/e2e/integrations-command-crew.spec.ts, and the commands-arm case of upstream's tests/antigravity-crew-eval.test.ts, adapted to the fork's launcher

## Checked against upstream

Upstream main 736d425cd has no `command-crew`, `crewMay` or Let the crew run it words; its launcher still refuses a shell that carries `INFINITARY_AXI_KEY`, and its door still refuses every crew program. Upstream's commits since the recorded sync point that meet this change do other work: f7c00bda0 adds `PERSON_HERE_CHANNELS` to `commandReaches` in commandDoor.ts (a yes at a computer that only the person there gives); 09830652d moves dispatcher.ts's integration handlers to src/core/dispatcher/integrationHandlers.ts, a file this change already has with the same bodies, since dispatcher.ts on the fork's main had passed the 1,800-line warning line (1,801 lines before the move, 1,762 after); f0b45730f and 425982126 rework IntegrationsTab.tsx and its imports; 1cc6bc21b, aaed26178 and a85508599 edit other parts of channel.ts.

Upstream's v0.8.20 adds tests/antigravity-crew-eval.test.ts, whose case "reaches only its case's isolated host in the commands arm" runs `infinitary-axi tasks` in an evaluated program's shell, which carries the case's `INFINITARY_AXI_KEY`, and expects the launcher's refusal "is for you, never for the crew"; upstream main c6e78e76da still expects it. The fork's launcher refuses no such shell: it looks for the person's door under the data folder the run names (`leaveTaskShell`, scripts/evals/caseChannel.ts), finds none and answers "Infinitary is not open" with `NO_CHANNEL`, so that case asserts the fork's answer instead.

## For the merge

Keep. In commandDoor.ts both sides add a last condition to `commandReaches`: keep both, upstream's `!PERSON_HERE_CHANNELS.has(channel)` and the fork's `channel !== "inf:integrations:command-crew:set"`. Without the fork's, `infinitary-axi` itself could turn the switch on; `crewReaches` builds on both. Both sides add src/core/dispatcher/integrationHandlers.ts: take upstream's and keep the fork's `inf:integrations:command-crew:get` and `:set` handlers beside `inf:integrations:inbox-link`, with one `...integrationHandlers(` line in dispatcher.ts. In IntegrationsTab.tsx, keep the `InboxCrewRow` import through the conflict in the import block, and its row last in the Infinitary command box. Keep the launcher's crew header in place of upstream's `INFINITARY_AXI_KEY` refusal in every copy of the launcher, and keep `person()` in channel.ts without the task-key refusal, since the door now decides. In tests/antigravity-crew-eval.test.ts, keep the commands-arm case's assertion that the person's command exits 1 with "Infinitary is not open" and `NO_CHANNEL` in place of upstream's "is for you, never for the crew", through any conflict there: with upstream's line, that case fails against the fork's launcher. Keep the channel names `inf:integrations:command-crew:get` and `:set` and the `crew` file name exactly as homes saved them. Regenerate contract.json and the phone files with their scripts rather than merging them.
