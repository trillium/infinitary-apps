# Crewmates run on OpenCode's free models

- Status: kept (compared with upstream main; this provider is not in upstream)
- Commits: `5c7add009` `6c8deb6b0` `886835666` `262d543d3` `99d85ea59` `23e2d7e9b` `48e606e32` `3ff4efe14`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A crew-only provider, OpenCode free models, runs the person's installed OpenCode 2.5.1 or later as `opencode acp`, with no sign-in. It offers only the typed free models, sets and confirms the model on every open, and rests a model that answers with a spent free limit until its retry, while the others serve on. The models whose terms let the provider train on prompts (Big Pickle, Flint 1.1 Free, Iceman Free) take only work on a project GitHub or GitLab lists as public and MIT-licensed, reach no integration, use a signed-in site only on the captain's click, and never take a task that already read fenced words from outside; the others take any work. OpenCode crewmates run the app's tools as commands in every build; upstream's switch that kept them as tools in release builds is gone.

## Why

Simple crew work can use those free models without a subscription. Open-source MIT work may run on the models that train on prompts, and no other work does.

## Where it lives

src/core/opencode/, src/shared/opencode.ts, the crew-only group's wrap in src/renderer/src/accounts/ConnectChips.tsx and connectChips.css (tests/browser/welcome-crew-row.test.tsx), src/shared/contract-changes/opencode-free-models.md, src/shared/contract-changes/opencode-open-source-models.md, src/core/forge/openProjects.ts, the router's project gate in src/core/routing/router.ts, the integrations withhold in src/core/integrations/withheld.ts (asked by callReach.ts and connectionEvents.ts), the signed-in sites check in src/core/browser/savedSignInGrants.ts, docs/opencode-client.md

## Checked against upstream

Upstream has no OpenCode free-models backend, no `opencode` session backend and no `projectLicense` read on its forges. OpenCode Go remains the key subscription through Pi.

## For the merge

Keep. No saved-data migration: an ordinary account row, a `training` field in `offered.json` that earlier builds ignore, and two named contract changes. See docs/saved-data-compatibility.md, "OpenCode's free models". When upstream's `Forge` or `Router` changes, carry `projectLicense` and the `openProjects` and `outsideRead` options across; when its `IntegrationsService` changes, carry the `training` option and `Withheld`, and when `CallReach` or `ConnectionEvents` changes, carry their `withheld` check; when its `TaskBrowsers` or `ComputerBrowsers` change, carry their `training` option, the grant's `trains`, and `SavedSignInGrants.holdTrained` with the `byCaptain` marks it reads.

OpenCode's program runs its own shell and takes no way into a task's container or virtual machine, nor into a cloud sandbox, so `notEntered` (src/core/environments/runtimeFacts.ts) refuses it by name there and `backendEnters` (src/shared/providers.ts) keeps routing from offering it, each beside upstream's Antigravity. Keep `opencode` in both when upstream changes either.

A spent free limit is `freeLimit` on a typed cut-off. Upstream's v0.8.25 added `budget`, `spendingLimit` and `gateway` beside it, each told in its own words: keep all four wherever a cut-off is read.

The OpenCode chip and its install link made upstream's crew-only group, held to one line, wider than the welcome band. The fork wraps it with the row instead: `.fm-connect-group` is `display: contents`, its hairline, label and first chip sit in a `.fm-connect-lead` span, and each chip with an install link sits in a `.fm-connect-pair` span in place of upstream's fragment. When upstream's `ProviderChips` or connectChips.css changes, keep those three hooks, and keep the crew chips' tone selector reading `.fm-connect-group .fm-connect-chip`, since the chips are no longer the label's siblings.

Whether the first mate's computer takes OpenCode is `homeTakesOpenCode` in src/core/opencode/placedContract.ts, which src/core/helper/sessionHost.ts calls: upstream's size check refuses a change that grows a code file past 1,800 lines, and sessionHost.ts reached it after the merge of upstream's v0.8.20.
