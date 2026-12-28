# A Custom API connection to Ollama runs on native chat with a window that never cuts a prompt

- Status: kept (compared with upstream v0.8.20 205dcebba)
- Commits: `42eb5429a` `11364f687`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A Custom API connection whose server answers as Ollama prepares an app-owned context alias (the smaller of 65,536 and the model's trained window) and sends native chat with `truncate:false` and `shift:false`, inside the connection's guarded transport and approved destination. Save's check runs on the same path, the model line's sizes come from the alias, an Ollama older than 0.34.2 or a conflicting alias is refused, and a connection saved before moves to the native path on its first turn.

## Why

Ollama's `/v1` route ignores a requested window and cuts a long prompt without a word, with a 4K default below 24 GiB of graphics memory. Upstream's native Ollama modules serve only the developer-only local first mate, so a person's own Ollama connection kept the cutting path.

## Where it lives

src/core/pi/customApiOllama.ts, src/core/pi/customApiAccounts.ts, src/core/pi/customApiCheck.ts, src/core/pi/customApiTransport.ts, src/core/pi/customApiProtocol.ts, src/core/pi/ollamaProfile.ts, src/core/pi/ollamaStream.ts, docs/custom-api.md, docs/local-orchestrator.md

## Checked against upstream

Upstream v0.8.20 205dcebba keeps src/core/pi/ollamaProfile.ts and src/core/pi/ollamaStream.ts for the local first mate only and has no customApiOllama.ts; its Custom API connections send Ollama through `/v1`.

## For the merge

Keep customApiOllama.ts and its joins; if upstream's side of any file below is taken, re-apply them, or Save stops asking and sends the cutting path:

- customApiAccounts.ts: the fact `ollama` on a saved connection, the version question after the model list (`detectNative`), the old-version refusal in `connect`, the draft's preparation (`prepareDraftModel`), the alias sizes in `limitsOf`, the move on a turn and the recheck.
- customApiTransport.ts: the `ollama/*` operations and `NATIVE_PREPARE_LIMITS`.
- customApiProtocol.ts: the native route in the model reader.
- customApiCheck.ts: the preparation before a native check and `ollama:true` in the fingerprint.
- ollamaProfile.ts and ollamaStream.ts: this change edits upstream's own modules, which still serve the local first mate.
