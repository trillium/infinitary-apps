# Crewmates run on OpenCode's no-training free models

- Status: kept (compared with upstream main; this provider is not in upstream)
- Commits: `5c7add009`
- Upstream change: none

## What

A crew-only provider, OpenCode free models, runs the person's installed OpenCode 2.5.1 or later as `opencode acp`, with no sign-in. It offers only the typed no-training free models, sets and confirms the model on every open, and rests a model that answers with a spent free limit until its retry, while the others serve on.

## Why

Simple crew work can use those free models without a subscription, and a model the terms say may train on prompts never runs.

## Where it lives

src/core/opencode/, src/shared/opencode.ts, src/shared/contract-changes/opencode-free-models.md, docs/opencode-client.md

## Checked against upstream

Upstream has no OpenCode free-models backend and no `opencode` session backend. OpenCode Go remains the key subscription through Pi.

## For the merge

Keep. No saved-data migration: an ordinary account row and a named contract change. See docs/saved-data-compatibility.md, "OpenCode's free models".

Whether the first mate's computer takes OpenCode is `homeTakesOpenCode` in src/core/opencode/placedContract.ts, which src/core/helper/sessionHost.ts calls: upstream's size check refuses a change that grows a code file past 1,800 lines, and sessionHost.ts reached it after the merge of upstream's v0.8.20.
