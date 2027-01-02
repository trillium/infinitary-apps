# Tool calls on a display

- Status: kept (compared with upstream main 7fdd090c2)
- Commits: `ca48c2d76` `a88230110` `090dc6b88` `5bf9c6888` `2e666b8ea` `47aa06ae8` `9914f10bf` `b49d41314`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

Every tool call the first mate, a crewmate and a connected program makes, and every `infinitary-axi` command and `POST /command` request, is recorded when it ends: what ran, who called it, ok or error, how long it took, its redacted arguments and what came back, clipped. A request of the command that can carry a key, such as a custom connection's or a code host's, shows its name without its arguments or answer. The newest 200 stay in memory. The first mate's computer serves them at `/live` on port 47625, on loopback and its Tailscale addresses, GET only, to this computer and the captain's own untagged tailnet devices, as a page a Sidecar display shows. Settings → Integrations has a switch, Tool calls on a display, on by default; off forgets every call, stops the sends and closes the listener. Each call also goes to the fleet's OpenTelemetry listener as an `infinitary.tool.call` log record (src/core/toolActivity/fork_listenerSender.ts and fork_listenerFormat.ts, docs/tool-activity.md), with the same switch; only a packaged home sends, and a computer without the sender token file sends nothing. A computer that runs work sends its placed crewmates' calls, and a window that controls the first mate sends its door's commands, to the first mate's feed, which keeps them under the same switch with that computer's name.

## Why

The captain's display already shows beads-bridge's tool calls live; they asked for the same view of every Infinitary tool and the command-line tool, each call with the command that ran and the data it returned.

## Where it lives

src/core/toolActivity/toolActivity.ts (the feed), src/core/toolActivity/fork_listenerSender.ts and fork_listenerFormat.ts (the listener's sender), src/core/toolActivity/credentialRequests.ts (which requests show by name alone), src/core/toolActivity/sendHome.ts and src/main/toolActivity/windowCalls.ts (other computers' senders), src/main/toolActivity/feedServer.ts and livePage.ts (the listener and page), src/shared/toolActivity.ts, src/shared/workToolActivity.ts (the work request), src/shared/toolActivityActions.ts (the `tool-activity` catalog line), src/renderer/src/settings/ToolActivitySection.tsx, src/shared/contract-changes/tool-activity.md, src/shared/contract-changes/tool-activity-elsewhere.md, src/core/prompts/contract-revisions/tool-calls-on-a-display.md, docs/tool-activity.md, the docs site's integrations page

It edits files shared with upstream with one hook each: src/core/orchestrator/firstmateAgent.ts (the seat's tools), src/core/orchestrator/crewSession.ts (`servedCrewmateSpec`), src/core/connector/connector.ts (tools/call), src/core/axi/channel.ts (`person`, `handle`), src/core/axi/commandDoor.ts and src/core/axi/httpCommands.ts (who asked), src/core/index.ts, src/main/app.ts, src/core/storage/settingsStore.ts, src/shared/channels/settings.ts, src/core/dispatcher.ts, src/preload/api.ts, src/preload/readableRequest.ts, src/shared/windowApi.ts, src/shared/actions.ts, src/shared/panelChanges.ts, src/shared/panelSettings.ts, src/renderer/src/settings/IntegrationsTab.tsx, tests/e2e/launch.ts, src/core/helper/sessionHostOpen.ts (a placed crewmate's tools), src/core/helper/conversations.ts (the sender's start and stop), src/core/placed/placedRequests.ts (the home's keeping), src/shared/work.ts, src/shared/channels/ownWindow.ts, src/shared/ipc.ts (`PROGRAM_ONLY_CHANNELS`), src/shared/actionCoverage.ts, src/main/shell.ts (`syncDoor`), src/main/view/viewBackend.ts (`sendToolActivity`), tests/e2e/workComputerSecrets.ts (the home's environment), vitest.config.ts (the placed-crewmate test's own worker)

## Checked against upstream

Upstream main 7fdd090c2 has no feed of tool calls and no listener for one; its web view serves the window and the log page, not calls.

## For the merge

Keep. Re-add the hook lines if upstream reshapes the first mate's seat, `servedCrewmateSpec`, the connector's tools/call, `AxiChannel.person` and `handle`, the tool binding in sessionHostOpen.ts, `PlacedRequests.answer` or `Shell.syncDoor`.
