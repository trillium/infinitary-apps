# A direction nobody heard from the person never takes back a merge they were heard permitting

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7 and upstream main 897d35e78)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: temporary
- Remove when: upstream weighs whether a direction was heard when it asks or forbids, as it does when it permits
- Forwarded: no
- Present in the tree: `src/core/decisions/fork_heardFirst.ts` `src/core/orchestrator/fork_heardFirst.test.ts`

## What

Where a direction heard from the person permits merging and other applicable directions were not heard, the merge question is asked of the heard ones on their own at the same time as of all of them, and what the heard ones settle, a merge or an ask, stands. Where they settle nothing, the whole question's answer stands, so an unheard direction still leaves that merge to the person. One whose words forbid the app every merge holds it first, heard or not. The recorded version gained `+heard1`, so an answer an earlier build recorded is asked again when its card is shown again.

## Why

The merge question offers an ask option for every direction and prefers any ask to a permission; whether the person was heard giving it counted only for a permission. A direction that the crew reaches GitHub through the command line's sign-in, never the app's, held 45 offers on 37 of this fork's tasks that heard directions let merge. The app merges through its own sign-in, which that direction's words rule out, so changing them to say it never decides who approves a merge changed what its words read as but not the answer: 30 of those offers came after. A direction about one local model's trial held others the same way.

## Where it lives

src/core/decisions/fork_heardFirst.ts (`readHeardFirst`), called in src/core/orchestrator/mergeDirections.ts and scripts/score-merge.ts in place of `readMergeQuestion`; the version in `mergeAnswerVersion` (src/core/decisions/mergeQuestion.ts). docs/decision-models.md ("merge"), docs/saved-data-compatibility.md, docs/saved-data/merge-words-reading.md, docs-site knowledge ("When directions disagree about a merge"). src/core/orchestrator/mergeDirections.recheck.test.ts counts the second ask.

## Checked against upstream

Upstream's `mergeChoice` takes an ask from any direction and reads `heard` only for a merge, in v0.8.24 and in main.

## For the merge

Keep the two calls of `readHeardFirst` and the `+heard1` at the end of `mergeAnswerVersion`, whatever number upstream's question has; the rest is in fork-owned files. Drop all of it once upstream's own question weighs who was heard.
