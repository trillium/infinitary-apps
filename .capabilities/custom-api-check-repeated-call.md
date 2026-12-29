# A custom API check accepts a reply that repeats its one call

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Replaces: `55dd2208a` on the fork main, replayed unchanged from `c557246be` in the 0.8.22 rebuild
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream accepts a reply that repeats the call
- Forwarded: no

## What

The connection check for a custom API model passes when the model's reply repeats the check's one `firstmate_echo` call with the check text. The follow-up request and the picture replay keep only the first call, since a server refuses a tool call that has no result.

## Why

Some models (qwen3-coder:30b on Ollama) repeat the one call although told to call it once. Upstream's check failed them as incompatible. A reply with any other call or different text still fails.

## Where it lives

src/core/pi/customApiCheck.ts, docs/custom-api.md

## Checked against upstream

Upstream main ca8c765a7c still has the single-call test (`calls.length !== 1`) in src/core/pi/customApiCheck.ts, so the fork carries this fix. Upstream has changed that file in later commits since the recorded sync point.

## For the merge

Keep the `calls.every` check on the firstmate_echo name, argument count and text, and the `kept` reply that the follow-up and the replay send. If upstream's side of customApiCheck.ts is taken, re-apply both; the fix is not in any upstream commit.
