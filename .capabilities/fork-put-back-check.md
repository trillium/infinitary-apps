# A check that the fork puts back no line upstream deleted, and the lines the v0.8.23 rebuild had put back

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `4dbce2fae` `438be6283` `92244a952` `b49b6066f` `1b7ea772a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `scripts/fork_put_back_check.ts` `tests/fork_put_back_check.test.ts` `.capabilities/fork_put-back.json` `release-notes/changes/fork-put-back-check.json`
- Absent from the tree: `scripts/unit-reach-split-links.ts`

## What

`node scripts/fork_put_back_check.ts` runs in `pnpm check`, and so in `pnpm check:changed` and the branch check. It reads two upstream commits from committed files: the one the fork stood on before, from `.capabilities/fork_put-back.json` (`previous`), and the one it carries now, from `upstream-sync.md`. A line upstream took out of a file between the two (it stands fewer times in the file after than before, and nowhere in upstream's file now) that the fork's working files hold more of than upstream's fails, unless the record's `allow` list names the file and the line with a reason. An entry with no reason fails, and so does an entry whose line is no longer put back, so the list never outlives its lines. Lines are compared trimmed; a line under 20 characters or with no letter or digit is not compared, and neither is a lockfile, a generated file or a snapshot.

`--list` prints every put-back line as an allow entry, to read before listing one. `--strict` (or `CI` set) makes the check fail where it cannot read upstream's commits; without it the check prints that it was SKIPPED and passes.

A clone that lacks either commit gets both fetched (`--depth=1`, from the `upstream` remote, else upstream's address) into a throwaway repository that borrows the clone's objects, never into the clone, whose shallow state every worktree shares; the fork's side is then its HEAD, not its working files.

The same change deletes what the check found in the v0.8.23 rebuild and nothing needed: a second, uncalled `mergeFellBehind` in crewSupervisor.ts (upstream 9c3e8eedb moved it to mergeCardActions.ts) with its two imports; scripts/unit-reach-split-links.ts, which upstream 2885e214a9 deleted and nothing read; 22 messages no code reads, in every language and in the English-only list (`phoneRecordClosed*`, `phoneCardWebTooLarge`, `nowPanelBoardDroppedToggle`, `nowPanelBoardHint`, `nowPanelBoardWaitingNote`, `settingsPanelsProjectsOf`); the reader check's old words in docs/decision-models.md; a second listing of PhoneVoiceMoves.swift in scripts/phone-part-owners.ts; and three places where the fork's own lines used what upstream had replaced (`release.verifier` in computerUpdateDownload.test.ts, `m.placeOtherComputer()` for OpenCode in taskPlacement.ts, `openIntelligence(page, deviceId)` in tests/e2e/device-sign-ins.spec.ts, and "middle click" in LinkedText.tsx's words).

## Why

The captain's words on the rebuild's put-back lines: "that is a serious problem". A rebuild or a merge that settles a conflict towards the fork's old side puts back lines upstream deleted without anyone choosing to; a dead copy passes every other check.

## Where it lives

scripts/fork_put_back_check.ts, tests/fork_put_back_check.test.ts, .capabilities/fork_put-back.json, package.json (the `check` command), biome.json (the unit-cohort exclusions), docs/testing/fork_put-back-check.md, docs/test-cohorts/fork_put-back-check.md, docs/test-cohorts/fork_crew-hooks-run.md

## Checked against upstream

Upstream has no such check; it has no fork to compare.

## For the merge

At each upstream merge or rebuild, in the same change that replaces the hash in upstream-sync.md: set `previous` in `.capabilities/fork_put-back.json` to the upstream commit the fork stood on until then, empty `allow`, run `node scripts/fork_put_back_check.ts --list`, and for each line either delete it as upstream did or list it with the reason the fork needs it. package.json's `check` command gains one step and biome.json one exclusion; docs/testing.md and docs/test-cohorts.md each gain a section or a row.
