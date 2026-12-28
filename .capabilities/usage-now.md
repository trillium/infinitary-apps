# Crew and account use, read now

- Status: kept (compared with upstream main b4af8dca6)
- Commits: `49227a12c` `c996c7cf1`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/usage/usageNow.ts` `src/core/dispatcher/usageNowHandlers.ts` `src/core/connector/usageTool.ts` `src/core/axi/usageCommand.ts` `src/shared/usageNow.ts` `docs/usage-now.md`

## What

One read, `inf:usage:now`, answers how many crewmates work now and, for each inference account, when it was last used, on which model, for which task and on which computer, with its calls in 24 hours, the crewmates working on it and the percent of each allowance window used.
It is served as the connector's `usage` tool (read ability), as `infinitary-axi usage [--json]`, through the local door's `POST /command`, and as `GET /usage.json` on the web view's tailnet address to the captain's own devices with no key.
It sits behind Settings, Integrations, Connected services, Serve crew and account use, on by default; its words are English only.

## Why

The captain wanted an easily consumable API, "like a JSON", from Infinitary's own records of who is working and when each inference account was last used, which Duet can read.
Before it, a crewmate read the database by hand.

## Where it lives

src/core/usage/usageNow.ts, src/core/dispatcher/usageNowHandlers.ts (a one-line spread in src/core/dispatcher.ts), src/core/orchestrator/crewFacts.ts (`workingTasks`), src/core/connector/usageTool.ts (hooked into connectorTools.ts), src/core/connector/store.ts (`usageOff`), src/core/axi/usageCommand.ts (hooked into captainCommands.ts), src/main/webView/webView.ts and start.ts (`/usage.json`), src/renderer/src/settings/ConnectorUsageRow.tsx, src/shared/usageNow.ts, docs/usage-now.md

## Checked against upstream

Upstream main b4af8dca6 has no such read: its `v_usage_v1` view lists calls and names Claude accounts only as "Account N", and nothing answers the last call per account.

## For the merge

Keep. It rides on the connector entry (axi-connector.md) and the keyless owner check of the web view entry (web-view.md).
