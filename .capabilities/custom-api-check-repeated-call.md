# A local model that repeats the check's tool call passes the connection check

- Status: kept (compared with upstream release v0.8.18 3941e74d6 and upstream main ca8c765a7)
- Commits: `55dd2208a`
- Upstream change: none

## What

A custom connection's check accepts a reply whose tool calls are all the check's `firstmate_echo` call with the check text. The follow-up request and the picture replay keep only the first call, so the single tool result answers it. A reply with any other call or different text still fails.

## Why

Some local models, such as qwen3-coder on Ollama, answer the check with the same tool call twice, and the check called them incompatible.

## Where it lives

src/core/pi/customApiCheck.ts, src/core/pi/customApiProtocol.test.ts, docs/custom-api.md

## Checked against upstream

Upstream's only change to customApiCheck.ts after v0.8.18, 1a0db1672, keeps a connection file's request fields; it does not touch how the check reads its tool calls.

## For the merge

Keep. Upstream's request-fields change edits other lines of customApiCheck.ts.
