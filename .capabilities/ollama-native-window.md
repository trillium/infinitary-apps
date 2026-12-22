# A Custom API connection to Ollama runs on native chat with a window that never cuts a prompt

- Status: kept (compared with upstream v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

A Custom API connection whose server answers as Ollama prepares an app-owned context alias (the smaller of 65,536 and the model's trained window) and sends native chat with `truncate:false` and `shift:false`, inside the connection's guarded transport and approved destination. Save's check runs on the same path, the model line's sizes come from the alias, an Ollama older than 0.34.2 or a conflicting alias is refused, and a connection saved before moves to the native path on its first turn.

## Why

Ollama's `/v1` route ignores a requested window and cuts a long prompt without a word, with a 4K default below 24 GiB of graphics memory. Upstream's native Ollama modules serve only the developer-only local first mate, so a person's own Ollama connection kept the cutting path.

## Where it lives

src/core/pi/customApiOllama.ts, src/core/pi/customApiAccounts.ts, src/core/pi/customApiCheck.ts, docs/custom-api.md, docs/local-orchestrator.md

## Checked against upstream

Upstream v0.8.20 205dcebba keeps src/core/pi/ollamaProfile.ts and src/core/pi/ollamaStream.ts for the local first mate only and has no customApiOllama.ts; its Custom API connections send Ollama through `/v1`.

## For the merge

Keep customApiOllama.ts and its three joins in customApiAccounts.ts (the fact `ollama` on a saved connection, the move on a turn and the recheck) and the `ollama:true` in customApiCheck.ts's fingerprint. If upstream's side of those files is taken, re-apply them.
