# Just handle it, a fourth Decision cards value

- Status: kept (compared with upstream main a5f3b9c006 and release v0.8.20 205dcebba)
- Commits: `e23f587e8` `ca847f3d4` `be98fab6b`
- Upstream change: none

## What

Decision cards in Settings → Projects, on the phone's project page and on a task has a fourth value, Just handle it. A request that says "do not hand me a card for this, just handle it" starts the task on it, and its follow-ups, children and review take the value of the task that filed them. The crewmate makes routine calls itself and records each as a decided entry on its progress line, and a decision card it raises names one of six reasons the choice is the captain's, shown in the card's head; the card lint refuses a decision without one. Such a card waits with its recommended answers picked, the app chooses nothing, and consents, merges, browser hand-offs and validation questions need no reason. A task on it reads Merges on its own in the captain's own projects, never in a project someone else owns or whose work goes to someone else's; the project's own Ask before merging row is unchanged. A task with no project may take it, except a lesson and a task reading strangers' words. A task on it that is not Careful, in the captain's own project, has a proof-gap question answered by the app when its recommended answer only accepts a gap, recorded as a decided entry with no card; a live check, a checklist and everything else still wait. Raising the task to Careful afterwards expires a gap the app accepted, so the captain is asked for it.

## Why

The captain wanted a request setting that means "do not hand me a card for this, just handle it": make the basic decisions at the start and come back only with the harder ones.

## Where it lives

src/shared/decisionCards.ts, src/shared/fork_decisionHandle.ts, src/shared/fork_decided.ts, src/shared/taskPolicies.ts, src/shared/repos.ts, src/shared/routingPolicy.ts, src/core/orchestrator/automaticChoice.ts, src/core/orchestrator/fork_decisionReason.ts, src/core/orchestrator/crewmateCards.ts, src/core/orchestrator/workShape.ts, src/core/orchestrator/intake.ts, src/core/orchestrator/intakeReviews.ts, src/core/tasks/crewFilings.ts, src/core/pi/crewTools.ts, src/core/pi/cardTool.ts, src/core/pi/crewmateTaskTools.ts, src/core/workspace/projectContributions.ts, src/core/workspace/repoRegistry.ts, src/core/storage/migrations.ts, src/core/orchestrator/liveTaskNotices.ts (the merging lines a value change moves), src/core/tasks/fieldChanges.ts, src/core/tasks/taskFieldEdits.ts, src/renderer/src/design/cards/ResponseCard.tsx, docs/fleet.md, src/core/prompts/contract-revisions/just-handle-it.md and release-notes/changes/just-handle-it-decision-cards.json, src/core/orchestrator/fork_proofGapChoice.ts, src/core/orchestrator/fork_proofGapAnswer.ts, src/core/orchestrator/cardDecisionActions.ts, src/core/orchestrator/captainWakes.ts, src/core/tasks/fork_appGaps.ts, src/core/tasks/taskDeliveries.ts, src/core/tasks/liveValidation.ts, src/shared/liveValidation.ts, src/core/orchestrator/crewWatch.ts, src/core/prompts/contract-revisions/proof-gap-answers.md and release-notes/changes/just-handle-it-proof-gaps.json.

## Checked against upstream

Upstream's Decision cards has Ask me, Recommend defaults and Decide automatically, from its commit that let a project or task choose a crewmate's decision cards; it has no Just handle it, no reason on a card and no decided entry.

## For the merge

Keep. Where upstream changes `decisionCards.ts`, `automaticChoice.ts` or the card lint, keep its three values and add the fork's fourth beside them; the fork's own words and rules sit in `fork_decisionHandle.ts` and `fork_decisionReason.ts`, with small hooks in upstream's files. Upstream's timeline note is built only from `SaidPart` items, so keep Just handle it and the merging line it moves as items (`handle` in fieldChanges.ts); a line pushed as text is lost.
Keep the `repos.contribution_owned` and `cards.reason` migrations (`addCardReason`, last) at the place fork homes recorded it and put upstream's newer migrations after it, as the card-snooze column does (`docs/saved-data-compatibility.md`, "Snoozed cards").
