# A new personal workspace keeps the design skill out of its history

- Status: kept (compared with upstream main 012f7b43a)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

A personal workspace the app creates names its copy of the app's design skill in its own `.git/info/exclude`. The seed's first commit, its later heals and every turn's commit leave those files out, and `git status` stays clean; the copy stays on disk, made to match the running app at each start. A workspace an earlier build created keeps tracking the copy and commits its heals as before.

An earlier build that opens a workspace this one created, with a design skill that differs from its own, fails its whole heal's commit: its `git add` stages the other paths and then exits on the excluded folder, so the managed files it healed stay staged and ride that build's next turn commit; the files on disk are still restored.

## Why

Staging the copy, about two hundred files and 6.5 MB, was most of a fresh home's personal-workspace step: git wrote one loose object per file, which took seconds on a busy disk, and every first start and every test that boots a fresh home paid it. Without it the fresh seed stages about fifteen small files.

## Where it lives

src/core/personal/designSkillHistory.ts and its test (the fork's own files), with one import and two hook lines in src/core/personal/workspace.ts, the test's line on biome.json's integration list, docs/personal-panels.md ("The skills") and its row in docs/test-cohorts.md

## Checked against upstream

Upstream main's `seedPersonalWorkspace` still stages the whole design skill in a new workspace's first commit, and no upstream commit writes the workspace's exclude file.

## For the merge

Keep. Upstream's a794d5c9d drops `namingRule` from `seedPersonalWorkspace`; the hook lines sit beside the `git init` call and the `written` list, which that commit leaves as they were, and the fork's test passes no naming rule.
