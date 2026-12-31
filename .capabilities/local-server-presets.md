# Ollama, llama.cpp and MLX presets in the Custom API form

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `21c688f83` `75a3dfc8f` `7a781c703`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The Add a custom API form offers Ollama, llama.cpp server and MLX server buttons. A button fills the name, the server's usual address, Chat Completions and no key, then lists the server's models. Each model added starts Free and kept to Simple work only, and a llama.cpp server's window is read from its /props.

## Why

A local model should take one press to connect, and a small local model should not be handed hard work.

## Where it lives

src/renderer/src/accounts/CustomPresets.tsx, customApiPresets.ts, CustomApiForm.tsx (a small hook), src/core/pi/customApiCheck.ts, customApiAccounts.ts, src/core/routing/remoteSimpleOnly.ts, docs/custom-api.md. Small hooks in upstream files: src/core/routing/modelSlots.ts (Simple work only narrows the starter, listed and signed-in rungs in upstream's `fallback()`), src/core/pi/customApiTransport.ts, src/core/dispatcher/signInActions.ts, src/core/homeAccountStartup.ts, src/core/services.ts, src/shared/customApi.ts, scripts/second-copies-ledger.ts, src/renderer/src/accounts/CustomApiFormModels.tsx, src/renderer/src/accounts/customApi.css and the accounts word files in every language. The fork's own files: CustomPresets.tsx, customApiPresets.ts, useHomeSimpleOnly.ts and src/core/routing/remoteSimpleOnly.ts.

## Checked against upstream

Upstream's form has no presets and no per-model Simple work only fact on a custom line.

## For the merge

Keep. CustomApiForm.tsx is an upstream file; the fork's change there is the preset row, one effect and the line fields.
