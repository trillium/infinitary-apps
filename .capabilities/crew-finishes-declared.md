# The app finishes a crewmate's standing merge card call and starts the review it declared ready

- Status: kept (compared with upstream main e018d3cd81 as merged in v0.8.20; upstream finishes neither)
- Commits: `5de7d622c` `402d3ea6a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/orchestrator/standingMergeCard.ts` `src/core/orchestrator/declaredReview.ts` `docs/delivery-rigor.md` `src/shared/contract-changes/crew-finishes-declared.md` `src/shared/contract-changes/report-ready-for-review.md`

## What

A `show_merge_card` call that stopped only because its checks were still running stays standing for that version, story and `asks_first`, and the app shows the card itself when the checks pass at that same version. A Careful builder's report with `ready_for_review` starts the independent review through the path the Review carefully button uses. A failed check, a new commit, a changed story, a new message or a task back in the backlog cancels a standing call. General's "Let the app finish what a crewmate declared" (`crewFinishesDeclared` in the look, the `crew-finishes-declared` settings row written only while off) is on by default; off, no call is kept, the app shows no card and starts no review, and the first mate and crewmate are woken as before. The first mate can read and turn it (`crew-finishes-declared` in src/shared/appearanceActions.ts).

## Why

The captain's SCR-1799 plan asked that the app carry out what a crewmate declares instead of waking the first mate and the crewmate for a round trip each. Where autonomy is on, the shown card merges the change, so only a crewmate's own recorded call at that version can lead to it.

## Where it lives

src/core/orchestrator (standingMergeCard, declaredReview, crewmateCards, checkWatch, crewWatch, reportSorting, mergeCardSteps), src/core/storage/taskRecordTypes.ts (`standingMerge`), src/core/storage/settingsStore.ts, src/shared/preferences.ts, src/shared/appearanceActions.ts, src/renderer/src/settings/CrewFinishesDeclaredRow.tsx and GeneralTab.tsx, src/core/helper/toolCallbacks.ts, docs/delivery-rigor.md, docs/saved-data-compatibility.md

## Checked against upstream

Upstream's e018d3cd81 changes when a Careful review starts but starts none from a builder's declaration, and keeps the merge card call to the crewmate; neither piece is in it.

## For the merge

Keep. `reportSorting.ts` and `crewmateCards.ts` each hold a small hook; the rest is in fork-owned files. declaredReview.ts reads `unstartedWaits` and `heldOn` from upstream's `ladder.taskWaits`.
