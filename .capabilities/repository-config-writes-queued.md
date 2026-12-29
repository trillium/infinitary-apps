# Every app write of a repository's git config waits its turn

- Status: partly superseded (compared with upstream main a5f3b9c006)
- Commits: `fa94e3477` `bcf72b622`
- Upstream change: `d0e8c437d`
- Lifetime: temporary
- Remove when: Drop this entry once upstream queues those writes too.
- Forwarded: no

## What

Every write the app makes to the shared `.git/config` of a repository tasks work in takes its turn in the repository's queue for its shared git files (`withWorktreeFiles` in src/core/workspace/git.ts): a task branch's mark, the deletion of a task's branch (which `git` itself queues since upstream v0.8.23), a moved task's submodules being initialized where it arrives, a computer that runs work dropping a commit name a task saved in its clone (read again in its turn, since a task starting beside it may have dropped it first), and a contribution route rewriting `origin`'s address. Only a repository no task can use yet, such as a fresh clone, is written outside the queue.

## Why

Git takes `.git/config.lock` for each of these writes and fails a second writer at once instead of waiting. Two tasks of one project started together, or one started while another closed, could collide: the build in the sequences journey stayed open with "could not lock config file .git/config: File exists". `git branch -D` takes the lock even for a branch with no settings, and when it loses it still exits 0 and leaves the branch's settings, mark included, behind.

## Where it lives

src/core/workspace/git.ts, src/core/workspace/workMove.ts, src/core/helper/workingCopies.ts, src/core/workspace/projectContributions.ts, src/core/workspace/taskBranches.test.ts, src/core/helper/workingCopies.test.ts, docs/architecture.md

## Checked against upstream

Upstream's d0e8c437d exports `withWorktreeFiles` and queues `markTaskBranch` and `unmarkTaskBranch`, for several tasks moved to one computer at once, and upstream v0.8.23's `git` queues every `git branch -D` itself (`deletesBranch` in git.ts). It leaves the submodule initialization in workMove.ts, the helper's saved-name unsets and the contribution's `remote set-url origin` outside the queue.

## For the merge

Take upstream's `markTaskBranch`, `unmarkTaskBranch` and the `withWorktreeFiles` export; the code is the same, and either side's comment holds. Take upstream's own `git branch -D` calls in workspaceService.ts: a `deleteTaskBranch` that queued the deletion around `git` would wait on itself. Keep the queued `git submodule init` before the update in workMove.ts's `checkOutSubmodules`, the queued read and unsets in the helper's `forgetSavedNames` with their test in workingCopies.test.ts, the queued `remote set-url origin` in projectContributions.ts, and the docs/architecture.md sentence naming every config write. Both sides add taskBranches.test.ts: keep upstream's mark-and-unmark case and this fork's case of marks beside deletions, which deletes through `git`, and drop this fork's marks-only case, which upstream's covers. Drop this entry once upstream queues those writes too.
